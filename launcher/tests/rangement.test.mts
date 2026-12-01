import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { CAPACITES, porteesDApprobation, porteesPour as porteesMicrosoft } from "@/config/microsoft365";
import { RETOURS_RANGEMENT, TEXTES_DU_STOCKAGE, TEXTES_RANGEMENT, compteDeRanges } from "@/config/rangement";
import { ErreurDeFournisseur, RefusDeJeton } from "@/lib/comptes-relies/erreurs";
import { USAGES } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { branchements, etatDeLAgenda, etatDuRangementBranche, panneauInitial, reliePourAutreChose } from "@/lib/connecteurs/vue-densemble";
import { FrappeWriteError, PdfIllisible } from "@/lib/frappe-sync/frappe-writer";
import {
  PORTEE_AGENDA,
  PORTEE_CONTACTS,
  PORTEE_FICHIERS,
  adresseDAutorisation,
  echangerCode,
  porteesDemandees,
  porteesPour as porteesGoogle,
  usageDurable,
} from "@/lib/google-agenda/oauth";
import { adresseSure as adresseDriveSure, corpsEnParties, driveGoogle, litteral, natureDe as natureDrive } from "@/lib/google-drive/drive";
import { clientGraph } from "@/lib/microsoft365/graph";
import { oneDrive } from "@/lib/microsoft365/onedrive";
import type { Rangement } from "@/lib/rangement/depot";
import type { EtatDuRangement } from "@/lib/rangement/etat";
import { lecteurDeDocuments } from "@/lib/rangement/lecture";
import { NATURES, NOM_DU_DOSSIER, TAILLE_MAX_OCTETS, horodatageDeDepart, naturesPropres, type NatureId } from "@/lib/rangement/natures";
import { anneeDuDocument, cheminDeRangement, morceauPropre, nomDeFichier } from "@/lib/rangement/nommage";
import {
  DocumentRefuse,
  ESSAIS_DE_SUITE,
  ESSAIS_MAX,
  LectureIndisponible,
  LectureRefusee,
  TAILLE_DE_PAGE,
  executerRangement,
  phraseDuBilan,
  type DocumentARanger,
  type EtatDeRangement,
  type LigneDeFichier,
  type MemoireDeRangement,
  type MotifDeRefus,
  type MoyensDeRangement,
} from "@/lib/rangement/rangement";
import { DossierAbsent, SansStockage, StockagePlein, type Stockage } from "@/lib/rangement/stockage";

import {
  DRIVE_API_NON_ACTIVEE,
  DRIVE_DROIT_RETIRE,
  DRIVE_INTROUVABLE,
  DRIVE_JETON_REFUSE,
  DRIVE_PLEIN,
  DRIVE_TROP_VITE,
  ONEDRIVE_ACCES_REFUSE,
  ONEDRIVE_EXISTE,
  ONEDRIVE_INTROUVABLE,
  ONEDRIVE_PLEIN,
  fauxDrive,
  fauxOneDrive,
  lireParties,
} from "./donnees/faux-stockages";

/**
 * Le rangement des documents : les devis et les factures de l'entreprise,
 * déposés en PDF dans le Google Drive ou le OneDrive du Dirigeant.
 * (Dropbox a été retiré le 23/10/2026 ; ici, chaque stockage passe par les mêmes épreuves
 * que les deux autres.)
 *
 * ⚠️  Les stockages sont des DOUBLES (`donnees/faux-stockages.ts`,
 *     `donnees/faux-dropbox.ts`) : ces tests éprouvent notre logique, pas ce
 *     que Google, Microsoft et Dropbox répondent réellement. Ce qui tient à la base (cloisonnement, reprise, arrêts) est
 *     éprouvé contre un vrai PostgreSQL par `./ops/essai-connecteurs.sh`.
 */

const SOURCES = path.resolve(import.meta.dirname, "..", "src");
const source = (relatif: string) => readFileSync(path.join(SOURCES, relatif), "utf8");

// Un PDF d'essai : l'en-tête, puis des octets qu'une chaîne de caractères abîmerait.
const pdfDe = (nom: string, taille = 300): Uint8Array => {
  const tete = Buffer.from(`%PDF-1.7\n% ${nom}\n`, "latin1");
  const corps = Buffer.alloc(Math.max(0, taille - tete.length));
  for (let i = 0; i < corps.length; i++) corps[i] = (i * 37 + 0x80) % 256;
  return new Uint8Array(Buffer.concat([tete, corps]));
};

// ── Une mémoire en mémoire, qui suit les mêmes règles que la base ───────────

interface LigneEnMemoire extends LigneDeFichier {
  fichier: string | null;
  essais: number;
  erreur: MotifDeRefus | null;
  essayeLe: number | null;
}

function memoireEnMemoire(horloge: { ms: number }) {
  const lignes = new Map<string, LigneEnMemoire>();
  const etat = { racine: null as string | null, lien: null as string | null, dossiers: {} as Record<string, string>, curseurs: {} as Record<string, string> };
  const cle = (nature: string, document: string) => `${nature}\u0000${document}`;
  /** Une panne de base à la prochaine confirmation : le fichier est parti, rien ne l'a noté. */
  const pannes = { confirmer: 0 };
  const JOUR = 24 * 3600_000;

  const memoire: MemoireDeRangement = {
    connus: async (nature, documents) => new Set(documents.filter((d) => lignes.has(cle(nature, d)))),
    aReprendre: async (max) =>
      [...lignes.values()]
        .filter((l) => l.fichier === null && (l.essais < ESSAIS_DE_SUITE || (l.essais < ESSAIS_MAX && (l.essayeLe === null || l.essayeLe < horloge.ms - JOUR))))
        .sort((a, b) => (a.essayeLe ?? -1) - (b.essayeLe ?? -1) || a.document.localeCompare(b.document))
        .slice(0, Math.max(0, max)),
    preparer: async (l) => {
      if (!lignes.has(cle(l.nature, l.document))) lignes.set(cle(l.nature, l.document), { ...l, fichier: null, essais: 0, erreur: null, essayeLe: null });
    },
    tenter: async (nature, document) => {
      lignes.get(cle(nature, document))!.essayeLe = horloge.ms;
    },
    confirmer: async (nature, document, fichier) => {
      if (pannes.confirmer > 0) {
        pannes.confirmer--;
        throw new Error("base injoignable");
      }
      Object.assign(lignes.get(cle(nature, document))!, { fichier, erreur: null });
    },
    echouer: async (nature, document, motif, definitif) => {
      const l = lignes.get(cle(nature, document))!;
      l.essais = definitif ? ESSAIS_MAX : l.essais + 1;
      l.erreur = motif;
    },
    poserRacine: async (id, lien) => void Object.assign(etat, { racine: id, lien }),
    poserDossier: async (chemin, id) => {
      if (id === null) delete etat.dossiers[chemin];
      else etat.dossiers[chemin] = id;
    },
    poserCurseur: async (nature, horodatage) => {
      etat.curseurs[nature] = horodatage;
    },
  };
  return { memoire, lignes, etat, pannes };
}

// ── Un Frappe en mémoire ────────────────────────────────────────────────────

function fauxFrappe() {
  const documents: Record<NatureId, DocumentARanger[]> = { factures: [], devis: [] };
  /** Ce que le PDF de ce document répond, à la place d'un PDF. */
  const refus = new Map<string, MotifDeRefus | "indisponible">();
  const lourds = new Set<string>();
  const natureRefusee = new Set<NatureId>();
  const appels = { lister: [] as string[], pdf: [] as string[] };
  let enPanne = false;
  const moyens: Pick<MoyensDeRangement, "lister" | "pdf"> = {
    lister: async (nature, depuis, page) => {
      appels.lister.push(`${nature.id} ${depuis} p${page}`);
      if (enPanne) throw new LectureIndisponible();
      if (natureRefusee.has(nature.id)) throw new LectureRefusee();
      return documents[nature.id]
        .filter((d) => d.modifie >= depuis)
        .sort((a, b) => a.modifie.localeCompare(b.modifie) || a.nom.localeCompare(b.nom))
        .slice(page * TAILLE_DE_PAGE, (page + 1) * TAILLE_DE_PAGE);
    },
    pdf: async (_nature, document) => {
      appels.pdf.push(document);
      const r = refus.get(document);
      if (r === "indisponible") throw new LectureIndisponible();
      if (r) throw new DocumentRefuse(r);
      return pdfDe(document, lourds.has(document) ? TAILLE_MAX_OCTETS + 1 : 300);
    },
  };
  return { documents, refus, lourds, natureRefusee, appels, moyens, panne: (v: boolean) => void (enPanne = v) };
}

const facture = (n: number, modifie: string, tiers = "Dupont Charpente", date = "2026-03-14"): DocumentARanger => ({
  nom: `ACC-SINV-2026-${String(n).padStart(5, "0")}`,
  tiers,
  date,
  modifie,
});

/** Un rangement d'essai, de bout en bout, chez l'un des trois fournisseurs. */
function banc(fournisseur: "google" | "microsoft") {
  const horloge = { ms: Date.UTC(2026, 9, 7, 18, 0, 0) };
  const m = memoireEnMemoire(horloge);
  const frappe = fauxFrappe();
  const drive = fauxDrive();
  const od = fauxOneDrive();
  const stockage: Stockage =
    fournisseur === "google"
      ? driveGoogle("jeton-google", drive.transport)
      : oneDrive(clientGraph("jeton-microsoft", od.transport));
  let cles = 0;
  const moyens = (): MoyensDeRangement => ({ stockage, memoire: m.memoire, ...frappe.moyens, cle: () => `cle-${++cles}` });
  const etat = (natures: NatureId[] = ["factures", "devis"]): EtatDeRangement => ({
    natures,
    depuis: "2026-01-01 00:00:00",
    curseurs: { ...m.etat.curseurs },
    racine: m.etat.racine,
    lien: m.etat.lien,
    dossiers: { ...m.etat.dossiers },
  });
  /** Les fichiers déposés, par leur chemin chez le fournisseur. */
  const deposes = (): string[] =>
    fournisseur === "google"
      ? [...drive.fichiers.values()].filter((f) => f.octets !== null && !f.trashed).map((f) => drive.cheminDe(f.id).replace(`${NOM_DU_DOSSIER}/`, "")).sort()
      : od.fichiers().map((f) => od.cheminDe(f.id)).sort();
  const octetsDe = (chemin: string): Uint8Array | null =>
    fournisseur === "google"
      ? ([...drive.fichiers.values()].find((f) => drive.cheminDe(f.id) === `${NOM_DU_DOSSIER}/${chemin}`)?.octets ?? null)
      : (od.fichiers().find((f) => od.cheminDe(f.id) === chemin)?.octets ?? null);
  const passe = (budget = 12, natures?: NatureId[]) => executerRangement(moyens(), etat(natures), budget);
  return { horloge, m, frappe, drive, od, stockage, passe, deposes, octetsDe, etat };
}

