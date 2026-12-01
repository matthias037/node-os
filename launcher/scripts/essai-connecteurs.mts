/**
 * Essai des connecteurs et de l'agenda contre une VRAIE base, hors session.
 *
 * ── Pourquoi ce script existe ───────────────────────────────────────────────
 *
 * `npm test` rejoue toute la logique avec des doubles de poche : il ne voit ni
 * une faute de SQL, ni un droit manquant, ni une politique de cloisonnement
 * trop large. Ici, c'est le vrai code (`lib/agenda`, `lib/connecteurs`) qui
 * écrit dans PostgreSQL, sous les vrais rôles et la RLS forcée. Seuls Frappe et
 * les services d'en face (Slack…) restent des doubles : une base ne les
 * remplace pas.
 *
 * Lancement — il monte lui-même une base jetable, applique toutes les
 * migrations, lance ce script, puis efface tout :
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-connecteurs.sh
 *
 * Il attend `DATABASE_URL`, `DATABASE_URL_ADMIN`, `LAUNCHER_ENCRYPTION_KEY` et
 * `ESSAI_DATABASE_URL_SUPER` (un superutilisateur, pour poser et retirer les
 * deux entreprises d'essai). ⚠️  Ne JAMAIS le viser sur la base de production :
 * il crée et supprime des entreprises.
 */

import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { Client } from "pg";

import type { EvenementId } from "@/config/connecteurs";
import {
  abonnementDe,
  activerAbonnement,
  couperAbonnement,
  lecteurDuLien,
  noterLecture,
  reglerSources,
  renouvelerLien,
} from "@/lib/agenda/abonnement";
import { etatAgenda } from "@/lib/agenda/etat";
import { lireJetonAgenda } from "@/lib/agenda/jeton";
import {
  canalOuvert,
  canauxDe,
  canauxEnService,
  conclureEnvois,
  couperCanal,
  creerCanal,
  curseursDe,
  enregistrerReperages,
  envoisEnAttente,
  espaceDe,
  espacesARelever,
  modifierCanal,
  nombreDeCanaux,
  noterResultat,
  oublierCurseurs,
  poserCurseur,
  reporterEnvois,
  supprimerCanal,
} from "@/lib/connecteurs/depot";
import type { ReponseEnvoi } from "@/lib/connecteurs/envoi";
import { executerPasse } from "@/lib/connecteurs/passe";
import type { Lire } from "@/lib/connecteurs/releve";
import { registreDe } from "@/lib/connecteurs/service";
import { consumeRateLimit } from "@/lib/rate-limit";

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
const DIRIGEANT_A = randomUUID();
const SALARIE_A = randomUUID();
const DIRIGEANT_B = randomUUID();
const MARQUE = `essai-connecteurs-${A.slice(0, 8)}`;

const session = (tenantId: string, userId: string, isManager: boolean, plan: "starter" | "freemium") => ({
  tenantId,
  userId,
  isManager,
  plan,
  tenantName: tenantId === A ? "Atelier Essai" : "Autre Essai",
});

async function poser(): Promise<void> {
  await racine.query(
    `INSERT INTO tenants (id, name, plan, frappe_site) VALUES
       ($1, 'Atelier Essai', 'starter',  $3),
       ($2, 'Autre Essai',   'freemium', $4)`,
    [A, B, `${MARQUE}-a.node-os.fr`, `${MARQUE}-b.node-os.fr`],
  );
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $4, $6, 'Marie Durand', 'manager'),
       ($2, $4, $7, 'Paul Henry',   'employee'),
       ($3, $5, $8, 'Autre Dirigeant', 'manager')`,
    [DIRIGEANT_A, SALARIE_A, DIRIGEANT_B, A, B, `marie@${MARQUE}.example`, `Paul@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );
}

async function retirer(): Promise<void> {
  // Tout part avec les deux entreprises : c'est aussi ce qu'on vérifie des clés étrangères.
  await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
}

// ── Un Frappe et un réseau de poche, pour la passe entière ──────────────────
type Ligne = Record<string, unknown>;

