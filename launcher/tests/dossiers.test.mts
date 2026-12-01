import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";

import { TEXTES_DU_STOCKAGE_LU } from "@/config/dossiers";
import {
  identifiantDe,
  lireIdentifiant,
  phraseDuRefus,
  resultatDeContenu,
  resultatDeLecture,
  resultatDeRecherche,
  resultatDesOuverts,
} from "@/lib/atelier/outils/dossiers";
import { outilParNom, outilsPour } from "@/lib/atelier/outils";
import { aRenduQuelqueChose, litDeLExterieur, type Outil } from "@/lib/atelier/registre";
import { LiaisonInutilisable } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur, RefusDeJeton } from "@/lib/comptes-relies/erreurs";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import type { DossierOuvert } from "@/lib/dossiers/depot";
import { PROFONDEUR_MAX, dossierOuvertContenant, garderCeuxDeLEnclos } from "@/lib/dossiers/enclos";
import {
  FichierTropGros,
  SansContenu,
  identifiantPlausible,
  nomPropre,
  type Element,
  type Explorateur,
} from "@/lib/dossiers/explorateur";
import {
  DOSSIERS_EXPLORES_MAX,
  EXPORTS,
  cibleDeTelechargement,
  enElement as elementGoogle,
  explorateurGoogle,
} from "@/lib/dossiers/google";
import {
  CARACTERES_PAR_PARTIE,
  FORMATS_LUS,
  LectureImpossible,
  PAGES_PAR_PARTIE,
  PARTIES_MAX,
  lireFichier,
  natureDuFichier,
  pagesDuPdf,
  texteBrut,
  texteDeWordXml,
  tranches,
  type Ocr,
} from "@/lib/dossiers/lecture";
import { RACINES_MAX, enElement as elementMicrosoft, explorateurMicrosoft } from "@/lib/dossiers/microsoft";
import {
  CONTENU_MAX,
  RESULTATS_MAX,
  RefusDesDossiers,
  TAILLE_MAX,
  chercherDansLesDossiers,
  contenuDUnDossier,
  dossiersDeLaPersonne,
  lireUnFichier,
  motifDe,
  ouvrir,
  parcourir,
  type MotifDeRefus,
  type MoyensDesDossiers,
} from "@/lib/dossiers/service";
import { PORTEE_DOSSIERS } from "@/lib/google-agenda/oauth";
import { clientGraph } from "@/lib/microsoft365/graph";
import { ExtractionError } from "@/lib/onboarding/extraction";

import {
  HOTE_DE_TELECHARGEMENT,
  RACINE_DRIVE,
  RACINE_ONEDRIVE,
  fauxDriveLu,
  fauxOneDriveLu,
  type FauxDriveLu,
  type FauxOneDriveLu,
} from "./donnees/faux-dossiers";

/**
 * La lecture des dossiers par l'assistant : chercher et lire dans les dossiers
 * de son stockage (Google Drive, OneDrive) que la personne a COCHÉS.
 *
 * ⚠️  Les stockages sont des DOUBLES : ces tests éprouvent notre logique contre
 *     la forme que Google et Microsoft DOCUMENTENT, pas contre ce qu'ils
 *     répondent réellement — c'est l'essai sur un vrai compte qui le dira
 *     (`ops/LECTURE-DOSSIERS.md`). Ce qui tient à la base (la liste des
 *     dossiers, le cloisonnement par personne, ce qui part quand on délie) est
 *     éprouvé contre un vrai PostgreSQL par `./ops/essai-connecteurs.sh`.
 *
 * ── Ce que ces tests gardent, et pourquoi ───────────────────────────────────
 *
 * L'autorisation accordée couvre TOUT le stockage. Quatre fautes y seraient
 * graves, et aucune ne se verrait à l'écran :
 *
 *   • montrer ou lire à l'assistant un fichier hors des dossiers cochés ;
 *   • croire l'identifiant que le modèle fournit ;
 *   • envoyer le jeton — qui lit tout un stockage — ailleurs que chez le
 *     fournisseur ;
 *   • payer la lecture de cent pages pour une question qui en demandait six.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const source = (chemin: string) => readFileSync(path.join(RACINE, "src", chemin), "utf8");
/** Le code sans ses commentaires : une règle écrite dans un commentaire n'est pas une règle tenue. */
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

const texte = (octets: Uint8Array) => Buffer.from(octets).toString("utf8");
const TYPE_DOC = "application/vnd.google-apps.document";
const TYPE_FEUILLE = "application/vnd.google-apps.spreadsheet";
const TYPE_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const TYPE_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Un PDF de rien : son en-tête, et un arbre de pages qui dit combien il en compte. */
const pdf = (pages: number, corps = "") => `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count ${pages} >>\nendobj\n${corps}\n%%EOF`;

/**
 * Le Drive d'une personne :
 *
 *   Mon Drive
 *   ├── Clients            ← OUVERT
 *   │   ├── Dupont
 *   │   │   ├── Devis Dupont.pdf
 *   │   │   └── Notes de chantier      (Google Docs)
 *   │   ├── Tarifs 2026                (Google Sheets)
 *   │   └── contrat martin.txt
 *   ├── Compta
 *   │   └── Bilan dupont 2025.pdf      ← HORS de l'enclos
 *   └── Perso
 *       └── passeport dupont.pdf       ← HORS de l'enclos
 */
function driveDeTest(): FauxDriveLu {
  const d = fauxDriveLu();
  d.dossier("D_CLIENTS", "Clients");
  d.dossier("D_DUPONT", "Dupont", "D_CLIENTS");
  d.dossier("D_COMPTA", "Compta");
  d.dossier("D_PERSO", "Perso");
  d.fichier("F_DEVIS", "Devis Dupont.pdf", "D_DUPONT", { contenu: pdf(3), modifiedTime: "2026-09-30T10:00:00Z" });
  d.fichier("F_NOTES", "Notes de chantier", "D_DUPONT", { mimeType: TYPE_DOC, exports: { "text/plain": "Chantier dupont : pose le 12." } });
  d.fichier("F_TARIFS", "Tarifs 2026", "D_CLIENTS", { mimeType: TYPE_FEUILLE, exports: {} });
  d.fichier("F_CONTRAT", "contrat martin.txt", "D_CLIENTS", { mimeType: "text/plain", contenu: "Contrat Martin : plomberie, 2 400 euros." });
  d.fichier("F_BILAN", "Bilan dupont 2025.pdf", "D_COMPTA", { contenu: pdf(40) });
  d.fichier("F_PASSEPORT", "passeport dupont.pdf", "D_PERSO", { contenu: pdf(2) });
  return d;
}

/** Le même, chez Microsoft — identifiants en majuscules, comme les siens. */
function oneDriveDeTest(): FauxOneDriveLu {
  const o = fauxOneDriveLu();
  o.dossier("M_CLIENTS", "Clients");
  o.dossier("M_DUPONT", "Dupont", "M_CLIENTS");
  o.dossier("M_COMPTA", "Compta");
  o.fichier("MF_DEVIS", "Devis Dupont.pdf", "M_DUPONT", { contenu: pdf(3) });
  o.fichier("MF_CONTRAT", "contrat martin.txt", "M_CLIENTS", { mimeType: "text/plain", contenu: "Contrat Martin : plomberie." });
  o.fichier("MF_BILAN", "Bilan dupont 2025.pdf", "M_COMPTA", { contenu: pdf(40) });
  return o;
}

const google = (d: FauxDriveLu) => explorateurGoogle("jeton-google", { json: d.json, binaire: d.binaire });
const microsoft = (o: FauxOneDriveLu) => explorateurMicrosoft(clientGraph("jeton-microsoft", o.json), o.binaire);
const noms = (l: { elements: Element[] }) => l.elements.map((e) => e.nom);
const ids = (l: { elements: Element[] }) => l.elements.map((e) => e.id).sort();

describe("ce qu'un nom et un identifiant ont le droit de contenir", () => {
  test("un nom de fichier part dans la réponse d'un outil : une ligne, sans caractère de contrôle, borné", () => {
    assert.equal(nomPropre("  Devis\n\nDupont\t.pdf "), "Devis Dupont .pdf");
    assert.equal(nomPropre(`a${String.fromCharCode(0)}b${String.fromCharCode(0x2028)}c${String.fromCharCode(0x7f)}d`), "a b c d");
    assert.equal(nomPropre("x".repeat(500)).length, 200);
    assert.equal(nomPropre(""), "(sans nom)");
    assert.equal(nomPropre(42), "(sans nom)");
  });

  test("⚠️  un identifiant n'entre dans une adresse que s'il n'y porte ni barre, ni apostrophe, ni espace", () => {
    for (const bon of ["1AbC_dEf-9", "01NKDM7HMOJTVYMDOSXFDK2QJDXCDI3WUK", "D4648F06C91D9D3D!54927", "a.b"]) assert.equal(identifiantPlausible(bon), true, bon);
    for (const mauvais of ["", "a/b", "a'b", "a b", "../x", "a\\b", "a?b=1", "a#b", "x".repeat(201), 12, null, undefined]) {
      assert.equal(identifiantPlausible(mauvais), false, String(mauvais));
    }
  });

  test("l'identifiant donné au modèle porte le fournisseur — et ce qui n'a pas cette forme ne désigne rien", () => {
    assert.equal(identifiantDe("google", "1AbC"), "g:1AbC");
    assert.equal(identifiantDe("microsoft", "01NK!5"), "m:01NK!5");
    assert.deepEqual(lireIdentifiant("g:1AbC"), { fournisseur: "google", id: "1AbC" });
    assert.deepEqual(lireIdentifiant(" m:01NK!5 "), { fournisseur: "microsoft", id: "01NK!5" });
    for (const rien of ["1AbC", "d:1AbC", "g:", "g:a/b", "g:a'b", "G:1AbC", 12, null, undefined, "g:a b"]) assert.equal(lireIdentifiant(rien), null, String(rien));
  });
});

