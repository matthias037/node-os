/**
 * La pastille d'un correspondant : ses initiales, sur une teinte qui lui est
 * propre.
 *
 * La couleur dit une IDENTITÉ, jamais un état : la même adresse a toujours la
 * même teinte — dans la liste comme dans le panneau de lecture — ce qui fait
 * reconnaître un client d'un coup d'œil, sans lire son nom.
 *
 * Écrites en entier : Tailwind ne produit que les classes qu'il lit. Chaque
 * couple (fond 100, encre 700 ou 800) dépasse 4,5:1.
 */
const TEINTES = [
  "bg-rose-100 text-rose-700",
  "bg-orange-100 text-orange-800",
  "bg-amber-100 text-amber-800",
  "bg-emerald-100 text-emerald-800",
  "bg-teal-100 text-teal-800",
  "bg-sky-100 text-sky-800",
  "bg-indigo-100 text-indigo-700",
  "bg-violet-100 text-violet-700",
] as const;

/** La teinte d'une adresse : toujours la même pour la même adresse, quelle que soit sa casse. */
export function teinteDe(cle: string): (typeof TEINTES)[number] {
  let h = 0;
  for (const c of cle.trim().toLowerCase()) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return TEINTES[h % TEINTES.length];
}

/**
 * Deux lettres au plus : celles du nom, sinon celles de l'adresse
 * (« c.martin@… » → « CM »). Ni chiffre ni signe : un nom écrit
 * « "Martin, Claire" » donne « MC », pas « "M ».
 */
export function initiales(nom: string | null | undefined, adresse = ""): string {
  const source = (nom ?? "").trim() || adresse.split("@")[0] || "";
  const mots = source.split(/[\s._\-,"'()<>]+/u).filter((m) => /\p{L}/u.test(m));
  const lettres = mots.map((m) => m.match(/\p{L}/u)?.[0] ?? "").filter(Boolean);
  return (lettres.length > 1 ? lettres[0] + lettres[1] : (lettres[0] ?? "?")).toUpperCase();
}