const FOURNISSEURS_ESSAYES = ["google", "microsoft"] as const;
const NOM_ESSAYE = { google: "Google Drive", microsoft: "OneDrive" } as const;

// ═════════════════════════════════════════════════════════════════════════════

describe("le nom et l'emplacement d'un document rangé", () => {
  test("le numéro, puis le client, dans le dossier de son année", () => {
    const d = { nom: "ACC-SINV-2026-00012", tiers: "Dupont Charpente", date: "2026-03-14" };
    assert.equal(nomDeFichier(d), "ACC-SINV-2026-00012 - Dupont Charpente.pdf");
    assert.deepEqual(cheminDeRangement("factures", d), ["Factures", "2026"]);
    assert.deepEqual(cheminDeRangement("devis", { ...d, date: "2025-12-31" }), ["Devis", "2025"]);
  });

  test("sans client, le numéro seul", () => {
    assert.equal(nomDeFichier({ nom: "SAL-QTN-2026-00003", tiers: null, date: null }), "SAL-QTN-2026-00003.pdf");
    assert.equal(nomDeFichier({ nom: "SAL-QTN-2026-00003", tiers: "   ", date: null }), "SAL-QTN-2026-00003.pdf");
  });

  test("⚠️  le nom d'un client ne peut ni changer de dossier, ni changer de type de fichier", () => {
    // Ce qu'un tiers a pu écrire dans un formulaire de contact.
    assert.equal(nomDeFichier({ nom: "F-1", tiers: "../../Bureau/secret", date: null }), "F-1 - Bureau secret.pdf");
    assert.equal(nomDeFichier({ nom: "F-1", tiers: "..\\..\\x", date: null }), "F-1 - x.pdf");
    assert.equal(nomDeFichier({ nom: "F-1", tiers: "facture.exe", date: null }), "F-1 - facture.exe.pdf");
    assert.equal(nomDeFichier({ nom: "F-1", tiers: "Dupont\r\nContent-Type: text/html", date: null }), "F-1 - Dupont Content-Type text html.pdf");
    for (const interdit of ['"', "*", ":", "<", ">", "?", "/", "\\", "|", "\u0000", "\u001f", "\u007f"]) {
      assert.ok(!nomDeFichier({ nom: "F-1", tiers: `A${interdit}B`, date: null }).includes(interdit), JSON.stringify(interdit));
    }
  });

  test("ce que Windows et OneDrive refusent : point ou espace aux bords, noms réservés", () => {
    assert.equal(morceauPropre("  Atelier du Nord.  ", 80), "Atelier du Nord");
    assert.equal(morceauPropre("...", 80), "");
    assert.equal(morceauPropre("CON", 80), "CON_");
    assert.equal(morceauPropre("lpt1", 80), "lpt1_");
    assert.equal(morceauPropre("Société Générale d'Étanchéité", 80), "Société Générale d'Étanchéité");
  });

  test("un nom trop long est coupé, sans finir par une espace ni couper un caractère en deux", () => {
    const long = `${"Menuiserie ".repeat(20)}`;
    const coupe = morceauPropre(long, 80);
    assert.ok([...coupe].length <= 80);
    assert.equal(coupe, coupe.trim());
    assert.equal([...morceauPropre("é".repeat(200), 80)].length, 80);
    assert.equal(morceauPropre("👷".repeat(100), 10), "👷".repeat(10));
  });

  test("⚠️  une date illisible ne range pas dans l'année en cours", () => {
    assert.equal(anneeDuDocument("2026-03-14"), "2026");
    assert.equal(anneeDuDocument(null), "Sans date");
    assert.equal(anneeDuDocument("14/03/2026"), "Sans date");
    assert.equal(anneeDuDocument("0000-00-00"), "Sans date");
    assert.equal(anneeDuDocument("9999-01-01"), "Sans date");
  });
});

describe("ce qui se range, et d'où l'on part", () => {
  test("deux natures : les factures de vente et les devis, VALIDÉS", () => {
    assert.deepEqual(NATURES.map((n) => [n.id, n.doctype, n.champDate, n.dossier]), [
      ["factures", "Sales Invoice", "posting_date", "Factures"],
      ["devis", "Quotation", "transaction_date", "Devis"],
    ]);
  });

  test("ce qu'une requête envoie est réduit aux natures connues, sans doublon", () => {
    assert.deepEqual(naturesPropres(["devis", "factures", "devis", "salaires", 3, null]), ["factures", "devis"]);
    assert.deepEqual(naturesPropres("factures"), []);
    assert.deepEqual(naturesPropres(undefined), []);
  });

  test("le départ est écrit comme Frappe écrit ses dates de modification", () => {
    assert.equal(horodatageDeDepart("maintenant", "2026-10-07 19:42:10"), "2026-10-07 19:42:10");
    assert.equal(horodatageDeDepart("annee", "2026-10-07 19:42:10"), "2026-01-01 00:00:00");
  });
});

describe("ce qui est demandé à Google et à Microsoft", () => {
  test("Google : relier son agenda demande exactement ce qu'il demandait avant le rangement", () => {
    assert.deepEqual(porteesGoogle("agenda"), porteesDemandees());
    assert.deepEqual(LIAISONS.google.portees({ usage: "agenda" }), ["openid", "email", "profile", PORTEE_AGENDA]);
    assert.deepEqual(LIAISONS.google.portees(), ["openid", "email", "profile", PORTEE_AGENDA]);
  });

  test("Google : le rangement demande `drive.file`, la seule autorisation de Drive qui ne voit que nos fichiers", () => {
    assert.equal(PORTEE_FICHIERS, "https://www.googleapis.com/auth/drive.file");
    assert.deepEqual(LIAISONS.google.portees({ usage: "fichiers" }), ["openid", "email", "profile", PORTEE_FICHIERS]);
    for (const large of ["auth/drive ", "auth/drive.readonly", "auth/drive.metadata", "auth/drive.appdata"]) {
      assert.ok(!`${LIAISONS.google.portees({ usage: "fichiers" }).join(" ")} `.includes(large), large);
    }
  });

  test("⚠️  Google : relier son Drive redemande l'agenda déjà accordé — sinon le nouveau jeton ne saurait plus y écrire", () => {
    const deja = ["openid", "https://www.googleapis.com/auth/userinfo.email", PORTEE_AGENDA];
    assert.deepEqual(LIAISONS.google.portees({ usage: "fichiers", dejaAccordees: deja }), ["openid", "email", "profile", PORTEE_AGENDA, PORTEE_FICHIERS]);
    // …et l'inverse : relier son agenda ne fait pas perdre le rangement.
    assert.deepEqual(LIAISONS.google.portees({ usage: "agenda", dejaAccordees: [PORTEE_FICHIERS] }), ["openid", "email", "profile", PORTEE_AGENDA, PORTEE_FICHIERS]);
    // Une autorisation ponctuelle (les contacts) ne se redemande jamais d'office.
    assert.ok(!LIAISONS.google.portees({ usage: "fichiers", dejaAccordees: [PORTEE_CONTACTS] }).includes(PORTEE_CONTACTS));
  });

  test("Google : l'adresse de départ porte CE qui a été calculé, et une liaison qui dure", () => {
    const portees = LIAISONS.google.portees({ usage: "fichiers", dejaAccordees: [PORTEE_AGENDA] });
    const u = new URL(LIAISONS.google.adresse({ clientId: "c", retour: "https://node-os.fr/r", etat: "gagenda.x", defi: "d", portees, usage: "fichiers" }));
    assert.equal(u.searchParams.get("scope"), portees.join(" "));
    assert.equal(u.searchParams.get("access_type"), "offline");
    assert.equal(u.searchParams.get("include_granted_scopes"), "false");
    // Sans `portees`, c'est l'agenda seul : l'ancien appelant n'a pas changé.
    assert.equal(new URL(adresseDAutorisation({ clientId: "c", retour: "r", etat: "e", defi: "d" })).searchParams.get("scope"), porteesDemandees().join(" "));
  });

  test("⚠️  Google : la personne a décoché le Drive sur l'écran de Google — la liaison est refusée, pas enregistrée à moitié", async () => {
    const idToken = `x.${Buffer.from(JSON.stringify({ sub: "42", email: "c@atelier.fr" })).toString("base64url")}.y`;
    const appel = (scope: string) => async () => ({ statut: 200, corps: { access_token: "a", refresh_token: "r", expires_in: 3600, scope, id_token: idToken } });
    const o = { clientId: "c", clientSecret: "s", code: "k", retour: "r", verificateur: "v" };

    await assert.rejects(echangerCode(o, appel(`openid ${PORTEE_AGENDA}`), "durable", "fichiers"), (e) => e instanceof RefusDeJeton && e.code === "fichiers_refuses" && e.nature === "accord");
    // Et l'agenda décoché en reliant pour l'agenda : comme avant.
    await assert.rejects(echangerCode(o, appel(`openid ${PORTEE_FICHIERS}`), "durable"), (e) => e instanceof RefusDeJeton && e.code === "agenda_refuse");
    // Le Drive accordé sans l'agenda : la liaison vaut pour le rangement.
    const { jetons } = await echangerCode(o, appel(`openid ${PORTEE_FICHIERS}`), "durable", "fichiers");
    assert.deepEqual(jetons.portees, ["openid", PORTEE_FICHIERS]);
  });

  test("Microsoft : le dossier de l'application et lui seul, et l'agenda déjà accordé avec", () => {
    const fichiers = CAPACITES.find((c) => c.id === "fichiers")!;
    assert.deepEqual(fichiers.portees, ["Files.ReadWrite.AppFolder"]);
    assert.equal(fichiers.reglage, "MICROSOFT365_FICHIERS_ESPACES");
    assert.notEqual(fichiers.ponctuelle, true);

    const seule = porteesMicrosoft("fichiers");
    assert.ok(seule.includes("https://graph.microsoft.com/Files.ReadWrite.AppFolder") && seule.includes("offline_access"));
    for (const autre of ["Calendars.ReadWrite", "Mail.Send", "Contacts.Read", "Files.ReadWrite ", "Files.ReadWrite.All", "Files.Read "]) {
      assert.ok(!`${seule.join(" ")} `.includes(`${autre.trim()} `) || autre.trim() === "Files.ReadWrite.AppFolder", autre);
    }
    const avecAgenda = porteesMicrosoft("fichiers", ["Calendars.ReadWrite"]);
    assert.ok(avecAgenda.includes("https://graph.microsoft.com/Calendars.ReadWrite"));
    assert.ok(!avecAgenda.some((p) => p.endsWith("Mail.Send")));
    // Relier son agenda ne demande pas les fichiers, sauf s'ils étaient accordés.
    assert.ok(!porteesMicrosoft("agenda").some((p) => p.includes("Files.")));
    assert.ok(porteesMicrosoft("agenda", ["files.readwrite.appfolder"]).some((p) => p.endsWith("Files.ReadWrite.AppFolder")));
    // L'administrateur n'approuve les fichiers que si l'espace y a droit.
    assert.ok(!porteesDApprobation(["agenda"]).some((p) => p.includes("Files.")));
    assert.ok(porteesDApprobation(["agenda", "fichiers"]).some((p) => p.endsWith("Files.ReadWrite.AppFolder")));
  });

  test("« fichiers » est un usage de liaison, noté avec son état", () => {
    assert.deepEqual([...USAGES], ["agenda", "courrier", "contacts", "fichiers", "rendezvous", "reception", "dossiers"]);
  });
});

