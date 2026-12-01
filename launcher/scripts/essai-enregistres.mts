/**
 * Essai des RENDEZ-VOUS ENREGISTRÉS contre une VRAIE base, hors session : la
 * table de la migration 081, le vrai dépôt (`lib/agenda/enregistres-depot.ts`)
 * et la vraie lecture de l'agenda (`lireAgenda`, source « Mes rendez-vous »).
 *
 * `npm test` relit la saisie et l'événement que l'agenda reçoit. Il ne voit ni
 * une politique de cloisonnement trop large, ni une requête qui oublierait la
 * personne, ni un droit laissé au rôle d'exploitation, ni la purge.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=enregistres ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises. Aucun appel ne sort de la machine.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

import { activerAbonnement } from "@/lib/agenda/abonnement";
import type { SaisieRendezVous } from "@/lib/agenda/enregistres";
import { enregistrerRendezVous, inscrireLaSource, lecteurDesEnregistres, rendezVousEntre, retirerRendezVous } from "@/lib/agenda/enregistres-depot";
import { lireAgenda } from "@/lib/agenda/lecture";
import { activerMiroir } from "@/lib/agenda/miroir-depot";
import { enregistrerCompte } from "@/lib/comptes-relies/depot";
import { PORTEE_AGENDA } from "@/lib/google-agenda/oauth";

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
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });
const proprietaire = new Client({ connectionString: variable("ESSAI_DATABASE_URL_OWNER") });

process.env.GOOGLE_OAUTH_CLIENT_ID = "essai.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.GOOGLE_AGENDA_ESPACES = "*";

const A = randomUUID();
const B = randomUUID();
const MARIE = randomUUID();
const PAUL = randomUUID();
const AUTRE = randomUUID();
const MARQUE = `essai-enregistres-${A.slice(0, 8)}`;

const VISITE: SaisieRendezVous = {
  titre: "Visite de chantier avec M. Leroy",
  jour: "2026-10-16",
  dernierJour: null,
  debut: "10:00",
  fin: "11:30",
  lieu: "12 rue des Lilas, Bayeux",
  visio: null,
  note: "D'après l'e-mail « Visite » de Paul Leroy, reçu dans NØDE OS.",
  origine: "a1b2c3d4e5",
};

const refuseParLaBase = (motif: RegExp) => (err: unknown) => {
  assert.match(String((err as Error).message), motif);
  return true;
};

async function main(): Promise<void> {
  await Promise.all([racine.connect(), exploitation.connect(), proprietaire.connect()]);
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'starter', $4)`, [
    A,
    B,
    `${MARQUE}-a.node-os.fr`,
    `${MARQUE}-b.node-os.fr`,
  ]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $4, $5, 'Marie Durand', 'manager'), ($2, $4, $6, 'Paul Martin', 'employee'), ($3, $7, $8, 'Autre Personne', 'manager')`,
    [MARIE, PAUL, AUTRE, A, `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, B, `autre@${MARQUE}.example`],
  );

  try {
    let id = "";

    await verifier("enregistrer : la ligne porte la saisie, heures et jours relus tels quels", async () => {
      const { rendezVous, deja } = await enregistrerRendezVous(A, MARIE, VISITE);
      assert.equal(deja, false);
      id = rendezVous.id;
      assert.deepEqual({ ...rendezVous, id: "", modifieLe: null }, { ...VISITE, id: "", modifieLe: null });
    });

    await verifier("⚠️  deux clics sur la même carte ne font qu'une ligne", async () => {
      const second = await enregistrerRendezVous(A, MARIE, VISITE);
      assert.equal(second.deja, true);
      assert.equal(second.rendezVous.id, id);
      // Même message, autre heure : un autre rendez-vous.
      assert.equal((await enregistrerRendezVous(A, MARIE, { ...VISITE, debut: "14:00", fin: null })).deja, false);
      // Sans message d'origine (saisi à la main un jour), pas de règle d'unicité.
      await enregistrerRendezVous(A, MARIE, { ...VISITE, origine: null });
      await enregistrerRendezVous(A, MARIE, { ...VISITE, origine: null });
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM rendez_vous WHERE user_id = $1", [MARIE]);
      assert.equal(rows[0].n, 4);
    });

    await verifier("plusieurs jours : la base refuse ce que la saisie refuserait", async () => {
      await enregistrerRendezVous(A, MARIE, { ...VISITE, origine: "salon-1", jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null });
      await assert.rejects(
        enregistrerRendezVous(A, MARIE, { ...VISITE, origine: "salon-2", jour: "2026-11-02", dernierJour: "2026-11-30", debut: null, fin: null }),
        refuseParLaBase(/rendez_vous_jours/),
      );
      await assert.rejects(enregistrerRendezVous(A, MARIE, { ...VISITE, origine: "x", fin: "09:00" }), refuseParLaBase(/rendez_vous_fin/));
    });

    await verifier("la période : ce qui la touche, jours débordants compris, dans l'ordre du temps", async () => {
      const octobre = await rendezVousEntre(A, MARIE, "2026-10-01", "2026-10-31");
      assert.deepEqual(octobre.map((r) => r.debut), ["10:00", "10:00", "10:00", "14:00"]);
      // Le salon du 2 au 5 novembre touche une période qui commence le 4.
      assert.deepEqual((await rendezVousEntre(A, MARIE, "2026-11-04", "2026-11-30")).map((r) => r.dernierJour), ["2026-11-05"]);
      assert.deepEqual(await rendezVousEntre(A, MARIE, "2026-12-01", "2026-12-31"), []);
    });

    await verifier("⚠️  à chacun les siens : ni un collègue, ni une autre entreprise ne les lisent ni ne les retirent", async () => {
      assert.deepEqual(await rendezVousEntre(A, PAUL, "2026-01-01", "2027-12-31"), []);
      assert.deepEqual(await rendezVousEntre(B, AUTRE, "2026-01-01", "2027-12-31"), []);
      // L'identifiant de Marie, sous une autre identité : rien ne part.
      assert.equal(await retirerRendezVous(A, PAUL, id), false);
      assert.equal(await retirerRendezVous(B, AUTRE, id), false);
      assert.equal(await retirerRendezVous(B, MARIE, id), false);
      assert.equal(await retirerRendezVous(A, MARIE, "pas-un-identifiant"), false);
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM rendez_vous WHERE id = $1", [id]);
      assert.equal(rows[0].n, 1);
    });

    await verifier("la source « Mes rendez-vous » : la vraie lecture de l'agenda les rend, en temps universel", async () => {
      const contexte = { domaine: `${MARQUE}-a.node-os.fr`, lienDe: (c: string) => `https://${MARQUE}-a.node-os.fr${c}` };
      const { elements } = await lireAgenda({
        lire: async () => [],
        courriel: `marie@${MARQUE}.example`,
        sources: ["rendezvous"],
        contexte,
        aujourdhui: "2026-10-15",
        enregistres: lecteurDesEnregistres(A, MARIE, contexte),
      });
      const visite = elements.find((e) => e.uid === `rendez-vous-${id}@${MARQUE}-a.node-os.fr`);
      assert.ok(visite && !visite.jourEntier);
      assert.equal(visite.debut.toISOString(), "2026-10-16T08:00:00.000Z");
      assert.equal(visite.lien, `https://${MARQUE}-a.node-os.fr/mail?message=a1b2c3d4e5`);
      assert.equal(elements.length, 5);
    });

    await verifier("⚠️  le premier enregistrement fait entrer la source dans un agenda déjà réglé — et pas dans un autre", async () => {
      await activerAbonnement(A, MARIE, ["relances", "taches"]);
      await enregistrerCompte({
        tenantId: A,
        userId: MARIE,
        fournisseur: "google",
        identite: { compte: `marie@${MARQUE}.example`, nom: null, identifiant: `sub-${MARIE}`, annuaire: "" },
        jetons: { acces: "jeton-d-essai", rafraichissement: "renouvellement-d-essai", dureeSecondes: 3600, portees: ["openid", PORTEE_AGENDA] },
        maintenant: new Date(),
      });
      assert.ok(await activerMiroir(A, MARIE, "google", ["relances"]));
      await activerAbonnement(A, PAUL, ["relances"]);

      assert.equal(await inscrireLaSource(A, MARIE), true, "un miroir existe");
      assert.equal(await inscrireLaSource(A, MARIE), true, "rejouée, elle ne double rien");
      const { rows } = await racine.query(
        `SELECT (SELECT sources FROM agenda_abonnements WHERE user_id = $1) AS abonnement,
                (SELECT sources FROM agenda_miroirs WHERE user_id = $1) AS miroir,
                (SELECT sources FROM agenda_abonnements WHERE user_id = $2) AS collegue`,
        [MARIE, PAUL],
      );
      assert.deepEqual(rows[0], { abonnement: ["relances", "taches", "rendezvous"], miroir: ["relances", "rendezvous"], collegue: ["relances"] });
      assert.equal(await inscrireLaSource(B, AUTRE), false, "ni abonnement, ni miroir : rien à faire");
    });

    await verifier("⚠️  le rôle d'exploitation compte les lignes, il ne lit ni titre ni lieu", async () => {
      const { rows } = await exploitation.query("SELECT count(*)::int AS n FROM (SELECT tenant_id, cree_le FROM rendez_vous) t");
      assert.ok(rows[0].n >= 5);
      await assert.rejects(exploitation.query("SELECT titre FROM rendez_vous"), refuseParLaBase(/permission denied/));
      await assert.rejects(exploitation.query("DELETE FROM rendez_vous"), refuseParLaBase(/permission denied/));
    });

    await verifier("retirer : la ligne part, et la retirer encore ne trouve plus rien", async () => {
      assert.equal(await retirerRendezVous(A, MARIE, id), true);
      assert.equal(await retirerRendezVous(A, MARIE, id), false);
    });

    await verifier("la purge : 90 jours après le DERNIER jour, pas avant", async () => {
      await racine.query(
        `INSERT INTO rendez_vous (tenant_id, user_id, titre, jour, dernier_jour) VALUES
           ($1, $2, 'vieux', current_date - 100, NULL),
           ($1, $2, 'salon encore récent', current_date - 100, current_date - 89)`,
        [A, MARIE],
      );
      // La condition même du script de purge (`ops/purger-donnees-perimees.sh`).
      const { rows } = await racine.query(
        "SELECT titre FROM rendez_vous WHERE user_id = $1 AND COALESCE(dernier_jour, jour) < current_date - interval '90 days'",
        [MARIE],
      );
      assert.deepEqual(rows.map((r) => r.titre), ["vieux"]);
    });

    await verifier("le retour de la migration, puis son aller — joués pour de vrai par son propriétaire, puis annulés", async () => {
      const retour = readFileSync(new URL("../migrations/081_rendez_vous.down.sql", import.meta.url), "utf8");
      const aller = readFileSync(new URL("../migrations/081_rendez_vous.up.sql", import.meta.url), "utf8");
      const defaut = async () =>
        (
          await proprietaire.query<{ d: string }>(
            "SELECT column_default AS d FROM information_schema.columns WHERE table_name = 'agenda_miroirs' AND column_name = 'sources'",
          )
        ).rows[0]?.d;
      await proprietaire.query("BEGIN");
      try {
        await proprietaire.query(retour);
        assert.equal((await proprietaire.query("SELECT to_regclass('public.rendez_vous') AS t")).rows[0].t, null);
        assert.doesNotMatch(String(await defaut()), /rendezvous/);
        await proprietaire.query(aller);
        assert.equal((await proprietaire.query("SELECT to_regclass('public.rendez_vous')::text AS t")).rows[0].t, "rendez_vous");
        assert.match(String(await defaut()), /rendezvous/);
      } finally {
        await proprietaire.query("ROLLBACK");
      }
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM rendez_vous WHERE user_id = $1", [MARIE]);
      assert.ok(rows[0].n >= 4, "les lignes d'avant sont là : tout a été annulé");
    });

    await verifier("une personne supprimée emporte ses rendez-vous", async () => {
      await enregistrerRendezVous(A, PAUL, { ...VISITE, origine: "paul-1" });
      await racine.query("DELETE FROM users WHERE id = $1", [PAUL]);
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM rendez_vous WHERE user_id = $1", [PAUL]);
      assert.equal(rows[0].n, 0);
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(`SELECT count(*)::int AS n FROM rendez_vous WHERE tenant_id = ANY($1::uuid[])`, [[A, B]]);
    await racine.end();
    await exploitation.end();
    await proprietaire.end();
    assert.equal(rows[0].n, 0, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses rendez-vous");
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
