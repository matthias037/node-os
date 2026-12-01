/**
 * Essai des RÔLES contre une VRAIE base, hors session : le rôle d'atelier au
 * catalogue (migration 078), et ce que chaque chemin met en file pour Frappe.
 *
 * `npm test` fixe le calcul (`lib/tenancy/roles-frappe.ts`) et épingle ses
 * quatre appelants. Il ne voit pas ce que la migration pose réellement, ni ce
 * qu'une invitation acceptée ou un changement de forfait écrit dans la file de
 * synchronisation. Ici c'est le vrai code (`lib/tenancy/provisioning.ts`,
 * `lib/tenancy/team.ts`) qui lit et écrit, sous les vrais rôles PostgreSQL.
 *
 * ── Ce qu'il fixe ────────────────────────────────────────────────────────────
 *
 * Mesuré sur un vrai Frappe le 13/10/2026 : un membre promu « Responsable »
 * recevait ses rôles TELS QUELS, sans ceux qu'ils impliquent — et perdait le
 * droit de créer un client ou de lire une tâche. Deux des quatre chemins
 * avaient ce défaut : l'écran Équipe et l'invitation acceptée.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=roles ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime une
 *     entreprise. Aucun appel ne sort de la machine : ni Frappe (la file n'est
 *     pas traitée), ni Stripe (l'entreprise n'a pas d'abonnement).
 */

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

import { acceptInvitation, applyPlanToTenantUsers, filterRolesByPlan, inviteUser, loadRoleCatalog } from "@/lib/tenancy/provisioning";
import { rolesFrappeDe } from "@/lib/tenancy/roles-frappe";
import { loadTeam } from "@/lib/tenancy/team";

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
const proprietaire = new Client({ connectionString: variable("ESSAI_DATABASE_URL_OWNER") });
const application = new Client({ connectionString: variable("DATABASE_URL") });

const A = randomUUID();
const MARIE = randomUUID();
const MARQUE = `essai-roles-${A.slice(0, 8)}`;
const ATELIER = { appKey: "erp", frappeRole: "Manufacturing User", labelFr: "Atelier & stock", minPlan: "starter" };

/** Ce que la file porte pour une personne, du plus récent au plus ancien. */
async function enFile(email: string): Promise<{ operation: string; roles: string[] }[]> {
  const { rows } = await racine.query<{ operation: string; payload: { roles?: string[] } }>(
    "SELECT operation, payload FROM frappe_sync_queue WHERE tenant_id = $1 AND payload->>'email' = $2 ORDER BY created_at DESC, id DESC",
    [A, email],
  );
  return rows.map((r) => ({ operation: r.operation, roles: [...(r.payload.roles ?? [])].sort() }));
}

const tries = (roles: readonly string[]) => [...roles].sort();

