/**
 * Essai des marchés publics du CRM contre une VRAIE base, hors session.
 *
 * `npm test` vérifie la requête, le tri et la lecture d'une annonce. Il ne voit
 * pas ce que PostgreSQL garde d'un réglage, ni si une entreprise lit les
 * décisions d'une autre, ni ce que la base refuse. Ici c'est le vrai code
 * (`lib/marches/suivis.ts`) qui lit et écrit, sous les vrais rôles et la RLS
 * forcée (migrations 075 et 076).
 *
 * La VEILLE (076) y est éprouvée aussi : ce qu'une personne a déjà vu, ce que
 * la tâche de fond retient d'un avis suivi, et ce qu'elle a le droit de lire en
 * travers des entreprises.
 *
 * L'ASSISTANT (079) de même : la fiche d'un avis, la même pour tous ; l'avis
 * « votre métier ? » et la phrase du métier, à chacun les siens ; ce que la
 * base refuse une seconde fois ; et la passe entière, avec le vrai dépôt — le
 * BOAMP et le modèle y sont remplacés, rien n'est payé. La tâche de fond y
 * tourne de bout en bout : le vrai service et le vrai point de sortie, devant
 * un faux BOAMP et un faux fournisseur qui comptent ce qu'on leur demande.
 *
 * Aucun réseau : cet essai ne lit pas le BOAMP. La lecture du portail est
 * éprouvée à part, contre un double (`tests/marches-boamp.test.mts`) ; ici
 * aussi `fetch` est remplacé, le temps de la tâche de fond de l'assistant.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=marches ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

import { recordLlmUsage } from "@/lib/llm/usage-recorder";
import { lireAnnonce, type Annonce } from "@/lib/marches/annonce";
import { preparerPourLEspace, type AtelierDeLAssistant } from "@/lib/marches/assistant/passe";
import { atelierDe, dernierBilanDeLAssistant, espacesActifs, lancerLAssistant, lireLAssistant, metierDe, preparerLEspace, preparerSiBesoin } from "@/lib/marches/assistant/service";
import { annoncesDuProfil, oublierLesAnnonces } from "@/lib/marches/boamp";
import { CONSIGNE_DE_LA_FICHE, CONSIGNE_DE_LA_PERTINENCE, VERSION_DE_FICHE, empreinteDuMetier, lireFaits } from "@/lib/marches/fiche";
import type { FaitsDuMarche, FicheDeMarche } from "@/lib/marches/fiche-type";
import { ecrireLeMetier, fichesDemandeesAujourdHui, garderLaFiche, garderLesPertinences, lireLeMetier, lireLesFiches, lireLesPertinences } from "@/lib/marches/fiches-depot";
import { bougesDepuis, nouveauxPour } from "@/lib/marches/nouveautes";
import { decider, enregistrerProfil, espacesQuiSuivent, lireProfil, lireSuivis, lireVus, marquerVus, noterLesSuites, oublierProfil, suiviDeLAffaire, suivisAVeiller } from "@/lib/marches/suivis";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant : lancez cet essai par ops/essai-connecteurs.sh.`);
  return valeur;
}

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
const application = new Client({ connectionString: variable("DATABASE_URL") });
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });

const A = randomUUID();
const B = randomUUID();
// Deux personnes chez A, une chez B.
const ALICE = randomUUID();
const ALBAN = randomUUID();
const BRUNO = randomUUID();
const MARQUE = `essai-marches-${A.slice(0, 8)}`;

/** Une requête de l'application, dans une transaction posée sur une entreprise — comme `withTenant`. */
async function commeEntreprise<T>(tenant: string | null, f: () => Promise<T>): Promise<T> {
  await application.query("BEGIN");
  try {
    if (tenant) await application.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant]);
    return await f();
  } finally {
    await application.query("ROLLBACK");
  }
}

const refuse = async (f: () => Promise<unknown>, motif: RegExp) => {
  await assert.rejects(f, (err: Error) => motif.test(err.message), `attendu : ${motif}`);
};

