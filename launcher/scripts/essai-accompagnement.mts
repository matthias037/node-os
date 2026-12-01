/**
 * Essai de l'accompagnement de la mise en route contre une VRAIE base, hors
 * session.
 *
 * `npm test` vérifie les règles du parcours (l'étape à montrer, ce que fait
 * chaque bouton). Il ne voit pas ce que PostgreSQL fait d'une avancée écrite
 * deux fois, ni si la politique laisse une entreprise lire où en est une autre,
 * ni ce que le rôle d'exploitation peut y lire. Ici c'est le vrai code
 * (`lib/accompagnement/suivi.ts`, et les constats tirés de la base de
 * `lib/accompagnement/constats.ts`) qui lit et écrit, sous les vrais rôles et la
 * RLS forcée.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     ESSAIS=accompagnement ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import type { EtapeAccompagnement } from "@/config/accompagnement";
import { constater } from "@/lib/accompagnement/constats";
import { AVANCEE_NEUVE, appliquer } from "@/lib/accompagnement/parcours";
import { enregistrerAvancee, lireAvancee, retenirConstatees } from "@/lib/accompagnement/suivi";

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
const MARQUE = `essai-accompagnement-${A.slice(0, 8)}`;
const IDS = ["bienvenue", "entreprise", "equipe", "clients"];

const ligne = async (userId: string) =>
  (await racine.query("SELECT tenant_id, etat, etape, faites, passees FROM accompagnement WHERE user_id = $1", [userId])).rows[0] as
    | { tenant_id: string; etat: string; etape: string | null; faites: string[]; passees: string[] }
    | undefined;

const etape = (id: string, constat: EtapeAccompagnement["constat"]): EtapeAccompagnement => ({ id, titre: id, pourquoi: "", gestes: [], constat });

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
       ($1, $4, $6, 'Marie Durand', 'manager'), ($2, $4, $7, 'Paul Henry', 'manager'), ($3, $5, $8, 'Autre Dirigeant', 'manager')`,
    [MARIE, PAUL, AUTRE, A, B, `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );

  try {
    await verifier("une entreprise qui vient de se créer : l'accompagnement s'ouvre de lui-même", async () => {
      const { avancee, enregistree } = await lireAvancee(A, MARIE);
      assert.deepEqual(avancee, AVANCEE_NEUVE);
      assert.equal(enregistree, false);
      assert.equal(await ligne(MARIE), undefined, "lire n'écrit rien");
    });

    await verifier("une entreprise de plus de 30 jours : il ne s'impose pas, il attend le menu", async () => {
      await racine.query("UPDATE tenants SET created_at = now() - interval '45 days' WHERE id = $1", [B]);
      assert.equal((await lireAvancee(B, AUTRE)).avancee.etat, "termine");
    });

    await verifier("l'avancée est enregistrée pour LA PERSONNE, dans son entreprise", async () => {
      let a = appliquer(AVANCEE_NEUVE, { type: "aller", etape: "equipe" }, IDS, new Set(["bienvenue"]))!;
      a = appliquer(a, { type: "passer", etape: "entreprise" }, IDS)!;
      a = appliquer(a, { type: "fait", etape: "clients" }, IDS)!;
      await enregistrerAvancee(A, MARIE, a);
      const l = await ligne(MARIE);
      assert.deepEqual(
        [l?.tenant_id, l?.etat, l?.etape, l?.faites, l?.passees],
        [A, "ouvert", "equipe", ["clients"], ["entreprise"]],
      );
      assert.deepEqual((await lireAvancee(A, MARIE)).avancee, a);
    });

    await verifier("en pause, puis reprise un autre jour : on revient à la même étape, rien n'est perdu", async () => {
      const avant = (await lireAvancee(A, MARIE)).avancee;
      await enregistrerAvancee(A, MARIE, appliquer(avant, { type: "pause" }, IDS)!);
      assert.equal((await ligne(MARIE))?.etat, "pause");
      const repris = appliquer((await lireAvancee(A, MARIE)).avancee, { type: "reprendre" }, IDS)!;
      await enregistrerAvancee(A, MARIE, repris);
      assert.deepEqual((await lireAvancee(A, MARIE)).avancee, { ...avant, etat: "ouvert" });
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM accompagnement WHERE user_id = $1", [MARIE])).rows[0].n, 1);
    });

    await verifier("ce qui est constaté est retenu, s'ajoute, et n'écrase pas l'étape que la personne vient de choisir", async () => {
      const lue = (await lireAvancee(A, MARIE)).avancee;
      // Le bouton « Suivant » enregistre l'étape pendant qu'une lecture retient ce qu'elle a compté.
      await enregistrerAvancee(A, MARIE, appliquer(lue, { type: "aller", etape: "clients" }, IDS)!);
      await retenirConstatees(A, MARIE, lue, ["entreprise"]);
      await retenirConstatees(A, MARIE, lue, ["clients", "entreprise"]);
      const apres = await lireAvancee(A, MARIE);
      assert.equal(apres.avancee.etape, "clients", "l'étape choisie tient");
      assert.deepEqual(apres.constatees, ["clients", "entreprise"], "une union, sans doublon");
      // Un bouton qui enregistre ensuite ne les efface pas.
      await enregistrerAvancee(A, MARIE, appliquer(apres.avancee, { type: "aller", etape: "equipe" }, IDS)!);
      assert.deepEqual((await lireAvancee(A, MARIE)).constatees, ["clients", "entreprise"]);
      // Sans ligne encore : elle naît avec l'avancée que la personne voit.
      await retenirConstatees(A, PAUL, AVANCEE_NEUVE, ["equipe"]);
      assert.deepEqual(await lireAvancee(A, PAUL), { avancee: AVANCEE_NEUVE, constatees: ["equipe"], enregistree: true });
      await racine.query("DELETE FROM accompagnement WHERE user_id = $1", [PAUL]);
    });

    await verifier("son associé, lui, a son propre accompagnement", async () => {
      assert.deepEqual((await lireAvancee(A, PAUL)).avancee, AVANCEE_NEUVE);
    });

    await verifier("⚠️  une autre entreprise ne lit rien de celle-ci, même en nommant la personne", async () => {
      const { enregistree } = await lireAvancee(B, MARIE);
      assert.equal(enregistree, false);
    });

    await verifier("⚠️  ni n'écrit chez elle : la personne d'une entreprise ne s'enregistre pas sous une autre", async () => {
      await assert.rejects(enregistrerAvancee(B, PAUL, AVANCEE_NEUVE), /violates foreign key constraint|row-level security/);
      await assert.rejects(enregistrerAvancee(A, AUTRE, AVANCEE_NEUVE), /violates foreign key constraint/);
      assert.equal(await ligne(AUTRE), undefined);
      await application.query("BEGIN");
      try {
        await application.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]);
        await assert.rejects(
          application.query("INSERT INTO accompagnement (tenant_id, user_id) VALUES ($1, $2)", [B, AUTRE]),
          /row-level security/,
        );
      } finally {
        await application.query("ROLLBACK");
      }
    });

    await verifier("la base refuse ce que le code n'écrirait jamais", async () => {
      const ecrire = (etat: string, etapeNom: string | null, faites: string[] = []) =>
        racine.query("INSERT INTO accompagnement (tenant_id, user_id, etat, etape, faites) VALUES ($1, $2, $3, $4, $5::text[])", [
          B,
          AUTRE,
          etat,
          etapeNom,
          faites,
        ]);
      await assert.rejects(ecrire("ferme", null), /violates check constraint/);
      await assert.rejects(ecrire("ouvert", "Étape Bavarde"), /violates check constraint/);
      await assert.rejects(ecrire("ouvert", null, Array.from({ length: 101 }, (_, i) => `e${i}`)), /violates check constraint/);
      await ecrire("pause", "clients");
      await assert.rejects(ecrire("ouvert", null), /duplicate key/, "une ligne par personne");
    });

    await verifier("l'application lit et écrit, mais ne supprime pas ; sans entreprise courante elle ne voit rien", async () => {
      assert.equal((await application.query("SELECT count(*)::int AS n FROM accompagnement")).rows[0].n, 0);
      await assert.rejects(application.query("DELETE FROM accompagnement"), /permission denied/);
      const { rows } = await racine.query("SELECT relrowsecurity AS active, relforcerowsecurity AS force FROM pg_class WHERE relname = 'accompagnement'");
      assert.deepEqual(rows[0], { active: true, force: true });
    });

    await verifier("l'exploitation voit qui s'en sert et où il en est — pas quelles étapes il a passées", async () => {
      const { rows } = await exploitation.query("SELECT etat, count(*)::int AS n FROM accompagnement WHERE tenant_id = $1 GROUP BY etat", [A]);
      assert.deepEqual(rows, [{ etat: "ouvert", n: 1 }]);
      await assert.rejects(exploitation.query("SELECT etape FROM accompagnement"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT faites FROM accompagnement"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT constatees FROM accompagnement"), /permission denied/);
      const droit = await racine.query("SELECT has_table_privilege('nodeos_backup', 'accompagnement', 'SELECT') AS lit");
      assert.equal(droit.rows[0].lit, true, "la sauvegarde lit tout");
    });

    await verifier("constaté dans la base : l'équipe — un associé, puis une invitation en attente, comptée une fois", async () => {
      const equipe = [etape("equipe", { base: "equipe" })];
      const personne = { tenantId: A, tenantName: "Atelier Essai", userId: MARIE };
      assert.deepEqual((await constater(equipe, personne)).equipe, { fait: true, detail: "1 collaborateur invité" });
      await racine.query(
        "INSERT INTO invitations (tenant_id, email, token, expires_at) VALUES ($1, $2, $3, now() + interval '7 days'), ($1, $4, $5, now() + interval '7 days')",
        [A, `lea@${MARQUE}.example`, `${MARQUE}-1`, `jean@${MARQUE}.example`, `${MARQUE}-2`],
      );
      await racine.query("UPDATE invitations SET accepted_at = now() WHERE token = $1", [`${MARQUE}-2`]);
      assert.deepEqual((await constater(equipe, personne)).equipe, { fait: true, detail: "2 collaborateurs invités" });
      // Seul dans son entreprise : rien à constater.
      assert.deepEqual((await constater(equipe, { tenantId: B, tenantName: "Autre Essai", userId: AUTRE })).equipe, { fait: false });
    });

    await verifier("constaté dans la base : le métier, une fois choisi", async () => {
      const metier = [etape("metier", { base: "metier" })];
      const personne = { tenantId: A, tenantName: "Atelier Essai", userId: MARIE };
      assert.deepEqual((await constater(metier, personne)).metier, { fait: false });
      await racine.query("INSERT INTO erp_metiers (tenant_id, metier) VALUES ($1, 'usinage')", [A]);
      assert.deepEqual((await constater(metier, personne)).metier, { fait: true });
    });

    await verifier("quand la personne s'en va, sa ligne part avec elle — et pas celle des autres", async () => {
      await enregistrerAvancee(A, PAUL, AVANCEE_NEUVE);
      await racine.query("DELETE FROM users WHERE id = $1", [PAUL]);
      assert.equal(await ligne(PAUL), undefined);
      assert.equal((await ligne(MARIE))?.etape, "equipe");
    });

    await verifier("quand l'entreprise ferme, rien ne reste", async () => {
      await racine.query("DELETE FROM tenants WHERE id = $1", [A]);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM accompagnement WHERE tenant_id = $1", [A])).rows[0].n, 0);
      assert.equal((await ligne(AUTRE))?.etat, "pause", "l'autre entreprise n'a rien perdu");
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
    console.error("\n✘ Essai interrompu :", err);
    process.exit(1);
  },
);
