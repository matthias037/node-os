import { planAllows, type FeatureId, type PlanId } from "@/config/plans";

/**
 * D'où l'on parle à l'agent : l'Atelier, ou l'assistant d'un logiciel.
 *
 * ── Pourquoi une liste FERMÉE ───────────────────────────────────────────────
 *
 * L'origine décide de trois choses : le forfait exigé, les outils déclarés au
 * modèle, et le motif inscrit au journal des crédits. Une origine libre —
 * envoyée par le navigateur et crue sur parole — permettrait de se faire servir
 * l'assistant d'un logiciel absent du forfait en changeant un mot de la requête.
 *
 * ⚠️  PUR : importé par les routes, par la boucle et par le panneau.
 */
export const ORIGINES = ["atelier", "crm", "erp", "rh", "gantt", "mail", "sessions", "growth"] as const;

export type Origine = (typeof ORIGINES)[number];
export type Logiciel = Exclude<Origine, "atelier">;

export function estOrigine(v: unknown): v is Origine {
  return typeof v === "string" && (ORIGINES as readonly string[]).includes(v);
}

interface DefinitionLogiciel {
  /** Le nom que la personne lit dans le hub. */
  nom: string;
  /**
   * La fonctionnalité de forfait exigée : celle du LOGICIEL, jamais « autopilot ».
   * L'assistant du CRM appartient à qui a le CRM.
   */
  feature: FeatureId;
  /** Les préfixes d'adresse dont ce logiciel possède les écrans. */
  bases: readonly string[];
}

export const LOGICIELS: Record<Logiciel, DefinitionLogiciel> = {
  crm: { nom: "CRM", feature: "crm", bases: ["crm"] },
  erp: { nom: "Gestion", feature: "erp", bases: ["erp"] },
  rh: { nom: "Ressources humaines", feature: "rh", bases: ["rh"] },
  gantt: { nom: "Projets", feature: "gantt", bases: ["gantt"] },
  mail: { nom: "Messagerie", feature: "mail", bases: ["mail"] },
  sessions: { nom: "Sessions IA", feature: "sessions", bases: ["sessions"] },
  // L'assistant marketing vit dans Growth Engine : il cherche sur le web, crée
  // les fiches et prépare les messages. Il n'a pas d'écrans à lui dans le
  // registre — une séquence se règle dans son formulaire.
  growth: { nom: "Marketing", feature: "growth", bases: ["growth"] },
};

/** Le forfait qui ouvre cette origine. */
export function featureDe(origine: Origine): FeatureId {
  return origine === "atelier" ? "autopilot" : LOGICIELS[origine].feature;
}

/** Le nom montré à la personne : « Atelier », « CRM », « Gestion »… */
export function nomDeLOrigine(origine: string): string {
  if (origine === "atelier") return "Atelier";
  return estOrigine(origine) ? LOGICIELS[origine as Logiciel].nom : origine;
}

/**
 * Le motif inscrit au journal des crédits pour un tour de travail.
 *
 * `atelier` reste `atelier` : c'est la clé sous laquelle les consommations
 * passées sont déjà écrites, et le journal est en ajout seul.
 */
export function motifCredits(origine: string): string {
  return origine === "atelier" ? "atelier" : `assistant_${origine}`;
}

/**
 * Les logiciels compris dans un forfait, en préfixes d'adresse.
 *
 * Le calcul était recopié dans les six gabarits ; il sert désormais aussi à la
 * boucle, qui ne décrit au modèle que les logiciels que le client a.
 */
export function basesDuForfait(plan: PlanId): string[] {
  return (Object.keys(LOGICIELS) as Logiciel[])
    .filter((l) => planAllows(plan, LOGICIELS[l].feature))
    .flatMap((l) => [...LOGICIELS[l].bases]);
}