async function main() {
  await Promise.all([racine.connect(), application.connect(), exploitation.connect()]);
  await racine.query(
    `INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Menuiserie Essai', 'starter', $3), ($2, 'Autre Essai', 'freemium', $4)`,
    [A, B, `${MARQUE}-a.node-os.fr`, `${MARQUE}-b.node-os.fr`],
  );
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $4, $6, 'Alice Essai', 'manager'), ($2, $4, $7, 'Alban Essai', 'employee'), ($3, $5, $8, 'Bruno Essai', 'manager')`,
    [ALICE, ALBAN, BRUNO, A, B, `alice@${MARQUE}.test`, `alban@${MARQUE}.test`, `bruno@${MARQUE}.test`],
  );

  try {
    // ── Le réglage du tri ─────────────────────────────────────────────────
    await verifier("sans réglage, il n'y a pas de ligne : le tri sera déduit", async () => {
      assert.equal(await lireProfil(A), null);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_profils WHERE tenant_id = $1", [A])).rows[0].n, 0);
    });

    await verifier("le réglage est relu contre le référentiel avant d'être écrit", async () => {
      const ecrit = await enregistrerProfil(A, { descripteurs: [363, 222, 99999, "414"], departements: ["50", "01", "14", "zz"], types: ["TRAVAUX", "AUTRE"], siege: "014" });
      assert.deepEqual(ecrit, { descripteurs: [222, 363, 414], departements: ["1", "14", "50"], types: ["TRAVAUX"], siege: "14" });
      assert.deepEqual(await lireProfil(A), ecrit);
    });

    await verifier("le réglage d'une entreprise n'est pas celui d'une autre", async () => {
      assert.equal(await lireProfil(B), null);
      await enregistrerProfil(B, { descripteurs: [20], departements: [], types: [], siege: null });
      assert.deepEqual((await lireProfil(A))?.descripteurs, [222, 363, 414]);
      assert.deepEqual((await lireProfil(B))?.descripteurs, [20]);
    });

    await verifier("réglé une seconde fois, il remplace le premier — une ligne par entreprise", async () => {
      await enregistrerProfil(A, { descripteurs: [57, 74], departements: ["14"], types: [], siege: "14" });
      assert.deepEqual(await lireProfil(A), { descripteurs: [57, 74], departements: ["14"], types: [], siege: "14" });
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_profils WHERE tenant_id = $1", [A])).rows[0].n, 1);
    });

    await verifier("revenir au tri déduit retire la ligne, et rien d'autre", async () => {
      await oublierProfil(A);
      assert.equal(await lireProfil(A), null);
      assert.deepEqual((await lireProfil(B))?.descripteurs, [20]);
    });

    await verifier("la base refuse ce que l'écran ne propose pas", async () => {
      await refuse(() => racine.query("INSERT INTO marches_profils (tenant_id, types) VALUES ($1, ARRAY['AUTRE'])", [A]), /marches_profils_types/);
      await refuse(() => racine.query("INSERT INTO marches_profils (tenant_id, siege) VALUES ($1, 'Caen')", [A]), /marches_profils_siege|value too long/);
      await refuse(() => racine.query("INSERT INTO marches_profils (tenant_id, descripteurs) VALUES ($1, $2::integer[])", [A, Array.from({ length: 41 }, (_, i) => i + 1)]), /marches_profils_tailles/);
    });

    // ── Ce que l'équipe décide d'une annonce ──────────────────────────────
    await verifier("suivre une annonce garde son identifiant, l'affaire et la date limite — rien d'autre", async () => {
      assert.equal(await decider(A, { annonce: "26-97911", etat: "suivie", affaire: "CRM-DEAL-2026-00042", limite: "2026-11-13T11:00:00+00:00" }), true);
      assert.deepEqual([...(await lireSuivis(A)).entries()], [["26-97911", { etat: "suivie", affaire: "CRM-DEAL-2026-00042" }]]);
      const colonnes = (await racine.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'marches_suivis' ORDER BY ordinal_position")).rows.map((r) => r.column_name);
      assert.deepEqual(colonnes, ["tenant_id", "annonce", "etat", "affaire", "limite", "le", "suites", "bouge_le", "motif"]);
    });

    await verifier("écarter une annonce la marque pour toute l'entreprise, sans dire qui", async () => {
      await decider(A, { annonce: "26-97517", etat: "ecartee", limite: "2026-11-19T12:00:00+00:00" });
      const suivis = await lireSuivis(A);
      assert.deepEqual(suivis.get("26-97517"), { etat: "ecartee", affaire: null });
      assert.equal(suivis.size, 2);
    });

    await verifier("une annonce suivie puis écartée perd le nom de son affaire, et garde sa date limite", async () => {
      await decider(A, { annonce: "26-97911", etat: "ecartee" });
      assert.deepEqual((await lireSuivis(A)).get("26-97911"), { etat: "ecartee", affaire: null });
      const ligne = (await racine.query("SELECT limite FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-97911'", [A])).rows[0];
      assert.equal(new Date(ligne.limite).toISOString(), "2026-11-13T11:00:00.000Z");
    });

    await verifier("une annonce redevient neutre : sa ligne disparaît", async () => {
      await decider(A, { annonce: "26-97911", etat: null });
      assert.equal((await lireSuivis(A)).has("26-97911"), false);
      assert.equal((await lireSuivis(A)).size, 1);
    });

    await verifier("ce qui n'est pas un identifiant d'avis n'est pas écrit", async () => {
      for (const annonce of ["", "2026-97911", "26-97911; DROP TABLE marches_suivis", "abc"]) assert.equal(await decider(A, { annonce, etat: "ecartee" }), false);
      assert.equal((await lireSuivis(A)).size, 1);
      await refuse(() => racine.query("INSERT INTO marches_suivis (tenant_id, annonce, etat) VALUES ($1, 'abc', 'ecartee')", [A]), /marches_suivis_annonce_check/);
      await refuse(() => racine.query("INSERT INTO marches_suivis (tenant_id, annonce, etat) VALUES ($1, '26-1', 'vue')", [A]), /marches_suivis_etat_check/);
      await refuse(() => racine.query("INSERT INTO marches_suivis (tenant_id, annonce, etat, affaire) VALUES ($1, '26-2', 'ecartee', 'CRM-DEAL-1')", [A]), /marches_suivis_affaire/);
    });

    // ── Le cloisonnement ──────────────────────────────────────────────────
    await verifier("une entreprise ne lit ni n'écrit les décisions d'une autre", async () => {
      await decider(B, { annonce: "26-97517", etat: "suivie", affaire: "CRM-DEAL-2026-00007" });
      assert.deepEqual((await lireSuivis(A)).get("26-97517"), { etat: "ecartee", affaire: null });
      assert.deepEqual((await lireSuivis(B)).get("26-97517"), { etat: "suivie", affaire: "CRM-DEAL-2026-00007" });
      await commeEntreprise(B, async () => {
        assert.equal((await application.query("SELECT 1 FROM marches_suivis WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("SELECT 1 FROM marches_profils WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("UPDATE marches_suivis SET etat = 'suivie' WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("DELETE FROM marches_suivis WHERE tenant_id = $1", [A])).rowCount, 0);
      });
      await refuse(
        () => commeEntreprise(B, () => application.query("INSERT INTO marches_suivis (tenant_id, annonce, etat) VALUES ($1, '26-3', 'ecartee')", [A])),
        /row-level security/,
      );
    });

    await verifier("le marché d'une affaire se retrouve par le nom de l'affaire — chez soi seulement", async () => {
      await decider(A, { annonce: "26-90004", etat: "suivie", affaire: "CRM-DEAL-2026-00042", limite: "2026-11-19T10:00:00+00:00" });
      assert.deepEqual(await suiviDeLAffaire(A, "CRM-DEAL-2026-00042"), { annonce: "26-90004", limite: "2026-11-19T10:00:00.000Z", bouge: null });
      assert.deepEqual(await suiviDeLAffaire(A, "  CRM-DEAL-2026-00042  "), { annonce: "26-90004", limite: "2026-11-19T10:00:00.000Z", bouge: null });
      // L'affaire de l'entreprise B, vue depuis A : rien. Et réciproquement.
      assert.equal(await suiviDeLAffaire(A, "CRM-DEAL-2026-00007"), null);
      assert.equal(await suiviDeLAffaire(B, "CRM-DEAL-2026-00042"), null);
      // Ni une affaire inconnue, ni un nom vide, ni une tentative d'injection.
      for (const nom of ["", "   ", "CRM-DEAL-9999", "x' OR '1'='1"]) assert.equal(await suiviDeLAffaire(A, nom), null);
      // Une annonce qu'on n'a fait qu'écarter n'a pas d'affaire.
      assert.equal(await suiviDeLAffaire(A, "26-97517"), null);
      // On remet la table dans l'état que les vérifications suivantes attendent.
      await decider(A, { annonce: "26-90004", etat: null });
      assert.equal(await suiviDeLAffaire(A, "CRM-DEAL-2026-00042"), null);
    });

    await verifier("sans entreprise courante, l'application ne voit rien", async () => {
      await commeEntreprise(null, async () => {
        assert.equal((await application.query("SELECT 1 FROM marches_suivis")).rowCount, 0);
        assert.equal((await application.query("SELECT 1 FROM marches_profils")).rowCount, 0);
      });
    });

    await verifier("l'exploitation peut compter, pas lire le métier d'un client ni ses marchés", async () => {
      assert.ok((await exploitation.query("SELECT tenant_id, etat, le FROM marches_suivis")).rowCount! >= 2);
      assert.ok((await exploitation.query("SELECT tenant_id, modifie_le FROM marches_profils")).rowCount! >= 1);
      await refuse(() => exploitation.query("SELECT annonce FROM marches_suivis"), /permission denied/);
      await refuse(() => exploitation.query("SELECT affaire FROM marches_suivis"), /permission denied/);
      await refuse(() => exploitation.query("SELECT descripteurs FROM marches_profils"), /permission denied/);
      await refuse(() => exploitation.query("SELECT departements FROM marches_profils"), /permission denied/);
      await refuse(() => exploitation.query("DELETE FROM marches_suivis"), /permission denied/);
      // Les colonnes de la veille (076) n'ont pas été ouvertes : les numéros des suites désignent des avis.
      await refuse(() => exploitation.query("SELECT suites FROM marches_suivis"), /permission denied/);
      await refuse(() => exploitation.query("SELECT motif FROM marches_suivis"), /permission denied/);
    });

    // ── La veille : ce qu'une personne a déjà vu (076) ────────────────────
    await verifier("qui n'est jamais venu n'a rien vu — et n'a pas de ligne", async () => {
      const vus = await lireVus(A, ALICE);
      assert.equal(vus.vuLe, null);
      assert.equal(vus.vues.size, 0);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_vus")).rows[0].n, 0);
    });

    await verifier("une visite se retient : des numéros d'avis et une heure — rien d'autre", async () => {
      await marquerVus(A, ALICE, ["26-100", "26-101", "26-101", "pas un numéro", "26-99'; DROP TABLE marches_vus; --"]);
      const vus = await lireVus(A, ALICE);
      assert.deepEqual([...vus.vues].sort(), ["26-100", "26-101"]);
      assert.ok(vus.vuLe && Date.now() - Date.parse(vus.vuLe) < 60_000);
      const colonnes = (await racine.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'marches_vus' ORDER BY ordinal_position")).rows.map((r) => r.column_name);
      assert.deepEqual(colonnes, ["tenant_id", "user_id", "vues", "vu_le"]);
    });

    await verifier("la visite suivante garde ce qui avait été vu : un marché sorti de la liste puis revenu n'est pas « nouveau »", async () => {
      const avant = await lireVus(A, ALICE);
      await marquerVus(A, ALICE, ["26-102"], avant.vues);
      const apres = await lireVus(A, ALICE);
      assert.deepEqual([...apres.vues].sort(), ["26-100", "26-101", "26-102"]);
      assert.ok(apres.vuLe! >= avant.vuLe!);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_vus WHERE user_id = $1", [ALICE])).rows[0].n, 1);
      // Ce qui est nouveau pour elle, par le vrai calcul : le seul numéro qu'elle n'a jamais eu sous les yeux.
      assert.deepEqual(nouveauxPour([{ id: "26-100" }, { id: "26-102" }, { id: "26-200" }], apres.vues, new Map()), ["26-200"]);
    });

    await verifier("six cents numéros au plus : les plus récents restent, et la base refuse le six cent unième", async () => {
      const beaucoup = Array.from({ length: 700 }, (_, i) => `26-${10_000 + i}`);
      await marquerVus(A, ALBAN, beaucoup);
      const vues = (await lireVus(A, ALBAN)).vues;
      assert.equal(vues.size, 600);
      assert.ok(vues.has("26-10699") && vues.has("26-10100") && !vues.has("26-10099"));
      await refuse(() => racine.query("UPDATE marches_vus SET vues = $2::text[] WHERE user_id = $1", [ALBAN, Array.from({ length: 601 }, (_, i) => `26-${i}`)]), /marches_vus_taille/);
    });

    await verifier("chacun sa mémoire : ce qu'une personne a vu n'est pas ce que sa collègue a vu", async () => {
      assert.ok(!(await lireVus(A, ALICE)).vues.has("26-10699"));
      assert.ok(!(await lireVus(A, ALBAN)).vues.has("26-100"));
    });

    await verifier("⚠️  une entreprise ne lit ni n'écrit ce que les personnes d'une autre ont vu", async () => {
      // Une personne qui n'a pas encore de ligne, notée sous une AUTRE entreprise que la sienne : la base refuse.
      await refuse(() => marquerVus(A, BRUNO, ["26-666"]), /marches_vus_user_fk/);
      await marquerVus(B, BRUNO, ["26-500"]);
      // La personne d'une autre entreprise, demandée sous la mienne : rien.
      assert.equal((await lireVus(A, BRUNO)).vuLe, null);
      assert.equal((await lireVus(B, ALICE)).vuLe, null);
      // Et quand elle a déjà sa ligne : l'écriture venue d'ailleurs ne lève pas, mais ne touche RIEN (mesuré sur cette
      // base : la ligne existante n'est pas de cette entreprise, la mise à jour ne s'applique pas).
      await marquerVus(A, BRUNO, ["26-667"]);
      await marquerVus(B, ALICE, ["26-666"]);
      const lignes = (await racine.query("SELECT user_id, tenant_id, vues FROM marches_vus WHERE user_id = ANY($1::uuid[]) ORDER BY tenant_id", [[ALICE, BRUNO]])).rows;
      assert.deepEqual(lignes.map((l) => [l.user_id, l.tenant_id]).sort(), [[ALICE, A], [BRUNO, B]].sort());
      assert.deepEqual(lignes.find((l) => l.user_id === BRUNO).vues, ["26-500"]);
      assert.ok(!(await lireVus(A, ALICE)).vues.has("26-666"));
      await commeEntreprise(B, async () => {
        assert.equal((await application.query("SELECT 1 FROM marches_vus WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("UPDATE marches_vus SET vues = '{}' WHERE tenant_id = $1", [A])).rowCount, 0);
      });
      await refuse(() => commeEntreprise(B, () => application.query("INSERT INTO marches_vus (tenant_id, user_id) VALUES ($1, $2)", [A, ALBAN])), /row-level security/);
      // Même la politique contournée, la ligne ne peut pas rattacher une personne à l'entreprise d'une autre.
      await racine.query("DELETE FROM marches_vus WHERE user_id = $1", [BRUNO]);
      await refuse(() => racine.query("INSERT INTO marches_vus (tenant_id, user_id) VALUES ($1, $2)", [A, BRUNO]), /marches_vus_user_fk/);
      await commeEntreprise(null, async () => assert.equal((await application.query("SELECT 1 FROM marches_vus")).rowCount, 0));
    });

    await verifier("⚠️  le cloisonnement est FORCÉ sur les trois tables : même le propriétaire des tables y est soumis", async () => {
      const tables = (await racine.query("SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1::text[]) ORDER BY relname", [["marches_profils", "marches_suivis", "marches_vus"]])).rows;
      assert.deepEqual(tables.map((t) => [t.relname, t.relrowsecurity, t.relforcerowsecurity]), [["marches_profils", true, true], ["marches_suivis", true, true], ["marches_vus", true, true]]);
    });

    await verifier("⚠️  l'application ne peut pas effacer une visite ; l'exploitation peut compter, pas savoir quels avis une personne a regardés", async () => {
      await refuse(() => commeEntreprise(A, () => application.query("DELETE FROM marches_vus WHERE user_id = $1", [ALICE])), /permission denied/);
      assert.ok((await exploitation.query("SELECT tenant_id, vu_le FROM marches_vus")).rowCount! >= 2);
      await refuse(() => exploitation.query("SELECT vues FROM marches_vus"), /permission denied/);
      await refuse(() => exploitation.query("SELECT user_id FROM marches_vus"), /permission denied/);
      await refuse(() => exploitation.query("UPDATE marches_vus SET vu_le = now()"), /permission denied/);
    });

    // ── La veille : ce que la tâche de fond retient d'un avis suivi (076) ──
    await verifier("« Suivre » retient les suites déjà parues ; un second « Suivre » qui n'a rien pu lire ne les oublie pas", async () => {
      await decider(A, { annonce: "26-90004", etat: "suivie", affaire: "CRM-DEAL-2026-00042", limite: "2026-11-19T10:00:00+00:00", suites: ["26-91000", "26-91000", "n'importe quoi"] });
      const lue = async () => (await racine.query("SELECT suites FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-90004'", [A])).rows[0].suites;
      assert.deepEqual(await lue(), ["26-91000"]);
      await decider(A, { annonce: "26-90004", etat: "suivie", affaire: "CRM-DEAL-2026-00042", limite: "2026-11-19T10:00:00+00:00" });
      assert.deepEqual(await lue(), ["26-91000"]);
      // Écarter ne garde pas de suites : il n'y a plus rien à veiller.
      await decider(A, { annonce: "26-97517", etat: "ecartee", suites: ["26-91001"] });
      assert.deepEqual((await racine.query("SELECT suites FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-97517'", [A])).rows[0].suites, []);
    });

    await verifier("ce que la veille lit : les avis SUIVIS qui ont une affaire, avec leur date gardée et leurs suites", async () => {
      const aVeiller = await suivisAVeiller(A);
      assert.deepEqual(aVeiller.map((s) => [s.annonce, s.affaire, s.limite, s.suites]), [["26-90004", "CRM-DEAL-2026-00042", "2026-11-19T10:00:00.000Z", ["26-91000"]]]);
      assert.ok(Date.now() - Date.parse(aVeiller[0].le) < 60_000);
      assert.deepEqual((await suivisAVeiller(B)).map((s) => s.annonce), ["26-97517"]);
    });

    await verifier("un marché clos depuis plus de quatre mois n'est plus veillé", async () => {
      await racine.query(
        `INSERT INTO marches_suivis (tenant_id, annonce, etat, affaire, limite, le) VALUES
           ($1, '25-200', 'suivie', 'CRM-DEAL-VIEUX', now() - interval '121 days', now() - interval '200 days'),
           ($1, '25-201', 'suivie', 'CRM-DEAL-RECENT', now() - interval '119 days', now() - interval '200 days'),
           ($1, '25-202', 'suivie', 'CRM-DEAL-SANS-DATE', NULL, now() - interval '119 days')`,
        [A],
      );
      assert.deepEqual((await suivisAVeiller(A)).map((s) => s.annonce).sort(), ["25-201", "25-202", "26-90004"]);
      await racine.query("DELETE FROM marches_suivis WHERE tenant_id = $1 AND annonce LIKE '25-2%'", [A]);
    });

    await verifier("la veille retient : les suites traitées, la date en vigueur, et ce qui a bougé", async () => {
      await noterLesSuites(A, "26-90004", { suites: ["26-91000", "26-92000"], limite: "2026-12-03T12:00:00.000Z", motif: "rectifie" });
      const ligne = (await racine.query("SELECT suites, limite, bouge_le, motif FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-90004'", [A])).rows[0];
      assert.deepEqual(ligne.suites, ["26-91000", "26-92000"]);
      assert.equal(new Date(ligne.limite).toISOString(), "2026-12-03T12:00:00.000Z");
      assert.equal(ligne.motif, "rectifie");
      assert.ok(Date.now() - new Date(ligne.bouge_le).getTime() < 60_000);
      // L'affaire le dit, et la liste aussi.
      const suivi = await suiviDeLAffaire(A, "CRM-DEAL-2026-00042");
      assert.equal(suivi?.limite, "2026-12-03T12:00:00.000Z");
      assert.equal(suivi?.bouge?.motif, "rectifie");
      assert.equal((await lireSuivis(A)).get("26-90004")?.bouge?.motif, "rectifie");
    });

    await verifier("une passe qui n'a rien à dire retient ses suites sans toucher à la date ni à ce qui avait bougé", async () => {
      const avant = (await racine.query("SELECT bouge_le FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-90004'", [A])).rows[0].bouge_le;
      await noterLesSuites(A, "26-90004", { suites: ["26-91000", "26-92000", "26-93000"] });
      const ligne = (await racine.query("SELECT suites, limite, bouge_le, motif FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-90004'", [A])).rows[0];
      assert.deepEqual(ligne.suites, ["26-91000", "26-92000", "26-93000"]);
      assert.equal(new Date(ligne.limite).toISOString(), "2026-12-03T12:00:00.000Z");
      assert.equal(ligne.motif, "rectifie");
      assert.equal(new Date(ligne.bouge_le).getTime(), new Date(avant).getTime());
    });

    await verifier("ce qui a bougé depuis la dernière visite d'une personne, par le vrai calcul", async () => {
      const suivis = await lireSuivis(A);
      const maintenant = new Date();
      // Alice est venue AVANT que l'avis bouge ; Alban n'est jamais venu ici (sa ligne date de tout à l'heure, mais d'avant aussi).
      assert.deepEqual(bougesDepuis(suivis, (await lireVus(A, ALICE)).vuLe, maintenant).map((b) => [b.annonce, b.affaire, b.motif]), [["26-90004", "CRM-DEAL-2026-00042", "rectifie"]]);
      // Elle revient : la visite est notée, il n'y a plus rien à lui redire.
      await marquerVus(A, ALICE, ["26-100"], (await lireVus(A, ALICE)).vues);
      assert.deepEqual(bougesDepuis(suivis, (await lireVus(A, ALICE)).vuLe, maintenant), []);
    });

    await verifier("⚠️  la veille ne ranime pas un avis écarté entre-temps, et n'écrit pas chez un autre", async () => {
      await noterLesSuites(A, "26-97517", { suites: ["26-94000"], motif: "annule" });
      const ecarte = (await racine.query("SELECT etat, suites, motif FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-97517'", [A])).rows[0];
      assert.deepEqual([ecarte.etat, ecarte.suites, ecarte.motif], ["ecartee", [], null]);
      // Le même numéro est SUIVI chez B : noté sous A, rien ne bouge chez B.
      const chezB = (await racine.query("SELECT suites, motif FROM marches_suivis WHERE tenant_id = $1 AND annonce = '26-97517'", [B])).rows[0];
      assert.deepEqual([chezB.suites, chezB.motif], [[], null]);
      await noterLesSuites(A, "pas un numéro", { suites: ["26-94000"], motif: "annule" });
    });

    await verifier("la base refuse un motif inconnu, un motif sans date, et soixante et une suites", async () => {
      const sur = "WHERE tenant_id = $1 AND annonce = '26-90004'";
      await refuse(() => racine.query(`UPDATE marches_suivis SET motif = 'bizarre' ${sur}`, [A]), /marches_suivis_motif/);
      await refuse(() => racine.query(`UPDATE marches_suivis SET motif = NULL ${sur}`, [A]), /marches_suivis_bouge/);
      await refuse(() => racine.query(`UPDATE marches_suivis SET suites = $2::text[] ${sur}`, [A, Array.from({ length: 61 }, (_, i) => `26-${i}`)]), /marches_suivis_suites/);
      // Le vrai code, lui, ne garde que les soixante plus récentes : il ne se heurte jamais à ce refus.
      await noterLesSuites(A, "26-90004", { suites: Array.from({ length: 80 }, (_, i) => `26-${20_000 + i}`) });
      const gardees = (await racine.query(`SELECT suites FROM marches_suivis ${sur}`, [A])).rows[0].suites;
      assert.equal(gardees.length, 60);
      assert.deepEqual([gardees[0], gardees[59]], ["26-20020", "26-20079"]);
    });

    await verifier("⚠️  la seule lecture en travers des entreprises : lesquelles suivent un marché — rien de ce qu'elles suivent", async () => {
      const espaces = await espacesQuiSuivent();
      assert.ok(espaces.includes(A) && espaces.includes(B));
      // Une entreprise qui n'a fait qu'écarter des avis n'est pas veillée.
      await racine.query("UPDATE marches_suivis SET etat = 'ecartee', affaire = NULL WHERE tenant_id = $1", [B]);
      assert.ok(!(await espacesQuiSuivent()).includes(B));
      await racine.query("UPDATE marches_suivis SET etat = 'suivie', affaire = 'CRM-DEAL-2026-00007' WHERE tenant_id = $1", [B]);
    });

    await verifier("la purge retire ce qu'une personne a vu treize mois après sa dernière visite, et seulement cela", async () => {
      await racine.query("UPDATE marches_vus SET vu_le = now() - interval '14 months' WHERE user_id = $1", [ALBAN]);
      // La condition est celle d'`ops/purger-donnees-perimees.sh`, mot pour mot.
      const partis = await racine.query("DELETE FROM marches_vus WHERE vu_le < now() - interval '13 months' RETURNING user_id");
      assert.deepEqual(partis.rows.map((r) => r.user_id), [ALBAN]);
      assert.ok((await lireVus(A, ALICE)).vuLe);
      // Revenu après la purge, tout est « nouveau » pour lui — ce qui est vrai.
      assert.equal((await lireVus(A, ALBAN)).vuLe, null);
    });

    await verifier("quand une personne quitte l'entreprise, ce qu'elle avait vu part avec elle", async () => {
      await marquerVus(A, ALBAN, ["26-100"]);
      await racine.query("DELETE FROM users WHERE id = $1", [ALBAN]);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_vus WHERE user_id = $1", [ALBAN])).rows[0].n, 0);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_vus WHERE user_id = $1", [ALICE])).rows[0].n, 1);
      // On remet la table des décisions dans l'état que les vérifications suivantes attendent.
      await decider(A, { annonce: "26-90004", etat: null });
    });

    // ── L'assistant : ce qu'il écrit d'avance d'un avis (079) ─────────────
    const FAITS: FaitsDuMarche = { montant: "150 000 € estimés", duree: "48 mois", lots: 3, jugement: { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" }, visite: true };
    const fiche = (titre: string): FicheDeMarche => ({ titre, enClair: `La commune fait poser ${titre.toLowerCase()}.`, pourQui: "Pour un menuisier", faits: FAITS });
    const sansTexte: FicheDeMarche = { titre: "", enClair: "", pourQui: "", faits: FAITS };
    const avis = (id: string): Annonce => lireAnnonce({ idweb: id, objet: `Marché ${id}`, nomacheteur: "Commune d'Essai", dateparution: "2026-10-01", datelimitereponse: "2026-11-06T12:00:00+01:00", famille: "FNS", type_marche: ["TRAVAUX"], descripteur_code: [222], descripteur_libelle: ["Menuiserie"], code_departement: ["14"] })!;
    const PROFIL = { descripteurs: [222], departements: [], types: [], siege: null };
    const PHRASE_A = "Menuiserie : fabrication et pose de fenêtres.";
    const compte = async (requete: string, params: unknown[] = []): Promise<number> => (await racine.query(requete, params)).rows[0].n;

    await verifier("une fiche gardée se relit telle quelle : trois textes, les faits lus par le code, la consigne, un essai", async () => {
      assert.equal((await lireLesFiches(["26-70001"])).size, 0);
      await garderLaFiche("26-70001", fiche("Fenêtres de l'école"), VERSION_DE_FICHE, "2026-11-06");
      assert.deepEqual((await lireLesFiches(["26-70001", "26-70001", "pas un numéro"])).get("26-70001"), { fiche: fiche("Fenêtres de l'école"), version: VERSION_DE_FICHE, essais: 1 });
      const colonnes = (await racine.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'marches_fiches' ORDER BY ordinal_position")).rows.map((r) => r.column_name);
      assert.deepEqual(colonnes, ["annonce", "titre", "en_clair", "pour_qui", "faits", "echeance", "version", "essais", "ecrite_le"]);
      assert.equal((await racine.query("SELECT to_char(echeance, 'YYYY-MM-DD') AS jour FROM marches_fiches WHERE annonce = '26-70001'")).rows[0].jour, "2026-11-06");
      // Ni un numéro qui n'en est pas un, ni une date qui n'en est pas une ne font tomber l'écriture.
      await garderLaFiche("pas un numéro", fiche("Portes"), VERSION_DE_FICHE, "2026-11-06");
      await garderLaFiche("26-70007", fiche("Portes"), VERSION_DE_FICHE, "le 6 novembre");
      assert.equal((await racine.query("SELECT echeance FROM marches_fiches WHERE annonce = '26-70007'")).rows[0].echeance, null);
      assert.equal(await compte("SELECT count(*)::int AS n FROM marches_fiches WHERE annonce LIKE '26-7000%'"), 2);
    });

    await verifier("la fiche est la même pour toutes les entreprises : aucune n'y figure, et elle se lit sans entreprise courante", async () => {
      for (const entreprise of [null, A, B]) {
        await commeEntreprise(entreprise, async () => assert.equal((await application.query("SELECT 1 FROM marches_fiches WHERE annonce = '26-70001'")).rowCount, 1));
      }
      assert.equal((await racine.query("SELECT relrowsecurity FROM pg_class WHERE relname = 'marches_fiches'")).rows[0].relrowsecurity, false);
    });

    await verifier("redemandée pour la même consigne, elle compte un essai de plus ; pour une consigne nouvelle, le compte repart", async () => {
      const lue = async () => (await lireLesFiches(["26-70002"])).get("26-70002")!;
      await garderLaFiche("26-70002", sansTexte, VERSION_DE_FICHE, null);
      assert.deepEqual(await lue(), { fiche: sansTexte, version: VERSION_DE_FICHE, essais: 1 });
      await garderLaFiche("26-70002", sansTexte, VERSION_DE_FICHE, null);
      assert.equal((await lue()).essais, 2);
      await garderLaFiche("26-70002", sansTexte, VERSION_DE_FICHE + 1, null);
      assert.deepEqual([(await lue()).version, (await lue()).essais], [VERSION_DE_FICHE + 1, 1]);
      // Douze demandes de suite : le compte s'arrête à neuf, la base ne refuse rien.
      for (let i = 0; i < 12; i += 1) await garderLaFiche("26-70002", sansTexte, VERSION_DE_FICHE + 1, null);
      assert.equal((await lue()).essais, 9);
    });

    await verifier("⚠️  refusée puis écrite : la fiche réécrite remplace la première — ses textes, ses faits, sa date limite, sa date d'écriture", async () => {
      const jourLimite = async () => (await racine.query("SELECT to_char(echeance, 'YYYY-MM-DD') AS jour FROM marches_fiches WHERE annonce = '26-70013'")).rows[0].jour;
      await garderLaFiche("26-70013", sansTexte, VERSION_DE_FICHE, "2026-11-06");
      await racine.query("UPDATE marches_fiches SET ecrite_le = now() - interval '3 days' WHERE annonce = '26-70013'");
      const demandeesAvant = await fichesDemandeesAujourdHui();
      const ecrite = { ...fiche("Portes de l'école"), faits: { ...FAITS, lots: 5, visite: false } };
      await garderLaFiche("26-70013", ecrite, VERSION_DE_FICHE, "2026-12-01");
      assert.deepEqual((await lireLesFiches(["26-70013"])).get("26-70013"), { fiche: ecrite, version: VERSION_DE_FICHE, essais: 2 });
      assert.equal(await jourLimite(), "2026-12-01");
      // Réécrite aujourd'hui, elle compte dans le plafond d'aujourd'hui : c'est bien un appel de plus au modèle.
      assert.equal(await fichesDemandeesAujourdHui(), demandeesAvant + 1);
    });

    await verifier("des faits qui n'ont pas en base la forme attendue ne sont pas rendus tels quels", async () => {
      await racine.query(`INSERT INTO marches_fiches (annonce, titre, en_clair, version, faits) VALUES ('26-70014', 'Portes de la salle', 'La commune fait poser des portes.', $1, $2::jsonb)`, [
        VERSION_DE_FICHE,
        JSON.stringify({ montant: 150_000, duree: ["48 mois"], lots: "3", jugement: "60 %", visite: "oui", intrus: "une clé de trop" }),
      ]);
      assert.deepEqual((await lireLesFiches(["26-70014"])).get("26-70014")?.fiche.faits, { montant: "", duree: "", lots: 0, jugement: { valeur: "", precision: "" }, visite: false });
    });

    await verifier("⚠️  la base refuse, une seconde fois, ce qui a la forme d'une personne — et ce qui n'est pas une fiche", async () => {
      const ecrire = (colonnes: string, valeurs: string, params: unknown[] = []) => racine.query(`INSERT INTO marches_fiches (annonce, version${colonnes}) VALUES ('26-70009', 1${valeurs})`, params);
      await refuse(() => ecrire(", titre", ", 'Écrire à achats@mairie-essai.example'"), /marches_fiches_sans_personne/);
      await refuse(() => ecrire(", en_clair", ", 'Voir __PII_EMAIL_1__ pour le dossier'"), /marches_fiches_sans_personne/);
      await refuse(() => ecrire(", pour_qui", ", 'Pour x@y'"), /marches_fiches_sans_personne/);
      await refuse(() => ecrire(", essais", ", 10"), /marches_fiches_essais_check/);
      await refuse(() => ecrire(", faits", ", '[]'::jsonb"), /marches_fiches_faits/);
      await refuse(() => ecrire(", faits", ", $1::jsonb", [JSON.stringify({ montant: "é".repeat(2_100) })]), /marches_fiches_faits/);
      await refuse(() => racine.query("INSERT INTO marches_fiches (annonce, version) VALUES ('2026-1', 1)"), /marches_fiches_annonce_check/);
      await refuse(() => racine.query("INSERT INTO marches_fiches (annonce, version) VALUES ('26-70009', 0)"), /marches_fiches_version_check/);
      // Par le vrai code aussi : la fiche n'est pas écrite, et l'erreur REMONTE — c'est elle qui fait compter l'essai à la passe.
      await refuse(() => garderLaFiche("26-70009", { ...fiche("Fenêtres"), enClair: "La commune fait poser des fenêtres, tarif @ l'unité." }, VERSION_DE_FICHE, null), /marches_fiches_sans_personne/);
      assert.equal((await lireLesFiches(["26-70009"])).size, 0);
    });

    await verifier("⚠️  les faits que le code écrit tiennent dans la borne de la base, même tout en caractères de trois octets", async () => {
      const pire = lireFaits({ montant: "€".repeat(500), duree: "€".repeat(500), lots: 999, jugement: { valeur: "€".repeat(500), precision: "€".repeat(500) }, visite: true });
      await garderLaFiche("26-70008", { titre: "é".repeat(111), enClair: "é".repeat(321), pourQui: "é".repeat(161), faits: pire }, VERSION_DE_FICHE, "2026-11-06");
      assert.deepEqual((await lireLesFiches(["26-70008"])).get("26-70008")?.fiche.faits, pire);
      const taille = await compte("SELECT pg_column_size(faits)::int AS n FROM marches_fiches WHERE annonce = '26-70008'");
      assert.ok(taille <= 2_000, `taille gardée : ${taille}`);
    });

    await verifier("⚠️  l'application ne peut pas effacer une fiche : c'est la purge qui les retire", async () => {
      await refuse(() => commeEntreprise(null, () => application.query("DELETE FROM marches_fiches")), /permission denied/);
      await refuse(() => commeEntreprise(A, () => application.query("DELETE FROM marches_fiches WHERE annonce = '26-70001'")), /permission denied/);
      await refuse(() => commeEntreprise(A, () => application.query("TRUNCATE marches_fiches")), /permission denied/);
    });

    await verifier("ce qui a été demandé au modèle aujourd'hui se compte, fiches refusées comprises — pas ce qui l'a été hier", async () => {
      const avant = await fichesDemandeesAujourdHui();
      assert.ok(avant >= 4);
      await garderLaFiche("26-70003", fiche("Portes de la salle"), VERSION_DE_FICHE, "2026-12-01");
      assert.equal(await fichesDemandeesAujourdHui(), avant + 1);
      await garderLaFiche("26-70005", sansTexte, VERSION_DE_FICHE, null);
      assert.equal(await fichesDemandeesAujourdHui(), avant + 2);
      await racine.query("UPDATE marches_fiches SET ecrite_le = now() - interval '1 day' WHERE annonce IN ('26-70003', '26-70005')");
      assert.equal(await fichesDemandeesAujourdHui(), avant);
    });

    // ── L'assistant : « votre métier ? », pour chaque entreprise (079) ─────
    await verifier("la phrase du métier : nettoyée, bornée, une ligne par entreprise ; vide, elle s'efface", async () => {
      assert.equal(await lireLeMetier(A), "");
      assert.equal(await ecrireLeMetier(A, "  Agence web\n et logiciels\tde gestion  "), "Agence web et logiciels de gestion");
      assert.equal(await lireLeMetier(A), "Agence web et logiciels de gestion");
      assert.equal((await ecrireLeMetier(A, "x".repeat(900))).length, 400);
      assert.equal(await compte("SELECT count(*)::int AS n FROM marches_metiers WHERE tenant_id = $1", [A]), 1);
      assert.equal(await ecrireLeMetier(A, "   "), "");
      assert.equal(await compte("SELECT count(*)::int AS n FROM marches_metiers WHERE tenant_id = $1", [A]), 0);
      assert.equal(await ecrireLeMetier(A, 42), "");
      assert.equal(await ecrireLeMetier(A, PHRASE_A), PHRASE_A);
      assert.equal(await lireLeMetier(B), "");
      await refuse(() => racine.query("INSERT INTO marches_metiers (tenant_id, phrase) VALUES ($1, '   ')", [B]), /marches_metiers_phrase_check/);
      await refuse(() => racine.query("INSERT INTO marches_metiers (tenant_id, phrase) VALUES ($1, $2)", [B, "x".repeat(401)]), /value too long/);
    });

    const metierA = await metierDe(A, PROFIL);
    const EMPREINTE_A = empreinteDuMetier(metierA);

    await verifier("les avis d'une entreprise : gardés, relus, remplacés quand le métier change", async () => {
      assert.equal(metierA.phrase, PHRASE_A);
      assert.deepEqual(metierA.metiers, ["Menuiserie"]);
      // Un code que le référentiel ne connaît pas n'a pas de nom : il ne part pas au modèle comme un métier.
      assert.deepEqual((await metierDe(A, { ...PROFIL, descripteurs: [222, 999_999] })).metiers, ["Menuiserie"]);
      await garderLesPertinences(A, EMPREINTE_A, [
        { annonce: "26-70001", pertinence: { avis: "oui", raison: "Fenêtres, votre métier" } },
        { annonce: "26-70003", pertinence: { avis: "non", raison: "" } },
        { annonce: "pas un numéro", pertinence: { avis: "oui", raison: "" } },
      ]);
      assert.deepEqual([...(await lireLesPertinences(A, ["26-70001", "26-70003", "26-70099", "pas un numéro"])).entries()].sort(), [
        ["26-70001", { pertinence: { avis: "oui", raison: "Fenêtres, votre métier" }, empreinte: EMPREINTE_A, essais: 1 }],
        ["26-70003", { pertinence: { avis: "non", raison: "" }, empreinte: EMPREINTE_A, essais: 1 }],
      ]);
      await garderLesPertinences(A, "0000abcd", [{ annonce: "26-70001", pertinence: { avis: "peut-etre", raison: "" } }]);
      assert.deepEqual((await lireLesPertinences(A, ["26-70001"])).get("26-70001"), { pertinence: { avis: "peut-etre", raison: "" }, empreinte: "0000abcd", essais: 1 });
      assert.equal(await compte("SELECT count(*)::int AS n FROM marches_pertinences WHERE tenant_id = $1", [A]), 2);
      const colonnes = (await racine.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'marches_pertinences' ORDER BY ordinal_position")).rows.map((r) => r.column_name);
      assert.deepEqual(colonnes, ["tenant_id", "annonce", "avis", "raison", "empreinte", "essais", "juge_le"]);
    });

    await verifier("⚠️  un marché resté sans avis est gardé comme tel : un essai de plus pour le même métier ; le compte repart pour un autre, ou dès qu'un avis est rendu", async () => {
      const lu = async () => (await lireLesPertinences(A, ["26-70004"])).get("26-70004");
      const sansAvis = (empreinte: string) => garderLesPertinences(A, empreinte, [{ annonce: "26-70004", pertinence: null }]);
      await sansAvis(EMPREINTE_A);
      assert.deepEqual(await lu(), { pertinence: null, empreinte: EMPREINTE_A, essais: 1 });
      assert.equal((await racine.query("SELECT avis FROM marches_pertinences WHERE tenant_id = $1 AND annonce = '26-70004'", [A])).rows[0].avis, "aucun");
      await sansAvis(EMPREINTE_A);
      assert.equal((await lu())?.essais, 2);
      // Un autre métier : il a droit à ses essais.
      await sansAvis("0000abcd");
      assert.deepEqual(await lu(), { pertinence: null, empreinte: "0000abcd", essais: 1 });
      await sansAvis("0000abcd");
      // Un avis enfin rendu : le compte repart, et il repart encore si le marché redevient sans avis.
      await garderLesPertinences(A, "0000abcd", [{ annonce: "26-70004", pertinence: { avis: "oui", raison: "" } }]);
      assert.deepEqual(await lu(), { pertinence: { avis: "oui", raison: "" }, empreinte: "0000abcd", essais: 1 });
      await sansAvis("0000abcd");
      assert.equal((await lu())?.essais, 1);
      for (let i = 0; i < 12; i += 1) await sansAvis("0000abcd");
      assert.equal((await lu())?.essais, 9);
    });

    await verifier("la base refuse un avis inconnu, une empreinte qui n'en est pas une, une raison qui porte une adresse", async () => {
      const ecrire = (colonnes: string, valeurs: string) => racine.query(`INSERT INTO marches_pertinences (tenant_id, annonce, ${colonnes}) VALUES ($1, '26-70006', ${valeurs})`, [A]);
      await refuse(() => ecrire("avis, empreinte", "'peut-être', '0000abcd'"), /marches_pertinences_avis_check/);
      await refuse(() => ecrire("avis, empreinte", "'bof', '0000abcd'"), /marches_pertinences_avis_check/);
      await refuse(() => ecrire("avis, empreinte", "'oui', 'XYZ'"), /marches_pertinences_empreinte_check/);
      await refuse(() => ecrire("avis, empreinte, raison", "'oui', '0000abcd', 'voir x@y'"), /marches_pertinences_sans_personne/);
      await refuse(() => ecrire("avis, empreinte, raison", "'oui', '0000abcd', 'voir __PII_PHONE_2__'"), /marches_pertinences_sans_personne/);
      await refuse(() => ecrire("avis, empreinte, essais", "'aucun', '0000abcd', 10"), /marches_pertinences_essais_check/);
      await refuse(() => racine.query("INSERT INTO marches_pertinences (tenant_id, annonce, avis, empreinte) VALUES ($1, 'abc', 'oui', '0000abcd')", [A]), /marches_pertinences_annonce_check/);
      // Par le vrai code : UN avis refusé par la base fait échouer le paquet entier — rien n'en est gardé à moitié.
      await refuse(
        () => garderLesPertinences(A, EMPREINTE_A, [{ annonce: "26-70010", pertinence: { avis: "oui", raison: "" } }, { annonce: "26-70011", pertinence: { avis: "oui", raison: "voir x@y" } }]),
        /marches_pertinences_sans_personne/,
      );
      assert.equal((await lireLesPertinences(A, ["26-70010", "26-70011"])).size, 0);
    });

    await verifier("⚠️  une entreprise ne lit ni n'écrit les avis ni le métier d'une autre ; le cloisonnement est FORCÉ sur les deux tables", async () => {
      await garderLesPertinences(B, "0000beef", [{ annonce: "26-70001", pertinence: { avis: "non", raison: "Menuiserie, hors de votre métier" } }]);
      assert.equal((await lireLesPertinences(A, ["26-70001"])).get("26-70001")?.pertinence?.avis, "peut-etre");
      assert.equal((await lireLesPertinences(B, ["26-70001"])).get("26-70001")?.pertinence?.avis, "non");
      assert.equal((await lireLesPertinences(B, ["26-70003", "26-70004"])).size, 0);
      await commeEntreprise(B, async () => {
        assert.equal((await application.query("SELECT 1 FROM marches_pertinences WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("SELECT 1 FROM marches_metiers WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("UPDATE marches_pertinences SET avis = 'oui' WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("DELETE FROM marches_pertinences WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("UPDATE marches_metiers SET phrase = 'autre' WHERE tenant_id = $1", [A])).rowCount, 0);
        assert.equal((await application.query("DELETE FROM marches_metiers WHERE tenant_id = $1", [A])).rowCount, 0);
      });
      await refuse(() => commeEntreprise(B, () => application.query("INSERT INTO marches_pertinences (tenant_id, annonce, avis, empreinte) VALUES ($1, '26-70012', 'oui', '0000beef')", [A])), /row-level security/);
      await refuse(() => commeEntreprise(B, () => application.query("INSERT INTO marches_metiers (tenant_id, phrase) VALUES ($1, 'un autre métier')", [A])), /row-level security/);
      await commeEntreprise(null, async () => {
        assert.equal((await application.query("SELECT 1 FROM marches_pertinences")).rowCount, 0);
        assert.equal((await application.query("SELECT 1 FROM marches_metiers")).rowCount, 0);
      });
      const tables = (await racine.query("SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1::text[]) ORDER BY relname", [["marches_metiers", "marches_pertinences"]])).rows;
      assert.deepEqual(tables.map((t) => [t.relname, t.relrowsecurity, t.relforcerowsecurity]), [["marches_metiers", true, true], ["marches_pertinences", true, true]]);
      assert.equal(await lireLeMetier(A), PHRASE_A);
    });

    await verifier("l'exploitation compte les avis et les métiers, et lit les fiches (publiques) — pas ce qu'une entreprise dit de son métier, ni pourquoi un marché lui a été dit sien", async () => {
      assert.ok((await exploitation.query("SELECT tenant_id, avis, juge_le FROM marches_pertinences")).rowCount! >= 4);
      assert.ok((await exploitation.query("SELECT tenant_id, modifie_le FROM marches_metiers")).rowCount! >= 1);
      assert.ok((await exploitation.query("SELECT annonce, titre, en_clair, essais FROM marches_fiches")).rowCount! >= 4);
      for (const colonne of ["raison", "annonce", "empreinte", "essais", "*"]) await refuse(() => exploitation.query(`SELECT ${colonne} FROM marches_pertinences`), /permission denied/);
      for (const colonne of ["phrase", "*"]) await refuse(() => exploitation.query(`SELECT ${colonne} FROM marches_metiers`), /permission denied/);
      await refuse(() => exploitation.query("DELETE FROM marches_fiches"), /permission denied/);
      await refuse(() => exploitation.query("UPDATE marches_pertinences SET avis = 'oui'"), /permission denied/);
      await refuse(() => exploitation.query("DELETE FROM marches_metiers"), /permission denied/);
    });

    await verifier("⚠️  la seule lecture en travers des entreprises que la passe s'autorise : lesquelles regardent leurs marchés — des identifiants, rien d'autre", async () => {
      const actifs = await espacesActifs();
      assert.ok(actifs.includes(A), "A : une visite récente");
      assert.ok(actifs.includes(B), "B : un marché suivi");
      assert.equal(new Set(actifs).size, actifs.length, "chaque entreprise une seule fois");
      // Trente et un jours sans visite, et aucun marché suivi : plus personne n'attend ces fiches.
      await racine.query("UPDATE marches_vus SET vu_le = now() - interval '31 days' WHERE tenant_id = $1", [A]);
      assert.ok(!(await espacesActifs()).includes(A));
      await racine.query("UPDATE marches_vus SET vu_le = now() WHERE tenant_id = $1", [A]);
      assert.ok((await espacesActifs()).includes(A));
    });

    await verifier("ce que l'assistant dépense est imputé à l'entreprise, sans personne : la marge le voit", async () => {
      await recordLlmUsage({ tenantId: A, userId: null, feature: "marches-fiche", provider: "mistral", model: "ministral-14b-2512", promptTokens: 700, completionTokens: 60, latencyMs: 2_400 });
      const ligne = (await racine.query("SELECT user_id, cost_micros::int AS cout, price_known FROM llm_usage WHERE tenant_id = $1 AND feature = 'marches-fiche'", [A])).rows[0];
      assert.equal(ligne.user_id, null);
      assert.equal(ligne.price_known, true, "le modèle du niveau « moyen » est au catalogue des tarifs");
      // Une fiche : quelques dizaines de micro-euros — de l'ordre de 0,015 centime, mesuré sur le vrai modèle.
      assert.ok(ligne.cout > 0 && ligne.cout < 1_000, `coût : ${ligne.cout} micro-euros`);
    });

    // Le BOAMP et le modèle sont remplacés : aucun réseau, aucun appel payant. Le dépôt, lui, est le vrai.
    const demandes: string[] = [];
    const atelier = (entreprise: string, juge: "oui" | "non"): AtelierDeLAssistant => ({
      ...atelierDe(entreprise),
      lireLAvis: async (id) => ({ annonce: avis(id), corps: { MAPA: { initial: { duree: { nbMois: "12" } } } } }),
      ecrireLaFiche: async ({ annonce: a }) => {
        demandes.push(`fiche ${a.id}`);
        // Une réponse que la passe ne peut pas garder — et qui le serait à l'identique la fois suivante.
        if (a.id === "26-71003") throw Object.assign(new Error("la réponse n'était pas une fiche lisible"), { transitoire: false });
        // Une fiche que le code laisserait passer et que la BASE refuse (son second verrou).
        if (a.id === "26-71005") return { ...fiche(`Fenêtres ${a.id}`), enClair: "La commune fait poser des fenêtres, tarif @ l'unité." };
        return fiche(`Fenêtres ${a.id}`);
      },
      juger: async (_metier, marches) => {
        demandes.push(`avis ${entreprise === A ? "A" : "B"} ×${marches.length}`);
        return marches.map((m) => (m.titre.includes("26-71002") ? null : { avis: juge, raison: "" }));
      },
    });
    const CINQ = ["26-71001", "26-71002", "26-71003", "26-71004", "26-71005"];
    const annonces = CINQ.map(avis);
    const METIER_B = { phrase: "Charpente et couverture.", metiers: [] };
    const RIEN = { ecrites: 0, refusees: 0, enAttente: 0, juges: 0, sansAvis: 0, erreurs: 0 };

    await verifier("la passe, avec le vrai dépôt : elle écrit ce qui manque, garde les faits de ce que le modèle OU la base refuse, et juge pour CETTE entreprise", async () => {
      assert.deepEqual(await preparerPourLEspace({ annonces, metier: metierA, budget: 10, atelier: atelier(A, "oui") }), { ...RIEN, ecrites: 3, refusees: 2, juges: 2, sansAvis: 1 });
      const gardees = await lireLesFiches(CINQ);
      assert.deepEqual([...gardees.entries()].map(([id, f]) => `${id} ${f.fiche.titre ? "écrite" : "vide"} ${f.essais}`).sort(), ["26-71001 écrite 1", "26-71002 écrite 1", "26-71003 vide 1", "26-71004 écrite 1", "26-71005 vide 1"]);
      assert.equal(gardees.get("26-71003")?.fiche.faits.duree, "12 mois");
      assert.equal(gardees.get("26-71005")?.fiche.faits.duree, "12 mois");
      assert.equal((await racine.query("SELECT to_char(echeance, 'YYYY-MM-DD') AS jour FROM marches_fiches WHERE annonce = '26-71001'")).rows[0].jour, "2026-11-06");
      const chezA = await lireLesPertinences(A, CINQ);
      assert.deepEqual([...chezA.entries()].map(([id, v]) => `${id} ${v.pertinence?.avis ?? "aucun"} ${v.essais}`).sort(), ["26-71001 oui 1", "26-71002 aucun 1", "26-71004 oui 1"]);
      assert.equal((await lireLesPertinences(B, CINQ)).size, 0);
    });

    await verifier("une autre entreprise, un autre métier : les fiches sont déjà là, ses avis sont les siens, ceux de la première n'ont pas bougé", async () => {
      demandes.length = 0;
      assert.equal(await ecrireLeMetier(B, METIER_B.phrase), METIER_B.phrase);
      assert.deepEqual(await preparerPourLEspace({ annonces, metier: METIER_B, budget: 10, atelier: atelier(B, "non") }), { ...RIEN, refusees: 2, juges: 2, sansAvis: 1 });
      // Seules les deux fiches refusées sont redemandées — leur second essai.
      assert.deepEqual(demandes.sort(), ["avis B ×3", "fiche 26-71003", "fiche 26-71005"]);
      assert.deepEqual([...(await lireLesFiches(["26-71003", "26-71005"])).values()].map((f) => f.essais), [2, 2]);
      assert.equal((await lireLesPertinences(B, ["26-71001"])).get("26-71001")?.pertinence?.avis, "non");
      assert.equal((await lireLesPertinences(A, ["26-71001"])).get("26-71001")?.pertinence?.avis, "oui");
    });

    await verifier("⚠️  rien n'est redemandé sans fin : la troisième passe ne redemande que le marché resté sans avis, la quatrième plus rien", async () => {
      demandes.length = 0;
      assert.deepEqual(await preparerPourLEspace({ annonces, metier: metierA, budget: 10, atelier: atelier(A, "oui") }), { ...RIEN, sansAvis: 1 });
      assert.deepEqual(demandes, ["avis A ×1"]);
      assert.deepEqual((await lireLesPertinences(A, ["26-71002"])).get("26-71002"), { pertinence: null, empreinte: EMPREINTE_A, essais: 2 });
      demandes.length = 0;
      assert.deepEqual(await preparerPourLEspace({ annonces, metier: metierA, budget: 10, atelier: atelier(A, "oui") }), RIEN);
      assert.deepEqual(demandes, []);
    });

    await verifier("ce que la liste lit de l'assistant : rien là où le tableau de bord est fermé ; ouvert, la fiche, l'avis, et ce qui manque encore", async () => {
      const ids = [...CINQ, "26-71999"];
      const reglages = { publics: process.env.MARCHES_PUBLICS_ESPACES, tableau: process.env.MARCHES_TABLEAU_ESPACES };
      try {
        process.env.MARCHES_PUBLICS_ESPACES = "*";
        process.env.MARCHES_TABLEAU_ESPACES = "";
        assert.equal(await lireLAssistant(A, PROFIL, ids), null);
        process.env.MARCHES_TABLEAU_ESPACES = A;
        assert.equal(await lireLAssistant(B, PROFIL, ids), null);
        // Le tableau ouvert mais les marchés publics fermés : fermé — les deux réglages se cumulent.
        process.env.MARCHES_PUBLICS_ESPACES = B;
        assert.equal(await lireLAssistant(A, PROFIL, ids), null);
        process.env.MARCHES_PUBLICS_ESPACES = "*";

        const dit = (await lireLAssistant(A, PROFIL, ids))!;
        assert.equal(dit.metier, PHRASE_A);
        assert.deepEqual(dit.parAvis.get("26-71001"), { fiche: fiche("Fenêtres 26-71001"), pertinence: { avis: "oui", raison: "" } });
        // Resté sans avis : la fiche se montre, sans avis.
        assert.deepEqual(dit.parAvis.get("26-71002"), { fiche: fiche("Fenêtres 26-71002"), pertinence: null });
        // Refusée deux fois : les faits lus par le code, sans texte.
        assert.deepEqual(dit.parAvis.get("26-71003"), { fiche: { titre: "", enClair: "", pourQui: "", faits: { montant: "", duree: "12 mois", lots: 0, jugement: { valeur: "", precision: "" }, visite: false } }, pertinence: null });
        assert.deepEqual(dit.parAvis.get("26-71999"), { fiche: null, pertinence: null });
        // Il ne manque que la fiche jamais écrite : ni les refusées deux fois, ni le marché resté deux fois sans avis ne sont attendus.
        assert.equal(dit.manquants, 1);

        // Le métier change : les avis d'avant ne se montrent plus, et tout ce qui a une fiche est de nouveau à juger.
        await ecrireLeMetier(A, "Serrurerie et métallerie.");
        const apres = (await lireLAssistant(A, PROFIL, ids))!;
        assert.equal(apres.metier, "Serrurerie et métallerie.");
        assert.equal(apres.parAvis.get("26-71001")?.pertinence, null);
        assert.equal(apres.parAvis.get("26-71001")?.fiche?.titre, "Fenêtres 26-71001");
        assert.equal(apres.manquants, 4);
        await ecrireLeMetier(A, PHRASE_A);
        assert.equal((await lireLAssistant(A, PROFIL, ids))!.manquants, 1);
      } finally {
        for (const [nom, valeur] of [["MARCHES_PUBLICS_ESPACES", reglages.publics], ["MARCHES_TABLEAU_ESPACES", reglages.tableau]] as const) {
          if (valeur === undefined) delete process.env[nom];
          else process.env[nom] = valeur;
        }
      }
    });

    // ── L'assistant, de bout en bout : la tâche de fond et la passe d'une route ──
    //
    // Le vrai service, la vraie base, le vrai point de sortie vers le modèle — et, à la place du réseau, un faux BOAMP
    // et un faux fournisseur qui comptent ce qu'on leur demande. Aucun appel ne sort de la machine : tout autre appel
    // fait échouer l'essai.
    const fetchDOrigine = globalThis.fetch;
    const REGLAGES = ["MARCHES_PUBLICS_ESPACES", "MARCHES_TABLEAU_ESPACES", "MARCHES_FICHES_PAR_JOUR", "MISTRAL_API_KEY"] as const;
    const reglagesDOrigine = REGLAGES.map((nom) => [nom, process.env[nom]] as const);
    const DANS_VINGT_JOURS = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    /** Ce que le faux BOAMP rend pour la liste du métier. */
    let liste: string[] = [];
    let boampEnPanne = false;
    const appels = { boamp: 0, fiches: [] as string[], avis: [] as number[] };
    const ligneDuBoamp = (id: string) => ({ idweb: id, objet: `Pose de fenêtres ${id}`, nomacheteur: "Commune d'Essai", dateparution: "2026-10-01", datelimitereponse: `${DANS_VINGT_JOURS}T12:00:00+01:00`, famille: "FNS", famille_libelle: "Marchés entre 90 k€ et seuils européens", type_marche: ["TRAVAUX"], descripteur_code: [222], descripteur_libelle: ["Menuiserie"], code_departement: ["14"], etat: "INITIAL", nature: "APPEL_OFFRE" });
    const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });
    const fauxReseau = (async (adresse: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(adresse));
      if (url.hostname === "boamp-datadila.opendatasoft.com") {
        appels.boamp += 1;
        if (boampEnPanne) return json({ error: "en panne" }, 503);
        const where = url.searchParams.get("where") ?? "";
        if (where.startsWith("datelimitereponse > now()")) return json({ total_count: liste.length, results: liste.map(ligneDuBoamp) });
        const nommes = /^idweb in \((.+)\)$/.exec(where);
        if (nommes) {
          // Il connaît aussi « 26-97517 », que A a ÉCARTÉ : la passe ne doit jamais le demander.
          const ids = [...nommes[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((id) => id.startsWith("26-72") || id === "26-97517");
          const avecLeCorps = (url.searchParams.get("select") ?? "").split(",").includes("donnees");
          return json({ total_count: ids.length, results: ids.map((id) => ({ ...ligneDuBoamp(id), ...(avecLeCorps ? { donnees: JSON.stringify({ MAPA: { initial: { duree: { nbMois: "12" } } } }) } : {}) })) });
        }
        // Les suites des avis (rectificatifs, annulations) : aucune.
        return json({ total_count: 0, results: [] });
      }
      if (url.href === "https://api.mistral.ai/v1/chat/completions") {
        const envoi = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
        const [consigne, demande] = envoi.messages.map((m) => m.content);
        const rendre = (contenu: unknown) => json({ choices: [{ message: { content: JSON.stringify(contenu) } }], usage: { prompt_tokens: 700, completion_tokens: 60 } });
        if (consigne === CONSIGNE_DE_LA_FICHE) {
          const id = /Pose de fenêtres (26-\d+)/.exec(demande)?.[1] ?? "";
          appels.fiches.push(id);
          return rendre({ titre: `Fenêtres neuves ${id}`, enClair: `La commune fait poser des fenêtres, marché ${id}.`, pourQui: "Pour un menuisier." });
        }
        if (consigne === CONSIGNE_DE_LA_PERTINENCE) {
          const combien = (demande.match(/^\d+\. /gm) ?? []).length;
          appels.avis.push(combien);
          return rendre({ avis: Array.from({ length: combien }, (_, i) => ({ n: i + 1, avis: "oui", raison: "Pose de fenêtres, votre métier" })) });
        }
      }
      throw new Error(`appel inattendu : ${url.origin}${url.pathname}`);
    }) as typeof fetch;
    /** Repartir d'un compte à zéro, et d'un BOAMP sans mémoire : la liste est relue à chaque passe. */
    const reinitialiser = () => {
      appels.boamp = 0;
      appels.fiches.length = 0;
      appels.avis.length = 0;
      oublierLesAnnonces();
    };
    const PROFIL_A = { descripteurs: [222], departements: ["14"], types: [], siege: "14" };
    const passeDeFond = async () => {
      reinitialiser();
      const passe = lancerLAssistant();
      assert.ok(passe, "aucune passe n'est en cours");
      const { fin, ...bilan } = await passe;
      assert.ok(Date.now() - Date.parse(fin) < 60_000);
      return bilan;
    };
    const debutDuBoutEnBout = new Date();
    /** Le bilan d'une passe de fond qui n'a rien eu à faire, pour une entreprise. */
    const FOND = { espaces: 1, ...RIEN, plafondAtteint: false };

    try {
      globalThis.fetch = fauxReseau;
      // Une clé qui n'ouvre rien : le point de sortie refuse de partir sans clé.
      process.env.MISTRAL_API_KEY = "cle-d-essai-qui-n-ouvre-rien";
      process.env.MARCHES_PUBLICS_ESPACES = "*";
      process.env.MARCHES_TABLEAU_ESPACES = A;
      delete process.env.MARCHES_FICHES_PAR_JOUR;
      await enregistrerProfil(A, PROFIL_A);

      await verifier("⚠️  la tâche de fond, de bout en bout : les entreprises ouvertes, actives et réglées — la liste lue au BOAMP, chaque fiche demandée une fois, les avis par paquets de huit", async () => {
        liste = Array.from({ length: 10 }, (_, i) => `26-720${String(i + 1).padStart(2, "0")}`);
        reinitialiser();
        const passe = lancerLAssistant();
        assert.ok(passe);
        // Une passe à la fois : un second appel pendant qu'elle tourne ne lance rien.
        assert.equal(lancerLAssistant(), null);
        const bilan = await passe;
        assert.deepEqual({ ...bilan, fin: "" }, { ...FOND, ecrites: 10, juges: 10, fin: "" });
        assert.deepEqual(dernierBilanDeLAssistant(), bilan);
        assert.deepEqual([...appels.fiches].sort(), liste);
        assert.deepEqual(appels.avis, [8, 2]);
        // B a un tri réglé et suit un marché, mais le tableau de bord ne lui est pas ouvert : rien pour elle.
        assert.equal(await compte("SELECT count(*)::int AS n FROM marches_pertinences WHERE tenant_id = $1 AND annonce LIKE '26-72%'", [B]), 0);
        assert.equal(await compte("SELECT count(*)::int AS n FROM marches_pertinences WHERE tenant_id = $1 AND annonce LIKE '26-72%' AND avis = 'oui' AND raison = 'Pose de fenêtres, votre métier'", [A]), 10);
        assert.deepEqual((await lireLesFiches(["26-72001"])).get("26-72001"), {
          fiche: { titre: "Fenêtres neuves 26-72001", enClair: "La commune fait poser des fenêtres, marché 26-72001.", pourQui: "Pour un menuisier", faits: { montant: "", duree: "12 mois", lots: 0, jugement: { valeur: "", precision: "" }, visite: false } },
          version: VERSION_DE_FICHE,
          essais: 1,
        });
        assert.equal((await racine.query("SELECT to_char(echeance, 'YYYY-MM-DD') AS jour FROM marches_fiches WHERE annonce = '26-72001'")).rows[0].jour, DANS_VINGT_JOURS);
        // Et la liste, relue par le vrai service, porte tout : rien ne manque.
        const dit = (await lireLAssistant(A, PROFIL_A, liste))!;
        assert.equal(dit.manquants, 0);
        assert.deepEqual(dit.parAvis.get("26-72010")?.pertinence, { avis: "oui", raison: "Pose de fenêtres, votre métier" });
      });

      await verifier("chaque appel au modèle est compté pour l'entreprise, sans personne : dix fiches, deux paquets d'avis", async () => {
        // L'écriture comptable part sans être attendue : on lui laisse le temps d'arriver.
        const lire = async () => (await racine.query("SELECT feature, count(*)::int AS n, bool_and(price_known) AS connu, min(cost_micros)::int AS mini FROM llm_usage WHERE tenant_id = $1 AND user_id IS NULL AND created_at >= $2 GROUP BY feature ORDER BY feature", [A, debutDuBoutEnBout])).rows;
        let lu = await lire();
        for (let i = 0; i < 60 && lu.map((r) => `${r.feature} ${r.n}`).join() !== "marches-fiche 10,marches-pertinence 2"; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          lu = await lire();
        }
        assert.deepEqual(lu.map((r) => `${r.feature} ${r.n}`), ["marches-fiche 10", "marches-pertinence 2"]);
        assert.ok(lu.every((r) => r.connu && r.mini > 0), "un coût, à un tarif connu");
      });

      await verifier("⚠️  la passe suivante ne redemande rien au modèle : tout est écrit, tout est jugé", async () => {
        assert.deepEqual(await passeDeFond(), FOND);
        assert.deepEqual([appels.fiches, appels.avis], [[], []]);
        assert.ok(appels.boamp > 0, "la liste, elle, est relue");
      });

      await verifier("⚠️  le plafond du jour tient pour tout le parc : au-delà, les fiches attendent, et rien n'est demandé au modèle pour elles", async () => {
        const dejaAujourdHui = await fichesDemandeesAujourdHui();
        // Il ne reste que cinq fiches pour la journée, mais rien n'attend : le plafond n'est pas « atteint ».
        process.env.MARCHES_FICHES_PAR_JOUR = String(dejaAujourdHui + 5);
        assert.deepEqual(await passeDeFond(), FOND);
        liste = [...liste, "26-72011", "26-72012", "26-72013"];
        process.env.MARCHES_FICHES_PAR_JOUR = String(dejaAujourdHui);
        // Atteint, le plafond se DIT : c'est ce qui fait alerter l'ordonnanceur.
        assert.deepEqual(await passeDeFond(), { ...FOND, enAttente: 3, plafondAtteint: true });
        assert.deepEqual([appels.fiches, appels.avis], [[], []]);
        // Deux de plus sont permises : deux sont écrites, et jugées ; la troisième attend.
        process.env.MARCHES_FICHES_PAR_JOUR = String(dejaAujourdHui + 2);
        assert.deepEqual(await passeDeFond(), { ...FOND, ecrites: 2, enAttente: 1, juges: 2, plafondAtteint: true });
        assert.equal(appels.fiches.length, 2);
        assert.deepEqual(appels.avis, [2]);
        assert.equal((await lireLAssistant(A, PROFIL_A, liste))!.manquants, 1);
      });

      await verifier("⚠️  le plafond à ZÉRO arrête l'assistant : ni fiche, ni avis, et la liste n'attend plus rien — ce qui est écrit reste lisible", async () => {
        process.env.MARCHES_FICHES_PAR_JOUR = "0";
        // Un métier corrigé : tous les marchés seraient à rejuger. Arrêté, l'assistant ne rejuge rien.
        await ecrireLeMetier(A, "Menuiserie, fenêtres et portes.");
        assert.deepEqual(await passeDeFond(), FOND);
        assert.deepEqual([appels.fiches, appels.avis], [[], []]);
        const arrete = (await lireLAssistant(A, PROFIL_A, liste))!;
        assert.equal(arrete.manquants, 0);
        assert.equal(arrete.parAvis.get("26-72001")?.fiche?.titre, "Fenêtres neuves 26-72001");
        // Remis en route : la fiche qui attendait est écrite, et les treize marchés sont jugés pour le nouveau métier.
        delete process.env.MARCHES_FICHES_PAR_JOUR;
        assert.equal((await lireLAssistant(A, PROFIL_A, liste))!.manquants, 13);
        assert.deepEqual(await passeDeFond(), { ...FOND, ecrites: 1, juges: 13 });
        assert.deepEqual(appels.avis, [8, 5]);
        assert.equal((await lireLAssistant(A, PROFIL_A, liste))!.manquants, 0);
      });

      await verifier("un marché SUIVI qui n'est pas dans la liste reçoit sa fiche aussi", async () => {
        await decider(A, { annonce: "26-72099", etat: "suivie", affaire: "CRM-DEAL-2026-00099", limite: `${DANS_VINGT_JOURS}T11:00:00+00:00` });
        assert.deepEqual(await passeDeFond(), { ...FOND, ecrites: 1, juges: 1 });
        assert.deepEqual(appels.fiches, ["26-72099"]);
        await decider(A, { annonce: "26-72099", etat: null });
      });

      await verifier("la passe qu'une route lance : une seule à la fois par entreprise, pas deux en quarante-cinq secondes — et rien là où c'est fermé", async () => {
        liste = [...liste, "26-72014"];
        reinitialiser();
        const annonces = (await annoncesDuProfil(PROFIL_A)).annonces;
        assert.equal(annonces.length, 14);
        const [un, deux] = await Promise.all([preparerSiBesoin(A, PROFIL_A, annonces), preparerSiBesoin(A, PROFIL_A, annonces)]);
        assert.deepEqual(un, { ...RIEN, ecrites: 1, juges: 1, plafondAtteint: false });
        assert.deepEqual(deux, un);
        assert.deepEqual(appels.fiches, ["26-72014"]);
        // Aussitôt après : rien — une personne qui navigue ne relance pas la passe à chaque page.
        liste = [...liste, "26-72015"];
        reinitialiser();
        const encore = (await annoncesDuProfil(PROFIL_A)).annonces;
        assert.equal(await preparerSiBesoin(A, PROFIL_A, encore), null);
        assert.deepEqual(appels.fiches, []);
        // Quarante-six secondes plus tard, elle repart.
        assert.deepEqual(await preparerSiBesoin(A, PROFIL_A, encore, Date.now() + 46_000), { ...RIEN, ecrites: 1, juges: 1, plafondAtteint: false });
        // Là où le tableau de bord est fermé : ni fiche, ni avis, ni appel.
        reinitialiser();
        assert.equal(await preparerSiBesoin(B, PROFIL_A, encore), null);
        assert.equal(await preparerLEspace(B, PROFIL_A, encore), null);
        assert.deepEqual([appels.boamp, appels.fiches, appels.avis], [0, [], []]);
      });

      await verifier("le BOAMP en panne est l'erreur d'une entreprise, pas un arrêt ; un tri seulement déduit n'est pas traité par la tâche de fond", async () => {
        boampEnPanne = true;
        assert.deepEqual(await passeDeFond(), { ...FOND, erreurs: 1 });
        assert.deepEqual([appels.fiches, appels.avis], [[], []]);
        boampEnPanne = false;
        // Sans tri réglé, la déduction lirait ERPNext avec la session d'une personne : la tâche de fond s'abstient.
        await oublierProfil(A);
        liste = [...liste, "26-72016"];
        assert.deepEqual(await passeDeFond(), { ...FOND, espaces: 0 });
        assert.equal(appels.boamp, 0);
        // Le tableau de bord refermé à tous : plus aucune entreprise.
        await enregistrerProfil(A, PROFIL_A);
        process.env.MARCHES_TABLEAU_ESPACES = "";
        assert.deepEqual(await passeDeFond(), { ...FOND, espaces: 0 });
        assert.equal(appels.boamp, 0);
      });
    } finally {
      globalThis.fetch = fetchDOrigine;
      for (const [nom, valeur] of reglagesDOrigine) {
        if (valeur === undefined) delete process.env[nom];
        else process.env[nom] = valeur;
      }
      oublierLesAnnonces();
      // La phrase du métier, telle que les vérifications suivantes l'attendent.
      await ecrireLeMetier(A, PHRASE_A);
    }

    await verifier("la purge retire une fiche quatre mois après la date limite du marché — ou après son écriture, sans date — puis les avis qui n'ont plus de fiche", async () => {
      // Les deux conditions sont LUES dans `ops/purger-donnees-perimees.sh` : c'est le script qui est éprouvé, pas une copie.
      const purge = readFileSync(path.resolve(import.meta.dirname, "../../ops/purger-donnees-perimees.sh"), "utf8");
      const mois = purge.match(/^FICHES_MOIS="\$\{FICHES_MOIS:-(\d+)\}"$/m)?.[1];
      assert.equal(mois, "4");
      const conditionDe = (table: string): string => {
        const entree = purge.match(new RegExp(`"${table}:([^:"]+):[^"]+"`));
        assert.ok(entree, `la purge ne connaît pas ${table}`);
        return entree[1].replaceAll("$FICHES_MOIS", mois!);
      };
      await racine.query(
        `INSERT INTO marches_fiches (annonce, titre, en_clair, version, echeance, ecrite_le) VALUES
           ('25-300', 'Marché clos depuis longtemps', 'La commune achetait une chose.', 1, current_date - interval '4 months' - interval '1 day', now() - interval '6 months'),
           ('25-301', 'Marché clos depuis peu',       'La commune achetait une chose.', 1, current_date - interval '4 months' + interval '1 day', now() - interval '6 months'),
           ('25-302', 'Sans date, écrite il y a longtemps', 'La commune achetait une chose.', 1, NULL, now() - interval '4 months' - interval '2 days'),
           ('25-303', 'Sans date, écrite il y a peu', 'La commune achète une chose.',   1, NULL, now() - interval '3 months')`,
      );
      await racine.query(`INSERT INTO marches_pertinences (tenant_id, annonce, avis, empreinte) VALUES ($1, '25-300', 'oui', '0000abcd'), ($1, '25-301', 'non', '0000abcd'), ($2, '25-302', 'aucun', '0000beef'), ($2, '25-303', 'oui', '0000beef')`, [A, B]);

      const fichesParties = await racine.query(`DELETE FROM marches_fiches WHERE ${conditionDe("marches_fiches")} RETURNING annonce`);
      assert.deepEqual(fichesParties.rows.map((r) => r.annonce).sort(), ["25-300", "25-302"]);
      const avisPartis = (await racine.query(`DELETE FROM marches_pertinences WHERE ${conditionDe("marches_pertinences")} RETURNING annonce`)).rows.map((r) => r.annonce);
      assert.ok(avisPartis.includes("25-300") && avisPartis.includes("25-302"));
      assert.ok(!avisPartis.includes("25-301") && !avisPartis.includes("25-303") && !avisPartis.includes("26-71001"));
      // Il ne reste aucun avis sans fiche — et aucun avis d'une fiche gardée n'est parti.
      assert.equal(await compte("SELECT count(*)::int AS n FROM marches_pertinences p WHERE NOT EXISTS (SELECT 1 FROM marches_fiches f WHERE f.annonce = p.annonce)"), 0);
      assert.equal(await compte("SELECT count(*)::int AS n FROM marches_pertinences WHERE annonce IN ('25-301', '25-303', '26-71001', '26-71002', '26-71004')"), 8);
      // La phrase du métier n'a pas de durée : elle est celle de l'entreprise.
      assert.equal(await lireLeMetier(A), PHRASE_A);
    });

    // ── La durée ──────────────────────────────────────────────────────────
    await verifier("la purge retire ce dont le marché est clos depuis treize mois, et seulement cela", async () => {
      await racine.query(
        `INSERT INTO marches_suivis (tenant_id, annonce, etat, limite, le) VALUES
           ($1, '25-100', 'ecartee', now() - interval '14 months', now() - interval '15 months'),
           ($1, '25-101', 'suivie',  now() - interval '12 months', now() - interval '13 months'),
           ($1, '25-102', 'ecartee', NULL,                         now() - interval '14 months'),
           ($1, '25-103', 'ecartee', NULL,                         now() - interval '2 months')`,
        [A],
      );
      // La condition est celle d'`ops/purger-donnees-perimees.sh`, mot pour mot.
      const partis = await racine.query("DELETE FROM marches_suivis WHERE COALESCE(limite, le) < now() - interval '13 months' RETURNING annonce");
      assert.deepEqual(partis.rows.map((r) => r.annonce).sort(), ["25-100", "25-102"]);
      assert.deepEqual([...(await lireSuivis(A)).keys()].sort(), ["25-101", "25-103", "26-97517"]);
    });

    await verifier("quand l'entreprise ferme, son réglage et ses décisions partent avec elle — pas ceux des autres", async () => {
      await enregistrerProfil(A, { descripteurs: [222], departements: [], types: [], siege: null });
      await racine.query("DELETE FROM tenants WHERE id = $1", [A]);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_suivis WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_profils WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_vus WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.equal((await lireSuivis(B)).size, 1);
      assert.deepEqual((await lireProfil(B))?.descripteurs, [20]);
      // L'assistant (079) : ses avis et son métier partent avec elle ; ceux de l'autre restent.
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_pertinences WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM marches_metiers WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.ok((await racine.query("SELECT count(*)::int AS n FROM marches_pertinences WHERE tenant_id = $1", [B])).rows[0].n >= 3);
      assert.equal(await lireLeMetier(B), "Charpente et couverture.");
      // Les fiches ne sont à personne : elles restent, pour les autres.
      assert.equal((await lireLesFiches(["26-70001", "26-71001"])).size, 2);
    });
  } finally {
    // Les fiches n'appartiennent à aucune entreprise : elles ne partent pas avec elles.
    await racine.query(`DELETE FROM marches_fiches WHERE annonce LIKE '26-7%' OR annonce LIKE '25-30%'`).catch(() => undefined);
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    await Promise.all([racine.end(), application.end(), exploitation.end()]);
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
