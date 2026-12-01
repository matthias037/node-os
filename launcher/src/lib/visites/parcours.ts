/**
 * La logique d'une visite guidée, sans écran : quelle visite proposer, où poser
 * la bulle, comment découper le voile autour de ce qu'on montre.
 *
 * ⚠️  Module PUR : aucun accès au document ni au réseau. L'écran
 *     (`components/visite/visite-guidee.tsx`) mesure et dessine ; ici on
 *     calcule — et c'est ce qui se vérifie sans navigateur.
 */

import type { EtapeDeVisite, Visite } from "@/config/visites";

export interface Rectangle {
  x: number;
  y: number;
  largeur: number;
  hauteur: number;
}

export interface Taille {
  largeur: number;
  hauteur: number;
}

/** L'espace laissé entre la cible et le bord net du voile. */
export const HALO = 8;
/** L'espace entre la bulle et ce qu'elle désigne, et entre la bulle et le bord de l'écran. */
export const ECART = 12;

// ── Quelle visite proposer ──────────────────────────────────────────────────

function cheminConvient(visite: Visite, chemin: string): boolean {
  if (visite.exact) return chemin === visite.chemin;
  return chemin === visite.chemin || chemin.startsWith(`${visite.chemin}/`);
}

/**
 * La visite à proposer sur cet écran, ou `null`.
 *
 * `demandee` : le nom porté par l'adresse (`?visite=accueil`) quand la personne
 * a choisi de la REVOIR. Elle passe alors devant tout — y compris devant le
 * fait de l'avoir déjà suivie — mais jamais devant le chemin : une visite ne se
 * joue que là où ses cibles existent.
 *
 * `servis` : les logiciels (le `chemin` de leurs visites) où une visite a déjà
 * été proposée DEPUIS QUE LA PAGE EST OUVERTE. Un logiciel a désormais deux
 * visites — son geste, puis son assistant : sans cela, la seconde surgirait à
 * l'instant où l'on termine la première. Elle attend la prochaine venue.
 */
export function visiteAProposer(
  visites: readonly Visite[],
  chemin: string,
  vues: ReadonlySet<string>,
  demandee?: string | null,
  servis?: ReadonlySet<string>,
): Visite | null {
  if (demandee) {
    const voulue = visites.find((v) => v.id === demandee);
    if (voulue && cheminConvient(voulue, chemin)) return voulue;
  }
  const suivante = visites.find((v) => cheminConvient(v, chemin) && !vues.has(v.id)) ?? null;
  if (suivante && servis?.has(suivante.chemin)) return null;
  return suivante;
}

/** Y a-t-il une visite pour ce chemin ? Sert à ne rien demander au serveur ailleurs. */
export function cheminAVisite(visites: readonly Visite[], chemin: string): boolean {
  return visites.some((v) => cheminConvient(v, chemin));
}

// ── Le voile : tout l'écran, sauf ce qu'on montre ───────────────────────────

/**
 * La cible, agrandie de son halo et ramenée dans l'écran.
 *
 * ⚠️  En pixels ENTIERS, arrondis vers l'extérieur. Un navigateur rend la
 *     position d'un élément au demi-pixel près : quatre panneaux posés sur des
 *     demi-pixels ne se touchent pas tout à fait, et un filet clair traversait
 *     l'écran au bord de la fenêtre (vu sur la planche le 12/10/2026).
 */
export function fenetreNette(cible: Rectangle, ecran: Taille): Rectangle {
  const gauche = Math.max(0, Math.floor(cible.x - HALO));
  const haut = Math.max(0, Math.floor(cible.y - HALO));
  const droite = Math.min(ecran.largeur, Math.ceil(cible.x + cible.largeur + HALO));
  const bas = Math.min(ecran.hauteur, Math.ceil(cible.y + cible.hauteur + HALO));
  return { x: gauche, y: haut, largeur: Math.max(0, droite - gauche), hauteur: Math.max(0, bas - haut) };
}

/** Le rayon des coins de la fenêtre nette — celui du cadre qui l'entoure (`rounded-xl`). */
export const RAYON = 12;

/**
 * La découpe du voile : tout l'écran, MOINS la fenêtre nette aux coins arrondis.
 *
 * C'est un tracé pour `clip-path: path(evenodd, …)` — le rectangle de l'écran,
 * puis celui de la fenêtre : la règle « pair-impair » fait de l'intérieur du
 * second un trou.
 *
 * ── Pourquoi UN voile découpé, et plus quatre panneaux ──────────────────────
 *
 * La première version entourait la cible de quatre panneaux flous. Chaque
 * panneau floute ce qu'il recouvre SANS voir au-delà de ses bords : à la
 * jointure de deux panneaux, le flou change, et deux filets clairs traversaient
 * l'écran au ras de la fenêtre (vus sur la planche le 12/10/2026). Un seul
 * voile n'a pas de jointure.
 *
 * Ce qui est découpé n'est pas seulement invisible : un clic y passe au
 * travers. Ce qui reste net est donc VRAIMENT le bouton de la page, pas son
 * image — c'est ce qui permet le vrai geste.
 */