describe("Google Drive : ce qui part, et ce que veulent dire ses refus", () => {
  test("le jeton ne part que vers l'API de fichiers de Google", () => {
    assert.equal(adresseDriveSure("https://www.googleapis.com/drive/v3/files"), true);
    assert.equal(adresseDriveSure("https://www.googleapis.com/drive/v3/files/abc?fields=id"), true);
    assert.equal(adresseDriveSure("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart"), true);
    for (const autre of [
      "https://www.googleapis.com/calendar/v3/calendars",
      "https://www.googleapis.com/drive/v3/about",
      "https://www.googleapis.com/drive/v3/filesystem",
      "https://www.googleapis.com.exemple.fr/drive/v3/files",
      "https://user:mdp@www.googleapis.com/drive/v3/files",
      "http://www.googleapis.com/drive/v3/files",
      "pas une adresse",
    ]) {
      assert.equal(adresseDriveSure(autre), false, autre);
    }
  });

  test("une valeur de recherche ne peut pas sortir de ses apostrophes", () => {
    assert.equal(litteral("NØDE OS"), "'NØDE OS'");
    assert.equal(litteral("l'atelier"), "'l\\'atelier'");
    assert.equal(litteral("a\\' or name contains '"), "'a\\\\\\' or name contains \\''");
  });

  test("⚠️  le PDF arrive octet pour octet — et la description est lue par un lecteur indépendant", () => {
    const pdf = pdfDe("ACC-SINV-2026-00001", 4096);
    const corps = corpsEnParties({ name: "Ünïcode — é.pdf", parents: ["p"] }, pdf, "application/pdf", "nodeos-abc123");
    const lu = lireParties(corps, "multipart/related; boundary=nodeos-abc123");
    assert.ok(lu, "le corps n'est pas lisible par un lecteur indépendant");
    assert.deepEqual(lu.description, { name: "Ünïcode — é.pdf", parents: ["p"] });
    assert.equal(lu.type, "application/pdf");
    assert.deepEqual(Buffer.from(lu.octets), Buffer.from(pdf));
  });

  test("le dossier est créé une fois, et retrouvé après une nouvelle liaison", async () => {
    const f = fauxDrive();
    const d = driveGoogle("jeton-google", f.transport);
    const premiere = await d.racine(null);
    assert.equal(f.fichiers.get(premiere.id)?.name, NOM_DU_DOSSIER);
    assert.match(premiere.lien ?? "", /^https:\/\/drive\.google\.com\//);
    // La mémoire est perdue (nouvelle liaison) : pas de second dossier.
    const seconde = await d.racine(null);
    assert.equal(seconde.id, premiere.id);
    assert.equal([...f.fichiers.values()].filter((x) => x.name === NOM_DU_DOSSIER).length, 1);
    // Connu : une lecture, aucune création.
    f.journal.length = 0;
    assert.equal((await d.racine(premiere.id)).id, premiere.id);
    assert.deepEqual(f.journal, [`GET /drive/v3/files/${premiere.id}`]);
  });

  test("⚠️  un dossier à la corbeille est un dossier absent — on n'y dépose pas", async () => {
    const f = fauxDrive();
    const d = driveGoogle("jeton-google", f.transport);
    const { id } = await d.racine(null);
    f.fichiers.get(id)!.trashed = true;
    await assert.rejects(d.racine(id), DossierAbsent);
    f.fichiers.delete(id);
    await assert.rejects(d.racine(id), DossierAbsent);
  });

  test("un sous-dossier n'est pas créé deux fois, même si son nom porte une apostrophe", async () => {
    const f = fauxDrive();
    const d = driveGoogle("jeton-google", f.transport);
    const { id: racine } = await d.racine(null);
    const a = await d.dossier(racine, "Factures d'acompte");
    const b = await d.dossier(racine, "Factures d'acompte");
    assert.equal(a, b);
    assert.equal(f.cheminDe(a), `${NOM_DU_DOSSIER}/Factures d'acompte`);
  });

  test("un fichier déposé se retrouve par sa clé, pas par son nom", async () => {
    const f = fauxDrive();
    const d = driveGoogle("jeton-google", f.transport);
    const { id: racine } = await d.racine(null);
    const pdf = pdfDe("F-1");
    const id = await d.deposer({ parent: racine, nom: "F-1 - Dupont.pdf", octets: pdf, type: "application/pdf", cle: "cle-1" });
    assert.deepEqual(Buffer.from(f.fichiers.get(id)!.octets!), Buffer.from(pdf));
    assert.equal(f.fichiers.get(id)!.mimeType, "application/pdf");
    f.fichiers.get(id)!.name = "renommé par la personne.pdf";
    assert.equal(await d.retrouver({ parent: racine, nom: "F-1 - Dupont.pdf", cle: "cle-1" }), id);
    assert.equal(await d.retrouver({ parent: racine, nom: "F-1 - Dupont.pdf", cle: "cle-2" }), null);
  });

  test("les refus de Google, rangés par ce qu'ils obligent à faire", async () => {
    assert.equal(natureDrive(403, "userRateLimitExceeded"), "trop");
    assert.equal(natureDrive(403, "accessNotConfigured"), "requete");
    assert.equal(natureDrive(403, "insufficientPermissions"), "droit");
    assert.equal(natureDrive(403, "appNotAuthorizedToFile"), "absent");
    assert.equal(natureDrive(404, "notFound"), "absent");
    assert.equal(natureDrive(401, "UNAUTHENTICATED"), "jeton");
    assert.equal(natureDrive(503, ""), "panne");

    const f = fauxDrive();
    const d = driveGoogle("jeton-google", f.transport);
    const { id: racine } = await d.racine(null);
    const depot = () => d.deposer({ parent: racine, nom: "x.pdf", octets: pdfDe("x"), type: "application/pdf", cle: "k" });
    const nature = (n: string) => (e: unknown) => e instanceof ErreurDeFournisseur && e.nature === n;

    f.forcer(DRIVE_PLEIN);
    await assert.rejects(depot(), StockagePlein);
    f.forcer(DRIVE_API_NON_ACTIVEE);
    await assert.rejects(depot(), nature("requete"));
    f.forcer(DRIVE_TROP_VITE);
    await assert.rejects(depot(), nature("trop"));
    f.forcer(DRIVE_DROIT_RETIRE);
    await assert.rejects(depot(), nature("droit"));
    f.forcer(DRIVE_JETON_REFUSE);
    await assert.rejects(depot(), nature("jeton"));
    f.forcer(DRIVE_INTROUVABLE);
    await assert.rejects(depot(), nature("absent"));
    f.forcer({ statut: 0, corps: null, attendreS: null });
    await assert.rejects(depot(), nature("panne"));
    await assert.rejects(driveGoogle("mauvais-jeton", f.transport).racine(null), nature("jeton"));
  });
});

describe("OneDrive : le dossier de l'application, et lui seul", () => {
  const neuf = () => {
    const f = fauxOneDrive();
    return { f, d: oneDrive(clientGraph("jeton-microsoft", f.transport)) };
  };

  test("le dossier de l'application est demandé par son alias, jamais par la racine du OneDrive", async () => {
    const { f, d } = neuf();
    const racine = await d.racine(null);
    assert.match(racine.lien ?? "", /\/Apps\//);
    assert.deepEqual(f.journal, ["GET /me/drive/special/approot"]);
    assert.equal((await d.racine("un-identifiant-perime")).id, racine.id);
    // Aucun appel de ce module ne vise la racine du OneDrive de la personne.
    assert.doesNotMatch(source("lib/microsoft365/onedrive.ts").replace(/^\s*(\/\/|\*|\/\*).*$/gm, ""), /drive\/root/);
  });

  test("un compte sans OneDrive est dit tel quel", async () => {
    const f = fauxOneDrive({ sansOneDrive: true });
    await assert.rejects(oneDrive(clientGraph("jeton-microsoft", f.transport)).racine(null), SansStockage);
  });

  test("un sous-dossier : retrouvé s'il existe, créé sinon, et une course ne casse rien", async () => {
    const { f, d } = neuf();
    const { id: racine } = await d.racine(null);
    const a = await d.dossier(racine, "Factures");
    f.journal.length = 0;
    assert.equal(await d.dossier(racine, "Factures"), a);
    // Il existe : une lecture, et aucune tentative de le recréer.
    assert.deepEqual(f.journal, [`GET /me/drive/items/${racine}:/Factures`]);
    assert.equal(f.cheminDe(a), "Factures");
    // Une autre passe l'a créé entre la recherche et la création.
    const course = await (async () => {
      const autre = neuf();
      const r = await autre.d.racine(null);
      const deja = await autre.d.dossier(r.id, "Devis");
      autre.f.forcer(ONEDRIVE_INTROUVABLE, (appel) => appel.startsWith("GET /me/drive/items/") && appel.endsWith(":/Devis"));
      return { obtenu: await autre.d.dossier(r.id, "Devis"), deja, journal: autre.f.journal };
    })();
    assert.equal(course.obtenu, course.deja);
    assert.ok(course.journal.some((a2) => a2.startsWith("POST ")), "la création n'a pas été tentée");
    f.forcer(ONEDRIVE_EXISTE, (appel) => appel.startsWith("POST "));
    f.forcer(ONEDRIVE_INTROUVABLE, (appel) => appel.endsWith(":/Jamais"));
    f.forcer(ONEDRIVE_INTROUVABLE, (appel) => appel.endsWith(":/Jamais"));
    await assert.rejects(d.dossier(racine, "Jamais"), (e) => e instanceof ErreurDeFournisseur && e.nature === "conflit");
  });

  test("⚠️  déposer deux fois le même nom ne fait pas deux fichiers, et le PDF arrive octet pour octet", async () => {
    const { f, d } = neuf();
    const { id: racine } = await d.racine(null);
    const dossier = await d.dossier(racine, "Factures");
    const pdf = pdfDe("F-1", 2048);
    const nom = "F-1 - Société d'Étanchéité & Fils (Nord) #2.pdf";
    const a = await d.deposer({ parent: dossier, nom, octets: pdf, type: "application/pdf", cle: "k1" });
    const b = await d.deposer({ parent: dossier, nom, octets: pdf, type: "application/pdf", cle: "k2" });
    assert.equal(a, b);
    assert.equal(f.fichiers().length, 1);
    assert.equal(f.fichiers()[0].name, nom);
    assert.equal(f.fichiers()[0].type, "application/pdf");
    assert.deepEqual(Buffer.from(f.fichiers()[0].octets!), Buffer.from(pdf));
    assert.equal(await d.retrouver({ parent: dossier, nom, cle: "peu importe" }), a);
    assert.equal(await d.retrouver({ parent: dossier, nom: "autre.pdf", cle: "k1" }), null);
  });

  test("un OneDrive plein, un accès retiré", async () => {
    const { f, d } = neuf();
    const { id: racine } = await d.racine(null);
    const depot = () => d.deposer({ parent: racine, nom: "x.pdf", octets: pdfDe("x"), type: "application/pdf", cle: "k" });
    f.forcer(ONEDRIVE_PLEIN);
    await assert.rejects(depot(), StockagePlein);
    f.forcer(ONEDRIVE_ACCES_REFUSE);
    await assert.rejects(depot(), (e) => e instanceof ErreurDeFournisseur && e.nature === "droit");
    f.forcer(ONEDRIVE_INTROUVABLE);
    await assert.rejects(depot(), (e) => e instanceof ErreurDeFournisseur && e.nature === "absent");
  });
});

for (const fournisseur of FOURNISSEURS_ESSAYES) {
  describe(`la passe du rangement — ${NOM_ESSAYE[fournisseur]}`, () => {
    test("ce qui est validé est déposé, à sa place, sous son nom — puis plus rien à faire", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-14 10:00:00.000001"), facture(2, "2026-03-15 09:00:00.000001", "Atelier du Nord"));
      b.frappe.documents.devis.push({ nom: "SAL-QTN-2025-00009", tiers: "Martin & Fils", date: "2025-12-30", modifie: "2026-01-04 08:00:00.000001" });

      const bilan = await b.passe();
      assert.deepEqual({ ...bilan }, { ranges: 3, retrouves: 0, refuses: 0, reste: false, ecartees: [] });
      assert.deepEqual(b.deposes(), [
        "Devis/2025/SAL-QTN-2025-00009 - Martin & Fils.pdf",
        "Factures/2026/ACC-SINV-2026-00001 - Dupont Charpente.pdf",
        "Factures/2026/ACC-SINV-2026-00002 - Atelier du Nord.pdf",
      ]);
      assert.deepEqual(Buffer.from(b.octetsDe("Factures/2026/ACC-SINV-2026-00001 - Dupont Charpente.pdf")!), Buffer.from(pdfDe("ACC-SINV-2026-00001")));
      assert.deepEqual(b.m.etat.curseurs, { factures: "2026-03-15 09:00:00.000001", devis: "2026-01-04 08:00:00.000001" });
      assert.ok(b.m.etat.racine, "le dossier n'est pas gardé");
      assert.ok(b.m.etat.lien, "l'adresse du dossier n'est pas gardée");

      // La passe suivante ne redemande aucun PDF et ne dépose rien.
      b.frappe.appels.pdf.length = 0;
      const suivante = await b.passe();
      assert.deepEqual({ ...suivante }, { ranges: 0, retrouves: 0, refuses: 0, reste: false, ecartees: [] });
      assert.deepEqual(b.frappe.appels.pdf, []);
      assert.equal(b.deposes().length, 3);
    });

    test("le départ vaut tant qu'une nature n'a pas de curseur — et le curseur ensuite", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2025-12-31 23:59:59.000000"), facture(2, "2026-01-01 00:00:00.000000"));
      await b.passe();
      assert.deepEqual(b.deposes(), ["Factures/2026/ACC-SINV-2026-00002 - Dupont Charpente.pdf"]);
      assert.ok(b.frappe.appels.lister.includes("factures 2026-01-01 00:00:00 p0"));
      b.frappe.appels.lister.length = 0;
      await b.passe();
      assert.ok(b.frappe.appels.lister.includes("factures 2026-01-01 00:00:00.000000 p0"));
    });

    test("⚠️  une facture réglée après coup change : elle est relue, et n'est PAS déposée deux fois", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-14 10:00:00.000001"));
      await b.passe();
      b.frappe.documents.factures[0].modifie = "2026-04-02 16:30:00.000001";
      const bilan = await b.passe();
      assert.equal(bilan.ranges, 0);
      assert.equal(b.deposes().length, 1);
      assert.equal(b.m.etat.curseurs.factures, "2026-04-02 16:30:00.000001");
    });

    test("une passe ne traite que son budget, dit qu'il en reste, et la suivante continue sans rien redéposer", async () => {
      const b = banc(fournisseur);
      for (let i = 1; i <= 7; i++) b.frappe.documents.factures.push(facture(i, `2026-03-${String(i).padStart(2, "0")} 10:00:00.000001`));
      const un = await b.passe(3, ["factures"]);
      assert.deepEqual([un.ranges, un.reste], [3, true]);
      const deux = await b.passe(3, ["factures"]);
      assert.deepEqual([deux.ranges, deux.reste], [3, true]);
      const trois = await b.passe(3, ["factures"]);
      assert.deepEqual([trois.ranges, trois.reste], [1, false]);
      assert.equal(b.deposes().length, 7);
      assert.equal(new Set(b.deposes()).size, 7);
    });

    test("plus d'une page de documents validés dans la même seconde : tous sont rangés, une fois", async () => {
      const b = banc(fournisseur);
      for (let i = 1; i <= TAILLE_DE_PAGE + 7; i++) b.frappe.documents.factures.push(facture(i, "2026-02-01 12:00:00.000000"));
      let total = 0;
      for (let tour = 0; tour < 12; tour++) total += (await b.passe(12, ["factures"])).ranges;
      assert.equal(total, TAILLE_DE_PAGE + 7);
      assert.equal(new Set(b.deposes()).size, TAILLE_DE_PAGE + 7);
    });

    test("⚠️  une coupure entre le dépôt et sa note : la passe suivante retrouve le fichier, sans en faire un second", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-14 10:00:00.000001"), facture(2, "2026-03-15 10:00:00.000001"));
      b.m.pannes.confirmer = 1;
      await assert.rejects(b.passe(12, ["factures"]), /base injoignable/);
      assert.equal(b.deposes().length, 1, "le fichier était parti avant la coupure");
      assert.equal(b.m.lignes.get("factures\u0000ACC-SINV-2026-00001")?.fichier, null);
      // Le curseur a avancé jusqu'au document préparé : il est SUIVI par sa ligne.
      assert.equal(b.m.etat.curseurs.factures, "2026-03-14 10:00:00.000001");

      b.frappe.appels.pdf.length = 0;
      const reprise = await b.passe(12, ["factures"]);
      assert.deepEqual([reprise.retrouves, reprise.ranges], [1, 1]);
      assert.deepEqual(b.deposes(), ["Factures/2026/ACC-SINV-2026-00001 - Dupont Charpente.pdf", "Factures/2026/ACC-SINV-2026-00002 - Dupont Charpente.pdf"]);
      // Le PDF du premier n'a pas été redemandé à Frappe : il était déjà déposé.
      assert.deepEqual(b.frappe.appels.pdf, ["ACC-SINV-2026-00002"]);
      assert.ok(b.m.lignes.get("factures\u0000ACC-SINV-2026-00001")?.fichier);
    });

    test("un document dont le PDF ne sort pas ne bloque pas les suivants, et il est réessayé", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"), facture(2, "2026-03-02 10:00:00.000001"), facture(3, "2026-03-03 10:00:00.000001"));
      b.frappe.refus.set("ACC-SINV-2026-00002", "pdf_refuse");
      const un = await b.passe(12, ["factures"]);
      assert.deepEqual([un.ranges, un.refuses], [2, 1]);
      assert.equal(b.m.etat.curseurs.factures, "2026-03-03 10:00:00.000001", "le curseur est resté derrière le document refusé");
      assert.equal(b.m.lignes.get("factures\u0000ACC-SINV-2026-00002")?.erreur, "pdf_refuse");

      // Le PDF sort de nouveau : la passe suivante le range.
      b.frappe.refus.clear();
      const deux = await b.passe(12, ["factures"]);
      assert.deepEqual([deux.ranges, deux.refuses], [1, 0]);
      assert.equal(b.deposes().length, 3);
    });

    test("⚠️  trois essais d'affilée, puis un par jour, dix en tout — jamais une boucle", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
      b.frappe.refus.set("ACC-SINV-2026-00001", "pdf_illisible");
      const essais = () => b.m.lignes.get("factures\u0000ACC-SINV-2026-00001")!.essais;
      const CINQ_MINUTES = 5 * 60_000;

      for (let i = 0; i < 8; i++) {
        await b.passe(12, ["factures"]);
        b.horloge.ms += CINQ_MINUTES;
      }
      assert.equal(essais(), ESSAIS_DE_SUITE, "au-delà de trois, les passes rapprochées ne réessaient plus");

      b.horloge.ms += 24 * 3600_000;
      await b.passe(12, ["factures"]);
      await b.passe(12, ["factures"]);
      assert.equal(essais(), ESSAIS_DE_SUITE + 1, "un essai par jour, pas un par passe");

      for (let jour = 0; jour < 30; jour++) {
        b.horloge.ms += 25 * 3600_000;
        await b.passe(12, ["factures"]);
      }
      assert.equal(essais(), ESSAIS_MAX);
      assert.equal(b.deposes().length, 0);
    });

    test("un document trop lourd n'est pas réessayé : il le sera encore demain", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"), facture(2, "2026-03-02 10:00:00.000001"));
      b.frappe.lourds.add("ACC-SINV-2026-00001");
      const bilan = await b.passe(12, ["factures"]);
      assert.deepEqual([bilan.ranges, bilan.refuses], [1, 1]);
      const l = b.m.lignes.get("factures\u0000ACC-SINV-2026-00001")!;
      assert.deepEqual([l.essais, l.erreur], [ESSAIS_MAX, "trop_lourd"]);
      b.horloge.ms += 48 * 3600_000;
      b.frappe.appels.pdf.length = 0;
      await b.passe(12, ["factures"]);
      assert.deepEqual(b.frappe.appels.pdf, []);
    });

    test("les reprises ne prennent pas tout le budget aux nouveaux documents", async () => {
      const b = banc(fournisseur);
      for (let i = 1; i <= 6; i++) b.frappe.documents.factures.push(facture(i, `2026-03-0${i} 10:00:00.000001`));
      for (let i = 1; i <= 6; i++) b.frappe.refus.set(`ACC-SINV-2026-0000${i}`, "pdf_refuse");
      await b.passe(6, ["factures"]);
      b.frappe.documents.factures.push(facture(7, "2026-03-07 10:00:00.000001"), facture(8, "2026-03-08 10:00:00.000001"));
      const bilan = await b.passe(6, ["factures"]);
      assert.equal(bilan.ranges, 2, "les deux nouveaux documents ont attendu derrière six reprises");
      assert.equal(bilan.refuses, 3);
    });

    test("Frappe refuse la lecture d'un type de document : il est écarté, l'autre est rangé", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
      b.frappe.documents.devis.push({ nom: "SAL-QTN-2026-00001", tiers: "Martin", date: "2026-02-01", modifie: "2026-02-01 10:00:00.000001" });
      b.frappe.natureRefusee.add("devis");
      const bilan = await b.passe();
      assert.deepEqual([bilan.ranges, bilan.ecartees], [1, ["devis"]]);
      assert.equal(b.m.etat.curseurs.devis, undefined);
    });

    test("⚠️  Frappe ne répond pas : la passe s'arrête, et rien n'est compté contre aucun document", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"), facture(2, "2026-03-02 10:00:00.000001"));
      b.frappe.refus.set("ACC-SINV-2026-00002", "indisponible");
      await assert.rejects(b.passe(12, ["factures"]), LectureIndisponible);
      assert.equal(b.deposes().length, 1);
      assert.equal(b.m.lignes.get("factures\u0000ACC-SINV-2026-00002")?.essais, 0);

      b.frappe.panne(true);
      await assert.rejects(b.passe(12, ["factures"]), LectureIndisponible);
      b.frappe.panne(false);
      b.frappe.refus.clear();
      const bilan = await b.passe(12, ["factures"]);
      assert.equal(bilan.ranges, 1);
      assert.equal(b.deposes().length, 2);
    });

    test("un refus du stockage arrête la passe sans rien compter contre le document, et remonte tel quel", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
      await b.passe(12, ["factures"]);
      b.frappe.documents.factures.push(facture(2, "2026-03-02 10:00:00.000001"));
      if (fournisseur === "google") b.drive.forcer(DRIVE_PLEIN, (a) => a.startsWith("POST /upload"));
      else b.od.forcer(ONEDRIVE_PLEIN, (a) => a.startsWith("PUT "));
      await assert.rejects(b.passe(12, ["factures"]), StockagePlein);
      assert.equal(b.m.lignes.get("factures\u0000ACC-SINV-2026-00002")?.essais, 0);
      // De la place a été faite : la passe suivante le dépose.
      assert.equal((await b.passe(12, ["factures"])).ranges, 1);
      assert.equal(b.deposes().length, 2);
    });

    test("une nature que le code ne connaît plus est ignorée, sans arrêter les autres", async () => {
      const b = banc(fournisseur);
      b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
      const bilan = await b.passe(12, ["salaires" as NatureId, "factures"]);
      assert.equal(bilan.ranges, 1);
    });
  });
}

