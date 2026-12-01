/**
 * Essai de la mesure de l'inscription contre une VRAIE base, hors session.
 *
 * Ce que `npm test` ne voit pas : ce que PostgreSQL fait d'une ligne en conflit
 * (la tentative qui ne doit pas « se détenter », la première provenance qui
 * doit rester), la borne des provenances par jour, les contraintes de la
 * migration 071, les droits de chaque rôle — et surtout que l'entonnoir RELU
 * rend, pour des visites connues d'avance, exactement les chiffres attendus.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=mesure ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il vide les trois tables
 *     de mesure pour compter juste.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "pg";

import {
  MESURE_FIABLE_DEPUIS,
  chargerMesureProduit,
  noterEtapeInscription,
  noterRefusInscription,
  noterSourceDeVisite,
} from "@/lib/admin/mesure";
import { AUTRE, PROVENANCES_PAR_JOUR } from "@/lib/audience/source";

const variable = (nom: string): string => {
  const v = process.env[nom];
  if (!v) throw new Error(`${nom} manque : lancez cet essai par ops/essai-connecteurs.sh.`);
  return v;
};

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  console.log(`   ✔ ${libelle}`);
  reussies += 1;
}

const NAVIGATEUR = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const requete = (entetes: Record<string, string>) => new Request("https://node-os.fr/api/auth/register", { method: "POST", headers: entetes });

let numero = 0;
const jeton = () => `essai${String((numero += 1)).padStart(4, "0")}aaaaaaaaaaaa`;

async function main(): Promise<void> {
  const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
  const application = new Client({ connectionString: variable("DATABASE_URL") });
  const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });
  await Promise.all([racine.connect(), application.connect(), exploitation.connect()]);

  const ligne = async (j: string) =>
    (await racine.query("SELECT etape_max, abouti, via, adresse_envoyee, fournisseur_tente, source FROM parcours_inscription WHERE jeton = $1", [j])).rows[0];
  const vider = () => racine.query("TRUNCATE parcours_inscription, inscription_refus, audience_sources");

  try {
    await vider();

    // ── Une visite, ligne anonyme ───────────────────────────────────────────

    await verifier("ouvrir la page ne vaut pas « avoir essayé »", async () => {
      const j = jeton();
      await noterEtapeInscription({ jeton: j, etape: 0, source: "linkedin" });
      assert.deepEqual(await ligne(j), {
        etape_max: 0,
        abouti: false,
        via: null,
        adresse_envoyee: false,
        fournisseur_tente: null,
        source: "linkedin",
      });
    });

    await verifier("une tentative ne se « détente » pas, et l'étape ne recule jamais", async () => {
      const j = jeton();
      await noterEtapeInscription({ jeton: j, etape: 0, adresseEnvoyee: true });
      await noterEtapeInscription({ jeton: j, etape: 1 });
      // Retour à l'écran de l'adresse (« changer d'adresse ») : rien ne recule.
      await noterEtapeInscription({ jeton: j, etape: 0 });
      const l = await ligne(j);
      assert.equal(l.etape_max, 1);
      assert.equal(l.adresse_envoyee, true);
      // Une inscription aboutie le reste : la page d'accueil de l'espace, ou
      // un retour en arrière, renvoient encore une étape sans « abouti ».
      await noterEtapeInscription({ jeton: j, etape: 3, abouti: true });
      await noterEtapeInscription({ jeton: j, etape: 3 });
      assert.equal((await ligne(j)).abouti, true);
    });

    await verifier("le bouton d'un fournisseur est retenu, même si l'on n'en revient pas", async () => {
      const j = jeton();
      await noterEtapeInscription({ jeton: j, etape: 0, fournisseur: "google" });
      await noterEtapeInscription({ jeton: j, etape: 0 });
      const l = await ligne(j);
      assert.equal(l.fournisseur_tente, "google");
      assert.equal(l.via, null, "`via` ne se pose qu'au retour");
      // Le premier bouton reste : c'est lui qui a été choisi.
      await noterEtapeInscription({ jeton: j, etape: 0, fournisseur: "microsoft" });
      assert.equal((await ligne(j)).fournisseur_tente, "google");
    });

    await verifier("la PREMIÈRE provenance reste, et une provenance irrecevable n'est pas écrite", async () => {
      const j = jeton();
      await noterEtapeInscription({ jeton: j, etape: 0, source: "c:capeb-71" });
      await noterEtapeInscription({ jeton: j, etape: 2, source: "google" });
      assert.equal((await ligne(j)).source, "c:capeb-71");
      const k = jeton();
      await noterEtapeInscription({ jeton: k, etape: 0, source: "<script>alert(1)</script>" });
      assert.equal((await ligne(k)).source, null);
      await noterEtapeInscription({ jeton: k, etape: 0, source: "annuaire-artisans.fr" });
      assert.equal((await ligne(k)).source, "annuaire-artisans.fr", "connue plus tard, elle est alors retenue");
    });

    await verifier("la base refuse ce que le code n'écrirait jamais", async () => {
      const refuse = async (sql: string, valeurs: unknown[]) =>
        assert.rejects(application.query(sql, valeurs), /violates check constraint/);
      await refuse("INSERT INTO parcours_inscription (jeton, fournisseur_tente) VALUES ($1, 'facebook')", [jeton()]);
      await refuse("INSERT INTO parcours_inscription (jeton, source) VALUES ($1, 'Une Source Bavarde')", [jeton()]);
      await refuse("INSERT INTO inscription_refus (etape, motif, n) VALUES ('ailleurs', 'code_faux', 1)", []);
      await refuse("INSERT INTO inscription_refus (etape, motif, n) VALUES ('code', 'Marie Durand', 1)", []);
      await refuse("INSERT INTO audience_sources (source, visites) VALUES ('https://exemple.fr/page?q=secret', 1)", []);
      await refuse("INSERT INTO audience_sources (source, visites) VALUES ('google', -1)", []);
    });

    // ── Les refus : un compteur du jour ─────────────────────────────────────

    await verifier("un refus est compté par jour, par écran et par motif", async () => {
      await noterRefusInscription("adresse", "adresse_deja_utilisee");
      await noterRefusInscription("adresse", "adresse_deja_utilisee", requete({ "user-agent": NAVIGATEUR }));
      await noterRefusInscription("code", "code_faux");
      const { rows } = await racine.query("SELECT jour = current_date AS aujourdhui, etape, motif, n FROM inscription_refus ORDER BY etape, motif");
      assert.deepEqual(rows, [
        { aujourdhui: true, etape: "adresse", motif: "adresse_deja_utilisee", n: 2 },
        { aujourdhui: true, etape: "code", motif: "code_faux", n: 1 },
      ]);
    });

    await verifier("ni nos propres essais, ni les robots, ni un motif mal formé ne sont comptés", async () => {
      const avant = (await racine.query("SELECT coalesce(sum(n), 0)::int AS n FROM inscription_refus")).rows[0].n;
      await noterRefusInscription("espace", "mot_de_passe_faible", requete({ "user-agent": NAVIGATEUR, "x-nodeos-interne": "1" }));
      await noterRefusInscription("espace", "mot_de_passe_faible", requete({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }));
      await noterRefusInscription("espace", "mot_de_passe_faible", requete({}));
      // Un motif qui porterait autre chose qu'un mot de notre liste : jamais écrit.
      await noterRefusInscription("espace", "marie@atelier.fr");
      await noterRefusInscription("espace", "Mot De Passe");
      assert.equal((await racine.query("SELECT coalesce(sum(n), 0)::int AS n FROM inscription_refus")).rows[0].n, avant);
    });

    // ── Les provenances : bornées par jour ──────────────────────────────────

    await verifier("une visite arrivée est comptée sous sa provenance", async () => {
      await noterSourceDeVisite("google");
      await noterSourceDeVisite("google");
      await noterSourceDeVisite("c:capeb-71");
      await noterSourceDeVisite("pas une provenance");
      const { rows } = await racine.query("SELECT source, visites FROM audience_sources ORDER BY source");
      assert.deepEqual(rows, [
        { source: "c:capeb-71", visites: 1 },
        { source: "google", visites: 2 },
      ]);
    });

    await verifier(`au-delà de ${PROVENANCES_PAR_JOUR} provenances dans la journée, le reste va dans « autre »`, async () => {
      // Deux existent déjà : on remplit jusqu'à la borne, puis on la dépasse.
      for (let i = 0; i < PROVENANCES_PAR_JOUR - 2; i += 1) await noterSourceDeVisite(`site-${i}.fr`);
      const distinctes = async () => (await racine.query("SELECT count(*)::int AS n FROM audience_sources WHERE jour = current_date")).rows[0].n;
      assert.equal(await distinctes(), PROVENANCES_PAR_JOUR);
      await noterSourceDeVisite("un-de-trop.fr");
      await noterSourceDeVisite("encore-un.fr");
      // « autre » s'ajoute une fois, et les deux visites y sont.
      assert.equal(await distinctes(), PROVENANCES_PAR_JOUR + 1);
      const autre = await racine.query("SELECT visites FROM audience_sources WHERE source = $1", [AUTRE]);
      assert.equal(autre.rows[0].visites, 2);
      const inconnues = await racine.query("SELECT count(*)::int AS n FROM audience_sources WHERE source IN ('un-de-trop.fr', 'encore-un.fr')");
      assert.equal(inconnues.rows[0].n, 0);
      // Une provenance DÉJÀ connue continue d'être comptée sous son nom.
      await noterSourceDeVisite("google");
      assert.equal((await racine.query("SELECT visites FROM audience_sources WHERE source = 'google'")).rows[0].visites, 3);
    });

    // ── L'entonnoir relu : des visites connues, des chiffres attendus ───────

    await verifier("l'entonnoir rend exactement ce qui s'est passé, chemin par chemin", async () => {
      await vider();
      const visite = (faits: Parameters<typeof noterEtapeInscription>[0]) => noterEtapeInscription(faits);
      // Dix ouvertures. Quatre curieux, dont un arrivé de Google.
      for (let i = 0; i < 3; i += 1) await visite({ jeton: jeton(), etape: 0 });
      await visite({ jeton: jeton(), etape: 0, source: "google" });
      // Par e-mail : une adresse refusée (reste à l'écran 0), une arrêtée au
      // code, une arrêtée à la création, une aboutie.
      await visite({ jeton: jeton(), etape: 0, adresseEnvoyee: true });
      await visite({ jeton: jeton(), etape: 1, adresseEnvoyee: true, source: "google" });
      await visite({ jeton: jeton(), etape: 2, adresseEnvoyee: true });
      await visite({ jeton: jeton(), etape: 3, adresseEnvoyee: true, abouti: true, source: "c:capeb-71" });
      // Par fournisseur : un bouton cliqué sans retour, un retour abouti.
      await visite({ jeton: jeton(), etape: 0, fournisseur: "google" });
      await visite({ jeton: jeton(), etape: 3, fournisseur: "microsoft", via: "microsoft", abouti: true, source: "linkedin" });

      await noterRefusInscription("adresse", "adresse_deja_utilisee");
      await noterRefusInscription("adresse", "adresse_deja_utilisee");
      await noterRefusInscription("code", "code_faux");
      for (let i = 0; i < 5; i += 1) await noterSourceDeVisite("google");
      await noterSourceDeVisite("linkedin");
      await noterSourceDeVisite("bing");

      const { funnel } = await chargerMesureProduit(30);
      assert.equal(funnel.visiteurs, 10);
      assert.equal(funnel.essais, 6, "quatre adresses envoyées, deux boutons cliqués");
      assert.equal(funnel.aboutis, 2);
      assert.equal(funnel.tauxConversionPct, 20);
      assert.equal(funnel.tauxDesEssaisPct, 33);
      assert.deepEqual(funnel.parEmail, {
        engages: 4,
        marches: [
          { libelle: "Code envoyé", atteint: 3 },
          { libelle: "Code validé", atteint: 2 },
        ],
        aboutis: 1,
      });
      assert.deepEqual(funnel.parFournisseur, {
        engages: 2,
        marches: [{ libelle: "Revenus du fournisseur", atteint: 1 }],
        aboutis: 1,
      });
      assert.deepEqual(
        funnel.refus.map((r) => [r.etape, r.motif, r.n, r.libelle]),
        [
          ["adresse", "adresse_deja_utilisee", 2, "Adresse déjà rattachée à un espace"],
          ["code", "code_faux", 1, "Code incorrect"],
        ],
      );
      // Les visites viennent du compteur du site, les deux autres colonnes des
      // lignes du parcours : une provenance peut n'être que d'un côté.
      assert.deepEqual(
        funnel.sources.map((s) => [s.source, s.libelle, s.visites, s.ouvertures, s.inscriptions]),
        [
          ["google", "Google", 5, 2, 0],
          // À visites égales, celle qui a ouvert l'inscription passe devant.
          ["linkedin", "LinkedIn", 1, 1, 1],
          ["bing", "Bing", 1, 0, 0],
          ["c:capeb-71", "Lien « capeb-71 »", 0, 1, 1],
        ],
      );
    });

    await verifier("un retour de fournisseur n'est PAS compté parmi ceux qui ont vu l'écran du code", async () => {
      // C'était le défaut de l'ancien entonnoir : « Code de vérification : 10 »
      // pour trois personnes qui l'avaient réellement vu.
      const { funnel } = await chargerMesureProduit(30);
      assert.equal(funnel.parEmail.marches[0].atteint, 3);
      assert.equal(funnel.etapes[1].atteint, 4, "l'ancien décompte, lui, les additionne — et l'écran ne s'y fie plus");
    });

    await verifier("ce qui sort de la fenêtre n'est plus compté", async () => {
      await racine.query("UPDATE parcours_inscription SET created_at = now() - interval '10 days' WHERE abouti");
      await racine.query("UPDATE inscription_refus SET jour = current_date - 10 WHERE motif = 'code_faux'");
      await racine.query("UPDATE audience_sources SET jour = current_date - 10 WHERE source = 'bing'");
      const semaine = (await chargerMesureProduit(7)).funnel;
      assert.equal(semaine.visiteurs, 8);
      assert.equal(semaine.aboutis, 0);
      assert.deepEqual(semaine.refus.map((r) => r.motif), ["adresse_deja_utilisee"]);
      assert.ok(!semaine.sources.some((s) => s.source === "bing"));
      // Les deux inscriptions abouties sont sorties de la semaine : la
      // provenance qui n'existait que par l'une d'elles n'y figure plus, et
      // l'autre n'a plus que ses visites.
      assert.ok(!semaine.sources.some((s) => s.source === "c:capeb-71"));
      assert.deepEqual(
        semaine.sources.filter((s) => s.source === "linkedin").map((s) => [s.visites, s.ouvertures, s.inscriptions]),
        [[1, 0, 0]],
      );
      const mois = (await chargerMesureProduit(30)).funnel;
      assert.equal(mois.visiteurs, 10);
      assert.equal(mois.aboutis, 2);
    });

    await verifier("l'écran sait dire si la période remonte avant le jour où la mesure est devenue fiable", async () => {
      // La date du produit est donnée ICI, relative à aujourd'hui : avec la
      // vraie, « 7 jours » et « 90 jours » remontent tous deux avant elle le
      // jour de la livraison, et un écran qui avertirait TOUJOURS passait.
      const { rows } = await racine.query(
        "SELECT to_char(current_date - 7, 'YYYY-MM-DD') AS semaine, to_char(current_date + 1, 'YYYY-MM-DD') AS demain",
      );
      const { semaine, demain } = rows[0] as { semaine: string; demain: string };
      const avant = async (jours: number, depuis: string) => (await chargerMesureProduit(jours, depuis)).funnel.avantFiabilite;
      // Fiable depuis sept jours : la semaine tient tout entière après…
      assert.equal(await avant(7, semaine), false);
      // … et il suffit d'un jour de plus pour remonter avant.
      assert.equal(await avant(8, semaine), true);
      assert.equal(await avant(90, semaine), true);
      // Fiable à partir de demain : toute période remonte avant.
      assert.equal(await avant(7, demain), true);
      // L'écran reçoit la date qui a servi — celle du produit, sans autre précision.
      assert.equal((await chargerMesureProduit(7, semaine)).funnel.fiableDepuis, semaine);
      assert.equal((await chargerMesureProduit(90)).funnel.fiableDepuis, MESURE_FIABLE_DEPUIS);
    });

    // ── La reprise de l'historique par la migration ─────────────────────────

    await verifier("la migration reprend l'historique sans rien inventer", async () => {
      await vider();
      // Des lignes telles qu'elles existaient AVANT la 071.
      await racine.query(
        `INSERT INTO parcours_inscription (jeton, etape_max, via, abouti) VALUES
           ('ancien0001aaaaaaaaaaaa', 0, NULL, false),
           ('ancien0002aaaaaaaaaaaa', 1, NULL, false),
           ('ancien0003aaaaaaaaaaaa', 3, NULL, true),
           ('ancien0004aaaaaaaaaaaa', 2, 'google', false),
           ('ancien0005aaaaaaaaaaaa', 3, 'microsoft', true)`,
      );
      const migration = readFileSync(new URL("../migrations/071_mesure_inscription.up.sql", import.meta.url), "utf8");
      const reprises = migration.split("\n").filter((l) => l.startsWith("UPDATE parcours_inscription SET "));
      assert.equal(reprises.length, 2, "les deux reprises de la migration");
      for (const sql of reprises) await racine.query(sql);
      const { rows } = await racine.query("SELECT right(left(jeton, 10), 1) AS n, adresse_envoyee, fournisseur_tente FROM parcours_inscription ORDER BY jeton");
      assert.deepEqual(rows, [
        // Resté à la page : on ne sait pas s'il a essayé — on ne l'affirme pas.
        { n: "1", adresse_envoyee: false, fournisseur_tente: null },
        { n: "2", adresse_envoyee: true, fournisseur_tente: null },
        { n: "3", adresse_envoyee: true, fournisseur_tente: null },
        // Revenu d'un fournisseur : il n'a envoyé aucune adresse.
        { n: "4", adresse_envoyee: false, fournisseur_tente: "google" },
        { n: "5", adresse_envoyee: false, fournisseur_tente: "microsoft" },
      ]);
    });

    // ── Les droits ──────────────────────────────────────────────────────────

    await verifier("l'application compte mais ne supprime pas ; l'exploitation et la sauvegarde lisent", async () => {
      for (const table of ["inscription_refus", "audience_sources"]) {
        await assert.rejects(application.query(`DELETE FROM ${table}`), /permission denied/, table);
        await exploitation.query(`SELECT count(*) FROM ${table}`);
        await assert.rejects(exploitation.query(`INSERT INTO ${table} DEFAULT VALUES`), /permission denied/, table);
        const { rows } = await racine.query("SELECT has_table_privilege('nodeos_backup', $1, 'SELECT') AS lit", [table]);
        assert.equal(rows[0].lit, true, `${table} : la sauvegarde doit la lire`);
      }
    });
  } finally {
    await vider();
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
