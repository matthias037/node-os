import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Le scellement des codes de pointage et des jetons de borne.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI UN HMAC, ET NON UN HACHAGE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un code de pointage fait six chiffres : un million de possibilités. Un hachage
 * ordinaire — même SHA-256 — se renverse en quelques secondes sur un ordinateur
 * portable. Une sauvegarde égarée livrerait tous les codes de l'entreprise.
 *
 * Un hachage LENT (scrypt, argon2) le règlerait, mais la borne ne sait pas QUI
 * pointe : elle n'a que le code. Il faudrait essayer la ligne de chaque salarié
 * — autant de calculs lents par tentative. Inutilisable dès la dizaine de
 * personnes.
 *
 * ⚠️  Le HMAC résout les deux à la fois : DÉTERMINISTE, donc indexable et résolu
 *     en une seule lecture ; et sa clé vit dans `LAUNCHER_ENCRYPTION_KEY`, HORS
 *     de la base. Un dump PostgreSQL seul ne suffit donc pas à retrouver un code.
 *
 * ⚠️  CONSÉQUENCE À CONNAÎTRE, symétrique de celle du chiffrement des secrets :
 *     perdre `LAUNCHER_ENCRYPTION_KEY` rend tous les codes invérifiables. Ils se
 *     redistribuent, ils ne se récupèrent pas.
 */

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  if (brut.length !== 32) {
    // Aucun repli sur une clé par défaut : une clé en dur publiée avec le code
    // rendrait le scellement décoratif tout en laissant croire à une protection.
    throw new Error(
      "LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets pour sceller les codes de pointage.",
    );
  }
  return Buffer.from(brut, "utf8");
}

/**
 * Le sceau d'une valeur, dans un domaine donné.
 *
 * ⚠️  LE DOMAINE N'EST PAS DÉCORATIF. Sans lui, un jeton de borne et un code de
 *     salarié qui se trouveraient identiques produiraient le même sceau : un
 *     code à six chiffres pourrait alors servir de jeton de borne. Le domaine
 *     sépare les deux usages d'une même clé.
 */
export function sceller(domaine: "code" | "borne", valeur: string): string {
  return createHmac("sha256", cle()).update(`${domaine}:${valeur}`).digest("hex");
}

/**
 * Compare deux sceaux à temps constant.
 *
 * Les sceaux sont publics par nature (ils vivent en base), mais la comparaison
 * de jetons se fait partout ailleurs dans ce produit à temps constant : on ne
 * fait pas d'exception qu'il faudrait justifier plus tard.
 */
export function memeSceau(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Un jeton de borne : 32 caractères non ambigus.
 *
 * ⚠️  L'alphabet exclut O, 0, I, 1 et l : ce jeton est RECOPIÉ À LA MAIN sur le
 *     PC de l'entrée, souvent depuis un écran, parfois depuis un papier. Un zéro
 *     pris pour un O donne une borne qui « ne marche pas » sans que personne ne
 *     comprenne pourquoi.
 */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function nouveauJeton(): string {
  const octets = randomBytes(32);
  let jeton = "";
  for (const o of octets) jeton += ALPHABET[o % ALPHABET.length];
  // Groupé par quatre : « A3F9-KM2P-… ». Un jeton d'un bloc se recopie mal.
  return (jeton.match(/.{1,4}/g) ?? []).join("-");
}

/** Ramène un jeton saisi à sa forme canonique : majuscules, sans séparateurs. */
export function normaliserJeton(saisi: string): string {
  return saisi.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export const LONGUEUR_MIN = 2;
export const LONGUEUR_MAX = 6;

/**
 * Un code de pointage, de la longueur choisie par l'entreprise.
 *
 * ⚠️  LA LONGUEUR EST UN ARBITRAGE ENTRE CONFORT ET SÛRETÉ, et il appartient au
 *     client. Deux chiffres se tapent d'une main devant une borne, et font CENT
 *     combinaisons : au-delà de cent salariés ils ne peuvent même plus être
 *     uniques, et cent essais suffisent à en trouver un. Six chiffres laissent un
 *     million de valeurs.
 *
 *     Ce qui protège dans les deux cas est le BLOCAGE après dix échecs, pas la
 *     longueur. Mais l'écran doit dire ce que le choix implique.
 *
 * Le tirage passe par `crypto` et non `Math.random`, prédictible : un code de
 * pointage ouvre l'assiduité de quelqu'un.
 */
export function nouveauCode(longueur = LONGUEUR_MAX): string {
  const taille = borner(longueur);
  const modulo = 10 ** taille;
  return String(randomBytes(4).readUInt32BE(0) % modulo).padStart(taille, "0");
}

/** Ramène une longueur demandée dans les bornes admises. */
export function borner(longueur: number): number {
  if (!Number.isFinite(longueur)) return LONGUEUR_MAX;
  return Math.min(Math.max(Math.trunc(longueur), LONGUEUR_MIN), LONGUEUR_MAX);
}

/**
 * ⚠️  On accepte TOUTE longueur admise, pas seulement celle réglée aujourd'hui.
 *     Changer le réglage n'invalide pas les codes déjà distribués : les salariés
 *     ne les ont pas retapés, et leur refuser l'entrée un lundi matin parce que
 *     le Dirigeant a modifié un paramètre serait la pire des surprises.
 */
export function codeValide(saisi: string): boolean {
  return new RegExp(`^\\d{${LONGUEUR_MIN},${LONGUEUR_MAX}}$`).test(saisi);
}
