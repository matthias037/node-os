import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { localiteDe } from "@/config/legal";

// Décision de l'éditeur (20/10/2026) : la rue est son adresse personnelle, elle
// ne s'affiche que dans les mentions légales.
test("la localité se lit sans la rue", () => {
  assert.equal(localiteDe("58 rue de Nesmond, 14400 Bayeux, France"), "14400 Bayeux");
  assert.equal(localiteDe("58 rue de Nesmond, 14400 Bayeux"), "14400 Bayeux");
  assert.equal(localiteDe(""), "");
  assert.equal(localiteDe(undefined), "");
  assert.equal(localiteDe("Bayeux"), "");
});

test("ni l'accueil ni /llms.txt n'écrivent l'adresse complète de l'éditeur", () => {
  const racine = path.resolve(import.meta.dirname, "..");
  for (const f of ["src/app/page.tsx", "src/app/llms.txt/route.ts"]) {
    const code = readFileSync(path.join(racine, f), "utf8");
    assert.doesNotMatch(code, /streetAddress/, `${f} publie la rue`);
    assert.doesNotMatch(code, /\$\{editeur\.adresse\}/, `${f} écrit l'adresse entière`);
  }
});
