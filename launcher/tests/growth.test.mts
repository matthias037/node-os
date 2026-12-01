import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { champsInconnus, piedDeMessage, rendre } from "@/lib/growth/fusion";
import { dansLaFenetre, dateEtapeSuivante, prochainCreneau } from "@/lib/growth/calendrier";
import { normaliserAudience, normaliserEtapes, normaliserRegles, SequenceInvalideError } from "@/lib/growth/validation";

/**
 * NØDE Growth Engine — les règles qui ne dépendent d'aucun réseau.
 *
 * ⚠️  Le calendrier compte : un message parti un dimanche à 3 h dit
 *     « automate » avant d'être lu. Les heures sont celles de Paris, quel que
 *     soit le fuseau du serveur — les tests fixent des instants UTC précis.
 */

const REGLES = { arretSiReponse: true, plafondJour: 30, fenetre: { debut: 9, fin: 18 }, joursOuvres: true };

describe("les champs de fusion", () => {
  test("remplace ce qui existe, efface ce qui manque", () => {
    assert.equal(rendre("Bonjour {{prenom}}, votre devis {{devis_numero}}", { prenom: "Claire", devis_numero: "Q-12" }), "Bonjour Claire, votre devis Q-12");
    assert.equal(rendre("Bonjour {{prenom}},", {}), "Bonjour,");
    assert.equal(rendre("{{ Entreprise }} — {{inconnu}}", { entreprise: "Atelier" }), "Atelier — ");
  });

  test("signale les champs qui n'existent pas pour l'audience", () => {
    assert.deepEqual(champsInconnus("{{prenom}} {{devis_montant}}", ["prenom", "nom"]), ["devis_montant"]);
  });

  test("⚠️  le pied dit qui écrit et comment ne plus recevoir", () => {
    const pied = piedDeMessage({ entreprise: "Atelier du Pont", adresse: "contact@pont.fr", lien: "https://x/y?j=1" });
    assert.ok(pied.includes("Atelier du Pont"));
    assert.ok(pied.includes("contact@pont.fr"));
    assert.ok(pied.includes("https://x/y?j=1"));
  });
});

describe("le calendrier — heure de Paris", () => {
  // Mardi 8 septembre 2026, 07:30 UTC = 09:30 à Paris (heure d'été).
  const mardiMatin = new Date("2026-09-08T07:30:00Z");
  // Vendredi 11 septembre 2026, 17:30 UTC = 19:30 à Paris.
  const vendrediSoir = new Date("2026-09-11T17:30:00Z");
  // Samedi 12 septembre 2026, 08:00 UTC = 10:00 à Paris.
  const samedi = new Date("2026-09-12T08:00:00Z");

  test("dans la fenêtre, un jour ouvré : tout de suite", () => {
    assert.equal(dansLaFenetre(mardiMatin, REGLES), true);
    assert.equal(prochainCreneau(mardiMatin, REGLES).toISOString(), mardiMatin.toISOString());
  });

  test("le vendredi soir, le prochain créneau est lundi 9 h de Paris", () => {
    assert.equal(dansLaFenetre(vendrediSoir, REGLES), false);
    // Lundi 14 septembre 2026, 09:00 Paris = 07:00 UTC.
    assert.equal(prochainCreneau(vendrediSoir, REGLES).toISOString(), "2026-09-14T07:00:00.000Z");
  });

  test("le samedi n'est pas un jour d'envoi, sauf si les week-ends sont permis", () => {
    assert.equal(dansLaFenetre(samedi, REGLES), false);
    assert.equal(dansLaFenetre(samedi, { ...REGLES, joursOuvres: false }), true);
  });

  test("l'étape suivante tombe N jours plus tard, à l'ouverture, un jour permis", () => {
    // Mardi + 3 jours = vendredi 11, 09:00 Paris = 07:00 UTC.
    assert.equal(dateEtapeSuivante(mardiMatin, 3, REGLES).toISOString(), "2026-09-11T07:00:00.000Z");
    // Mardi + 4 jours = samedi → lundi 14, 09:00 Paris.
    assert.equal(dateEtapeSuivante(mardiMatin, 4, REGLES).toISOString(), "2026-09-14T07:00:00.000Z");
  });

  test("le changement d'heure ne décale rien : 9 h de Paris reste 9 h", () => {
    // Vendredi 30 octobre 2026 à 18:30 UTC (19:30 Paris) ; l'heure d'hiver
    // commence le dimanche 25 octobre → lundi 2 novembre 09:00 Paris = 08:00 UTC.
    const veille = new Date("2026-10-30T18:30:00Z");
    assert.equal(prochainCreneau(veille, REGLES).toISOString(), "2026-11-02T08:00:00.000Z");
  });
});

describe("la validation d'une séquence", () => {
  test("un champ de fusion inconnu pour l'audience est refusé", () => {
    const audience = normaliserAudience({ type: "crm_pistes" });
    assert.throws(
      () => normaliserEtapes([{ objet: "Votre devis", corps: "Bonjour {{prenom}}, votre devis {{devis_numero}} attend." }], audience),
      SequenceInvalideError,
    );
  });

  test("la première étape part dès l'inscription, les autres au moins un jour après", () => {
    const audience = normaliserAudience({ type: "erp_devis", joursSansActivite: "7" });
    const etapes = normaliserEtapes(
      [
        { delaiJours: 9, objet: "Votre devis {{devis_numero}}", corps: "Bonjour {{prenom}}, avez-vous pu regarder notre devis ?" },
        { delaiJours: 0, objet: "Petit rappel", corps: "Bonjour {{prenom}}, je me permets de revenir vers vous." },
      ],
      audience,
    );
    assert.equal(etapes[0].delaiJours, 0);
    assert.equal(etapes[1].delaiJours, 1);
  });

  test("les règles sont bornées : plafond, fenêtre, jours ouvrés", () => {
    const r = normaliserRegles({ plafondJour: 5000, fenetre: { debut: 3, fin: 2 }, joursOuvres: "oui" });
    assert.equal(r.plafondJour, 100);
    assert.equal(r.fenetre.debut, 6);
    assert.ok(r.fenetre.fin > r.fenetre.debut);
    assert.equal(r.joursOuvres, true);
    assert.equal(normaliserRegles({ joursOuvres: false, arretSiReponse: false }).arretSiReponse, false);
  });

  test("une audience inconnue est refusée, une bonne est bornée", () => {
    assert.throws(() => normaliserAudience({ type: "liste_achetee" }), SequenceInvalideError);
    assert.equal(normaliserAudience({ type: "erp_clients_dormants", moisSansCommande: "999" }).moisSansCommande, 36);
  });
});
