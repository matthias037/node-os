import { test, describe } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";

import { analyseEnDocx, corpsDuDocument, nomDuDocument, titreDeConsigne } from "@/lib/autopilot/analyse-docx";
import { texteDeWordXml } from "@/lib/dossiers/lecture";
import { ressembleAUneAnalyse } from "@/lib/autopilot/analyse";

/**
 * Une analyse de l'atelier, rangée en document Word (26/10/2026). Ce qui
 * compte : le fichier s'ouvre (un vrai paquet Word), il se LIT par le lecteur
 * des documents — sinon les assistants ne le retrouveraient pas —, et son nom
 * porte la date, pour qu'une citation dise de quand datent les chiffres.
 */

const ANALYSE = [
  "## Factures impayées",
  "",
  "Trois factures restent dues, pour **4 250,00 €** au total.",
  "",
  "| Client | Montant | Échéance |",
  "|---|---|---|",
  "| Atelier du Pont | 1 250,00 € | 2 octobre |",
  "| Menuiserie & Fils <SARL> | 3 000,00 € | 9 octobre |",
  "",
  "- Relancer l'Atelier du Pont",
  "1. Appeler la menuiserie",
].join("\n");

describe("l'analyse en document Word", () => {
  test("un vrai paquet Word, que le lecteur des documents sait lire", async () => {
    const octets = await analyseEnDocx({ consigne: "Quelles factures sont impayées ?", texte: ANALYSE, entreprise: "Atelier Exemple", date: new Date("2026-10-26T09:00:00Z") });
    const zip = await JSZip.loadAsync(octets);
    for (const f of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"]) assert.ok(zip.file(f), f);
    const texte = texteDeWordXml(await zip.file("word/document.xml")!.async("string"));
    assert.match(texte, /Quelles factures sont impayées/);
    assert.match(texte, /26 octobre 2026/);
    assert.match(texte, /4 250,00 €/);
    assert.match(texte, /Menuiserie & Fils <SARL>/, "les caractères spéciaux survivent à l'échappement");
    assert.match(texte, /Appeler la menuiserie/);
  });

  test("les marques du Markdown ne restent pas dans le document", () => {
    const xml = corpsDuDocument(ANALYSE);
    assert.doesNotMatch(xml, /\*\*|##|\|---/);
    assert.match(xml, /<w:tbl>/);
  });

  test("⚠️  le nom commence par la date : une citation dit toujours de quand datent les chiffres", () => {
    const nom = nomDuDocument("Quelles factures sont impayées depuis plus de 30 jours ?", new Date("2026-10-26T22:30:00Z"));
    assert.equal(nom, "Analyse du 26-10-2026 — Quelles factures sont impayées depuis plus de 30 jours.docx");
    assert.doesNotMatch(nomDuDocument("Chiffre / marge : « T3 » ?", new Date()), /[\\/:*?"<>|]/);
    assert.ok(titreDeConsigne("a".repeat(200)).length <= 71);
  });

  test("la question ne se pose que sous une vraie analyse", () => {
    assert.equal(ressembleAUneAnalyse("C'est fait : la tâche est créée."), false);
    assert.equal(ressembleAUneAnalyse(ANALYSE), true);
    assert.equal(ressembleAUneAnalyse("x".repeat(800)), true);
  });
});