describe("la passe du rangement — ce qui diffère d'un stockage à l'autre", () => {
  test("Google : un sous-dossier supprimé par la personne est recréé, et le document y est rangé", async () => {
    const b = banc("google");
    b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
    await b.passe(12, ["factures"]);
    // La personne supprime « Factures/2026 » (définitivement).
    const annee = b.m.etat.dossiers["Factures/2026"];
    for (const [id, f] of b.drive.fichiers) if (id === annee || f.parents.includes(annee)) b.drive.fichiers.delete(id);
    b.frappe.documents.factures.push(facture(2, "2026-03-02 10:00:00.000001"));
    const bilan = await b.passe(12, ["factures"]);
    assert.equal(bilan.ranges, 1);
    assert.deepEqual(b.deposes(), ["Factures/2026/ACC-SINV-2026-00002 - Dupont Charpente.pdf"]);
    assert.notEqual(b.m.etat.dossiers["Factures/2026"], annee);
  });

  test("⚠️  Google : le dossier de NØDE OS à la corbeille arrête la passe AVANT tout dépôt", async () => {
    const b = banc("google");
    b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
    await b.passe(12, ["factures"]);
    b.drive.fichiers.get(b.m.etat.racine!)!.trashed = true;
    b.frappe.documents.factures.push(facture(2, "2026-03-02 10:00:00.000001"));
    b.frappe.appels.pdf.length = 0;
    await assert.rejects(b.passe(12, ["factures"]), DossierAbsent);
    assert.deepEqual(b.frappe.appels.pdf, [], "un PDF a été demandé alors que le dossier n'existe plus");
    assert.equal(b.m.lignes.has("factures\u0000ACC-SINV-2026-00002"), false);
  });

  test("Google : le dossier disparaît PENDANT la passe — elle le dit, plutôt que de boucler", async () => {
    const b = banc("google");
    b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
    // Tout dépôt répond « introuvable », quoi qu'on recrée.
    b.drive.forcer(DRIVE_INTROUVABLE, (a) => a.startsWith("POST /upload"));
    b.drive.forcer(DRIVE_INTROUVABLE, (a) => a.startsWith("POST /upload"));
    await assert.rejects(b.passe(12, ["factures"]), DossierAbsent);
  });

  test("Microsoft : le dossier de l'application supprimé est recréé par Microsoft, et le rangement continue", async () => {
    const b = banc("microsoft");
    b.frappe.documents.factures.push(facture(1, "2026-03-01 10:00:00.000001"));
    await b.passe(12, ["factures"]);
    b.od.elements.clear();
    b.frappe.documents.factures.push(facture(2, "2026-03-02 10:00:00.000001"));
    const bilan = await b.passe(12, ["factures"]);
    assert.equal(bilan.ranges, 1);
    assert.deepEqual(b.deposes(), ["Factures/2026/ACC-SINV-2026-00002 - Dupont Charpente.pdf"]);
  });

});

