import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { HORIZON_NOUVEAU_JOURS, estNouveau, type ALire } from "@/lib/mail/lecture-calcul";

/**
 * « On ne voit pas quand un mail a déjà été ouvert et est nouveau. » — le
 * propriétaire, 20/10/2026.
 *
 * Ce que ces tests protègent : la ligne en gras dit « pas encore ouvert PAR
 * VOUS », et rien d'autre. Ni une boîte découverte aujourd'hui en 854 non lus,
 * ni un message envoyé par soi-même, ni un décalage de deux heures l'été.
 */

// 20/10/2026 à 12:00 heure de Paris (UTC+2 en octobre, jusqu'au 25).
const MAINTENANT = Date.UTC(2026, 9, 20, 10, 0, 0);
// La boîte découverte le 20/10 à 9:00 de Paris.
const DECOUVERTE = new Date(Date.UTC(2026, 9, 20, 7, 0, 0));

const recu = (entreLe: string | null, p: Partial<ALire> = {}): ALire => ({ recu: true, entreLe, boite: "contact", ...p });

describe("un message est nouveau", () => {
  test("reçu après la découverte, pas encore ouvert", () => {
    assert.equal(estNouveau(recu("2026-10-20 11:30:00.123456"), undefined, DECOUVERTE, MAINTENANT), true);
  });

  test("ouvert : il ne l'est plus", () => {
    assert.equal(estNouveau(recu("2026-10-20 11:30:00"), true, DECOUVERTE, MAINTENANT), false);
  });

  test("remis en non lu : il l'est, même plus ancien que la découverte", () => {
    assert.equal(estNouveau(recu("2025-12-01 08:00:00"), false, DECOUVERTE, MAINTENANT), true);
  });
});

describe("un message n'est pas nouveau", () => {
  test("arrivé avant la découverte de la boîte : pas de « 854 non lus »", () => {
    assert.equal(estNouveau(recu("2026-10-19 17:00:00"), undefined, DECOUVERTE, MAINTENANT), false);
  });

  test("sans repère de découverte", () => {
    assert.equal(estNouveau(recu("2026-10-20 11:30:00"), undefined, undefined, MAINTENANT), false);
  });

  test("un message envoyé", () => {
    assert.equal(estNouveau(recu("2026-10-20 11:30:00", { recu: false }), undefined, DECOUVERTE, MAINTENANT), false);
  });

  test("sans heure d'entrée, ou une heure illisible", () => {
    assert.equal(estNouveau(recu(null), undefined, DECOUVERTE, MAINTENANT), false);
    assert.equal(estNouveau(recu("hier"), undefined, DECOUVERTE, MAINTENANT), false);
  });

  test("au-delà de l'horizon : sa ligne se purge, il ne doit pas redevenir nouveau", () => {
    const ancien = new Date(Date.UTC(2024, 0, 1));
    assert.equal(HORIZON_NOUVEAU_JOURS <= 365, true);
    assert.equal(estNouveau(recu("2025-06-01 08:00:00"), undefined, ancien, MAINTENANT), false);
    assert.equal(estNouveau(recu("2026-06-01 08:00:00"), undefined, ancien, MAINTENANT), true);
  });
});

describe("le fuseau : l'heure de Frappe est l'heure murale de Paris", () => {
  test("arrivé à 9:30 de Paris, découverte à 9:00 de Paris (7:00 UTC) : nouveau", () => {
    // Comparé comme une heure UTC, 09:30 passerait AVANT 09:00 + 2 h : jamais nouveau.
    assert.equal(estNouveau(recu("2026-10-20 09:30:00"), undefined, DECOUVERTE, MAINTENANT), true);
  });

  test("arrivé à 8:30 de Paris : avant la découverte", () => {
    assert.equal(estNouveau(recu("2026-10-20 08:30:00"), undefined, DECOUVERTE, MAINTENANT), false);
  });
});

describe("la migration 094", () => {
  const sql = readFileSync(new URL("../migrations/094_mail_lectures.up.sql", import.meta.url), "utf8");

  test("par personne, isolée par entreprise, sans DELETE pour l'application", () => {
    assert.match(sql, /PRIMARY KEY \(tenant_id, user_id, message_id\)/);
    assert.match(sql, /FORCE ROW LEVEL SECURITY/);
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON mail_lectures TO nodeos_app;/);
    assert.doesNotMatch(sql, /GRANT[^;]*DELETE[^;]*mail_lectures/);
  });

  test("l'exploitant ne lit pas quel message a été ouvert", () => {
    assert.match(sql, /REVOKE ALL ON mail_lectures FROM nodeos_admin;/);
    assert.match(sql, /GRANT SELECT \(tenant_id, le\) ON mail_lectures TO nodeos_admin;/);
  });

  test("la découverte des repères existants part du dernier passage", () => {
    assert.match(sql, /UPDATE mail_vus SET decouverte_le = vu_le WHERE decouverte_le IS NULL;/);
  });

  test("le remplissage passe la RLS forcée, puis la remet", () => {
    // Sans cela, l'UPDATE ne voit aucune ligne et le NOT NULL échoue sur toute
    // base qui a déjà des repères — vu sur une vraie base le 20/10/2026.
    const leve = sql.indexOf("ALTER TABLE mail_vus NO FORCE ROW LEVEL SECURITY;");
    const remplit = sql.indexOf("UPDATE mail_vus SET decouverte_le");
    const remet = sql.indexOf("ALTER TABLE mail_vus FORCE ROW LEVEL SECURITY;");
    const exige = sql.indexOf("ALTER COLUMN decouverte_le SET NOT NULL");
    assert.ok(leve >= 0 && leve < remplit && remplit < remet && remet < exige);
  });
});
