import { A, fabriquer, IconePointage } from "@/components/icones-logiciels";

/**
 * Les icônes des Paramètres (21/10/2026), dessinées dans la même grille que
 * celles des logiciels (`icones-logiciels.ts`) : 24 × 24, trait de 1,75, un
 * aplat à 30 %. Elles remplacent les symboles lucide sur dégradés.
 */

/** Mon profil : le portrait dans son médaillon. */
export const IconeProfil = fabriquer("IconeProfil", [
  ["circle", { cx: "12", cy: "12", r: "9", ...A }],
  ["circle", { cx: "12", cy: "12", r: "9" }],
  ["circle", { cx: "12", cy: "10", r: "3" }],
  ["path", { d: "M6.6 18.3c1.2-2.3 3.1-3.5 5.4-3.5s4.2 1.2 5.4 3.5" }],
]);

/** Boîtes mail : le bac de réception. */
export const IconeBoites = fabriquer("IconeBoites", [
  ["path", { d: "M3 13h5l1.5 2.5h5L16 13h5v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", ...A }],
  ["path", { d: "M3 13 5.5 5.5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }],
  ["path", { d: "M3 13h5l1.5 2.5h5L16 13h5" }],
]);

/** Application de bureau : l'ordinateur portable. */
export const IconeBureau = fabriquer("IconeBureau", [
  ["rect", { x: "4", y: "5", width: "16", height: "11", rx: "1.5", ...A }],
  ["rect", { x: "4", y: "5", width: "16", height: "11", rx: "1.5" }],
  ["path", { d: "M2 19.5h20" }],
]);

/** Support : la bouée. */
export const IconeSupport = fabriquer("IconeSupport", [
  ["circle", { cx: "12", cy: "12", r: "8.5", ...A }],
  ["circle", { cx: "12", cy: "12", r: "8.5" }],
  ["circle", { cx: "12", cy: "12", r: "3.5" }],
  ["path", { d: "m6 6 3.5 3.5M14.5 14.5 18 18M18 6l-3.5 3.5M9.5 14.5 6 18" }],
]);

/** Membres et rôles : deux personnes, l'une devant l'autre. */
export const IconeEquipe = fabriquer("IconeEquipe", [
  ["circle", { cx: "16.3", cy: "8.3", r: "2.6", ...A }],
  ["path", { d: "M13 17.5c.6-2.4 1.8-3.7 3.3-3.7s2.9 1.3 3.7 3.7z", ...A }],
  ["circle", { cx: "9", cy: "9", r: "3" }],
  ["path", { d: "M3.5 19c.9-3 2.9-4.6 5.5-4.6s4.6 1.6 5.5 4.6" }],
]);

/** Accès aux écrans : la fenêtre et son cadenas. */
export const IconeAcces = fabriquer("IconeAcces", [
  ["path", { d: "M10.5 15H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4" }],
  ["path", { d: "M3 7.5h14" }],
  ["rect", { x: "12.5", y: "13", width: "8.5", height: "7", rx: "1.5", ...A }],
  ["rect", { x: "12.5", y: "13", width: "8.5", height: "7", rx: "1.5" }],
  ["path", { d: "M14.75 13v-1.5a2 2 0 0 1 4 0V13" }],
]);

/** Consommation : trois barres qui montent. */
export const IconeConsommation = fabriquer("IconeConsommation", [
  ["rect", { x: "4", y: "12", width: "3.6", height: "8", rx: "1", ...A }],
  ["rect", { x: "10.2", y: "8", width: "3.6", height: "12", rx: "1" }],
  ["rect", { x: "16.4", y: "4", width: "3.6", height: "16", rx: "1", ...A }],
  ["rect", { x: "16.4", y: "4", width: "3.6", height: "16", rx: "1" }],
]);

/** Abonnement et crédits : la carte. */
export const IconeAbonnement = fabriquer("IconeAbonnement", [
  ["rect", { x: "3", y: "9", width: "18", height: "3", ...A }],
  ["rect", { x: "3", y: "5.5", width: "18", height: "13", rx: "2.5" }],
  ["path", { d: "M6.5 15.5h4" }],
]);

/** Votre entreprise : le bâtiment et son annexe. */
export const IconeEntreprise = fabriquer("IconeEntreprise", [
  ["rect", { x: "15", y: "10", width: "5", height: "11", ...A }],
  ["path", { d: "M4.5 21V5a1 1 0 0 1 1-1h8.5a1 1 0 0 1 1 1v16M15 10h4a1 1 0 0 1 1 1v10M3 21h18" }],
  ["path", { d: "M8 8h.5M11 8h.5M8 11.5h.5M11 11.5h.5M8.5 21v-3.5h2.5V21", strokeWidth: 2 }],
]);

/** Votre métier : la caisse à outils. */
export const IconeMetier = fabriquer("IconeMetier", [
  ["rect", { x: "3", y: "12", width: "18", height: "7.5", rx: "2", ...A }],
  ["rect", { x: "3", y: "7.5", width: "18", height: "12", rx: "2" }],
  ["path", { d: "M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3 12h18M10.5 12v2h3v-2" }],
]);

/** Facturation électronique : la facture qui part. */
export const IconeFactureElectronique = fabriquer("IconeFactureElectronique", [
  ["path", { d: "M6 3h7l4 4v4.5H6z", ...A }],
  ["path", { d: "M17 11V7l-4-4H6a1 1 0 0 0-1 1v15.5a1 1 0 0 0 1 1h6" }],
  ["path", { d: "M13 3v4h4M8 10h4M8 13.5h3" }],
  ["path", { d: "M14 17h7M18.5 14.5 21 17l-2.5 2.5" }],
]);

/** Confidentialité des séances : le bouclier et sa serrure. */
export const IconeSeances = fabriquer("IconeSeances", [
  ["path", { d: "M12 3 19 5.8v5.4c0 4.4-3 7.8-7 9.3-4-1.5-7-4.9-7-9.3V5.8z", ...A }],
  ["path", { d: "M12 3 19 5.8v5.4c0 4.4-3 7.8-7 9.3-4-1.5-7-4.9-7-9.3V5.8z" }],
  ["circle", { cx: "12", cy: "10.5", r: "1.7" }],
  ["path", { d: "M12 12.2v3.3" }],
]);

/** Supprimer l'espace : la corbeille. */
export const IconeSuppression = fabriquer("IconeSuppression", [
  ["path", { d: "M6.5 7h11l-.9 12.2a1.5 1.5 0 0 1-1.5 1.3H8.9a1.5 1.5 0 0 1-1.5-1.3z", ...A }],
  ["path", { d: "M4.5 7h15M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2" }],
  ["path", { d: "m6.5 7 .9 12.2a1.5 1.5 0 0 0 1.5 1.3h6.2a1.5 1.5 0 0 0 1.5-1.3L17.5 7M10.2 11v5.5M13.8 11v5.5" }],
]);

export { IconePointage };
