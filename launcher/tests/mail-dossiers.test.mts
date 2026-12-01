import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  MOTIF_TOUT_DOSSIER,
  dossiersPoses,
  estEtiquetteDeDossier,
  etiquetteDepuisId,
  nomDeDossier,
  trierDossiers,
} from "@/lib/mail/dossiers-regles";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

describe("les dossiers de la messagerie (18/10/2026)", () => {
  test("l'étiquette vient de l'identifiant, et se reconnaît", () => {
    const e = etiquetteDepuisId("3f2a9c1b-7d4e-4a8b-9c2d-1e5f6a7b8c9d");
    assert.equal(e, "nodeos-dossier-3f2a9c1b");
    assert.ok(estEtiquetteDeDossier(e));
    assert.ok(!estEtiquetteDeDossier("nodeos-tri-promotions"));
    assert.ok(!estEtiquetteDeDossier("nodeos-dossier-%"));
    assert.equal(MOTIF_TOUT_DOSSIER, "%nodeos-dossier-%");
  });

  test("les dossiers posés sur un message, lus dans _user_tags ; les onglets n'en sont pas", () => {
    assert.deepEqual(dossiersPoses(",nodeos-tri-principal,nodeos-dossier-aaaa1111,nodeos-dossier-bbbb2222"), [
      "nodeos-dossier-aaaa1111",
      "nodeos-dossier-bbbb2222",
    ]);
    assert.deepEqual(dossiersPoses(null), []);
  });

  test("un nom propre, ni vide, ni trop long, ni à virgule", () => {
    assert.deepEqual(nomDeDossier("  Litige   Dupont "), { nom: "Litige Dupont" });
    assert.ok("erreur" in nomDeDossier("   "));
    assert.ok("erreur" in nomDeDossier("x".repeat(61)));
    assert.ok("erreur" in nomDeDossier("Clients, fournisseurs"));
    assert.ok("erreur" in nomDeDossier(42));
  });

  test("triés par nom, accents et casse ignorés", () => {
    assert.deepEqual(trierDossiers([{ nom: "Zèbre" }, { nom: "état" }, { nom: "Achats" }]).map((d) => d.nom), ["Achats", "état", "Zèbre"]);
  });

  test("le cloisonnement : on ne voit que les dossiers des boîtes qu'on LIT, et un message n'entre que dans un dossier de sa boîte", () => {
    const src = lire("src/lib/mail/dossiers.ts");
    assert.match(src, /const boites = await boitesRelevees\(tenantId, acces\);[\s\S]*?boite_id = ANY\(\$1::uuid\[\]\)/);
    assert.match(src, /const comptes = cible\s*\? \[cible\.compteFrappe as string\]/);
    assert.match(src, /\["email_account", "in", comptes\]/);
  });

  test("supprimer un dossier rend d'abord ses messages à la réception, puis efface — jamais l'inverse", () => {
    const src = lire("src/lib/mail/dossiers.ts");
    const corps = src.slice(src.indexOf("export async function supprimerDossier"), src.indexOf("export interface ResultatRangementDossier"));
    assert.ok(corps.indexOf("retirerEtiquette") < corps.indexOf("DELETE FROM mail_dossiers"));
    assert.match(corps, /if \(rendus < lignes\.length\) \{\s*return \{/);
  });

  test("la base : RLS forcée, l'exploitant ne lit pas les noms", () => {
    const sql = lire("migrations/088_mail_dossiers.up.sql");
    assert.match(sql, /FORCE ROW LEVEL SECURITY/);
    assert.match(sql, /REVOKE ALL ON mail_dossiers FROM nodeos_admin;/);
    assert.match(sql, /GRANT SELECT \(tenant_id, cree_le\) ON mail_dossiers TO nodeos_admin;/);
    assert.match(sql, /boite_id\s+uuid NOT NULL REFERENCES mail_boites\(id\) ON DELETE CASCADE/);
  });
});
