/**
 * Une pièce jointe telle que la plateforme d'agents doit la recevoir.
 *
 * ── Ce qui a été mesuré le 15/09/2026 ───────────────────────────────────────
 *
 * `FileReader.readAsDataURL` produit `data:<type>;base64,…` — SANS le nom du
 * fichier, et avec le type que le navigateur veut bien annoncer. Rejoué en
 * production avec une liste de prospects `.xlsx` :
 *
 *   • type exact              → le tableur est lu ;
 *   • `application/octet-stream` → l'archive est décodée comme du texte, et le
 *     modèle « résume » du charabia ;
 *   • type vide               → la pièce jointe est écartée sans un mot.
 *
 * Le type dépend du système et des logiciels installés : Windows annonce un
 * `.csv` comme `application/vnd.ms-excel` dès qu'Excel est là, et un poste sans
 * bureautique n'annonce parfois rien. On le déduit donc de l'EXTENSION, et le
 * nom voyage avec le contenu (`;name=`), que la plateforme sait lire.
 *
 * ⚠️  Une IMAGE part inchangée : elle est transmise telle quelle au modèle de
 *     vision, qui attend `data:image/png;base64,…` et rien d'autre.
 */

const TYPES_PAR_EXTENSION: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
};

export function pieceJointePourAgent(
  nom: string,
  typeNavigateur: string,
  dataUrl: string,
): string {
  if (typeNavigateur.startsWith("image/")) return dataUrl;

  const virgule = dataUrl.indexOf(",");
  if (!dataUrl.startsWith("data:") || virgule === -1) return dataUrl;
  const contenu = dataUrl.slice(virgule + 1);

  const extension = nom.includes(".") ? nom.split(".").pop()!.toLowerCase() : "";
  const type = TYPES_PAR_EXTENSION[extension] ?? (typeNavigateur || "application/octet-stream");

  // `encodeURIComponent` échappe « ; » et « , » — les deux séparateurs d'une
  // data URL. Un nom qui en contiendrait casserait sinon le découpage.
  return `data:${type};name=${encodeURIComponent(nom)};base64,${contenu}`;
}
