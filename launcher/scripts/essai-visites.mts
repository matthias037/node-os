/**
 * Essai des visites guidées contre une VRAIE base, hors session.
 *
 * `npm test` vérifie la logique d'écran (quelle visite proposer, où poser la
 * bulle). Il ne voit pas ce que PostgreSQL fait d'une issue notée deux fois,
 * ni si la politique laisse une entreprise lire ce qu'une autre a suivi, ni si
 * le rôle de l'application peut effacer. Ici c'est le vrai code
 * (`lib/visites/suivi.ts`) qui lit et écrit, sous les vrais rôles et la RLS
 * forcée.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=visites ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { VISITES, VISITE_ACCUEIL } from "@/config/visites";
import { noterVisite, visitesVues } from "@/lib/visites/suivi";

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
const MARIE = randomUUID();
const PAUL = randomUUID();
const AUTRE = randomUUID();
const MARQUE = `essai-visites-${A.slice(0, 8)}`;
const GESTE = "erp-premier-client";

const ligne = async (userId: string, visite: string) =>
  (await racine.query("SELECT tenant_id, etat, le FROM visites_guidees WHERE user_id = $1 AND visite = $2", [userId, visite])).rows[0] as
    | { tenant_id: string; etat: string; le: Date }
    | undefined;

async function main(): Promise<void> {
  await Promise.all([racine.connect(), application.connect(), exploitation.connect()]);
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
    await verifier("quelqu'un qui arrive n'a rien vu", async () => {
      assert.deepEqual(await visitesVues(A, MARIE), []);
    });

    await verifier("⚠️  un ancien compte est servi comme un nouveau : chacun voit chaque visite, une fois", async () => {
      await racine.query("UPDATE users SET created_at = now() - interval '400 days' WHERE id = $1", [PAUL]);
      assert.deepEqual(await visitesVues(A, PAUL), []);
    });

    await verifier("une visite suivie est notée pour LA PERSONNE, dans son entreprise", async () => {
      assert.equal(await noterVisite(A, MARIE, VISITE_ACCUEIL, "faite"), true);
      assert.deepEqual(await visitesVues(A, MARIE), [VISITE_ACCUEIL]);
      const l = await ligne(MARIE, VISITE_ACCUEIL);
      assert.deepEqual([l?.tenant_id, l?.etat], [A, "faite"]);
    });

    await verifier("son collègue, lui, n'a toujours rien vu", async () => {
      assert.deepEqual(await visitesVues(A, PAUL), []);
    });

    await verifier("passer une visite la retire aussi des propositions", async () => {
      await noterVisite(A, PAUL, GESTE, "passee");
      assert.deepEqual(await visitesVues(A, PAUL), [GESTE]);
      assert.equal((await ligne(PAUL, GESTE))?.etat, "passee");
    });

    await verifier("passée puis suivie : elle devient « faite »", async () => {
      await noterVisite(A, PAUL, GESTE, "faite");
      assert.equal((await ligne(PAUL, GESTE))?.etat, "faite");
      assert.deepEqual(await visitesVues(A, PAUL), [GESTE], "toujours une seule ligne");
    });

    await verifier("⚠️  suivie puis quittée en la revoyant : elle RESTE « faite »", async () => {
      const avant = await ligne(MARIE, VISITE_ACCUEIL);
      await noterVisite(A, MARIE, VISITE_ACCUEIL, "passee");
      const apres = await ligne(MARIE, VISITE_ACCUEIL);
      assert.equal(apres?.etat, "faite");
      assert.equal(apres?.le.getTime(), avant?.le.getTime(), "la date de la visite suivie n'est pas réécrite");
    });

    await verifier("une visite que le code ne connaît pas n'est pas écrite", async () => {
      assert.equal(await noterVisite(A, MARIE, "inventee", "faite"), false);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM visites_guidees WHERE visite = 'inventee'")).rows[0].n, 0);
    });

    await verifier("toutes les visites du code tiennent dans la contrainte de la base", async () => {
      for (const v of VISITES) assert.equal(await noterVisite(A, MARIE, v.id, "passee"), true, v.id);
      assert.deepEqual(await visitesVues(A, MARIE), VISITES.map((v) => v.id).sort());
    });

    await verifier("⚠️  une autre entreprise ne lit rien de celle-ci, même en nommant la personne", async () => {
      assert.deepEqual(await visitesVues(B, MARIE), []);
      assert.deepEqual(await visitesVues(B, AUTRE), []);
    });

    await verifier("⚠️  ni n'écrit chez elle : la personne d'une entreprise ne se note pas sous une autre", async () => {
      await assert.rejects(noterVisite(B, MARIE, GESTE, "faite"), /violates foreign key constraint|row-level security/);
      await assert.rejects(noterVisite(A, AUTRE, GESTE, "faite"), /violates foreign key constraint/);
      assert.equal(await ligne(AUTRE, GESTE), undefined);
      // La clé étrangère n'est pas la seule garde : depuis l'entreprise A, une
      // ligne VALIDE de l'entreprise B (sa personne, son entreprise) est
      // refusée par la politique elle-même.
      await application.query("BEGIN");
      // ⚠️  Le ROLLBACK est garanti : une écriture qui PASSERAIT à tort resterait
      //     en suspens, et le ménage final attendrait son verrou sans fin.
      try {
        await application.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]);
        await assert.rejects(
          application.query("INSERT INTO visites_guidees (tenant_id, user_id, visite, etat) VALUES ($1, $2, $3, 'faite')", [B, AUTRE, GESTE]),
          /row-level security/,
        );
      } finally {
        await application.query("ROLLBACK");
      }
      assert.equal(await ligne(AUTRE, GESTE), undefined);
    });

    await verifier("la base refuse ce que le code n'écrirait jamais", async () => {
      const ecrire = (visite: string, etat: string) =>
        racine.query("INSERT INTO visites_guidees (tenant_id, user_id, visite, etat) VALUES ($1, $2, $3, $4)", [B, AUTRE, visite, etat]);
      await assert.rejects(ecrire("Visite Bavarde", "faite"), /violates check constraint/);
      await assert.rejects(ecrire("x", "faite"), /violates check constraint/);
      await assert.rejects(ecrire(GESTE, "vue"), /violates check constraint/);
      await ecrire(GESTE, "passee");
      await assert.rejects(ecrire(GESTE, "faite"), /duplicate key/, "une ligne par personne et par visite");
    });

    await verifier("l'application lit et note, mais ne supprime pas ; sans entreprise courante elle ne voit rien", async () => {
      assert.equal((await application.query("SELECT count(*)::int AS n FROM visites_guidees")).rows[0].n, 0);
      await assert.rejects(application.query("DELETE FROM visites_guidees"), /permission denied/);
      await assert.rejects(application.query("TRUNCATE visites_guidees"), /permission denied/);
      // Forcé : même le propriétaire de la table (le rôle des migrations) y est soumis.
      const { rows } = await racine.query("SELECT relrowsecurity AS active, relforcerowsecurity AS force FROM pg_class WHERE relname = 'visites_guidees'");
      assert.deepEqual(rows[0], { active: true, force: true });
    });

    await verifier("l'exploitation peut compter qui a suivi quoi, la sauvegarde lit la table", async () => {
      const { rows } = await exploitation.query("SELECT etat, count(*)::int AS n FROM visites_guidees WHERE tenant_id = $1 GROUP BY etat ORDER BY etat", [A]);
      assert.deepEqual(rows, [
        { etat: "faite", n: 2 },
        { etat: "passee", n: VISITES.length - 1 },
      ]);
      await assert.rejects(exploitation.query("DELETE FROM visites_guidees"), /permission denied/);
      const droit = await racine.query("SELECT has_table_privilege('nodeos_backup', 'visites_guidees', 'SELECT') AS lit");
      assert.equal(droit.rows[0].lit, true);
    });

    await verifier("quand la personne s'en va, ses lignes partent avec elle — et pas celles des autres", async () => {
      await racine.query("DELETE FROM users WHERE id = $1", [PAUL]);
      assert.equal(await ligne(PAUL, GESTE), undefined);
      assert.equal((await ligne(MARIE, VISITE_ACCUEIL))?.etat, "faite");
    });

    await verifier("quand l'entreprise ferme, rien ne reste", async () => {
      await racine.query("DELETE FROM tenants WHERE id = $1", [A]);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM visites_guidees WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.equal((await ligne(AUTRE, GESTE))?.etat, "passee", "l'autre entreprise n'a rien perdu");
    });
  } finally {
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
