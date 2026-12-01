/**
 * Le modèle de devis bâtiment, à télécharger en Excel — outil gratuit
 * `/outils/modele-devis-batiment`.
 *
 * ── Pourquoi il est FABRIQUÉ et non déposé ──────────────────────────────────
 *
 * Un fichier `.xlsx` posé dans `public/` vieillirait sans que personne le
 * voie : un taux, une mention, une date. Construit ici, il se lit comme du
 * code, se teste comme du code (`tests/outils-gratuits.test.mts` le rouvre et
 * vérifie ses formules), et suit les règles de `tva-batiment.ts` — la mention
 * qu'il porte est la même que celle du calculateur.
 *
 * ── Ce que le modèle contient ───────────────────────────────────────────────
 *
 *   • les mentions d'un devis entre professionnels ou pour un particulier ;
 *   • des lignes avec un taux de TVA au choix (5,5 / 10 / 20 %) et des
 *     formules : rien à calculer à la main ;
 *   • les totaux PAR TAUX, comme une facture doit les donner ;
 *   • la mention de TVA réduite que le client certifie (depuis le 16/02/2025,
 *     elle remplace l'attestation) ;
 *   • un onglet « Mode d'emploi ».
 *
 * Aucune donnée réelle : les exemples sont fictifs et marqués comme tels.
 */

import { MENTION_10, MENTION_5_5 } from "./tva-batiment";

export const NOM_FICHIER = "modele-devis-batiment-NODE-OS.xlsx";
export const TAUX_PROPOSES = [5.5, 10, 20] as const;

/** Première et dernière ligne du tableau des prestations. */
export const PREMIERE_LIGNE = 18;
export const NOMBRE_DE_LIGNES = 15;
export const DERNIERE_LIGNE = PREMIERE_LIGNE + NOMBRE_DE_LIGNES - 1;

const ENCRE = "FF101828";
const FRAMBOISE = "FFE11D48";
const GRIS = "FF667085";
const FOND = "FFF8F6F3";

