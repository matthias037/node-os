import { A, fabriquer } from "@/components/icones-logiciels";

/**
 * Les icônes des métiers, dessinées pour eux (23/10/2026).
 *
 * Demande de Matthias, devant le menu « Métiers » : « laisse les icônes des
 * différents métiers en noir et blanc et améliore-les ». Les métiers portaient
 * des symboles lucide génériques — un engrenage pour l'usinage, une flamme pour
 * la chaudronnerie, une mallette pour le conseil. Chacun a maintenant l'OBJET
 * de son atelier : la fraise dans sa pièce, la poutrelle, le moule et son
 * injection, le bocal, la benne, le mur de briques…
 *
 * Même grammaire que les icônes des logiciels (`icones-logiciels.ts`) : grille
 * de 24, trait de 1,75 à bouts ronds, et un seul aplat à 30 % pour la
 * profondeur. Elles prennent la couleur du texte : noires sur blanc dans le
 * menu, blanches sur leur dégradé dans le logiciel.
 */

/** Usinage & mécanique : la fraise qui entre dans sa pièce. */
export const IconeUsinage = fabriquer("IconeUsinage", [
  ["rect", { x: "9.25", y: "2.5", width: "5.5", height: "4", rx: "1" }],
  ["path", { d: "M10.25 6.5h3.5v6.5l-1.75 1.5-1.75-1.5z", ...A }],
  ["path", { d: "M10.25 6.5h3.5v6.5l-1.75 1.5-1.75-1.5z" }],
  ["path", { d: "m10.4 9.4 3.2-1.3M10.4 12l3.2-1.3", strokeWidth: 1.4 }],
  ["path", { d: "M3 21v-5.5h5.5v2.5h7v-2.5H21V21z", ...A }],
  ["path", { d: "M3 21v-5.5h5.5v2.5h7v-2.5H21V21z" }],
]);

/** Chaudronnerie & métallerie : la poutrelle, et les étincelles de la soudure. */
export const IconeChaudronnerie = fabriquer("IconeChaudronnerie", [
  ["path", { d: "M3 5h13v2.75h-4.75v8.5H16V19H3v-2.75h4.75v-8.5H3z", ...A }],
  ["path", { d: "M3 5h13v2.75h-4.75v8.5H16V19H3v-2.75h4.75v-8.5H3z" }],
  ["path", { d: "m18.5 9 2-1.5M19 12h2.5M18.5 15l2 1.5", strokeWidth: 1.5 }],
]);

/** Assemblage & série : les mêmes pièces, à la file, sur le convoyeur. */
export const IconeSerie = fabriquer("IconeSerie", [
  ["rect", { x: "3", y: "8.5", width: "5", height: "5", rx: "1" }],
  ["rect", { x: "9.5", y: "8.5", width: "5", height: "5", rx: "1", ...A }],
  ["rect", { x: "9.5", y: "8.5", width: "5", height: "5", rx: "1" }],
  ["rect", { x: "16", y: "8.5", width: "5", height: "5", rx: "1" }],
  ["path", { d: "M3 16h18" }],
  ["circle", { cx: "6", cy: "18.75", r: "1.25" }],
  ["circle", { cx: "12", cy: "18.75", r: "1.25" }],
  ["circle", { cx: "18", cy: "18.75", r: "1.25" }],
]);

/** Plasturgie & composites : le moule ouvert, et la pièce moulée qui en sort. */
export const IconePlasturgie = fabriquer("IconePlasturgie", [
  ["path", { d: "M3 5h4.5v4.5H6v5h1.5V19H3z" }],
  ["path", { d: "M21 5h-4.5v4.5H18v5h-1.5V19H21z" }],
  ["rect", { x: "9.75", y: "9.5", width: "4.5", height: "5", rx: "1", ...A }],
  ["rect", { x: "9.75", y: "9.5", width: "4.5", height: "5", rx: "1" }],
  ["path", { d: "M12 2.5v4.5" }],
  ["path", { d: "M8.5 21.5h7" }],
]);

/** Agroalimentaire : le bocal fermé et son étiquette. */
export const IconeAgroalimentaire = fabriquer("IconeAgroalimentaire", [
  ["rect", { x: "7", y: "2.5", width: "10", height: "3.5", rx: "1" }],
  ["path", { d: "M8 6h8v1.4a4.5 4.5 0 0 1 3 4.25V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7.35A4.5 4.5 0 0 1 8 7.4z" }],
  ["rect", { x: "5", y: "12", width: "14", height: "5.5", ...A }],
  ["path", { d: "M5 12h14M5 17.5h14" }],
]);

