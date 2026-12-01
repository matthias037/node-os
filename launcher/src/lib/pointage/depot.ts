import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { sceller, nouveauJeton, nouveauCode, normaliserJeton, borner } from "@/lib/pointage/sceau";

/**
 * Les bornes de pointage et les codes des salariés.
 *
 * ⚠️  UNE BORNE N'EST PAS UNE SESSION, C'EST UN APPAREIL. Son jeton n'ouvre
 *     qu'une chose : enregistrer un pointage. Voir la migration 041.
 */

export interface BorneVue {
  id: string;
  nom: string;
  active: boolean;
  installeeParNom: string;
  derniereActivite: string | null;
  bloqueeJusqua: string | null;
  creeLe: string;
}

export interface CodeVue {
  employe: string;
  employeNom: string;
  /** Le code lui-même n'est JAMAIS relu : seule sa présence est connue. */
  defini: boolean;
  /** Sa LONGUEUR, en revanche, l'est : voir la migration 042. */
  longueur: number;
  majLe: string;
}

/* ────────────────────────────── Les bornes ────────────────────────────── */

export async function listerBornes(tenantId: string): Promise<BorneVue[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      nom: string;
      active: boolean;
      installe_nom: string;
      derniere_activite: Date | null;
      bloquee_jusqua: Date | null;
      cree_le: Date;
    }>(
      `SELECT b.id, b.nom, b.active, u.full_name AS installe_nom,
              b.derniere_activite, b.bloquee_jusqua, b.cree_le
         FROM pointage_bornes b
         JOIN users u ON u.id = b.installee_par
        ORDER BY b.cree_le DESC`,
    );
    return rows;
  });

  return rows.map((r) => ({
    id: r.id,
    nom: r.nom,
    active: r.active,
    installeeParNom: r.installe_nom,
    derniereActivite: r.derniere_activite?.toISOString() ?? null,
    bloqueeJusqua: r.bloquee_jusqua?.toISOString() ?? null,
    creeLe: r.cree_le.toISOString(),
  }));
}

/**
 * Crée une borne et rend son jeton EN CLAIR — une seule fois.
 *
 * ⚠️  Il n'est pas conservé. Le relire serait possible techniquement (il suffit
 *     de le stocker), et ce serait la faute : un jeton qu'on peut retrouver est
 *     un jeton qu'un accès à la base retrouve aussi. Une borne perdue se
 *     remplace, elle ne se récupère pas.
 */
