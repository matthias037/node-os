import { teinteDe } from "@/config/crm-champs";
import type { ImportanceErp, NiveauImportance, ProjetErp } from "@/config/erp";

/**
 * Le projet et l'importance d'un document — de quoi trier et colorer une liste
 * de relances (16/10/2026). Rien ici n'appelle Frappe : l'écran lit, ces
 * fonctions décident.
 *
 * ── Le projet ───────────────────────────────────────────────────────────────
 *
 * Une relance est rattachée à sa fiche par deux champs : son type (« CRM
 * Deal ») et son nom (« CRM-DEAL-2026-00001 »). Le projet est cette fiche ; sa
 * clé réunit les deux, parce qu'une piste et une affaire peuvent porter le même
 * nom. Son LIBELLÉ est lu chez la fiche (l'entreprise d'une affaire) ; à défaut
 * — fiche illisible pour ce compte, supprimée, type inconnu — on montre son nom
 * brut : un projet ne disparaît jamais de la liste faute d'avoir été nommé.
 */

type Doc = { name: string } & Record<string, unknown>;

/** Le texte d'une valeur, ou rien. */
function texte(valeur: unknown): string {
  return typeof valeur === "string" ? valeur.trim() : "";
}

/** La clé du projet d'un document (« CRM Deal|CRM-DEAL-… »), ou `null` s'il n'est rattaché à rien. */
export function cleDeProjet(doc: Doc, projet: ProjetErp): string | null {
  const type = texte(doc[projet.champType]);
  const nom = texte(doc[projet.champNom]);
  return type && nom ? `${type}|${nom}` : null;
}

/** Ce qu'il faut lire pour nommer les projets : les noms, par type de fiche connu. */
export function projetsALire(docs: readonly Doc[], projet: ProjetErp): Map<string, string[]> {
  const parType = new Map<string, Set<string>>();
  for (const doc of docs) {
    const type = texte(doc[projet.champType]);
    const nom = texte(doc[projet.champNom]);
    if (!type || !nom || !projet.titres[type]) continue;
    if (!parType.has(type)) parType.set(type, new Set());
    parType.get(type)!.add(nom);
  }
  return new Map([...parType].map(([type, noms]) => [type, [...noms].sort()]));
}

/**
 * Les libellés des fiches lues : le premier champ non vide parmi ceux que le
 * registre préfère. Une fiche qui n'en a aucun n'a pas de libellé ici.
 */
export function libellesDeProjets(
  lus: readonly { type: string; fiches: readonly Doc[] }[],
  projet: ProjetErp,
): Map<string, string> {
  const libelles = new Map<string, string>();
  for (const { type, fiches } of lus) {
    const champs = projet.titres[type] ?? [];
    for (const fiche of fiches) {
      const libelle = champs.map((c) => texte(fiche[c])).find(Boolean);
      if (libelle) libelles.set(`${type}|${fiche.name}`, libelle);
    }
  }
  return libelles;
}

/** Le libellé du projet d'un document ; son nom brut s'il n'a pas pu être lu ; `null` sans projet. */
export function libelleDeProjet(doc: Doc, projet: ProjetErp, libelles: ReadonlyMap<string, string>): string | null {
  const cle = cleDeProjet(doc, projet);
  if (!cle) return null;
  return libelles.get(cle) ?? texte(doc[projet.champNom]);
}

/** Un projet présent dans la liste, avec le nombre de documents qui s'y rattachent. */
export interface ProjetPresent {
  cle: string;
  libelle: string;
  nombre: number;
}

const ORDRE_ALPHABETIQUE = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

/**
 * Les projets de la liste, dans l'ordre alphabétique. Deux fiches qui portent
 * le même libellé (deux affaires avec la même entreprise) sont départagées par
 * leur nom : deux filtres identiques à l'écran n'en feraient qu'un pour l'œil.
 */
export function projetsPresents(
  docs: readonly Doc[],
  projet: ProjetErp,
  libelles: ReadonlyMap<string, string>,
): ProjetPresent[] {
  const parCle = new Map<string, ProjetPresent>();
  for (const doc of docs) {
    const cle = cleDeProjet(doc, projet);
    if (!cle) continue;
    const present = parCle.get(cle);
    if (present) present.nombre += 1;
    else parCle.set(cle, { cle, libelle: libelleDeProjet(doc, projet, libelles) ?? cle, nombre: 1 });
  }
  const projets = [...parCle.values()];
  const parLibelle = new Map<string, number>();
  for (const p of projets) parLibelle.set(p.libelle, (parLibelle.get(p.libelle) ?? 0) + 1);
  for (const p of projets) {
    if ((parLibelle.get(p.libelle) ?? 0) > 1) p.libelle = `${p.libelle} · ${p.cle.split("|")[1]}`;
  }
  return projets.sort((a, b) => ORDRE_ALPHABETIQUE.compare(a.libelle, b.libelle));
}

// ── L'importance ─────────────────────────────────────────────────────────────

/** Le niveau d'importance d'une valeur, ou `null` si elle n'en est pas un. */
export function niveauDImportance(valeur: unknown, importance: ImportanceErp): NiveauImportance | null {
  return importance.niveaux.find((n) => n.valeur === valeur) ?? null;
}

/** Le rang, pour trier : 0 pour une importance absente ou inconnue — elle passe après « Basse ». */
export function rangDImportance(valeur: unknown, importance: ImportanceErp): number {
  return niveauDImportance(valeur, importance)?.rang ?? 0;
}

/** La teinte d'un niveau, en hexadécimal. */
export function teinteDImportance(niveau: NiveauImportance): string {
  return teinteDe(niveau.couleur) ?? "#8b8d98";
}
