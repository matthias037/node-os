import "server-only";

import { REFUS_DE_LECTURE, type AgendaLu, type RefusDeLecture } from "@/lib/agenda/rendezvous";
import { estUnFournisseur, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { withTenant } from "@/lib/db/tenant";

/**
 * La demande de lecture des rendez-vous, en base : qui l'a faite, et la trace
 * de la dernière lecture.
 *
 * ⚠️  AUCUN rendez-vous ne passe par ce fichier. Ce qu'il écrit : une demande
 *     (« lisez mes rendez-vous »), une date, un nombre, un mot.
 *
 * ⚠️  Comme pour les comptes reliés, chaque requête porte la PERSONNE
 *     (`user_id`). La base cloisonne par entreprise, pas par personne : une
 *     requête sans elle ferait lire à un salarié l'agenda de son Dirigeant.
 */

export interface DemandeDeLecture {
  demandeLe: string;
  /** La dernière lecture qui a abouti. */
  luLe: string | null;
  /** Combien de rendez-vous elle a rendus. */
  nombre: number | null;
  /** Pourquoi la dernière tentative n'a pas abouti — `null` si elle a abouti. */
  refus: RefusDeLecture | null;
}

export interface CompteEtDemande {
  fournisseur: Fournisseur;
  /** L'adresse du compte relié. */
  compte: string;
  portees: string[];
  rompue: boolean;
  /** Un miroir d'agenda ou un rangement s'appuie sur ce compte : il sert à autre chose. */
  employe: boolean;
  demande: DemandeDeLecture | null;
}

const refusConnu = (v: string | null): RefusDeLecture | null => (v !== null && (REFUS_DE_LECTURE as readonly string[]).includes(v) ? (v as RefusDeLecture) : null);

/** Les comptes reliés de la personne et, pour chacun, sa demande de lecture s'il y en a une. */
export async function comptesEtDemandes(tenantId: string, userId: string): Promise<CompteEtDemande[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{
      fournisseur: string;
      compte: string;
      portees: string[];
      rompue_le: Date | null;
      employe: boolean;
      demande_le: Date | null;
      lu_le: Date | null;
      nombre: number | null;
      refus: string | null;
    }>(
      `SELECT c.fournisseur, c.compte, c.portees, c.rompue_le,
              (EXISTS (SELECT 1 FROM agenda_miroirs m WHERE m.compte_id = c.id)
               OR EXISTS (SELECT 1 FROM rangements r WHERE r.compte_id = c.id)) AS employe,
              l.demande_le, l.lu_le, l.nombre, l.refus
         FROM comptes_relies c
         LEFT JOIN rendezvous_lectures l ON l.compte_id = c.id AND l.user_id = c.user_id
        WHERE c.user_id = $1`,
      [userId],
    ),
  );
  return rows
    .filter((l) => estUnFournisseur(l.fournisseur))
    .map((l) => ({
      fournisseur: l.fournisseur as Fournisseur,
      compte: l.compte,
      portees: l.portees,
      rompue: l.rompue_le !== null,
      employe: l.employe,
      demande: l.demande_le
        ? { demandeLe: l.demande_le.toISOString(), luLe: l.lu_le?.toISOString() ?? null, nombre: l.nombre, refus: refusConnu(l.refus) }
        : null,
    }));
}

/** Les fournisseurs chez qui la personne a demandé la lecture de ses rendez-vous. */
export async function lecturesDemandees(tenantId: string, userId: string): Promise<Fournisseur[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ fournisseur: string }>(
      `SELECT c.fournisseur
         FROM rendezvous_lectures l JOIN comptes_relies c ON c.id = l.compte_id
        WHERE l.user_id = $1 AND c.user_id = $1`,
      [userId],
    ),
  );
  return rows.map((l) => l.fournisseur).filter(estUnFournisseur);
}

/**
 * La personne demande la lecture de ses rendez-vous chez ce fournisseur.
 *
 * Redemander ne change rien : la date de la première demande reste.
 *
 * @returns `false` si aucun compte n'est relié chez lui.
 */
export async function demanderLaLecture(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<boolean> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ compte_id: string }>(
      `INSERT INTO rendezvous_lectures (compte_id, tenant_id, user_id)
       SELECT id, tenant_id, user_id FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2
       ON CONFLICT (compte_id) DO UPDATE SET compte_id = EXCLUDED.compte_id
       RETURNING compte_id`,
      [userId, fournisseur],
    ),
  );
  return rows.length > 0;
}

/** La personne ne veut plus que ses rendez-vous soient lus chez ce fournisseur. Plus rien ne l'est dès cet instant. */
export async function cesserLaLecture(tenantId: string, userId: string, fournisseur: Fournisseur): Promise<boolean> {
  const { rowCount } = await withTenant(tenantId, (tx) =>
    tx.query(
      `DELETE FROM rendezvous_lectures
        WHERE user_id = $1
          AND compte_id IN (SELECT id FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2)`,
      [userId, fournisseur],
    ),
  );
  return (rowCount ?? 0) > 0;
}

/**
 * Note l'issue d'une lecture : sa date et son nombre, ou le mot du refus.
 *
 * ⚠️  Une date, un nombre, un mot — jamais ce qui a été lu.
 *
 * L'accueil se recharge souvent : une lecture qui confirme ce qui est déjà
 * noté depuis moins d'une minute n'écrit rien. (Une ligne jamais lue n'a pas
 * de nombre : « le nombre diffère » suffit à noter la première lecture.)
 */
export async function noterLecture(tenantId: string, userId: string, lu: AgendaLu): Promise<void> {
  await withTenant(tenantId, (tx) =>
    lu.refus === null
      ? tx.query(
          `UPDATE rendezvous_lectures l
              SET lu_le = now(), nombre = $3, refus = NULL, refus_le = NULL
             FROM comptes_relies c
            WHERE c.id = l.compte_id AND c.user_id = $1 AND c.fournisseur = $2 AND l.user_id = $1
              AND (l.lu_le < now() - interval '1 minute' OR l.nombre IS DISTINCT FROM $3 OR l.refus IS NOT NULL)`,
          [userId, lu.fournisseur, lu.nombre],
        )
      : tx.query(
          `UPDATE rendezvous_lectures l
              SET refus = $3, refus_le = now()
             FROM comptes_relies c
            WHERE c.id = l.compte_id AND c.user_id = $1 AND c.fournisseur = $2 AND l.user_id = $1
              AND (l.refus IS DISTINCT FROM $3 OR l.refus_le IS NULL OR l.refus_le < now() - interval '1 minute')`,
          [userId, lu.fournisseur, lu.refus],
        ),
  );
}