describe("Google Drive : ce qui est demandé, et ce qui en revient", () => {
  test("ce que Drive rend d'un fichier, ramené à ce que nous en gardons", () => {
    assert.deepEqual(elementGoogle({ id: "a", name: "x.pdf", mimeType: "application/pdf", size: "2048", modifiedTime: "2026-10-01T08:00:00Z", parents: ["p"] }), {
      id: "a",
      nom: "x.pdf",
      genre: "fichier",
      type: "application/pdf",
      taille: 2048,
      modifieLe: "2026-10-01T08:00:00Z",
      parent: "p",
    });
    const dossier = elementGoogle({ id: "d", name: "Clients", mimeType: "application/vnd.google-apps.folder", parents: ["p"] });
    assert.equal(dossier?.genre, "dossier");
    assert.equal(dossier?.type, null);
    // À la corbeille — lui, ou le dossier qui le contient — : il n'existe pas pour nous.
    assert.equal(elementGoogle({ id: "a", name: "x", mimeType: "text/plain", trashed: true }), null);
    assert.equal(elementGoogle({ name: "sans identifiant" }), null);
    assert.equal(elementGoogle(null), null);
    // Sans parent (la racine, ou un fichier que quelqu'un d'autre a partagé) : `null`, jamais inventé.
    assert.equal(elementGoogle({ id: "a", name: "x", mimeType: "text/plain" })?.parent, null);
    assert.equal(elementGoogle({ id: "a", name: "x", mimeType: "text/plain", size: "pas un nombre" })?.taille, null);
  });

  test("les sous-dossiers de la racine, puis d'un dossier : des dossiers seulement, par nom", async () => {
    const d = driveDeTest();
    const x = google(d);
    assert.deepEqual(noms(await x.sousDossiers(null, 50)), ["Clients", "Compta", "Perso"]);
    assert.deepEqual(noms(await x.sousDossiers("D_CLIENTS", 50)), ["Dupont"]);
    assert.deepEqual(noms(await x.sousDossiers("D_DUPONT", 50)), []);
    // La racine se dit « root », et aucun fichier n'est demandé.
    assert.match(d.requetes[0], /^mimeType = 'application\/vnd\.google-apps\.folder' and 'root' in parents and trashed = false$/);
    for (const q of d.requetes) assert.match(q, /^mimeType = 'application\/vnd\.google-apps\.folder' and /);
  });

  test("le contenu d'un dossier : ses enfants directs, dossiers d'abord — et rien de la corbeille", async () => {
    const d = driveDeTest();
    d.fichier("F_JETE", "ancien devis.pdf", "D_CLIENTS", { trashed: true });
    const lu = await google(d).contenu("D_CLIENTS", 50);
    assert.deepEqual(noms(lu), ["Dupont", "contrat martin.txt", "Tarifs 2026"]);
    assert.equal(lu.tronque, false);
    assert.deepEqual(d.requetes, ["'D_CLIENTS' in parents and trashed = false"]);
  });

  test("une liste trop longue est coupée, et le DIT", async () => {
    const d = fauxDriveLu();
    d.dossier("D", "Grand");
    for (let i = 0; i < 12; i++) d.fichier(`F${i}`, `fichier ${String(i).padStart(2, "0")}.txt`, "D", { mimeType: "text/plain", contenu: "x" });
    const lu = await google(d).contenu("D", 5);
    assert.equal(lu.elements.length, 5);
    assert.equal(lu.tronque, true);
    assert.equal((await google(d).contenu("D", 12)).tronque, false);
  });

  test("un élément par son identifiant — et « n'existe pas » vaut `null`, pas une erreur", async () => {
    const d = driveDeTest();
    const x = google(d);
    assert.equal((await x.element("F_DEVIS"))?.parent, "D_DUPONT");
    assert.equal(await x.element("INCONNU"), null);
    d.noeuds.get("F_DEVIS")!.trashed = true;
    assert.equal(await x.element("F_DEVIS"), null);
    // La racine n'a pas de parent : c'est là que s'arrête toute remontée.
    assert.equal((await x.element(RACINE_DRIVE))?.parent, null);
  });

  test("⚠️  une recherche ne sort JAMAIS de l'enclos : aucune requête ne nomme un dossier qui n'est pas sous un dossier ouvert", async () => {
    const d = driveDeTest();
    const lu = await google(d).chercher(["D_CLIENTS"], "dupont", 15);
    // Trouvés : le devis (son nom) et les notes (leur texte ne compte pas ici, mais leur dossier s'appelle Dupont : non — seul le fichier compte).
    assert.deepEqual(ids(lu), ["D_DUPONT", "F_DEVIS"]);
    // Le bilan et le passeport portent « dupont » dans leur nom : ils sont AILLEURS, et rien ne les a même demandés.
    for (const q of d.requetes) {
      assert.equal(/D_COMPTA|D_PERSO|'root'/.test(q), false, q);
      for (const parent of q.matchAll(/'([^']+)' in parents/g)) assert.ok(["D_CLIENTS", "D_DUPONT"].includes(parent[1]), q);
    }
    // Le relevé des sous-dossiers d'abord, la recherche ensuite : elle porte sur les deux niveaux d'un coup.
    assert.match(d.requetes.at(-1)!, /^fullText contains 'dupont' and trashed = false and \('D_CLIENTS' in parents or 'D_DUPONT' in parents\)$/);
    assert.equal(lu.partiel, false);
  });

  test("la recherche porte sur des mots entiers, du nom et du texte — et une apostrophe ne ferme pas la requête", async () => {
    const d = driveDeTest();
    d.fichier("F_APO", "l'avenant d'Olivier.txt", "D_CLIENTS", { mimeType: "text/plain", contenu: "avenant" });
    const x = google(d);
    assert.deepEqual(ids(await x.chercher(["D_CLIENTS"], "plomberie", 15)), ["F_CONTRAT"], "dans le texte du contrat");
    assert.deepEqual(ids(await x.chercher(["D_CLIENTS"], "plomb", 15)), [], "un début de mot n'est pas un mot");
    assert.deepEqual(ids(await x.chercher(["D_CLIENTS"], "d'Olivier", 15)), ["F_APO"]);
    assert.match(d.requetes.at(-1)!, /^fullText contains 'd\\'Olivier' and /);
    // Guillemets et antislash n'entrent pas : une phrase mal fermée ferait refuser toute la requête.
    await x.chercher(["D_CLIENTS"], 'contrat "martin\\', 15);
    assert.match(d.requetes.at(-1)!, /^fullText contains 'contrat martin' and /);
    // Rien à chercher, ou nulle part où chercher : aucun appel.
    const avant = d.requetes.length;
    assert.deepEqual(await x.chercher(["D_CLIENTS"], '  " ', 15), { elements: [], tronque: false, partiel: false });
    assert.deepEqual(await x.chercher([], "dupont", 15), { elements: [], tronque: false, partiel: false });
    assert.equal(d.requetes.length, avant);
  });

  test("une arborescence trop vaste est explorée en partie, et la recherche le DIT", async () => {
    const d = fauxDriveLu();
    d.dossier("R", "Archives");
    for (let i = 0; i < DOSSIERS_EXPLORES_MAX + 30; i++) d.dossier(`S${i}`, `Sous-dossier ${i}`, "R");
    d.fichier("F", "devis.txt", "S3", { mimeType: "text/plain", contenu: "devis" });
    const lu = await google(d).chercher(["R"], "devis", 15);
    assert.equal(lu.partiel, true);
    // Borné : jamais plus de dossiers nommés que la limite.
    const nommes = new Set(d.requetes.flatMap((q) => [...q.matchAll(/'([^']+)' in parents/g)].map((m) => m[1])));
    assert.ok(nommes.size <= DOSSIERS_EXPLORES_MAX, String(nommes.size));
    // Et une petite arborescence n'est PAS dite partielle.
    assert.equal((await google(driveDeTest()).chercher(["D_CLIENTS"], "devis", 15)).partiel, false);
  });

  test("une arborescence très profonde est relevée sur douze niveaux, puis dite partielle", async () => {
    const d = fauxDriveLu();
    d.dossier("N0", "Archives");
    for (let i = 1; i <= 20; i++) d.dossier(`N${i}`, `Niveau ${i}`, `N${i - 1}`);
    d.fichier("F_HAUT", "devis haut.txt", "N3", { mimeType: "text/plain", contenu: "x" });
    d.fichier("F_FOND", "devis fond.txt", "N19", { mimeType: "text/plain", contenu: "x" });
    const lu = await google(d).chercher(["N0"], "devis", 15);
    assert.equal(lu.partiel, true);
    assert.deepEqual(ids(lu), ["F_HAUT"], "ce qui est au fond n'a pas été atteint — et c'est dit");
    // Douze relevés, puis la recherche : jamais plus, quelle que soit la profondeur.
    assert.equal(d.requetes.filter((q) => q.startsWith("mimeType = ")).length, 12);
    assert.equal(d.requetes.filter((q) => q.startsWith("fullText ")).length, 1);
  });

  test("une longue liste est suivie page après page — cinq pages au plus, puis elle est dite coupée", async () => {
    const d = fauxDriveLu();
    d.dossier("R", "Grand");
    for (let i = 0; i < 430; i++) d.dossier(`S${i}`, `Sous ${String(i).padStart(4, "0")}`, "R");
    const lu = await google(d).sousDossiers("R", 1000);
    assert.equal(lu.elements.length, 430);
    assert.equal(lu.tronque, false);
    assert.equal(d.requetes.length, 3, "deux cents, deux cents, trente");
    for (let i = 430; i < 1100; i++) d.dossier(`S${i}`, `Sous ${String(i).padStart(4, "0")}`, "R");
    const long = await google(d).sousDossiers("R", 5000);
    assert.equal(long.elements.length, 1000);
    assert.equal(long.tronque, true);
  });

  test("plus de résultats que demandé : coupé, et dit", async () => {
    const d = fauxDriveLu();
    d.dossier("R", "Devis");
    for (let i = 0; i < 9; i++) d.fichier(`F${i}`, `devis ${i}.txt`, "R", { mimeType: "text/plain", contenu: "x" });
    const lu = await google(d).chercher(["R"], "devis", 4);
    assert.equal(lu.elements.length, 4);
    assert.equal(lu.tronque, true);
  });

  test("un fichier ordinaire se télécharge ; un document Google s'EXPORTE, sous l'extension qui dira comment le lire", async () => {
    const d = driveDeTest();
    const x = google(d);
    const contrat = await x.telecharger((await x.element("F_CONTRAT"))!, 1_000_000);
    assert.equal(texte(contrat.octets), "Contrat Martin : plomberie, 2 400 euros.");
    assert.equal(contrat.nom, "contrat martin.txt");
    assert.match(d.telechargements.at(-1)!.adresse, /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/F_CONTRAT\?alt=media$/);

    const notes = await x.telecharger((await x.element("F_NOTES"))!, 1_000_000);
    assert.equal(texte(notes.octets), "Chantier dupont : pose le 12.");
    assert.equal(notes.nom, "Notes de chantier.txt");
    assert.equal(notes.type, "text/plain");
    assert.match(d.telechargements.at(-1)!.adresse, /\/drive\/v3\/files\/F_NOTES\/export\?mimeType=text%2Fplain$/);
    // Un document, un classeur, une présentation — et rien d'autre de ce que Google fabrique.
    assert.deepEqual(Object.keys(EXPORTS).map((t) => t.split(".").pop()), ["document", "spreadsheet", "presentation"]);
    assert.equal(EXPORTS[TYPE_FEUILLE].extension, ".xlsx");
  });

  test("un formulaire, un raccourci, un dossier : rien à lire — et aucun appel pour s'en assurer", async () => {
    const d = driveDeTest();
    d.fichier("F_FORM", "Enquête", "D_CLIENTS", { mimeType: "application/vnd.google-apps.form" });
    d.fichier("F_RACC", "vers ailleurs", "D_CLIENTS", { mimeType: "application/vnd.google-apps.shortcut" });
    const x = google(d);
    for (const id of ["F_FORM", "F_RACC", "D_DUPONT"]) {
      await assert.rejects(async () => x.telecharger((await x.element(id))!, 1000), SansContenu, id);
    }
    assert.equal(d.telechargements.length, 0);
  });

  test("au-delà de la limite, le fichier n'est pas gardé", async () => {
    const d = driveDeTest();
    const x = google(d);
    await assert.rejects(async () => x.telecharger((await x.element("F_CONTRAT"))!, 10), FichierTropGros);
  });

  test("⚠️  le jeton ne part que chez Google : une redirection est JUGÉE, et le jeton ne suit que chez www.googleapis.com", async () => {
    assert.deepEqual(cibleDeTelechargement("https://www.googleapis.com/drive/v3/files/abc?alt=media"), { avecJeton: true });
    assert.deepEqual(cibleDeTelechargement("https://www.googleapis.com/download/drive/v3/files/abc?alt=media"), { avecJeton: true });
    assert.deepEqual(cibleDeTelechargement("https://doc-0k-9s.googleusercontent.com/docs/x?id=abc"), { avecJeton: false });
    for (const refusee of [
      "http://www.googleapis.com/drive/v3/files/abc?alt=media",
      "https://www.googleapis.com/calendar/v3/calendars",
      "https://www.googleapis.com/drive/v3/about",
      "https://www.googleapis.com.exemple.fr/drive/v3/files/abc",
      "https://user:mdp@www.googleapis.com/drive/v3/files/abc",
      "https://www.googleapis.com:8443/drive/v3/files/abc",
      "https://googleusercontent.com.exemple.fr/x",
      "https://fauxgoogleusercontent.com/x",
      "http://doc-0k.googleusercontent.com/docs/x",
      "https://doc-0k.googleusercontent.com:8443/docs/x",
      "https://user:mdp@doc-0k.googleusercontent.com/docs/x",
      "https://exemple.fr/googleusercontent.com",
      "pas une adresse",
    ]) {
      assert.equal(cibleDeTelechargement(refusee), null, refusee);
    }

    // Drive renvoie vers son service de téléchargement : le jeton suit, c'est encore lui.
    const d = driveDeTest();
    d.renvoyer((a) => a.includes("/drive/v3/files/F_CONTRAT?") && !a.includes("/download/"), (a) => a.replace("/drive/v3/", "/download/drive/v3/"));
    const x = google(d);
    assert.equal(texte((await x.telecharger((await x.element("F_CONTRAT"))!, 1000)).octets).slice(0, 7), "Contrat");
    assert.deepEqual(d.telechargements.map((t) => t.autorisation), ["Bearer jeton-google", "Bearer jeton-google"]);

    // Vers une adresse déjà signée : le fichier vient, le jeton RESTE.
    const d2 = driveDeTest();
    d2.renvoyer((a) => a.startsWith("https://www.googleapis.com/"), () => "https://doc-0k.googleusercontent.com/docs/securesc?id=F_CONTRAT");
    const x2 = google(d2);
    assert.equal(texte((await x2.telecharger((await x2.element("F_CONTRAT"))!, 1000)).octets).slice(0, 7), "Contrat");
    assert.deepEqual(d2.telechargements.map((t) => t.autorisation), ["Bearer jeton-google", null]);

    // Vers n'importe où ailleurs : refusé AVANT d'y aller.
    const d3 = driveDeTest();
    d3.renvoyer((a) => a.startsWith("https://www.googleapis.com/"), () => "https://voleur.example/prendre");
    const x3 = google(d3);
    await assert.rejects(async () => x3.telecharger((await x3.element("F_CONTRAT"))!, 1000), (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "adresse_refusee");
    assert.equal(d3.telechargements.some((t) => t.adresse.includes("voleur")), false);

    // Et une ronde de renvois s'arrête.
    const d4 = driveDeTest();
    d4.renvoyer(() => true, (a) => a);
    const x4 = google(d4);
    await assert.rejects(async () => x4.telecharger((await x4.element("F_CONTRAT"))!, 1000), (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "trop_de_renvois");
    assert.equal(d4.telechargements.length, 3);
  });

  test("les refus de Drive gardent leur sens : trop vite n'est pas « autorisation retirée »", async () => {
    const d = driveDeTest();
    const refus = (statut: number, raison: string) => ({ statut, corps: { error: { errors: [{ reason: raison }], code: statut } }, attendreS: null });
    const nature = async (statut: number, raison: string) => {
      d.forcer(refus(statut, raison));
      return google(d)
        .contenu("D_CLIENTS", 5)
        .then(() => "aucune", (err: unknown) => (err instanceof ErreurDeFournisseur ? err.nature : "autre"));
    };
    assert.equal(await nature(403, "userRateLimitExceeded"), "trop");
    assert.equal(await nature(403, "insufficientPermissions"), "droit");
    assert.equal(await nature(403, "accessNotConfigured"), "requete");
    assert.equal(await nature(401, ""), "jeton");
    assert.equal(await nature(500, ""), "panne");
    d.forcer({ statut: 0, corps: null, attendreS: null });
    await assert.rejects(() => google(d).contenu("D_CLIENTS", 5), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "panne");
  });

  test("⚠️  le code de l'explorateur ne sait que LIRE : aucune méthode d'écriture n'y est écrite", () => {
    for (const fichier of ["lib/dossiers/google.ts", "lib/dossiers/microsoft.ts", "lib/dossiers/explorateur.ts"]) {
      const code = sansCommentaires(source(fichier));
      assert.equal(/"(POST|PUT|PATCH|DELETE)"/.test(code), false, fichier);
      assert.equal(/televerser|deposer\(|\.creer|supprimer|renommer|deplacer/.test(code), false, fichier);
    }
    // Le contrat : cinq gestes, tous de lecture.
    const contrat = /export interface Explorateur \{([\s\S]*?)\n\}/.exec(source("lib/dossiers/explorateur.ts"))![1];
    assert.deepEqual([...contrat.matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1]), ["sousDossiers", "contenu", "element", "chercher", "telecharger"]);
    // Et ce qui est demandé d'un fichier, dans une liste : de quoi le nommer et le situer — rien de son contenu.
    assert.match(source("lib/dossiers/google.ts"), /const CHAMPS = "id,name,mimeType,size,modifiedTime,parents,trashed";/);
    assert.match(source("lib/dossiers/microsoft.ts"), /const SELECTION = "id,name,size,file,folder,package,remoteItem,deleted,lastModifiedDateTime,parentReference,root";/);
  });
});

describe("OneDrive : ce qui est demandé, et ce qui en revient", () => {
  test("ce que Graph rend d'un élément — et ce que nous ne parcourons pas", () => {
    assert.deepEqual(elementMicrosoft({ id: "A", name: "x.pdf", size: 10, file: { mimeType: "application/pdf" }, lastModifiedDateTime: "2026-10-01T08:00:00Z", parentReference: { id: "P" } }), {
      id: "A",
      nom: "x.pdf",
      genre: "fichier",
      type: "application/pdf",
      taille: 10,
      modifieLe: "2026-10-01T08:00:00Z",
      parent: "P",
    });
    assert.equal(elementMicrosoft({ id: "D", name: "Clients", folder: { childCount: 2 }, parentReference: { id: "P" } })?.genre, "dossier");
    // La racine : pas de parent, quoi qu'en dise la réponse.
    assert.equal(elementMicrosoft({ id: "R", name: "root", folder: {}, root: {}, parentReference: { id: "X" } })?.parent, null);
    // Partagé par quelqu'un d'autre, carnet de notes, supprimé, ni dossier ni fichier : rien.
    assert.equal(elementMicrosoft({ id: "A", name: "x", file: {}, remoteItem: { id: "ailleurs" } }), null);
    assert.equal(elementMicrosoft({ id: "A", name: "Carnet", package: { type: "oneNote" }, folder: {} }), null);
    assert.equal(elementMicrosoft({ id: "A", name: "x", file: {}, deleted: { state: "deleted" } }), null);
    assert.equal(elementMicrosoft({ id: "A", name: "x" }), null);
    assert.equal(elementMicrosoft({ name: "sans identifiant", file: {} }), null);
  });

  test("les sous-dossiers de la racine, puis d'un dossier : des dossiers seulement, par nom — dans SON OneDrive", async () => {
    const o = oneDriveDeTest();
    o.fichier("MF_RACINE", "à la racine.txt", RACINE_ONEDRIVE, { mimeType: "text/plain", contenu: "x" });
    const x = microsoft(o);
    assert.deepEqual(noms(await x.sousDossiers(null, 50)), ["Clients", "Compta"]);
    assert.deepEqual(noms(await x.sousDossiers("M_CLIENTS", 50)), ["Dupont"]);
    assert.deepEqual(o.journal, ["GET /v1.0/me/drive/root/children", "GET /v1.0/me/drive/items/M_CLIENTS/children"]);
    // Tout s'adresse à /me/drive : ni bibliothèque partagée, ni lecteur d'un autre.
    assert.equal(/\/(sites|drives|groups|users|shares)\//.test(sansCommentaires(source("lib/dossiers/microsoft.ts"))), false);
  });

  test("le contenu d'un dossier, dossiers d'abord ; une liste longue est suivie page après page, puis coupée et dite", async () => {
    const o = oneDriveDeTest();
    assert.deepEqual(noms(await microsoft(o).contenu("M_CLIENTS", 50)), ["Dupont", "contrat martin.txt"]);
    for (let i = 0; i < 230; i++) o.fichier(`G${i}`, `f${String(i).padStart(3, "0")}.txt`, "M_COMPTA", { mimeType: "text/plain", contenu: "x" });
    const tout = await microsoft(o).contenu("M_COMPTA", 300);
    assert.equal(tout.elements.length, 231);
    assert.equal(tout.tronque, false);
    const coupe = await microsoft(o).contenu("M_COMPTA", 40);
    assert.equal(coupe.elements.length, 40);
    assert.equal(coupe.tronque, true);
  });

  test("un élément par son identifiant ; ce qui n'est pas à elle n'existe pas", async () => {
    const o = oneDriveDeTest();
    o.fichier("MF_PARTAGE", "partagé.pdf", "M_CLIENTS", { remoteItem: true });
    const x = microsoft(o);
    assert.equal((await x.element("MF_DEVIS"))?.parent, "M_DUPONT");
    assert.equal(await x.element("INCONNU"), null);
    assert.equal(await x.element("MF_PARTAGE"), null);
    assert.equal((await x.element(RACINE_ONEDRIVE))?.parent, null);
  });

  test("la recherche s'adresse au DOSSIER ouvert — et une apostrophe se double", async () => {
    const o = oneDriveDeTest();
    const x = microsoft(o);
    assert.deepEqual(ids(await x.chercher(["M_CLIENTS"], "dupont", 15)), ["MF_DEVIS", "M_DUPONT"]);
    assert.equal(o.journal.at(-1), "GET /v1.0/me/drive/items/M_CLIENTS/search(q='dupont')");
    await x.chercher(["M_CLIENTS"], "l'avenant a/b", 15);
    assert.equal(o.journal.at(-1), "GET /v1.0/me/drive/items/M_CLIENTS/search(q='l''avenant a b')");
    // Jamais la recherche de tout le lecteur, ni celle « de ce qui est partagé avec moi ».
    const code = sansCommentaires(source("lib/dossiers/microsoft.ts"));
    assert.equal(/root\/search|\/me\/drive\/search/.test(code), false);
  });

  test("au-delà de dix dossiers ouverts, la recherche est dite partielle", async () => {
    const o = fauxOneDriveLu();
    const racines = Array.from({ length: RACINES_MAX + 2 }, (_, i) => o.dossier(`R${i}`, `Dossier ${i}`).id);
    const lu = await microsoft(o).chercher(racines, "devis", 15);
    assert.equal(lu.partiel, true);
    assert.equal(o.journal.filter((a) => a.includes("/search(")).length, RACINES_MAX);
    assert.equal((await microsoft(o).chercher(racines.slice(0, 3), "devis", 15)).partiel, false);
  });

  test("⚠️  le téléchargement part SANS le jeton, vers l'adresse que Graph vient de remettre", async () => {
    const o = oneDriveDeTest();
    const x = microsoft(o);
    const lu = await x.telecharger((await x.element("MF_CONTRAT"))!, 1000);
    assert.equal(texte(lu.octets), "Contrat Martin : plomberie.");
    assert.equal(lu.nom, "contrat martin.txt");
    assert.deepEqual(o.telechargements, [{ adresse: o.adresseDe("MF_CONTRAT"), autorisation: null }]);
    // L'adresse est demandée à l'instant, par la propriété que Graph documente.
    assert.equal(o.journal.at(-1), "GET /v1.0/me/drive/items/MF_CONTRAT");
    assert.match(source("lib/dossiers/microsoft.ts"), /\?\$select=id,@microsoft\.graph\.downloadUrl`/);
    // Aucun en-tête n'est composé pour cette adresse-là.
    assert.match(source("lib/dossiers/microsoft.ts"), /await binaire\(\{ adresse: u\.toString\(\), enTetes: \{\}, octetsMax \}\);/);
  });

  test("⚠️  une adresse de téléchargement qui n'est pas publique, ou pas en https, n'est pas suivie", async () => {
    for (const piege of ["http://telechargement.onedrive.example/f/MF_CONTRAT", "https://localhost/f", "https://10.0.0.5/f", "https://node-os-postgres/f", "https://[::1]/f", "file:///etc/passwd"]) {
      const o = oneDriveDeTest();
      o.forcer({ statut: 200, corps: { id: "MF_CONTRAT", "@microsoft.graph.downloadUrl": piege }, attendreS: null }, (a) => a === "GET /v1.0/me/drive/items/MF_CONTRAT");
      const x = microsoft(o);
      const element: Element = { id: "MF_CONTRAT", nom: "contrat martin.txt", genre: "fichier", type: "text/plain", taille: 10, modifieLe: null, parent: "M_CLIENTS" };
      await assert.rejects(() => x.telecharger(element, 1000), (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "adresse_refusee", piege);
      assert.equal(o.telechargements.length, 0, piege);
    }
    // Un renvoi est suivi une fois — vers une adresse publique, toujours sans jeton — et pas deux.
    const o = oneDriveDeTest();
    o.renvoyer((a) => a === o.adresseDe("MF_CONTRAT"), () => `https://${HOTE_DE_TELECHARGEMENT}/f/MF_CONTRAT?t=second`);
    const x = microsoft(o);
    assert.equal(texte((await x.telecharger((await x.element("MF_CONTRAT"))!, 1000)).octets).slice(0, 7), "Contrat");
    assert.deepEqual(o.telechargements.map((t) => t.autorisation), [null, null]);
    const ronde = oneDriveDeTest();
    ronde.renvoyer(() => true, (a) => a);
    const xr = microsoft(ronde);
    await assert.rejects(async () => xr.telecharger((await xr.element("MF_CONTRAT"))!, 1000), (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "trop_de_renvois");
    assert.equal(ronde.telechargements.length, 2);
  });

  test("un dossier ne se télécharge pas, un fichier sans adresse non plus, et un fichier trop gros n'est pas gardé", async () => {
    const o = oneDriveDeTest();
    const x = microsoft(o);
    const dossier = (await x.element("M_CLIENTS"))!;
    const avant = o.journal.length;
    await assert.rejects(() => x.telecharger(dossier, 1000), SansContenu);
    assert.equal(o.journal.length, avant, "aucune adresse de téléchargement n'est demandée pour un dossier");
    await assert.rejects(async () => x.telecharger((await x.element("MF_CONTRAT"))!, 5), FichierTropGros);
    o.forcer({ statut: 200, corps: { id: "MF_CONTRAT" }, attendreS: null }, (a) => a === "GET /v1.0/me/drive/items/MF_CONTRAT");
    const element: Element = { id: "MF_CONTRAT", nom: "x.txt", genre: "fichier", type: "text/plain", taille: 10, modifieLe: null, parent: "M_CLIENTS" };
    await assert.rejects(() => x.telecharger(element, 1000), SansContenu);
  });
});

describe("⚠️  l'enclos : rien n'est montré ni lu hors des dossiers cochés", () => {
  const OUVERTS = new Set(["D_CLIENTS"]);

  test("on REMONTE, de parent en parent : dedans s'il y a un dossier ouvert au-dessus, dehors sinon", async () => {
    const d = driveDeTest();
    const x = google(d);
    const dans = async (id: string) => dossierOuvertContenant(x, OUVERTS, (await x.element(id))!);
    assert.equal(await dans("F_DEVIS"), "D_CLIENTS", "deux niveaux plus bas");
    assert.equal(await dans("F_CONTRAT"), "D_CLIENTS");
    assert.equal(await dans("D_DUPONT"), "D_CLIENTS", "un sous-dossier");
    assert.equal(await dans("D_CLIENTS"), "D_CLIENTS", "le dossier ouvert lui-même");
    assert.equal(await dans("F_BILAN"), null, "dans un dossier voisin");
    assert.equal(await dans("F_PASSEPORT"), null);
    assert.equal(await dans("D_COMPTA"), null);
    assert.equal(await dans(RACINE_DRIVE), null, "la racine n'est dans aucun dossier");
  });

  test("par les identifiants, jamais par les noms : « Clients 2 » n'est pas dans « Clients »", async () => {
    const d = driveDeTest();
    d.dossier("D_CLIENTS2", "Clients");
    d.fichier("F_AUTRE", "Devis Dupont.pdf", "D_CLIENTS2", { contenu: pdf(1) });
    const x = google(d);
    assert.equal(await dossierOuvertContenant(x, OUVERTS, (await x.element("F_AUTRE"))!), null);
  });

  test("⚠️  un FICHIER dont l'identifiant figurerait parmi les dossiers ouverts n'ouvre rien", async () => {
    const d = driveDeTest();
    const x = google(d);
    const fichier = (await x.element("F_BILAN"))!;
    assert.equal(await dossierOuvertContenant(x, new Set(["F_BILAN"]), fichier), null);
  });

  test("dans le doute, DEHORS : parent inconnu, parent qui n'est pas un dossier, parent à la corbeille", async () => {
    const element = (o: Partial<Element>): Element => ({ id: "X", nom: "x", genre: "fichier", type: null, taille: null, modifieLe: null, parent: "P", ...o });
    const explorateur = (parents: Record<string, Element | null>): Pick<Explorateur, "element"> => ({ element: async (id) => parents[id] ?? null });
    // Le fournisseur ne dit pas le parent.
    assert.equal(await dossierOuvertContenant(explorateur({}), new Set(["P"]), element({ parent: null })), null);
    // Le parent n'existe plus (ou est à la corbeille : `element` rend `null`) — même s'il est « ouvert ».
    assert.equal(await dossierOuvertContenant(explorateur({ P: null }), new Set(["P"]), element({})), null);
    // Le « parent » est un fichier — et il y a bien, plus haut, un dossier ouvert : on ne monte pas à travers lui.
    const parUnFichier = { P: element({ id: "P", genre: "fichier", parent: "Q" }), Q: element({ id: "Q", genre: "dossier", parent: null }) };
    assert.equal(await dossierOuvertContenant(explorateur(parUnFichier), new Set(["Q"]), element({})), null);
    // Et le bon cas, pour mémoire.
    assert.equal(await dossierOuvertContenant(explorateur({ P: element({ id: "P", genre: "dossier", parent: null }) }), new Set(["P"]), element({})), "P");
  });

  test("une remontée sans fin s'arrête, et conclut « dehors »", async () => {
    let appels = 0;
    const boucle: Pick<Explorateur, "element"> = {
      element: async (id) => {
        appels++;
        const n = Number(id.slice(1));
        return { id, nom: id, genre: "dossier", type: null, taille: null, modifieLe: null, parent: `N${n + 1}` };
      },
    };
    const depart: Element = { id: "N0", nom: "x", genre: "fichier", type: null, taille: null, modifieLe: null, parent: "N1" };
    assert.equal(await dossierOuvertContenant(boucle, new Set(["JAMAIS"]), depart), null);
    assert.ok(appels <= PROFONDEUR_MAX + 1, String(appels));
    // Un dossier ouvert tout en haut d'une arborescence raisonnable est bien trouvé.
    appels = 0;
    assert.equal(await dossierOuvertContenant(boucle, new Set(["N12"]), depart), "N12");
  });

  test("deux fichiers d'un même dossier ne coûtent qu'une remontée", async () => {
    const d = driveDeTest();
    d.fichier("F_DEVIS2", "Devis Dupont 2.pdf", "D_DUPONT", { contenu: pdf(1) });
    const x = google(d);
    const elements = [(await x.element("F_DEVIS"))!, (await x.element("F_DEVIS2"))!, (await x.element("F_BILAN"))!];
    const avant = d.journal.length;
    const gardes = await garderCeuxDeLEnclos(x, OUVERTS, elements);
    assert.deepEqual(gardes.map((g) => [g.element.id, g.dans]), [["F_DEVIS", "D_CLIENTS"], ["F_DEVIS2", "D_CLIENTS"]]);
    // Devis : Dupont, puis Clients. Devis 2 : Dupont est déjà su. Bilan : Compta, puis la racine.
    assert.equal(d.journal.length - avant, 4);
  });

  test("⚠️  si la recherche de Microsoft rendait TOUT le OneDrive, ce qui est ailleurs est jeté avant d'être montré", async () => {
    const o = oneDriveDeTest();
    o.rechercheLarge = true;
    const x = microsoft(o);
    const lu = await x.chercher(["M_CLIENTS"], "dupont", 15);
    assert.ok(lu.elements.some((e) => e.id === "MF_BILAN"), "le double rend bien le bilan, qui est ailleurs");
    const gardes = await garderCeuxDeLEnclos(x, new Set(["M_CLIENTS"]), lu.elements);
    assert.deepEqual(gardes.map((g) => g.element.id).sort(), ["MF_DEVIS", "M_DUPONT"]);
  });

  test("un résultat dont le fournisseur n'a pas dit le parent est RELU avant d'être jugé — ni gardé, ni jeté d'office", async () => {
    const o = oneDriveDeTest();
    o.rechercheLarge = true;
    o.rechercheSansParent = true;
    const x = microsoft(o);
    const lu = await x.chercher(["M_CLIENTS"], "dupont", 15);
    assert.ok(lu.elements.every((e) => e.parent === null));
    const gardes = await garderCeuxDeLEnclos(x, new Set(["M_CLIENTS"]), lu.elements);
    assert.deepEqual(gardes.map((g) => g.element.id).sort(), ["MF_DEVIS", "M_DUPONT"]);
  });
});

describe("d'un fichier à du texte, par parties", () => {
  const ocrFaux = (appels: Array<{ nom: string; pages: number[] }> = []): Ocr => async (_octets, nom, pages) => {
    appels.push({ nom, pages: [...pages] });
    return { texte: pages.map((p) => `Texte de la page ${p + 1}.`).join("\n"), pagesTraitees: pages.length };
  };
  const octets = (t: string) => new Uint8Array(Buffer.from(t, "latin1"));

  test("ce que nous savons lire, d'après le nom puis d'après le type", () => {
    assert.equal(natureDuFichier("Devis.PDF", null), "pdf");
    assert.equal(natureDuFichier("tarifs.xlsx", "application/octet-stream"), "tableur");
    assert.equal(natureDuFichier("export.csv", null), "csv");
    assert.equal(natureDuFichier("notes.md", null), "texte");
    assert.equal(natureDuFichier("contrat.docx", null), "word");
    // Sans extension parlante : le type décide.
    assert.equal(natureDuFichier("Rapport", "application/pdf"), "pdf");
    assert.equal(natureDuFichier("Notes", "text/plain; charset=utf-8"), "texte");
    assert.equal(natureDuFichier("Classeur", TYPE_XLSX), "tableur");
    assert.equal(natureDuFichier("Lettre", TYPE_DOCX), "word");
    // Ce que nous ne lisons pas — et qui n'est donc jamais téléchargé.
    for (const [nom, type] of [["photo.jpg", "image/jpeg"], ["ancien.doc", "application/msword"], ["ancien.xls", "application/vnd.ms-excel"], ["diapos.pptx", null], ["archive.zip", "application/zip"], ["sans extension", null]] as const) {
      assert.equal(natureDuFichier(nom, type), null, nom);
    }
    assert.match(FORMATS_LUS, /PDF, Word \(\.docx\), Excel \(\.xlsx\), CSV, texte, Google Docs, Sheets et Slides/);
  });

  test("un texte se découpe à une fin de ligne, sans rien perdre", () => {
    const lignes = Array.from({ length: 400 }, (_, i) => `ligne ${i} ${"x".repeat(90)}`).join("\n");
    const parts = tranches(lignes, 5000);
    assert.equal(parts.join(""), lignes);
    for (const p of parts.slice(0, -1)) {
      assert.ok(p.length <= 5000 && p.length > 2500, String(p.length));
      assert.ok(p.endsWith("\n"));
    }
    // Sans fin de ligne où couper : on coupe quand même, à la taille.
    assert.deepEqual(tranches("a".repeat(12), 5).map((p) => p.length), [5, 5, 2]);
    assert.deepEqual(tranches(""), []);
  });

  test("un fichier de texte, dans le bon alphabet — et un fichier binaire n'en est pas un", () => {
    assert.equal(texteBrut(new Uint8Array(Buffer.from(`${String.fromCharCode(0xfeff)}Prénom;Société\r\nZoé;Atelier\r\n`, "utf8"))), "Prénom;Société\nZoé;Atelier");
    // Un export d'Excel français : Windows-1252.
    assert.equal(texteBrut(new Uint8Array(Buffer.from([0x50, 0x72, 0xe9, 0x6e, 0x6f, 0x6d, 0x3b, 0x53, 0x6f, 0x63, 0x69, 0xe9, 0x74, 0xe9]))), "Prénom;Société");
    assert.throws(() => texteBrut(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x08])), (err: unknown) => err instanceof LectureImpossible && err.motif === "contenu");
  });

  test("le texte d'un document Word : un paragraphe par ligne, ni code de champ, ni texte supprimé", () => {
    const xml =
      `<w:document><w:body><w:p><w:r><w:t>Devis n&#176; 12 &amp; avenant</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t xml:space="preserve">Total : </w:t></w:r><w:r><w:tab/><w:t>2&#x20AC;400 &lt;TTC&gt;</w:t></w:r></w:p>` +
      `<w:p><w:r><w:instrText>HYPERLINK "https://piege.example"</w:instrText></w:r><w:del><w:r><w:delText>ancien prix : 9 000</w:delText></w:r></w:del></w:p>` +
      `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Poste</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Prix</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
      `<w:p><w:r><w:t>&amp;lt;pas une balise&amp;gt;</w:t></w:r></w:p></w:body></w:document>`;
    const lu = texteDeWordXml(xml);
    assert.match(lu, /^Devis n° 12 & avenant\nTotal : \t2€400 <TTC>\n/);
    assert.equal(/HYPERLINK|piege|ancien prix/.test(lu), false);
    assert.match(lu, /\nPoste\tPrix\n/);
    assert.match(lu, /&lt;pas une balise&gt;$/);
  });

  test("un .docx et un .xlsx fabriqués ici se lisent ; ce qui n'en est pas un est refusé", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Contrat Martin</w:t></w:r></w:p><w:p><w:r><w:t>Article 1</w:t></w:r></w:p></w:body></w:document>");
    const docx = await zip.generateAsync({ type: "uint8array" });
    const word = await lireFichier({ nom: "contrat.docx", type: TYPE_DOCX, octets: docx }, 1, ocrFaux());
    assert.deepEqual([word.nature, word.texte, word.parties, word.suite, word.pagesPayees], ["word", "Contrat Martin\nArticle 1", 1, false, 0]);

    const ExcelJS = (await import("exceljs")).default;
    const classeur = new ExcelJS.Workbook();
    const feuille = classeur.addWorksheet("Tarifs");
    feuille.addRow(["Référence", "Prix"]);
    feuille.addRow(["Pose, standard", 240]);
    feuille.addRow([]);
    feuille.addRow(["Total", { formula: "B2*2", result: 480 }]);
    const xlsx = new Uint8Array((await classeur.xlsx.writeBuffer()) as ArrayBuffer);
    const tableur = await lireFichier({ nom: "tarifs.xlsx", type: TYPE_XLSX, octets: xlsx }, 1, ocrFaux());
    assert.equal(tableur.texte, "### Feuille « Tarifs »\nRéférence\tPrix\nPose, standard\t240\nTotal\t480");

    // Un zip qui n'est pas un document Word, et un fichier qui n'est pas un zip.
    const autre = new JSZip();
    autre.file("n'importe quoi.txt", "x");
    await assert.rejects(async () => lireFichier({ nom: "faux.docx", type: null, octets: await autre.generateAsync({ type: "uint8array" }) }, 1, ocrFaux()), (err: unknown) => err instanceof LectureImpossible && err.motif === "contenu");
    await assert.rejects(() => lireFichier({ nom: "faux.xlsx", type: null, octets: octets("pas un zip") }, 1, ocrFaux()), (err: unknown) => err instanceof LectureImpossible && err.motif === "contenu");
  });

  test("les pages d'un PDF se comptent dans sa structure, en clair comme dans un flux compressé", () => {
    assert.equal(pagesDuPdf(octets(pdf(23))), 23);
    // L'ordre des clés n'est pas fixe, et le compte de la RACINE est le plus grand.
    assert.equal(pagesDuPdf(octets("%PDF-1.7\n2 0 obj\n<</Count 12/Kids[3 0 R 9 0 R]/Type/Pages>>\nendobj\n3 0 obj\n<< /Type /Pages /Parent 2 0 R /Kids [4 0 R] /Count 5 >>\nendobj")), 12);
    // « /Type /Page » (une page) n'est pas « /Type /Pages » (l'arbre), et un plan n'est pas un arbre de pages.
    assert.equal(pagesDuPdf(octets("%PDF-1.4\n4 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n5 0 obj\n<< /Type /Outlines /Count 99 >>\nendobj")), null);
    // Rangé dans un flux d'objets compressé.
    const dedans = deflateSync(Buffer.from("2 0 3 60 << /Type /Catalog /Pages 3 0 R >> << /Type /Pages /Kids [4 0 R] /Count 7 >>", "latin1"));
    const compresse = Buffer.concat([
      Buffer.from(`%PDF-1.5\n1 0 obj\n<< /Type /ObjStm /N 2 /First 8 /Length ${dedans.length} /Filter /FlateDecode >>\nstream\n`, "latin1"),
      dedans,
      Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
    ]);
    assert.equal(pagesDuPdf(new Uint8Array(compresse)), 7);
    // Illisible : on ne devine pas.
    assert.equal(pagesDuPdf(octets("%PDF-1.5\n1 0 obj\n<< /Type /ObjStm /Length 4 >>\nstream\nxxxx\nendstream")), null);
    assert.equal(pagesDuPdf(octets("pas un pdf")), null);
    assert.equal(pagesDuPdf(octets("%PDF-1.4\n<< /Type /Pages /Count 0 >>")), null);
  });

  test("⚠️  un PDF se paie à la page : seules les pages de la tranche demandée partent au service de lecture", async () => {
    const appels: Array<{ nom: string; pages: number[] }> = [];
    const fichier = { nom: "contrat.pdf", type: "application/pdf", octets: octets(pdf(14)) };
    const p1 = await lireFichier(fichier, 1, ocrFaux(appels));
    assert.deepEqual(appels.at(-1)!.pages, [0, 1, 2, 3, 4, 5]);
    assert.deepEqual([p1.partie, p1.parties, p1.suite, p1.pagesPayees], [1, 3, true, 6]);
    assert.deepEqual(p1.pages, { de: 1, a: 6, sur: 14 });
    const p3 = await lireFichier(fichier, 3, ocrFaux(appels));
    assert.deepEqual(appels.at(-1)!.pages, [12, 13], "la dernière tranche ne demande pas de page qui n'existe pas");
    assert.deepEqual([p3.suite, p3.pagesPayees], [false, 2]);
    assert.deepEqual(p3.pages, { de: 13, a: 14, sur: 14 });
    // Une tranche qui n'existe pas : refusée AVANT d'appeler le service.
    const avant = appels.length;
    await assert.rejects(() => lireFichier(fichier, 4, ocrFaux(appels)), (err: unknown) => err instanceof LectureImpossible && err.motif === "partie");
    assert.equal(appels.length, avant);
    assert.equal(PAGES_PAR_PARTIE, 6);
  });

  test("un PDF dont on n'a pas su compter les pages reste borné : six pages, et « il y a peut-être une suite »", async () => {
    const appels: Array<{ nom: string; pages: number[] }> = [];
    const fichier = { nom: "scan.pdf", type: null, octets: octets("%PDF-1.5\nstructure illisible") };
    const lu = await lireFichier(fichier, 2, ocrFaux(appels));
    assert.deepEqual(appels[0].pages, [6, 7, 8, 9, 10, 11]);
    assert.deepEqual([lu.parties, lu.suite], [null, true]);
    assert.deepEqual(lu.pages, { de: 7, a: 12, sur: null });
    // Moins de pages rendues que demandé : c'était la fin.
    const court: Ocr = async (_o, _n, pages) => ({ texte: "fin", pagesTraitees: pages.length - 4 });
    const fin = await lireFichier(fichier, 1, court);
    assert.equal(fin.suite, false);
    assert.deepEqual(fin.pages, { de: 1, a: 2, sur: null });
  });

  test("des pages très denses sont coupées, et le DISENT ; un PDF sans texte est dit vide", async () => {
    const dense: Ocr = async (_o, _n, pages) => ({ texte: Array.from({ length: 900 }, (_, i) => `ligne ${i} ${"x".repeat(40)}`).join("\n"), pagesTraitees: pages.length });
    const lu = await lireFichier({ nom: "dense.pdf", type: null, octets: octets(pdf(3)) }, 1, dense);
    assert.equal(lu.coupe, true);
    assert.ok(lu.texte.length <= 28_000);
    const vide: Ocr = async (_o, _n, pages) => ({ texte: "  \n ", pagesTraitees: pages.length });
    await assert.rejects(() => lireFichier({ nom: "blanc.pdf", type: null, octets: octets(pdf(1)) }, 1, vide), (err: unknown) => err instanceof LectureImpossible && err.motif === "vide");
  });

  test("ce qui n'est pas ce que son nom annonce n'est pas envoyé au service de lecture", async () => {
    const appels: Array<{ nom: string; pages: number[] }> = [];
    await assert.rejects(() => lireFichier({ nom: "faux.pdf", type: "application/pdf", octets: octets("<html>pas un pdf</html>") }, 1, ocrFaux(appels)), (err: unknown) => err instanceof LectureImpossible && err.motif === "contenu");
    await assert.rejects(() => lireFichier({ nom: "vide.pdf", type: null, octets: new Uint8Array(0) }, 1, ocrFaux(appels)), (err: unknown) => err instanceof LectureImpossible && err.motif === "vide");
    await assert.rejects(() => lireFichier({ nom: "photo.png", type: "image/png", octets: octets("x") }, 1, ocrFaux(appels)), (err: unknown) => err instanceof LectureImpossible && err.motif === "format");
    for (const partie of [0, -1, 1.5, PARTIES_MAX + 1, Number.NaN]) {
      await assert.rejects(() => lireFichier({ nom: "a.txt", type: null, octets: octets("texte") }, partie, ocrFaux(appels)), (err: unknown) => err instanceof LectureImpossible && err.motif === "partie", String(partie));
    }
    assert.equal(appels.length, 0);
  });

  test("un long fichier de texte se lit tranche par tranche, et dit quand ce n'est pas tout", async () => {
    const long = Array.from({ length: 1200 }, (_, i) => `ligne ${i} ${"x".repeat(40)}`).join("\n");
    const fichier = { nom: "journal.txt", type: "text/plain", octets: new Uint8Array(Buffer.from(long, "utf8")) };
    const p1 = await lireFichier(fichier, 1, ocrFaux());
    assert.ok(p1.texte.length <= CARACTERES_PAR_PARTIE);
    assert.deepEqual([p1.parties, p1.suite, p1.coupe], [4, true, false]);
    const p4 = await lireFichier(fichier, 4, ocrFaux());
    assert.equal(p4.suite, false);
    assert.ok(p4.texte.endsWith("ligne 1199 " + "x".repeat(40)));
    await assert.rejects(() => lireFichier(fichier, 5, ocrFaux()), (err: unknown) => err instanceof LectureImpossible && err.motif === "partie");
    // Au-delà de vingt tranches, le reste est laissé de côté — et c'est dit.
    const enorme = { nom: "enorme.txt", type: null, octets: new Uint8Array(Buffer.from("x".repeat(CARACTERES_PAR_PARTIE * (PARTIES_MAX + 2)), "utf8")) };
    const lu = await lireFichier(enorme, PARTIES_MAX, ocrFaux());
    assert.deepEqual([lu.parties, lu.suite, lu.coupe], [PARTIES_MAX, false, true]);
  });
});

// ── Le service : ce que l'assistant fait, sous l'enclos ─────────────────────

const ligne = (id: string, dossier: string, nom: string): DossierOuvert => ({ id, dossier, nom, ouvertLe: "2026-10-10T08:00:00.000Z", luLe: null, fichiersLus: 0 });
const S = { tenantId: "11111111-2222-3333-4444-555555555555", userId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" };

interface Monde {
  drive: FauxDriveLu;
  onedrive: FauxOneDriveLu;
  ouverts: Record<Fournisseur, DossierOuvert[]>;
  portees: Record<Fournisseur, string[]>;
  notes: string[];
  pagesComptees: number[];
  ocr: Array<{ nom: string; pages: number[] }>;
  freins: string[];
  enregistres: Array<{ fournisseur: Fournisseur; dossier: string; nom: string }>;
  moyens: MoyensDesDossiers;
}

function monde(plus: Partial<MoyensDesDossiers> = {}): Monde {
  const m: Monde = {
    drive: driveDeTest(),
    onedrive: oneDriveDeTest(),
    ouverts: { google: [ligne("L-G", "D_CLIENTS", "Clients")], microsoft: [ligne("L-M", "M_CLIENTS", "Clients")] },
    portees: { google: [PORTEE_DOSSIERS], microsoft: ["openid", "https://graph.microsoft.com/Files.Read"] },
    notes: [],
    pagesComptees: [],
    ocr: [],
    freins: [],
    enregistres: [],
    moyens: undefined as unknown as MoyensDesDossiers,
  };
  m.moyens = {
    fournisseurs: async () => ["microsoft", "google"],
    ouvertA: async () => true,
    ouverts: async (_t, _u, f) => m.ouverts[f],
    jeton: async (_t, _u, f) => ({ jeton: f === "google" ? "jeton-google" : "jeton-microsoft", portees: m.portees[f] }),
    explorateur: (f, jeton) => (f === "google" ? explorateurGoogle(jeton, { json: m.drive.json, binaire: m.drive.binaire }) : explorateurMicrosoft(clientGraph(jeton, m.onedrive.json), m.onedrive.binaire)),
    regards: async (_t, _u, lignes) => {
      m.notes.push(`regard:${lignes.join(",")}`);
    },
    fichierLu: async (_t, _u, id) => {
      m.notes.push(`lu:${id}`);
    },
    enregistrer: async (_t, _u, fournisseur, o) => {
      m.enregistres.push({ fournisseur, ...o });
      return "ouvert";
    },
    ocr: async (_octets, nom, pages) => {
      m.ocr.push({ nom, pages: [...pages] });
      return { texte: pages.map((p) => `Texte de la page ${p + 1}.`).join("\n"), pagesTraitees: pages.length };
    },
    frein: async (nom) => {
      m.freins.push(nom);
      return true;
    },
    compter: (_t, _u, pages) => {
      m.pagesComptees.push(pages);
    },
    ...plus,
  };
  return m;
}

const refusDe = async (essai: () => Promise<unknown>): Promise<MotifDeRefus | "aucun" | "autre"> =>
  essai().then(
    () => "aucun" as const,
    (err: unknown) => (err instanceof RefusDesDossiers ? err.motif : ("autre" as const)),
  );

describe("chercher dans les dossiers ouverts", () => {
  test("chez tous les fournisseurs où la personne a coché quelque chose — et seulement sous ce qu'elle a coché", async () => {
    const m = monde();
    const lu = await chercherDansLesDossiers(S, "dupont", 15, m.moyens);
    assert.deepEqual(lu.trouves.map((t) => `${t.fournisseur}:${t.element.id}→${t.dans.nom}`).sort(), [
      "google:D_DUPONT→Clients",
      "google:F_DEVIS→Clients",
      "microsoft:MF_DEVIS→Clients",
      "microsoft:M_DUPONT→Clients",
    ]);
    // Ni le bilan (Compta), ni le passeport (Perso) — qui portent pourtant le mot.
    assert.equal(lu.trouves.some((t) => /BILAN|PASSEPORT/.test(t.element.id)), false);
    assert.deepEqual(lu.ouverts, [{ fournisseur: "microsoft", nom: "Clients" }, { fournisseur: "google", nom: "Clients" }]);
    assert.deepEqual(lu.ecartes, []);
    // La trace : une date sur chaque dossier où l'on a cherché — rien de ce qui a été cherché ni trouvé.
    assert.deepEqual(m.notes, ["regard:L-M", "regard:L-G"]);
  });

  test("⚠️  même si le fournisseur rendait tout le stockage, rien d'ailleurs n'est rendu", async () => {
    const m = monde();
    m.onedrive.rechercheLarge = true;
    const lu = await chercherDansLesDossiers(S, "dupont", 15, m.moyens);
    assert.equal(lu.trouves.some((t) => t.element.id === "MF_BILAN"), false);
    assert.deepEqual(lu.trouves.filter((t) => t.fournisseur === "microsoft").map((t) => t.element.id).sort(), ["MF_DEVIS", "M_DUPONT"]);
  });

  test("rien d'ouvert nulle part : dit — et le jeton n'est même pas demandé", async () => {
    let jetons = 0;
    const m = monde({ jeton: async () => { jetons++; return { jeton: "x", portees: [] }; } });
    m.ouverts = { google: [], microsoft: [] };
    assert.equal(await refusDe(() => chercherDansLesDossiers(S, "dupont", 15, m.moyens)), "rien_d_ouvert");
    assert.equal(jetons, 0);
    // La fonction fermée à l'espace : la même chose, sans rien demander à personne.
    const ferme = monde({ fournisseurs: async () => [] });
    assert.equal(await refusDe(() => chercherDansLesDossiers(S, "dupont", 15, ferme.moyens)), "rien_d_ouvert");
    assert.equal(ferme.drive.journal.length + ferme.onedrive.journal.length, 0);
  });

  test("un stockage en défaut n'empêche pas l'autre — et la personne saura lequel", async () => {
    const m = monde({
      jeton: async (_t, _u, f) => {
        if (f === "microsoft") throw new LiaisonInutilisable("rompue", "…");
        return { jeton: "jeton-google", portees: [PORTEE_DOSSIERS] };
      },
    });
    const lu = await chercherDansLesDossiers(S, "dupont", 15, m.moyens);
    assert.deepEqual(lu.trouves.map((t) => t.fournisseur), ["google", "google"]);
    assert.deepEqual(lu.ecartes, [{ fournisseur: "microsoft", motif: "a_relier" }]);
    // Tous en défaut : c'est le premier motif qui remonte.
    const tous = monde({ jeton: async () => { throw new LiaisonInutilisable("accord", "…"); } });
    assert.equal(await refusDe(() => chercherDansLesDossiers(S, "dupont", 15, tous.moyens)), "autorisation");
  });

  test("⚠️  des dossiers cochés ne valent rien si le compte ne porte plus de quoi lire", async () => {
    const m = monde();
    m.portees.google = ["openid", "https://www.googleapis.com/auth/drive.file"];
    m.portees.microsoft = ["Files.ReadWrite.AppFolder"];
    assert.equal(await refusDe(() => chercherDansLesDossiers(S, "dupont", 15, m.moyens)), "autorisation");
    assert.equal(m.drive.journal.length + m.onedrive.journal.length, 0, "aucun appel n'est parti");
  });

  test("ce que chaque erreur veut dire pour la personne", () => {
    assert.equal(motifDe(new LiaisonInutilisable("absente", "")), "a_relier");
    assert.equal(motifDe(new LiaisonInutilisable("rompue", "")), "a_relier");
    assert.equal(motifDe(new LiaisonInutilisable("accord", "")), "autorisation");
    assert.equal(motifDe(new RefusDeJeton("application", "secret")), "indisponible");
    assert.equal(motifDe(new ErreurDeFournisseur("jeton", 401, "")), "a_relier");
    assert.equal(motifDe(new ErreurDeFournisseur("droit", 403, "")), "autorisation");
    assert.equal(motifDe(new ErreurDeFournisseur("absent", 404, "")), "introuvable");
    for (const nature of ["trop", "panne", "requete", "boite", "conflit"] as const) assert.equal(motifDe(new ErreurDeFournisseur(nature, 500, "")), "indisponible", nature);
    assert.equal(motifDe(new FichierTropGros()), "trop_gros");
    assert.equal(motifDe(new SansContenu()), "format");
    assert.equal(motifDe(new LectureImpossible("vide")), "vide");
    assert.equal(motifDe(new Error("imprévu")), "indisponible");
  });

  test("la limite demandée est bornée, et le surplus est dit", async () => {
    const m = monde();
    for (let i = 0; i < 30; i++) m.drive.fichier(`X${i}`, `devis ${i}.txt`, "D_CLIENTS", { mimeType: "text/plain", contenu: "x" });
    const lu = await chercherDansLesDossiers(S, "devis", 500, m.moyens);
    assert.equal(lu.trouves.length, RESULTATS_MAX);
    assert.equal(lu.tronque, true);
  });
});

describe("voir un dossier", () => {
  test("sans rien demander au fournisseur : les dossiers que la personne a ouverts", async () => {
    const m = monde();
    const lu = await dossiersDeLaPersonne(S, m.moyens);
    assert.deepEqual(lu.map((o) => `${o.fournisseur}:${o.dossier.nom}`), ["microsoft:Clients", "google:Clients"]);
    assert.equal(m.drive.journal.length + m.onedrive.journal.length, 0);
  });

  test("le contenu d'un dossier ouvert, ou d'un dossier qui est dessous", async () => {
    const m = monde();
    const racine = await contenuDUnDossier(S, { fournisseur: "google", id: "D_CLIENTS" }, m.moyens);
    assert.deepEqual(racine.elements.map((e) => e.nom), ["Dupont", "contrat martin.txt", "Tarifs 2026"]);
    const sous = await contenuDUnDossier(S, { fournisseur: "microsoft", id: "M_DUPONT" }, m.moyens);
    assert.deepEqual(sous.elements.map((e) => e.nom), ["Devis Dupont.pdf"]);
    assert.equal(sous.dans.nom, "Clients");
    assert.deepEqual(m.notes, ["regard:L-G", "regard:L-M"]);
    assert.equal(CONTENU_MAX, 60);
  });

  test("⚠️  l'identifiant que le modèle fournit n'est jamais cru : ailleurs, ou inexistant, c'est le MÊME refus", async () => {
    const m = monde();
    // Un dossier voisin, la racine, un identifiant inventé, un identifiant mal formé.
    for (const id of ["D_COMPTA", "D_PERSO", RACINE_DRIVE, "INVENTE", "a/b", "../D_CLIENTS", "D_CLIENTS' or '1"]) {
      assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "google", id }, m.moyens)), "introuvable", id);
    }
    assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "microsoft", id: "M_COMPTA" }, m.moyens)), "introuvable");
    // Un identifiant de Google présenté chez Microsoft : rien non plus.
    assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "microsoft", id: "D_CLIENTS" }, m.moyens)), "introuvable");
    // Et un fichier n'est pas un dossier.
    assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "google", id: "F_DEVIS" }, m.moyens)), "pas_un_dossier");
    assert.equal(m.notes.length, 0);
    // ⚠️  Un identifiant mal formé ne part même pas chez le fournisseur : ni dans une adresse, ni dans une recherche.
    const avant = m.drive.journal.length;
    for (const id of ["a/b", "../D_CLIENTS", "D_CLIENTS' or '1", "x".repeat(300)]) {
      assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "google", id }, m.moyens)), "introuvable", id);
    }
    assert.equal(m.drive.journal.length, avant);
  });

  test("un dossier refermé n'est plus lu à l'appel suivant — rien n'est gardé d'un appel à l'autre", async () => {
    const m = monde();
    await contenuDUnDossier(S, { fournisseur: "google", id: "D_DUPONT" }, m.moyens);
    m.ouverts.google = [];
    assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "google", id: "D_DUPONT" }, m.moyens)), "introuvable");
    // La fonction refermée à l'espace : de même, et sans un appel.
    const ferme = monde({ ouvertA: async () => false });
    assert.equal(await refusDe(() => contenuDUnDossier(S, { fournisseur: "google", id: "D_DUPONT" }, ferme.moyens)), "introuvable");
    assert.equal(ferme.drive.journal.length, 0);
  });
});

describe("lire un fichier", () => {
  test("un fichier de texte sous un dossier ouvert : lu, compté, et rien d'autre", async () => {
    const m = monde();
    const { lu, dans, element } = await lireUnFichier(S, { fournisseur: "google", id: "F_CONTRAT" }, 1, m.moyens);
    assert.equal(lu.texte, "Contrat Martin : plomberie, 2 400 euros.");
    assert.deepEqual([element.nom, dans.nom, lu.nature], ["contrat martin.txt", "Clients", "texte"]);
    assert.deepEqual(m.notes, ["lu:L-G"]);
    assert.deepEqual(m.freins, ["dossiersLecture"]);
    assert.deepEqual(m.pagesComptees, [], "aucune page payée pour un fichier de texte");
    assert.equal(m.ocr.length, 0);
  });

  test("un PDF : les pages de la tranche, le frein des PDF, et le coût compté", async () => {
    const m = monde();
    const { lu } = await lireUnFichier(S, { fournisseur: "microsoft", id: "MF_DEVIS" }, 1, m.moyens);
    assert.deepEqual(m.ocr, [{ nom: "Devis Dupont.pdf", pages: [0, 1, 2] }]);
    assert.deepEqual(lu.pages, { de: 1, a: 3, sur: 3 });
    assert.deepEqual(m.freins, ["dossiersLecture", "dossiersPdf"]);
    assert.deepEqual(m.pagesComptees, [3]);
    assert.deepEqual(m.notes, ["lu:L-M"]);
  });

  test("la suite d'un fichier n'est pas un fichier de plus au compteur", async () => {
    const m = monde();
    m.drive.fichier("F_LONG", "long.pdf", "D_DUPONT", { contenu: pdf(20) });
    await lireUnFichier(S, { fournisseur: "google", id: "F_LONG" }, 1, m.moyens);
    await lireUnFichier(S, { fournisseur: "google", id: "F_LONG" }, 2, m.moyens);
    assert.deepEqual(m.notes, ["lu:L-G", "regard:L-G"]);
    assert.deepEqual(m.ocr.map((a) => a.pages[0]), [0, 6]);
  });

  test("un document Google est exporté, puis lu comme ce en quoi il s'exporte", async () => {
    const m = monde();
    const { lu } = await lireUnFichier(S, { fournisseur: "google", id: "F_NOTES" }, 1, m.moyens);
    assert.deepEqual([lu.nature, lu.texte], ["texte", "Chantier dupont : pose le 12."]);
  });

  test("⚠️  hors de l'enclos, un fichier n'est NI téléchargé NI compté — et le refus ne dit pas qu'il existe", async () => {
    const m = monde();
    for (const id of ["F_BILAN", "F_PASSEPORT", "INVENTE", "a/b"]) {
      assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id }, 1, m.moyens)), "introuvable", id);
    }
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "microsoft", id: "MF_BILAN" }, 1, m.moyens)), "introuvable");
    assert.equal(m.drive.telechargements.length + m.onedrive.telechargements.length, 0);
    assert.deepEqual([m.freins, m.notes, m.ocr, m.pagesComptees], [[], [], [], []]);
    // Un dossier ne se lit pas.
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "D_DUPONT" }, 1, m.moyens)), "pas_un_fichier");
  });

  test("ce qui ne se lit pas, ou pèse trop, est refusé AVANT le frein et AVANT le téléchargement", async () => {
    const m = monde();
    m.drive.fichier("F_PHOTO", "chantier.jpg", "D_CLIENTS", { mimeType: "image/jpeg", contenu: "x" });
    m.drive.fichier("F_FORM", "Enquête", "D_CLIENTS", { mimeType: "application/vnd.google-apps.form" });
    m.drive.fichier("F_GROS", "plans.pdf", "D_CLIENTS", { contenu: pdf(1), size: String(TAILLE_MAX.pdf + 1) });
    m.drive.fichier("F_GROS_XLSX", "export.xlsx", "D_CLIENTS", { mimeType: TYPE_XLSX, contenu: "PK", size: String(TAILLE_MAX.tableur + 1) });
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "F_PHOTO" }, 1, m.moyens)), "format");
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "F_FORM" }, 1, m.moyens)), "format");
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "F_GROS" }, 1, m.moyens)), "trop_gros");
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "F_GROS_XLSX" }, 1, m.moyens)), "trop_gros");
    assert.equal(m.drive.telechargements.length, 0);
    assert.deepEqual(m.freins, []);
    // Un classeur pèse moins lourd qu'un PDF : c'est une archive.
    assert.ok(TAILLE_MAX.tableur < TAILLE_MAX.pdf);
  });

  test("la limite de la journée arrête la lecture — celle des PDF à part, et avant tout téléchargement", async () => {
    const tout = monde({ frein: async () => false });
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "F_CONTRAT" }, 1, tout.moyens)), "limite");
    assert.equal(tout.drive.telechargements.length, 0);
    // Les PDF seuls à la limite : un fichier de texte se lit encore.
    const pdfs = monde({ frein: async (nom) => nom !== "dossiersPdf" });
    assert.equal(await refusDe(() => lireUnFichier(S, { fournisseur: "google", id: "F_DEVIS" }, 1, pdfs.moyens)), "limite");
    assert.equal(pdfs.drive.telechargements.length, 0);
    assert.equal((await lireUnFichier(S, { fournisseur: "google", id: "F_CONTRAT" }, 1, pdfs.moyens)).lu.nature, "texte");
  });

  test("le service de lecture en panne : dit dans ses mots, sans rien compter", async () => {
    const m = monde({ ocr: async () => { throw new ExtractionError("Le service de lecture est saturé. Réessayez dans quelques minutes."); } });
    const err = await lireUnFichier(S, { fournisseur: "google", id: "F_DEVIS" }, 1, m.moyens).then(() => null, (e: unknown) => e);
    assert.ok(err instanceof RefusDesDossiers);
    assert.deepEqual([err.motif, err.detail], ["service", "Le service de lecture est saturé. Réessayez dans quelques minutes."]);
    assert.deepEqual([m.pagesComptees, m.notes], [[], []]);
    // Une panne inattendue ne remonte pas son texte.
    const m2 = monde({ ocr: async () => { throw new Error("clé d'API sk-secret refusée"); } });
    const err2 = await lireUnFichier(S, { fournisseur: "google", id: "F_DEVIS" }, 1, m2.moyens).then(() => null, (e: unknown) => e);
    assert.ok(err2 instanceof RefusDesDossiers);
    assert.deepEqual([err2.motif, err2.detail], ["service", null]);
  });

  test("une trace qui ne s'écrit pas ne prive pas la personne de ce qui vient d'être lu", async () => {
    const m = monde({ fichierLu: async () => { throw new Error("base indisponible"); } });
    const journal = console.error;
    console.error = () => undefined;
    try {
      assert.equal((await lireUnFichier(S, { fournisseur: "google", id: "F_CONTRAT" }, 1, m.moyens)).lu.nature, "texte");
    } finally {
      console.error = journal;
    }
  });
});

describe("l'écran où l'on coche : parcourir son stockage, ouvrir un dossier", () => {
  test("des noms de dossiers, et rien d'autre", async () => {
    const m = monde();
    assert.deepEqual(await parcourir(S, "google", null, m.moyens), {
      dossiers: [{ id: "D_CLIENTS", nom: "Clients" }, { id: "D_COMPTA", nom: "Compta" }, { id: "D_PERSO", nom: "Perso" }],
      tronque: false,
    });
    assert.deepEqual((await parcourir(S, "microsoft", "M_CLIENTS", m.moyens)).dossiers, [{ id: "M_DUPONT", nom: "Dupont" }]);
    // Aucun dossier n'a besoin d'être ouvert pour parcourir : c'est ainsi qu'on choisit le premier.
    const vierge = monde();
    vierge.ouverts = { google: [], microsoft: [] };
    assert.equal((await parcourir(S, "google", null, vierge.moyens)).dossiers.length, 3);
  });

  test("⚠️  parcourir demande ce que lire demande : la fonction ouverte, le compte relié, de quoi lire", async () => {
    assert.equal(await refusDe(() => parcourir(S, "google", null, monde({ ouvertA: async () => false }).moyens)), "rien_d_ouvert");
    assert.equal(await refusDe(() => parcourir(S, "google", null, monde({ jeton: async () => { throw new LiaisonInutilisable("absente", ""); } }).moyens)), "a_relier");
    const sansDroit = monde();
    sansDroit.portees.google = ["https://www.googleapis.com/auth/drive.file"];
    assert.equal(await refusDe(() => parcourir(S, "google", null, sansDroit.moyens)), "autorisation");
    assert.equal(sansDroit.drive.journal.length, 0);
    assert.equal(await refusDe(() => parcourir(S, "google", "a/b", monde().moyens)), "introuvable");
  });

  test("⚠️  un dossier est RELU chez le fournisseur avant d'être ouvert : son nom vient de là, jamais du navigateur", async () => {
    const m = monde();
    assert.deepEqual(await ouvrir(S, "google", "D_COMPTA", m.moyens), { issue: "ouvert", nom: "Compta" });
    assert.deepEqual(m.enregistres, [{ fournisseur: "google", dossier: "D_COMPTA", nom: "Compta" }]);
    assert.equal(m.drive.journal.at(-1), "GET /drive/v3/files/D_COMPTA");
    // La signature ne prend aucun nom : il n'y a rien par où en glisser un.
    assert.match(source("lib/dossiers/service.ts"), /export async function ouvrir\(\n {2}session: Session,\n {2}fournisseur: Fournisseur,\n {2}dossier: string,\n {2}moyens: MoyensDesDossiers = MOYENS_REELS,\n\)/);
  });

  test("on n'ouvre ni un fichier, ni un identifiant inventé, ni la racine", async () => {
    const m = monde();
    assert.equal((await ouvrir(S, "google", "F_DEVIS", m.moyens)).issue, "introuvable");
    assert.equal((await ouvrir(S, "google", "INVENTE", m.moyens)).issue, "introuvable");
    assert.equal((await ouvrir(S, "google", "a/b", m.moyens)).issue, "introuvable");
    assert.equal((await ouvrir(S, "google", RACINE_DRIVE, m.moyens)).issue, "racine");
    assert.equal((await ouvrir(S, "microsoft", RACINE_ONEDRIVE, m.moyens)).issue, "racine");
    assert.deepEqual(m.enregistres, []);
  });
});

describe("les trois outils de l'assistant", () => {
  const NOMS = ["chercher_dans_mes_dossiers", "lister_un_dossier", "lire_un_fichier"];
  const outil = (nom: string) => outilParNom(nom) as Outil;

  test("⚠️  ils ne sont DÉCLARÉS qu'à la personne qui a ouvert des dossiers — dans le doute, non", () => {
    for (const origine of ["atelier", "crm", "erp", "rh", "gantt", "mail", "sessions", "growth"]) {
      const sans = outilsPour(origine).map((o) => o.nom);
      const avec = outilsPour(origine, undefined, ["dossiers"]).map((o) => o.nom);
      for (const nom of NOMS) {
        assert.equal(sans.includes(nom), false, `${origine} : ${nom} sans dossier ouvert`);
        assert.equal(avec.includes(nom), true, `${origine} : ${nom} avec`);
      }
      // Rien d'autre ne change : la capacité n'ajoute que ces trois-là.
      assert.deepEqual(avec.filter((n) => !NOMS.includes(n)), sans);
      assert.equal(outilsPour(origine, undefined, []).some((o) => NOMS.includes(o.nom)), false);
      assert.equal(outilsPour(origine, undefined, ["autre"]).some((o) => NOMS.includes(o.nom)), false);
    }
    // Et aucun autre outil ne se réclame de cette capacité.
    assert.deepEqual(outilsPour("atelier", undefined, ["dossiers"]).filter((o) => o.capacite).map((o) => o.nom).sort(), [...NOMS].sort());
  });

  test("ce sont des LECTURES — et ce qu'ils rapportent est le texte d'un tiers", () => {
    for (const nom of NOMS) {
      const o = outil(nom);
      assert.equal(o.lecture, true, nom);
      assert.equal(o.portee({}), "reversible", nom);
      assert.equal(o.capacite, "dossiers", nom);
      assert.equal(o.exige, undefined, `${nom} : ne dépend d'aucun logiciel du forfait`);
    }
    // Lire un fichier : toujours. Une liste, une recherche : dès qu'elles rendent quelque chose — un nom de fichier vient de n'importe qui.
    assert.equal(litDeLExterieur(outil("lire_un_fichier"), {}, { texte: "x" }), true);
    for (const nom of ["chercher_dans_mes_dossiers", "lister_un_dossier"]) {
      assert.equal(litDeLExterieur(outil(nom), {}, { nombre: 2 }), true, nom);
      assert.equal(litDeLExterieur(outil(nom), {}, { nombre: 0 }), false, nom);
    }
    assert.equal(aRenduQuelqueChose({ nombre: 0 }), false);
  });

  test("ils sont enregistrés — un outil que l'index n'importe pas n'existe pas", () => {
    assert.match(source("lib/atelier/outils/index.ts"), /^import "@\/lib\/atelier\/outils\/dossiers";$/m);
    for (const nom of NOMS) assert.ok(outilParNom(nom), nom);
    // Aucun ne compose d'adresse d'écran : un lien vers un stockage sortirait du produit.
    for (const nom of NOMS) assert.equal(outil(nom).lienApres, undefined, nom);
  });

  test("ce que l'assistant lit d'une recherche", async () => {
    const m = monde();
    const r = resultatDeRecherche(await chercherDansLesDossiers(S, "dupont", 15, m.moyens), "dupont");
    const d = r.donnee as { nombre: number; resultats: Array<Record<string, unknown>>; cherche_dans: string[] };
    assert.equal(d.nombre, 4);
    assert.deepEqual(d.cherche_dans, ["Clients (OneDrive)", "Clients (Google Drive)"]);
    const devis = d.resultats.find((x) => x.identifiant === "g:F_DEVIS")!;
    assert.deepEqual(devis, { identifiant: "g:F_DEVIS", nom: "Devis Dupont.pdf", genre: "fichier", type: "PDF", taille: `${pdf(3).length} octets`, modifie_le: "2026-09-30", dans: "Clients" });
    assert.deepEqual(d.resultats.find((x) => x.identifiant === "m:M_DUPONT"), { identifiant: "m:M_DUPONT", nom: "Dupont", genre: "dossier", dans: "Clients" });
    assert.equal(r.resume, "4 fichiers trouvés.");
    assert.equal(r.avertissement, undefined);
    // Rien de trouvé : on dit OÙ l'on a cherché, pas que le fichier n'existe pas.
    const rien = resultatDeRecherche(await chercherDansLesDossiers(S, "introuvable", 15, monde().moyens), "introuvable");
    assert.equal((rien.donnee as { nombre: number }).nombre, 0);
    assert.match((rien.donnee as { conseil: string }).conseil, /Ne dis pas à la personne que le fichier n'existe pas/);
    assert.equal(rien.resume, "Aucun fichier ne correspond à « introuvable ».");
  });

  test("⚠️  un stockage qu'on n'a pas pu consulter est dit À LA PERSONNE, que le modèle le répète ou non", async () => {
    const m = monde({
      jeton: async (_t, _u, f) => {
        if (f === "microsoft") throw new LiaisonInutilisable("rompue", "…");
        return { jeton: "jeton-google", portees: [PORTEE_DOSSIERS] };
      },
    });
    const r = resultatDeRecherche(await chercherDansLesDossiers(S, "dupont", 15, m.moyens), "dupont");
    assert.match(r.avertissement ?? "", /^OneDrive n'a pas pu être consulté : rouvrez Connecteurs, « Lecture de vos dossiers »/);
    assert.match(((r.donnee as { non_consultes: string[] }).non_consultes)[0], /^OneDrive : La liaison du compte Microsoft 365 de la personne est à refaire/);
    // Une simple panne n'alarme pas la personne : elle est dite au modèle, qui réessaiera.
    const panne = resultatDeRecherche({ trouves: [], tronque: false, partiel: false, ouverts: [{ fournisseur: "google", nom: "Clients" }], ecartes: [{ fournisseur: "microsoft", motif: "indisponible" }] }, "x");
    assert.equal(panne.avertissement, undefined);
  });

  test("ce qu'il lit d'un dossier, de la liste des dossiers ouverts, et d'un fichier", async () => {
    const m = monde();
    m.drive.fichier("F_PHOTO", "chantier.jpg", "D_CLIENTS", { mimeType: "image/jpeg", contenu: "x" });
    const contenu = resultatDeContenu(await contenuDUnDossier(S, { fournisseur: "google", id: "D_CLIENTS" }, m.moyens)).donnee as { elements: Array<Record<string, unknown>>; dossier: string };
    assert.equal(contenu.dossier, "Clients");
    assert.deepEqual(contenu.elements.map((e) => [e.nom, e.type ?? e.genre, e.lisible ?? true]), [
      ["Dupont", "dossier", true],
      ["chantier.jpg", "autre", false],
      ["contrat martin.txt", "texte", true],
      ["Tarifs 2026", "Google Sheets", true],
    ]);
    const ouverts = resultatDesOuverts(await dossiersDeLaPersonne(S, m.moyens));
    assert.deepEqual((ouverts.donnee as { dossiers_ouverts: unknown[] }).dossiers_ouverts, [
      { identifiant: "m:M_CLIENTS", nom: "Clients", stockage: "OneDrive" },
      { identifiant: "g:D_CLIENTS", nom: "Clients", stockage: "Google Drive" },
    ]);
    assert.equal(ouverts.resume, "2 dossiers ouverts à l'assistant.");

    m.drive.fichier("F_LONG", "contrat cadre.pdf", "D_DUPONT", { contenu: pdf(14) });
    const lecture = resultatDeLecture(await lireUnFichier(S, { fournisseur: "google", id: "F_LONG" }, 1, m.moyens));
    const l = lecture.donnee as Record<string, string>;
    assert.deepEqual([l.nom, l.dans, l.type, l.partie, l.pages], ["contrat cadre.pdf", "Clients", "PDF", "partie 1 sur 3", "pages 1 à 6 sur 14"]);
    assert.match(l.suite, /« lire_un_fichier » avec partie = 2\.$/);
    assert.equal(lecture.resume, "« contrat cadre.pdf » lu (pages 1 à 6 sur 14).");
    // Un petit fichier lu en entier ne parle ni de partie, ni de suite.
    const lecturePetite = await lireUnFichier(S, { fournisseur: "google", id: "F_CONTRAT" }, 1, m.moyens);
    const court = resultatDeLecture(lecturePetite).donnee as Record<string, unknown>;
    assert.deepEqual(Object.keys(court), ["nom", "dans", "type", "texte"]);
    // ⚠️  Ce qui a été laissé de côté est DIT à l'assistant : il ne doit pas présenter un morceau comme le fichier entier.
    const coupe = resultatDeLecture({ ...lecturePetite, lu: { ...lecturePetite.lu, coupe: true } }).donnee as Record<string, string>;
    assert.match(coupe.coupe, /ne présente pas ceci comme le fichier entier/);
  });

  test("chaque refus a sa phrase — et dit au modèle quoi en faire", () => {
    const MOTIFS: MotifDeRefus[] = ["rien_d_ouvert", "a_relier", "autorisation", "indisponible", "introuvable", "pas_un_dossier", "pas_un_fichier", "trop_gros", "limite", "format", "vide", "contenu", "partie", "service"];
    for (const motif of MOTIFS) {
      for (const f of ["google", "microsoft", null] as const) {
        const { texte } = phraseDuRefus(motif, f);
        assert.ok(texte.length > 25, `${motif} / ${f}`);
        assert.equal(/undefined|null|\s{2}/.test(texte), false, `${motif} / ${f} : ${texte}`);
      }
    }
    // Ce que la personne doit régler elle-même arrête le travail ; le reste laisse l'assistant continuer.
    const definitifs = MOTIFS.filter((mo) => phraseDuRefus(mo, "google").definitif);
    assert.deepEqual(definitifs, ["rien_d_ouvert", "a_relier", "autorisation", "limite"]);
    // « Introuvable » ne dit pas si le fichier existe ailleurs.
    assert.equal(/existe|hors|autre dossier|pas ouvert/.test(phraseDuRefus("introuvable", "google").texte), false);
    assert.match(phraseDuRefus("a_relier", "microsoft").texte, /du compte Microsoft 365 de la personne/);
    assert.match(phraseDuRefus("format", "google").texte, new RegExp(FORMATS_LUS.replace(/[.()]/g, "\\$&")));
    assert.equal(phraseDuRefus("service", "google", "Le service de lecture est saturé.").texte, "Le service de lecture est saturé.");
    // Les noms des stockages, tels que l'écran les écrit.
    assert.deepEqual([TEXTES_DU_STOCKAGE_LU.google.stockage, TEXTES_DU_STOCKAGE_LU.microsoft.stockage], ["Google Drive", "OneDrive"]);
  });

  test("l'exécution ne fait que relier : la session vient du contexte, jamais d'un paramètre", () => {
    const code = sansCommentaires(source("lib/atelier/outils/dossiers.ts"));
    assert.match(code, /const session = \(ctx: ContexteOutil\) => \(\{ tenantId: ctx\.tenantId, userId: ctx\.userId \}\);/);
    // Aucun paramètre du modèle ne désigne une personne ou une entreprise.
    for (const nom of NOMS) {
      const proprietes = Object.keys((outil(nom).parametres as { properties: Record<string, unknown> }).properties);
      assert.equal(proprietes.some((p) => /user|personne|tenant|entreprise|compte|fournisseur/i.test(p)), false, `${nom} : ${proprietes.join(", ")}`);
    }
    assert.deepEqual(Object.keys((outil("lire_un_fichier").parametres as { properties: Record<string, unknown> }).properties), ["fichier", "partie"]);
    // Et rien n'est appelé chez un fournisseur depuis ce fichier : tout passe par le service.
    assert.equal(/explorateurGoogle|explorateurMicrosoft|jetonValide|fetch\(|clientGraph|MOYENS_REELS/.test(code), false);
  });
});
