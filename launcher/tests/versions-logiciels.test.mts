import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { apps } from "@/config/apps.config";
import { LOGICIELS } from "@/config/vitrine";
import { NOUVEAUTES, type Nouveaute } from "@/config/nouveautes";
import { logicielsDe, phraseDeVersion, versionDe } from "@/lib/apps/versions";

const entree = (date: string, type: Nouveaute["type"], logiciel = "erp"): Nouveaute =>
  ({ slug: `${date}-${type}`, date, type, logiciel, titre: "", resume: "", description: [], points: [], limites: [], preuves: [] }) as unknown as Nouveaute;

describe("la version d'un logiciel se compte dans les Nouveautés", () => {
  test("une nouveauté monte le second chiffre et remet le troisième à zéro", () => {
    const v = versionDe("erp", [
      entree("2026-10-20", "amelioration"),
      entree("2026-10-10", "nouveaute"),
      entree("2026-10-01", "nouveaute"),
      entree("2026-10-05", "amelioration"),
      entree("2026-10-21", "actualite"),
      entree("2026-10-22", "nouveaute", "crm"),
    ]);
    assert.equal(v.version, "v1.2.1");
    assert.equal(v.depuis, "2026-10-20");
    assert.equal(phraseDeVersion(v), "Mis à jour le 20 octobre 2026 · 2 nouveautés, 2 améliorations");
  });
  test("sans mise à jour : v1.0", () => {
    assert.equal(versionDe("erp", []).version, "v1.0");
    assert.equal(phraseDeVersion(versionDe("erp", [])), "Première version");
  });
  test("chaque logiciel du hub lit des identifiants qui existent dans la vitrine", () => {
    const ids = new Set(LOGICIELS.map((l) => l.id));
    for (const app of apps) for (const id of logicielsDe(app.id)) assert.ok(ids.has(id), `${app.id} → ${id}`);
  });
  test("chaque entrée datée d'un logiciel est comptée par une tuile du hub", () => {
    const lus = new Set(apps.flatMap((a) => logicielsDe(a.id)));
    for (const n of NOUVEAUTES) if (n.logiciel && n.type !== "actualite") assert.ok(lus.has(n.logiciel), n.slug);
  });
});
