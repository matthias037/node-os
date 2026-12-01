/**
 * Revenir en arrière dans le logiciel (19/10/2026).
 *
 * « quand on clique sur des boutons sur le logiciel on change de page mais pour
 * retourner en arrière c'est pas pratique du tout : je suis obligé de retourner
 * dans "tous mes logiciels" et retourner sur la bonne page » (Matthias).
 *
 * La flèche du navigateur existe, mais personne ne la cherche dans une
 * application — et la fenêtre de l'application de bureau n'en a pas. D'où un
 * bouton « Retour » à l'écran, qui fait ce qu'on attend :
 *
 *   • revenir à la page d'avant, si on l'a vue DANS cet onglet ;
 *   • sinon (lien ouvert directement, page rechargée) remonter d'un cran :
 *     la fiche → sa liste, la liste → l'accueil du logiciel.
 *
 * Les pages vues sont tenues dans `sessionStorage` (cet onglet seulement) :
 * rien n'est envoyé, rien n'est gardé après la fermeture de l'onglet.
 */

export const CLE_PILE = "nodeos:pages-vues";
const TAILLE_MAX = 30;

/** Les pages qu'on ne garde pas comme « précédentes » : y revenir n'a pas de sens. */
const HORS_PILE = [/^\/login/, /^\/register/, /^\/reinitialiser/, /^\/mot-de-passe-oublie/, /^\/api\//];

export function aGarder(page: string): boolean {
  return page.startsWith("/") && !HORS_PILE.some((m) => m.test(page));
}

/**
 * La pile après une navigation vers `page`.
 *
 * Revenir à l'avant-dernière page (flèche du navigateur, ou notre bouton) la
 * DÉPILE au lieu de l'empiler : sinon deux « Retour » de suite feraient
 * l'aller-retour entre les deux mêmes pages.
 */
export function apresNavigation(pile: readonly string[], page: string): string[] {
  if (!aGarder(page)) return [...pile];
  if (pile[pile.length - 1] === page) return [...pile];
  if (pile[pile.length - 2] === page) return pile.slice(0, -1);
  return [...pile, page].slice(-TAILLE_MAX);
}

/** La page d'avant dans cet onglet, s'il y en a une. */
export function pagePrecedente(pile: readonly string[], actuelle: string): string | null {
  if (pile.length < 2 || pile[pile.length - 1] !== actuelle) return null;
  return pile[pile.length - 2];
}

/** Les accueils des logiciels : au-dessus, il n'y a que « Tous mes logiciels ». */
const RACINES = new Set(["/erp", "/crm", "/rh", "/gantt", "/sessions", "/mail", "/growth", "/marketseek", "/discussions", "/autopilot", "/conversation", "/ia", "/settings", "/admin"]);

/**
 * Un cran au-dessus de la page, sans historique : `/erp/devis/DEV-1/modifier`
 * → `/erp/devis/DEV-1` → `/erp/devis` → `/erp` → `/apps`. Les paramètres
 * (`?vue=…`) tombent : on remonte d'une page, pas d'un filtre.
 */
export function pageParente(page: string): string {
  const chemin = page.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (chemin === "/" || chemin === "/apps" || RACINES.has(chemin)) return "/apps";
  const parent = chemin.slice(0, chemin.lastIndexOf("/")) || "/apps";
  return parent === "/" ? "/apps" : parent;
}

/** Où mène « Retour » : la page d'avant, sinon la page parente. */
export function cibleDuRetour(pile: readonly string[], actuelle: string): { href: string; historique: boolean } {
  const avant = pagePrecedente(pile, actuelle);
  return avant ? { href: avant, historique: true } : { href: pageParente(actuelle), historique: false };
}