function frappe(tables: Record<string, Ligne[]>): { lire: Lire; tables: Record<string, Ligne[]> } {
  const lire: Lire = async <T,>(doctype: string, params: { fields: string[]; filters?: unknown; limit?: number; orderBy?: string; offset?: number }) => {
    const filtres = (params.filters ?? []) as unknown[][];
    let lignes = (tables[doctype] ?? []).filter((l) =>
      filtres.every(([champ, op, valeur]) => {
        const v = l[champ as string];
        if (op === "=") return v === valeur;
        if (op === ">=") return v !== null && v !== undefined && String(v) >= String(valeur);
        if (op === "in") return (valeur as unknown[]).includes(v);
        throw new Error(`opérateur non simulé : ${String(op)}`);
      }),
    );
    if (params.orderBy) {
      const criteres = params.orderBy.split(",").map((c) => c.trim().split(" "));
      lignes = [...lignes].sort((x, y) => {
        for (const [champ, sens] of criteres) {
          const ordre = String(x[champ]).localeCompare(String(y[champ])) * (sens === "desc" ? -1 : 1);
          if (ordre !== 0) return ordre;
        }
        return 0;
      });
    }
    const debut = params.offset ?? 0;
    return lignes.slice(debut, debut + (params.limit ?? 100)).map((l) => Object.fromEntries(params.fields.map((c) => [c, l[c]]))) as T[];
  };
  return { lire, tables };
}

function reseau() {
  const partis: Array<{ adresse: string; brut: string; enTetes: Record<string, string> }> = [];
  const prevues = new Map<string, ReponseEnvoi[]>();
  return {
    partis,
    repondra: (adresse: string, ...reponses: ReponseEnvoi[]) => void prevues.set(adresse, reponses),
    poster: async (adresse: string, corps: string, enTetes: Record<string, string> = {}): Promise<ReponseEnvoi> => {
      partis.push({ adresse, brut: corps, enTetes });
      return prevues.get(adresse)?.shift() ?? { statut: 200, corps: "ok", attendreS: null };
    },
  };
}

const SLACK = "https://hooks.slack.com/services/T0ESSAI00/B0ESSAI00/secretDuSalon1234";
const ZAP = "https://hooks.zapier.com/hooks/catch/123456/secretZap9876/";

