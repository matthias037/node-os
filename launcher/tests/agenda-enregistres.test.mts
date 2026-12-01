import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { enregistreEnElement, saisieValide, type RendezVousEnregistre } from "@/lib/agenda/enregistres";
import { lireAgenda, type Lire } from "@/lib/agenda/lecture";

/**
 * « Il faudrait quand même, le principal, que ça mette à jour le calendrier
 *  qu'il y a déjà sur NØDE OS. » — le propriétaire, 15/10/2026 ; puis « Les
 *  deux » : le calendrier de Projets ET l'agenda « NØDE OS » de Google/Outlook.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. ⚠️  LA SAISIE ARRIVE DU NAVIGATEUR. Un champ faux fait tout refuser, et
 *      un lien de visio n'entre que s'il est celui d'un service reconnu à son
 *      nom d'hôte exact : il partira dans l'agenda de la personne.
 *
 *   2. ⚠️  L'HEURE DE PARIS. « 10 h » est enregistré en heure murale ; l'agenda
 *      le reçoit en temps universel, changement d'heure compris.
 *
 *   3. ⚠️  UNE SOURCE DE PLUS, LUE AILLEURS QUE CHEZ FRAPPE : une panne de la
 *      base n'est pas un agenda vide — elle est relancée, et l'agenda garde sa
 *      copie (le principe de `lireAgenda`).
 */

const SAISIE = {
  titre: "  Visite de chantier   avec M. Leroy ",
  jour: "2026-10-16",
  dernierJour: null,
  debut: "10:00",
  fin: "11:30",
  lieu: "12 rue des Lilas, Bayeux",
  visio: null,
  note: "D'après l'e-mail « Visite » de Paul Leroy, reçu dans NØDE OS.",
  origine: "a1b2c3d4e5",
};

describe("la saisie, relue avant d'entrer en base", () => {
  test("un rendez-vous complet passe, nettoyé ; un champ de trop est ignoré", () => {
    assert.deepEqual(saisieValide({ ...SAISIE, tenantId: "un-autre", userId: "quelqu'un" }), {
      ...SAISIE,
      titre: "Visite de chantier avec M. Leroy",
    });
  });

  test("une journée, plusieurs jours", () => {
    assert.equal(saisieValide({ ...SAISIE, debut: null, fin: null })?.debut, null);
    const salon = saisieValide({ ...SAISIE, jour: "2026-11-02", dernierJour: "2026-11-05", debut: "", fin: "" });
    assert.deepEqual([salon?.jour, salon?.dernierJour, salon?.debut, salon?.fin], ["2026-11-02", "2026-11-05", null, null]);
  });

  test("ce qui fait tout refuser", () => {
    const refuses: Record<string, unknown>[] = [
      { ...SAISIE, titre: "   " },
      { ...SAISIE, titre: "x".repeat(201) },
      { ...SAISIE, jour: "2026-02-30" },
      { ...SAISIE, jour: "16/10/2026" },
      // Plusieurs jours : après le premier, deux semaines au plus, sans heure.
      { ...SAISIE, dernierJour: "2026-10-16", debut: null, fin: null },
      { ...SAISIE, dernierJour: "2026-10-31", debut: null, fin: null },
      { ...SAISIE, dernierJour: "2026-10-17" },
      { ...SAISIE, debut: "25:00" },
      { ...SAISIE, debut: "9h" },
      { ...SAISIE, fin: "10:00" },
      { ...SAISIE, fin: "09:00" },
      { ...SAISIE, debut: null, fin: "11:00" },
      { ...SAISIE, lieu: "l".repeat(201) },
      { ...SAISIE, note: "n".repeat(601) },
      { ...SAISIE, origine: "../../etc" },
      { ...SAISIE, origine: "a b" },
    ];
    for (const s of refuses) assert.equal(saisieValide(s), null, JSON.stringify(s).slice(0, 120));
    for (const brut of [null, "texte", 42, []]) assert.equal(saisieValide(brut), null);
  });

  test("⚠️  le lien de visio : un service reconnu, à son nom d'hôte exact — sinon tout est refusé", () => {
    assert.equal(saisieValide({ ...SAISIE, visio: "https://meet.google.com/abc-defg-hij" })?.visio, "https://meet.google.com/abc-defg-hij");
    for (const visio of [
      "https://meet.google.com.exemple.net/abc-defg-hij",
      "http://meet.google.com/abc-defg-hij",
      "https://exemple.net/reunion",
      "javascript:alert(1)",
    ]) {
      assert.equal(saisieValide({ ...SAISIE, visio }), null, visio);
    }
  });
});