async function main(): Promise<void> {
  await Promise.all([racine.connect(), proprietaire.connect(), application.connect()]);
  await racine.query("INSERT INTO tenants (id, name, plan, frappe_site, max_seats) VALUES ($1, 'Atelier Essai', 'starter', $2, 5)", [
    A,
    `${MARQUE}.node-os.fr`,
  ]);
  await racine.query("INSERT INTO users (id, tenant_id, email, full_name, role) VALUES ($1, $2, $3, 'Marie Durand', 'manager')", [
    MARIE,
    A,
    `marie@${MARQUE}.example`,
  ]);

  try {
    // ── La migration 078 ────────────────────────────────────────────────────
    await verifier("le catalogue porte le rôle d'atelier, sur l'ERP, à partir du forfait Starter", async () => {
      const catalogue = await loadRoleCatalog();
      assert.deepEqual(
        catalogue.find((c) => c.frappeRole === "Manufacturing User"),
        ATELIER,
      );
      assert.equal(catalogue.length, 10, "neuf rôles d'origine, et celui-ci");
      assert.deepEqual(tries(catalogue.filter((c) => c.appKey === "erp").map((c) => c.frappeRole)), [
        "Accounts Manager",
        "Accounts User",
        "Manufacturing User",
        "Stock User",
      ]);
    });

    await verifier("l'application lit le catalogue, et ne peut toujours pas y écrire", async () => {
      await assert.rejects(
        () => application.query("INSERT INTO app_role_catalog (app_key, frappe_role, label_fr) VALUES ('erp', 'System Manager', 'Tout')"),
        /permission denied/,
      );
    });

    await verifier("le forfait Starter l'accorde ; le forfait gratuit ne l'accorde pas, et n'a aucun rôle d'ERP où se replier", async () => {
      const catalogue = await loadRoleCatalog();
      assert.deepEqual(filterRolesByPlan({ erp: "Manufacturing User" }, catalogue, "starter").allowed, { erp: "Manufacturing User" });
      const gratuit = filterRolesByPlan({ erp: "Manufacturing User" }, catalogue, "freemium");
      assert.deepEqual(gratuit.allowed, {});
      assert.equal(gratuit.rejected.length, 1);
    });

    await verifier("l'écran Équipe le PROPOSE parmi les rôles de l'ERP", async () => {
      const equipe = await loadTeam({ tenantId: A, plan: "starter", maxSeats: 5 });
      const erp = equipe.apps.find((a) => a.appKey === "erp");
      assert.ok(erp, "l'ERP fait partie du forfait Starter");
      assert.deepEqual(
        erp.roles.find((r) => r.frappeRole === "Manufacturing User"),
        { frappeRole: "Manufacturing User", labelFr: "Atelier & stock" },
      );
      assert.equal(erp.roles.length, 4);
    });

    await verifier("le retour de la migration ne retire QUE cette ligne — joué pour de vrai, puis annulé", async () => {
      const retour = readFileSync(new URL("../migrations/078_role_atelier.down.sql", import.meta.url), "utf8");
      await proprietaire.query("BEGIN");
      try {
        await proprietaire.query(retour);
        const { rows } = await proprietaire.query<{ app_key: string; frappe_role: string }>("SELECT app_key, frappe_role FROM app_role_catalog");
        assert.equal(rows.length, 9);
        assert.ok(!rows.some((r) => r.frappe_role === "Manufacturing User"));
        assert.equal(rows.filter((r) => r.app_key === "erp").length, 3);
      } finally {
        await proprietaire.query("ROLLBACK");
      }
      assert.equal((await loadRoleCatalog()).length, 10);
    });

    await verifier("la migration se rejoue sans doublon ni erreur", async () => {
      const aller = readFileSync(new URL("../migrations/078_role_atelier.up.sql", import.meta.url), "utf8");
      await proprietaire.query(aller);
      await proprietaire.query(aller);
      assert.equal((await loadRoleCatalog()).length, 10);
    });

    // ── Ce que chaque chemin met en file pour Frappe ────────────────────────
    const motDePasse = randomBytes(18).toString("base64url");

    await verifier("⚠️  un CO-DIRIGEANT invité reçoit ce que ses rôles impliquent — il les recevait tels quels", async () => {
      const email = `codirigeant@${MARQUE}.example`;
      const invitation = await inviteUser({ tenantId: A, invitedBy: MARIE, email, role: "manager", maxSeats: 5 });
      const accepte = await acceptInvitation({ token: invitation.token, fullName: "Luc Martin", password: motDePasse });
      assert.deepEqual(accepte.appRoles, { crm: "Sales Manager", erp: "Accounts Manager", rh: "HR Manager", gantt: "Projects Manager" });

      const [creation] = await enFile(email);
      assert.equal(creation.operation, "create_user");
      assert.deepEqual(creation.roles, tries(rolesFrappeDe(Object.values(accepte.appRoles), "manager")));
      // Ce qui manquait, mesuré sur un vrai Frappe : sans eux, ni client, ni tâche, ni entrepôt.
      for (const implique of ["Sales User", "Projects User", "Stock User", "Accounts User", "HR User", "Item Manager", "System Manager"]) {
        assert.ok(creation.roles.includes(implique), implique);
      }
      assert.equal(new Set(creation.roles).size, creation.roles.length, "aucun rôle en double : Frappe refuserait la table");
    });

    await verifier("un SALARIÉ invité reçoit ses quatre rôles, sans plus — et pas l'administration du site", async () => {
      const email = `salarie@${MARQUE}.example`;
      const invitation = await inviteUser({ tenantId: A, invitedBy: MARIE, email, role: "employee", maxSeats: 5 });
      await acceptInvitation({ token: invitation.token, fullName: "Paul Henry", password: motDePasse });
      const [creation] = await enFile(email);
      assert.deepEqual(creation.roles, ["HR User", "Projects User", "Sales User", "Stock User"]);
    });

    await verifier("descendre au forfait gratuit : chacun retombe sur le CRM, le Dirigeant garde l'administration", async () => {
      await applyPlanToTenantUsers(A, "freemium");
      assert.deepEqual((await enFile(`salarie@${MARQUE}.example`))[0], { operation: "update_app_roles", roles: ["Sales User"] });
      assert.deepEqual((await enFile(`codirigeant@${MARQUE}.example`))[0], { operation: "update_app_roles", roles: ["Sales User", "System Manager"] });
    });

    await verifier("remonter au forfait Starter : les rôles reviennent AVEC ce qu'ils impliquent", async () => {
      await applyPlanToTenantUsers(A, "starter");
      const [dirigeant] = await enFile(`codirigeant@${MARQUE}.example`);
      assert.equal(dirigeant.operation, "update_app_roles");
      assert.deepEqual(dirigeant.roles, tries(rolesFrappeDe(["Sales Manager", "Accounts Manager", "HR Manager", "Projects Manager"], "manager")));
      assert.ok(dirigeant.roles.includes("Projects User") && dirigeant.roles.includes("System Manager"));
      assert.deepEqual((await enFile(`salarie@${MARQUE}.example`))[0].roles, ["HR User", "Projects User", "Sales User", "Stock User"]);
    });

    await verifier("le rôle d'atelier posé sur un salarié : ce que l'écran Équipe enverrait porte aussi le stock, la qualité et les articles", async () => {
      // Ce que la route `/api/settings/team/roles` écrit, puis calcule : les rôles
      // de `user_app_roles`, passés par `rolesFrappeDe`. La route elle-même exige
      // une session ; son calcul est épinglé par `npm test`.
      const { rows: salarie } = await racine.query<{ id: string }>("SELECT id FROM users WHERE tenant_id = $1 AND email = $2", [
        A,
        `salarie@${MARQUE}.example`,
      ]);
      await racine.query("UPDATE user_app_roles SET frappe_role = 'Manufacturing User' WHERE user_id = $1 AND app_key = 'erp'", [salarie[0].id]);
      const { rows } = await racine.query<{ frappe_role: string }>("SELECT frappe_role FROM user_app_roles WHERE user_id = $1", [salarie[0].id]);
      const envoyes = tries(rolesFrappeDe(rows.map((r) => r.frappe_role), "employee"));
      // Le rôle d'atelier implique aussi le contrôle qualité et la fiche des
      // articles (GPAO, 16/10/2026 — `ROLES_IMPLIQUES` dans `roles-frappe.ts`).
      assert.deepEqual(envoyes, ["HR User", "Item Manager", "Manufacturing User", "Projects User", "Quality Manager", "Sales User", "Stock User"]);
    });

    console.log(`\n${reussies} vérifications réussies contre la base.`);
  } finally {
    await racine.query("DELETE FROM tenants WHERE id = $1", [A]).catch(() => undefined);
    await Promise.all([racine.end(), proprietaire.end(), application.end()]);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(`\n✘ ÉCHEC après ${reussies} vérification${reussies > 1 ? "s" : ""} : ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
    process.exit(1);
  });