export async function fabriquerModeleDevis(): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const classeur = new ExcelJS.Workbook();
  classeur.creator = "NØDE OS — node-os.fr";
  classeur.title = "Modèle de devis bâtiment";

  const f = classeur.addWorksheet("Devis", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    views: [{ showGridLines: false }],
  });
  f.columns = [
    { key: "a", width: 46 },
    { key: "b", width: 10 },
    { key: "c", width: 10 },
    { key: "d", width: 14 },
    { key: "e", width: 10 },
    { key: "f", width: 15 },
  ];

  const titre = (cellule: string, texte: string, taille = 11, couleur = ENCRE) => {
    const c = f.getCell(cellule);
    c.value = texte;
    c.font = { bold: true, size: taille, color: { argb: couleur } };
  };
  const texte = (cellule: string, valeur: string, couleur = ENCRE) => {
    const c = f.getCell(cellule);
    c.value = valeur;
    c.font = { size: 10, color: { argb: couleur } };
  };

  // ── En-tête ───────────────────────────────────────────────────────────────
  titre("A1", "DEVIS", 20, FRAMBOISE);
  texte("D1", "N° de devis :");
  texte("E1", "D-2026-001");
  texte("D2", "Date :");
  texte("E2", "[jj/mm/aaaa]");
  texte("D3", "Valable jusqu'au :");
  texte("E3", "[jj/mm/aaaa]");

  titre("A5", "Votre entreprise");
  texte("A6", "[Dénomination ou nom de l'entrepreneur]");
  texte("A7", "[Adresse du siège]");
  texte("A8", "SIREN / SIRET : [ ]   N° TVA : FR[ ]");
  texte("A9", "Assurance décennale : [assureur, n° de contrat, zone couverte]");

  titre("D5", "Client");
  texte("D6", "[Nom ou dénomination]");
  texte("D7", "[Adresse]");
  texte("D8", "SIREN du client (s'il est professionnel) : [ ]");
  texte("D9", "Adresse du chantier : [ ]");

  titre("A11", "Objet des travaux");
  texte("A12", "[Description du chantier, date de début et durée prévues]");

  // ── Tableau des prestations ───────────────────────────────────────────────
  const entetes = ["Désignation", "Quantité", "Unité", "Prix unitaire HT", "TVA %", "Total HT"];
  const ligneEntete = f.getRow(PREMIERE_LIGNE - 1);
  entetes.forEach((e, i) => {
    const c = ligneEntete.getCell(i + 1);
    c.value = e;
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ENCRE } };
    c.alignment = { vertical: "middle", horizontal: i === 0 ? "left" : "center" };
  });
  ligneEntete.height = 20;

  const exemples: [string, number, string, number, number][] = [
    ["Exemple — Dépose de l'existant", 1, "forfait", 350, 10],
    ["Exemple — Isolation des combles, laine minérale", 60, "m²", 32, 5.5],
    ["Exemple — Fourniture et pose de prises", 6, "u", 45, 10],
  ];

  for (let r = PREMIERE_LIGNE; r <= DERNIERE_LIGNE; r++) {
    const ligne = f.getRow(r);
    const ex = exemples[r - PREMIERE_LIGNE];
    if (ex) {
      ligne.getCell(1).value = ex[0];
      ligne.getCell(2).value = ex[1];
      ligne.getCell(3).value = ex[2];
      ligne.getCell(4).value = ex[3];
      ligne.getCell(5).value = ex[4];
    }
    ligne.getCell(5).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"5.5,10,20"'],
      showErrorMessage: true,
      errorTitle: "Taux de TVA",
      error: "Choisissez 5.5, 10 ou 20.",
    };
    ligne.getCell(6).value = { formula: `IF(B${r}="","",B${r}*D${r})` };
    ligne.getCell(4).numFmt = '#,##0.00" €"';
    ligne.getCell(6).numFmt = '#,##0.00" €"';
    for (let col = 1; col <= 6; col++) {
      const c = ligne.getCell(col);
      c.border = { bottom: { style: "hair", color: { argb: "FFD0D5DD" } } };
      if (!c.font) c.font = { size: 10 };
      if (r % 2 === 0) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FOND } };
    }
  }

  // ── Totaux, par taux ──────────────────────────────────────────────────────
  const plage = (col: string) => `${col}${PREMIERE_LIGNE}:${col}${DERNIERE_LIGNE}`;
  let r = DERNIERE_LIGNE + 2;
  const totalHt = r;
  f.getCell(`E${r}`).value = "Total HT";
  f.getCell(`F${r}`).value = { formula: `SUM(${plage("F")})` };
  r++;
  const lignesTva: number[] = [];
  for (const taux of TAUX_PROPOSES) {
    f.getCell(`E${r}`).value = `TVA ${String(taux).replace(".", ",")} %`;
    f.getCell(`F${r}`).value = { formula: `SUMIF(${plage("E")},${taux},${plage("F")})*${taux}/100` };
    lignesTva.push(r);
    r++;
  }
  const totalTtc = r;
  f.getCell(`E${r}`).value = "Total TTC";
  f.getCell(`F${r}`).value = { formula: `F${totalHt}+${lignesTva.map((l) => `F${l}`).join("+")}` };
  for (let l = totalHt; l <= totalTtc; l++) {
    f.getCell(`E${l}`).font = { bold: l === totalTtc || l === totalHt, size: 10 };
    f.getCell(`F${l}`).numFmt = '#,##0.00" €"';
    f.getCell(`F${l}`).font = { bold: l === totalTtc || l === totalHt, size: l === totalTtc ? 12 : 10 };
  }
  f.getCell(`F${totalTtc}`).font = { bold: true, size: 12, color: { argb: FRAMBOISE } };

  // ── Conditions et mentions ────────────────────────────────────────────────
  r = totalTtc + 2;
  titre(`A${r}`, "Conditions");
  const conditions = [
    "Acompte à la commande : [ ] % — solde à la fin des travaux.",
    "Paiement à [30] jours. Pas d'escompte pour paiement anticipé.",
    "En cas de retard : pénalités au taux de [ ] % et, pour un client professionnel, indemnité forfaitaire de 40 € pour frais de recouvrement.",
    "Devis gratuit. [Si les travaux le justifient : ce devis est payant, au prix de [ ] €.]",
  ];
  for (const ligne of conditions) {
    r++;
    texte(`A${r}`, ligne, GRIS);
  }

  r += 2;
  titre(`A${r}`, "TVA à taux réduit — à garder si une ligne est à 5,5 % ou 10 %");
  r++;
  texte(`A${r}`, MENTION_5_5, GRIS);
  r++;
  texte(`A${r}`, MENTION_10, GRIS);
  r++;
  texte(
    `A${r}`,
    "Ne gardez que la phrase qui correspond à vos lignes. Aucune formule n'est imposée : celle-ci est une proposition.",
    GRIS,
  );
  f.getRow(r).getCell(1).font = { italic: true, size: 9, color: { argb: GRIS } };

  r += 2;
  titre(`A${r}`, "Bon pour accord");
  texte(`D${r}`, "Date et signature du client :");
  r++;
  texte(`A${r}`, "Mention manuscrite « Devis reçu avant l'exécution des travaux, bon pour accord ».", GRIS);

  r += 3;
  const pied = f.getCell(`A${r}`);
  pied.value = {
    text: "Modèle offert par NØDE OS — faites vos devis en 2 minutes, et la facture électronique suit : node-os.fr",
    hyperlink: "https://node-os.fr/outils",
  };
  pied.font = { size: 9, color: { argb: FRAMBOISE }, underline: true };

  for (let l = 1; l <= r; l++) {
    const c = f.getCell(`A${l}`);
    c.alignment = { ...(c.alignment ?? {}), wrapText: true, vertical: "top" };
  }

  // ── Mode d'emploi ─────────────────────────────────────────────────────────
  const m = classeur.addWorksheet("Mode d'emploi", { views: [{ showGridLines: false }] });
  m.getColumn(1).width = 100;
  const etapes = [
    ["Mode d'emploi du modèle de devis", true],
    ["1. Remplacez tout ce qui est entre crochets [ ] par vos informations.", false],
    ["2. Supprimez les trois lignes « Exemple » et saisissez vos prestations : le total HT de chaque ligne se calcule seul.", false],
    ["3. Choisissez le taux de TVA de chaque ligne dans la liste (5,5, 10 ou 20). Les totaux par taux et le total TTC se calculent seuls.", false],
    ["4. Taux réduit (5,5 % ou 10 %) : il ne vaut que pour un logement achevé depuis plus de deux ans. Gardez la mention correspondante : depuis le 16 février 2025, elle remplace l'attestation papier.", false],
    ["5. Pour un client professionnel, son SIREN deviendra obligatoire sur la facture avec la facture électronique (1er septembre 2027 pour les PME).", false],
    ["", false],
    ["Pas sûr du taux ? Le calculateur gratuit : https://node-os.fr/outils/tva-travaux", false],
    ["Votre facture est-elle prête pour la facture électronique ? https://node-os.fr/outils/verifier-facture", false],
    ["", false],
    ["Ce modèle est un point de départ. Pour un cas particulier, demandez l'avis de votre expert-comptable.", false],
  ] as const;
  etapes.forEach(([t, gras], i) => {
    const c = m.getCell(`A${i + 1}`);
    c.value = t;
    c.font = { bold: gras, size: gras ? 14 : 11, color: { argb: gras ? FRAMBOISE : ENCRE } };
    c.alignment = { wrapText: true, vertical: "top" };
  });

  const tampon = await classeur.xlsx.writeBuffer();
  return Buffer.from(tampon as ArrayBuffer);
}
