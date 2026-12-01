/**
 * Fabrique les classeurs d'exemple des visites guidées.
 *
 *     cd launcher && node --import ./tests/resolution.mjs scripts/fabriquer-exemples.mts
 *
 * Leur contenu est écrit UNE fois, dans `src/config/exemples-visite.ts` — la
 * bulle de la visite en montre les premières lignes. Ce script n'invente rien :
 * il recopie ces lignes dans de vrais classeurs, rangés dans `public/exemples/`
 * et gardés dans le dépôt. Après avoir modifié un exemple : relancer ce script,
 * puis `npm test` — un essai relit chaque classeur avec le lecteur de
 * l'assistant et le compare à ce module.
 *
 * ⚠️  Un classeur n'est jamais le même à l'octet près d'une fabrication à
 *     l'autre (l'archive porte l'heure). L'essai compare donc ce qu'on y LIT.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import ExcelJS from "exceljs";

import { EXEMPLES_DE_VISITE, type ExempleDeFichier } from "@/config/exemples-visite";

const DOSSIER = path.resolve(import.meta.dirname, "..", "public", "exemples");
/** Une date fixe : le fichier ne dit pas quand il a été fabriqué. */
const NAISSANCE = new Date(Date.UTC(2026, 9, 12));

function enDate(valeur: string | number): Date | string | number {
  const m = typeof valeur === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur) : null;
  // En temps universel : lu ailleurs, le jour ne doit pas reculer d'un cran.
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : valeur;
}

async function fabriquer(exemple: ExempleDeFichier): Promise<string> {
  const classeur = new ExcelJS.Workbook();
  classeur.creator = "NØDE OS";
  classeur.lastModifiedBy = "NØDE OS";
  classeur.created = NAISSANCE;
  classeur.modified = NAISSANCE;
  classeur.title = `Exemple — ${exemple.contenu}`;
  classeur.description = "Données inventées, pour essayer l'assistant. Aucune de ces entreprises ni de ces personnes n'existe.";

  const feuille = classeur.addWorksheet(exemple.feuille);
  feuille.addRow([...exemple.colonnes]);
  for (const ligne of exemple.lignes) {
    feuille.addRow(ligne.map((valeur, colonne) => (exemple.dates?.includes(colonne) ? enDate(valeur) : valeur)));
  }

  // Un tableur qui ressemble à un tableur : titres en gras, colonnes à la largeur du texte.
  feuille.getRow(1).font = { bold: true };
  feuille.views = [{ state: "frozen", ySplit: 1 }];
  exemple.colonnes.forEach((titre, i) => {
    const colonne = feuille.getColumn(i + 1);
    const plusLong = Math.max(titre.length, ...exemple.lignes.map((l) => String(l[i]).length));
    colonne.width = Math.min(48, Math.max(12, plusLong + 2));
    if (exemple.dates?.includes(i)) colonne.numFmt = "dd/mm/yyyy";
    if (exemple.prix?.includes(i)) colonne.numFmt = '#,##0.00 "€"';
  });

  const chemin = path.join(DOSSIER, exemple.nom);
  await writeFile(chemin, Buffer.from(await classeur.xlsx.writeBuffer()));
  return chemin;
}

await mkdir(DOSSIER, { recursive: true });
for (const exemple of EXEMPLES_DE_VISITE) {
  const chemin = await fabriquer(exemple);
  console.log(`✔ ${path.relative(process.cwd(), chemin)} — ${exemple.lignes.length} lignes, ${exemple.colonnes.length} colonnes`);
}