describe("la phrase qui sert de preuve", () => {
  const b = (o: Partial<{ ranges: number; retrouves: number; refuses: number; reste: boolean }>) => ({ ranges: 0, retrouves: 0, refuses: 0, reste: false, ecartees: [], ...o });
  test("elle dit ce que la passe a fait, et ce que contient le dossier", () => {
    assert.equal(phraseDuBilan(b({}), 0), "rien de nouveau à ranger. 0 document dans votre dossier.");
    assert.equal(phraseDuBilan(b({ ranges: 1 }), 1), "1 document déposé. 1 document dans votre dossier.");
    assert.equal(phraseDuBilan(b({ ranges: 2, retrouves: 1 }), 128), "3 documents déposés. 128 documents dans votre dossier.");
    assert.equal(phraseDuBilan(b({ ranges: 12, reste: true }), 12), "12 documents déposés — la suite dans quelques minutes. 12 documents dans votre dossier.");
    assert.equal(phraseDuBilan(b({ refuses: 1 }), 4), "1 qui n'a pas pu l'être. 4 documents dans votre dossier.");
    assert.equal(phraseDuBilan(b({ ranges: 2, refuses: 2 }), 6), "2 documents déposés, 2 qui n'ont pas pu l'être. 6 documents dans votre dossier.");
  });
});

describe("ce que le rangement lit chez Frappe", () => {
  const ligne = { name: "ACC-SINV-2026-00001", customer_name: " Dupont ", posting_date: "2026-03-14", modified: "2026-03-14 10:00:00.000001" };

  test("seulement le validé, du plus ancien au plus récent, page par page", async () => {
    const demandes: Array<{ doctype: string; params: Record<string, unknown> }> = [];
    const l = lecteurDeDocuments(async (doctype, params) => {
      demandes.push({ doctype, params });
      return [ligne];
    }, async () => pdfDe("x"));
    const lus = await l.lister(NATURES[0], "2026-01-01 00:00:00", 2);
    assert.deepEqual(lus, [{ nom: "ACC-SINV-2026-00001", tiers: "Dupont", date: "2026-03-14", modifie: "2026-03-14 10:00:00.000001" }]);
    assert.equal(demandes[0].doctype, "Sales Invoice");
    assert.deepEqual(demandes[0].params.filters, [
      ["docstatus", "=", 1],
      ["modified", ">=", "2026-01-01 00:00:00"],
    ]);
    assert.equal(demandes[0].params.orderBy, "modified asc, name asc");
    assert.deepEqual([demandes[0].params.limit, demandes[0].params.offset], [TAILLE_DE_PAGE, 2 * TAILLE_DE_PAGE]);
    assert.deepEqual(demandes[0].params.fields, ["name", "customer_name", "posting_date", "modified"]);

    await l.lister(NATURES[1], "2026-01-01 00:00:00", 0);
    assert.equal(demandes[1].doctype, "Quotation");
    assert.deepEqual(demandes[1].params.fields, ["name", "customer_name", "transaction_date", "modified"]);
  });

  test("une ligne sans numéro ou sans date de modification n'est pas devinée", async () => {
    const l = lecteurDeDocuments(async () => [ligne, { ...ligne, name: "" }, { ...ligne, name: "X", modified: "" }], async () => pdfDe("x"));
    assert.equal((await l.lister(NATURES[0], "2026-01-01 00:00:00", 0)).length, 1);
  });

  test("⚠️  les trois refus de Frappe ne s'arrêtent pas au même endroit", async () => {
    const lister = (err: unknown) => lecteurDeDocuments(async () => Promise.reject(err), async () => pdfDe("x")).lister(NATURES[0], "x", 0);
    await assert.rejects(lister(new FrappeWriteError("refus", 403, false)), LectureRefusee);
    await assert.rejects(lister(new FrappeWriteError("Frappe injoignable.", 0, true)), LectureIndisponible);
    await assert.rejects(lister(new FrappeWriteError("panne", 502, true)), LectureIndisponible);
    // Tout le reste (clé refusée, requête mal formée) est chez nous : il remonte tel quel.
    await assert.rejects(lister(new FrappeWriteError("clé", 401, false)), FrappeWriteError);

    const pdf = (err: unknown) => lecteurDeDocuments(async () => [], async () => Promise.reject(err)).pdf(NATURES[0], "F-1");
    const motif = (m: string) => (e: unknown) => e instanceof DocumentRefuse && e.motif === m;
    await assert.rejects(pdf(new PdfIllisible()), motif("pdf_illisible"));
    await assert.rejects(pdf(new FrappeWriteError("x", 404, false)), motif("introuvable"));
    await assert.rejects(pdf(new FrappeWriteError("x", 403, false)), motif("pdf_refuse"));
    await assert.rejects(pdf(new FrappeWriteError("x", 417, false)), motif("pdf_refuse"));
    await assert.rejects(pdf(new FrappeWriteError("Frappe injoignable.", 0, true)), LectureIndisponible);
    await assert.rejects(pdf(new FrappeWriteError("x", 503, true)), LectureIndisponible);
  });
});