const CONTEXTE = { domaine: "atelier.node-os.fr", lienDe: (chemin: string) => `https://atelier.node-os.fr${chemin}` };

const enregistre = (p: Partial<RendezVousEnregistre> = {}): RendezVousEnregistre => ({
  ...SAISIE,
  titre: "Visite de chantier avec M. Leroy",
  id: "0f6a2c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
  modifieLe: new Date("2026-10-15T07:30:00Z"),
  ...p,
});

describe("ce que l'agenda en reçoit", () => {
  test("à heure dite : en temps universel, la personne est prise, le lien mène au message", () => {
    const e = enregistreEnElement(enregistre(), CONTEXTE);
    assert.equal(e.uid, "rendez-vous-0f6a2c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b@atelier.node-os.fr");
    assert.ok(!e.jourEntier);
    assert.equal(e.debut.toISOString(), "2026-10-16T08:00:00.000Z");
    assert.equal(e.fin.toISOString(), "2026-10-16T09:30:00.000Z");
    assert.equal(e.occupe, true);
    assert.equal(e.categorie, "Rendez-vous");
    assert.equal(e.lien, "https://atelier.node-os.fr/mail?message=a1b2c3d4e5");
    assert.equal(
      e.detail,
      [
        "Lieu : 12 rue des Lilas, Bayeux",
        "D'après l'e-mail « Visite » de Paul Leroy, reçu dans NØDE OS.",
        "Ouvrir dans NØDE OS : https://atelier.node-os.fr/mail?message=a1b2c3d4e5",
      ].join("\n"),
    );
  });

  test("sans fin : une heure ; après le passage à l'heure d'hiver, toujours 10 h à Paris", () => {
    const e = enregistreEnElement(enregistre({ jour: "2026-10-26", fin: null }), CONTEXTE);
    assert.ok(!e.jourEntier);
    assert.equal(e.debut.toISOString(), "2026-10-26T09:00:00.000Z");
    assert.equal(e.fin.toISOString(), "2026-10-26T10:00:00.000Z");
  });

  test("une journée, plusieurs jours : ils ne bloquent pas l'agenda ; sans message, le lien mène au calendrier", () => {
    const salon = enregistreEnElement(
      enregistre({ jour: "2026-11-02", dernierJour: "2026-11-05", debut: null, fin: null, origine: null, lieu: "", note: "", visio: "https://meet.google.com/abc-defg-hij" }),
      CONTEXTE,
    );
    assert.ok(salon.jourEntier);
    assert.deepEqual([salon.premierJour, salon.dernierJour, salon.occupe], ["2026-11-02", "2026-11-05", false]);
    assert.equal(salon.lien, "https://atelier.node-os.fr/gantt?vue=semaine");
    assert.equal(salon.detail, "Visio : https://meet.google.com/abc-defg-hij\nOuvrir dans NØDE OS : https://atelier.node-os.fr/gantt?vue=semaine");
  });
});

describe("la source « Mes rendez-vous » dans la lecture de l'agenda", () => {
  const rienChezFrappe: Lire = async () => [];
  const base = { lire: rienChezFrappe, courriel: "moi@atelier.fr", contexte: CONTEXTE, aujourdhui: "2026-10-15" };

  test("demandée : lue dans la base, sur la même fenêtre que les autres (un mois avant, treize après)", async () => {
    const fenetres: string[][] = [];
    const r = await lireAgenda({
      ...base,
      sources: ["rendezvous"],
      enregistres: async (du, au) => {
        fenetres.push([du, au]);
        return [enregistreEnElement(enregistre(), CONTEXTE)];
      },
    });
    assert.deepEqual(fenetres, [["2026-09-14", "2027-11-19"]]);
    assert.equal(r.elements.length, 1);
    assert.deepEqual(r.ecartees, []);
  });

  test("non demandée : la base n'est pas lue", async () => {
    let lue = false;
    await lireAgenda({ ...base, sources: ["relances"], enregistres: async () => ((lue = true), []) });
    assert.equal(lue, false);
  });

  test("⚠️  une panne de la base est RELANCÉE — l'agenda garde sa copie, il ne se vide pas", async () => {
    await assert.rejects(
      lireAgenda({ ...base, sources: ["rendezvous", "relances"], enregistres: async () => Promise.reject(new Error("base injoignable")) }),
      /base injoignable/,
    );
  });

  test("sans lecteur (un appelant qui ne la connaît pas), la source ne rend rien, sans erreur", async () => {
    const r = await lireAgenda({ ...base, sources: ["rendezvous"] });
    assert.deepEqual(r.elements, []);
  });
});
