import "server-only";

import type { VerificationDeBase, VerificationExercice } from "@/config/courses";
import type { Constatation } from "@/lib/accompagnement/constats";
import { withTenant } from "@/lib/db/tenant";
import { callMethodOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * Vérifier un exercice de formation : ce que la personne a FAIT, constaté dans
 * les données — pas ce qu'elle déclare.
 *
 * ── Trois conditions, et chacune compte ─────────────────────────────────────
 *
 *   • la fiche EXISTE (un compte, comme l'accompagnement) ;
 *   • c'est la PERSONNE qui l'a faite — un collègue qui crée la piste à sa
 *     place ne valide pas son exercice ;
 *   • elle l'a faite PENDANT l'exercice, depuis qu'il s'est ouvert : une piste
 *     créée l'an dernier ne prouve pas qu'on sait le faire aujourd'hui.
 *
 * Les mêmes trois réponses que les constats de l'accompagnement : fait, pas
 * fait, ou `null` — on n'a pas pu regarder (Frappe injoignable). L'écran dit
 * alors « impossible de vérifier pour l'instant », jamais « pas fait ».
 */

export interface Exercant {
  tenantId: string;
  userId: string;
  /** L'identifiant Frappe de la personne : le `owner` des fiches qu'elle crée. */
  frappeUser: string;
}

/**
 * La marge, en arrière, sur l'heure d'ouverture de l'exercice — pour Frappe.
 *
 * Frappe date ses fiches à l'heure de son SITE (Paris), sans fuseau ; l'heure
 * d'ouverture, elle, est un instant (UTC). Comparées telles quelles, une fiche
 * créée une minute après l'ouverture pourrait paraître plus ancienne. Trois
 * heures couvrent tous les écarts entre Paris et UTC, été comme hiver — au
 * prix d'accepter une fiche créée juste avant d'ouvrir l'exercice.
 */
export const MARGE_FRAPPE_MS = 3 * 60 * 60 * 1000;

/** `2026-10-19T08:00:00.000Z` moins la marge → `2026-10-19 05:00:00`, la forme de Frappe. */
export function depuisPourFrappe(debut: Date): string {
  return new Date(debut.getTime() - MARGE_FRAPPE_MS).toISOString().slice(0, 19).replace("T", " ");
}

const nombre = (n: number) => new Intl.NumberFormat("fr-FR").format(n);

function compte(n: number, [un, plusieurs]: readonly [string, string]): Constatation {
  return n > 0 ? { fait: true, detail: `${nombre(n)} ${n > 1 ? plusieurs : un}` } : { fait: false };
}

/**
 * Ce qui se compte dans la base de NØDE OS : ce qui est À LA PERSONNE (`$1`)
 * et date d'après l'ouverture de l'exercice (`$2`), et les mots pour le dire.
 */
const DE_BASE: Record<VerificationDeBase, { sql: string; mot: readonly [string, string] }> = {
  // Un échange avec un assistant, quel qu'il soit : celui du CRM range ses
  // conversations dans `atelier_conversations`, les autres (la Conversation IA,
  // la gestion, les RH…) dans `ia_conversations`. Une conversation reprise
  // pendant l'exercice compte : c'est la date du dernier échange qui est lue.
  assistant: {
    sql: "SELECT (SELECT count(*) FROM atelier_conversations WHERE auteur = $1 AND maj_le >= $2) + (SELECT count(*) FROM ia_conversations WHERE auteur = $1 AND maj_le >= $2) AS n",
    mot: ["conversation avec un assistant", "conversations avec un assistant"],
  },
  // La Conversation IA elle-même (`/conversation`), pas l'assistant d'un logiciel.
  conversation: {
    sql: "SELECT count(*) AS n FROM ia_conversations WHERE auteur = $1 AND module = 'conversation' AND maj_le >= $2",
    mot: ["conversation", "conversations"],
  },
  // Son réglage personnel, ou celui de l'entreprise s'il l'a modifié lui-même.
  "preferences-ia": {
    sql: "SELECT count(*) AS n FROM ai_preferences WHERE (user_id = $1 OR (user_id IS NULL AND updated_by = $1)) AND updated_at >= $2",
    mot: ["réglage enregistré", "réglages enregistrés"],
  },
  // Raccordée par lui pendant l'exercice — ou déjà à son nom : une boîte que
  // le Dirigeant a raccordée pour lui ne se raccorde pas deux fois.
  messagerie: {
    sql: "SELECT count(*) AS n FROM mail_boites WHERE (cree_par = $1 AND created_at >= $2) OR proprietaire = $1",
    mot: ["boîte raccordée", "boîtes raccordées"],
  },
  pointage: {
    sql: "SELECT count(*) AS n FROM pointage_bornes WHERE installee_par = $1 AND cree_le >= $2",
    mot: ["borne installée", "bornes installées"],
  },
  planning: {
    sql: "SELECT count(*) AS n FROM planning_creneaux WHERE cree_par = $1 AND cree_le >= $2",
    mot: ["créneau posé", "créneaux posés"],
  },
  sessions: {
    sql: "SELECT count(*) AS n FROM ia_sessions WHERE user_id = $1 AND created_at >= $2",
    mot: ["enregistrement", "enregistrements"],
  },
  autopilot: {
    sql: "SELECT count(*) AS n FROM autopilot_taches WHERE createur = $1 AND cree_le >= $2",
    mot: ["automatisation programmée", "automatisations programmées"],
  },
  // SON lien d'agenda : un seul par personne. L'avoir, c'est l'avoir fait.
  agenda: {
    sql: "SELECT count(*) AS n FROM agenda_abonnements WHERE user_id = $1 AND actif AND $2::timestamptz IS NOT NULL",
    mot: ["lien d'agenda actif", "liens d'agenda actifs"],
  },
  marketseek: {
    sql: "SELECT count(*) AS n FROM marketseek_etudes WHERE user_id = $1 AND cree_le >= $2",
    mot: ["étude lancée", "études lancées"],
  },
  growth: {
    sql: "SELECT count(*) AS n FROM growth_sequences WHERE createur = $1 AND cree_le >= $2",
    mot: ["séquence préparée", "séquences préparées"],
  },
  equipe: {
    sql: "SELECT count(*) AS n FROM invitations WHERE invited_by = $1 AND created_at >= $2",
    mot: ["invitation envoyée", "invitations envoyées"],
  },
  discussions: {
    sql: "SELECT count(*) AS n FROM discussion_salons WHERE cree_par = $1 AND cree_le >= $2",
    mot: ["discussion ouverte", "discussions ouvertes"],
  },
};

export async function verifierExercice(
  verification: VerificationExercice,
  qui: Exercant,
  debut: Date,
): Promise<Constatation> {
  try {
    if ("base" in verification) {
      const { sql, mot } = DE_BASE[verification.base];
      const n = await withTenant(qui.tenantId, async (tx) => {
        const { rows } = await tx.query<{ n: string | number }>(sql, [qui.userId, debut]);
        return Number(rows[0]?.n ?? 0);
      });
      return compte(n, mot);
    }
    const n = await callMethodOnTarget<number>(await resolveTenantTarget(qui.tenantId), "frappe.client.get_count", {
      doctype: verification.fiche,
      filters: [
        ...(verification.filtres ?? []),
        ["owner", "=", qui.frappeUser],
        ["creation", ">=", depuisPourFrappe(debut)],
      ],
    });
    return compte(Number(n) || 0, verification.mot);
  } catch (err) {
    console.error("[formations] vérification impossible", err);
    return { fait: null };
  }
}
