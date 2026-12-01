/**
 * Lire l'arbre d'un avis du BOAMP (`donnees`), quel que soit son formulaire.
 *
 * Un avis européen préfixe ses étiquettes (`cbc:Name`, `cac:Contact`), range
 * une valeur sous « #text » et ses précisions en attributs (`@unitCode`,
 * `@listName`) ; un avis national écrit des clés nues. Ces quelques aides
 * permettent de chercher « Name » ou « dateReceptionOffres » sans se soucier
 * de la forme — et de rendre à une valeur ce que l'attribut en dit.
 *
 * ⚠️  PUR : partagé par la mise à plat pour le modèle (`texte-annonce.ts`), le
 *     dossier affiché (`dossier.ts`) et les essais.
 */

export type Arbre = Record<string, unknown>;

export const estArbre = (v: unknown): v is Arbre => typeof v === "object" && v !== null && !Array.isArray(v);
export const enListe = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
export const propre = (v: string): string => v.replace(/\s+/g, " ").trim();

/** « cac:PostalAddress » → « PostalAddress », « @listName » → « listName ». */
export const nue = (cle: string): string => cle.replace(/^@/, "").replace(/^[a-z]+:/i, "");

/**
 * Une case COCHÉE d'un formulaire national : l'élément est vide, ou ne porte
 * que « vrai » — `""`, `{}`, `{ "@xsi:type": "xs:string" }`,
 * `{ "@ns2:type": "ns4:boolean", "#text": "true" }` (les quatre écritures
 * relevées pour la même case). C'est sa présence qui parle.
 */
export const estCochee = (v: unknown): boolean =>
  v === null ||
  v === undefined ||
  (typeof v === "string" && v.trim() === "") ||
  (estArbre(v) && Object.keys(v).every((c) => c.startsWith("@") || c === "#text") && ["", "true"].includes(texteDe(v)));

/** Le champ d'un nœud, quel que soit son préfixe (`cbc:Name`, `Name`). */
export function champ(noeud: unknown, nom: string): unknown {
  if (!estArbre(noeud)) return undefined;
  for (const [cle, valeur] of Object.entries(noeud)) if (!cle.startsWith("@") && nue(cle) === nom) return valeur;
  return undefined;
}

/** Descend de champ en champ ; d'une liste, prend le premier élément. */
export function chemin(noeud: unknown, ...noms: string[]): unknown {
  let ici: unknown = noeud;
  for (const nom of noms) {
    ici = champ(Array.isArray(ici) ? ici[0] : ici, nom);
    if (ici === undefined) return undefined;
  }
  return ici;
}

/**
 * Tous les nœuds qui portent cette étiquette, où qu'ils soient — une liste est
 * dépliée. On ne redescend pas dans un nœud trouvé.
 */
export function tous(noeud: unknown, nom: string): unknown[] {
  const trouves: unknown[] = [];
  const chercher = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(chercher);
    if (!estArbre(n)) return;
    for (const [cle, valeur] of Object.entries(n)) {
      if (cle.startsWith("@")) continue;
      if (nue(cle) === nom) trouves.push(...enListe(valeur));
      else chercher(valeur);
    }
  };
  chercher(noeud);
  return trouves;
}

// Les unités de durée d'un avis européen (`@unitCode`), relevées : MONTH, DAY, YEAR.
const UNITES: Record<string, [string, string]> = { DAY: ["jour", "jours"], WEEK: ["semaine", "semaines"], MONTH: ["mois", "mois"], YEAR: ["an", "ans"] };
export const monnaieEnClair = (code: string): string => (code === "EUR" ? "euros" : code);

/** Le texte nu d'une feuille : la chaîne, le nombre, ou ce qui est sous « #text ». Sans unité ni monnaie. */
export function texteDe(noeud: unknown): string {
  if (typeof noeud === "string" || typeof noeud === "number" || typeof noeud === "boolean") return propre(String(noeud));
  if (!estArbre(noeud)) return "";
  const texte = noeud["#text"];
  return typeof texte === "string" || typeof texte === "number" || typeof texte === "boolean" ? propre(String(texte)) : "";
}

/**
 * La valeur d'une feuille. Dans un avis européen elle est sous « #text », avec
 * son unité (`@unitCode`) ou sa monnaie (`@currencyID`) en attribut : on les
 * rend à la valeur — « 12 mois », « 2800000 euros ».
 */
export function valeurDe(noeud: unknown): string {
  const valeur = texteDe(noeud);
  if (!valeur || !estArbre(noeud)) return valeur;
  const unite = noeud["@unitCode"];
  if (typeof unite === "string" && unite) return `${valeur} ${UNITES[unite] ? UNITES[unite][valeur === "1" ? 0 : 1] : unite}`;
  const monnaie = noeud["@currencyID"];
  if (typeof monnaie === "string" && monnaie) return `${valeur} ${monnaieEnClair(monnaie)}`;
  return valeur;
}

/**
 * Une date ou une heure, sans le décalage horaire que la plateforme y a collé.
 *
 * ⚠️  Ce décalage ne vaut rien. Relevé sur 241 avis européens : 86 portent
 *     « +02:00 » (l'heure d'été du jour de la SAISIE) sur une échéance de
 *     novembre, d'autres « +03:00 » ou « -04:00 ». Ce que l'acheteur a tapé —
 *     « 12:00 » — est ce qui compte, ce que son règlement de consultation dit,
 *     et ce que boamp.fr affiche. On garde donc l'heure telle qu'écrite, et
 *     rien d'autre : un modèle à qui l'on donne « 12:00:00+02:00 » se met à
 *     convertir.
 */
export function sansDecalage(v: string): string {
  // « 2026-11-19+01:00 » → « 2026-11-19 »
  let m = /^(\d{4}-\d{2}-\d{2})(?:Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (m) return m[1];
  // « 12:00:00+02:00 », « 12:00:00.000+02:00 » → « 12:00 »
  m = /^(\d{2}:\d{2})(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (m) return m[1];
  // « 2026-11-04T12:00:00 » (avis national) → « 2026-11-04 à 12:00 »
  m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.exec(v);
  if (m) return `${m[1]} à ${m[2]}`;
  return v;
}

/** « attestationObligationsFiscales » → « attestation obligations fiscales » ; « DC1 » reste « DC1 ». */
export function enMots(cle: string): string {
  return cle
    .replace(/([a-zà-ÿ])([A-Z])/g, "$1 $2")
    .split(" ")
    .map((mot) => (/^[A-Z0-9-]+$/.test(mot) ? mot : mot.toLowerCase()))
    .join(" ");
}

/** « 2400000 » → « 2 400 000 » ; ce qui n'est pas un nombre est rendu tel quel. */
export function nombreEnClair(v: string): string {
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n) || !/^\s*\d[\d\s]*([.,]\d+)?\s*$/.test(v)) return v;
  // Des espaces ordinaires entre les milliers : ce texte se copie, s'envoie et se cherche.
  const [entier, decimales] = (Math.round(n * 100) / 100).toString().split(".");
  return entier.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + (decimales ? `,${decimales.padEnd(2, "0")}` : "");
}
