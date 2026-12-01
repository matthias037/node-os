import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { initiales, teinteDe } from "@/lib/mail/pastille";

/**
 * La pastille d'un correspondant dans NØDE Mail (14/10/2026, « je trouve
 * l'application fade ») : des initiales lisibles, et une couleur qui reste
 * celle de la personne d'un écran à l'autre.
 */
describe("la pastille d'un correspondant", () => {
  test("les initiales : du nom d'abord, de l'adresse sinon — jamais un signe", () => {
    assert.equal(initiales("Claire Martin", "c.martin@menuiserie-martin.example"), "CM");
    assert.equal(initiales('"Martin, Claire"', "x@y.fr"), "MC");
    assert.equal(initiales(null, "c.martin@menuiserie-martin.example"), "CM");
    assert.equal(initiales("", "achats@leroy-batiment.example"), "A");
    assert.equal(initiales("Élodie", "e@x.fr"), "É");
    assert.equal(initiales(null, ""), "?");
    assert.equal(initiales("  ", "123@x.fr"), "?", "des chiffres ne font pas des initiales");
  });

  test("⚠️  la même adresse a toujours la même teinte — quelle que soit sa casse", () => {
    assert.equal(teinteDe("Claire.Martin@Exemple.fr"), teinteDe(" claire.martin@exemple.fr "));
    const teintes = new Set(["a@x.fr", "b@x.fr", "c@x.fr", "d@x.fr", "e@x.fr", "f@x.fr", "g@x.fr", "h@x.fr"].map(teinteDe));
    assert.ok(teintes.size >= 3, "les correspondants ne portent pas tous la même couleur");
    for (const t of teintes) assert.match(t, /^bg-[a-z]+-100 text-[a-z]+-(700|800)$/);
  });
});
