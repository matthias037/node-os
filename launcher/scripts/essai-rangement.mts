/**
 * Essai du rangement des documents contre une VRAIE base, hors session.
 *
 * `npm test` rejoue la passe avec une mémoire en mémoire : il ne voit ni une
 * politique de cloisonnement trop large, ni un droit laissé au rôle
 * d'exploitation, ni une requête SQL fausse. Ici c'est le vrai code
 * (`lib/rangement`) qui écrit dans PostgreSQL, sous les vrais rôles et la RLS
 * forcée — la passe entière, ses reprises et ses arrêts d'office.
 *
 * Restent des doubles : Google Drive, et Frappe (la liste des documents et
 * leurs PDF). Ce que les vrais répondent se constate sur un vrai compte
 * (`ops/RANGEMENT-DOCUMENTS.md`).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { activerMiroir, miroirDe } from "@/lib/agenda/miroir-depot";
import { delierCompte, enregistrerCompte } from "@/lib/comptes-relies/depot";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import { withTenant } from "@/lib/db/tenant";
import { PORTEE_AGENDA, PORTEE_FICHIERS } from "@/lib/google-agenda/oauth";
import { driveGoogle } from "@/lib/google-drive/drive";
import {
  activerRangement,
  contexteDuRangement,
  memoireDuRangement,
  rangementDe,
  rangementsARelever,
  reglerNatures,
  retirerRangement,
  suspendreRangement,
} from "@/lib/rangement/depot";
import { SANS_RANGEMENT, etatDuRangement } from "@/lib/rangement/etat";
import { NOM_DU_DOSSIER, type NatureId } from "@/lib/rangement/natures";
import { fournisseursDeRangement, rangementEnEssai, rangementOuvertA } from "@/lib/rangement/ouverture";
import { DocumentRefuse, ESSAIS_MAX, LectureRefusee, TAILLE_DE_PAGE, type DocumentARanger, type MoyensDeRangement } from "@/lib/rangement/rangement";
import { MOTIFS, NOM_DE_L_ESSAI, deposerUnEssai, passeDuRangement, type MoyensDePasse } from "@/lib/rangement/service";
import { DRIVE_PLEIN, fauxDrive, type FauxDrive } from "../tests/donnees/faux-stockages";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });

const A = randomUUID();
const B = randomUUID();
const DIRIGEANTE = randomUUID();
const ASSOCIE = randomUUID();
const PAUL = randomUUID();
const DIRIGEANT_B = randomUUID();
const MARQUE = `essai-rangement-${A.slice(0, 8)}`;

process.env.GOOGLE_OAUTH_CLIENT_ID = "essai.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
// ⚠️  Tout le RESTE est ouvert à tous. Le rangement, lui, n'est ouvert qu'à A,
//     et chez Google seulement.
process.env.MICROSOFT365_ESPACES = "*";
process.env.GOOGLE_AGENDA_ESPACES = "*";
process.env.GOOGLE_DRIVE_ESPACES = A;
process.env.MICROSOFT365_FICHIERS_ESPACES = "";

const JETON = "jeton-google";
const jetons = (portees: string[]) => ({ acces: JETON, rafraichissement: "renouvellement-d-essai", dureeSecondes: 3600, portees });
const relier = (userId: string, o: { tenantId?: string; identifiant?: string; portees?: string[] } = {}) =>
  enregistrerCompte({
    tenantId: o.tenantId ?? A,
    userId,
    fournisseur: "google",
    identite: { compte: `${userId.slice(0, 6)}@atelier.example`, nom: null, identifiant: o.identifiant ?? `sub-${userId}`, annuaire: "" },
    jetons: jetons(o.portees ?? ["openid", PORTEE_FICHIERS]),
    maintenant: new Date(),
  });

// ── Un Frappe en mémoire ────────────────────────────────────────────────────
const documents: Record<NatureId, DocumentARanger[]> = { factures: [], devis: [] };
const pdfRefuses = new Set<string>();
const naturesRefusees = new Set<NatureId>();
const pdfDemandes: string[] = [];
const frappe: Pick<MoyensDeRangement, "lister" | "pdf"> = {
  lister: async (nature, depuis, page) => {
    if (naturesRefusees.has(nature.id)) throw new LectureRefusee();
    return documents[nature.id]
      .filter((d) => d.modifie >= depuis)
      .sort((a, b) => a.modifie.localeCompare(b.modifie) || a.nom.localeCompare(b.nom))
      .slice(page * TAILLE_DE_PAGE, (page + 1) * TAILLE_DE_PAGE);
  },
  pdf: async (_nature, document) => {
    pdfDemandes.push(document);
    if (pdfRefuses.has(document)) throw new DocumentRefuse("pdf_refuse");
    return new Uint8Array(Buffer.from(`%PDF-1.7\n% ${document}\n`, "latin1"));
  },
};
const facture = (n: number, modifie: string): DocumentARanger => ({ nom: `ACC-SINV-2026-${String(n).padStart(5, "0")}`, tiers: "Dupont Charpente", date: "2026-03-14", modifie });

let drive: FauxDrive = fauxDrive();
const moyens = (o: Partial<MoyensDePasse> = {}): MoyensDePasse => ({
  stockage: (jeton) => driveGoogle(jeton, drive.transport),
  lecteur: async () => frappe,
  maintenant: new Date(),
  budget: 12,
  ...o,
});
const passe = (tenantId = A, o: Partial<MoyensDePasse> = {}) => passeDuRangement(tenantId, moyens(o));
const deposes = () =>
  [...drive.fichiers.values()].filter((f) => f.octets !== null && !f.trashed).map((f) => drive.cheminDe(f.id).replace(`${NOM_DU_DOSSIER}/`, "")).sort();

const DEPUIS = "2026-01-01 00:00:00";
// `activerRangement` rend `false`, ou le compte que le rangement vient de quitter : ici, seul « fait ou non » compte.
const activer = async (userId: string, natures: NatureId[] = ["factures", "devis"], tenantId = A) =>
  Boolean(await activerRangement({ tenantId, userId, fournisseur: "google", natures, depuis: DEPUIS }));

const ligne = async (tenantId = A) => {
  const { rows } = await racine.query("SELECT * FROM rangements WHERE tenant_id = $1", [tenantId]);
  return rows[0] as Record<string, unknown> | undefined;
};
const fichiers = async (tenantId = A) => {
  const { rows } = await racine.query("SELECT nature, document, chemin, nom, cle, fichier, essais, erreur FROM rangement_fichiers WHERE tenant_id = $1 ORDER BY document", [tenantId]);
  return rows as Array<{ nature: string; document: string; chemin: string; nom: string; cle: string; fichier: string | null; essais: number; erreur: string | null }>;
};
const refuseParLaBase = (motif: string | RegExp) => (err: unknown) =>
  err instanceof Error && (typeof motif === "string" ? err.message.includes(motif) : motif.test(err.message));
const session = (userId: string, o: { tenantId?: string; isManager?: boolean } = {}) => ({ tenantId: o.tenantId ?? A, userId, isManager: o.isManager ?? false });

async function main(): Promise<void> {
  await racine.connect();
  await exploitation.connect();
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'starter', $4)`, [
    A,
    B,
    `${MARQUE}-a.node-os.fr`,
    `${MARQUE}-b.node-os.fr`,
  ]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $5, $7, 'Marie Durand', 'manager'), ($2, $5, $8, 'Luc Associé', 'manager'),
       ($3, $5, $9, 'Paul Henry', 'employee'),  ($4, $6, $10, 'Autre Dirigeant', 'manager')`,
    [DIRIGEANTE, ASSOCIE, PAUL, DIRIGEANT_B, A, B, `marie@${MARQUE}.example`, `luc@${MARQUE}.example`, `paul@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );

  try {
    console.log("   — à qui il est ouvert");

    await verifier("fermé par défaut : ouvert à la seule entreprise nommée, chez le seul fournisseur nommé", async () => {
      assert.equal(await rangementOuvertA("google", A), true);
      assert.equal(await rangementOuvertA("google", B), false);
      assert.equal(await rangementOuvertA("microsoft", A), false, "l'agenda Microsoft ouvert à tous n'ouvre pas OneDrive");
      assert.deepEqual(await fournisseursDeRangement(A), ["google"]);
      assert.deepEqual(await fournisseursDeRangement(B), []);
      assert.equal(rangementEnEssai("google", A), true);
      assert.deepEqual(await etatDuRangement(session(DIRIGEANT_B, { tenantId: B, isManager: true })), SANS_RANGEMENT);
    });

    await verifier("la liaison « fichiers » est un usage que la base admet, et qui revient avec son état", async () => {
      const { etat, temoin } = await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: DIRIGEANTE, site: `${MARQUE}-a.node-os.fr`, portees: ["openid", PORTEE_FICHIERS], usage: "fichiers" });
      const issue = await consommerLiaison("google", etat, temoin);
      assert.ok(issue.ok);
      assert.equal(issue.liaison.usage, "fichiers");
      await assert.rejects(
        racine.query(`INSERT INTO comptes_relies_etats (etat, fournisseur, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, expire_le, usage) VALUES ('x', 'google', $1, $2, 's', 'v', 'e', '{}', now(), 'autre')`, [A, DIRIGEANTE]),
        refuseParLaBase("comptes_relies_etats_usage_check"),
      );
    });

    console.log("   — ce que la base tient");

    await verifier("sans compte relié, rien n'est mis en service ; avec, UNE ligne par entreprise, quoi qu'on répète", async () => {
      assert.equal(await activer(DIRIGEANTE), false);
      assert.equal(await ligne(), undefined);
      await relier(DIRIGEANTE);
      assert.equal(await activer(DIRIGEANTE, ["factures"]), true);
      assert.equal(await activer(DIRIGEANTE, ["factures", "devis"]), true);
      const { rows } = await racine.query("SELECT natures, depuis, actif, user_id FROM rangements WHERE tenant_id = $1", [A]);
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0], { natures: ["factures", "devis"], depuis: DEPUIS, actif: true, user_id: DIRIGEANTE });
    });

    await verifier("la base refuse le rangement d'une entreprise chez la personne d'une autre", async () => {
      const compteA = (await racine.query("SELECT id FROM comptes_relies WHERE user_id = $1", [DIRIGEANTE])).rows[0].id;
      await assert.rejects(
        racine.query("INSERT INTO rangements (tenant_id, compte_id, user_id, depuis) VALUES ($1, $2, $3, 'x')", [B, compteA, DIRIGEANTE]),
        refuseParLaBase("foreign key"),
      );
    });

    await verifier("⚠️  l'entreprise voisine ne voit rien : ni le rangement, ni un seul nom de document", async () => {
      await memoireDuRangement(A).preparer({ nature: "factures", document: "TEMOIN-A", chemin: "Factures/2026", nom: "TEMOIN-A - Client secret.pdf", cle: "cle-temoin" });
      assert.equal(await rangementDe(B), null);
      assert.equal(await contexteDuRangement(B), null);
      assert.deepEqual([...(await memoireDuRangement(B).connus("factures", ["TEMOIN-A"]))], []);
      assert.deepEqual(await memoireDuRangement(B).aReprendre(10), []);
      const vu = await withTenant(B, (tx) => tx.query("SELECT (SELECT count(*)::int FROM rangements) AS r, (SELECT count(*)::int FROM rangement_fichiers) AS f"));
      assert.deepEqual(vu.rows[0], { r: 0, f: 0 });
      // …et ne peut rien y écrire : la politique vaut aussi pour l'écriture.
      await assert.rejects(
        withTenant(B, (tx) => tx.query("INSERT INTO rangement_fichiers (tenant_id, nature, document, chemin, nom, cle) VALUES ($1, 'factures', 'X', 'c', 'n', 'k')", [A])),
        refuseParLaBase("row-level security"),
      );
      await racine.query("DELETE FROM rangement_fichiers WHERE tenant_id = $1", [A]);
    });

    await verifier("⚠️  le rôle d'exploitation sait QUI relever — ni le dossier d'un client, ni le nom d'une facture", async () => {
      const { rows } = await exploitation.query("SELECT tenant_id, compte_id, user_id, actif, derniere_passe_le, echecs_de_suite FROM rangements WHERE tenant_id = $1", [A]);
      assert.equal(rows.length, 1);
      for (const colonne of ["racine", "lien", "dossiers", "curseurs", "natures", "dernier_detail", "arret_motif"]) {
        await assert.rejects(exploitation.query(`SELECT ${colonne} FROM rangements`), refuseParLaBase("permission denied"), colonne);
      }
      await assert.rejects(exploitation.query("SELECT count(*) FROM rangement_fichiers"), refuseParLaBase("permission denied"));
      await assert.rejects(exploitation.query("UPDATE rangements SET actif = false"), refuseParLaBase(/permission denied|read-only/));
    });

    console.log("   — la passe, contre la vraie base");

    await verifier("ce qui est validé est déposé à sa place ; l'écran en reçoit la preuve et l'adresse du dossier", async () => {
      documents.factures.push(facture(1, "2026-03-14 10:00:00.000001"), facture(2, "2026-03-15 09:00:00.000001"));
      documents.devis.push({ nom: "SAL-QTN-2026-00001", tiers: "Martin & Fils", date: "2026-02-01", modifie: "2026-02-01 08:00:00.000001" });
      assert.deepEqual(await rangementsARelever(), [A]);
      const r = await passe();
      assert.equal(r.issue, "faite");
      assert.deepEqual(deposes(), [
        "Devis/2026/SAL-QTN-2026-00001 - Martin & Fils.pdf",
        "Factures/2026/ACC-SINV-2026-00001 - Dupont Charpente.pdf",
        "Factures/2026/ACC-SINV-2026-00002 - Dupont Charpente.pdf",
      ]);
      const vu = await rangementDe(A);
      assert.ok(vu);
      assert.equal(vu.ranges, 3);
      assert.equal(vu.dernierDetail, "3 documents déposés. 3 documents dans votre dossier.");
      assert.ok(vu.dernierSuccesLe && vu.dernierePasseLe);
      assert.equal(vu.echecsDeSuite, 0);
      assert.match(vu.lien ?? "", /^https:\/\/drive\.google\.com\//);
      assert.equal(vu.parQui, "Marie Durand");
      assert.deepEqual((await fichiers()).map((f) => [f.document, f.chemin, f.fichier !== null]), [
        ["ACC-SINV-2026-00001", "Factures/2026", true],
        ["ACC-SINV-2026-00002", "Factures/2026", true],
        ["SAL-QTN-2026-00001", "Devis/2026", true],
      ]);
    });

    await verifier("la passe suivante ne redemande rien : le curseur et les dossiers sont en base", async () => {
      const l = await ligne();
      assert.deepEqual(l?.curseurs, { factures: "2026-03-15 09:00:00.000001", devis: "2026-02-01 08:00:00.000001" });
      assert.deepEqual(Object.keys(l?.dossiers as object).sort(), ["Devis", "Devis/2026", "Factures", "Factures/2026"]);
      pdfDemandes.length = 0;
      drive.journal.length = 0;
      const r = await passe();
      assert.equal(r.issue, "faite");
      assert.deepEqual(pdfDemandes, []);
      // Un seul appel au stockage : « le dossier existe-t-il encore ? ».
      assert.deepEqual(drive.journal, [`GET /drive/v3/files/${l?.racine as string}`]);
      assert.equal((await rangementDe(A))?.dernierDetail, "rien de nouveau à ranger. 3 documents dans votre dossier.");
      assert.equal(l?.passe_debutee_le, null, "la passe n'a pas rendu la main");
    });

    await verifier("⚠️  un dépôt parti juste avant une coupure est retrouvé chez Google par sa clé — pas déposé une seconde fois", async () => {
      documents.factures.push(facture(3, "2026-03-16 09:00:00.000001"));
      const l = await ligne();
      const dossier = (l?.dossiers as Record<string, string>)["Factures/2026"];
      const nom = "ACC-SINV-2026-00003 - Dupont Charpente.pdf";
      // Ce que laisse une passe coupée : la ligne préparée, et le fichier déjà chez Google.
      await memoireDuRangement(A).preparer({ nature: "factures", document: "ACC-SINV-2026-00003", chemin: "Factures/2026", nom, cle: "cle-coupee" });
      const deja = await driveGoogle(JETON, drive.transport).deposer({ parent: dossier, nom, octets: new Uint8Array([37, 80, 68, 70]), type: "application/pdf", cle: "cle-coupee" });
      // Préparer de nouveau le même document ne change PAS sa clé : c'est par elle qu'il se retrouve.
      await memoireDuRangement(A).preparer({ nature: "factures", document: "ACC-SINV-2026-00003", chemin: "Factures/2026", nom, cle: "une-autre-cle" });
      assert.equal((await fichiers()).find((f) => f.document === "ACC-SINV-2026-00003")?.cle, "cle-coupee");
      pdfDemandes.length = 0;
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.retrouves === 1 && r.bilan.ranges === 0);
      assert.deepEqual(pdfDemandes, []);
      assert.equal(deposes().filter((c) => c.includes("00003")).length, 1);
      assert.equal((await fichiers()).find((f) => f.document === "ACC-SINV-2026-00003")?.fichier, deja);
    });

    await verifier("trois essais d'affilée, puis un par jour, dix en tout : la règle est tenue par la requête elle-même", async () => {
      documents.factures.push(facture(4, "2026-03-17 09:00:00.000001"));
      pdfRefuses.add("ACC-SINV-2026-00004");
      for (let i = 0; i < 5; i++) await passe();
      const apres = (await fichiers()).find((f) => f.document === "ACC-SINV-2026-00004");
      assert.deepEqual([apres?.essais, apres?.erreur, apres?.fichier], [3, "pdf_refuse", null]);
      // En attente de son essai du lendemain : pas encore « non rangé » pour l'écran.
      assert.deepEqual((await rangementDe(A))?.abandonnes, []);
      // Et il ne compte pas parmi les documents rangés : seuls ceux que le fournisseur a reçus comptent.
      const constates = (await fichiers()).filter((f) => f.fichier !== null).length;
      assert.equal((await fichiers()).length, constates + 1);
      assert.equal((await rangementDe(A))?.ranges, constates);
      assert.deepEqual(await memoireDuRangement(A).aReprendre(10), []);
      await racine.query("UPDATE rangement_fichiers SET essaye_le = now() - interval '25 hours' WHERE document = 'ACC-SINV-2026-00004'");
      assert.deepEqual((await memoireDuRangement(A).aReprendre(10)).map((l) => l.document), ["ACC-SINV-2026-00004"]);
      await passe();
      await passe();
      assert.equal((await fichiers()).find((f) => f.document === "ACC-SINV-2026-00004")?.essais, 4, "un essai par jour, pas un par passe");
      await racine.query("UPDATE rangement_fichiers SET essais = $1, essaye_le = now() - interval '25 hours' WHERE document = 'ACC-SINV-2026-00004'", [ESSAIS_MAX]);
      assert.deepEqual(await memoireDuRangement(A).aReprendre(10), []);
      // L'écran nomme ce qui ne sera plus réessayé — et la tuile ne reste pas verte.
      assert.deepEqual((await rangementDe(A))?.abandonnes, ["ACC-SINV-2026-00004"]);
      // Le PDF sort enfin : un essai de plus suffit, et la liste se vide.
      pdfRefuses.clear();
      await racine.query("UPDATE rangement_fichiers SET essais = 3 WHERE document = 'ACC-SINV-2026-00004'");
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.ranges === 1);
      assert.deepEqual((await rangementDe(A))?.abandonnes, []);
    });

    await verifier("une seule passe à la fois : la seconde renonce — et une passe morte en route ne bloque pas les suivantes", async () => {
      documents.factures.push(facture(40, "2026-03-17 10:00:00.000001"));
      await racine.query("UPDATE rangements SET passe_debutee_le = now() WHERE tenant_id = $1", [A]);
      assert.equal((await passe()).issue, "ignoree");
      assert.equal(deposes().some((c) => c.includes("00040")), false);
      // Le processus est mort en route il y a vingt minutes : la date s'est périmée d'elle-même.
      await racine.query("UPDATE rangements SET passe_debutee_le = now() - interval '20 minutes' WHERE tenant_id = $1", [A]);
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.ranges === 1);
      assert.equal((await ligne())?.passe_debutee_le, null);
    });

    await verifier("Frappe refuse la lecture de TOUT : la passe le compte chez nous, pas comme « rien de nouveau »", async () => {
      naturesRefusees.add("factures").add("devis");
      const r = await passe();
      assert.equal(r.issue, "defaut");
      const vu = await rangementDe(A);
      assert.equal(vu?.echecsDeSuite, 1);
      assert.match(vu?.dernierDetail ?? "", /nous regardons pourquoi/);
      naturesRefusees.clear();
      assert.equal((await passe()).issue, "faite");
      assert.equal((await rangementDe(A))?.echecsDeSuite, 0);
    });

    console.log("   — ce qui arrête le rangement, et ce qui le reprend");

    await verifier("changer ce qui se range, mettre en pause : plus aucune passe, rien n'est oublié", async () => {
      await reglerNatures(A, ["factures"]);
      documents.devis.push({ nom: "SAL-QTN-2026-00002", tiers: "Martin & Fils", date: "2026-02-02", modifie: "2026-02-02 08:00:00.000001" });
      await passe();
      assert.equal(deposes().some((c) => c.includes("SAL-QTN-2026-00002")), false, "un devis a été rangé alors que les devis sont décochés");
      await suspendreRangement(A);
      assert.deepEqual(await rangementsARelever(), []);
      assert.equal((await passe()).issue, "ignoree");
      assert.equal((await fichiers()).length, 6);
      assert.equal(await activer(DIRIGEANTE), true);
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.ranges === 1, "le devis attendait");
    });

    await verifier("⚠️  Drive plein : arrêté d'office, avec la raison — et remis en service sans rien redéposer", async () => {
      documents.factures.push(facture(5, "2026-03-18 09:00:00.000001"));
      drive.forcer(DRIVE_PLEIN, (a) => a.startsWith("POST /upload"));
      assert.equal((await passe()).issue, "a_la_personne");
      const vu = await rangementDe(A);
      assert.equal(vu?.actif, false);
      assert.equal(vu?.arretMotif, MOTIFS.plein("Google Drive"));
      assert.deepEqual(await rangementsARelever(), []);
      // Le document n'a pas été compté contre lui : c'est le stockage qui a refusé.
      assert.equal((await fichiers()).find((f) => f.document === "ACC-SINV-2026-00005")?.essais, 0);
      const avant = deposes().length;
      const curseurs = (await ligne())?.curseurs;
      assert.equal(await activer(DIRIGEANTE), true);
      assert.equal((await rangementDe(A))?.arretMotif, null);
      // …et reprend où il en était : ni le curseur ni le point de départ ne bougent.
      assert.deepEqual((await ligne())?.curseurs, curseurs);
      assert.equal((await ligne())?.depuis, DEPUIS);
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.ranges === 1);
      assert.equal(deposes().length, avant + 1, "la remise en service a redéposé ce qui l'était déjà");
    });

    await verifier("⚠️  le dossier mis à la corbeille : arrêt, et à la remise en service un NOUVEAU dossier pour les seuls documents à venir", async () => {
      const ancienne = (await ligne())?.racine as string;
      drive.fichiers.get(ancienne)!.trashed = true;
      documents.factures.push(facture(6, "2026-03-19 09:00:00.000001"));
      pdfDemandes.length = 0;
      assert.equal((await passe()).issue, "a_la_personne");
      assert.deepEqual(pdfDemandes, [], "un PDF a été demandé alors que le dossier n'existe plus");
      const l = await ligne();
      assert.deepEqual([l?.actif, l?.racine, l?.lien, l?.dossiers, l?.arret_motif], [false, null, null, {}, MOTIFS.dossier("Google Drive")]);
      assert.equal((await fichiers()).length, 8, "ce qui a été déposé reste noté");

      assert.equal(await activer(DIRIGEANTE), true);
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.ranges === 1);
      const neuve = (await ligne())?.racine as string;
      assert.notEqual(neuve, ancienne);
      // Dans le nouveau dossier : la facture d'après, et elle seule.
      const dansLeNeuf = [...drive.fichiers.values()].filter((f) => f.octets !== null && drive.cheminDe(f.id).startsWith(NOM_DU_DOSSIER) && !f.trashed && f.name.includes("0000"));
      assert.ok(dansLeNeuf.some((f) => f.name.includes("00006")));
    });

    await verifier("⚠️  la personne n'est plus Dirigeant : les factures de l'entreprise cessent d'arriver chez elle", async () => {
      await racine.query("UPDATE users SET role = 'employee' WHERE id = $1", [DIRIGEANTE]);
      documents.factures.push(facture(7, "2026-03-20 09:00:00.000001"));
      const avant = deposes().length;
      assert.equal((await passe()).issue, "a_la_personne");
      assert.equal(deposes().length, avant);
      assert.equal((await rangementDe(A))?.arretMotif, MOTIFS.dirigeant);
      // Redevenue employée, elle ne reçoit plus rien du rangement à l'écran.
      assert.deepEqual(await etatDuRangement(session(DIRIGEANTE, { isManager: false })), { ...SANS_RANGEMENT, fournisseurs: ["google"] });
      await racine.query("UPDATE users SET role = 'manager' WHERE id = $1", [DIRIGEANTE]);
      await activer(DIRIGEANTE);
      assert.equal((await passe()).issue, "faite");
    });

    await verifier("un compte désactivé, une liaison rompue, une autorisation perdue, un espace refermé : rien ne part", async () => {
      documents.factures.push(facture(8, "2026-03-21 09:00:00.000001"));
      const avant = deposes().length;

      await racine.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [DIRIGEANTE]);
      assert.equal(await contexteDuRangement(A), null);
      assert.equal((await passe()).issue, "ignoree");
      await racine.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [DIRIGEANTE]);

      await racine.query("UPDATE comptes_relies SET rompue_le = now(), erreur = 'Google ne reconnaît plus cette liaison.' WHERE user_id = $1", [DIRIGEANTE]);
      assert.deepEqual(await rangementsARelever(), []);
      drive.journal.length = 0;
      assert.equal((await passe()).issue, "a_la_personne");
      assert.deepEqual(drive.journal, [], "le stockage a été appelé avec une liaison rompue");
      assert.equal((await rangementDe(A))?.rompue, true);
      assert.equal(await activer(DIRIGEANTE), false, "on ne met pas en service chez une liaison rompue");
      await racine.query("UPDATE comptes_relies SET rompue_le = NULL, erreur = NULL WHERE user_id = $1", [DIRIGEANTE]);

      await racine.query("UPDATE comptes_relies SET portees = $2 WHERE user_id = $1", [DIRIGEANTE, ["openid", PORTEE_AGENDA]]);
      assert.equal((await passe()).issue, "a_la_personne");
      assert.equal((await rangementDe(A))?.arretMotif, MOTIFS.accord("Google Drive"));
      await racine.query("UPDATE comptes_relies SET portees = $2 WHERE user_id = $1", [DIRIGEANTE, ["openid", PORTEE_FICHIERS]]);
      await activer(DIRIGEANTE);

      process.env.GOOGLE_DRIVE_ESPACES = "";
      assert.equal((await passe()).issue, "ignoree");
      // Refermé : plus rien du rangement ne part vers l'écran, même pour le Dirigeant qui l'a mis en place.
      assert.deepEqual(await etatDuRangement(session(DIRIGEANTE, { isManager: true })), SANS_RANGEMENT);
      process.env.GOOGLE_DRIVE_ESPACES = A;

      assert.equal(deposes().length, avant);
      const r = await passe();
      assert.ok(r.issue === "faite" && r.bilan.ranges >= 1);
    });

    console.log("   — le fichier d'essai, et l'écran");

    await verifier("le fichier d'essai est déposé une fois ; un second clic le retrouve", async () => {
      assert.equal((await deposerUnEssai(A, moyens())).issue, "depose");
      assert.equal((await deposerUnEssai(A, moyens())).issue, "deja_la");
      assert.equal([...drive.fichiers.values()].filter((f) => f.name === NOM_DE_L_ESSAI).length, 1);
      assert.equal((await deposerUnEssai(B, moyens())).issue, "impossible");
    });

    await verifier("⚠️  un salarié ne reçoit rien du rangement ; un autre Dirigeant le voit, sans qu'il soit « le sien »", async () => {
      assert.deepEqual(await etatDuRangement(session(PAUL)), { ...SANS_RANGEMENT, fournisseurs: ["google"] });
      const marie = await etatDuRangement(session(DIRIGEANTE, { isManager: true }));
      assert.equal(marie.rangement?.aMoi, true);
      // `seulementIci` : un compte Google sert aussi à l'agenda — ce n'est pas ce panneau qui le délie.
      assert.deepEqual(marie.comptes.google, { compte: `${DIRIGEANTE.slice(0, 6)}@atelier.example`, accorde: true, rompue: false, seulementIci: false });
      assert.deepEqual(marie.enEssai, ["google"]);
      const luc = await etatDuRangement(session(ASSOCIE, { isManager: true }));
      assert.equal(luc.rangement?.aMoi, false);
      assert.equal(luc.rangement?.parQui, "Marie Durand");
      assert.deepEqual(luc.comptes, {});
    });

    console.log("   — quand le compte change");

    await verifier("le rangement n'a rien changé à l'agenda du même compte, et l'inverse", async () => {
      await racine.query("UPDATE comptes_relies SET portees = $2 WHERE user_id = $1", [DIRIGEANTE, ["openid", PORTEE_AGENDA, PORTEE_FICHIERS]]);
      assert.equal(await miroirDe(A, DIRIGEANTE, "google"), null, "relier son Drive a mis un agenda en service");
      await activerMiroir(A, DIRIGEANTE, "google");
      assert.equal((await passe()).issue, "faite");
      assert.equal((await miroirDe(A, DIRIGEANTE, "google"))?.actif, true);
    });

    await verifier("⚠️  un autre Dirigeant le reprend chez lui : tout repart de zéro, dans SON stockage", async () => {
      await relier(ASSOCIE);
      // …et la base dit quel compte le rangement vient de quitter : celui de Marie.
      assert.deepEqual(await activerRangement({ tenantId: A, userId: ASSOCIE, fournisseur: "google", natures: ["factures"], depuis: DEPUIS }), {
        remplace: { userId: DIRIGEANTE, fournisseur: "google" },
      });
      const l = await ligne();
      assert.deepEqual([l?.user_id, l?.racine, l?.dossiers, l?.curseurs, l?.natures], [ASSOCIE, null, {}, {}, ["factures"]]);
      assert.deepEqual(await fichiers(), []);
      const luc = await etatDuRangement(session(ASSOCIE, { isManager: true }));
      assert.equal(luc.rangement?.aMoi, true);
      // Marie garde son compte relié — et son agenda.
      assert.equal((await miroirDe(A, DIRIGEANTE, "google"))?.actif, true);
    });

    await verifier("⚠️  la même personne relie un AUTRE compte Google : le dossier de l'ancien n'est pas présenté au nouveau", async () => {
      drive = fauxDrive();
      await passe();
      const avant = await ligne();
      assert.ok(avant?.racine && (await fichiers()).length > 0);
      await relier(ASSOCIE, { identifiant: "sub-un-autre-compte" });
      const apres = await ligne();
      assert.deepEqual([apres?.racine, apres?.lien, apres?.dossiers, apres?.curseurs], [null, null, {}, {}]);
      assert.deepEqual(await fichiers(), []);
      // Le même compte relié de nouveau (jeton renouvelé) ne remet rien à zéro.
      drive = fauxDrive();
      await passe();
      const garde = await ligne();
      await relier(ASSOCIE, { identifiant: "sub-un-autre-compte" });
      assert.equal((await ligne())?.racine, garde?.racine);
      assert.ok((await fichiers()).length > 0);
    });

    await verifier("délier son compte emporte le rangement ; retirer le rangement laisse le compte", async () => {
      await delierCompte(A, ASSOCIE, "google");
      assert.equal(await ligne(), undefined);
      assert.deepEqual(await fichiers(), []);
      await activer(DIRIGEANTE);
      assert.deepEqual(await retirerRangement(A), { userId: DIRIGEANTE, fournisseur: "google" });
      assert.equal(await retirerRangement(A), null);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM comptes_relies WHERE user_id = $1", [DIRIGEANTE])).rows[0].n, 1);
      await activer(DIRIGEANTE);
      await passe();
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM rangements WHERE tenant_id = ANY($1::uuid[])) AS rangements,
              (SELECT count(*)::int FROM rangement_fichiers WHERE tenant_id = ANY($1::uuid[])) AS fichiers,
              (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = ANY($1::uuid[])) AS comptes`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    assert.deepEqual(rows[0], { rangements: 0, fichiers: 0, comptes: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte son rangement et sa mémoire");
    reussies += 1;
  }
}

main().then(
  () => {
    console.log(`\n${reussies} vérifications réussies contre PostgreSQL.`);
    process.exit(0);
  },
  (err) => {
    console.error(`\n✘ ÉCHEC après ${reussies} vérification(s) réussie(s) :`);
    console.error(err);
    process.exit(1);
  },
);
