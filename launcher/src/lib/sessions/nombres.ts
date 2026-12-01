/**
 * Un nombre a-t-il été DIT pendant la séance ?
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE N'EST PAS UNE SIMPLE RECHERCHE DE CHIFFRES
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Une transcription n'écrit pas les nombres d'une seule façon. La même phrase
 * sort « 15 000 euros », « quinze mille euros » ou « 15 mille euros » selon le
 * débit de celui qui parle — et le compte-rendu, lui, écrit toujours « 15 000 € ».
 * Chercher les chiffres seuls déclarerait « non retrouvé » un montant
 * parfaitement prononcé, et l'écran inviterait à réécouter pour rien : une alerte
 * qui sonne à tort une fois sur deux est une alerte qu'on n'écoute plus.
 *
 * On cherche donc le nombre sous ses trois écritures : en chiffres, en toutes
 * lettres, et sous la forme mixte (« 15 mille », « 1,5 million »).
 *
 * ⚠️  PUR : aucun réseau, aucun état. Et volontairement PRUDENT — un nombre dit
 *     d'une façon que rien ici ne reconnaît (« une quinzaine de mille ») est
 *     tenu pour non retrouvé. L'écran dit alors « à vérifier à l'écoute », ce
 *     qui est exactement vrai.
 */

import { nombreLu } from "@/lib/atelier/fil";

const UNITES = [
  "zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
  "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf",
];
const DIZAINES = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

/** De 0 à 99. */
function jusquaCent(n: number): string {
  if (n < 20) return UNITES[n];
  if (n < 70) {
    const d = Math.floor(n / 10);
    const u = n % 10;
    if (u === 0) return DIZAINES[d];
    return u === 1 ? `${DIZAINES[d]} et un` : `${DIZAINES[d]}-${UNITES[u]}`;
  }
  if (n < 80) return n === 71 ? "soixante et onze" : `soixante-${UNITES[n - 60]}`;
  // « quatre-vingts » prend un s quand rien ne suit ; la comparaison l'ignore.
  if (n === 80) return "quatre-vingts";
  return `quatre-vingt-${UNITES[n - 80]}`;
}

/** De 0 à 999. */
function jusquaMille(n: number): string {
  if (n < 100) return jusquaCent(n);
  const c = Math.floor(n / 100);
  const reste = n % 100;
  const centaines = c === 1 ? "cent" : `${UNITES[c]} cent${reste === 0 ? "s" : ""}`;
  return reste === 0 ? centaines : `${centaines} ${jusquaCent(reste)}`;
}

/**
 * Un entier, en toutes lettres : `15200` → « quinze mille deux cents ».
 *
 * Jusqu'au milliard exclu — au-delà, ce n'est plus un nombre qu'on prononce en
 * réunion d'une PME. Rend `null` hors de ce domaine.
 */
export function nombreEnLettres(n: number): string | null {
  if (!Number.isInteger(n) || n < 0 || n >= 1_000_000_000) return null;
  if (n < 1_000) return jusquaMille(n);

  const millions = Math.floor(n / 1_000_000);
  const milliers = Math.floor((n % 1_000_000) / 1_000);
  const reste = n % 1_000;
  const morceaux: string[] = [];
  if (millions > 0) morceaux.push(`${jusquaMille(millions)} million${millions > 1 ? "s" : ""}`);
  // « mille », jamais « un mille ».
  if (milliers > 0) morceaux.push(milliers === 1 ? "mille" : `${jusquaMille(milliers)} mille`);
  if (reste > 0) morceaux.push(jusquaMille(reste));
  return morceaux.join(" ");
}

/**
 * La forme sous laquelle deux écritures d'un nombre se comparent : minuscules,
 * traits d'union et ponctuation réduits à des espaces, et les marques du pluriel
 * retirées — « quatre-vingts », « quatre vingt » et « Quatre-Vingt » sont le
 * même nombre.
 */
function comparable(texte: string): string {
  return ` ${texte
    .toLowerCase()
    .replace(/[^\p{L}\p{N},.]+/gu, " ")
    // Une virgule ou un point ne compte qu'ENTRE deux chiffres (« 1,5 ») :
    // ailleurs c'est de la ponctuation, et « quinze mille. » doit se lire
    // « quinze mille ».
    .replace(/(?<!\d)[.,]|[.,](?!\d)/g, " ")
    .replace(/\b(cent|vingt|million|milliard)s\b/g, "$1")
    .replace(/\s+/g, " ")
    .trim()} `;
}

/** `1,5` et `1.5` ; `15`. */
function enChiffres(n: number): string[] {
  if (Number.isInteger(n)) return [String(n)];
  const s = String(Math.round(n * 100) / 100);
  return [s, s.replace(".", ",")];
}

/**
 * Ce nombre a-t-il été dit ?
 *
 * @param transcription Le texte de la séance, tel que rendu par la transcription.
 */
export function nombreDit(transcription: string, valeur: number): boolean {
  if (!Number.isFinite(valeur) || valeur < 0) return false;

  // 1. En chiffres — « 15 000 », « 15.000 », « 15000 », « 3 120,50 ».
  if (nombreLu(transcription, valeur)) return true;

  const corpus = comparable(transcription);

  // 2. En toutes lettres — pour un entier seulement : personne ne dicte
  //    « quinze mille virgule cinquante » de façon assez régulière pour le
  //    reconnaître.
  if (Number.isInteger(valeur)) {
    const lettres = nombreEnLettres(valeur);
    if (lettres && corpus.includes(comparable(lettres))) return true;
  }

  // 3. La forme mixte — « 15 mille », « 15 k », « 1,5 million ».
  //    ⚠️  Pas « m » pour million : « 1,5 m » est aussi un mètre et demi.
  for (const [diviseur, mots] of [
    [1_000, ["mille", "k"]],
    [1_000_000, ["million"]],
  ] as const) {
    if (valeur < diviseur) continue;
    for (const ecrit of enChiffres(valeur / diviseur)) {
      // Trois décimales au plus : « 1,2345 million » ne se dit pas.
      if (ecrit.replace(/\d+[.,]?/, "").length > 2) continue;
      if (mots.some((mot) => corpus.includes(` ${ecrit} ${mot}`) || corpus.includes(` ${ecrit}${mot} `))) {
        return true;
      }
    }
  }
  return false;
}
