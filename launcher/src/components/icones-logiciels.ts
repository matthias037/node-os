import { createElement, forwardRef } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

/**
 * Les icônes des logiciels NØDE OS, dessinées pour eux (21/10/2026).
 *
 * Demande de Matthias : des icônes « moins générées par IA ». Les tuiles
 * portaient des symboles génériques (lucide) blancs sur des dégradés à trois
 * couleurs — la signature de mille pages faites à la chaîne. Chaque logiciel a
 * maintenant SON objet : la fiche contact du CRM, la facture et sa pièce de
 * l'ERP, le badge des RH, les barres du planning, la borne du pointage…
 *
 * Même grille partout (24 × 24, trait de 1,75, bouts arrondis) et deux valeurs
 * seulement : le trait plein et un aplat à 30 %, qui donne la profondeur sans
 * reflet. Même contrat qu'une icône lucide (`className`, `strokeWidth`) : les
 * écrans existants les prennent telles quelles. Écrit sans JSX (fichier `.ts`) :
 * la configuration des logiciels l'importe, et les tests la lisent sans compilateur.
 */
type Trace = ReadonlyArray<readonly [string, Record<string, string | number>]>;

export function fabriquer(nom: string, dessin: Trace): LucideIcon {
  const Icone = forwardRef<SVGSVGElement, LucideProps>(
    ({ className, strokeWidth = 1.75, size, color = "currentColor", ...reste }, ref) =>
      createElement(
        "svg",
        {
          ref,
          xmlns: "http://www.w3.org/2000/svg",
          viewBox: "0 0 24 24",
          width: size ?? 24,
          height: size ?? 24,
          fill: "none",
          stroke: color,
          strokeWidth,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          className,
          ...reste,
        },
        ...dessin.map(([balise, attributs], i) => createElement(balise, { key: i, ...attributs })),
      ),
  );
  Icone.displayName = nom;
  return Icone as LucideIcon;
}

/** L'aplat : la seconde valeur, sans trait. */
export const A = { fill: "currentColor", fillOpacity: 0.3, stroke: "none" };

/** NØDE Mail : une enveloppe devant une autre — plusieurs boîtes. */
export const IconeMail = fabriquer(
  "IconeMail",
  [
    ["rect", { x: "7", y: "3.5", width: "14", height: "10.5", rx: "2", ...A }],
    ["rect", { x: "3", y: "8", width: "14.5", height: "11", rx: "2" }],
    ["path", { d: "M3.6 9.2 10.25 14l6.65-4.8" }],
  ],
);

/** CRM : la fiche d'un contact, avec son onglet de classeur. */
export const IconeCrm = fabriquer(
  "IconeCrm",
  [
    ["rect", { x: "7", y: "3", width: "7", height: "3.5", rx: "1", ...A }],
    ["rect", { x: "3", y: "5.5", width: "18", height: "14", rx: "2.5" }],
    ["circle", { cx: "9", cy: "11.2", r: "2.1" }],
    ["path", { d: "M5.9 16.6c.6-1.7 1.8-2.6 3.1-2.6s2.5.9 3.1 2.6" }],
    ["path", { d: "M15 10.5h3M15 14h2" }],
  ],
);

/** ERP : la facture, et la pastille « réglée ». */
export const IconeErp = fabriquer(
  "IconeErp",
  [
    ["path", { d: "M6 3h8.5L18 6.5V11" }],
    ["path", { d: "M6 3a1 1 0 0 0-1 1v15.5a1 1 0 0 0 1 1h5" }],
    ["path", { d: "M14.5 3v3.5H18" }],
    ["path", { d: "M8 9h5M8 12.5h3.5" }],
    ["circle", { cx: "16.5", cy: "16.5", r: "4.5", ...A }],
    ["circle", { cx: "16.5", cy: "16.5", r: "4.5" }],
    ["path", { d: "m14.6 16.6 1.3 1.3 2.6-2.8" }],
  ],
);

/** RH : le badge au cordon. */
export const IconeRh = fabriquer(
  "IconeRh",
  [
    ["path", { d: "M9 2.5 12 5l3-2.5" }],
    ["path", { d: "M5 8.5V7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5v1z", ...A }],
    ["rect", { x: "5", y: "5", width: "14", height: "16", rx: "2.5" }],
    ["circle", { cx: "12", cy: "12.2", r: "2.2" }],
    ["path", { d: "M8.6 18c.7-1.8 2-2.7 3.4-2.7s2.7.9 3.4 2.7" }],
  ],
);