describe("⚠️  les devis, que le compte de service ne lit pas d'origine", () => {
  test("la règle de lecture est posée AVANT de lister, par le vrai lecteur", () => {
    const lecture = source("lib/rangement/lecture.ts");
    const reel = lecture.slice(lecture.indexOf("export const lecteurReel"));
    const regle = reel.indexOf("await assurerEnvoiDesDocuments(cible, doctype);");
    const liste = reel.indexOf("return listDocsOnTarget<LigneFrappe>(cible, doctype, params);");
    assert.ok(regle > 0 && liste > 0 && regle < liste, "la liste des devis partirait avant que le compte de service ait le droit de les lire");
  });

  test("cette règle couvre bien les devis, et donne de quoi lire ET imprimer", () => {
    const droits = source("lib/mail/droit-ecriture.ts");
    assert.match(droits, /export const DOCUMENTS_A_OUVRIR: readonly string\[\] = \["Quotation"\];/);
    assert.match(droits, /const DROITS_D_ENVOI = \["read", "print", "email"\] as const;/);
    // Le doctype des devis du rangement est bien celui que la règle ouvre.
    assert.equal(NATURES.find((n) => n.id === "devis")?.doctype, "Quotation");
  });
});

describe("le rangement est à l'entreprise, réglé par le Dirigeant, fermé par défaut", () => {
  test("les routes du rangement sont réservées au Dirigeant", () => {
    for (const route of ["app/api/rangement/route.ts", "app/api/rangement/[fournisseur]/relier/route.ts"]) {
      const s = source(route);
      assert.match(s, /const garde = await requireManager\(\);\n {2}if \(!garde\.ok\) return garde\.response;/, route);
      assert.doesNotMatch(s, /requireSession\(/, route);
    }
  });

  test("⚠️  le compte chez qui l'on range vient de la session, jamais du navigateur", () => {
    const route = source("app/api/rangement/route.ts");
    assert.match(route, /userId: session\.userId,/);
    assert.doesNotMatch(route, /corps\.(userId|compte|compteId|user_id)/);
    assert.match(source("lib/rangement/depot.ts"), /SELECT id FROM comptes_relies WHERE user_id = \$1 AND fournisseur = \$2 AND rompue_le IS NULL/);
  });

  test("⚠️  l'usage « fichiers » arrive jusqu'à l'échange du code : c'est le Drive qui est exigé, pas l'agenda", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    // Le retour dit à l'échange pour quoi la liaison a été demandée…
    assert.match(retour, /ponctuel: usage === "contacts",\n {6}usage,\n {6}personnel,\n {4}\}\);/);
    // …et chez Google, c'est cet usage qui choisit l'autorisation exigée.
    assert.match(
      source("lib/comptes-relies/liaisons.ts"),
      /echanger: \(o\) => google\.echangerCode\(o, undefined, o\.ponctuel \? "ponctuel" : "durable", google\.usageDurable\(o\.usage\)\),/,
    );
    // « fichiers » reste « fichiers » ; tout ce qui n'est pas un usage durable retombe sur l'agenda.
    assert.equal(usageDurable("fichiers"), "fichiers");
    assert.equal(usageDurable("agenda"), "agenda");
    assert.equal(usageDurable(undefined), "agenda");
    assert.equal(usageDurable("contacts"), "agenda");
  });

  test("qui revient d'avoir relié son stockage revient sur le rangement — l'adresse le dit, et la page la lit", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    assert.match(retour, /usage === "fichiers"\s*\?[\s\S]{0,300}?tenantUrl\(site, `\/ia\/connecteurs\?\$\{fournisseur\}=\$\{issue\}&pour=documents`\)/);
    const page = source("app/(shell)/ia/connecteurs/page.tsx");
    assert.match(page, /pour=\{pour === "documents" \|\| pour === "rendezvous" \|\| pour === "dossiers" \? pour : undefined\}/);
    assert.match(page, /rangement=\{rangement\}/);
  });

  test("le retour d'une liaison « fichiers » ne met RIEN en service, et refait le contrôle du Dirigeant", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    const bloc = retour.slice(retour.indexOf('if (usage === "fichiers") {'), retour.indexOf("// ── Relier, c'est demander ses échéances"));
    assert.match(bloc, /return vers\(fichiersAccordes\(fournisseur, jetons\.portees\) \? "relie" : "accord_requis"\);/);
    assert.doesNotMatch(bloc, /activer|passeDu/);
    // Le bloc vient AVANT la mise en service de l'agenda : relier son Drive ne remplit pas son agenda.
    assert.ok(retour.indexOf('if (usage === "fichiers") {') < retour.indexOf("await activerMiroir("));
    assert.match(retour, /return rows\.length > 0 && \(usage !== "fichiers" \|\| rows\[0\]\.role === "manager"\);/);
    assert.match(retour, /if \(usage === "fichiers"\) return rangementOuvertA\(fournisseur, tenantId\);/);
  });

  test("la passe lancée par un clic est bornée : la personne n'attend pas douze PDF", () => {
    const service = source("lib/rangement/service.ts");
    const budgets = { fond: Number(service.match(/export const BUDGET = (\d+);/)?.[1]), ecran: Number(service.match(/export const BUDGET_A_L_ECRAN = (\d+);/)?.[1]) };
    assert.ok(budgets.ecran >= 1 && budgets.ecran <= 5 && budgets.ecran < budgets.fond, JSON.stringify(budgets));
    const route = source("app/api/rangement/route.ts");
    const passes = [...route.matchAll(/await passeDuRangement\(([^;]*)\);/g)].map((m) => m[1]);
    assert.equal(passes.length, 2);
    for (const p of passes) assert.match(p, /budget: BUDGET_A_L_ECRAN \}$/, p);
    // La passe de fond, elle, garde le sien.
    assert.match(service, /passeDuRangement\(tenantId\),/);
  });

  test("la passe de fond ne rend aucune donnée d'un client", () => {
    const route = source("app/api/internal/rangements/route.ts");
    assert.match(route, /const refus = enforceInternalToken\(request\);\n {2}if \(refus\) return refus;/);
    const reponses = [...route.matchAll(/NextResponse\.json\((\{[^)]*\})/g)].map((m) => m[1]);
    assert.ok(reponses.length >= 3);
    for (const r of reponses) assert.doesNotMatch(r, /compte|document|lien|tenant/i, r);
  });

  test("un salarié ne reçoit rien du rangement de l'entreprise", () => {
    const etat = source("lib/rangement/etat.ts");
    assert.match(etat, /if \(!session\.isManager\) return \{ \.\.\.SANS_RANGEMENT, fournisseurs \};/);
    assert.ok(etat.indexOf("if (!session.isManager)") < etat.indexOf("rangementDe(session.tenantId)"));
  });

  test("⚠️  à chaque passe : la personne chez qui l'on range est-elle toujours Dirigeant ?", () => {
    const service = source("lib/rangement/service.ts");
    assert.ok(service.indexOf("if (!r.estDirigeant) return await arreter(MOTIFS.dirigeant);") > 0);
    assert.ok(service.indexOf("if (!r.estDirigeant)") < service.indexOf("await jetonValide("));
  });

  test("un réglage par fournisseur, à part de l'agenda : l'un n'ouvre pas l'autre", () => {
    const ouverture = source("lib/rangement/ouverture.ts");
    assert.match(ouverture, /espaceOuvert\(tenantId, process\.env\.GOOGLE_DRIVE_ESPACES\)/);
    assert.match(ouverture, /usageOuvert\("fichiers", tenantId\)/);
    assert.doesNotMatch(ouverture, /GOOGLE_AGENDA_ESPACES|liaisonOuverteA/);
  });

  test("le rangement ne lit ni ne supprime aucun fichier chez la personne", () => {
    for (const fichier of ["lib/google-drive/drive.ts", "lib/microsoft365/onedrive.ts"]) {
      const code = source(fichier).replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
      assert.doesNotMatch(code, /"DELETE"|"PATCH"|alt=media|\/content"\)|\$value/, fichier);
    }
  });
});


// ═════════════════════════════════════════════════════════════════════════════
// L'écran
// ═════════════════════════════════════════════════════════════════════════════

const DEPOT = path.resolve(import.meta.dirname, "..", "..");
const lire = (relatif: string) => readFileSync(path.join(DEPOT, relatif), "utf8");

const rangement = (o: Partial<Rangement & { aMoi: boolean }> = {}): Rangement & { aMoi: boolean } => ({
  fournisseur: "google",
  compte: "marie@atelier.fr",
  userId: "u",
  parQui: "Marie Durand",
  aMoi: true,
  actif: true,
  natures: ["factures", "devis"],
  lien: "https://drive.google.com/drive/folders/x",
  arretMotif: null,
  rompue: false,
  creeLe: "2026-10-01T08:00:00.000Z",
  dernierePasseLe: "2026-10-07T16:02:00.000Z",
  dernierSuccesLe: "2026-10-07T16:02:00.000Z",
  dernierDetail: "2 documents déposés. 128 documents dans votre dossier.",
  echecsDeSuite: 0,
  ranges: 128,
  abandonnes: [],
  ...o,
});
const etatR = (o: Partial<EtatDuRangement> = {}): EtatDuRangement => ({ fournisseurs: ["google"], comptes: {}, rangement: null, enEssai: [], approuveLe: null, lienDApprobation: null, ...o });

