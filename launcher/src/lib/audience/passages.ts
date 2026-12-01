/**
 * Visiteurs différents, et visiteurs qui reviennent — sur le site public.
 *
 * Demande de l'éditeur (29/10/2026) : « faire une distinction entre le nombre
 * de visites et les visiteurs qui viennent plusieurs fois ». Jusque-là, une
 * visite = un navigateur un jour donné (`nodeos_vu`), sans savoir s'il était
 * déjà venu la veille.
 *
 * ── Ce que le témoin garde ──────────────────────────────────────────────────
 *
 * `nodeos_passages` = « rang.dernier.premier » : combien de jours ce navigateur
 * est venu, le dernier de ces jours, et le premier. Aucun identifiant — des
 * milliers de navigateurs portent « 2.2026-10-28.2026-10-27 » — rien qui
 * permette de reconnaître quelqu'un, ici ou ailleurs. C'est ce qui garde la
 * mesure dans l'exemption de consentement de la CNIL (mesure d'audience
 * strictement interne), avec deux règles de cette exemption :
 *
 *   • 13 mois de vie au plus, comptés depuis le PREMIER passage ;
 *   • jamais prolongés à chaque visite : un visiteur fidèle redevient
 *     « nouveau » au bout de 13 mois. C'est voulu.
 *
 * ── Ce que la base garde ────────────────────────────────────────────────────
 *
 * Des totaux par (jour, rang, écart depuis le passage précédent). L'écart
 * suffit à compter les visiteurs DIFFÉRENTS d'une période sans identifiant :
 * une visite est la première du navigateur dans la période si elle est sa
 * toute première, ou si son passage précédent est antérieur au début de la
 * période (`visiteursDeLaPeriode`).
 */

export const COOKIE_PASSAGES = "nodeos_passages";

/** Durée de vie du témoin, depuis le premier passage. */
export const DUREE_PASSAGES_MOIS = 13;

/** Au-delà, le rang est rangé avec « 10e passage et plus ». */
export const RANG_MAX = 10;

/** Écart plafonné : au-delà d'un an, « longtemps » suffit — et il dépasse toute fenêtre de /admin. */
export const ECART_MAX = 400;

const JOUR_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface Passages {
  rang: number;
  dernier: string;
  premier: string;
}

function jours(de: string, a: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / JOUR_MS);
}

