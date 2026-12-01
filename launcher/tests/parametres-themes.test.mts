import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES_PARAMETRES, entreeActive, themesPour } from "@/config/parametres";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lire = (f: string) => readFileSync(path.join(RACINE, f), "utf8");

const toutes = THEMES_PARAMETRES.flatMap((t) => t.entrees);
const tous = { dirigeant: true, sessions: true, dansApplication: false };

describe("les paramètres rangés par thème (19/10/2026)", () => {
  test("chaque tuile mène à une page qui existe", () => {
    for (const e of toutes) {
      const page = e.externe
        ? path.join(RACINE, "src/app", e.href.slice(1), "page.tsx")
        : path.join(RACINE, "src/app/(shell)", e.href.slice(1), "page.tsx");
      const ailleurs = path.join(RACINE, "src/app/(public)", e.href.slice(1), "page.tsx");
      assert.ok(existsSync(page) || existsSync(ailleurs), `${e.href} : aucune page`);
    }
  });

  test("chaque page de réglage est sur le sommaire, une seule fois", () => {
    const hrefs = toutes.map((e) => e.href);
    assert.equal(new Set(hrefs).size, hrefs.length);
    for (const d of ["profil", "equipe", "acces", "consommation", "pointage", "billing", "entreprise", "metier", "facturation-electronique", "messagerie", "sessions", "espace", "support"]) {
      assert.ok(hrefs.includes(`/settings/${d}`), d);
    }
  });

  test("un salarié ne voit pas les réglages du Dirigeant", () => {
    const salarie = themesPour({ ...tous, dirigeant: false }).flatMap((t) => t.entrees.map((e) => e.href));
    for (const h of ["/settings/acces", "/settings/consommation", "/settings/pointage", "/settings/entreprise", "/settings/espace", "/settings/sessions"]) {
      assert.ok(!salarie.includes(h), h);
    }
    for (const h of ["/settings/profil", "/settings/equipe", "/settings/billing", "/settings/messagerie", "/settings/support"]) {
      assert.ok(salarie.includes(h), h);
    }
    // Le thème Entreprise n'a que des réglages du Dirigeant : il disparaît.
    assert.ok(!themesPour({ ...tous, dirigeant: false }).some((t) => t.id === "entreprise"));
  });

  test("sans Sessions IA, pas de réglage des séances ; dans l'application, pas d'installation", () => {
    const sans = themesPour({ ...tous, sessions: false }).flatMap((t) => t.entrees.map((e) => e.href));
    assert.ok(!sans.includes("/settings/sessions"));
    const appli = themesPour({ ...tous, dansApplication: true }).flatMap((t) => t.entrees.map((e) => e.href));
    assert.ok(!appli.includes("/telecharger"));
  });

  test("le menu allume l'entrée la plus précise", () => {
    // Les règles de tri n'ont pas de tuile : leur page reste sous « Boîtes mail ».
    assert.equal(entreeActive("/settings/messagerie/tri", THEMES_PARAMETRES), "/settings/messagerie");
    assert.equal(entreeActive("/settings/messagerie", THEMES_PARAMETRES), "/settings/messagerie");
    assert.equal(entreeActive("/settings", THEMES_PARAMETRES), null);
  });

  test("les pages réservées au Dirigeant refusent un salarié elles-mêmes", () => {
    for (const d of ["acces", "consommation", "espace"]) {
      assert.match(lire(`src/app/(shell)/settings/${d}/page.tsx`), /if \(!session\.isManager\) notFound\(\);/, d);
    }
  });

  test("quatre thèmes, un titre par tuile : rien d'autre à lire", () => {
    assert.equal(THEMES_PARAMETRES.length, 4);
    for (const e of toutes) assert.ok(e.titre.length <= 28, e.titre);
    assert.ok(!/resume/.test(lire("src/components/settings/parametres-nav.tsx")));
  });

  test("le guide envoie inviter un collaborateur sur la page de l'équipe", () => {
    const guides = lire("src/config/accompagnement-guides.ts");
    assert.match(guides, /"equipe",\s+"\/settings\/equipe",/);
    assert.doesNotMatch(lire("src/config/accompagnement.ts"), /href: "\/settings", libelle/);
  });
});
