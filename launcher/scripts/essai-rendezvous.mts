/**
 * Essai de l'affichage des rendez-vous contre une VRAIE base, hors session.
 *
 * `npm test` rejoue la lecture avec des moyens en mémoire : il ne voit ni une
 * politique de cloisonnement trop large, ni un droit laissé au rôle
 * d'exploitation, ni une requête SQL qui oublierait la personne. Ici c'est le
 * vrai code (`lib/agenda/rendezvous*.ts`) qui lit et écrit dans PostgreSQL,
 * sous les vrais rôles et la RLS forcée — la demande, la garde du jeton, la
 * trace, et ce qui part quand on délie.
 *
 * Reste un double : l'agenda lui-même. Ce que Google et Microsoft répondent se
 * constate sur un vrai compte (`ops/RENDEZ-VOUS.md`).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=rendezvous ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { activerMiroir } from "@/lib/agenda/miroir-depot";
import type { MoyensDeLecture } from "@/lib/agenda/rendezvous";
import { cesserLaLecture, comptesEtDemandes, demanderLaLecture, lecturesDemandees, noterLecture } from "@/lib/agenda/rendezvous-depot";
import { SANS_RENDEZVOUS, etatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { agendasALire, moyensDeLecture, vosRendezVous } from "@/lib/agenda/rendezvous-lecture";
import { fournisseursDeRendezVous, rendezVousEnEssai, rendezVousOuvertsA } from "@/lib/agenda/rendezvous-ouverture";
import { delierCompte, enregistrerCompte, marquerRompue } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { withTenant } from "@/lib/db/tenant";
import { PORTEE_AGENDA, PORTEE_RENDEZVOUS } from "@/lib/google-agenda/oauth";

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
const MARQUE = `essai-rendezvous-${A.slice(0, 8)}`;

process.env.GOOGLE_OAUTH_CLIENT_ID = "essai.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
// ⚠️  Tout le RESTE est ouvert à tous. La lecture des rendez-vous, elle, n'est
//     ouverte qu'à A, et chez Google seulement.
process.env.MICROSOFT365_ESPACES = "*";
process.env.GOOGLE_AGENDA_ESPACES = "*";
process.env.GOOGLE_DRIVE_ESPACES = "*";
process.env.GOOGLE_RENDEZVOUS_ESPACES = A;
process.env.MICROSOFT365_RENDEZVOUS_ESPACES = "";

// Mercredi 7 octobre 2026, 22 h 30 à Paris.
const SOIR = new Date("2026-10-07T20:30:00Z");
const SECRET = "INTITULE-QUI-NE-DOIT-ETRE-NULLE-PART";

const relier = (userId: string, o: { tenantId?: string; fournisseur?: Fournisseur; identifiant?: string; portees?: string[] } = {}) =>
  enregistrerCompte({
    tenantId: o.tenantId ?? A,
    userId,
    fournisseur: o.fournisseur ?? "google",
    identite: { compte: `${userId.slice(0, 6)}@atelier.example`, nom: null, identifiant: o.identifiant ?? `sub-${userId}`, annuaire: "" },
    jetons: { acces: `jeton-de-${userId}`, rafraichissement: "renouvellement-d-essai", dureeSecondes: 3600, portees: o.portees ?? ["openid", PORTEE_RENDEZVOUS] },
    maintenant: new Date(),
  });

// ── Un agenda en mémoire ────────────────────────────────────────────────────
const appels: Array<{ fournisseur: Fournisseur; jeton: string }> = [];
let reponse: () => unknown = () => ({ items: [] });
const evenements = (n: number) => ({
  items: Array.from({ length: n }, (_, i) => ({
    summary: `${SECRET} ${i}`,
    location: `${SECRET} (lieu)`,
    start: { dateTime: `2026-10-08T${String(9 + i).padStart(2, "0")}:00:00+02:00` },
    end: { dateTime: `2026-10-08T${String(9 + i).padStart(2, "0")}:30:00+02:00` },
  })),
});
const fauxAgenda: MoyensDeLecture["lire"] = async (fournisseur, jeton) => {
  appels.push({ fournisseur, jeton });
  return reponse();
};
const session = (userId: string, tenantId = A) => ({ tenantId, userId });
/** Le VRAI jeton (déchiffré, sous verrou) et la vraie autorisation, contre le faux agenda. */
const lire = (userId: string, tenantId = A) => vosRendezVous(session(userId, tenantId), SOIR, moyensDeLecture(session(userId, tenantId), SOIR, fauxAgenda));