export async function creerBorne(
  tenantId: string,
  userId: string,
  nom: string,
): Promise<{ id: string; jeton: string }> {
  const jeton = nouveauJeton();
  const sceau = sceller("borne", normaliserJeton(jeton));

  const id = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO pointage_bornes (tenant_id, nom, jeton_sceau, installee_par)
       VALUES (app_current_tenant(), $1, $2, $3) RETURNING id`,
      [nom.trim().slice(0, 120) || "Borne", sceau, userId],
    );
    return rows[0].id;
  });

  return { id, jeton };
}

export async function basculerBorne(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      "UPDATE pointage_bornes SET active = NOT active WHERE id = $1",
      [id],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function supprimerBorne(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query("DELETE FROM pointage_bornes WHERE id = $1", [id]);
    return (rowCount ?? 0) > 0;
  });
}

/* ────────────────────────────── Les codes ─────────────────────────────── */

export async function listerCodes(tenantId: string): Promise<CodeVue[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      employe: string;
      employe_nom: string;
      longueur: number;
      maj_le: Date;
    }>(
      "SELECT employe, employe_nom, longueur, maj_le FROM pointage_codes ORDER BY employe_nom",
    );
    return rows;
  });
  return rows.map((r) => ({
    employe: r.employe,
    employeNom: r.employe_nom,
    defini: true,
    longueur: Number(r.longueur),
    majLe: r.maj_le.toISOString(),
  }));
}

/**
 * Attribue un code à un salarié, et le rend EN CLAIR — une seule fois.
 *
 * ⚠️  Le code n'est pas conservé en clair, exactement comme un mot de passe. Le
 *     Dirigeant le remet au salarié ; s'il est perdu, on en génère un autre.
 *     Pouvoir relire les codes ferait de l'écran de réglages une liste des
 *     identifiants de tout le personnel.
 */
export async function attribuerCode(
  tenantId: string,
  employe: string,
  employeNom: string,
  longueur = 6,
): Promise<string> {
  // ⚠️  Boucle de collision : l'unicité du sceau est garantie par un index, et
  //     un tirage sur un million peut retomber sur un code déjà pris. Sans
  //     reprise, l'attribution échouerait par une erreur SQL incompréhensible
  //     pour le Dirigeant.
  const taille = borner(longueur);
  for (let essai = 0; essai < 10; essai++) {
    const code = nouveauCode(taille);
    const sceau = sceller("code", code);
    try {
      await withTenant(tenantId, async (tx) => {
        await tx.query(
          `INSERT INTO pointage_codes (tenant_id, employe, employe_nom, code_sceau, longueur)
           VALUES (app_current_tenant(), $1, $2, $3, $4)
           ON CONFLICT (tenant_id, employe) DO UPDATE
             SET code_sceau = EXCLUDED.code_sceau,
                 employe_nom = EXCLUDED.employe_nom,
                 longueur = EXCLUDED.longueur,
                 maj_le = now()`,
          [employe, employeNom.slice(0, 200), sceau, taille],
        );
      });
      return code;
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!/pointage_codes_unicite/.test(message)) throw err;
      // Collision : on retire un autre code.
    }
  }
  // ⚠️  Le message NOMME la cause probable. À deux chiffres il n'existe que cent
  //     codes : au-delà, l'échec n'est pas un hasard, c'est un plafond — et un
  //     « réessayez » ferait tourner le Dirigeant en rond.
  throw new Error(
    `Aucun code libre à ${taille} chiffres. ` +
      "Choisissez une longueur supérieure dans les réglages.",
  );
}

export async function retirerCode(tenantId: string, employe: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query("DELETE FROM pointage_codes WHERE employe = $1", [employe]);
    return (rowCount ?? 0) > 0;
  });
}

/* ─────────────────── Ce que la borne interroge, sans session ─────────────── */

export interface BorneReconnue {
  borneId: string;
  tenantId: string;
  nom: string;
  installeePar: string;
  bloqueeJusqua: Date | null;
}

/**
 * Retrouve la borne à qui appartient ce jeton.
 *
 * ── ⚠️  POURQUOI CETTE LECTURE PASSE PAR LE RÔLE D'ADMINISTRATION ──────────
 *
 * La borne n'a PAS de session : on ne sait pas encore de quelle entreprise elle
 * relève, et `withTenant` exige justement de le savoir. C'est le seul moment du
 * produit où il faut chercher une ligne sans contexte tenant.
 *
 * `nodeos_admin` porte BYPASSRLS mais en LECTURE SEULE, et la recherche se fait
 * sur le SCEAU — jamais sur un identifiant deviné. Tout ce qui suit — la
 * vérification du code, l'écriture du pointage — repasse sous le contexte de
 * l'entreprise trouvée.
 */
export async function reconnaitreBorne(jetonSaisi: string): Promise<BorneReconnue | null> {
  const sceau = sceller("borne", normaliserJeton(jetonSaisi));

  return withAdminRead(async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      tenant_id: string;
      nom: string;
      installee_par: string;
      bloquee_jusqua: Date | null;
    }>(
      `SELECT id, tenant_id, nom, installee_par, bloquee_jusqua
         FROM pointage_bornes
        WHERE jeton_sceau = $1 AND active`,
      [sceau],
    );
    const b = rows[0];
    if (!b) return null;
    return {
      borneId: b.id,
      tenantId: b.tenant_id,
      nom: b.nom,
      installeePar: b.installee_par,
      bloqueeJusqua: b.bloquee_jusqua,
    };
  });
}

/** Le salarié qui porte ce code, dans cette entreprise. */
export async function salarieDuCode(
  tenantId: string,
  code: string,
): Promise<{ employe: string; employeNom: string } | null> {
  const sceau = sceller("code", code);
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ employe: string; employe_nom: string }>(
      "SELECT employe, employe_nom FROM pointage_codes WHERE code_sceau = $1",
      [sceau],
    );
    const r = rows[0];
    return r ? { employe: r.employe, employeNom: r.employe_nom } : null;
  });
}

/**
 * Compte un échec, et bloque la borne au bout de dix.
 *
 * ⚠️  Un million de codes se parcourt en une nuit si rien ne compte. Le compteur
 *     vit en BASE : un redémarrage ne le remet pas à zéro, et il vaut pour tous
 *     les processus. En mémoire, il aurait offert une remise à zéro à qui sait
 *     provoquer un redéploiement.
 */
export async function noterEchec(tenantId: string, borneId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE pointage_bornes
          SET echecs = echecs + 1,
              bloquee_jusqua = CASE WHEN echecs + 1 >= 10 THEN now() + interval '5 minutes' END
        WHERE id = $1`,
      [borneId],
    );
  });
}

/** Un pointage réussi efface le compteur : ce n'était pas une attaque. */
export async function noterReussite(tenantId: string, borneId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE pointage_bornes
          SET echecs = 0, bloquee_jusqua = NULL, derniere_activite = now()
        WHERE id = $1`,
      [borneId],
    );
  });
}


/* ───────────────────────────── Les réglages ───────────────────────────── */

export interface ReglagesPointage {
  longueurCode: number;
  productionActive: boolean;
}

/**
 * Les réglages de l'entreprise.
 *
 * ⚠️  Rend des VALEURS PAR DÉFAUT plutôt que `null` quand la ligne n'existe pas.
 *     Un client qui n'a jamais ouvert cet écran doit pouvoir poser une borne :
 *     obliger à enregistrer un réglage avant de commencer ajouterait une étape
 *     dont personne ne comprendrait l'objet.
 */
export async function lireReglages(tenantId: string): Promise<ReglagesPointage> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ longueur_code: number; production_active: boolean }>(
      "SELECT longueur_code, production_active FROM pointage_reglages WHERE tenant_id = app_current_tenant()",
    );
    const r = rows[0];
    return {
      longueurCode: r ? Number(r.longueur_code) : 6,
      productionActive: r ? r.production_active : false,
    };
  });
}

export async function ecrireReglages(
  tenantId: string,
  r: Partial<ReglagesPointage>,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO pointage_reglages (tenant_id, longueur_code, production_active)
       VALUES (app_current_tenant(), $1, $2)
       ON CONFLICT (tenant_id) DO UPDATE
         SET longueur_code = coalesce($1, pointage_reglages.longueur_code),
             production_active = coalesce($2, pointage_reglages.production_active),
             maj_le = now()`,
      [
        r.longueurCode === undefined ? null : borner(r.longueurCode),
        r.productionActive === undefined ? null : r.productionActive,
      ],
    );
  });
}
