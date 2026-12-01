/**
 * Essai de la lecture des dossiers par l'assistant contre une VRAIE base, hors
 * session.
 *
 * `npm test` rejoue l'enclos et la lecture avec des moyens en mémoire : il ne
 * voit ni une politique de cloisonnement trop large, ni un droit laissé au
 * rôle d'exploitation, ni une requête SQL qui oublierait la personne, ni une
 * contrainte que la base n'aurait pas. Ici c'est le vrai code (`lib/dossiers`)
 * qui lit et écrit dans PostgreSQL, sous les vrais rôles et la RLS forcée — la
 * liste des dossiers, la garde du jeton, la trace, les freins, et ce qui part
 * quand on délie.
 *
 * Restent des doubles : Google Drive et OneDrive
 * (`tests/donnees/faux-dossiers.ts`), et le service de lecture des PDF. Ce que
 * les vrais répondent se constate sur un vrai compte
 * (`ops/LECTURE-DOSSIERS.md`).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=dossiers ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { activerMiroir } from "@/lib/agenda/miroir-depot";
import { demanderLaLecture } from "@/lib/agenda/rendezvous-depot";
import { delierCompte, enregistrerCompte } from "@/lib/comptes-relies/depot";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { withTenant } from "@/lib/db/tenant";
import { DOSSIERS_MAX, comptesEtDossiers, dossiersOuverts, fermerDossier, fermerLesDossiers, ouvrirDossier } from "@/lib/dossiers/depot";
import { SANS_DOSSIERS, aDesDossiersOuverts, etatDesDossiers } from "@/lib/dossiers/etat";
import { explorateurGoogle } from "@/lib/dossiers/google";
import { explorateurMicrosoft } from "@/lib/dossiers/microsoft";
import { dossiersEnEssai, dossiersOuvertsA, fournisseursDeDossiers } from "@/lib/dossiers/ouverture";
import {
  MOYENS_REELS,
  RefusDesDossiers,
  chercherDansLesDossiers,
  contenuDUnDossier,
  lireUnFichier,
  ouvrir,
  parcourir,
  type MoyensDesDossiers,
} from "@/lib/dossiers/service";
import { PORTEE_AGENDA, PORTEE_DOSSIERS, PORTEE_FICHIERS, PORTEE_RENDEZVOUS } from "@/lib/google-agenda/oauth";
import { clientGraph } from "@/lib/microsoft365/graph";
import { RATE_LIMITS } from "@/lib/rate-limit";

import { fauxDriveLu, fauxOneDriveLu } from "../tests/donnees/faux-dossiers";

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
const MARIE = randomUUID();
const PAUL = randomUUID();
const AUTRE = randomUUID();
const MARQUE = `essai-dossiers-${A.slice(0, 8)}`;

process.env.GOOGLE_OAUTH_CLIENT_ID = "essai.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
// ⚠️  Tout le RESTE est ouvert à tous — le rangement compris. La lecture des
//     dossiers, elle, n'est ouverte qu'à A : chez Google ET chez Microsoft.
process.env.MICROSOFT365_ESPACES = "*";
process.env.GOOGLE_AGENDA_ESPACES = "*";
process.env.GOOGLE_DRIVE_ESPACES = "*";
process.env.MICROSOFT365_FICHIERS_ESPACES = "*";
process.env.GOOGLE_RENDEZVOUS_ESPACES = "*";
process.env.GOOGLE_DOSSIERS_ESPACES = A;
process.env.MICROSOFT365_DOSSIERS_ESPACES = A;

/** Ce qui ne doit être NULLE PART dans la base : le contenu d'un fichier, et jusqu'à son nom. */
const SECRET = "CONTENU-QUI-NE-DOIT-ETRE-NULLE-PART";
const NOM_SECRET = "fichier-dont-le-nom-ne-doit-etre-nulle-part.txt";
const pdf = (pages: number) => `%PDF-1.4\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count ${pages} >>\nendobj\n%%EOF`;