export function decoupe(nette: Rectangle, ecran: Taille): string {
  const x1 = nette.x;
  const y1 = nette.y;
  const x2 = nette.x + nette.largeur;
  const y2 = nette.y + nette.hauteur;
  // Un coin ne peut pas être plus rond que la fenêtre n'est grande.
  const r = Math.max(0, Math.min(RAYON, nette.largeur / 2, nette.hauteur / 2));
  const arc = `A${r} ${r} 0 0 1`;
  return (
    `M0 0H${ecran.largeur}V${ecran.hauteur}H0Z` +
    `M${x1 + r} ${y1}H${x2 - r}${arc} ${x2} ${y1 + r}V${y2 - r}${arc} ${x2 - r} ${y2}H${x1 + r}${arc} ${x1} ${y2 - r}V${y1 + r}${arc} ${x1 + r} ${y1}Z`
  );
}

// ── La bulle ────────────────────────────────────────────────────────────────

export type Cote = "bas" | "haut" | "droite" | "gauche" | "centre";

export interface Position {
  x: number;
  y: number;
  cote: Cote;
}

const borner = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/**
 * Où poser la bulle.
 *
 * Dessous si elle y tient, sinon dessus, sinon à droite, sinon à gauche — et
 * jamais SUR ce qu'elle désigne : une bulle qui cache le bouton à cliquer est le
 * défaut classique de ces visites. Quand elle ne tient nulle part (une cible
 * qui occupe tout l'écran, un téléphone tenu en largeur), elle se pose en bas
 * de l'écran, par-dessus : mieux vaut couvrir un coin de la cible que sortir de
 * l'écran.
 *
 * Sans cible, elle est au milieu.
 *
 * `dessusDabord` : pour une étape de SAISIE. Sur un téléphone, le clavier monte
 * du bas de l'écran dès qu'on touche le champ : une bulle posée dessous serait
 * derrière lui. On essaie donc d'abord le dessus.
 */
export function placerBulle(cible: Rectangle | null, bulle: Taille, ecran: Taille, o: { dessusDabord?: boolean } = {}): Position {
  const xMax = ecran.largeur - bulle.largeur - ECART;
  const yMax = ecran.hauteur - bulle.hauteur - ECART;
  if (!cible) {
    return { x: borner((ecran.largeur - bulle.largeur) / 2, ECART, xMax), y: borner((ecran.hauteur - bulle.hauteur) / 2, ECART, yMax), cote: "centre" };
  }

  const nette = fenetreNette(cible, ecran);
  const centreX = borner(nette.x + nette.largeur / 2 - bulle.largeur / 2, ECART, xMax);
  const centreY = borner(nette.y + nette.hauteur / 2 - bulle.hauteur / 2, ECART, yMax);
  const sous = nette.y + nette.hauteur + ECART;
  const sur = nette.y - ECART - bulle.hauteur;
  const aDroite = nette.x + nette.largeur + ECART;
  const aGauche = nette.x - ECART - bulle.largeur;

  const tientDessous = sous + bulle.hauteur + ECART <= ecran.hauteur;
  const tientDessus = sur >= ECART;
  if (o.dessusDabord && tientDessus) return { x: centreX, y: sur, cote: "haut" };
  if (tientDessous) return { x: centreX, y: sous, cote: "bas" };
  if (tientDessus) return { x: centreX, y: sur, cote: "haut" };
  if (aDroite + bulle.largeur + ECART <= ecran.largeur) return { x: aDroite, y: centreY, cote: "droite" };
  if (aGauche >= ECART) return { x: aGauche, y: centreY, cote: "gauche" };
  return { x: borner((ecran.largeur - bulle.largeur) / 2, ECART, xMax), y: yMax, cote: "centre" };
}

// ── Le fil des étapes ───────────────────────────────────────────────────────

/**
 * Que faire d'une étape dont la cible n'apparaît pas ?
 *
 *   • ce qu'on voulait MONTRER n'existe pas chez cette personne (un bloc
 *     disparu, un lien réservé au dirigeant) : on passe à la suite ;
 *   • ce qu'on voulait lui faire CLIQUER n'est plus là, mais ce que ce clic
 *     devait faire paraître y est déjà — le panneau de l'assistant était
 *     ouvert avant la visite : le geste est fait, on passe à la suite ;
 *   • sinon, ce qu'on voulait lui faire FAIRE lui manque (un compte sans le
 *     droit de créer) : on s'arrête, et on le dit — plutôt que de la laisser
 *     devant un écran où rien ne se passe.
 */
export function sansCible(etape: EtapeDeVisite, suivanteVisible: boolean): "suite" | "arret" {
  // Montrer, ou laisser remplir, ce qui n'est pas là (un champ que le métier
  // retire) : on passe à la suite.
  if (etape.avance === "suivant" || etape.avance === "remplir") return "suite";
  if (etape.avance === "clic" && suivanteVisible) return "suite";
  return "arret";
}

/** Rang de l'invitation (avant la première étape) et de la conclusion (après la dernière). */
export const INVITATION = -1;

export function estLaConclusion(visite: Visite, etape: number): boolean {
  return etape >= visite.etapes.length;
}

/** « 2 sur 5 » — l'invitation et la conclusion ne comptent pas. */
export function progression(visite: Visite, etape: number): string {
  if (etape < 0 || estLaConclusion(visite, etape)) return "";
  return `${etape + 1} sur ${visite.etapes.length}`;
}
