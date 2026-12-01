import assert from "node:assert/strict";
import { test } from "node:test";

import { LECTURES_FRAPPE_SIMULTANEES, file } from "@/lib/accompagnement/constats";

/**
 * Les comptes de l'accompagnement passent par une file : une vingtaine de
 * lectures lancées d'un coup occupaient tous les processus du logiciel de
 * gestion, et la page que la personne ouvrait attendait derrière.
 */

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("jamais plus de lectures simultanées que la file n'en admet, et toutes aboutissent", async () => {
  const aSonTour = file(LECTURES_FRAPPE_SIMULTANEES);
  let enCours = 0;
  let auPlus = 0;
  const resultats = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      aSonTour(async () => {
        enCours++;
        auPlus = Math.max(auPlus, enCours);
        await pause(2 + (i % 3));
        enCours--;
        return i;
      }),
    ),
  );
  assert.equal(auPlus, LECTURES_FRAPPE_SIMULTANEES);
  assert.deepEqual(resultats, Array.from({ length: 20 }, (_, i) => i));
});

test("une lecture qui échoue rend sa place : les suivantes passent", async () => {
  const aSonTour = file(1);
  const echec = aSonTour(async () => {
    throw new Error("Frappe injoignable");
  });
  const suivante = aSonTour(async () => "lue");
  await assert.rejects(echec, /injoignable/);
  assert.equal(await suivante, "lue");
});

test("la file est petite : quelques processus servent les pages d'un espace", () => {
  assert.ok(LECTURES_FRAPPE_SIMULTANEES >= 2 && LECTURES_FRAPPE_SIMULTANEES <= 4);
});
