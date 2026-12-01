/**
 * Essai des positions de la carte du CRM contre une VRAIE base, hors session.
 *
 * `npm test` vérifie ce qu'on croit d'une réponse de l'IGN. Il ne voit pas ce
 * que PostgreSQL garde d'une adresse, ni si une entreprise lit les points
 * d'une autre, ni si une adresse introuvable est redemandée sans fin. Ici
 * c'est le vrai code (`lib/crm/positions.ts`, `lib/crm/geocodage.ts`) qui lit
 * et écrit, sous les vrais rôles et la RLS forcée.
 *
 * ⚠️  Le service de l'IGN, lui, est REMPLACÉ : `fetch` rend des réponses
 *     écrites ici, dans le format relevé sur le vrai service le 12/10/2026.
 *     L'essai ne dépend d'aucun réseau, et compte chaque question posée.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=positions ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { REESSAI_JOURS, empreinteDAdresse, positionsDe } from "@/lib/crm/positions";
import { NOUVELLES_PAR_APPEL, cleDAdresse } from "@/lib/crm/position";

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
const MARQUE = `essai-positions-${A.slice(0, 8)}`;

// ── Le faux service ─────────────────────────────────────────────────────────
const questions: string[] = [];
let sature = false;
const fetchDOrigine = globalThis.fetch;

const reponse = (features: unknown[]) => new Response(JSON.stringify({ type: "FeatureCollection", features }), { status: 200, headers: { "Content-Type": "application/json" } });
const point = (lon: number, lat: number, proprietes: Record<string, unknown>) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: proprietes });

globalThis.fetch = (async (adresse: string | URL | Request) => {
  const url = new URL(String(adresse));
  if (url.hostname !== "data.geopf.fr") return fetchDOrigine(adresse as string);
  const q = url.searchParams.get("q") ?? "";
  questions.push(`${url.searchParams.get("type") === "municipality" ? "commune" : "adresse"}:${q}`);
  if (sature) return new Response("{}", { status: 429 });
  if (url.searchParams.get("type") === "municipality") {
    // Une commune nouvelle : sous le code postal de la fiche le service ne rend
    // rien, par son nom seul il la connaît — sous un AUTRE code du même département.
    if (/thue et mue/i.test(q)) {
      return url.searchParams.get("postcode") ? reponse([]) : reponse([point(-0.5, 49.2, { score: 0.94, type: "municipality", postcode: "14210", city: "Thue et Mue", name: "Thue et Mue", label: "Thue et Mue" })]);
    }
    if (/bayeux/i.test(q)) return reponse([point(-0.702334, 49.278188, { score: 0.95, type: "municipality", postcode: "14400", city: "Bayeux", name: "Bayeux", label: "Bayeux" })]);
    return reponse([]);
  }
  if (/laiti[eè]re/i.test(q)) return reponse([point(-0.702637, 49.276188, { score: 0.97, type: "housenumber", postcode: "14400", city: "Bayeux", label: "19 Rue Laitière 14400 Bayeux" })]);
  // Une place qui n'existe pas : le vrai service rend une rue voisine, mal notée.
  if (/libert/i.test(q)) return reponse([point(-0.707218, 49.274648, { score: 0.52, type: "street", postcode: "14400", city: "Bayeux", label: "Rue de la Poterie 14400 Bayeux" })]);
  // Un lieu-dit devant le numéro : mal notée entière, bien notée depuis son numéro.
  if (/herviere/i.test(q)) {
    return reponse([point(-1.2, 48.87, { score: /^46 /.test(q) ? 0.95 : 0.49, type: "housenumber", postcode: "50800", city: "La Colombe", label: "46 Rue de la Hervière 50800 La Colombe" })]);
  }
  const numero = /^(\d+) rue du lot/i.exec(q);
  if (numero) return reponse([point(-0.7 - Number(numero[1]) / 10000, 49.27, { score: 0.9, type: "housenumber", postcode: "14400", city: "Bayeux", label: q })]);
  return reponse([]);
}) as typeof fetch;

const oui = async () => true;
const LAITIERE = { adresse: "19 rue Laitière", codePostal: "14400", ville: "Bayeux" };
const LIBERTE = { adresse: "Place de la Liberté", codePostal: "14400", ville: "Bayeux" };
const NULLE_PART = { adresse: "3 impasse Inconnue", codePostal: "99999", ville: "Zzqqxx" };

const lignes = async (tenant: string) =>
  (await racine.query("SELECT empreinte, precision, latitude, longitude, calculee_le, demandee_le FROM positions_adresses WHERE tenant_id = $1 ORDER BY empreinte", [tenant]))
    .rows as { empreinte: string; precision: string; latitude: number | null; longitude: number | null; calculee_le: Date; demandee_le: Date }[];

async function main(): Promise<void> {
  await Promise.all([racine.connect(), application.connect(), exploitation.connect()]);
  await racine.query(
    `INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'freemium', $4)`,
    [A, B, `${MARQUE}-a.node-os.fr`, `${MARQUE}-b.node-os.fr`],
  );

  try {
    await verifier("une adresse inconnue est demandée au service, et son point rendu", async () => {
      const { positions, reportees } = await positionsDe(A, [LAITIERE], oui);
      assert.deepEqual(positions, [{ etat: "trouvee", lat: 49.276188, lon: -0.702637, precision: "adresse" }]);
      assert.equal(reportees, 0);
      assert.deepEqual(questions, ["adresse:19 rue Laitière 14400 Bayeux"]);
    });

    await verifier("⚠️  la base garde une EMPREINTE et un point — ni l'adresse, ni un nom", async () => {
      const [ligne] = await lignes(A);
      assert.equal(ligne.empreinte, empreinteDAdresse(A, cleDAdresse(LAITIERE)));
      assert.match(ligne.empreinte, /^[0-9a-f]{64}$/);
      assert.deepEqual([ligne.precision, ligne.latitude, ligne.longitude], ["adresse", 49.276188, -0.702637]);
      const colonnes = (await racine.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'positions_adresses' ORDER BY 1")).rows.map((r) => r.column_name);
      assert.deepEqual(colonnes, ["calculee_le", "demandee_le", "empreinte", "latitude", "longitude", "precision", "tenant_id"]);
      const brut = JSON.stringify((await racine.query("SELECT * FROM positions_adresses WHERE tenant_id = $1", [A])).rows);
      assert.doesNotMatch(brut, /laiti|bayeux|14400/i);
    });

    await verifier("redemandée, elle vient de la base : le service n'est pas interrogé", async () => {
      questions.length = 0;
      const { positions } = await positionsDe(A, [LAITIERE, LAITIERE], oui);
      assert.equal(positions.length, 2);
      // Le MÊME point qu'à la première demande — latitude et longitude à leur place.
      for (const p of positions) assert.deepEqual(p, { etat: "trouvee", lat: 49.276188, lon: -0.702637, precision: "adresse" });
      assert.deepEqual(questions, []);
    });

    await verifier("la casse et les espaces ne font pas une autre adresse", async () => {
      questions.length = 0;
      const { positions } = await positionsDe(A, [{ adresse: "  19  RUE  laitière ", codePostal: "14400", ville: "BAYEUX" }], oui);
      assert.equal(positions[0].etat, "trouvee");
      assert.deepEqual(questions, []);
      assert.equal((await lignes(A)).length, 1);
    });

    await verifier("une rue que le service ne reconnaît pas : le centre de la commune, et c'est dit", async () => {
      questions.length = 0;
      const { positions } = await positionsDe(A, [LIBERTE], oui);
      assert.deepEqual(positions, [{ etat: "trouvee", lat: 49.278188, lon: -0.702334, precision: "commune" }]);
      // La commune se demande par son NOM : le code postal filtre, il ne se demande pas.
      assert.deepEqual(questions, ["adresse:Place de la Liberté 14400 Bayeux", "commune:Bayeux"]);
    });

    await verifier("un lieu-dit devant le numéro : l'adresse est redemandée depuis son numéro, et trouvée", async () => {
      questions.length = 0;
      const { positions } = await positionsDe(A, [{ adresse: "Zone Artisanale de la Colombe 46 Rue de la Herviere", codePostal: "50800", ville: "La Colombe" }], oui);
      assert.deepEqual(positions, [{ etat: "trouvee", lat: 48.87, lon: -1.2, precision: "adresse" }]);
      assert.deepEqual(questions, ["adresse:Zone Artisanale de la Colombe 46 Rue de la Herviere 50800 La Colombe", "adresse:46 Rue de la Herviere 50800 La Colombe"]);
    });

    await verifier("une commune nouvelle, sous un code postal que le service ne lui connaît pas : placée par son nom, dans le bon département", async () => {
      questions.length = 0;
      const { positions } = await positionsDe(A, [{ adresse: "", codePostal: "14740", ville: "Thue et Mue" }], oui);
      assert.deepEqual(positions, [{ etat: "trouvee", lat: 49.2, lon: -0.5, precision: "commune" }]);
      assert.deepEqual(questions, ["commune:Thue et Mue", "commune:Thue et Mue"]);
      // Le même nom sous un code postal d'un AUTRE département : refusé.
      assert.deepEqual((await positionsDe(A, [{ adresse: "", codePostal: "75011", ville: "Thue et Mue" }], oui)).positions, [{ etat: "introuvable" }]);
    });

    await verifier("rien de sûr : « introuvable », gardé sans coordonnées, et pas redemandé le lendemain", async () => {
      questions.length = 0;
      assert.deepEqual((await positionsDe(A, [NULLE_PART], oui)).positions, [{ etat: "introuvable" }]);
      const ligne = (await lignes(A)).find((l) => l.empreinte === empreinteDAdresse(A, cleDAdresse(NULLE_PART)))!;
      assert.deepEqual([ligne.precision, ligne.latitude, ligne.longitude], ["introuvable", null, null]);
      const posees = questions.length;
      assert.ok(posees >= 1);
      await positionsDe(A, [NULLE_PART], oui);
      assert.equal(questions.length, posees, "la même question sans réponse n'est pas reposée");
    });

    await verifier(`au bout de ${REESSAI_JOURS} jours, une introuvable est redemandée — et corrigée si le service a appris`, async () => {
      const cle = empreinteDAdresse(A, cleDAdresse(LAITIERE));
      await racine.query("UPDATE positions_adresses SET precision = 'introuvable', latitude = NULL, longitude = NULL, calculee_le = now() - make_interval(days => $3) WHERE tenant_id = $1 AND empreinte = $2", [
        A,
        cle,
        REESSAI_JOURS - 1,
      ]);
      questions.length = 0;
      assert.deepEqual((await positionsDe(A, [LAITIERE], oui)).positions, [{ etat: "introuvable" }]);
      assert.deepEqual(questions, [], "pas encore");
      await racine.query("UPDATE positions_adresses SET calculee_le = now() - make_interval(days => $3) WHERE tenant_id = $1 AND empreinte = $2", [A, cle, REESSAI_JOURS + 1]);
      assert.equal((await positionsDe(A, [LAITIERE], oui)).positions[0].etat, "trouvee");
      assert.equal(questions.length, 1);
      assert.equal((await lignes(A)).find((l) => l.empreinte === cle)!.precision, "adresse");
    });

    await verifier("redemandée et toujours introuvable, elle n'est pas redemandée le lendemain", async () => {
      const cle = empreinteDAdresse(A, cleDAdresse(NULLE_PART));
      await racine.query("UPDATE positions_adresses SET calculee_le = now() - make_interval(days => $3) WHERE tenant_id = $1 AND empreinte = $2", [A, cle, REESSAI_JOURS + 1]);
      questions.length = 0;
      assert.deepEqual((await positionsDe(A, [NULLE_PART], oui)).positions, [{ etat: "introuvable" }]);
      const posees = questions.length;
      assert.ok(posees >= 1, "trente jours ont passé : la question est reposée");
      // ⚠️  L'instant du calcul doit être celui de cette nouvelle question —
      //     sinon l'adresse resterait « à redemander » à chaque ouverture.
      const ligne = (await lignes(A)).find((l) => l.empreinte === cle)!;
      assert.ok(Date.now() - ligne.calculee_le.getTime() < 60_000);
      await positionsDe(A, [NULLE_PART], oui);
      assert.equal(questions.length, posees);
    });

    await verifier("une adresse sans ville ni code postal n'est ni demandée, ni gardée", async () => {
      questions.length = 0;
      const avant = (await lignes(A)).length;
      assert.deepEqual((await positionsDe(A, [{ adresse: "12 rue de la Paix", codePostal: "", ville: "" }], oui)).positions, [{ etat: "introuvable" }]);
      assert.deepEqual(questions, []);
      assert.equal((await lignes(A)).length, avant);
    });

    await verifier("⚠️  une entreprise ne lit pas les points d'une autre : la même adresse y est une autre empreinte", async () => {
      questions.length = 0;
      await positionsDe(B, [LAITIERE], oui);
      assert.equal(questions.length, 1, "B ne profite pas de ce que A a déjà demandé");
      const a = (await lignes(A)).map((l) => l.empreinte);
      const b = (await lignes(B)).map((l) => l.empreinte);
      assert.equal(b.length, 1);
      assert.ok(!a.includes(b[0]), "on ne peut pas savoir que deux entreprises suivent la même adresse");

      await application.query("BEGIN");
      try {
        await application.query("SELECT set_config('app.current_tenant_id', $1, true)", [B]);
        const vues = (await application.query("SELECT tenant_id FROM positions_adresses")).rows;
        assert.ok(vues.length === 1 && vues[0].tenant_id === B);
        await assert.rejects(
          application.query("INSERT INTO positions_adresses (tenant_id, empreinte, precision) VALUES ($1, $2, 'introuvable')", [A, "a".repeat(64)]),
          /row-level security/,
        );
      } finally {
        await application.query("ROLLBACK");
      }
    });

    await verifier("sans droit d'interroger le service, le connu est rendu et le reste reporté", async () => {
      questions.length = 0;
      const { positions, reportees } = await positionsDe(A, [LIBERTE, { adresse: "1 rue du Lot", codePostal: "14400", ville: "Bayeux" }], async () => false);
      assert.deepEqual(positions.map((p) => p.etat), ["trouvee", "reportee"]);
      assert.equal(reportees, 1);
      assert.deepEqual(questions, []);
    });

    await verifier("⚠️  le service sature : rien n'est écrit, tout est reporté — pas « introuvable »", async () => {
      sature = true;
      const avant = (await lignes(A)).length;
      const { positions, reportees } = await positionsDe(A, [{ adresse: "2 rue du Lot", codePostal: "14400", ville: "Bayeux" }], oui);
      sature = false;
      assert.deepEqual(positions, [{ etat: "reportee" }]);
      assert.equal(reportees, 1);
      assert.equal((await lignes(A)).length, avant, "une saturation ne doit pas condamner l'adresse pour trente jours");
    });

    await verifier(`un appel n'envoie pas plus de ${NOUVELLES_PAR_APPEL} adresses nouvelles au service ; l'écran redemande le reste`, async () => {
      const lot = Array.from({ length: NOUVELLES_PAR_APPEL + 6 }, (_, i) => ({ adresse: `${100 + i} rue du Lot`, codePostal: "14400", ville: "Bayeux" }));
      questions.length = 0;
      const un = await positionsDe(A, lot, oui);
      assert.equal(questions.length, NOUVELLES_PAR_APPEL);
      assert.equal(un.reportees, 6);
      assert.equal(un.positions.filter((p) => p.etat === "trouvee").length, NOUVELLES_PAR_APPEL);
      // Dans l'ordre reçu : ce sont les six DERNIÈRES qui attendent.
      assert.deepEqual(un.positions.slice(-6).map((p) => p.etat), Array(6).fill("reportee"));
      const deux = await positionsDe(A, lot, oui);
      assert.equal(deux.reportees, 0);
      assert.equal(questions.length, NOUVELLES_PAR_APPEL + 6, "les vingt-quatre premières ne sont pas redemandées");
    });

    await verifier("une adresse répétée dans la demande n'est posée qu'une fois au service", async () => {
      questions.length = 0;
      const meme = { adresse: "900 rue du Lot", codePostal: "14400", ville: "Bayeux" };
      const { positions } = await positionsDe(A, [meme, meme, meme], oui);
      assert.equal(questions.length, 1);
      assert.ok(positions.every((p) => p.etat === "trouvee"));
    });

    await verifier("« demandée le » ne se réécrit pas à chaque ouverture de la carte, seulement après une semaine", async () => {
      const cle = empreinteDAdresse(A, cleDAdresse(LIBERTE));
      const lire = async () => (await lignes(A)).find((l) => l.empreinte === cle)!.demandee_le.getTime();
      await racine.query("UPDATE positions_adresses SET demandee_le = now() - interval '2 days' WHERE tenant_id = $1 AND empreinte = $2", [A, cle]);
      const recente = await lire();
      await positionsDe(A, [LIBERTE], oui);
      assert.equal(await lire(), recente, "deux jours : rien à écrire");
      await racine.query("UPDATE positions_adresses SET demandee_le = now() - interval '9 days' WHERE tenant_id = $1 AND empreinte = $2", [A, cle]);
      await positionsDe(A, [LIBERTE], oui);
      assert.ok(Date.now() - (await lire()) < 60_000, "neuf jours : la purge doit savoir qu'elle sert encore");
    });

    await verifier("la base refuse ce que le code n'écrirait jamais", async () => {
      const ecrire = (c: { empreinte?: string; precision?: string; lat?: number | null; lon?: number | null }) =>
        racine.query("INSERT INTO positions_adresses (tenant_id, empreinte, precision, latitude, longitude) VALUES ($1, $2, $3, $4, $5)", [
          B,
          c.empreinte ?? randomUUID().replace(/-/g, "").padEnd(64, "0"),
          c.precision ?? "adresse",
          c.lat === undefined ? 49.2 : c.lat,
          c.lon === undefined ? -0.7 : c.lon,
        ]);
      await assert.rejects(ecrire({ empreinte: "19 rue Laitière 14400 Bayeux" }), /violates check constraint/, "une adresse en clair à la place de l'empreinte");
      await assert.rejects(ecrire({ precision: "quartier" }), /violates check constraint/);
      await assert.rejects(ecrire({ precision: "introuvable" }), /violates check constraint/, "introuvable, avec un point");
      await assert.rejects(ecrire({ lat: null, lon: null }), /violates check constraint/, "une adresse trouvée, sans point");
      await assert.rejects(ecrire({ lat: 49.2, lon: null }), /violates check constraint/, "un demi-point");
      await assert.rejects(ecrire({ lat: 120 }), /violates check constraint/);
      await assert.rejects(ecrire({ lon: -200 }), /violates check constraint/);
      await assert.rejects(ecrire({ empreinte: (await lignes(B))[0].empreinte }), /duplicate key/, "un point par adresse et par entreprise");
    });

    await verifier("l'application lit, écrit et corrige, sans effacer ; sans entreprise courante elle ne voit rien", async () => {
      assert.equal((await application.query("SELECT count(*)::int AS n FROM positions_adresses")).rows[0].n, 0);
      await assert.rejects(application.query("DELETE FROM positions_adresses"), /permission denied/);
      await assert.rejects(application.query("TRUNCATE positions_adresses"), /permission denied/);
      const { rows } = await racine.query("SELECT relrowsecurity AS active, relforcerowsecurity AS force FROM pg_class WHERE relname = 'positions_adresses'");
      assert.deepEqual(rows[0], { active: true, force: true });
    });

    await verifier("⚠️  l'exploitation compte, mais ne lit pas où sont les prospects d'un client ; la sauvegarde lit tout", async () => {
      const { rows } = await exploitation.query("SELECT precision, count(*)::int AS n FROM positions_adresses WHERE tenant_id = $1 GROUP BY precision ORDER BY precision", [B]);
      assert.deepEqual(rows, [{ precision: "adresse", n: 1 }]);
      await assert.rejects(exploitation.query("SELECT latitude FROM positions_adresses"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT longitude FROM positions_adresses"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT empreinte FROM positions_adresses"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT * FROM positions_adresses"), /permission denied/);
      const droit = await racine.query("SELECT has_table_privilege('nodeos_backup', 'positions_adresses', 'SELECT') AS lit");
      assert.equal(droit.rows[0].lit, true);
    });

    await verifier("quand l'entreprise ferme, ses points partent avec elle — et pas ceux des autres", async () => {
      await racine.query("DELETE FROM tenants WHERE id = $1", [A]);
      assert.equal((await lignes(A)).length, 0);
      assert.equal((await lignes(B)).length, 1);
    });
  } finally {
    globalThis.fetch = fetchDOrigine;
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