const lignes = async () => {
  const { rows } = await racine.query(
    `SELECT l.user_id, l.demande_le, l.lu_le, l.nombre, l.refus, l.refus_le, row_to_json(l)::text AS tout
       FROM rendezvous_lectures l WHERE l.tenant_id = ANY($1::uuid[]) ORDER BY l.demande_le`,
    [[A, B]],
  );
  return rows as Array<{ user_id: string; demande_le: Date; lu_le: Date | null; nombre: number | null; refus: string | null; refus_le: Date | null; tout: string }>;
};
const refuseParLaBase = (motif: string | RegExp) => (err: unknown) =>
  err instanceof Error && (typeof motif === "string" ? err.message.includes(motif) : motif.test(err.message));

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

    await verifier("fermée par défaut : ouverte à la seule entreprise nommée, chez le seul fournisseur nommé", async () => {
      assert.equal(await rendezVousOuvertsA("google", A), true);
      assert.equal(await rendezVousOuvertsA("google", B), false);
      assert.equal(await rendezVousOuvertsA("microsoft", A), false, "l'agenda Microsoft ouvert à tous n'ouvre pas la lecture");
      assert.deepEqual(await fournisseursDeRendezVous(A), ["google"]);
      assert.deepEqual(await fournisseursDeRendezVous(B), []);
      assert.equal(rendezVousEnEssai("google", A), true);
      assert.deepEqual(await etatDesRendezVous(session(AUTRE, B)), SANS_RENDEZVOUS);
    });

    await verifier("la liaison « rendezvous » est un usage que la base admet, et qui revient avec son état", async () => {
      const { etat, temoin } = await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: MARIE, site: `${MARQUE}-a.node-os.fr`, portees: ["openid", PORTEE_RENDEZVOUS], usage: "rendezvous" });
      const issue = await consommerLiaison("google", etat, temoin);
      assert.equal(issue.ok && issue.liaison.usage, "rendezvous");
      await assert.rejects(
        racine.query(
          `INSERT INTO comptes_relies_etats (etat, fournisseur, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, expire_le, usage)
           VALUES ('gagenda.essai-usage', 'google', $1, $2, 'x', 'v', 'e', '{}', now() + interval '1 minute', 'messagerie')`,
          [A, MARIE],
        ),
        refuseParLaBase("comptes_relies_etats_usage_check"),
      );
    });

    console.log("   — sans demande, rien n'est lu");

    await verifier("⚠️  un compte relié qui PORTE de quoi lire n'est pas lu tant que la personne ne l'a pas demandé", async () => {
      await relier(MARIE);
      reponse = () => evenements(2);
      assert.deepEqual(await agendasALire(session(MARIE)), []);
      const lu = await lire(MARIE);
      assert.deepEqual(lu, { jours: ["2026-10-07", "2026-10-08"], rendezVous: [], agendas: [] });
      assert.equal(appels.length, 0, "aucun appel ne part vers l'agenda");
      assert.deepEqual(await lignes(), []);
      const etat = await etatDesRendezVous(session(MARIE));
      assert.deepEqual(etat.comptes.google, { compte: `${MARIE.slice(0, 6)}@atelier.example`, rompue: false, permise: true, seul: true, demandeLe: null, luLe: null, nombre: null, refus: null });
    });

    await verifier("un compte relié chez un fournisseur où la lecture est FERMÉE n'apparaît pas, et n'est pas lu", async () => {
      // Marie a aussi relié son agenda Outlook — qui porte de quoi lire. La lecture n'y est pas ouverte à son espace.
      await relier(MARIE, { fournisseur: "microsoft", portees: ["openid", "offline_access", "Calendars.ReadWrite"] });
      const etat = await etatDesRendezVous(session(MARIE));
      assert.deepEqual(etat.fournisseurs, ["google"]);
      assert.deepEqual(Object.keys(etat.comptes), ["google"]);
      // Même si une demande existait chez lui, rien ne serait lu.
      assert.equal(await demanderLaLecture(A, MARIE, "microsoft"), true);
      assert.deepEqual(await agendasALire(session(MARIE)), []);
      assert.deepEqual((await lire(MARIE)).agendas, []);
      assert.equal(appels.length, 0);
      await delierCompte(A, MARIE, "microsoft");
      assert.deepEqual(await lignes(), []);
    });

    await verifier("demander sans compte relié ne crée rien", async () => {
      assert.equal(await demanderLaLecture(A, PAUL, "google"), false);
      assert.equal(await demanderLaLecture(A, MARIE, "microsoft"), false, "le compte Google de Marie ne vaut pas chez Microsoft");
      assert.deepEqual(await lignes(), []);
    });

    console.log("   — la demande, la lecture, la trace");

    await verifier("la demande est une ligne, rattachée à SA personne ; la redemander ne change pas sa date", async () => {
      assert.equal(await demanderLaLecture(A, MARIE, "google"), true);
      const [avant] = await lignes();
      assert.equal(avant.user_id, MARIE);
      assert.deepEqual([avant.lu_le, avant.nombre, avant.refus], [null, null, null]);
      assert.equal(await demanderLaLecture(A, MARIE, "google"), true);
      const apres = await lignes();
      assert.equal(apres.length, 1);
      assert.equal(apres[0].demande_le.getTime(), avant.demande_le.getTime());
      assert.deepEqual(await lecturesDemandees(A, MARIE), ["google"]);
      assert.deepEqual(await agendasALire(session(MARIE)), ["google"]);
    });

    await verifier("la lecture part avec le jeton de CETTE personne, et note une date et un nombre", async () => {
      reponse = () => evenements(3);
      const lu = await lire(MARIE);
      assert.deepEqual(appels, [{ fournisseur: "google", jeton: `jeton-de-${MARIE}` }], "le jeton a été déchiffré et présenté tel quel");
      assert.deepEqual(lu.agendas, [{ fournisseur: "google", refus: null, nombre: 3, illisibles: 0, tronque: false }]);
      assert.equal(lu.rendezVous.length, 3);
      const [l] = await lignes();
      assert.ok(l.lu_le instanceof Date);
      assert.deepEqual([l.nombre, l.refus, l.refus_le], [3, null, null]);
    });

    await verifier("⚠️  RIEN de ce qui a été lu n'est dans la base : ni dans la trace, ni dans le compte relié", async () => {
      const [l] = await lignes();
      assert.equal(l.tout.includes(SECRET), false);
      const { rows } = await racine.query(
        `SELECT (SELECT string_agg(row_to_json(c)::text, ' ') FROM comptes_relies c WHERE c.tenant_id = $1) AS comptes,
                (SELECT string_agg(row_to_json(m)::text, ' ') FROM agenda_miroirs m WHERE m.tenant_id = $1) AS miroirs`,
        [A],
      );
      assert.equal(String(rows[0].comptes).includes(SECRET), false);
      assert.equal(String(rows[0].miroirs ?? "").includes(SECRET), false);
      // Et la table n'a de place pour aucun texte libre.
      const colonnes = await racine.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'rendezvous_lectures' ORDER BY ordinal_position`,
      );
      assert.deepEqual(
        colonnes.rows.map((c) => `${c.column_name}:${c.data_type}`),
        ["compte_id:uuid", "tenant_id:uuid", "user_id:uuid", "demande_le:timestamp with time zone", "lu_le:timestamp with time zone", "nombre:integer", "refus:character varying", "refus_le:timestamp with time zone"],
      );
    });

    await verifier("relire dans la minute ne réécrit pas la trace ; un nombre différent, si", async () => {
      const [avant] = await lignes();
      appels.length = 0;
      await lire(MARIE);
      assert.equal(appels.length, 1, "la lecture, elle, a bien eu lieu");
      assert.equal((await lignes())[0].lu_le?.getTime(), avant.lu_le?.getTime());
      reponse = () => evenements(5);
      await lire(MARIE);
      const [apres] = await lignes();
      assert.equal(apres.nombre, 5);
      assert.ok((apres.lu_le?.getTime() ?? 0) >= (avant.lu_le?.getTime() ?? 0));
      // Passé la minute, la même lecture est de nouveau notée : l'écran dit « dernière lecture », pas « première ».
      await racine.query("UPDATE rendezvous_lectures SET lu_le = now() - interval '2 minutes' WHERE user_id = $1", [MARIE]);
      const [vieillie] = await lignes();
      await lire(MARIE);
      const [renotee] = await lignes();
      assert.equal(renotee.nombre, 5);
      assert.ok((renotee.lu_le?.getTime() ?? 0) > (vieillie.lu_le?.getTime() ?? 0) + 60_000);
    });

    await verifier("un agenda qui refuse laisse un MOT, et garde la date de la dernière lecture réussie", async () => {
      const [avant] = await lignes();
      reponse = () => {
        throw new ErreurDeFournisseur("droit", 403, "insufficientPermissions");
      };
      const lu = await lire(MARIE);
      assert.deepEqual(lu.agendas, [{ fournisseur: "google", refus: "autorisation", nombre: 0, illisibles: 0, tronque: false }]);
      const [refuse] = await lignes();
      assert.equal(refuse.refus, "autorisation");
      assert.ok(refuse.refus_le instanceof Date);
      assert.equal(refuse.lu_le?.getTime(), avant.lu_le?.getTime());
      assert.equal(refuse.nombre, 5, "ce qui avait été lu reste dit");
      assert.equal((await etatDesRendezVous(session(MARIE))).comptes.google?.refus, "autorisation");
      // La lecture suivante qui aboutit efface le mot — même si elle rend le MÊME nombre qu'avant le
      // refus, dans la même minute : sans cela, l'écran dirait « autorisation manquante » au-dessus
      // d'un accueil qui affiche bel et bien les rendez-vous.
      reponse = () => evenements(5);
      await lire(MARIE);
      const [repris] = await lignes();
      assert.deepEqual([repris.refus, repris.refus_le, repris.nombre], [null, null, 5]);
      reponse = () => evenements(1);
      await lire(MARIE);
      assert.equal((await lignes())[0].nombre, 1);
    });

    await verifier("un mot que le code ne connaît pas est refusé par la longueur, et ignoré à la lecture", async () => {
      await assert.rejects(racine.query("UPDATE rendezvous_lectures SET refus = $2 WHERE user_id = $1", [MARIE, "x".repeat(25)]), refuseParLaBase("value too long"));
      await racine.query("UPDATE rendezvous_lectures SET refus = 'mot_inconnu' WHERE user_id = $1", [MARIE]);
      assert.equal((await etatDesRendezVous(session(MARIE))).comptes.google?.refus, null);
      await racine.query("UPDATE rendezvous_lectures SET refus = NULL WHERE user_id = $1", [MARIE]);
    });

    await verifier("une liaison rompue : rien ne part vers l'agenda, et la trace dit « à relier »", async () => {
      await marquerRompue(A, MARIE, "google", "Google ne reconnaît plus cette liaison.");
      appels.length = 0;
      const lu = await lire(MARIE);
      assert.deepEqual(lu.agendas.map((a) => a.refus), ["a_relier"]);
      assert.equal(appels.length, 0);
      const etat = (await etatDesRendezVous(session(MARIE))).comptes.google;
      assert.deepEqual([etat?.rompue, etat?.refus], [true, "a_relier"]);
      // Relier de nouveau le MÊME compte : la demande est toujours là, et la lecture reprend.
      await relier(MARIE);
      assert.deepEqual(await lecturesDemandees(A, MARIE), ["google"]);
      reponse = () => evenements(2);
      assert.deepEqual((await lire(MARIE)).agendas.map((a) => [a.refus, a.nombre]), [[null, 2]]);
    });

    console.log("   — à chacun les siens");

    await verifier("⚠️  un collègue de la même entreprise ne lit pas l'agenda de Marie, et ne touche pas à sa demande", async () => {
      appels.length = 0;
      assert.deepEqual(await lecturesDemandees(A, PAUL), []);
      assert.deepEqual((await lire(PAUL)).agendas, []);
      assert.equal(appels.length, 0);
      assert.deepEqual((await etatDesRendezVous(session(PAUL))).comptes, {});
      assert.deepEqual(await comptesEtDemandes(A, PAUL), []);
      // Ses gestes ne portent que sur LUI.
      assert.equal(await cesserLaLecture(A, PAUL, "google"), false);
      await noterLecture(A, PAUL, { fournisseur: "google", refus: "a_relier", nombre: 0, illisibles: 0, tronque: false });
      const [l] = await lignes();
      assert.deepEqual([l.user_id, l.refus, l.nombre], [MARIE, null, 2]);
    });

    await verifier("chacun a sa demande et son jeton : Paul relie le sien, et ne lit que le sien", async () => {
      await relier(PAUL);
      assert.equal(await demanderLaLecture(A, PAUL, "google"), true);
      appels.length = 0;
      // Paul a quatre rendez-vous, Marie en avait deux : sa lecture ne doit rien écrire sur la ligne de Marie.
      reponse = () => evenements(4);
      await lire(PAUL);
      assert.deepEqual(appels, [{ fournisseur: "google", jeton: `jeton-de-${PAUL}` }]);
      const parPersonne = Object.fromEntries((await lignes()).map((l) => [l.user_id, l.nombre]));
      assert.deepEqual(parPersonne, { [MARIE]: 2, [PAUL]: 4 });
      assert.equal(await cesserLaLecture(A, PAUL, "google"), true);
      assert.deepEqual((await lignes()).map((l) => l.user_id), [MARIE]);
      await delierCompte(A, PAUL, "google");
    });

    await verifier("⚠️  une autre entreprise ne voit pas la demande, et ne peut pas en écrire une chez sa voisine", async () => {
      const { rows } = await withTenant(B, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM rendezvous_lectures"));
      assert.equal(rows[0].n, 0);
      const compte = (await racine.query("SELECT id FROM comptes_relies WHERE user_id = $1", [MARIE])).rows[0].id as string;
      // ⚠️  La ligne de Marie est retirée D'ABORD : sans cela, c'est la clé déjà prise qui refuserait
      //     l'écriture, et une politique trop large passerait inaperçue.
      await racine.query("DELETE FROM rendezvous_lectures WHERE user_id = $1", [MARIE]);
      await assert.rejects(
        withTenant(B, (tx) => tx.query("INSERT INTO rendezvous_lectures (compte_id, tenant_id, user_id) VALUES ($1, $2, $3)", [compte, A, MARIE])),
        refuseParLaBase("row-level security"),
      );
      assert.deepEqual(await lignes(), []);
      // Même en contournant la politique, une demande ne se rattache pas à la personne d'une AUTRE entreprise.
      await assert.rejects(
        racine.query("INSERT INTO rendezvous_lectures (compte_id, tenant_id, user_id) VALUES ($1, $2, $3)", [compte, A, AUTRE]),
        refuseParLaBase("rendezvous_lectures_user_fk"),
      );
      assert.equal(await demanderLaLecture(A, MARIE, "google"), true);
      // Lue depuis l'autre entreprise, la personne n'a ni compte ni demande.
      assert.deepEqual(await comptesEtDemandes(B, MARIE), []);
      assert.deepEqual(await lecturesDemandees(B, MARIE), []);
    });

    await verifier("⚠️  le rôle d'exploitation ne lit RIEN de cette table ; la sauvegarde, elle, peut tout lire", async () => {
      await assert.rejects(exploitation.query("SELECT * FROM rendezvous_lectures"), refuseParLaBase("permission denied"));
      await assert.rejects(exploitation.query("SELECT count(*) FROM rendezvous_lectures"), refuseParLaBase("permission denied"));
      await assert.rejects(exploitation.query("SELECT user_id FROM rendezvous_lectures"), refuseParLaBase("permission denied"));
      const { rows } = await racine.query(
        `SELECT has_table_privilege('nodeos_backup', 'rendezvous_lectures', 'SELECT') AS sauvegarde,
                has_table_privilege('nodeos_admin', 'rendezvous_lectures', 'SELECT') AS exploitation,
                has_any_column_privilege('nodeos_admin', 'rendezvous_lectures', 'SELECT') AS une_colonne`,
      );
      assert.deepEqual(rows[0], { sauvegarde: true, exploitation: false, une_colonne: false });
    });

    console.log("   — ce qui retire la demande");

    await verifier("fermée à l'espace : plus rien n'est lu, même pour qui l'avait demandée — et chacun peut encore la retirer", async () => {
      process.env.GOOGLE_RENDEZVOUS_ESPACES = B;
      appels.length = 0;
      assert.deepEqual(await agendasALire(session(MARIE)), []);
      assert.deepEqual((await lire(MARIE)).agendas, []);
      assert.equal(appels.length, 0);
      assert.deepEqual(await etatDesRendezVous(session(MARIE)), SANS_RENDEZVOUS);
      assert.deepEqual(await lecturesDemandees(A, MARIE), ["google"], "la demande, elle, n'a pas été effacée d'office");
      process.env.GOOGLE_RENDEZVOUS_ESPACES = A;
      assert.deepEqual(await agendasALire(session(MARIE)), ["google"]);
    });

    await verifier("« seul » : le compte ne sert qu'à cela tant que rien d'autre ne s'appuie sur lui, ni ne s'y lit dans ses autorisations", async () => {
      assert.equal((await etatDesRendezVous(session(MARIE))).comptes.google?.seul, true);
      // Le même compte, relié AUSSI pour l'agenda.
      await relier(MARIE, { portees: ["openid", PORTEE_RENDEZVOUS, PORTEE_AGENDA] });
      assert.equal((await etatDesRendezVous(session(MARIE))).comptes.google?.seul, false);
      assert.deepEqual(await lecturesDemandees(A, MARIE), ["google"], "relier le même compte pour autre chose garde la demande");
      // Un miroir d'agenda s'appuie sur lui : même si l'autorisation de l'agenda disparaît, il n'est pas « seul ».
      await activerMiroir(A, MARIE, "google");
      await relier(MARIE);
      const etat = (await etatDesRendezVous(session(MARIE))).comptes.google;
      assert.equal(etat?.seul, false, "un miroir existe : le panneau de l'agenda a encore à en dire");
      assert.equal((await comptesEtDemandes(A, MARIE))[0].employe, true);
      await racine.query("DELETE FROM agenda_miroirs WHERE user_id = $1", [MARIE]);
      assert.equal((await etatDesRendezVous(session(MARIE))).comptes.google?.seul, true);
    });

    await verifier("un compte qui ne porte plus de quoi lire : la demande reste, la lecture dit « autorisation », et rien ne part", async () => {
      await relier(MARIE, { portees: ["openid", PORTEE_AGENDA] });
      appels.length = 0;
      const lu = await lire(MARIE);
      assert.deepEqual(lu.agendas.map((a) => a.refus), ["autorisation"]);
      assert.equal(appels.length, 0, "on ne présente pas à l'agenda un jeton qu'on sait insuffisant");
      const etat = (await etatDesRendezVous(session(MARIE))).comptes.google;
      assert.deepEqual([etat?.permise, etat?.refus], [false, "autorisation"]);
      await relier(MARIE);
    });

    await verifier("⚠️  relier un AUTRE compte retire la demande : c'est un autre agenda, que personne n'a demandé à lire", async () => {
      assert.deepEqual(await lecturesDemandees(A, MARIE), ["google"]);
      await relier(MARIE, { identifiant: "sub-un-autre-compte" });
      assert.deepEqual(await lecturesDemandees(A, MARIE), []);
      assert.deepEqual(await lignes(), []);
      appels.length = 0;
      assert.deepEqual((await lire(MARIE)).agendas, []);
      assert.equal(appels.length, 0);
    });

    await verifier("cesser retire la demande, une fois ; délier le compte l'emporte", async () => {
      assert.equal(await demanderLaLecture(A, MARIE, "google"), true);
      assert.equal(await cesserLaLecture(A, MARIE, "google"), true);
      assert.equal(await cesserLaLecture(A, MARIE, "google"), false);
      assert.deepEqual(await lignes(), []);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM comptes_relies WHERE user_id = $1", [MARIE])).rows[0].n, 1, "cesser ne délie pas de lui-même : c'est la route qui en décide");
      assert.equal(await demanderLaLecture(A, MARIE, "google"), true);
      await delierCompte(A, MARIE, "google");
      assert.deepEqual(await lignes(), []);
      assert.deepEqual(await comptesEtDemandes(A, MARIE), []);
    });

    await verifier("une personne supprimée emporte sa demande", async () => {
      await relier(PAUL);
      assert.equal(await demanderLaLecture(A, PAUL, "google"), true);
      await racine.query("DELETE FROM users WHERE id = $1", [PAUL]);
      assert.deepEqual(await lignes(), []);
    });

    await relier(MARIE);
    await demanderLaLecture(A, MARIE, "google");
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM rendezvous_lectures WHERE tenant_id = ANY($1::uuid[])) AS demandes,
              (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = ANY($1::uuid[])) AS comptes`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    assert.deepEqual(rows[0], { demandes: 0, comptes: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses demandes de lecture");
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
