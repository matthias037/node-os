/**
 * Créer une fiche qui existe déjà.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE DÉFAUT QUE CE CONTRÔLE FERME
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le banc d'essai du 01/10/2026 : pour un devis de « 12 heures de pose », le
 * modèle a créé l'article « POSE-HEURE — Pose de couverture (par heure) »… dans
 * le MÊME tour que la recherche qui lui aurait montré que « POSE — Pose
 * (heure) » existait déjà, au même prix. Le devis était juste ; le catalogue
 * avait un doublon de plus, et personne ne l'aurait vu avant le prochain
 * inventaire.
 *
 * La consigne dit de chercher avant de créer. Elle ne suffit pas, et elle n'a
 * pas à suffire : « cette fiche existe-t-elle déjà ? » se demande à la base, au
 * moment de créer, par l'outil lui-même.
 *
 * ── Ce qui compte pour « proche » ──────────────────────────────────────────
 *
 * Deux noms sont proches quand les mots de l'un sont TOUS dans l'autre :
 * « Pose (heure) » et « Pose de couverture (par heure) », « Durand » et « Durand
 * Charpente ». « Menuiserie Petit » et « Menuiserie Dupont » ne le sont pas —
 * partager un mot de métier ne fait pas un doublon, et un refus pour rien coûte
 * un tour à la personne.
 *
 * ⚠️  Un refus n'est pas définitif : le modèle voit les fiches proches, et crée
 *     quand même s'il le confirme (`confirme_nouveau`). Deux entreprises peuvent
 *     porter le même nom.
 *
 * ⚠️  PUR pour l'essentiel : la lecture de la base est injectée.
 */

/** Les types où l'on crée deux fois la même chose, et les champs qui les nomment. */
export const NOMME_PAR: Readonly<Record<string, readonly string[]>> = {
  Item: ["item_name", "item_code"],
  Customer: ["customer_name"],
  Supplier: ["supplier_name"],
  "CRM Organization": ["organization_name"],
  "CRM Lead": ["organization", "lead_name"],
};

const MOTS_VIDES = new Set([
  "de", "du", "des", "la", "le", "les", "un", "une", "et", "ou", "par", "pour", "en", "au", "aux", "sur", "avec", "the",
  // Les formes juridiques : la fiche s'appelle rarement comme le Kbis.
  "sas", "sasu", "sarl", "eurl", "sa", "sci", "snc", "scop", "ets", "ste", "societe", "entreprise", "cie",
]);

/** Les mots qui portent le sens d'un nom : sans accents, sans casse, sans mots vides. */
export function motsSignificatifs(texte: string): string[] {
  return [
    ...new Set(
      texte
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((m) => m.length >= 2 && !MOTS_VIDES.has(m)),
    ),
  ];
}

/** Les mots de l'un sont-ils TOUS dans l'autre ? */
export function sontProches(a: string, b: string): boolean {
  const ma = motsSignificatifs(a);
  const mb = motsSignificatifs(b);
  if (ma.length === 0 || mb.length === 0) return false;
  const [petit, grand] = ma.length <= mb.length ? [ma, new Set(mb)] : [mb, new Set(ma)];
  return petit.every((m) => grand.has(m));
}

export interface FicheProche {
  name: string;
  titre: string;
}

/**
 * Les fiches existantes dont le nom est proche de celle qu'on s'apprête à créer.
 *
 * @param lister Rend les fiches de ce type dont un champ de nom contient un des
 *               mots donnés — la base, ou le site simulé du banc d'essai.
 */
export async function fichesProches(
  doctype: string,
  valeurs: Record<string, unknown>,
  lister: (champs: readonly string[], mots: readonly string[]) => Promise<Record<string, unknown>[]>,
): Promise<FicheProche[]> {
  const champs = NOMME_PAR[doctype];
  if (!champs) return [];
  const noms = champs.map((c) => String(valeurs[c] ?? "").trim()).filter(Boolean);
  if (noms.length === 0) return [];

  // Les mots les plus longs d'abord : ce sont eux qui distinguent.
  const mots = [...new Set(noms.flatMap(motsSignificatifs))].filter((m) => m.length >= 3).sort((a, b) => b.length - a.length);
  if (mots.length === 0) return [];

  const candidates = await lister(champs, mots.slice(0, 4));
  const proches: FicheProche[] = [];
  for (const f of candidates) {
    const titres = champs.map((c) => String(f[c] ?? "").trim()).filter(Boolean);
    if (titres.some((t) => noms.some((n) => sontProches(t, n)))) {
      proches.push({ name: String(f.name ?? ""), titre: titres[0] ?? String(f.name ?? "") });
    }
  }
  return proches.slice(0, 5);
}

/** Ce qu'on dit au modèle quand la fiche qu'il veut créer ressemble à une fiche existante. */
export function refusDeDoublon(libelle: string, proches: readonly FicheProche[]): string {
  const liste = proches.map((p) => `« ${p.titre} » (${p.name})`).join(", ");
  return (
    `${proches.length > 1 ? "Des fiches proches existent" : "Une fiche proche existe"} déjà — ${libelle} : ${liste}. ` +
    "Si c'est la même, sers-toi d'elle au lieu d'en créer une autre. Si c'en est vraiment une AUTRE, rappelle " +
    "« creer_document » avec les mêmes valeurs et « confirme_nouveau » à vrai."
  );
}
