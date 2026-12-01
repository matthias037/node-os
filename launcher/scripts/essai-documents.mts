/**
 * Essai des Documents d'entreprise contre une VRAIE base, hors session.
 *
 * `npm test` rejoue le service avec un dépôt en mémoire : il ne voit ni une
 * politique de cloisonnement trop large, ni un droit laissé au rôle
 * d'exploitation, ni une requête SQL fausse, ni l'index de recherche. Ici
 * c'est le vrai code (`lib/documents-entreprise`) qui écrit dans PostgreSQL,
 * sous les vrais rôles et la RLS forcée, et sur un vrai dossier pour les
 * originaux.
 *
 * Reste un double : le service de lecture des PDF. Aucune page n'est payée.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     ESSAIS=documents ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";

import { withTenant } from "@/lib/db/tenant";
import { DEPOT_REEL, effacerLesOriginauxDe } from "@/lib/documents-entreprise/depot";
import { sansAccents } from "@/lib/documents-entreprise/regles";
import { RECHERCHE_REELLE } from "@/lib/documents-entreprise/depot";
import {
  MOYENS_REELS,
  RefusDeDocument,
  creerDossier,
  modifierDossier,
  rangerDocument,
  supprimerDossier,
  deposer,
  etatDesDocuments,
  original,
  retirer,
  type MoyensDesDocuments,
} from "@/lib/documents-entreprise/service";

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
const application = new Client({ connectionString: variable("DATABASE_URL") });

const A = randomUUID();
const B = randomUUID();
const MARIE = randomUUID();
const PAUL = randomUUID();
const AUTRE = randomUUID();
const MARQUE = `essai-documents-${A.slice(0, 8)}`;

// Les originaux vont dans un dossier jetable, jamais sur un vrai volume.
const VOLUME = mkdtempSync(path.join(tmpdir(), "nodeos-documents-"));
process.env.DOCUMENTS_DIR = VOLUME;
// Ouvert à A seulement.
process.env.DOCUMENTS_ENTREPRISE_ESPACES = A;

const pdf = (pages: number) => Buffer.from(`%PDF-1.4\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count ${pages} >>\nendobj\n%%EOF`);

const travaux: (() => Promise<void>)[] = [];
const apres = async () => {
  while (travaux.length) await travaux.shift()!();
};
const pagesComptees: number[] = [];

/** Le VRAI dépôt, le VRAI volume, la VRAIE ouverture — contre un faux service de lecture. */
const moyens: MoyensDesDocuments = {
  ...MOYENS_REELS,
  lecteurs: {
    pagesPdf: async (_o, _n, pages) => ({
      pages: pages.map((p) => ({
        numero: p + 1,
        texte: p === 2 ? "Article 7 — Rétractation. Le client dispose de quatorze jours ; les délais courent à réception." : `Page ${p + 1} sans intérêt.`,
      })),
      pagesTraitees: pages.length,
    }),
    image: async () => ({ texte: "Tarif", pages: 1 }),
  },
  frein: async () => true,
  compter: (_t, _u, pages) => void pagesComptees.push(pages),
  ensuite: (t) => void travaux.push(t),
};

const dirigeantA = { tenantId: A, userId: MARIE, plan: "pro_business" as const, isManager: true };
const salarieA = { ...dirigeantA, userId: PAUL, isManager: false };
const dirigeantB = { tenantId: B, userId: AUTRE, plan: "pro_business" as const, isManager: true };

const motif = (p: Promise<unknown>) =>
  p.then(
    () => "aucun",
    (err: unknown) => (err instanceof RefusDeDocument ? `${err.status}` : `autre : ${err instanceof Error ? err.message : err}`),
  );

