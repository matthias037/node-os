/**
 * Un résultat de recherche parle-t-il du sujet ?
 *
 * ── Ce que la deuxième étude de recette a montré ────────────────────────────
 *
 * Pour « acteurs fenêtres aluminium sur mesure Caen 2026 », les moteurs ont
 * rendu « Les meilleurs acteurs — SensCritique », « Liste d'acteurs français »,
 * et pour « profil clients fenêtres sur mesure Normandie » l'agence d'hôtesses
 * Profil et une page espagnole sur la satiété. Huit sources par section, dont
 * cinq hors sujet : le modèle a dit, honnêtement, qu'il n'avait rien — mais
 * la section était vide alors que les bonnes pages existaient plus bas dans
 * la liste.
 *
 * Le filtre est volontairement simple : des souches de mots, sans accent, et
 * deux forces. Les mots du SUJET (« fenêtres aluminium sur mesure ») sont
 * forts : une seule souche retrouvée suffit. Les mots de la requête et du plan
 * sont faibles : il en faut deux. Un module sans `server-only` ni import, pour
 * être testé.
 */

const VIDES = new Set([
  "dans", "avec", "sans", "sous", "pour", "vers", "chez", "plus", "moins", "tres",
  "bien", "tout", "tous", "toute", "toutes", "cette", "cet", "ces", "leur", "leurs",
  "dont", "comment", "quel", "quelle", "quels", "quelles", "etre", "avoir", "fait",
  "faire", "entre", "aussi", "ainsi", "leur", "notre", "votre", "leurs", "elle",
  "elles", "nous", "vous", "ils", "sont", "cela", "celui", "celle", "ceux",
  // Trop généraux pour signer un sujet : présents dans presque toute requête.
  "france", "francais", "francaise", "marche", "etude", "chiffres", "tendances",
  "evolution", "analyse", "secteur", "donnees", "particuliers", "professionnels",
  "principaux", "meilleurs", "moyen", "moyenne", "insee", "xerfi", "2024", "2025",
  "2026", "2027", "sur", "mesure",
]);

/** Minuscules, sans accent, lettres et chiffres seulement. */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Les souches d'un texte : les cinq premières lettres de chaque mot d'au moins
 * quatre lettres qui n'est pas un mot vide. « fenêtres » et « fenêtre » donnent
 * la même souche ; « aluminium » et « aluminio » aussi, tant mieux.
 */
export function souches(texte: string): string[] {
  const vues = new Set<string>();
  for (const mot of normaliser(texte).split(" ")) {
    if (mot.length < 4 || VIDES.has(mot) || /^\d+$/.test(mot)) continue;
    vues.add(mot.slice(0, 5));
  }
  return [...vues];
}

function compter(motsDuTexte: string[], souchesCherchees: string[]): number {
  let n = 0;
  for (const s of souchesCherchees) {
    if (motsDuTexte.some((m) => m.startsWith(s))) n += 1;
  }
  return n;
}

/**
 * Vrai si le résultat parle du sujet : une souche forte retrouvée, ou deux
 * souches faibles. Le titre, l'extrait et l'adresse comptent.
 */
export function pertinent(
  resultat: { title: string; snippet: string; url: string },
  criteres: { fortes: string[]; faibles: string[] },
): boolean {
  const mots = normaliser(`${resultat.title} ${resultat.snippet} ${resultat.url.replace(/^https?:\/\//, "")}`).split(" ");
  if (compter(mots, criteres.fortes) >= 1) return true;
  return compter(mots, criteres.faibles) >= 2;
}
