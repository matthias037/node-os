/**
 * Essai des exercices des formations contre une VRAIE base, hors session.
 *
 * `npm test` garde la forme des exercices et des cours. Il ne voit pas si les
 * comptes de `lib/formations/exercices.ts` tournent sur le vrai schéma (une
 * colonne mal nommée y donnerait « impossible de vérifier » à tout le monde),
 * ni ce que la politique laisse lire d'une entreprise à l'autre, ni si une
 * formation se valide au bon moment. Ici c'est le vrai code qui lit et écrit,
 * sous les vrais rôles et la RLS forcée.
 *
 *     ESSAIS=formations ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import type { VerificationDeBase } from "@/config/courses";
import { verifierExercice } from "@/lib/formations/exercices";
import { commencerExercice, lireExercices, marquerFait } from "@/lib/formations/suivi";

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
const MARQUE = `essai-formations-${A.slice(0, 8)}`;
const COURS = "logiciel-crm";
const EXERCICES = ["premiere-piste", "premiere-relance"];

const BASES: VerificationDeBase[] = ["assistant", "conversation", "preferences-ia", "messagerie", "pointage", "planning", "sessions", "autopilot", "agenda", "marketseek", "growth", "equipe"];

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
  const marie = { tenantId: A, userId: MARIE, frappeUser: `marie@${MARQUE}.example` };

  try {
    await verifier("ouvert une fois : rouvrir l'exercice ne repousse pas son heure", async () => {
      const premier = await commencerExercice(A, MARIE, COURS, EXERCICES[0]);
      await new Promise((r) => setTimeout(r, 20));
      const second = await commencerExercice(A, MARIE, COURS, EXERCICES[0]);
      assert.equal(second.commenceLe, premier.commenceLe);
      assert.equal(second.faitLe, null);
    });

    await verifier("⚠️  chaque compte de la base tourne sur le vrai schéma — aucun « impossible de vérifier »", async () => {
      for (const base of BASES) {
        const r = await verifierExercice({ base }, marie, new Date());
        assert.notEqual(r.fait, null, `${base} : le compte a échoué`);
        assert.equal(r.fait, false, `${base} : rien n'est encore fait`);
      }
    });

    await verifier("ce que la PERSONNE a fait, DEPUIS l'ouverture : ni avant, ni par un collègue", async () => {
      const debut = new Date();
      const inviter = (par: string, quand: string, email: string) =>
        racine.query("INSERT INTO invitations (tenant_id, email, token, expires_at, invited_by, created_at) VALUES ($1, $2, $3, now() + interval '7 days', $4, " + quand + ")", [
          A,
          email,
          `${MARQUE}-${email}`,
          par,
        ]);
      await inviter(MARIE, "now() - interval '1 day'", `hier@${MARQUE}.example`);
      await inviter(PAUL, "now() + interval '1 second'", `paul-invite@${MARQUE}.example`);
      assert.deepEqual(await verifierExercice({ base: "equipe" }, marie, debut), { fait: false }, "avant l'ouverture, ou par un autre : rien");
      await inviter(MARIE, "now() + interval '1 second'", `lea@${MARQUE}.example`);
      assert.deepEqual(await verifierExercice({ base: "equipe" }, marie, debut), { fait: true, detail: "1 invitation envoyée" });
    });

    await verifier("⚠️  validée : examen réussi ET tous les exercices faits — pas avant", async () => {
      await racine.query("INSERT INTO course_progress (tenant_id, user_id, course_id, step_index, quiz_score) VALUES ($1, $2, $3, 5, 90)", [A, MARIE, COURS]);
      await commencerExercice(A, MARIE, COURS, EXERCICES[1]);
      const un = await marquerFait(A, MARIE, COURS, EXERCICES[0], "1 piste créée", EXERCICES);
      assert.equal(un.validee, false, "un exercice sur deux");
      assert.equal(un.etat.detail, "1 piste créée");
      const deux = await marquerFait(A, MARIE, COURS, EXERCICES[1], "1 relance programmée", EXERCICES);
      assert.equal(deux.validee, true, "le dernier exercice valide la formation");
      const { rows } = await racine.query("SELECT completed_at FROM course_progress WHERE user_id = $1 AND course_id = $2", [MARIE, COURS]);
      assert.ok(rows[0].completed_at);
      // Refait : rien ne bouge, la date de validation reste la première.
      const encore = await marquerFait(A, MARIE, COURS, EXERCICES[1], "autre chose", EXERCICES);
      assert.equal(encore.validee, false);
      assert.equal(encore.etat.detail, "1 relance programmée");
    });

    await verifier("examen échoué : les exercices faits ne suffisent pas", async () => {
      await racine.query("INSERT INTO course_progress (tenant_id, user_id, course_id, step_index, quiz_score) VALUES ($1, $2, 'logiciel-erp', 5, 60)", [A, PAUL]);
      await commencerExercice(A, PAUL, "logiciel-erp", "premier-client");
      assert.equal((await marquerFait(A, PAUL, "logiciel-erp", "premier-client", null, ["premier-client"])).validee, false);
    });

    await verifier("chacun les siens : un collègue, une autre entreprise ne lisent pas ses exercices", async () => {
      assert.deepEqual(Object.keys(await lireExercices(A, MARIE, COURS)).sort(), [...EXERCICES].sort());
      assert.deepEqual(await lireExercices(A, PAUL, COURS), {});
      assert.deepEqual(await lireExercices(B, MARIE, COURS), {}, "sous une autre entreprise, rien");
    });

    await verifier("⚠️  ni n'écrit chez elle ; la base refuse ce que le code n'écrirait jamais", async () => {
      await assert.rejects(commencerExercice(B, MARIE, COURS, "intrus"), /violates foreign key constraint|row-level security/);
      await assert.rejects(commencerExercice(A, MARIE, COURS, "Nom Bavard"), /violates check constraint/);
      await assert.rejects(
        racine.query("UPDATE cours_exercices SET fait_le = commence_le - interval '1 hour' WHERE user_id = $1", [MARIE]),
        /violates check constraint/,
        "fait avant d'avoir été ouvert",
      );
    });

    await verifier("l'application ne supprime pas ; l'exploitation et la sauvegarde lisent", async () => {
      await assert.rejects(application.query("DELETE FROM cours_exercices"), /permission denied/);
      const { rows } = await exploitation.query("SELECT count(*)::int AS n FROM cours_exercices WHERE tenant_id = $1", [A]);
      assert.equal(rows[0].n, 3);
      const droit = await racine.query("SELECT has_table_privilege('nodeos_backup', 'cours_exercices', 'SELECT') AS lit");
      assert.equal(droit.rows[0].lit, true);
      const rls = await racine.query("SELECT relrowsecurity AS active, relforcerowsecurity AS force FROM pg_class WHERE relname = 'cours_exercices'");
      assert.deepEqual(rls.rows[0], { active: true, force: true });
    });

    await verifier("quand la personne s'en va, ses exercices partent avec elle", async () => {
      await racine.query("DELETE FROM users WHERE id = $1", [PAUL]);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM cours_exercices WHERE user_id = $1", [PAUL])).rows[0].n, 0);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM cours_exercices WHERE user_id = $1", [MARIE])).rows[0].n, 2);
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