describe("la tuile « Vos documents »", () => {
  test("rien de relié : elle le dit, sans couleur ; le stockage relié : il reste à régler", () => {
    assert.deepEqual(etatDuRangementBranche(etatR(), true), { ton: "neutre", libelle: "À brancher" });
    assert.deepEqual(etatDuRangementBranche(etatR({ comptes: { google: { compte: "m@a.fr", accorde: true, rompue: false, seulementIci: false } } }), true), { ton: "info", libelle: "À régler" });
    // Relié pour son agenda seulement, ou liaison rompue : rien n'est prêt.
    assert.equal(etatDuRangementBranche(etatR({ comptes: { google: { compte: "m@a.fr", accorde: false, rompue: false, seulementIci: false } } }), true).libelle, "À brancher");
    assert.equal(etatDuRangementBranche(etatR({ comptes: { google: { compte: "m@a.fr", accorde: true, rompue: true, seulementIci: false } } }), true).libelle, "À brancher");
  });

  test("⚠️  verte seulement si une passe a ABOUTI", () => {
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement() }), true), { ton: "ok", libelle: "Branché" });
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement({ dernierSuccesLe: null, dernierePasseLe: null }) }), true), { ton: "info", libelle: "En cours" });
  });

  test("ce qui demande un geste passe devant ce qui va bien", () => {
    const aVerifier = { ton: "attention", libelle: "À vérifier" };
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement({ rompue: true }) }), true), aVerifier);
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement({ actif: false, arretMotif: "Votre Google Drive est plein." }) }), true), aVerifier);
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement({ echecsDeSuite: 2 }) }), true), aVerifier);
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement({ abandonnes: ["ACC-SINV-2026-00018"] }) }), true), aVerifier);
    // En pause sur décision du Dirigeant : rien ne va mal.
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement({ actif: false }) }), true), { ton: "neutre", libelle: "En pause" });
    // Les anciens échecs d'un rangement en pause ne le rendent pas « à vérifier ».
    assert.equal(etatDuRangementBranche(etatR({ rangement: rangement({ actif: false, echecsDeSuite: 3 }) }), true).libelle, "En pause");
  });

  test("un salarié lit « Dirigeant », quoi qu'il en soit du rangement", () => {
    assert.deepEqual(etatDuRangementBranche(etatR(), false), { ton: "verrou", libelle: "Dirigeant" });
    assert.deepEqual(etatDuRangementBranche(etatR({ rangement: rangement() }), false), { ton: "verrou", libelle: "Dirigeant" });
  });

  test("chaque mot tient dans une tuile de téléphone", () => {
    for (const libelle of ["À brancher", "À régler", "À vérifier", "En pause", "Branché", "En cours", "Dirigeant"]) assert.ok(libelle.length <= 15, libelle);
  });

  const AGENDA = { abonnement: null, liens: null, ouvertes: [] };
  const COMPTE_FERME = (fournisseur: "microsoft" | "google") => ({ fournisseur, ouvert: false, compte: null, agendaAccorde: false, miroir: null, enEssai: false, approuveLe: null, lienDApprobation: null });
  const COMPTES = { microsoft: COMPTE_FERME("microsoft"), google: COMPTE_FERME("google") };

  test("fermé à l'espace : pas de tuile ; ouvert : la dernière, après ce qui est à chacun", () => {
    const base = { agenda: AGENDA, comptes: COMPTES, canaux: [], estDirigeant: true };
    assert.deepEqual(branchements(base).map((t) => t.cle), ["agenda", "salons", "automatisations"]);
    assert.deepEqual(branchements({ ...base, rangement: etatR({ fournisseurs: [] }) }).map((t) => t.cle), ["agenda", "salons", "automatisations"]);
    assert.deepEqual(branchements({ ...base, rangement: etatR() }).map((t) => t.cle), ["agenda", "salons", "automatisations", "documents"]);
  });

  test("qui revient d'avoir relié son stockage arrive sur le rangement, pas sur l'agenda", () => {
    assert.equal(panneauInitial({ retours: { google: "relie" }, pour: "documents" }), "documents");
    assert.equal(panneauInitial({ retours: { google: "relie" } }), "agenda");
    assert.equal(panneauInitial({ retours: {}, pour: "documents" }), "documents");
  });

  test("⚠️  un compte relié pour AUTRE CHOSE n'est pas un agenda en défaut", () => {
    const compte = { id: "c", compte: "marie@atelier.fr", nom: null, relieLe: "2026-10-07T08:00:00.000Z", portees: [PORTEE_FICHIERS], rompue: false, erreur: null, personnel: false };
    const pourLeDrive = { ...COMPTE_FERME("google"), ouvert: true, compte, agendaAccorde: false, miroir: null };
    assert.equal(reliePourAutreChose(pourLeDrive), true);
    assert.deepEqual(etatDeLAgenda(AGENDA, { ...COMPTES, google: pourLeDrive }), { ton: "neutre", libelle: "À brancher" });
    // L'autorisation de l'agenda PERDUE, elle, reste à vérifier : le miroir a existé.
    const miroir = { compteId: "c", actif: false, sources: [], arretMotif: "accord retiré", dernierePasseLe: null, dernierSuccesLe: null, dernierDetail: null, echecsDeSuite: 0, aJour: 0 };
    const perdu = { ...pourLeDrive, miroir };
    assert.equal(reliePourAutreChose(perdu), false);
    assert.equal(etatDeLAgenda(AGENDA, { ...COMPTES, google: perdu }).libelle, "À vérifier");
    assert.equal(reliePourAutreChose(COMPTE_FERME("google")), false);
    // Et le panneau de l'agenda le présente comme « non relié », avec de quoi le relier aussi.
    const panneau = source("components/ia/compte-agenda.tsx");
    assert.match(panneau, /const ailleurs = reliePourAutreChose\(etat\);/);
    assert.match(panneau, /const relie = Boolean\(compte\) && !rompue && !ailleurs;/);
    assert.match(panneau, /: !compte \|\| ailleurs\n {6}\? \{ ton: "neutre", libelle: "Non relié" \}/);
  });
});

describe("⚠️  ce que le catalogue dit de « Documents d'entreprise »", () => {
  test("tant que cette page n'accepte aucun fichier, aucune ligne de l'écran ne dit qu'on y dépose", async () => {
    const page = source("app/(shell)/ia/documents/page.tsx");
    const accepteDesFichiers = /type="file"|<input[^>]*accept=|FormData/.test(page);
    assert.equal(accepteDesFichiers, false, "la page a changé : relire ce que le catalogue en dit");
    const { PAS_ENCORE, DEJA_RELIES } = await import("@/config/connecteurs");
    const dit = JSON.stringify([PAS_ENCORE, DEJA_RELIES]);
    assert.doesNotMatch(dit, /se déposent dans « Documents d'entreprise »|déposez[^.]*« Documents d'entreprise »/);
    // Ce qui est vrai, et que le catalogue dit à la place : un assistant lit le fichier qu'on lui joint.
    assert.match(source("components/ia/copilote.tsx"), /Joindre un fichier/);
    assert.match(dit, /Un assistant lit le fichier que vous joignez à la conversation/);
  });
});

