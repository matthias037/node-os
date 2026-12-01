import "server-only";

import { SOURCES_PAR_DEFAUT, sourcesValides, type SourceAgendaId } from "@/config/connecteurs";
import { isPlanId, type PlanId } from "@/config/plans";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import type { DepotMiroir, LigneMiroir } from "@/lib/agenda/miroir";

/**
 * Le miroir d'agenda, en base : son réglage, sa mémoire, la trace de sa
 * dernière passe.
 *
 * ⚠️  Comme pour les comptes reliés, chaque requête porte la PERSONNE
 *     (`user_id`) ou son compte (`compte_id`, qui n'appartient qu'à elle). La
 *     base cloisonne par entreprise, pas par personne.
 */

export interface Miroir {
  compteId: string;
  actif: boolean;
  sources: SourceAgendaId[];
  /** Arrêté d'office, et pourquoi. */
  arretMotif: string | null;
  dernierePasseLe: string | null;
  dernierSuccesLe: string | null;
  dernierDetail: string | null;
  echecsDeSuite: number;
  aJour: number;
}

interface Ligne {
  compte_id: string;
  actif: boolean;
  sources: string[];
  arret_motif: string | null;
  derniere_passe_le: Date | null;
  dernier_succes_le: Date | null;
  dernier_detail: string | null;
  echecs_de_suite: number;
  a_jour: number;
}

const COLONNES =
  "m.compte_id, m.actif, m.sources, m.arret_motif, m.derniere_passe_le, m.dernier_succes_le, m.dernier_detail, m.echecs_de_suite, m.a_jour";
/** Les mêmes, telles qu'un `RETURNING` les nomme : sans l'alias de la table. */
const COLONNES_RENDUES = COLONNES.replace(/\bm\./g, "");

const enMiroir = (l: Ligne): Miroir => ({
  compteId: l.compte_id,
  actif: l.actif,
  sources: sourcesValides(l.sources),
  arretMotif: l.arret_motif,
  dernierePasseLe: l.derniere_passe_le?.toISOString() ?? null,
  dernierSuccesLe: l.dernier_succes_le?.toISOString() ?? null,
  dernierDetail: l.dernier_detail,
  echecsDeSuite: l.echecs_de_suite,
  aJour: l.a_jour,
});

/**
 * Le miroir de la personne chez CE fournisseur.
 *
 * Une personne peut en avoir deux — son Outlook professionnel et son Google
 * Agenda : c'est le compte relié, donc le fournisseur, qui les distingue.
 */
export async function miroirDe(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<Miroir | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES}
         FROM agenda_miroirs m JOIN comptes_relies c ON c.id = m.compte_id
        WHERE m.user_id = $1 AND c.fournisseur = $2`,
      [userId, fournisseur],
    ),
  );
  return rows[0] ? enMiroir(rows[0]) : null;
}

/** Les sources réglées sur l'un des miroirs de la personne — les cases de l'écran valent pour tous. */
export async function sourcesDesMiroirs(tenantId: string, userId: string): Promise<SourceAgendaId[] | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ sources: string[] }>("SELECT sources FROM agenda_miroirs WHERE user_id = $1 ORDER BY cree_le LIMIT 1", [userId]),
  );
  return rows[0] ? sourcesValides(rows[0].sources) : null;
}

/**
 * Met le miroir en service — ou le remet.
 *
 * ⚠️  Le compte vient de la BASE, par la personne : jamais d'un identifiant
 *     reçu du navigateur. Rattacher le miroir d'une personne au compte d'une
 *     autre écrirait ses échéances dans l'agenda de l'autre.
 *
 * @returns `null` si la personne n'a pas de compte relié utilisable.
 */
export async function activerMiroir(
  tenantId: string,
  userId: string,
  fournisseur: Fournisseur,
  sources: readonly SourceAgendaId[] = SOURCES_PAR_DEFAUT,
): Promise<Miroir | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `INSERT INTO agenda_miroirs (compte_id, tenant_id, user_id, sources)
       -- ⚠️  Le transtypage est nécessaire : dans la liste d'un SELECT, un
       --     paramètre nu est pris pour du texte, et l'insertion échoue.
       SELECT c.id, c.tenant_id, c.user_id, $2::text[]
         FROM comptes_relies c
        WHERE c.user_id = $1 AND c.fournisseur = $3 AND c.rompue_le IS NULL
       ON CONFLICT (compte_id) DO UPDATE
         SET actif = true, arret_motif = NULL, echecs_de_suite = 0, maj_le = now()
       RETURNING ${COLONNES_RENDUES}`,
      [userId, [...sources], fournisseur],
    );
    return rows[0] ? enMiroir(rows[0]) : null;
  });
}

/** Coupe le miroir : plus aucune passe. Ce qu'il a écrit est retiré à part (`viderMiroir`). */
export async function couperMiroir(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE agenda_miroirs m
          SET actif = false, arret_motif = NULL, maj_le = now()
         FROM comptes_relies c
        WHERE c.id = m.compte_id AND m.user_id = $1 AND c.fournisseur = $2`,
      [userId, fournisseur],
    ),
  );
}