/** Carrosserie industrielle : le camion et sa benne levée. */
export const IconeCarrosserieIndustrielle = fabriquer("IconeCarrosserieIndustrielle", [
  ["path", { d: "M3.5 14.5 5.2 7.2l9 2.6-1.2 4.7z", ...A }],
  ["path", { d: "M3.5 14.5 5.2 7.2l9 2.6-1.2 4.7z" }],
  ["path", { d: "M15.5 16.5v-6h3l2.5 3.2v2.8" }],
  ["path", { d: "M2.5 16.5h18.5" }],
  ["circle", { cx: "7", cy: "18.5", r: "2" }],
  ["circle", { cx: "17", cy: "18.5", r: "2" }],
]);

/** Autre atelier : la caisse à outils, sa poignée d'un bord à l'autre. */
export const IconeAtelier = fabriquer("IconeAtelier", [
  ["path", { d: "M6.5 8.5V5.5h11v3" }],
  ["rect", { x: "3", y: "8.5", width: "18", height: "4.5", rx: "1.5", ...A }],
  ["rect", { x: "3", y: "8.5", width: "18", height: "11.5", rx: "2" }],
  ["path", { d: "M3 13h18M7 12v2.5M17 12v2.5" }],
]);

/** Carrosserie & réparation auto : la voiture, et l'éclat de la peinture refaite. */
export const IconeCarrosserie = fabriquer("IconeCarrosserie", [
  ["path", { d: "M8.3 11.5 9.9 8.3c.2-.4.6-.6 1-.6h3.6c.4 0 .8.2 1 .5l2.2 3.3z", ...A }],
  ["path", { d: "M3 17v-3.3c0-.6.4-1.1 1-1.3l3.6-.9 2.3-4.2c.2-.4.6-.6 1-.6h4.3c.4 0 .8.2 1 .5l2.8 4.3 1.6.5c.6.2 1 .7 1 1.3V17" }],
  ["path", { d: "M9 17h6" }],
  ["circle", { cx: "6.75", cy: "17", r: "2" }],
  ["circle", { cx: "17.25", cy: "17", r: "2" }],
  ["path", { d: "M19.5 1.8c.3 1.3.7 1.7 2 2-1.3.3-1.7.7-2 2-.3-1.3-.7-1.7-2-2 1.3-.3 1.7-.7 2-2z", fill: "currentColor", strokeWidth: 1 }],
]);

/** Bâtiment & travaux : le mur de briques, appareillé. */
export const IconeBatiment = fabriquer("IconeBatiment", [
  ["rect", { x: "3", y: "4.5", width: "18", height: "15", rx: "1.5" }],
  ["rect", { x: "9", y: "9.5", width: "6", height: "5", ...A }],
  ["path", { d: "M3 9.5h18M3 14.5h18M9 4.5v5M15 4.5v5M6 9.5v5M12 9.5v5M18 9.5v5M9 14.5v5M15 14.5v5" }],
]);

/** Négoce & commerce : la boutique et son store. */
export const IconeNegoce = fabriquer("IconeNegoce", [
  ["path", { d: "M3 9 4.6 4h14.8L21 9z", ...A }],
  ["path", { d: "M3 9 4.6 4h14.8L21 9" }],
  ["path", { d: "M3 9a2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0 2.25 2.25 0 0 0 4.5 0" }],
  ["path", { d: "M4.5 11.5V20h15v-8.5" }],
  ["path", { d: "M10 20v-5h4v5" }],
]);

/** Conseil & services : le tableau de la réunion, et la courbe qui monte. */
export const IconeConseil = fabriquer("IconeConseil", [
  ["rect", { x: "3", y: "3.5", width: "18", height: "11.5", rx: "1.5", ...A }],
  ["rect", { x: "3", y: "3.5", width: "18", height: "11.5", rx: "1.5" }],
  ["path", { d: "m6.5 11.5 3.2-3.2 2.6 2 4.7-4.3" }],
  ["path", { d: "m8 21 2.5-6M16 21l-2.5-6" }],
]);

/** Assurance & courtage : le parapluie. */
export const IconeAssurance = fabriquer("IconeAssurance", [
  ["path", { d: "M2.5 12a9.5 9.5 0 0 1 19 0c-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0z", ...A }],
  ["path", { d: "M2.5 12a9.5 9.5 0 0 1 19 0c-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0-1.3-1-2.5-1-3.8 0z" }],
  ["path", { d: "M12 2.5V1.5M12 12v6.75a2.25 2.25 0 0 1-4.5 0" }],
]);

/** Immobilier : la maison, et le panneau de l'agence devant. */
export const IconeImmobilier = fabriquer("IconeImmobilier", [
  ["path", { d: "M2.5 11.5 9 5.5l6.5 6" }],
  ["path", { d: "M4 10.2V20h10v-9.8" }],
  ["rect", { x: "7.5", y: "15", width: "3", height: "5", ...A }],
  ["path", { d: "M7.5 20v-5h3v5" }],
  ["path", { d: "M19 21v-7" }],
  ["rect", { x: "16", y: "9", width: "6", height: "5", rx: "1", ...A }],
  ["rect", { x: "16", y: "9", width: "6", height: "5", rx: "1" }],
]);