describe("le panneau « Vos documents »", () => {
  const panneau = source("components/ia/connecteurs-rangement.tsx");

  test("chaque issue d'un retour a sa phrase, chez chacun des deux — aucun retour ne laisse l'écran muet", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    const issues = new Set([...[...retour.matchAll(/\bvers\("([a-z_]+)"\)/g)].map((m) => m[1]), "navigateur", "annule", "accord_requis", "indisponible", "refuse"]);
    assert.ok(issues.has("fichiers_refuses") && issues.has("relie") && issues.has("ferme"));
    // L'agenda décoché ne se produit que pour l'agenda ; la lecture des rendez-vous décochée, que pour elle.
    issues.delete("agenda_refuse");
    issues.delete("rendezvous_refuses");
    // Ni la lecture des dossiers par l'assistant décochée (`tests/dossiers.test.mts`).
    issues.delete("dossiers_refuses");
    // La réception des messages d'une boîte Microsoft 365 ramène sur les réglages de la messagerie (`tests/reception-microsoft.test.mts`).
    for (const autre of ["recoit", "lecture_refusee", "reception_fermee", "reception_a_reprendre"]) assert.ok(issues.delete(autre), autre);
    // Et deux pour la boîte outlook.com, qui ne ramènent que sur les réglages de la messagerie, avec leurs phrases (`tests/boite-microsoft.test.mts`).
    for (const autre of ["deja_pro", "compte_professionnel"]) assert.ok(issues.delete(autre), autre);
    for (const f of ["google", "microsoft"] as const) {
      for (const issue of issues) {
        assert.ok(RETOURS_RANGEMENT[issue], `aucune phrase pour « ${issue} »`);
        assert.ok(RETOURS_RANGEMENT[issue].texte(f).length > 30, `${f} : ${issue}`);
      }
    }
    assert.equal(RETOURS_RANGEMENT.relie.ton, "ok");
    for (const [issue, phrase] of Object.entries(RETOURS_RANGEMENT)) if (issue !== "relie") assert.equal(phrase.ton, "erreur", issue);
    // Aucune phrase orpheline, et aucune qui prétende que nous sommes déjà au courant.
    assert.deepEqual(Object.keys(RETOURS_RANGEMENT).filter((cle) => !issues.has(cle)), []);
    assert.equal(/nous sommes prévenus|avons été prévenus|sommes au courant/i.test(Object.values(RETOURS_RANGEMENT).map((p) => p.texte("google") + p.texte("microsoft")).join(" ")), false);
    // Un mot qui n'est pas de notre liste, lu dans l'adresse, n'affiche rien.
    assert.match(panneau, /const issue = phraseDIssue\(RETOURS_RANGEMENT, retours\[f\]\);/);
  });

  test("le compte chez qui l'on range n'est jamais envoyé par l'écran", () => {
    assert.match(panneau, /body: JSON\.stringify\(\{ action, \.\.\.corps \}\),/);
    const gestes = [...panneau.matchAll(/(?:surGeste|geste)\("(\w+)"(?:, (\{[^}]*\}))?/g)].map((m) => `${m[1]} ${m[2] ?? ""}`.trim());
    assert.ok(gestes.length >= 6);
    for (const g of gestes) assert.doesNotMatch(g, /compte|userId|parQui/, g);
  });

  test("retirer se confirme en place ; rien ne passe par une boîte de dialogue du navigateur", () => {
    assert.match(panneau, /<QuestionEnPlace\s+question="Retirer le rangement \?"/);
    assert.match(panneau, /onClick=\{\(\) => surQuestion\("retirer"\)\}/);
    assert.equal(/window\.(confirm|alert|prompt)\(/.test(panneau), false);
  });

  test("Google refuse son écran dans une application : le bouton n'y est pas proposé", () => {
    assert.equal(TEXTES_DU_STOCKAGE.google.navigateurSeulement, true);
    assert.equal(TEXTES_DU_STOCKAGE.microsoft.navigateurSeulement, false);
    assert.equal(TEXTES_DU_STOCKAGE.microsoft.avecApprobation, true);
    assert.equal(TEXTES_DU_STOCKAGE.google.avecApprobation, false);
    assert.match(panneau, /horsNavigateur=\{TEXTES_DU_STOCKAGE\[f\]\.navigateurSeulement && dansLeBureau\}/);
  });

  test("⚠️  ce que l'écran promet correspond à ce que le code tient", () => {
    const promesses = Object.fromEntries(TEXTES_RANGEMENT.garanties.map((g) => [g.cle, g.detail]));
    assert.deepEqual(Object.keys(promesses), ["dossier", "depot", "avous", "dirigeant"]);
    // « Un seul dossier » : les deux autorisations demandées sont celles qui ne voient que le nôtre.
    assert.match(promesses.dossier, /ne voit que le dossier/);
    assert.equal(PORTEE_FICHIERS.endsWith("/drive.file"), true);
    assert.deepEqual(CAPACITES.find((c) => c.id === "fichiers")?.portees, ["Files.ReadWrite.AppFolder"]);
    // « Dépôt seulement » : voir « le rangement ne lit ni ne supprime aucun fichier ».
    assert.match(promesses.depot, /n'ouvre aucun de vos fichiers, n'en modifie aucun, n'en supprime aucun/);
    // « Arrêter n'en retire aucun » : retirer le rangement ne parle à aucun fournisseur.
    assert.match(promesses.avous, /Arrêter le rangement n'en retire aucun/);
    const retirer = source("lib/rangement/depot.ts");
    const corps = retirer.slice(retirer.indexOf("export async function retirerRangement("), retirer.indexOf("/**\n * Arrêt D'OFFICE"));
    assert.match(corps, /^export async function retirerRangement\(tenantId: string\): Promise<CompteDeStockage \| null> \{/);
    assert.equal((corps.match(/tx\.query/g) ?? []).length, 1, "une seule requête : la suppression");
    assert.match(corps, /DELETE FROM rangements r USING comptes_relies c\s+WHERE r\.tenant_id = \$1 AND c\.id = r\.compte_id\s+RETURNING r\.user_id, c\.fournisseur/);
    assert.doesNotMatch(corps, /fetch|stockage|STOCKAGES|jetonValide/);
    // « S'il cesse d'être Dirigeant, le rangement s'arrête » : vérifié à chaque passe.
    assert.match(promesses.dirigeant, /S'il cesse d'être Dirigeant, le rangement s'arrête de lui-même/);
    assert.match(source("lib/rangement/service.ts"), /if \(!r\.estDirigeant\) return await arreter\(MOTIFS\.dirigeant\);/);
    // « Dans les cinq minutes » : c'est le pas de l'ordonnanceur.
    assert.match(TEXTES_RANGEMENT.etapes[2].detail, /cinq minutes/);
    assert.match(lire("ops/scheduler.sh"), /^RANGEMENTS_INTERVAL="\$\{RANGEMENTS_INTERVAL_SECONDS:-300\}"$/m);
  });

  test("le compte des documents rangés s'accorde", () => {
    assert.equal(compteDeRanges(0), "Rien encore");
    assert.equal(compteDeRanges(1), "1 document rangé");
    assert.equal(compteDeRanges(128), "128 documents rangés");
  });
});

describe("ce que la politique de confidentialité en dit, et ce qui le tient", () => {
  const page = source("app/(legal)/politique-confidentialite/page.tsx");

  test("la ligne existe : ce qui est gardé, pourquoi, jusqu'à quand", () => {
    assert.match(page, /Si le Dirigeant fait ranger les devis et les factures de l'entreprise dans son Google Drive ou son OneDrive/);
    assert.match(page, /Les fichiers déposés sont chez Google ou Microsoft : c'est vous qui les y supprimez/);
    assert.match(page, /Jusqu'à ce que vous retiriez le rangement ou déliiez le compte — la liste et le jeton sont alors détruits aussitôt/);
    // …et le mécanisme est nommé à côté des autres durées.
    assert.match(page, /rangement des documents, jusqu'au retrait → `rangements` et/);
  });

  test("⚠️  « le PDF lui-même n'est pas conservé chez nous » : aucune colonne ne peut le recevoir, et rien ne l'écrit", () => {
    assert.match(page, /Le PDF lui-même n'est pas conservé chez nous/);
    const sql = lire("launcher/migrations/065_rangement_documents.up.sql");
    assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ""), /bytea|\boid\b|lo_import/i);
    // Les octets vont de Frappe au stockage : la mémoire du rangement n'en reçoit jamais.
    const moteur = source("lib/rangement/rangement.ts");
    for (const [, appel] of moteur.matchAll(/memoire\.(\w+)\(([^)]*)\)/g)) assert.doesNotMatch(appel, /octets/, appel);
    assert.doesNotMatch(source("lib/rangement/depot.ts"), /octets|Buffer|Uint8Array/);
  });

  test("« la liste et le jeton sont détruits aussitôt » : la base le fait d'elle-même", () => {
    const sql = lire("launcher/migrations/065_rangement_documents.up.sql");
    assert.match(sql, /tenant_id {2}uuid NOT NULL REFERENCES rangements\(tenant_id\) ON DELETE CASCADE,/);
    assert.match(sql, /compte_id {4}uuid NOT NULL REFERENCES comptes_relies\(id\) ON DELETE CASCADE,/);
  });
});

describe("ce que le serveur doit lancer pour que le rangement tourne, et ce qu'il doit taire", () => {
  test("deux réglages, un par fournisseur, vides dans tous les modèles", () => {
    for (const fichier of ["docker-compose.yml", "docker-compose.prod.yml"]) {
      const compose = lire(fichier);
      assert.match(compose, /GOOGLE_DRIVE_ESPACES: \$\{GOOGLE_DRIVE_ESPACES:-\}/, fichier);
      assert.match(compose, /MICROSOFT365_FICHIERS_ESPACES: \$\{MICROSOFT365_FICHIERS_ESPACES:-\}/, fichier);
    }
    const modele = lire(".env.example");
    assert.match(modele, /^GOOGLE_DRIVE_ESPACES=$/m);
    assert.match(modele, /^MICROSOFT365_FICHIERS_ESPACES=$/m);
    const cles = lire("ops/set-vps-keys.sh");
    assert.match(cles, /\|GOOGLE_DRIVE_ESPACES"/);
    assert.match(cles, /\|MICROSOFT365_FICHIERS_ESPACES"/);
    // Une faute de frappe dans le réglage est refusée à la saisie, comme pour les autres.
    assert.match(cles, /GOOGLE_CONTACTS_ESPACES\|MICROSOFT365_CONTACTS_ESPACES\|GOOGLE_DRIVE_ESPACES\|MICROSOFT365_FICHIERS_ESPACES[|)]/);
  });

  test("l'ordonnanceur appelle la passe du rangement, et la route qu'il appelle existe", () => {
    const ordonnanceur = lire("ops/scheduler.sh");
    assert.match(ordonnanceur, /"\$LAUNCHER_URL\/api\/internal\/rangements"/);
    assert.match(ordonnanceur, /run_rangements \|\| true/);
    assert.match(source("app/api/internal/rangements/route.ts"), /export async function POST/);
    // Il alerte sur le bilan de la passe précédente — « erreurs » — pas sur le code HTTP.
    assert.match(ordonnanceur, /erreurs=\$\(sed -n 's\/\.\*"erreurs":\\\(\[0-9\]\*\\\)\.\*\/\\1\/p' \/tmp\/rangements\.out\)/);
    assert.match(source("lib/rangement/service.ts"), /erreurs: number;/);
  });

  test("la migration crée les deux tables, cloisonnées, et n'en laisse à l'exploitation que de quoi relever", () => {
    const sql = lire("launcher/migrations/065_rangement_documents.up.sql");
    for (const table of ["rangements", "rangement_fichiers"]) {
      assert.match(sql, new RegExp(`ALTER TABLE ${table}\\s+ENABLE ROW LEVEL SECURITY;`), table);
      assert.match(sql, new RegExp(`ALTER TABLE ${table}\\s+FORCE ROW LEVEL SECURITY;`), table);
      assert.match(sql, new RegExp(`CREATE POLICY tenant_isolation ON ${table}\\n {2}USING \\(tenant_id = app_current_tenant\\(\\)\\)\\n {2}WITH CHECK \\(tenant_id = app_current_tenant\\(\\)\\);`), table);
      assert.match(sql, new RegExp(`REVOKE ALL ON ${table}\\s+FROM nodeos_admin;`), table);
    }
    assert.match(sql, /GRANT SELECT \(tenant_id, compte_id, user_id, actif, derniere_passe_le, echecs_de_suite\) ON rangements TO nodeos_admin;/);
    assert.doesNotMatch(sql, /GRANT[^;]*ON rangement_fichiers TO nodeos_admin/);
    // Une ligne par entreprise : c'est la clé qui le dit, pas le code.
    assert.match(sql, /tenant_id {4}uuid PRIMARY KEY REFERENCES tenants\(id\) ON DELETE CASCADE,/);
    // Délier son compte emporte le rangement.
    assert.match(sql, /compte_id {4}uuid NOT NULL REFERENCES comptes_relies\(id\) ON DELETE CASCADE,/);
    assert.match(sql, /CHECK \(usage IN \('agenda', 'courrier', 'contacts', 'fichiers'\)\)/);
    // Le retour arrière retire les liaisons « fichiers » AVANT de resserrer la contrainte.
    const retour = lire("launcher/migrations/065_rangement_documents.down.sql");
    assert.ok(retour.indexOf("DELETE FROM comptes_relies_etats WHERE usage = 'fichiers'") < retour.indexOf("ADD CONSTRAINT"));
    assert.match(retour, /CHECK \(usage IN \('agenda', 'courrier', 'contacts'\)\)/);
  });

  test("⚠️  aucun texte d'un fournisseur ni aucun nom de document n'entre dans un journal", () => {
    for (const fichier of ["lib/rangement/service.ts", "lib/rangement/depot.ts", "app/api/internal/rangements/route.ts", "app/api/rangement/route.ts"]) {
      const journaux = [...source(fichier).matchAll(/console\.(?:log|error|warn)\(([\s\S]*?)\);/g)].map((m) => m[1]);
      for (const j of journaux) {
        // Ce qui est interpolé dans la phrase : jamais un message, un jeton, un compte, un nom de client ou de document.
        for (const [, valeur] of j.matchAll(/\$\{([^}]*)\}/g)) assert.doesNotMatch(valeur, /\.message|jeton|\.compte|\.nom\b|document|tiers|lien/, `${fichier} : ${valeur}`);
        // Et jamais l'erreur brute en second argument : son message peut venir d'un service tiers.
        assert.doesNotMatch(j, /, err\s*$/, `${fichier} : ${j.slice(0, 80)}`);
      }
    }
  });
});
