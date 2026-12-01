/**
 * Une réponse de l'atelier mérite-t-elle d'être gardée en document ? Module pur,
 * lu par l'écran (la question « Garder cette analyse ? ») et par les tests.
 */

/** Une réponse qui mérite un document : longue, ou structurée (titres, tableau, liste). */
export function ressembleAUneAnalyse(texte: string): boolean {
  const lignes = texte.split("\n");
  const tableau = lignes.filter((l) => /^\s*\|.*\|\s*$/.test(l)).length >= 3;
  const titres = lignes.filter((l) => /^#{1,4}\s/.test(l)).length >= 2;
  const puces = lignes.filter((l) => /^\s*([-*•]|\d+[.)])\s/.test(l)).length >= 4;
  return texte.length >= 700 || tableau || titres || (puces && texte.length >= 300);
}
