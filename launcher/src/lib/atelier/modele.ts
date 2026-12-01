import type { NiveauIA } from "@/config/modeles-ia";

/**
 * Le niveau de l'atelier.
 *
 * ── Pourquoi un NIVEAU et plus un modèle ──────────────────────────────────
 *
 * Ce fichier nommait `mistral-large-latest`, puis `ministral-14b-latest`, au fil
 * de ce que la clé acceptait. C'était déjà le symptôme : figer un identifiant
 * ici, c'est promettre qu'il restera appelable — ce que rien ne garantit, comme
 * le 403 sur `mistral-large` l'a montré sur les deux chaînes du produit à la
 * fois.
 *
 * ⚠️  `besoinOutils` n'est PAS un détail. Un modèle sans appel de fonction ne
 *     produirait aucun outil : l'agent répondrait poliment DE MÉMOIRE, ce que ce
 *     module existe précisément pour supprimer — et rien ne le signalerait, ni
 *     erreur, ni journal. Le régulateur écarte donc d'office ceux qui n'en sont
 *     pas capables.
 *
 * « moyen » et non « fort » : le travail de l'atelier est d'enchaîner des outils
 * sur des données réelles, pas de rédiger une analyse. Le niveau fort reste pour
 * ce qui produit du texte de fond — l'analyse de réunion, par exemple.
 */
export const NIVEAU_ATELIER: NiveauIA = "moyen";
