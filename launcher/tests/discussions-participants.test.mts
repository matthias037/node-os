import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DROITS_CREATEUR,
  DROITS_PARTICIPANT,
  exceptionsDeParticipants,
  lireParticipants,
  normaliserTitre,
  participantsDe,
} from "@/lib/discussions/participants";
import { DROITS_PAR_DEFAUT, PERMISSIONS, droitsDansSalon, possede } from "@/lib/discussions/permissions";

/**
 * « Discuter entre employés, attribuer une discussion à un projet, choisir les
 * personnes dedans, avec une interface simple » — Matthias, 23/10/2026.
 *
 * Ce que ces tests protègent : les personnes choisies sont traduites en
 * exceptions du moteur de droits existant, et ce moteur les applique — un
 * absent ne voit rien, le créateur règle SA discussion et rien d'autre.
 * (Le même scénario est vérifié contre une vraie base :
 * `scripts/essai-discussions-projets.mts`, 8/8.)
 */

const TOUT = "00000000-0000-4000-8000-000000000000";
const MOI = "11111111-1111-4111-8111-111111111111";
const ELLE = "22222222-2222-4222-8222-222222222222";
const LUI = "33333333-3333-4333-8333-333333333333";
const estUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);

/** Les droits d'un salarié ordinaire dans le salon, d'après les exceptions calculées. */
function droitsDe(userId: string, exceptions: ReturnType<typeof exceptionsDeParticipants>): number {
  const tout = exceptions.find((e) => e.roleId === TOUT) ?? null;
  const membre = exceptions.find((e) => e.userId === userId) ?? null;
  return droitsDansSalon({ estProprietaire: false, toutLeMonde: DROITS_PAR_DEFAUT, roles: [] }, { toutLeMonde: tout, roles: [], membre });
}

describe("les personnes d'une discussion", () => {
  const exceptions = exceptionsDeParticipants({ toutLeMonde: TOUT, participants: [ELLE], createur: MOI });

  test("un participant voit et écrit ; un absent ne voit RIEN", () => {
    assert.ok(possede(droitsDe(ELLE, exceptions), DROITS_PARTICIPANT));
    assert.equal(droitsDe(LUI, exceptions), 0);
  });

  test("le créateur est toujours dedans, et lui seul règle la discussion", () => {
    assert.ok(possede(droitsDe(MOI, exceptions), DROITS_CREATEUR));
    assert.equal(possede(droitsDe(ELLE, exceptions), PERMISSIONS.GERER_SALONS), false);
    const sansLui = exceptionsDeParticipants({ toutLeMonde: TOUT, participants: [], createur: MOI });
    assert.deepEqual(participantsDe(sansLui.map((e) => ({ role_id: e.roleId, user_id: e.userId, autorise: e.autorise, refuse: e.refuse })), TOUT), [MOI]);
  });

  test("régler SA discussion ne donne aucun droit d'entreprise", () => {
    assert.equal(DROITS_CREATEUR & (PERMISSIONS.ADMINISTRATEUR | PERMISSIONS.GERER_ROLES), 0);
  });

  test("toute l'équipe : personne n'est refusé, le créateur seul peut régler", () => {
    const ouverte = exceptionsDeParticipants({ toutLeMonde: TOUT, participants: null, createur: MOI });
    assert.ok(possede(droitsDe(LUI, ouverte), DROITS_PARTICIPANT));
    assert.equal(possede(droitsDe(LUI, ouverte), PERMISSIONS.GERER_SALONS), false);
    assert.equal(participantsDe([], TOUT), null);
  });

  test("les participants se relisent dans les exceptions", () => {
    const lignes = exceptions.map((e) => ({ role_id: e.roleId, user_id: e.userId, autorise: e.autorise, refuse: e.refuse }));
    assert.deepEqual(participantsDe(lignes, TOUT)?.sort(), [ELLE, MOI].sort());
  });
});

describe("ce que l'écran envoie", () => {
  test("un titre libre, resserré, 80 caractères au plus", () => {
    assert.equal(normaliserTitre("  Chantier   Dupont — toiture "), "Chantier Dupont — toiture");
    assert.equal(normaliserTitre(""), null);
    assert.equal(normaliserTitre("x".repeat(81)), null);
    assert.equal(normaliserTitre(42), null);
  });

  test("des personnes : `null` = toute l'équipe, sinon des identifiants sans doublon", () => {
    assert.equal(lireParticipants(undefined, estUuid), undefined);
    assert.equal(lireParticipants(null, estUuid), null);
    assert.deepEqual(lireParticipants([ELLE, ELLE], estUuid), [ELLE]);
    assert.throws(() => lireParticipants(["pas-un-id"], estUuid));
    assert.throws(() => lireParticipants("tous", estUuid));
  });
});

describe("le projet est vérifié par le serveur, jamais cru sur parole", () => {
  const lire = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

  test("création et modification passent par `avecProjetVerifie`", () => {
    assert.match(lire("src/app/api/discussions/salons/route.ts"), /await avecProjetVerifie\(guard\.session\.tenantId, await lireCorps\(request\)\)/);
    assert.match(lire("src/app/api/discussions/salons/[id]/route.ts"), /await avecProjetVerifie\(guard\.session\.tenantId, await lireCorps\(request\)\)/);
    assert.match(lire("src/lib/discussions/projets.ts"), /\.find\(\(p\) => p\.id === valeur\)/);
  });

  test("l'écran dit que le Dirigeant voit tout", () => {
    assert.match(lire("src/components/discussions/formulaire-discussion.tsx"), /Le Dirigeant voit toutes les discussions de l&apos;entreprise\./);
  });
});