async function main(): Promise<void> {
  await racine.connect();
  await exploitation.connect();
  await poser();

  try {
    // ═══════════════════════════════ l'agenda ═══════════════════════════════
    console.log("   — l'agenda");

    await verifier("sans abonnement : aucun lien, et les sources que le forfait et le rôle ouvrent", async () => {
      const dirigeant = await etatAgenda(session(A, DIRIGEANT_A, true, "starter"));
      assert.equal(dirigeant.abonnement, null);
      assert.equal(dirigeant.liens, null);
      // « Mes rendez-vous » suit la messagerie, « Mon planning » les Projets : le
      // Starter ouvre les deux (`SOURCES_AGENDA`).
      assert.deepEqual(dirigeant.ouvertes.map((s) => s.cle), ["rendezvous", "planning", "relances", "taches", "conges", "absences"]);
      const autre = await etatAgenda(session(B, DIRIGEANT_B, true, "freemium"));
      assert.deepEqual(autre.ouvertes.map((s) => s.cle), ["relances"], "Freemium : le CRM seul");
    });

    await verifier("créer son lien : version 1, et le lien porte bien cette personne-là", async () => {
      const a = await activerAbonnement(A, SALARIE_A, ["relances", "taches"]);
      assert.deepEqual([a.version, a.actif, a.sources], [1, true, ["relances", "taches"]]);
      const etat = await etatAgenda(session(A, SALARIE_A, false, "starter"));
      assert.ok(etat.liens);
      assert.match(etat.liens.https, new RegExp(`^https://${MARQUE}-a\\.node-os\\.fr/api/agenda/[^/]+/agenda\\.ics$`));
      const jeton = etat.liens.https.split("/api/agenda/")[1].split("/")[0];
      assert.deepEqual(lireJetonAgenda(jeton), { tenantId: A, userId: SALARIE_A, version: 1 });
      // Le lien n'est écrit nulle part en base.
      const { rows } = await racine.query(`SELECT row_to_json(a)::text AS ligne FROM agenda_abonnements a WHERE user_id = $1`, [SALARIE_A]);
      assert.equal(rows[0].ligne.includes(jeton.slice(0, 20)), false);
    });

    await verifier("la personne derrière un lien : son adresse en minuscules, son espace, son forfait", async () => {
      const l = await lecteurDuLien(A, SALARIE_A, 1);
      assert.deepEqual(l, {
        courriel: `paul@${MARQUE}.example`,
        estDirigeant: false,
        plan: "starter",
        entreprise: "Atelier Essai",
        site: `${MARQUE}-a.node-os.fr`,
        sources: ["relances", "taches"],
      });
    });

    await verifier("⚠️  un lien d'une autre version, ou lu sous une AUTRE entreprise, ne désigne personne", async () => {
      assert.equal(await lecteurDuLien(A, SALARIE_A, 2), null);
      assert.equal(await lecteurDuLien(B, SALARIE_A, 1), null, "la base elle-même refuse de le rendre à une autre entreprise");
      assert.equal(await lecteurDuLien(A, DIRIGEANT_A, 1), null, "pas d'abonnement, pas de lecteur");
    });

    await verifier("la preuve de lecture se note, et se compte", async () => {
      await noterLecture(A, SALARIE_A, "Google Agenda");
      await noterLecture(A, SALARIE_A, "Calendrier d'Apple");
      const a = await abonnementDe(A, SALARIE_A);
      assert.equal(a?.lectures, 2);
      assert.equal(a?.dernierLecteur, "Calendrier d'Apple");
      assert.ok(a?.derniereLectureLe);
    });

    await verifier("changer ce qui s'y affiche ne change pas le lien", async () => {
      const a = await reglerSources(A, SALARIE_A, ["relances"]);
      assert.deepEqual([a?.version, a?.sources], [1, ["relances"]]);
    });

    await verifier("⚠️  renouveler : la version monte, l'ancien lien ne désigne plus personne, la trace de lecture repart de zéro", async () => {
      const a = await renouvelerLien(A, SALARIE_A);
      assert.deepEqual([a?.version, a?.lectures, a?.dernierLecteur, a?.derniereLectureLe], [2, 0, null, null]);
      assert.equal(await lecteurDuLien(A, SALARIE_A, 1), null);
      assert.ok(await lecteurDuLien(A, SALARIE_A, 2));
    });

    await verifier("⚠️  couper : le lien ne répond plus, et la trace de lecture est EFFACÉE (c'est ce que dit la politique de confidentialité)", async () => {
      await noterLecture(A, SALARIE_A, "Outlook");
      await couperAbonnement(A, SALARIE_A);
      const a = await abonnementDe(A, SALARIE_A);
      assert.deepEqual([a?.actif, a?.lectures, a?.dernierLecteur, a?.derniereLectureLe], [false, 0, null, null]);
      assert.equal(await lecteurDuLien(A, SALARIE_A, 2), null);
      assert.equal((await etatAgenda(session(A, SALARIE_A, false, "starter"))).liens, null);
    });

    await verifier("⚠️  recréer après une coupure donne un NOUVEAU lien : l'ancien ne ressuscite pas", async () => {
      const a = await activerAbonnement(A, SALARIE_A);
      assert.deepEqual([a.version, a.actif, a.sources], [3, true, ["relances"]], "les réglages sont retrouvés, la version a monté");
      assert.equal(await lecteurDuLien(A, SALARIE_A, 2), null);
      // Réactiver un abonnement déjà en service ne change rien.
      assert.equal((await activerAbonnement(A, SALARIE_A)).version, 3);
    });

    await verifier("⚠️  un compte désactivé : son lien ne désigne plus personne", async () => {
      await racine.query(`UPDATE users SET deactivated_at = now() WHERE id = $1`, [SALARIE_A]);
      assert.equal(await lecteurDuLien(A, SALARIE_A, 3), null);
      await racine.query(`UPDATE users SET deactivated_at = NULL WHERE id = $1`, [SALARIE_A]);
      assert.ok(await lecteurDuLien(A, SALARIE_A, 3));
    });

    await verifier("un écran retiré par le Dirigeant retire la source ; il ne s'applique jamais au Dirigeant lui-même", async () => {
      await racine.query(`INSERT INTO user_page_access (tenant_id, user_id, base, slug) VALUES ($1, $2, 'crm', 'relances'), ($1, $3, 'crm', 'relances')`, [A, SALARIE_A, DIRIGEANT_A]);
      const salarie = await etatAgenda(session(A, SALARIE_A, false, "starter"));
      // Ses rendez-vous et son planning ne vivent d'aucun écran : ils restent.
      assert.deepEqual(salarie.ouvertes.map((s) => s.cle), ["rendezvous", "planning", "taches", "conges"]);
      const dirigeant = await etatAgenda(session(A, DIRIGEANT_A, true, "starter"));
      assert.ok(dirigeant.ouvertes.some((s) => s.cle === "relances"));
      await racine.query(`DELETE FROM user_page_access WHERE tenant_id = $1`, [A]);
    });

    await verifier("le frein des lectures tient ses comptes en base", async () => {
      const r = await consumeRateLimit("agenda", SALARIE_A);
      assert.equal(r.allowed, true);
      assert.equal(r.remaining, 119);
      assert.equal((await consumeRateLimit("connecteurs", SALARIE_A)).remaining, 29);
    });

    // ═══════════════════════════════ les canaux ═════════════════════════════
    console.log("   — les canaux");

    let slackId = "";
    let zapId = "";

    await verifier("⚠️  l'adresse d'un canal est chiffrée en base, et l'écran n'en reçoit qu'un aperçu", async () => {
      const slack = await creerCanal(A, { genre: "slack", libelle: "#ventes", adresse: SLACK, apercu: "hooks.slack.com · …1234", cle: null, evenements: ["piste_creee", "affaire_gagnee"], creePar: DIRIGEANT_A, detail: "Slack a bien reçu le message." });
      const zap = await creerCanal(A, { genre: "webhook", libelle: "Tableur", adresse: ZAP, apercu: "hooks.zapier.com · …9876", cle: "cle-de-signature", evenements: ["piste_creee"], creePar: DIRIGEANT_A, detail: "Le service a bien reçu le message." });
      slackId = slack.id;
      zapId = zap.id;

      const { rows } = await racine.query(`SELECT adresse_chiffree, cle_chiffree FROM connecteurs_canaux WHERE tenant_id = $1 ORDER BY cree_le`, [A]);
      for (const r of rows) {
        assert.equal(/slack|zapier|secret/i.test(r.adresse_chiffree), false, "rien de lisible en base");
        assert.equal(r.adresse_chiffree.split(":").length, 3, "vecteur, sceau, données");
      }
      assert.equal(rows[1].cle_chiffree.includes("cle-de-signature"), false);

      const montres = JSON.stringify(await canauxDe(A));
      assert.equal(/secretDuSalon|secretZap|cle-de-signature|adresse_chiffree/.test(montres), false, "ni l'adresse ni la clé ne partent vers l'écran");
      assert.ok(montres.includes("hooks.slack.com · …1234"));
      assert.ok(slack.dernierSuccesLe, "créé sur un essai réussi : il a déjà une réponse datée");
    });

    await verifier("…et le serveur, lui, la retrouve intacte pour écrire", async () => {
      const s = await canalOuvert(A, slackId);
      assert.deepEqual([s?.adresse, s?.cle, s?.genre], [SLACK, null, "slack"]);
      const z = await canalOuvert(A, zapId);
      assert.deepEqual([z?.adresse, z?.cle], [ZAP, "cle-de-signature"]);
      assert.equal(await nombreDeCanaux(A), 2);
    });

    await verifier("⚠️  une autre entreprise ne peut ni voir, ni lire, ni modifier, ni supprimer ce canal", async () => {
      assert.deepEqual(await canauxDe(B), []);
      assert.equal(await canalOuvert(B, slackId), null);
      assert.equal(await modifierCanal(B, slackId, { libelle: "détourné", actif: false }), null);
      assert.equal(await supprimerCanal(B, slackId), false);
      assert.equal(await noterResultat(B, slackId, false, "x"), null);
      await couperCanal(B, slackId, "coupé par un autre");
      const intact = await canalOuvert(A, slackId);
      assert.deepEqual([intact?.libelle, intact?.actif, intact?.coupeMotif, intact?.echecsDeSuite], ["#ventes", true, null, 0]);
      assert.equal(await nombreDeCanaux(B), 0);
    });

    await verifier("⚠️  le rôle d'exploitation sait QUELLES entreprises ont un canal — et ne peut lire ni l'adresse ni la clé", async () => {
      assert.deepEqual(await espacesARelever(), [A]);
      await assert.rejects(exploitation.query(`SELECT adresse_chiffree FROM connecteurs_canaux`), /permission denied/);
      await assert.rejects(exploitation.query(`SELECT cle_chiffree FROM connecteurs_canaux`), /permission denied/);
      await assert.rejects(exploitation.query(`SELECT * FROM connecteurs_canaux`), /permission denied/);
      await assert.rejects(exploitation.query(`SELECT libelle, adresse_apercu FROM connecteurs_canaux`), /permission denied/);
      const { rows } = await exploitation.query(`SELECT tenant_id, actif FROM connecteurs_canaux ORDER BY 1`);
      assert.equal(rows.length, 2);
    });

    await verifier("renommer, changer les événements : l'un sans toucher à l'autre", async () => {
      const a = await modifierCanal(A, slackId, { libelle: "#commerce" });
      assert.deepEqual([a?.libelle, a?.evenements, a?.actif], ["#commerce", ["piste_creee", "affaire_gagnee"], true]);
      const b = await modifierCanal(A, slackId, { evenements: ["piste_creee"] });
      assert.deepEqual([b?.libelle, b?.evenements], ["#commerce", ["piste_creee"]]);
      const c = await modifierCanal(A, slackId, {});
      assert.deepEqual([c?.libelle, c?.evenements, c?.actif], ["#commerce", ["piste_creee"], true], "une modification vide ne change rien");
    });

    await verifier("la santé d'un canal : les refus se comptent, un succès remet à zéro", async () => {
      assert.equal((await noterResultat(A, slackId, false, "Slack est momentanément indisponible (réponse 503)."))?.echecsDeSuite, 1);
      assert.equal((await noterResultat(A, slackId, false, "x".repeat(900)))?.echecsDeSuite, 2);
      const apres = (await canauxDe(A)).find((c) => c.id === slackId);
      assert.equal(apres?.dernierDetail?.length, 300, "une réponse interminable est coupée");
      const ok = await noterResultat(A, slackId, true, "Slack a bien reçu le message.");
      assert.equal(ok?.echecsDeSuite, 0);
      assert.ok(ok?.dernierSuccesLe);
    });

    // ═══════════════════════════════ la relève ══════════════════════════════
    console.log("   — la relève, en base");

    await verifier("les curseurs se posent, se relisent tels que Frappe les a écrits, et s'oublient", async () => {
      await poserCurseur(A, "piste_creee", "2026-10-06 14:00:00.123456", "2026-10-06 14:00:00.123456");
      await poserCurseur(A, "affaire_gagnee", "2026-10-06 12:00:00.000000", "2026-10-06 12:00:00.000000");
      await poserCurseur(A, "piste_creee", "2026-10-06 14:05:00.000001", "2026-10-06 14:00:00.123456");
      const c = await curseursDe(A);
      assert.deepEqual([...c.keys()].sort(), ["affaire_gagnee", "piste_creee"]);
      assert.equal(c.get("piste_creee")?.curseur, "2026-10-06 14:05:00.000001");
      assert.equal(c.get("piste_creee")?.actifDepuis, "2026-10-06 14:00:00.123456");
      assert.ok(Date.now() - (c.get("piste_creee")?.releveLe.getTime() ?? 0) < 60_000);
      assert.equal((await curseursDe(B)).size, 0);

      await oublierCurseurs(A, ["piste_creee"]);
      assert.deepEqual([...(await curseursDe(A)).keys()], ["piste_creee"]);
      await oublierCurseurs(A, []);
      assert.equal((await curseursDe(A)).size, 0, "plus aucun événement suivi : plus aucun curseur");
    });

    await verifier("⚠️  une occurrence n'est inscrite qu'UNE fois, et n'ouvre un envoi que pour les canaux abonnés à cet instant", async () => {
      const trois = [1, 2, 3].map((n) => ({ occurrence: `L-${n}`, document: `L-${n}` }));
      assert.equal(await enregistrerReperages(A, "piste_creee", trois, [slackId, zapId]), 3);
      assert.equal((await envoisEnAttente(A, 100)).length, 6);
      // La relève relit la dernière fiche à chaque passe : rien ne doit se rouvrir.
      assert.equal(await enregistrerReperages(A, "piste_creee", trois, [slackId, zapId]), 0);
      assert.equal(await enregistrerReperages(A, "piste_creee", [...trois, { occurrence: "L-4", document: "L-4" }], [slackId]), 1);
      assert.equal((await envoisEnAttente(A, 100)).length, 7);
      // La même fiche, pour un AUTRE événement, est une autre occurrence.
      assert.equal(await enregistrerReperages(A, "affaire_gagnee", [{ occurrence: "L-1", document: "L-1" }], []), 1);
      assert.equal((await envoisEnAttente(A, 100)).length, 7, "inscrite comme connue, sans aucun envoi");
      assert.equal(await enregistrerReperages(A, "piste_creee", [], [slackId]), 0);
      assert.equal((await envoisEnAttente(B, 100)).length, 0, "rien de tout cela n'existe pour l'autre entreprise");
    });

    await verifier("un envoi reporté attend son heure ; un envoi clos ne revient plus", async () => {
      const attente = await envoisEnAttente(A, 100);
      const duSlack = attente.filter((e) => e.canalId === slackId);
      assert.deepEqual(duSlack.map((e) => [e.evenement, e.document, e.tentatives]), [["piste_creee", "L-1", 0], ["piste_creee", "L-2", 0], ["piste_creee", "L-3", 0], ["piste_creee", "L-4", 0]]);

      await reporterEnvois(A, slackId, [duSlack[0].occurrenceId], 600, "Slack est momentanément indisponible.");
      await conclureEnvois(A, slackId, [duSlack[1].occurrenceId], "envoye", "Slack a bien reçu le message.");
      const apres = (await envoisEnAttente(A, 100)).filter((e) => e.canalId === slackId);
      assert.deepEqual(apres.map((e) => e.document), ["L-3", "L-4"]);

      // Reporté « dans le passé » : il est de nouveau dû, avec sa tentative comptée.
      await racine.query(`UPDATE connecteurs_envois SET prochaine_le = now() - interval '1 second' WHERE canal_id = $1 AND tentatives = 1 AND etat = 'attente'`, [slackId]);
      const revenu = (await envoisEnAttente(A, 100)).find((e) => e.canalId === slackId && e.document === "L-1");
      assert.equal(revenu?.tentatives, 1);
      // Une autre entreprise ne peut pas clore ces envois.
      await conclureEnvois(B, slackId, [duSlack[2].occurrenceId], "abandonne", "détourné");
      assert.ok((await envoisEnAttente(A, 100)).some((e) => e.canalId === slackId && e.document === "L-3"));
    });

    await verifier("⚠️  couper un canal ABANDONNE ce qui l'attendait : le rallumer ne déverse pas l'arriéré", async () => {
      const coupe = await modifierCanal(A, slackId, { actif: false });
      assert.equal(coupe?.actif, false);
      assert.equal((await envoisEnAttente(A, 100)).filter((e) => e.canalId === slackId).length, 0);
      const { rows } = await racine.query(`SELECT etat, count(*)::int AS n FROM connecteurs_envois WHERE canal_id = $1 GROUP BY etat ORDER BY etat`, [slackId]);
      assert.deepEqual(rows, [{ etat: "abandonne", n: 3 }, { etat: "envoye", n: 1 }]);

      const rallume = await modifierCanal(A, slackId, { actif: true });
      assert.equal(rallume?.actif, true);
      assert.equal((await envoisEnAttente(A, 100)).filter((e) => e.canalId === slackId).length, 0, "rien ne ressort");
      assert.deepEqual(await espacesARelever(), [A]);
    });

    await verifier("une coupure d'office porte son motif ; le Dirigeant qui rallume le lève", async () => {
      await noterResultat(A, zapId, false, "refus");
      await couperCanal(A, zapId, "Slack ne connaît plus cette adresse.");
      const coupe = (await canauxDe(A)).find((c) => c.id === zapId);
      assert.deepEqual([coupe?.actif, coupe?.coupeMotif, coupe?.echecsDeSuite], [false, "Slack ne connaît plus cette adresse.", 1]);
      assert.equal((await canauxEnService(A)).some((c) => c.id === zapId), false);
      assert.equal((await envoisEnAttente(A, 100)).length, 0);

      const rallume = await modifierCanal(A, zapId, { actif: true });
      assert.deepEqual([rallume?.actif, rallume?.coupeMotif, rallume?.echecsDeSuite], [true, null, 0]);
    });

    // ═══════════════════════════════ une passe entière ══════════════════════
    console.log("   — une passe entière, comptes tenus en base");

    const f = frappe({
      "CRM Lead": [{ name: "ANCIENNE", lead_name: "Piste d'avant", creation: "2026-10-06 09:00:00.000000" }],
      "CRM Deal Status": [{ name: "Won", type: "Won" }],
      "CRM Deal": [{ name: "D-1", organization: "Menuiserie Martin", deal_value: 12400, currency: "EUR", creation: "2026-09-01 08:00:00.000000" }],
      "CRM Status Change Log": [],
    });
    const r = reseau();
    const moyens = { registre: registreDe(A), lire: f.lire, poster: r.poster, lienDe: (site: string, chemin: string) => `https://${site}${chemin}` };
    const passe = () => executerPasse(moyens, new Date());

    await verifier("brancher : la surveillance s'amorce sur l'état présent, et rien de ce qui existe n'est annoncé", async () => {
      await modifierCanal(A, slackId, { evenements: ["piste_creee", "affaire_gagnee"] as EvenementId[] });
      assert.deepEqual(await passe(), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
      const c = await curseursDe(A);
      assert.equal(c.get("piste_creee")?.curseur, "2026-10-06 09:00:00.000000");
      assert.equal(c.get("affaire_gagnee")?.curseur, "2000-01-01 00:00:00");
      assert.deepEqual(await passe(), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
      assert.equal(r.partis.length, 0);
    });

    await verifier("une piste et une affaire gagnée : le salon reçoit deux messages, l'automatisation une fiche signée", async () => {
      f.tables["CRM Lead"].push({ name: "NOUVELLE", lead_name: "Jeanne Martin", organization: "Menuiserie Martin", email: "jeanne@exemple.fr", creation: "2026-10-06 14:01:00.000000" });
      // Le journal du CRM est daté en temps universel : deux heures plus tôt.
      f.tables["CRM Status Change Log"].push({ name: "log-1", parent: "D-1", parenttype: "CRM Deal", to: "Won", to_date: "2026-10-06 12:01:30.000000" });

      assert.deepEqual(await passe(), { reperes: 2, envoyes: 3, echecs: 0, coupes: 0, erreurs: 0 });
      const versSlack = r.partis.filter((p) => p.adresse === SLACK).map((p) => (JSON.parse(p.brut) as { text: string }).text);
      assert.equal(versSlack.length, 2);
      assert.ok(versSlack.some((t) => t.startsWith("🆕 Nouvelle piste — *Jeanne Martin* · Menuiserie Martin")));
      assert.ok(versSlack.some((t) => t.startsWith("🎉 Affaire gagnée — *Menuiserie Martin*")));
      assert.ok(versSlack.every((t) => !t.includes("jeanne@")), "pas d'adresse e-mail dans un salon");

      const [versZap] = r.partis.filter((p) => p.adresse === ZAP);
      const recu = JSON.parse(versZap.brut) as { evenement: string; document: { email: string } };
      assert.deepEqual([recu.evenement, recu.document.email], ["piste_creee", "jeanne@exemple.fr"]);
      assert.equal(versZap.enTetes["X-NodeOS-Signature"], `sha256=${createHmac("sha256", "cle-de-signature").update(versZap.brut).digest("hex")}`);
    });

    await verifier("⚠️  la passe suivante n'envoie RIEN : la base se souvient de ce qui est parti", async () => {
      const avant = r.partis.length;
      for (let i = 0; i < 3; i++) assert.deepEqual(await passe(), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
      assert.equal(r.partis.length, avant);
      const canal = (await canauxDe(A)).find((c) => c.id === slackId);
      assert.equal(canal?.dernierDetail, "Slack a bien reçu le message.");
      assert.equal(canal?.echecsDeSuite, 0);
    });

    await verifier("⚠️  Slack répond « no_service » : le canal est coupé EN BASE, avec le motif que l'écran montrera", async () => {
      f.tables["CRM Lead"].push({ name: "SUIVANTE", lead_name: "Luc Petit", creation: "2026-10-06 14:10:00.000000" });
      r.repondra(SLACK, { statut: 404, corps: "no_service", attendreS: null });

      assert.deepEqual(await passe(), { reperes: 1, envoyes: 1, echecs: 1, coupes: 1, erreurs: 0 });
      const canal = (await canauxDe(A)).find((c) => c.id === slackId);
      assert.deepEqual([canal?.actif, canal?.coupeMotif], [false, "Slack ne connaît plus cette adresse : le webhook a été supprimé ou désactivé."]);
      assert.deepEqual((await canauxEnService(A)).map((c) => c.id), [zapId], "l'automatisation, elle, continue");

      // L'événement que seul le canal coupé suivait n'est plus relevé du tout.
      assert.deepEqual(await passe(), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 });
      assert.deepEqual([...(await curseursDe(A)).keys()], ["piste_creee"]);
    });

    await verifier("un canal Microsoft Teams s'enregistre (migration 060) ; un genre que le code ne sait pas servir, non", async () => {
      const teams = await creerCanal(A, {
        genre: "teams",
        libelle: "Canal Ventes",
        adresse: "https://prod-12.francecentral.logic.azure.com/workflows/0123/triggers/manual/paths/invoke?sig=essai",
        apercu: "prod-12.francecentral.logic.azure.com · …ssai",
        cle: null,
        evenements: ["affaire_gagnee"],
        creePar: DIRIGEANT_A,
        detail: "Microsoft Teams a accepté l'essai, et vous avez confirmé qu'il est arrivé.",
      });
      assert.equal((await canauxDe(A)).find((c) => c.id === teams.id)?.genre, "teams");
      await assert.rejects(
        racine.query(
          `INSERT INTO connecteurs_canaux (tenant_id, genre, libelle, adresse_chiffree, adresse_apercu) VALUES ($1, 'mattermost', 'x', 'x', 'x')`,
          [A],
        ),
        /connecteurs_canaux_genre_check/,
      );
      assert.equal(await supprimerCanal(A, teams.id), true);
    });

    await verifier("supprimer un canal emporte ses envois, pas la mémoire de ce qui a été annoncé", async () => {
      assert.equal(await supprimerCanal(A, slackId), true);
      assert.equal(await supprimerCanal(A, slackId), false);
      const { rows } = await racine.query(
        `SELECT (SELECT count(*)::int FROM connecteurs_envois WHERE canal_id = $1) AS envois,
                (SELECT count(*)::int FROM connecteurs_occurrences WHERE tenant_id = $2) AS occurrences`,
        [slackId, A],
      );
      assert.equal(rows[0].envois, 0);
      assert.ok(rows[0].occurrences >= 7);
    });

    await verifier("l'espace d'une entreprise sans site n'est pas relevé", async () => {
      assert.deepEqual(await espaceDe(A), { plan: "starter", nom: "Atelier Essai", site: `${MARQUE}-a.node-os.fr` });
      await racine.query(`UPDATE tenants SET frappe_site = NULL WHERE id = $1`, [B]);
      assert.equal(await espaceDe(B), null);
    });
  } finally {
    // ═══════════════════════════════ le ménage ══════════════════════════════
    await retirer();
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM agenda_abonnements      WHERE tenant_id = ANY($1::uuid[])) AS abonnements,
              (SELECT count(*)::int FROM connecteurs_canaux      WHERE tenant_id = ANY($1::uuid[])) AS canaux,
              (SELECT count(*)::int FROM connecteurs_curseurs    WHERE tenant_id = ANY($1::uuid[])) AS curseurs,
              (SELECT count(*)::int FROM connecteurs_occurrences WHERE tenant_id = ANY($1::uuid[])) AS occurrences,
              (SELECT count(*)::int FROM connecteurs_envois      WHERE tenant_id = ANY($1::uuid[])) AS envois`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    assert.deepEqual(rows[0], { abonnements: 0, canaux: 0, curseurs: 0, occurrences: 0, envois: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte tout : abonnements, canaux, curseurs, occurrences, envois");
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