/** Change ce qui s'affiche — sur TOUS les miroirs de la personne : une seule question, un seul jeu de cases. */
export async function reglerSourcesDuMiroir(
  tenantId: string,
  userId: string,
  sources: readonly SourceAgendaId[],
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query("UPDATE agenda_miroirs SET sources = $2, maj_le = now() WHERE user_id = $1", [userId, [...sources]]),
  );
}

/**
 * Arrêt D'OFFICE : le calendrier a été supprimé, le compte n'a pas de boîte,
 * l'accord a été retiré. Ce qu'on croyait savoir du calendrier est oublié — il
 * n'existe plus, ou n'est plus à notre portée.
 */
export async function arreterMiroir(tenantId: string, compteId: string, motif: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query("DELETE FROM agenda_miroir_elements WHERE compte_id = $1", [compteId]);
    await tx.query(
      `UPDATE agenda_miroirs
          SET actif = false, arret_motif = $2, calendrier = NULL, a_jour = 0, maj_le = now()
        WHERE compte_id = $1`,
      [compteId, motif.slice(0, 300)],
    );
  });
}

/** Ce qu'une passe doit savoir de la personne et de son miroir, en UNE requête. */
export interface PersonneDuMiroir {
  courriel: string;
  estDirigeant: boolean;
  plan: PlanId;
  site: string;
  compteId: string;
  actif: boolean;
  sources: SourceAgendaId[];
  calendrier: string | null;
}

/**
 * La personne derrière un miroir — ou `null` si rien ne doit tourner pour elle.
 *
 * Tout ce qui invalide un miroir est vérifié ICI, dans la même requête : le
 * compte NØDE OS désactivé (un salarié parti ne doit plus rien recevoir dans
 * son agenda), l'espace sans site.
 */
export async function personneDuMiroir(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<PersonneDuMiroir | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{
      email: string;
      role: string;
      plan: string;
      frappe_site: string | null;
      compte_id: string;
      actif: boolean;
      sources: string[];
      calendrier: string | null;
    }>(
      `SELECT u.email, u.role, t.plan, t.frappe_site, m.compte_id, m.actif, m.sources, m.calendrier
         FROM agenda_miroirs m
         JOIN comptes_relies c ON c.id = m.compte_id
         JOIN users u   ON u.id = m.user_id
         JOIN tenants t ON t.id = m.tenant_id
        WHERE m.user_id = $1 AND c.fournisseur = $2 AND u.deactivated_at IS NULL`,
      [userId, fournisseur],
    ),
  );
  const l = rows[0];
  if (!l || !l.frappe_site || !isPlanId(l.plan)) return null;
  return {
    courriel: l.email.toLowerCase(),
    estDirigeant: l.role === "manager",
    plan: l.plan,
    site: l.frappe_site,
    compteId: l.compte_id,
    actif: l.actif,
    sources: sourcesValides(l.sources),
    calendrier: l.calendrier,
  };
}

/**
 * Prend la passe d'un miroir, ou renonce si une autre la tient déjà.
 *
 * Une DATE en base, pas un verrou : la passe enchaîne des dizaines de petites
 * transactions, et un verrou meurt avec la sienne. La date tient à travers
 * tout, vaut pour plusieurs instances, et se périme seule si le processus
 * meurt en route.
 */
export async function prendreLaPasse(tenantId: string, compteId: string, perimeApresS = 600): Promise<boolean> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE agenda_miroirs
          SET passe_debutee_le = now()
        WHERE compte_id = $1
          AND (passe_debutee_le IS NULL OR passe_debutee_le < now() - make_interval(secs => $2))
        RETURNING 1`,
      [compteId, perimeApresS],
    ),
  );
  return rows.length > 0;
}

/** Note l'issue d'une passe et rend la main. */
export async function noterPasse(
  tenantId: string,
  compteId: string,
  o: { succes: boolean; detail: string; aJour?: number },
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE agenda_miroirs
          SET passe_debutee_le = NULL,
              derniere_passe_le = now(),
              dernier_succes_le = CASE WHEN $2 THEN now() ELSE dernier_succes_le END,
              dernier_detail = $3,
              echecs_de_suite = CASE WHEN $2 THEN 0 ELSE echecs_de_suite + 1 END,
              a_jour = COALESCE($4, a_jour)
        WHERE compte_id = $1`,
      [compteId, o.succes, o.detail.slice(0, 300), o.aJour ?? null],
    ),
  ).catch((err) => {
    // La trace n'a pas pu être écrite : la passe, elle, a eu lieu.
    console.error("[agenda-miroir] issue de la passe non notée", err);
  });
}