// ── Les deux stockages, en mémoire ──────────────────────────────────────────
const drive = fauxDriveLu({ jeton: `jeton-de-${MARIE}` });
drive.dossier("D_CLIENTS", "Clients");
drive.dossier("D_DUPONT", "Dupont", "D_CLIENTS");
drive.dossier("D_COMPTA", "Compta");
for (let i = 0; i < DOSSIERS_MAX + 2; i++) drive.dossier(`D_PLUS_${i}`, `Chantier ${i}`);
drive.fichier("F_CONTRAT", NOM_SECRET, "D_CLIENTS", { mimeType: "text/plain", contenu: `${SECRET} dupont` });
drive.fichier("F_LONG", "contrat cadre.pdf", "D_DUPONT", { contenu: pdf(14) });
drive.fichier("F_BILAN", "bilan dupont.txt", "D_COMPTA", { mimeType: "text/plain", contenu: "ailleurs" });
const onedrive = fauxOneDriveLu({ jeton: `jeton-de-${MARIE}` });
onedrive.dossier("M_CLIENTS", "Clients");
onedrive.fichier("MF_DEVIS", "devis dupont.txt", "M_CLIENTS", { mimeType: "text/plain", contenu: "devis" });

const pagesComptees: number[] = [];
const ocr: Array<number[]> = [];
/** Le VRAI dépôt, le VRAI jeton (déchiffré, sous verrou), les vraies ouvertures — contre les faux stockages. */
const moyens: MoyensDesDossiers = {
  ...MOYENS_REELS,
  explorateur: (fournisseur, jeton) =>
    fournisseur === "google" ? explorateurGoogle(jeton, { json: drive.json, binaire: drive.binaire }) : explorateurMicrosoft(clientGraph(jeton, onedrive.json), onedrive.binaire),
  ocr: async (_octets, _nom, pages) => {
    ocr.push([...pages]);
    return { texte: pages.map((p) => `${SECRET} page ${p + 1}`).join("\n"), pagesTraitees: pages.length };
  },
  frein: async () => true,
  compter: (_t, _u, pages) => {
    pagesComptees.push(pages);
  },
};

const session = (userId: string, tenantId = A) => ({ tenantId, userId });

const relier = (userId: string, o: { tenantId?: string; fournisseur?: Fournisseur; identifiant?: string; portees?: string[] } = {}) =>
  enregistrerCompte({
    tenantId: o.tenantId ?? A,
    userId,
    fournisseur: o.fournisseur ?? "google",
    identite: { compte: `${userId.slice(0, 6)}@atelier.example`, nom: null, identifiant: o.identifiant ?? `sub-${userId}`, annuaire: "" },
    jetons: { acces: `jeton-de-${userId}`, rafraichissement: "renouvellement-d-essai", dureeSecondes: 3600, portees: o.portees ?? ["openid", PORTEE_DOSSIERS] },
    maintenant: new Date(),
  });

const lignes = async () => {
  const { rows } = await racine.query(
    `SELECT d.id, d.user_id, d.dossier, d.nom, d.lu_le, d.fichiers_lus, row_to_json(d)::text AS tout
       FROM dossiers_ouverts d WHERE d.tenant_id = ANY($1::uuid[]) ORDER BY d.ouvert_le, d.id`,
    [[A, B]],
  );
  return rows as Array<{ id: string; user_id: string; dossier: string; nom: string; lu_le: Date | null; fichiers_lus: number; tout: string }>;
};
const compteId = async (userId: string, fournisseur: Fournisseur = "google") =>
  (await racine.query<{ id: string }>("SELECT id FROM comptes_relies WHERE user_id = $1 AND fournisseur = $2", [userId, fournisseur])).rows[0]?.id;
const refuseParLaBase = (motif: string | RegExp) => (err: unknown) =>
  err instanceof Error && (typeof motif === "string" ? err.message.includes(motif) : motif.test(err.message));
