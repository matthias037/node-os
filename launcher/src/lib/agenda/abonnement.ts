import "server-only";

import { SOURCES_PAR_DEFAUT, sourcesValides, type SourceAgendaId } from "@/config/connecteurs";
import { isPlanId, type PlanId } from "@/config/plans";
import { withTenant } from "@/lib/db/tenant";

/**
 * L'abonnement d'agenda d'une personne, en base.
 *
 * Une ligne par personne. Le lien lui-même n'y est pas : il se recalcule depuis
 * l'entreprise, la personne et `version` (`lib/agenda/jeton.ts`).
 */

export interface Abonnement {
  version: number;
  actif: boolean;
  sources: SourceAgendaId[];
  derniereLectureLe: string | null;
  dernierLecteur: string | null;
  lectures: number;
}

interface Ligne {
  version: number;
  actif: boolean;
  sources: string[];
  derniere_lecture_le: Date | null;
  dernier_lecteur: string | null;
  lectures: number;
}

const COLONNES = "version, actif, sources, derniere_lecture_le, dernier_lecteur, lectures";

function enAbonnement(l: Ligne): Abonnement {
  return {
    version: l.version,
    actif: l.actif,
    sources: sourcesValides(l.sources),
    derniereLectureLe: l.derniere_lecture_le?.toISOString() ?? null,
    dernierLecteur: l.dernier_lecteur,
    lectures: l.lectures,
  };
}

export async function abonnementDe(tenantId: string, userId: string): Promise<Abonnement | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(`SELECT ${COLONNES} FROM agenda_abonnements WHERE user_id = $1`, [userId]);
    return rows[0] ? enAbonnement(rows[0]) : null;
  });
}

/**
 * Crée l'abonnement, ou le remet en service.
 *
 * ⚠️  Remettre en service CHANGE LE LIEN (la version monte). Un abonnement coupé
 *     l'a été pour une raison — un lien collé au mauvais endroit, un téléphone
 *     perdu. Le rallumer ne doit pas ressusciter ce lien-là.
 */
export async function activerAbonnement(
  tenantId: string,
  userId: string,
  sources: readonly SourceAgendaId[] = SOURCES_PAR_DEFAUT,
): Promise<Abonnement> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `INSERT INTO agenda_abonnements (user_id, tenant_id, sources)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE
         SET actif = true,
             version = agenda_abonnements.version + CASE WHEN agenda_abonnements.actif THEN 0 ELSE 1 END,
             maj_le = now()
       RETURNING ${COLONNES}`,
      [userId, tenantId, [...sources]],
    );
    return enAbonnement(rows[0]);
  });
}

/** Nouveau lien : l'ancien cesse de répondre, où qu'il ait été collé. */
export async function renouvelerLien(tenantId: string, userId: string): Promise<Abonnement | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `UPDATE agenda_abonnements
          SET version = version + 1, derniere_lecture_le = NULL, dernier_lecteur = NULL, lectures = 0, maj_le = now()
        WHERE user_id = $1 AND actif
        RETURNING ${COLONNES}`,
      [userId],
    );
    return rows[0] ? enAbonnement(rows[0]) : null;
  });
}

/**
 * Coupe l'abonnement : le lien ne répond plus.
 *
 * ⚠️  La trace de lecture est EFFACÉE avec lui. La politique de confidentialité
 *     dit qu'elle est gardée « jusqu'à ce que vous renouveliez ou coupiez le
 *     lien » : c'est cette ligne-ci, et celle de `renouvelerLien`, qui le
 *     tiennent. Une durée écrite sans mécanisme derrière n'est qu'une intention.
 */
export async function couperAbonnement(tenantId: string, userId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE agenda_abonnements
          SET actif = false, derniere_lecture_le = NULL, dernier_lecteur = NULL, lectures = 0, maj_le = now()
        WHERE user_id = $1`,
      [userId],
    );
  });
}

export async function reglerSources(
  tenantId: string,
  userId: string,
  sources: readonly SourceAgendaId[],
): Promise<Abonnement | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `UPDATE agenda_abonnements SET sources = $2, maj_le = now() WHERE user_id = $1 RETURNING ${COLONNES}`,
      [userId, [...sources]],
    );
    return rows[0] ? enAbonnement(rows[0]) : null;
  });
}

/** Le domaine de l'espace (`acme.node-os.fr`) : c'est sur lui que vit le lien. */
export async function siteDeLEspace(tenantId: string): Promise<string | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ frappe_site: string | null }>(`SELECT frappe_site FROM tenants WHERE id = $1`, [
      tenantId,
    ]);
    return rows[0]?.frappe_site ?? null;
  });
}

/** Ce que la route de lecture doit savoir de la personne, en UNE requête. */
export interface Lecteur {
  courriel: string;
  estDirigeant: boolean;
  plan: PlanId;
  entreprise: string;
  site: string;
  sources: SourceAgendaId[];
}

/**
 * La personne derrière un lien — ou `null` si le lien ne vaut plus rien.
 *
 * Tout ce qui invalide un lien est vérifié ICI, dans la même requête : la
 * version (lien renouvelé), l'état (abonnement coupé), le compte (personne
 * désactivée). Un `null` ne dit pas lequel — la route répond 404 dans tous les
 * cas, et n'apprend rien à qui essaierait des liens.
 */
export async function lecteurDuLien(tenantId: string, userId: string, version: number): Promise<Lecteur | null> {
  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      email: string;
      role: string;
      plan: string;
      name: string;
      frappe_site: string | null;
      sources: string[];
    }>(
      `SELECT u.email, u.role, t.plan, t.name, t.frappe_site, a.sources
         FROM agenda_abonnements a
         JOIN users u   ON u.id = a.user_id
         JOIN tenants t ON t.id = a.tenant_id
        WHERE a.user_id = $1
          AND a.version = $2
          AND a.actif
          AND u.deactivated_at IS NULL`,
      [userId, version],
    );
    return rows[0] ?? null;
  });

  if (!ligne || !ligne.frappe_site || !isPlanId(ligne.plan)) return null;
  return {
    courriel: ligne.email.toLowerCase(),
    estDirigeant: ligne.role === "manager",
    plan: ligne.plan,
    entreprise: ligne.name,
    site: ligne.frappe_site,
    sources: sourcesValides(ligne.sources),
  };
}

/** Note qu'un agenda vient de lire le lien. Un échec ici ne doit jamais empêcher de servir le calendrier. */
export async function noterLecture(tenantId: string, userId: string, lecteur: string): Promise<void> {
  try {
    await withTenant(tenantId, async (tx) => {
      await tx.query(
        `UPDATE agenda_abonnements
            SET derniere_lecture_le = now(), dernier_lecteur = $2, lectures = lectures + 1
          WHERE user_id = $1`,
        [userId, lecteur.slice(0, 40)],
      );
    });
  } catch (err) {
    console.error("[agenda] lecture non notée", err);
  }
}