/** Projets : les barres du diagramme de Gantt, en escalier. */
export const IconeProjets = fabriquer(
  "IconeProjets",
  [
    ["rect", { x: "3", y: "4.5", width: "9", height: "3.6", rx: "1.8", fill: "currentColor", stroke: "none" }],
    ["rect", { x: "6.5", y: "10.2", width: "10", height: "3.6", rx: "1.8", ...A }],
    ["rect", { x: "6.5", y: "10.2", width: "10", height: "3.6", rx: "1.8" }],
    ["rect", { x: "11.5", y: "15.9", width: "9.5", height: "3.6", rx: "1.8" }],
  ],
);

/** Conversation IA : deux bulles, une question et sa réponse. */
export const IconeConversation = fabriquer(
  "IconeConversation",
  [
    ["path", { d: "M10 9.5h8.5A2.5 2.5 0 0 1 21 12v4a2.5 2.5 0 0 1-2.5 2.5H18l.4 2.5-3.4-2.5h-5A2.5 2.5 0 0 1 7.5 16v-4A2.5 2.5 0 0 1 10 9.5z", ...A }],
    ["path", { d: "M5.5 3.5h8A2.5 2.5 0 0 1 16 6v4.5a2.5 2.5 0 0 1-2.5 2.5H8.5L5 15.5V13A2.5 2.5 0 0 1 3 10.5V6a2.5 2.5 0 0 1 2.5-2.5z" }],
    ["path", { d: "M6.8 8.3h.01M9.5 8.3h.01M12.2 8.3h.01", strokeWidth: 2.4 }],
  ],
);

/** Sessions IA : le micro de la réunion. */
export const IconeSessions = fabriquer(
  "IconeSessions",
  [
    ["rect", { x: "9", y: "2.5", width: "6", height: "11.5", rx: "3", ...A }],
    ["rect", { x: "9", y: "2.5", width: "6", height: "11.5", rx: "3" }],
    ["path", { d: "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" }],
  ],
);

/** Autopilot : la boucle qui revient d'elle-même, et le travail fait. */
export const IconeAutopilot = fabriquer(
  "IconeAutopilot",
  [
    ["circle", { cx: "12", cy: "12", r: "7.5", ...A }],
    ["path", { d: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3" }],
    ["path", { d: "M19.6 3.9v3.4h-3.4" }],
    ["path", { d: "m8.7 12.3 2.2 2.2 4.3-4.6" }],
  ],
);

/** MarketSeek : la loupe sur les chiffres d'un marché. */
export const IconeMarketSeek = fabriquer(
  "IconeMarketSeek",
  [
    ["rect", { x: "3", y: "13", width: "3.4", height: "7.5", rx: "1", ...A }],
    ["rect", { x: "7.8", y: "9", width: "3.4", height: "11.5", rx: "1", ...A }],
    ["path", { d: "M3 20.5h8.5" }],
    ["circle", { cx: "15.5", cy: "9.5", r: "4.5" }],
    ["path", { d: "m18.8 12.8 2.7 2.7", strokeWidth: 2.2 }],
  ],
);

/** Growth Engine : la courbe qui monte par marches. */
export const IconeGrowth = fabriquer(
  "IconeGrowth",
  [
    ["path", { d: "M3 18.5 8 13l3.5 3L20 7.5V20.5H3z", ...A }],
    ["path", { d: "M3 18.5 8 13l3.5 3L20 7.5" }],
    ["path", { d: "M14.8 7.5H20v5.2" }],
  ],
);

/** Discussions : le salon de l'équipe, son croisillon. */
export const IconeDiscussions = fabriquer(
  "IconeDiscussions",
  [
    ["path", { d: "M5.5 3.5h13A2.5 2.5 0 0 1 21 6v8.5a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V17h-1A2.5 2.5 0 0 1 3 14.5V6a2.5 2.5 0 0 1 2.5-2.5z", ...A }],
    ["path", { d: "M5.5 3.5h13A2.5 2.5 0 0 1 21 6v8.5a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V17h-1A2.5 2.5 0 0 1 3 14.5V6a2.5 2.5 0 0 1 2.5-2.5z" }],
    ["path", { d: "m10.6 6.8-.9 7M14.3 6.8l-.9 7M8 9h8.5M7.6 11.8h8.5", strokeWidth: 1.5 }],
  ],
);

/** Pointage : le chronomètre de la borne. */
export const IconePointage = fabriquer(
  "IconePointage",
  [
    ["circle", { cx: "12", cy: "13.5", r: "7.5", ...A }],
    ["circle", { cx: "12", cy: "13.5", r: "7.5" }],
    ["path", { d: "M10 2.5h4M12 2.5V6M12 13.5V9.8M18.2 6.6l1.3-1.3" }],
  ],
);
