/**
 * Les motifs du journal des crédits, dits en français.
 *
 * ── Ce que la personne lisait ──────────────────────────────────────────────
 *
 * L'écran de facturation affichait le code tel qu'il est écrit en base —
 * « agent_crm_generate_plan », « atelier », « chat_failed_refund » — et le
 * tableau de bord rangeait sous « Autres » tout ce qu'il ne reconnaissait pas :
 * Autopilot, MarketSeek, Growth, le paramétrage. La part « Autres » devenait la
 * plus grosse, et ne disait rien (relevé le 30/09/2026).
 *
 * ⚠️  PUR, et lu des DEUX côtés : par le navigateur pour afficher une ligne, par
 *     le serveur pour répartir une dépense. Un motif ajouté au produit s'ajoute
 *     ICI ; tant qu'il n'y est pas, il s'affiche tel quel plutôt que traduit de
 *     travers.
 */

const LOGICIELS: Record<string, string> = {
  crm: "CRM",
  erp: "Gestion",
  rh: "Ressources humaines",
  gantt: "Projets",
  mail: "Messagerie",
  sessions: "Sessions IA",
  growth: "Marketing",
};

interface Famille {
  /** Le début du motif, tel qu'il est écrit en base. */
  prefixe: string;
  /** Sous quel logiciel la dépense est rangée. */
  logiciel: (reste: string) => string;
  /** Ce que la ligne dit à la personne. */
  libelle: (reste: string) => string;
}

/** `crm_generate_plan` → `crm` : le logiciel est le premier mot connu. */
function cleDuLogiciel(reste: string): string {
  return Object.keys(LOGICIELS).find((k) => reste === k || reste.startsWith(`${k}_`)) ?? "";
}

/**
 * Ce motif est-il un REMBOURSEMENT ?
 *
 * Le mot peut ouvrir le reste (« rembourse », pour `atelier_rembourse`), le
 * fermer (« crm_failed ») ou se trouver au milieu (« echec_envoi ») : il se
 * cherche donc comme un mot entier, entre deux tirets bas ou aux bords.
 */
function rendu(reste: string): boolean {
  return /(^|_)(rembourse|failed|refund|echec|impossible)(_|$)/.test(reste);
}

// ⚠️  L'ORDRE COMPTE : le premier préfixe qui correspond gagne. « assistant_ »
//     et « agent_ » désignent tous deux l'assistant d'un logiciel — le second
//     est l'ancien chemin, dont les lignes restent au journal.
const FAMILLES: readonly Famille[] = [
  {
    prefixe: "assistant_",
    logiciel: (r) => LOGICIELS[cleDuLogiciel(r)] ?? "Assistants",
    libelle: (r) => {
      const nom = LOGICIELS[cleDuLogiciel(r)];
      const base = nom ? `Assistant ${nom}` : "Assistant";
      return rendu(r) ? `${base} — étape rendue` : `${base} — étape de travail`;
    },
  },
  {
    prefixe: "agent_",
    logiciel: (r) => LOGICIELS[cleDuLogiciel(r)] ?? "Assistants",
    libelle: (r) => {
      const nom = LOGICIELS[cleDuLogiciel(r)];
      const base = nom ? `Assistant ${nom}` : "Assistant";
      if (rendu(r)) return `${base} — réponse rendue`;
      if (r.endsWith("_generate_plan")) return `${base} — démarche`;
      if (r.endsWith("_daily_analysis")) return `${base} — analyse du jour`;
      return `${base} — réponse`;
    },
  },
  {
    prefixe: "atelier",
    logiciel: () => "Autopilot",
    libelle: (r) => (rendu(r) ? "Autopilot — étape rendue" : "Autopilot — étape de travail"),
  },
  {
    prefixe: "autopilot_",
    logiciel: () => "Autopilot",
    libelle: () => "Autopilot — tâche planifiée",
  },
  {
    prefixe: "chat",
    logiciel: () => "Conversation",
    libelle: (r) =>
      rendu(r) ? "Conversation — réponse rendue" : r.includes("max_effort") ? "Conversation — niveau approfondi" : "Conversation",
  },
  {
    prefixe: "sessions_",
    logiciel: () => "Sessions IA",
    libelle: (r) =>
      rendu(r)
        ? "Sessions IA — traitement rendu"
        : r.startsWith("transcription")
          ? "Sessions IA — transcription"
          : r.startsWith("analyse")
            ? "Sessions IA — analyse"
            : "Sessions IA",
  },
  {
    prefixe: "marketseek_",
    logiciel: () => "MarketSeek",
    libelle: (r) => (rendu(r) ? "MarketSeek — étude rendue" : r.startsWith("relance") ? "MarketSeek — relance d'étude" : "MarketSeek — étude"),
  },
  {
    prefixe: "growth_",
    logiciel: () => "Growth Engine",
    libelle: (r) =>
      rendu(r) ? "Growth Engine — rendu" : r.startsWith("redaction") ? "Growth Engine — rédaction" : "Growth Engine — message",
  },
  {
    prefixe: "onboarding_",
    logiciel: () => "Paramétrage",
    libelle: () => "Paramétrage assisté",
  },
];

function familleDe(motif: string): { famille: Famille; reste: string } | null {
  for (const famille of FAMILLES) {
    if (motif.startsWith(famille.prefixe)) {
      return { famille, reste: motif.slice(famille.prefixe.length).replace(/^_/, "") };
    }
  }
  return null;
}

/** Ce motif est-il une CONSOMMATION d'IA (ou son remboursement) ? */
export function estConsommation(motif: string): boolean {
  return familleDe(motif) !== null;
}

/**
 * La ligne du journal, telle que la personne la lit.
 *
 * Un motif inconnu — une recharge, un renouvellement, dont le texte est déjà
 * écrit en français — est rendu tel quel.
 */
export function libelleDuMotif(motif: string): string {
  const f = familleDe(motif);
  return f ? f.famille.libelle(f.reste) : motif;
}

/**
 * Un travail de l'agent, réuni sur une ligne (`historique.ts`) : « Assistant
 * CRM — travail de l'agent », et non « étape de travail », qui n'en est qu'une.
 */
export function libelleDuTravail(motif: string): string {
  const f = familleDe(motif);
  if (!f) return motif;
  if (f.famille.prefixe === "atelier") return "Autopilot — travail de l'agent";
  const nom = LOGICIELS[cleDuLogiciel(f.reste)];
  return `${nom ? `Assistant ${nom}` : "Assistant"} — travail de l'agent`;
}

/** Le logiciel sous lequel ranger cette dépense. */
export function logicielDuMotif(motif: string): string {
  const f = familleDe(motif);
  return f ? f.famille.logiciel(f.reste) : "Autres";
}

/**
 * Le même tri, pour une clause SQL : `reason ~ $n`.
 *
 * Sert à ne compter comme DÉPENSE que ce qui en est une. Un renouvellement de
 * forfait peut écrire un delta négatif — le solde ramené au montant du forfait —
 * et il était additionné aux crédits « consommés ».
 */
export const MOTIFS_DE_CONSOMMATION = `^(${FAMILLES.map((f) => f.prefixe).join("|")})`;