const motif = async (essai: () => Promise<unknown>) =>
  essai().then(
    () => "aucun",
    (err: unknown) => (err instanceof RefusDesDossiers ? err.motif : `autre : ${err instanceof Error ? err.message : err}`),
  );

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
       ($1, $4, $6, 'Marie Durand', 'manager'), ($2, $4, $7, 'Paul Henry', 'employee'), ($3, $5, $8, 'Autre Dirigeant', 'manager')`,
    [MARIE, PAUL, AUTRE, A, B, `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );

  try {
    console.log("   — à qui elle est ouverte");

    await verifier("fermée par défaut : ouverte à la seule entreprise nommée — le rangement ouvert à tous ne l'ouvre pas", async () => {
      assert.equal(await dossiersOuvertsA("google", A), true);
      assert.equal(await dossiersOuvertsA("google", B), false, "le rangement Google ouvert à tous n'ouvre pas la lecture");
      assert.equal(await dossiersOuvertsA("microsoft", B), false);
      assert.deepEqual(await fournisseursDeDossiers(A), ["microsoft", "google"]);
      assert.deepEqual(await fournisseursDeDossiers(B), []);
      assert.equal(dossiersEnEssai("google", A), true);
      assert.deepEqual(await etatDesDossiers(session(AUTRE, B)), SANS_DOSSIERS);
    });

    await verifier("la liaison « dossiers » est un usage que la base admet, et qui revient avec son état", async () => {
      const { etat, temoin } = await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: MARIE, site: `${MARQUE}-a.node-os.fr`, portees: ["openid", PORTEE_DOSSIERS], usage: "dossiers" });
      const issue = await consommerLiaison("google", etat, temoin);
      assert.equal(issue.ok && issue.liaison.usage, "dossiers");
      await assert.rejects(
        racine.query(
          `INSERT INTO comptes_relies_etats (etat, fournisseur, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, expire_le, usage)
           VALUES ('gagenda.essai-usage', 'google', $1, $2, 'x', 'v', 'e', '{}', now() + interval '1 minute', 'lecture')`,
          [A, MARIE],
        ),
        refuseParLaBase("comptes_relies_etats_usage_check"),
      );
      // Un compte Dropbox ne sert toujours qu'au rangement.
      await assert.rejects(
        racine.query(
          `INSERT INTO comptes_relies_etats (etat, fournisseur, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, expire_le, usage)
           VALUES ('dbx.essai-usage', 'dropbox', $1, $2, 'x', 'v', 'e', '{}', now() + interval '1 minute', 'dossiers')`,
          [A, MARIE],
        ),
        refuseParLaBase("comptes_relies_etats_dropbox_fichiers"),
      );
    });

    console.log("   — relier n'ouvre rien");

    await verifier("⚠️  un compte relié qui PORTE de quoi lire tout un stockage ne montre rien tant qu'aucun dossier n'est coché", async () => {
      await relier(MARIE);
      assert.equal(await aDesDossiersOuverts(session(MARIE)), false, "aucun outil n'est déclaré à son assistant");
      assert.equal(await motif(() => chercherDansLesDossiers(session(MARIE), "dupont", 15, moyens)), "rien_d_ouvert");
      assert.equal(await motif(() => contenuDUnDossier(session(MARIE), { fournisseur: "google", id: "D_CLIENTS" }, moyens)), "introuvable");
      assert.equal(await motif(() => lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_CONTRAT" }, 1, moyens)), "introuvable");
      assert.equal(drive.journal.length + drive.telechargements.length, 0, "aucun appel ne part vers le stockage");
      assert.deepEqual(await lignes(), []);
      const etat = await etatDesDossiers(session(MARIE));
      assert.deepEqual(etat.comptes.google, { compte: `${MARIE.slice(0, 6)}@atelier.example`, rompue: false, permise: true, seul: true, dossiers: [] });
      assert.equal(etat.plafond, DOSSIERS_MAX);
    });

    await verifier("le rangement relié ne donne PAS de quoi lire : parcourir est refusé, et rien ne part", async () => {
      await relier(PAUL, { portees: ["openid", PORTEE_FICHIERS, PORTEE_AGENDA] });
      assert.equal(await motif(() => parcourir(session(PAUL), "google", null, moyens)), "autorisation");
      assert.equal((await etatDesDossiers(session(PAUL))).comptes.google?.permise, false);
      assert.equal(drive.journal.length, 0);
    });

    console.log("   — cocher un dossier");

    await verifier("le dossier est relu chez le fournisseur avec le VRAI jeton, et c'est son nom à lui qui est gardé", async () => {
      assert.deepEqual((await parcourir(session(MARIE), "google", null, moyens)).dossiers.slice(0, 2), [
        { id: "D_PLUS_0", nom: "Chantier 0" },
        { id: "D_PLUS_1", nom: "Chantier 1" },
      ]);
      assert.deepEqual(await ouvrir(session(MARIE), "google", "D_CLIENTS", moyens), { issue: "ouvert", nom: "Clients" });
      const [ligne] = await lignes();
      assert.deepEqual([ligne.user_id, ligne.dossier, ligne.nom, ligne.lu_le, ligne.fichiers_lus], [MARIE, "D_CLIENTS", "Clients", null, 0]);
      assert.equal(await aDesDossiersOuverts(session(MARIE)), true);
      assert.equal((await etatDesDossiers(session(MARIE))).comptes.google?.dossiers[0].nom, "Clients");
    });

    await verifier("cocher deux fois ne fait pas deux lignes — et le nom suit celui du fournisseur", async () => {
      drive.noeuds.get("D_CLIENTS")!.name = "Clients 2026";
      assert.deepEqual(await ouvrir(session(MARIE), "google", "D_CLIENTS", moyens), { issue: "deja", nom: "Clients 2026" });
      const toutes = await lignes();
      assert.deepEqual(toutes.map((l) => l.nom), ["Clients 2026"]);
    });

    await verifier("ni un fichier, ni un identifiant inventé, ni la racine ne s'ouvrent — et rien n'est écrit", async () => {
      assert.equal((await ouvrir(session(MARIE), "google", "F_CONTRAT", moyens)).issue, "introuvable");
      assert.equal((await ouvrir(session(MARIE), "google", "INVENTE", moyens)).issue, "introuvable");
      assert.equal((await ouvrir(session(MARIE), "google", "racine-du-drive", moyens)).issue, "racine");
      assert.equal((await lignes()).length, 1);
    });

    await verifier(`${DOSSIERS_MAX} dossiers au plus par compte : le suivant est refusé, et la base n'en a pas un de plus`, async () => {
      for (let i = 0; i < DOSSIERS_MAX - 1; i++) assert.equal((await ouvrir(session(MARIE), "google", `D_PLUS_${i}`, moyens)).issue, "ouvert", String(i));
      assert.equal((await ouvrir(session(MARIE), "google", `D_PLUS_${DOSSIERS_MAX}`, moyens)).issue, "plein");
      // ⚠️  Six clics AU MÊME INSTANT ne passent pas la borne non plus : le compte est pris sous verrou
      //     le temps de compter. (Par le dépôt, directement : passer par le jeton les ferait se suivre,
      //     et cacherait l'absence du verrou.)
      const [l1] = await lignes();
      await fermerDossier(A, MARIE, (await lignes()).at(-1)!.id);
      // Six connexions d'abord, déjà ouvertes : sans cela la première ouverture a fini avant que les
      // autres aient seulement joint la base, et l'essai réussirait AUSSI sans verrou.
      await Promise.all(Array.from({ length: 6 }, () => withTenant(A, (tx) => tx.query("SELECT pg_sleep(0.05)"))));
      const issues = await Promise.all(Array.from({ length: 6 }, (_, i) => ouvrirDossier(A, MARIE, "google", { dossier: `D_SIMULTANE_${i}`, nom: `Simultané ${i}` })));
      assert.deepEqual([...issues].sort(), ["ouvert", "plein", "plein", "plein", "plein", "plein"]);
      assert.equal((await lignes()).length, DOSSIERS_MAX);
      assert.equal(l1.dossier, "D_CLIENTS");
    });

    await verifier("⚠️  la borne est comptée SOUS VERROU : tant qu'un autre tient le compte, l'ouverture attend", async () => {
      await fermerDossier(A, MARIE, (await lignes()).at(-1)!.id);
      const tenu = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
      await tenu.connect();
      try {
        await tenu.query("BEGIN");
        // « FOR NO KEY UPDATE » : ce que prend une mise à jour du compte. Il n'arrête PAS une insertion,
        // qui ne demande qu'un verrou de clé — seulement qui veut le compte pour lui, comme le fait
        // l'ouverture. Sans son verrou, elle compterait et écrirait sans attendre : l'essai le voit
        // à coup sûr, là où six clics simultanés ne le montrent qu'une fois sur deux.
        await tenu.query("SELECT id FROM comptes_relies WHERE id = $1 FOR NO KEY UPDATE", [await compteId(MARIE)]);
        let finie = false;
        const ouverture = ouvrirDossier(A, MARIE, "google", { dossier: "D_ATTENDU", nom: "Attendu" }).then((issue) => {
          finie = true;
          return issue;
        });
        await new Promise((r) => setTimeout(r, 400));
        assert.equal(finie, false, "l'ouverture a compté sans attendre le verrou");
        await tenu.query("COMMIT");
        assert.equal(await ouverture, "ouvert");
      } finally {
        await tenu.query("ROLLBACK").catch(() => undefined);
        await tenu.end();
      }
      assert.equal((await lignes()).length, DOSSIERS_MAX);
    });

    console.log("   — ce que la base refuse d'elle-même");

    await verifier("⚠️  une ligne ne peut désigner le compte de Marie et la personne de Paul", async () => {
      await assert.rejects(
        racine.query("INSERT INTO dossiers_ouverts (compte_id, tenant_id, user_id, dossier, nom) VALUES ($1, $2, $3, 'D_VOLE', 'x')", [await compteId(MARIE), A, PAUL]),
        refuseParLaBase("dossiers_ouverts_compte_fk"),
      );
      // Ni rattacher le compte de Marie à une autre entreprise.
      await assert.rejects(
        racine.query("INSERT INTO dossiers_ouverts (compte_id, tenant_id, user_id, dossier, nom) VALUES ($1, $2, $3, 'D_VOLE', 'x')", [await compteId(MARIE), B, AUTRE]),
        refuseParLaBase("dossiers_ouverts_compte_fk"),
      );
    });

    await verifier("ni doublon, ni identifiant vide, ni compteur négatif", async () => {
      const compte = await compteId(MARIE);
      await assert.rejects(racine.query("INSERT INTO dossiers_ouverts (compte_id, tenant_id, user_id, dossier, nom) VALUES ($1, $2, $3, 'D_CLIENTS', 'x')", [compte, A, MARIE]), refuseParLaBase("dossiers_ouverts_un_par_compte"));
      await assert.rejects(racine.query("INSERT INTO dossiers_ouverts (compte_id, tenant_id, user_id, dossier, nom) VALUES ($1, $2, $3, '', 'x')", [compte, A, MARIE]), refuseParLaBase("dossiers_ouverts_dossier_check"));
      await assert.rejects(racine.query("UPDATE dossiers_ouverts SET fichiers_lus = -1 WHERE user_id = $1", [MARIE]), refuseParLaBase("dossiers_ouverts_fichiers_lus_check"));
    });

    console.log("   — à chacun les siens");

    await verifier("⚠️  Paul, dans la même entreprise, ne voit ni n'ouvre ni ne referme les dossiers de Marie", async () => {
      assert.deepEqual(await dossiersOuverts(A, PAUL, "google"), []);
      assert.equal(await aDesDossiersOuverts(session(PAUL)), false);
      assert.deepEqual((await etatDesDossiers(session(PAUL))).comptes.google?.dossiers, []);
      const [deMarie] = await lignes();
      assert.equal(await fermerDossier(A, PAUL, deMarie.id), false);
      assert.equal(await fermerLesDossiers(A, PAUL, "google"), 0);
      assert.equal((await lignes()).length, DOSSIERS_MAX);
      // Avec l'identifiant d'un dossier de Marie, son assistant n'obtient rien.
      await relier(PAUL);
      assert.equal(await motif(() => contenuDUnDossier(session(PAUL), { fournisseur: "google", id: "D_CLIENTS" }, moyens)), "introuvable");
      assert.equal(await motif(() => chercherDansLesDossiers(session(PAUL), "dupont", 15, moyens)), "rien_d_ouvert");
      assert.deepEqual((await comptesEtDossiers(A, PAUL)).map((c) => c.dossiers.length), [0]);
    });

    await verifier("l'autre entreprise ne voit aucune ligne, et le rôle d'exploitation ne lit pas la table", async () => {
      assert.equal((await withTenant(B, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM dossiers_ouverts"))).rows[0].n, 0);
      assert.equal((await withTenant(A, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM dossiers_ouverts"))).rows[0].n, DOSSIERS_MAX);
      // Une entreprise ne peut pas écrire une ligne chez une autre.
      await assert.rejects(
        withTenant(B, async (tx) => tx.query("INSERT INTO dossiers_ouverts (compte_id, tenant_id, user_id, dossier, nom) VALUES ($1, $2, $3, 'D_VOLE', 'x')", [await compteId(MARIE), A, MARIE])),
        refuseParLaBase(/row-level security|sécurité au niveau ligne/i),
      );
      await assert.rejects(exploitation.query("SELECT dossier, nom FROM dossiers_ouverts LIMIT 1"), refuseParLaBase(/permission denied|droit refusé/i));
      await assert.rejects(exploitation.query("SELECT count(*) FROM dossiers_ouverts"), refuseParLaBase(/permission denied|droit refusé/i));
    });

    console.log("   — ce que l'assistant lit, sous l'enclos");

    await verifier("chercher : sous les dossiers cochés seulement, avec le jeton de la personne — et une DATE pour toute trace", async () => {
      const lu = await chercherDansLesDossiers(session(MARIE), "dupont", 15, moyens);
      assert.deepEqual(lu.trouves.map((t) => t.element.id).sort(), ["D_DUPONT", "F_CONTRAT"]);
      assert.equal(lu.trouves.some((t) => t.element.id === "F_BILAN"), false, "le bilan est dans Compta, qui n'est pas coché");
      assert.equal(lu.trouves[0].dans.nom, "Clients 2026");
      const toutes = await lignes();
      assert.ok(toutes.every((l) => l.lu_le !== null && l.fichiers_lus === 0));
      assert.ok(toutes.every((l) => !l.tout.includes("dupont") && !l.tout.includes(NOM_SECRET)), "ni les mots cherchés, ni le nom de ce qui a été trouvé");
    });

    await verifier("lire : le texte est rendu, un fichier de plus au compteur de SON dossier — et rien du fichier n'est en base", async () => {
      const { lu } = await lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_CONTRAT" }, 1, moyens);
      assert.equal(lu.texte, `${SECRET} dupont`);
      const toutes = await lignes();
      assert.deepEqual(toutes.filter((l) => l.fichiers_lus > 0).map((l) => [l.dossier, l.fichiers_lus]), [["D_CLIENTS", 1]]);
      for (const l of toutes) assert.ok(!l.tout.includes(SECRET) && !l.tout.includes(NOM_SECRET), l.tout);
      // Ni dans le journal des appels au modèle, ni nulle part ailleurs dans ce que l'essai a écrit.
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM comptes_relies WHERE row_to_json(comptes_relies)::text LIKE $1", [`%${SECRET}%`]);
      assert.equal(rows[0].n, 0);
    });

    await verifier("un PDF : six pages par tranche, comptées ; la suite n'est pas un fichier de plus", async () => {
      await lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_LONG" }, 1, moyens);
      await lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_LONG" }, 3, moyens);
      assert.deepEqual(ocr, [[0, 1, 2, 3, 4, 5], [12, 13]]);
      assert.deepEqual(pagesComptees, [6, 2]);
      // « contrat cadre.pdf » est sous Dupont, lui-même sous Clients : c'est au dossier COCHÉ que le compte va.
      assert.equal((await lignes()).find((l) => l.dossier === "D_CLIENTS")?.fichiers_lus, 2);
    });

    await verifier("⚠️  hors de l'enclos : introuvable, pas téléchargé, pas compté", async () => {
      const avant = { telechargements: drive.telechargements.length, lus: (await lignes()).reduce((n, l) => n + l.fichiers_lus, 0) };
      assert.equal(await motif(() => lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_BILAN" }, 1, moyens)), "introuvable");
      assert.equal(await motif(() => contenuDUnDossier(session(MARIE), { fournisseur: "google", id: "D_COMPTA" }, moyens)), "introuvable");
      assert.equal(drive.telechargements.length, avant.telechargements);
      assert.equal((await lignes()).reduce((n, l) => n + l.fichiers_lus, 0), avant.lus);
    });

    console.log("   — ce que cela peut coûter");

    await verifier("le frein des PDF, sur la vraie base : vingt tranches par jour, puis plus rien", async () => {
      const { limit } = RATE_LIMITS.dossiersPdf;
      for (let i = 0; i < limit; i++) assert.equal(await MOYENS_REELS.frein("dossiersPdf", MARIE), true, String(i));
      assert.equal(await MOYENS_REELS.frein("dossiersPdf", MARIE), false);
      // Par PERSONNE : Paul n'en est pas privé.
      assert.equal(await MOYENS_REELS.frein("dossiersPdf", PAUL), true);
      assert.equal(await motif(() => lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_LONG" }, 2, { ...moyens, frein: MOYENS_REELS.frein })), "limite");
      assert.equal(ocr.length, 2, "le service de lecture n'a pas été rappelé");
    });

    await verifier("les pages lues sont comptées dans le coût de l'IA, à leur prix", async () => {
      MOYENS_REELS.compter(A, MARIE, 6);
      let ligne: { feature: string; model: string; cost_micros: string; price_known: boolean } | undefined;
      for (let i = 0; i < 40 && !ligne; i++) {
        await new Promise((r) => setTimeout(r, 50));
        ligne = (await racine.query("SELECT feature, model, cost_micros::text, price_known FROM llm_usage WHERE tenant_id = $1 AND user_id = $2", [A, MARIE])).rows[0];
      }
      assert.ok(ligne, "aucune ligne de coût");
      assert.deepEqual([ligne.feature, ligne.model, ligne.price_known], ["dossiers", "mistral-ocr-latest", true]);
      assert.ok(Number(ligne.cost_micros) > 10_000 && Number(ligne.cost_micros) < 40_000, ligne.cost_micros);
    });

    console.log("   — ce qui referme les dossiers");

    await verifier("un dossier décoché n'est plus lu à l'appel suivant", async () => {
      const clients = (await lignes()).find((l) => l.dossier === "D_CLIENTS")!;
      assert.equal(await fermerDossier(A, MARIE, clients.id), true);
      assert.equal(await fermerDossier(A, MARIE, clients.id), false);
      assert.equal(await motif(() => lireUnFichier(session(MARIE), { fournisseur: "google", id: "F_CONTRAT" }, 1, moyens)), "introuvable");
      assert.equal((await lignes()).length, DOSSIERS_MAX - 1);
    });

    await verifier("un compte qui sert à autre chose n'est pas « seul » — et tout refermer ne retire que les dossiers", async () => {
      await relier(MARIE, { portees: ["openid", PORTEE_DOSSIERS, PORTEE_AGENDA, PORTEE_RENDEZVOUS] });
      assert.equal((await etatDesDossiers(session(MARIE))).comptes.google?.seul, false, "le compte porte l'agenda");
      await relier(MARIE);
      await activerMiroir(A, MARIE, "google");
      assert.equal((await etatDesDossiers(session(MARIE))).comptes.google?.seul, false, "un miroir d'agenda s'appuie sur lui");
      await racine.query("DELETE FROM agenda_miroirs WHERE user_id = $1", [MARIE]);
      await demanderLaLecture(A, MARIE, "google");
      assert.equal((await etatDesDossiers(session(MARIE))).comptes.google?.seul, false, "la lecture de ses rendez-vous s'appuie sur lui");
      await racine.query("DELETE FROM rendezvous_lectures WHERE user_id = $1", [MARIE]);
      assert.equal((await etatDesDossiers(session(MARIE))).comptes.google?.seul, true);
      assert.equal(await fermerLesDossiers(A, MARIE, "google"), DOSSIERS_MAX - 1);
      assert.deepEqual(await lignes(), []);
      assert.equal(await aDesDossiersOuverts(session(MARIE)), false);
      assert.ok(await compteId(MARIE), "le compte, lui, est toujours relié");
    });

    await verifier("⚠️  relier un AUTRE compte referme les dossiers : ils étaient ceux de l'ancien stockage", async () => {
      await ouvrir(session(MARIE), "google", "D_CLIENTS", moyens);
      await relier(MARIE);
      assert.equal((await lignes()).length, 1, "le MÊME compte relié de nouveau garde ses dossiers");
      await relier(MARIE, { identifiant: "sub-d-un-autre-compte" });
      assert.deepEqual(await lignes(), []);
    });

    await verifier("chez Microsoft de même — et un stockage ne dit rien de l'autre", async () => {
      await relier(MARIE, { fournisseur: "microsoft", portees: ["openid", "Files.Read"] });
      assert.deepEqual(await ouvrir(session(MARIE), "microsoft", "M_CLIENTS", moyens), { issue: "ouvert", nom: "Clients" });
      await ouvrir(session(MARIE), "google", "D_CLIENTS", moyens);
      const lu = await chercherDansLesDossiers(session(MARIE), "devis", 15, moyens);
      assert.deepEqual(lu.trouves.map((t) => `${t.fournisseur}:${t.element.id}`), ["microsoft:MF_DEVIS"]);
      assert.equal(await fermerLesDossiers(A, MARIE, "microsoft"), 1);
      assert.deepEqual((await lignes()).map((l) => l.dossier), ["D_CLIENTS"]);
    });

    await verifier("délier le compte emporte ses dossiers ; une personne supprimée emporte les siens", async () => {
      await delierCompte(A, MARIE, "google");
      assert.deepEqual(await lignes(), []);
      await relier(PAUL);
      await ouvrir(session(PAUL), "google", "D_COMPTA", { ...moyens, explorateur: (_f, jeton) => explorateurGoogle(jeton, { json: fauxDriveDePaul.json }) });
      assert.equal((await lignes()).length, 1);
      await racine.query("DELETE FROM users WHERE id = $1", [PAUL]);
      assert.deepEqual(await lignes(), []);
    });

    await relier(MARIE);
    await ouvrir(session(MARIE), "google", "D_CLIENTS", moyens);
  } finally {
    await racine.query(`DELETE FROM rate_limits WHERE bucket = ANY($1::text[])`, [[`dossiersPdf:${MARIE}`, `dossiersPdf:${PAUL}`]]);
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM dossiers_ouverts WHERE tenant_id = ANY($1::uuid[])) AS dossiers,
              (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = ANY($1::uuid[])) AS comptes`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    assert.deepEqual(rows[0], { dossiers: 0, comptes: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses dossiers ouverts");
    reussies += 1;
  }
}

/** Le Drive de Paul : le sien, avec son jeton à lui. */
const fauxDriveDePaul = fauxDriveLu({ jeton: `jeton-de-${PAUL}` });
fauxDriveDePaul.dossier("D_COMPTA", "Compta de Paul");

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
