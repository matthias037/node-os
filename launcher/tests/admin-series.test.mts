import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  completerJours,
  grouperParMois,
  grouperParSemaine,
  listeJours,
  lundiDe,
  moyennesParJourDeSemaine,
  variationPct,
  libelleGroupe,
} from "@/lib/admin/jours";
import { signePct } from "@/lib/admin/format";

/**
 * L'espace d'exploitation en plusieurs pages (16/09/2026) : les séries par
 * jour qui alimentent Audience, Revenus, Usage et la vue d'ensemble.
 *
 * Ce que ces tests fixent : un jour sans ligne vaut ZÉRO et n'est jamais
 * sauté ; les semaines vont du lundi au dimanche ; une comparaison sans
 * période de référence ne dit rien plutôt qu'un « +∞ % ».
 */

describe("⚠️  une série par jour n'a pas de trou", () => {
  test("les jours de la fenêtre se suivent jusqu'au jour de fin inclus", () => {
    assert.deepEqual(listeJours(3, "2026-09-16"), ["2026-09-14", "2026-09-15", "2026-09-16"]);
    // Le passage d'un mois à l'autre, et d'une année.
    assert.deepEqual(listeJours(2, "2026-01-01"), ["2025-12-31", "2026-01-01"]);
  });

  test("un jour absent de la base est un jour à zéro, à sa place", () => {
    const serie = completerJours(
      [
        { jour: "2026-09-14", valeur: 5, secondaire: 12 },
        { jour: "2026-09-16", valeur: 2, secondaire: 4 },
      ],
      4,
      "2026-09-16",
    );
    assert.deepEqual(serie, [
      { jour: "2026-09-13", valeur: 0, secondaire: 0 },
      { jour: "2026-09-14", valeur: 5, secondaire: 12 },
      { jour: "2026-09-15", valeur: 0, secondaire: 0 },
      { jour: "2026-09-16", valeur: 2, secondaire: 4 },
    ]);
  });
});

describe("regrouper par semaine et par mois", () => {
  test("la semaine commence le lundi", () => {
    assert.equal(lundiDe("2026-09-16"), "2026-09-14"); // un mercredi
    assert.equal(lundiDe("2026-09-14"), "2026-09-14"); // le lundi lui-même
    assert.equal(lundiDe("2026-09-13"), "2026-09-07"); // un dimanche
  });

  test("les sommes se font sur les deux mesures", () => {
    const semaines = grouperParSemaine([
      { jour: "2026-09-12", valeur: 1, secondaire: 3 }, // samedi, semaine du 7
      { jour: "2026-09-14", valeur: 2, secondaire: 5 }, // lundi, semaine du 14
      { jour: "2026-09-16", valeur: 4, secondaire: 6 },
    ]);
    assert.deepEqual(semaines, [
      { jour: "2026-09-07", valeur: 1, secondaire: 3 },
      { jour: "2026-09-14", valeur: 6, secondaire: 11 },
    ]);
    const mois = grouperParMois([
      { jour: "2026-08-31", valeur: 1 },
      { jour: "2026-09-01", valeur: 2 },
    ]);
    assert.deepEqual(mois.map((m) => [m.jour, m.valeur]), [["2026-08-01", 1], ["2026-09-01", 2]]);
  });

  test("les libellés disent la granularité", () => {
    assert.equal(libelleGroupe("2026-09-14", "semaine"), "sem. du 14 sept.");
    assert.equal(libelleGroupe("2026-09-01", "mois"), "sept. 2026");
    assert.match(libelleGroupe("2026-09-16", "jour"), /^mer\. 16 sept\.$/);
  });
});

describe("comparer et moyenner", () => {
  test("⚠️  sans période de référence, pas de pourcentage", () => {
    assert.equal(variationPct(10, 0), null);
    assert.equal(variationPct(12, 10), 20);
    assert.equal(variationPct(8, 10), -20);
    assert.equal(signePct(20), "+20 %");
    assert.equal(signePct(-20), "−20 %");
    assert.equal(signePct(null), "—");
    assert.equal(signePct(0), "0 %");
  });

  test("la moyenne par jour de la semaine, lundi en premier", () => {
    const m = moyennesParJourDeSemaine([
      { jour: "2026-09-14", valeur: 10 }, // lundi
      { jour: "2026-09-21", valeur: 20 }, // lundi
      { jour: "2026-09-20", valeur: 3 }, // dimanche
    ]);
    assert.equal(m[0], 15);
    assert.equal(m[6], 3);
    assert.equal(m[2], 0);
  });
});
