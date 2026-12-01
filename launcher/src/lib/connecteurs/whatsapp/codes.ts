import { randomInt } from "node:crypto";

/**
 * Le code d'une invitation, et les mots qu'une personne nous envoie.
 *
 * ── Ce que le code prouve ───────────────────────────────────────────────────
 *
 * Le Dirigeant crée une invitation ; l'écran lui montre un code. Celui qui
 * envoie ce code au numéro de NØDE OS, depuis son téléphone, devient le
 * destinataire. Deux preuves en un seul geste :
 *
 *   • le NUMÉRO est le sien — c'est WhatsApp qui nous le donne, pas un champ ;
 *   • il a DEMANDÉ à recevoir — ce que WhatsApp exige avant tout message
 *     automatique, et ce qu'aucune case cochée par un autre ne remplace.
 *
 * ── Ce qu'il ne doit pas permettre ──────────────────────────────────────────
 *
 * Qui devine un code reçoit les notifications commerciales d'une entreprise.
 * Il est donc tiré au hasard parmi 32⁸ possibilités (mille milliards), vaut un
 * quart d'heure et une seule fois, et un même téléphone ne peut en essayer que
 * quelques-uns par heure (`reception.ts`).
 *
 * ⚠️  PUR, au tirage près : du texte en entrée, des décisions en sortie.
 */

/** Trente-deux signes sans ambiguïté, à l'œil comme à la voix : ni I ni O, ni 0 ni 1. */
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const LONGUEUR = 8;

/** Un quart d'heure : le temps d'ouvrir un lien sur un téléphone, pas celui de le retrouver demain. */
export const DUREE_INVITATION_S = 15 * 60;

/** Un code neuf, dans sa forme normalisée : huit signes, sans tiret. */
export function tirerCode(hasard: (borne: number) => number = randomInt): string {
  let code = "";
  for (let i = 0; i < LONGUEUR; i++) code += ALPHABET[hasard(ALPHABET.length)];
  return code;
}

/** « K7M29QXR » → « K7M2-9QXR » : la forme montrée, et celle du message tout prêt. */
export function afficherCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

const SIGNE = "[A-HJ-NP-Z2-9]";
/** Tous les tirets qu'un clavier de téléphone pose à la place du nôtre. */
const TIRET = "[-\\u2010-\\u2015]";

/** La forme normalisée d'un code saisi : majuscules, sans espace ni tiret. `null` : ce n'en est pas un. */
export function normaliserCode(brut: string): string | null {
  const nu = brut.replace(new RegExp(`${TIRET}|\\s`, "g"), "").toUpperCase();
  return new RegExp(`^${SIGNE}{${LONGUEUR}}$`).test(nu) ? nu : null;
}

/** Au-delà, on ne cherche plus : un message n'a pas à porter dix codes. */
const CANDIDATS_MAX = 3;

/**
 * Les codes qu'un message peut contenir, dans l'ordre où ils se lisent.
 *
 * Deux formes sont reconnues :
 *
 *   • « K7M2-9QXR » au milieu d'une phrase — AVEC son tiret. Sans lui, n'importe
 *     quel mot de huit lettres (« MESSAGES ») serait un candidat ;
 *   • le message ENTIER, s'il n'est fait que du code : qui le recopie à la main
 *     oublie volontiers le tiret.
 */
export function codesDans(texte: string): string[] {
  const trouves: string[] = [];
  const ajouter = (brut: string) => {
    const code = normaliserCode(brut);
    if (code && !trouves.includes(code) && trouves.length < CANDIDATS_MAX) trouves.push(code);
  };

  const motif = new RegExp(`(?<![A-Za-z0-9])${SIGNE}{4}${TIRET}${SIGNE}{4}(?![A-Za-z0-9])`, "gi");
  for (const m of texte.slice(0, 2000).matchAll(motif)) ajouter(m[0]);
  if (trouves.length === 0) ajouter(texte.trim());
  return trouves;
}

const ARRETS = new Set(["STOP", "ARRET", "ARRETER", "DESABONNER", "DESINSCRIRE", "DESINSCRIPTION", "UNSUBSCRIBE"]);

/**
 * La personne demande-t-elle à ne plus rien recevoir ?
 *
 * Un message COURT qui commence par un mot d'arrêt : « STOP », « Stop merci »,
 * « ARRÊT ». Une longue phrase qui commence par « stop » n'est pas une
 * demande — et y répondre « c'est noté » couperait quelqu'un qui ne l'a pas
 * demandé.
 */
export function estUnArret(texte: string): boolean {
  const mots = texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  return mots.length > 0 && mots.length <= 4 && ARRETS.has(mots[0]);
}

/**
 * Le message tout prêt que la personne n'a plus qu'à envoyer.
 *
 * ⚠️  Le code vient AVANT le nom de l'entreprise : ce nom est une saisie libre,
 *     et rien ne doit pouvoir repousser le code hors des candidats lus.
 */
export function texteDInvitation(espace: string, code: string): string {
  const nom = espace.replace(/\s+/g, " ").trim().slice(0, 60);
  return `Code ${afficherCode(code)} — je souhaite recevoir sur WhatsApp les notifications NØDE OS de ${nom || "mon entreprise"}.`;
}
