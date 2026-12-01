import "server-only";

import { espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { withTenant } from "@/lib/db/tenant";
import { AVANCEE_NEUVE, type Avancee, type EtatFenetre } from "@/lib/accompagnement/parcours";

/**
 * Où en est chaque Dirigeant dans l'accompagnement (table `accompagnement`,
 * migration 090).
 *
 * ── La personne, pas l'entreprise ───────────────────────────────────────────
 *
 * La politique de la table cloisonne par ENTREPRISE ; chaque requête, ici, s'en
 * tient à la personne connectée. Deux Dirigeants ne se volent pas leur étape,
 * et l'un ne met pas l'autre en pause.
 */

/**
 * L'accompagnement est-il ouvert à cet espace ?
 *
 * `ACCOMPAGNEMENT_ESPACES`, même grammaire que les autres ouvertures
 * (`lib/comptes-relies/ouverture.ts`) : vide = personne, des identifiants
 * d'entreprise = celles-là, `*` = tout le monde. Fermé par défaut : une fenêtre
 * posée sur chaque écran d'un nouveau client doit avoir été vue, sur un vrai
 * espace connecté, avant qu'un client la rencontre.
 */
export function accompagnementOuvertA(tenantId: string): boolean {
  return espaceOuvert(tenantId, process.env.ACCOMPAGNEMENT_ESPACES);
}

/**
 * Une entreprise est « nouvelle » pendant ce nombre de jours : l'accompagnement
 * s'ouvre alors de lui-même. Au-delà, il ne s'impose plus — il se rouvre depuis
 * le menu, quand on veut.
 */
export const JOURS_D_UNE_NOUVELLE_ENTREPRISE = 30;

const ETATS: readonly EtatFenetre[] = ["ouvert", "pause", "termine"];

/**
 * L'avancée de la personne, et les étapes déjà constatées faites.
 *
 * Sans ligne enregistrée : une entreprise NOUVELLE démarre l'accompagnement
 * ouvert ; une plus ancienne ne le voit pas s'imposer (`termine`), mais peut le
 * lancer depuis le menu.
 */
export async function lireAvancee(
  tenantId: string,
  userId: string,
): Promise<{ avancee: Avancee; constatees: string[]; enregistree: boolean }> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      etat: string | null;
      etape: string | null;
      faites: string[] | null;
      passees: string[] | null;
      constatees: string[] | null;
      nouvelle: boolean;
    }>(
      `SELECT a.etat, a.etape, a.faites, a.passees, a.constatees,
              t.created_at > now() - make_interval(days => $3) AS nouvelle
         FROM tenants t
         LEFT JOIN accompagnement a ON a.user_id = $2
        WHERE t.id = $1`,
      [tenantId, userId, JOURS_D_UNE_NOUVELLE_ENTREPRISE],
    );
    const r = rows[0];
    if (!r || r.etat === null) {
      return {
        avancee: r?.nouvelle ? { ...AVANCEE_NEUVE } : { ...AVANCEE_NEUVE, etat: "termine" },
        constatees: [],
        enregistree: false,
      };
    }
    return {
      avancee: {
        etat: ETATS.includes(r.etat as EtatFenetre) ? (r.etat as EtatFenetre) : "ouvert",
        etape: r.etape,
        faites: r.faites ?? [],
        passees: r.passees ?? [],
      },
      constatees: r.constatees ?? [],
      enregistree: true,
    };
  });
}

/** Les étapes constatées faites de cette personne — rien d'autre. */
export async function lireConstatees(tenantId: string, userId: string): Promise<string[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ constatees: string[] }>(
      "SELECT constatees FROM accompagnement WHERE user_id = $1",
      [userId],
    );
    return rows[0]?.constatees ?? [];
  });
}

/**
 * Retient des étapes constatées faites : elles ne se recompteront plus.
 *
 * Une UNION, et la seule colonne `constatees` : une lecture qui retient ce
 * qu'elle a vu pendant qu'un bouton de la fenêtre enregistre l'étape ne
 * l'écrase pas, et ne se fait pas écraser. Sans ligne encore, elle naît avec
 * l'avancée lue (`avancee`), celle-là même que la personne voit.
 */
export async function retenirConstatees(
  tenantId: string,
  userId: string,
  avancee: Avancee,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO accompagnement (tenant_id, user_id, etat, etape, faites, passees, constatees)
       VALUES ($1, $2, $3, $4, $5::text[], $6::text[], $7::text[])
       ON CONFLICT (user_id) DO UPDATE
         SET constatees = ARRAY(
               SELECT DISTINCT x FROM unnest(accompagnement.constatees || EXCLUDED.constatees) AS x ORDER BY x
             )`,
      [tenantId, userId, avancee.etat, avancee.etape, avancee.faites, avancee.passees, [...ids]],
    ),
  );
}

export async function enregistrerAvancee(tenantId: string, userId: string, avancee: Avancee): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO accompagnement (tenant_id, user_id, etat, etape, faites, passees)
       VALUES ($1, $2, $3, $4, $5::text[], $6::text[])
       ON CONFLICT (user_id) DO UPDATE
         SET etat = EXCLUDED.etat, etape = EXCLUDED.etape,
             faites = EXCLUDED.faites, passees = EXCLUDED.passees, maj_le = now()`,
      [tenantId, userId, avancee.etat, avancee.etape, avancee.faites, avancee.passees],
    ),
  );
}
