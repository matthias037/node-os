/**
 * D'une mesure brute au logiciel qu'elle concerne (25/10/2026).
 *
 * Demande de Matthias : « mets à jour la page admin pour avoir accès aux
 * statistiques de mes différents logiciels, avec les comptes ». Trois mesures
 * existaient déjà, chacune avec ses propres noms :
 *   • `vues_ecrans.application` — `crm`, `erp`, `gantt`… (les Projets
 *     s'appellent encore `gantt` dans la mesure) ;
 *   • `llm_usage.feature` — `assistant:crm`, `agent:erp`, `marches-fiche`,
 *     `atelier`, `documents`… (relevé dans le code le 25/10/2026, voir
 *     chaque ligne ci-dessous) ;
 *   • `audience_publique.chemin` — `/logiciels/<id>`, `/cad`.
 * Ce module les ramène aux identifiants de `LOGICIELS` (`config/vitrine`).
 *
 * PUR : ni base ni réseau. `tests/admin-logiciels.test.mts` le vérifie.
 */

/** Les applications de la mesure d'écrans qui appartiennent à chaque logiciel. */
export const APPLICATIONS_DU_LOGICIEL: Readonly<Record<string, readonly string[]>> = {
  crm: ["crm"],
  erp: ["erp"],
  rh: ["rh"],
  projets: ["gantt"],
  mail: ["mail"],
  sessions: ["sessions"],
  marketseek: ["marketseek"],
  growth: ["growth"],
  discussions: ["discussions"],
  // Sans écrans mesurés : leur activité se lit ailleurs (`ACTIVITE_DU_LOGICIEL`).
  conversation: [],
  autopilot: [],
  pointage: [],
};

/** Ce qui dit l'activité d'un logiciel qui n'enregistre pas ses écrans. */
export const ACTIVITE_DU_LOGICIEL: Readonly<Record<string, string>> = {
  conversation: "Conversations ouvertes",
  autopilot: "Tâches exécutées",
  pointage: "Bornes en service",
};

/** Le logiciel d'une application de la mesure d'écrans, ou `null` (`os`, l'accueil). */
export function logicielDeLApplication(application: string): string | null {
  for (const [id, applications] of Object.entries(APPLICATIONS_DU_LOGICIEL)) {
    if (applications.includes(application)) return id;
  }
  return null;
}

/**
 * Le logiciel d'une fonction facturée à l'IA, ou `null` si elle n'en a pas
 * (elle est alors comptée « hors logiciel », jamais perdue).
 */
export function logicielDeLaFonction(feature: string): string | null {
  // `assistant:<origine>` (lib/atelier/boucle.ts) et `agent:<id>`
  // (api/internal/agent/usage) portent le nom de l'application.
  const prefixe = /^(?:assistant|agent):(.+)$/.exec(feature);
  if (prefixe) return logicielDeLApplication(prefixe[1]) ?? (prefixe[1] in APPLICATIONS_DU_LOGICIEL ? prefixe[1] : null);
  // Les marchés publics vivent dans le CRM (api/crm/marches, lib/marches/fiche-ia).
  if (feature === "marches" || feature.startsWith("marches-")) return "crm";
  // Les actions proposées sous un e-mail (lib/mail/propositions).
  if (feature === "mail_propositions") return "mail";
  // Les documents d'entreprise sont lus par la Conversation IA (lib/documents-entreprise).
  if (feature === "conversation" || feature === "documents") return "conversation";
  // L'atelier est celui d'Autopilot (lib/atelier/logiciels : origine « atelier » → autopilot).
  if (feature === "atelier") return "autopilot";
  if (feature === "marketseek" || feature === "sessions" || feature === "growth") return feature;
  return null;
}

/** Le chemin de la page publique d'un logiciel, compté par la fréquentation du site. */
export function cheminDuLogiciel(id: string): string {
  return `/logiciels/${id}`;
}

// ── NØDE CAD ────────────────────────────────────────────────────────────────

/**
 * Ce que coûte NØDE IA chez Mistral, au tarif de `mistral-large-latest` relevé
 * dans la console le 24/10/2026 (voir le commentaire d'`IA_NODE_CAD`,
 * `config/node-cad.ts`) : en euros par million de jetons. Une ESTIMATION —
 * la conso de NØDE CAD compte des jetons, pas des euros ; la lecture de plans
 * (OCR) n'y est pas chiffrée.
 */
export const TARIF_NODE_IA = {
  entreeParMillion: 0.43,
  sortieParMillion: 1.28,
  releveLe: "2026-10-24",
} as const;

export function coutNodeIaEuros(jetonsEntree: number, jetonsSortie: number): number {
  return (jetonsEntree / 1e6) * TARIF_NODE_IA.entreeParMillion + (jetonsSortie / 1e6) * TARIF_NODE_IA.sortieParMillion;
}

export type StatutNodeIa = "abonne" | "essai" | "essai-demande" | "essai-termine" | "impaye" | "sans";

export const LIBELLES_STATUT_NODE_IA: Readonly<Record<StatutNodeIa, string>> = {
  abonne: "Abonné",
  essai: "En essai",
  "essai-demande": "Essai demandé",
  "essai-termine": "Essai terminé",
  impaye: "Paiement en attente",
  sans: "Sans NØDE IA",
};
