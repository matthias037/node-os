import type { NatureFacture } from "@/lib/facturation-electronique/en16931";

/**
 * Ce que la facturation électronique a besoin de savoir de l'ENTREPRISE qui
 * émet, et qu'ERPNext ne sait pas dire.
 *
 * ── Trois réglages, trois conséquences ──────────────────────────────────────
 *
 *   • le SIREN : l'identité du vendeur dans l'annuaire, sans laquelle aucune
 *     facture ne part ;
 *   • le régime de TVA : il fixe le calendrier des déclarations à
 *     l'administration, et la franchise en base exonère TOUTE la facture, avec
 *     sa mention (art. 293 B du CGI) ;
 *   • la nature de l'activité : elle donne le cadre de facturation (`B1`, `S1`,
 *     `M1`) et décide si les ENCAISSEMENTS se déclarent — c'est le cas des
 *     prestations de services, pas des ventes de biens.
 *
 * Les valeurs sont celles qu'on ÉCRIT dans le champ `Select` de la société :
 * elles voyagent telles quelles entre l'écran, la route et Frappe. Les changer
 * orphelinerait les sociétés déjà réglées.
 */

export const REGIMES_TVA = [
  { valeur: "Franchise en base", libelle: "Franchise en base (pas de TVA facturée)" },
  { valeur: "Réel simplifié", libelle: "Réel simplifié" },
  { valeur: "Réel normal mensuel", libelle: "Réel normal, déclaration mensuelle" },
  { valeur: "Réel normal trimestriel", libelle: "Réel normal, déclaration trimestrielle" },
] as const;

export const NATURES_ACTIVITE = [
  { valeur: "Services", libelle: "Des prestations de services" },
  { valeur: "Biens", libelle: "Des biens, des marchandises" },
  { valeur: "Mixte", libelle: "Les deux" },
] as const;

export type RegimeTva = (typeof REGIMES_TVA)[number]["valeur"];
export type NatureActivite = (typeof NATURES_ACTIVITE)[number]["valeur"];

export function regimeValide(v: unknown): v is RegimeTva {
  return REGIMES_TVA.some((r) => r.valeur === v);
}

export function natureValide(v: unknown): v is NatureActivite {
  return NATURES_ACTIVITE.some((n) => n.valeur === v);
}

/** Le vendeur ne facture pas de TVA : toute la facture est exonérée. */
export function enFranchise(regime: string | null | undefined): boolean {
  return regime === "Franchise en base";
}

/**
 * Le modèle de TVA qui doit être celui « par défaut » des devis et des
 * factures, d'après le régime — ou `null` s'il n'y a rien à changer.
 *
 * ── Le défaut que ceci ferme (14/10/2026) ──────────────────────────────────
 *
 * Une entreprise en franchise en base gardait « TVA 20 % » par défaut : ses
 * devis et ses factures partaient avec 20 % de TVA, que seule la facture
 * électronique retirait (`depuis-erpnext.ts`) — le PDF, les totaux et la
 * comptabilité disaient le contraire. Relevé dans l'espace du propriétaire,
 * lui-même en franchise.
 *
 * Franchise : « Exonéré de TVA ». Régime réel : le choix de l'entreprise n'est
 * pas touché — un artisan peut avoir mis 10 % par défaut — SAUF s'il est resté
 * sur « Exonéré », la même erreur à l'envers : retour à « TVA 20 % ». Régime
 * pas encore précisé : rien.
 */
export function modeleTvaParDefaut(
  regime: string | null | undefined,
  modeles: ReadonlyArray<{ nom: string; parDefaut: boolean }>,
): string | null {
  if (!regime) return null;
  const exonere = modeles.find((m) => m.nom.startsWith("Exonéré de TVA"))?.nom;
  const normal = modeles.find((m) => /^TVA 20\s?%/.test(m.nom))?.nom;
  const actuel = modeles.find((m) => m.parDefaut)?.nom;
  const cible = enFranchise(regime) ? exonere : actuel !== undefined && actuel === exonere ? normal : undefined;
  return cible && cible !== actuel ? cible : null;
}

/** La nature de l'activité, telle que le modèle de facture l'attend. */
export function natureFacture(nature: string | null | undefined): NatureFacture | null {
  if (nature === "Services") return "services";
  if (nature === "Biens") return "biens";
  if (nature === "Mixte") return "mixte";
  return null;
}