/** La mémoire d'UN miroir, telle que la passe la manipule. */
export function depotDuMiroir(tenantId: string, compteId: string): DepotMiroir {
  return {
    async lignes() {
      const { rows } = await withTenant(tenantId, (tx) =>
        tx.query<LigneMiroir>(
          "SELECT uid, evenement, transaction, empreinte FROM agenda_miroir_elements WHERE compte_id = $1",
          [compteId],
        ),
      );
      return rows;
    },

    async poserCalendrier(id) {
      await withTenant(tenantId, (tx) =>
        tx.query("UPDATE agenda_miroirs SET calendrier = $2, maj_le = now() WHERE compte_id = $1", [compteId, id]),
      );
    },

    async adopter(marques) {
      await withTenant(tenantId, async (tx) => {
        await tx.query("DELETE FROM agenda_miroir_elements WHERE compte_id = $1", [compteId]);
        for (const m of marques) {
          await tx.query(
            // Empreinte vide : on ne sait pas ce que contient l'événement retrouvé.
            // La passe le réécrira, ou le retirera s'il n'a plus lieu d'être.
            `INSERT INTO agenda_miroir_elements (compte_id, tenant_id, uid, evenement, transaction, empreinte)
             VALUES ($1, $2, $3, $4, $5, '')
             ON CONFLICT (compte_id, uid) DO NOTHING`,
            [compteId, tenantId, m.uid.slice(0, 200), m.evenement, m.transaction.slice(0, 40)],
          );
        }
      });
    },

    async preparer(uid, transaction) {
      await withTenant(tenantId, (tx) =>
        tx.query(
          `INSERT INTO agenda_miroir_elements (compte_id, tenant_id, uid, evenement, transaction, empreinte)
           VALUES ($1, $2, $3, NULL, $4, '')
           ON CONFLICT (compte_id, uid) DO UPDATE
             SET evenement = NULL, transaction = EXCLUDED.transaction, empreinte = '', maj_le = now()`,
          [compteId, tenantId, uid.slice(0, 200), transaction.slice(0, 40)],
        ),
      );
    },

    async confirmer(uid, evenement, empreinte) {
      await withTenant(tenantId, (tx) =>
        tx.query(
          `UPDATE agenda_miroir_elements
              SET evenement = $3, empreinte = $4, maj_le = now()
            WHERE compte_id = $1 AND uid = $2`,
          [compteId, uid.slice(0, 200), evenement, empreinte],
        ),
      );
    },

    async oublier(uid) {
      await withTenant(tenantId, (tx) =>
        tx.query("DELETE FROM agenda_miroir_elements WHERE compte_id = $1 AND uid = $2", [compteId, uid.slice(0, 200)]),
      );
    },
  };
}

/**
 * Les miroirs à relever, lus EN TRAVERS du parc.
 *
 * ⚠️  Une passe de fond n'a pas d'entreprise courante : sous RLS elle verrait
 *     zéro ligne, sans erreur. D'où le rôle d'exploitation, qui ne lit ici que
 *     QUI relever — ni jeton, ni adresse de compte (migration 061).
 */
export async function miroirsARelever(): Promise<Array<{ tenantId: string; userId: string; fournisseur: Fournisseur }>> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string; user_id: string; fournisseur: Fournisseur }>(
      // `NULLS FIRST` : jamais relevé = servi en premier. Sans ordre, les
      // derniers de la liste seraient affamés le jour où une passe ne tiendrait
      // plus dans son intervalle.
      `SELECT m.tenant_id, m.user_id, c.fournisseur
         FROM agenda_miroirs m
         JOIN comptes_relies c ON c.id = m.compte_id
        WHERE m.actif AND c.rompue_le IS NULL
        ORDER BY m.derniere_passe_le ASC NULLS FIRST`,
    ),
  );
  return rows.map((l) => ({ tenantId: l.tenant_id, userId: l.user_id, fournisseur: l.fournisseur }));
}
