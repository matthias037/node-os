import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { APP_ROLE_CATALOG } from "@/lib/auth/provisioning-service";
import { PORTEE_DES_ROLES_ERP, ROLES_IMPLIQUES, avecRolesImpliques, rolesFrappeDe } from "@/lib/tenancy/roles-frappe";

/**
 * Les rôles Frappe d'une personne (13/10/2026).
 *
 * Constat de départ, mesuré sur un vrai Frappe : un membre que son Dirigeant
 * nomme « Responsable » depuis l'écran Équipe recevait ses rôles TELS QUELS,
 * sans ceux qu'ils impliquent — et ne pouvait plus créer un client, lire une
 * tâche ni un entrepôt, ce que son rôle de la veille lui permettait. Quatre
 * chemins écrivent ces rôles ; deux seulement les complétaient.
 *
 * Ces essais fixent :
 *
 *   • le calcul, unique : les rôles choisis, ceux qu'ils impliquent, et
 *     « System Manager » pour un Dirigeant seulement ;
 *   • ses quatre appelants — aucun n'envoie plus les rôles à la main ;
 *   • le rôle d'atelier : ce qu'il implique, sa ligne au catalogue (migration
 *     078) et ce que l'écran Équipe en dit.
 *
 * Ce que la base et la file de synchronisation en font réellement est essayé à
 * part : `ESSAIS=roles ./ops/essai-connecteurs.sh`.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("les rôles Frappe d'une personne : un seul calcul", () => {
  test("un membre nommé « Responsable » des quatre logiciels reçoit ce que ces titres impliquent", () => {
    const roles = rolesFrappeDe(["Sales Manager", "Accounts Manager", "HR Manager", "Projects Manager"], "employee");
    // Ce qu'il perdait, mesuré sur un vrai Frappe : créer un client, lire une
    // tâche, lire un entrepôt, créer un mouvement de stock.
    for (const implique of ["Sales User", "Projects User", "Stock User", "Accounts User", "HR User", "Item Manager", "Manufacturing User"]) {
      assert.ok(roles.includes(implique), implique);
    }
    assert.ok(!roles.includes("System Manager"), "un salarié n'administre pas le site");
  });

  test("un Dirigeant reçoit en plus « System Manager »", () => {
    assert.ok(rolesFrappeDe(["Sales Manager"], "manager").includes("System Manager"));
    assert.deepEqual(rolesFrappeDe([], "manager"), ["System Manager"]);
    assert.deepEqual(rolesFrappeDe([], "employee"), []);
  });

  test("le salarié par défaut n'y gagne rien : ses quatre rôles n'en impliquent aucun", () => {
    assert.deepEqual(rolesFrappeDe(["Sales User", "Stock User", "HR User", "Projects User"], "employee"), [
      "Sales User",
      "Stock User",
      "HR User",
      "Projects User",
    ]);
  });

  test("aucun doublon, aucune valeur vide", () => {
    const roles = rolesFrappeDe(["Sales User", "Sales User", "", "Accounts Manager"], "manager");
    assert.equal(new Set(roles).size, roles.length);
    assert.ok(!roles.includes(""));
    // Y compris quand un rôle choisi est AUSSI impliqué par un autre : Frappe
    // refuse une table de rôles qui nomme deux fois le même.
    const croises = avecRolesImpliques(["Stock User", "Manufacturing User", "Stock User"]);
    assert.deepEqual(croises, ["Stock User", "Manufacturing User", "Quality Manager", "Item Manager"]);
  });

  test("le rôle d'atelier implique le stock, et rien d'autre", () => {
    // Le contrôle qualité n'est ouvert qu'à « Quality Manager », un lot ne se
    // crée qu'avec « Item Manager » (mesuré le 16/10/2026).
    assert.deepEqual(ROLES_IMPLIQUES["Manufacturing User"], ["Stock User", "Quality Manager", "Item Manager"]);
    assert.deepEqual(avecRolesImpliques(["Manufacturing User"]), ["Manufacturing User", "Stock User", "Quality Manager", "Item Manager"]);
  });

  test("les implications d'avant n'ont pas bougé", () => {
    assert.deepEqual(ROLES_IMPLIQUES["Projects Manager"], ["Projects User"]);
    assert.deepEqual(ROLES_IMPLIQUES["Sales Manager"], ["Sales User"]);
    assert.deepEqual(ROLES_IMPLIQUES["HR Manager"], ["HR User"]);
    assert.deepEqual(ROLES_IMPLIQUES["Accounts Manager"], [
      "Accounts User", "Stock User", "Purchase User",
      "Sales User", "Manufacturing User", "Item Manager",
      "Sales Master Manager", "Purchase Master Manager", "Quality Manager",
    ]);
  });

  test("une implication ne donne jamais l'administration du site", () => {
    for (const impliques of Object.values(ROLES_IMPLIQUES)) {
      assert.ok(!impliques.includes("System Manager"));
      assert.ok(!impliques.includes("Administrator"));
    }
  });

  test("les QUATRE chemins passent par ce calcul : aucun n'envoie plus les rôles tels quels", () => {
    const provisionnement = sansCommentaires(lire("src/lib/tenancy/provisioning.ts"));
    const equipe = sansCommentaires(lire("src/app/api/settings/team/roles/route.ts"));
    // Création de l'espace, changement de forfait, invitation acceptée.
    assert.equal((provisionnement.match(/rolesFrappeDe\(/g) ?? []).length, 3);
    assert.match(provisionnement, /const frappeRoles = rolesFrappeDe\(Object\.values\(appRoles\), "manager"\);/);
    assert.match(provisionnement, /const frappeRoles = rolesFrappeDe\(Object\.values\(allowed\), user\.role\);/);
    assert.match(provisionnement, /const frappeRoles = rolesFrappeDe\(Object\.values\(appRoles\), inv\.role\);/);
    // L'écran Équipe.
    assert.match(equipe, /const frappeRoles = rolesFrappeDe\(\s*all\.rows\.map\(\(r\) => r\.frappe_role\),\s*user\.role,\s*\);/);
    // Plus aucun calcul à la main, nulle part.
    for (const code of [provisionnement, equipe]) {
      assert.doesNotMatch(code, /frappeRoles\.push\(/);
      assert.doesNotMatch(code, /\.push\("System Manager"\)/);
      assert.doesNotMatch(code, /new Set\(Object\.values\(appRoles\)\)/);
    }
    // Chaque écriture de rôles envoie ce calcul-là.
    for (const code of [provisionnement, equipe]) {
      for (const m of code.matchAll(/roles: (\w+),/g)) assert.equal(m[1], "frappeRoles");
    }
  });

  test("le module est PUR : ni base, ni réseau, ni marque de serveur", () => {
    const code = lire("src/lib/tenancy/roles-frappe.ts");
    assert.doesNotMatch(code, /^import /m);
    assert.doesNotMatch(code, /server-only/);
  });
});

describe("le rôle d'atelier au catalogue", () => {
  test("la migration 078 ajoute UNE ligne de référence, rejouable", () => {
    const sql = lire("migrations/078_role_atelier.up.sql").replace(/^--.*$/gm, "");
    assert.match(sql, /INSERT INTO app_role_catalog \(app_key, frappe_role, label_fr, min_plan\) VALUES\s*\('erp', 'Manufacturing User', 'Atelier & stock', 'starter'\)\s*ON CONFLICT \(app_key, frappe_role\) DO UPDATE/);
    assert.equal((sql.match(/\('erp'/g) ?? []).length, 1);
    // Rien d'autre : ni table, ni droit, ni donnée d'entreprise.
    assert.doesNotMatch(sql, /\b(CREATE|ALTER|DROP|GRANT|REVOKE|DELETE|user_app_roles|tenants)\b/i);
  });

  test("le retour ne retire que cette ligne, et dit ce qu'il ne fait pas", () => {
    const retour = lire("migrations/078_role_atelier.down.sql");
    assert.match(retour.replace(/^--.*$/gm, ""), /^\s*DELETE FROM app_role_catalog WHERE app_key = 'erp' AND frappe_role = 'Manufacturing User';\s*$/);
    assert.match(retour, /le\s+--\s+GARDENT|GARDENT/);
  });

  test("la copie de présentation du catalogue porte le même rôle, sous le même libellé", () => {
    const atelier = APP_ROLE_CATALOG.find((r) => r.frappeRole === "Manufacturing User");
    assert.deepEqual(atelier, { appKey: "erp", frappeRole: "Manufacturing User", labelFr: "Atelier & stock", minPlan: "starter" });
  });

  test("l'écran Équipe dit ce que ce rôle laisse faire, sous son choix", () => {
    assert.match(PORTEE_DES_ROLES_ERP["Manufacturing User"], /fabrications.*fiches de travail.*stock.*Ni devis, ni factures/);
    assert.match(lire("src/components/settings/team-roles-card.tsx"), /import \{ PORTEE_DES_ROLES_ERP \} from "@\/lib\/tenancy\/roles-frappe";/);
  });

  test("un Dirigeant ne peut pas se le donner à la place de son rôle de responsable : la garde regarde la fin du nom", () => {
    const route = lire("src/app/api/settings/team/roles/route.ts");
    assert.match(route, /managerRoles\.length > 0 && !newFrappeRole\.endsWith\("Manager"\)/);
    assert.ok(!"Manufacturing User".endsWith("Manager"));
  });
});