async function main(): Promise<void> {
  await racine.connect();
  await exploitation.connect();
  await application.connect();
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'pro_business', $3), ($2, 'Autre Essai', 'pro_business', $4)`, [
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

  let cgv = "";
  try {
    console.log("   — à qui c'est ouvert");

    await verifier("ouvert à la seule entreprise nommée dans le réglage", async () => {
      assert.equal((await etatDesDocuments(dirigeantA, moyens)).peutDeposer, true);
      assert.equal(await motif(etatDesDocuments(dirigeantB, moyens)), "403");
    });

    console.log("   — le dépôt");

    await verifier("un PDF est rangé sur le volume, lu après la réponse, découpé en passages", async () => {
      const d = await deposer(dirigeantA, { nom: "CGV 2026.pdf", type: "application/pdf", octets: pdf(4) }, moyens);
      cgv = d.id;
      assert.equal(d.etat, "en_lecture");
      assert.ok(existsSync(path.join(VOLUME, A, d.id)), "l'original est sur le volume, sous <entreprise>/<document>");
      await apres();
      const lu = await DEPOT_REEL.un(A, d.id);
      assert.equal(lu?.etat, "lu");
      assert.equal(lu?.pagesLues, 4);
      assert.equal(lu?.deposePar, "Marie Durand");
      const { rows } = await racine.query("SELECT count(*)::int AS n, min(page) AS p1, max(page) AS p4 FROM documents_passages WHERE document_id = $1", [d.id]);
      assert.deepEqual(rows[0], { n: 4, p1: 1, p4: 4 });
    });

    await verifier("le compteur du mois a pris les pages, et la dépense est comptée", async () => {
      const { rows } = await racine.query("SELECT pages FROM documents_ocr_mois WHERE tenant_id = $1", [A]);
      assert.deepEqual(rows, [{ pages: 4 }]);
      assert.deepEqual(pagesComptees, [4]);
    });

    await verifier("l'index trouve « délai de rétractation » — pluriel, accents et majuscules compris", async () => {
      const trouves = await withTenant(A, async (tx) => {
        const { rows } = await tx.query<{ page: number }>(
          "SELECT page FROM documents_passages WHERE recherche @@ plainto_tsquery('french', $1)",
          [sansAccents("Délai de RÉTRACTATION")],
        );
        return rows.map((r) => r.page);
      });
      assert.deepEqual(trouves, [3]);
    });

    await verifier("un document sans pages (texte, Word, Excel) : lu, ses passages sans numéro de page", async () => {
      const d = await deposer(dirigeantA, { nom: "procédure.md", type: "text/markdown", octets: Buffer.from("# Procédure\n\nÉtape 1 : relire le devis.") }, moyens);
      await apres();
      assert.equal((await DEPOT_REEL.un(A, d.id))?.etat, "lu");
      const { rows } = await racine.query("SELECT page FROM documents_passages WHERE document_id = $1", [d.id]);
      assert.deepEqual(rows, [{ page: null }]);
      await retirer(dirigeantA, d.id, moyens);
    });

    await verifier("le même fichier deux fois : refusé par le service, et par la base si deux dépôts se croisent", async () => {
      assert.equal(await motif(deposer(dirigeantA, { nom: "copie.pdf", type: "application/pdf", octets: pdf(4) }, moyens)), "409");
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM documents_entreprise WHERE tenant_id = $1", [A]);
      assert.equal(rows[0].n, 1);
    });

    await verifier("un salarié lit et retélécharge, mais ne dépose ni ne retire", async () => {
      assert.equal((await original(salarieA, cgv, moyens)).octets.length, pdf(4).length);
      assert.equal(await motif(deposer(salarieA, { nom: "b.txt", type: "", octets: Buffer.from("b") }, moyens)), "403");
      assert.equal(await motif(retirer(salarieA, cgv, moyens)), "403");
    });

    console.log("   — le cloisonnement");

    await verifier("une autre entreprise ne voit, ne lit ni ne retire rien de A — même en visant son identifiant", async () => {
      assert.deepEqual(await DEPOT_REEL.lister(B), []);
      assert.equal(await DEPOT_REEL.un(B, cgv), null);
      assert.equal(await DEPOT_REEL.supprimer(B, cgv), null);
      assert.equal((await DEPOT_REEL.un(A, cgv))?.etat, "lu", "toujours là");
      const passages = await withTenant(B, async (tx) => (await tx.query("SELECT 1 FROM documents_passages")).rowCount);
      assert.equal(passages, 0);
    });

    await verifier("sans entreprise courante, le rôle de l'application ne voit aucune ligne", async () => {
      for (const table of ["documents_entreprise", "documents_passages", "documents_ocr_mois"]) {
        const { rows } = await application.query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(rows[0].n, 0, table);
      }
    });

    await verifier("le rôle d'exploitation compte les documents, mais n'en lit ni le nom ni le texte", async () => {
      const { rows } = await exploitation.query("SELECT count(*)::int AS n, sum(pages_lues)::int AS pages FROM documents_entreprise WHERE tenant_id = $1", [A]);
      assert.deepEqual(rows[0], { n: 1, pages: 4 });
      await assert.rejects(exploitation.query("SELECT nom FROM documents_entreprise"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT chemin FROM documents_entreprise"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT texte FROM documents_passages"), /permission denied/);
    });

    console.log("   — ce qui part");

    // ── Les dossiers (migration 095) ────────────────────────────────────────
    await verifier("un dossier réservé : ni son nom, ni ses documents, ni leurs passages pour qui n'y est pas", async () => {
      const direction = await creerDossier(dirigeantA, { nom: "Direction" }, moyens);
      await modifierDossier(dirigeantA, direction, { restreint: true, acces: [] }, moyens);
      const d = await deposer(dirigeantA, { nom: "salaires.txt", type: "text/plain", octets: Buffer.from("Le barème confidentiel des primes trimestrielles.") , dossierId: direction }, moyens);
      await apres();
      const paul = await etatDesDocuments(salarieA, moyens);
      assert.ok(!paul.dossiers.some((x) => x.id === direction), "le dossier est caché");
      assert.ok(!paul.documents.some((x) => x.id === d.id), "son document aussi");
      assert.equal(await motif(original(salarieA, d.id, moyens)), "404");
      const pourPaul = await RECHERCHE_REELLE.rechercher(A, "bareme primes trimestrielles", 5, "question", salarieA);
      const pourMarie = await RECHERCHE_REELLE.rechercher(A, "bareme primes trimestrielles", 5, "question", dirigeantA);
      const sansPersonne = await RECHERCHE_REELLE.rechercher(A, "bareme primes trimestrielles", 5, "question");
      assert.equal(pourPaul.length, 0, "l'assistant de Paul ne le trouve pas");
      assert.equal(pourMarie[0]?.dossier, "Direction", "celui du Dirigeant, si — avec son dossier");
      assert.equal(sansPersonne.length, 0, "sans personne dite : la racine seulement");
    });

    await verifier("accès donné à Paul : il voit le dossier et son assistant le cite", async () => {
      const direction = (await etatDesDocuments(dirigeantA, moyens)).dossiers.find((x) => x.nom === "Direction")!.id;
      await modifierDossier(dirigeantA, direction, { restreint: true, acces: [PAUL, AUTRE] }, moyens);
      const { rows } = await racine.query("SELECT user_id FROM documents_dossiers_acces WHERE dossier_id = $1", [direction]);
      assert.deepEqual(rows.map((r) => r.user_id), [PAUL], "un membre d'une AUTRE entreprise n'est jamais ajouté");
      assert.ok((await etatDesDocuments(salarieA, moyens)).dossiers.some((x) => x.id === direction));
      assert.equal((await RECHERCHE_REELLE.rechercher(A, "bareme primes trimestrielles", 5, "question", salarieA)).length, 1);
    });

    await verifier("un dossier plein ne se supprime pas ; vidé, si — et la base garde ses documents", async () => {
      const direction = (await etatDesDocuments(dirigeantA, moyens)).dossiers.find((x) => x.nom === "Direction")!.id;
      assert.equal(await motif(supprimerDossier(dirigeantA, direction, moyens)), "409");
      await assert.rejects(racine.query("DELETE FROM documents_dossiers WHERE id = $1", [direction]), /foreign key|violates/);
      const doc = (await etatDesDocuments(dirigeantA, moyens)).documents.find((x) => x.dossierId === direction)!;
      await rangerDocument(dirigeantA, doc.id, null, moyens);
      await supprimerDossier(dirigeantA, direction, moyens);
      assert.ok(!(await etatDesDocuments(dirigeantA, moyens)).dossiers.some((x) => x.id === direction));
    });

    await verifier("une autre entreprise ne voit pas les dossiers de A ; l'exploitation n'en lit pas le nom", async () => {
      await creerDossier(dirigeantA, { nom: "Commercial" }, moyens);
      const chezB = await withTenant(B, async (tx) => (await tx.query("SELECT 1 FROM documents_dossiers")).rowCount);
      assert.equal(chezB, 0, "la RLS borne les dossiers à leur entreprise");
      await assert.rejects(exploitation.query("SELECT nom FROM documents_dossiers"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT user_id FROM documents_dossiers_acces"), /permission denied/);
      const { rows } = await exploitation.query("SELECT count(*)::int AS n FROM documents_dossiers WHERE tenant_id = $1", [A]);
      assert.equal(rows[0].n, 1);
    });

    await verifier("la personne qui a déposé part : le document reste à l'entreprise", async () => {
      await racine.query("DELETE FROM users WHERE id = $1", [MARIE]);
      const d = await DEPOT_REEL.un(A, cgv);
      assert.equal(d?.etat, "lu");
      assert.equal(d?.deposePar, null);
    });

    await verifier("retirer : le document, ses passages et son original", async () => {
      const autre = { ...dirigeantA, userId: PAUL };
      await racine.query("UPDATE users SET role = 'manager' WHERE id = $1", [PAUL]);
      await retirer({ ...autre, isManager: true }, cgv, moyens);
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM documents_passages WHERE document_id = $1", [cgv]);
      assert.equal(rows[0].n, 0);
      assert.ok(!existsSync(path.join(VOLUME, A, cgv)));
    });

    await verifier("un mois compté reste compté : retirer ne rend pas les pages", async () => {
      const { rows } = await racine.query("SELECT pages FROM documents_ocr_mois WHERE tenant_id = $1", [A]);
      assert.deepEqual(rows, [{ pages: 4 }]);
    });
  } finally {
    // La suppression de l'entreprise : la cascade en base, et le dossier du volume.
    const d = await deposer({ ...dirigeantA, userId: PAUL }, { nom: "dernier.txt", type: "text/plain", octets: Buffer.from("x") }, moyens).catch(() => null);
    await apres();
    await racine.query(`DELETE FROM rate_limits WHERE bucket LIKE 'documentsDepot:%'`).catch(() => undefined);
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    await effacerLesOriginauxDe(A);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM documents_entreprise WHERE tenant_id = ANY($1::uuid[])) AS documents,
              (SELECT count(*)::int FROM documents_passages WHERE tenant_id = ANY($1::uuid[])) AS passages,
              (SELECT count(*)::int FROM documents_ocr_mois WHERE tenant_id = ANY($1::uuid[])) AS mois`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    await application.end();
    const restants = readdirSync(VOLUME);
    rmSync(VOLUME, { recursive: true, force: true });
    assert.ok(d, "un dernier document a été déposé avant la suppression");
    assert.deepEqual(rows[0], { documents: 0, passages: 0, mois: 0 }, "tout part avec l'entreprise");
    assert.deepEqual(restants, [], "et ses originaux avec elle");
    console.log("   ✔ une entreprise supprimée emporte ses documents, leurs passages, son compteur et ses originaux");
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