/** La fin de vie du témoin posé au premier passage : 13 mois plus tard. */
export function finDeVie(premier: string): string {
  const d = new Date(`${premier}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + DUREE_PASSAGES_MOIS);
  return d.toISOString().slice(0, 10);
}

/** Lit le témoin ; `null` s'il est absent, abîmé, venu du futur ou expiré. */
export function lirePassages(valeur: string | undefined, aujourdhui: string): Passages | null {
  if (!valeur) return null;
  const [r, dernier, premier] = valeur.split(".");
  const rang = Number(r);
  if (!Number.isInteger(rang) || rang < 1 || rang > 9999) return null;
  if (!DATE.test(dernier ?? "") || !DATE.test(premier ?? "")) return null;
  if (premier > dernier || dernier > aujourdhui) return null;
  if (finDeVie(premier) <= aujourdhui) return null;
  return { rang, dernier, premier };
}

export interface PassageDuJour {
  /** Ce qui s'ajoute aux totaux du jour, ou `null` si ce navigateur a déjà été compté aujourd'hui. */
  ligne: { rang: number; ecart: number } | null;
  /** La nouvelle valeur du témoin, et combien de secondes il lui reste à vivre. */
  cookie: string;
  maxAgeSecondes: number;
}

/**
 * Le passage d'aujourd'hui, pour un navigateur qui n'a pas encore été compté
 * ce jour-là (`nodeos_vu` absent). `ecart` vaut 0 pour une première visite.
 */
export function passageDuJour(precedent: Passages | null, aujourdhui: string, maintenant: number): PassageDuJour {
  const premier = precedent?.premier ?? aujourdhui;
  const maxAgeSecondes = Math.max(0, Math.floor((Date.parse(`${finDeVie(premier)}T00:00:00Z`) - maintenant) / 1000));

  // Déjà venu aujourd'hui (le témoin du jour a disparu, pas celui-ci) : on ne
  // recompte pas le même navigateur deux fois le même jour.
  if (precedent && precedent.dernier === aujourdhui) {
    return { ligne: null, cookie: `${precedent.rang}.${aujourdhui}.${premier}`, maxAgeSecondes };
  }

  const rang = (precedent?.rang ?? 0) + 1;
  const ecart = precedent ? Math.min(ECART_MAX, jours(precedent.dernier, aujourdhui)) : 0;
  return {
    ligne: { rang: Math.min(rang, RANG_MAX), ecart },
    cookie: `${rang}.${aujourdhui}.${premier}`,
    maxAgeSecondes,
  };
}

export interface LigneVisiteurs {
  jour: string;
  rang: number;
  ecart: number;
  visites: number;
}

export interface VisiteursDeLaPeriode {
  /** Navigateurs différents venus au moins une fois dans la période. */
  visiteurs: number;
  /** Visites (un navigateur, un jour) dans la période. */
  visites: number;
  /** Venus pour la toute première fois pendant la période. */
  nouveaux: number;
  /** Parmi ces nouveaux, ceux qui sont revenus au moins une fois avant la fin de la période. */
  nouveauxRevenus: number;
  /** Déjà venus AVANT la période, et revenus pendant. */
  anciensRevenus: number;
  /** Visites selon le rang du passage : 1re, 2e, 3e à 5e, 6e et plus. */
  parRang: { premiere: number; deuxieme: number; troisACinq: number; sixEtPlus: number };
  /** Par jour : visites de nouveaux visiteurs, et visites de visiteurs déjà venus. */
  parJour: Array<{ jour: string; nouveaux: number; revenus: number }>;
}

/** Les comptes d'une période qui commence le jour `debut` (inclus). */
export function visiteursDeLaPeriode(lignes: readonly LigneVisiteurs[], debut: string): VisiteursDeLaPeriode {
  let visiteurs = 0;
  let visites = 0;
  let nouveaux = 0;
  let nouveauxRevenus = 0;
  const parRang = { premiere: 0, deuxieme: 0, troisACinq: 0, sixEtPlus: 0 };
  const parJour = new Map<string, { jour: string; nouveaux: number; revenus: number }>();

  for (const l of lignes) {
    if (l.jour < debut) continue;
    visites += l.visites;
    const dansLaPeriode = jours(debut, l.jour);
    // Première visite de ce navigateur DANS la période ?
    if (l.rang === 1 || l.ecart > dansLaPeriode) visiteurs += l.visites;
    if (l.rang === 1) nouveaux += l.visites;
    // Le deuxième passage d'un navigateur dont le premier tombe dans la période.
    if (l.rang === 2 && l.ecart <= dansLaPeriode) nouveauxRevenus += l.visites;

    if (l.rang === 1) parRang.premiere += l.visites;
    else if (l.rang === 2) parRang.deuxieme += l.visites;
    else if (l.rang <= 5) parRang.troisACinq += l.visites;
    else parRang.sixEtPlus += l.visites;

    const j = parJour.get(l.jour) ?? { jour: l.jour, nouveaux: 0, revenus: 0 };
    if (l.rang === 1) j.nouveaux += l.visites;
    else j.revenus += l.visites;
    parJour.set(l.jour, j);
  }

  return {
    visiteurs,
    visites,
    nouveaux,
    nouveauxRevenus,
    anciensRevenus: visiteurs - nouveaux,
    parRang,
    parJour: [...parJour.values()].sort((a, b) => a.jour.localeCompare(b.jour)),
  };
}
