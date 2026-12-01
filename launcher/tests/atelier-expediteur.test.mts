import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { choisirLaBoite } from "@/lib/atelier/expediteur";
import { outilParNom } from "@/lib/atelier/registre";
import "@/lib/atelier/outils";

/**
 * Depuis quelle boîte part un message.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Comparaison des modèles du 04/10/2026 : l'un d'eux a inventé l'adresse d'envoi
 * à chaque passage du scénario de prospection (« contact@atelier-durand.fr »,
 * « marie.durand@… »). En production, l'envoi l'aurait refusée — mais APRÈS
 * l'accord de la personne, devant une carte qui affichait cette adresse. La
 * règle est donc appliquée avant la carte, et c'est elle que ces cas fixent.
 */

const ACCUEIL = { id: "b1", adresse: "contact@atelier-durand.fr", libelle: "Accueil" };
const COMPTA = { id: "b2", adresse: "compta@atelier-durand.fr", libelle: "Comptabilité" };
/** Rien n'a été écrit ni lu : toute adresse est une invention du modèle. */
const jamaisVue = { connue: () => false };
/** La personne l'a écrite, ou un outil l'a rendue. */
const dejaVue = { connue: () => true };

describe("une seule boîte", () => {
  test("elle est prise, nommée ou non — quelle que soit la casse", () => {
    assert.deepEqual(choisirLaBoite(undefined, [ACCUEIL]), { boite: ACCUEIL });
    assert.deepEqual(choisirLaBoite("", [ACCUEIL]), { boite: ACCUEIL });
    assert.deepEqual(choisirLaBoite(" Contact@Atelier-Durand.fr ", [ACCUEIL]), { boite: ACCUEIL });
  });

  test("⚠️  une adresse INVENTÉE ne désignait personne : la seule boîte possible est prise", () => {
    assert.deepEqual(choisirLaBoite("marie.durand@atelier-durand.fr", [ACCUEIL], jamaisVue), { boite: ACCUEIL });
  });

  test("⚠️  une adresse que la personne a NOMMÉE n'est jamais remplacée : elle apprend qu'elle ne l'a pas", () => {
    const choix = choisirLaBoite("compta@atelier-durand.fr", [ACCUEIL], dejaVue);
    assert.ok("refus" in choix);
    assert.equal(choix.refus, "« compta@atelier-durand.fr » n'est pas une adresse depuis laquelle vous pouvez écrire. Adresses possibles : contact@atelier-durand.fr (Accueil).");
  });

  test("⚠️  à l'ENVOI, aucune indulgence : sans savoir d'où vient l'adresse, une inconnue est refusée", () => {
    const choix = choisirLaBoite("marie.durand@atelier-durand.fr", [ACCUEIL]);
    assert.ok("refus" in choix);
    assert.match(choix.refus, /n'est pas une adresse depuis laquelle vous pouvez écrire/);
  });
});

describe("plusieurs boîtes", () => {
  test("celle qui est nommée est prise", () => {
    assert.deepEqual(choisirLaBoite("compta@atelier-durand.fr", [ACCUEIL, COMPTA]), { boite: COMPTA });
  });

  test("⚠️  aucune de nommée : on DEMANDE, on ne prend pas la première", () => {
    const choix = choisirLaBoite("", [ACCUEIL, COMPTA], jamaisVue);
    assert.ok("refus" in choix);
    assert.equal(
      choix.refus,
      "Plusieurs adresses peuvent envoyer ce message : contact@atelier-durand.fr (Accueil), compta@atelier-durand.fr (Comptabilité). " +
        "Demandez à l'utilisateur laquelle utiliser, puis reprenez en renseignant « expediteur ».",
    );
    assert.notEqual(choix.definitif, true);
  });

  test("⚠️  une adresse inventée ne fait PAS choisir à la place de la personne", () => {
    const choix = choisirLaBoite("direction@atelier-durand.fr", [ACCUEIL, COMPTA], jamaisVue);
    assert.ok("refus" in choix);
    assert.match(choix.refus, /Adresses possibles : contact@atelier-durand\.fr \(Accueil\), compta@atelier-durand\.fr \(Comptabilité\)\. Demandez à l'utilisateur laquelle utiliser : ne choisissez pas pour lui\.$/);
  });
});

describe("aucune boîte", () => {
  test("rien ne peut partir, et insister ne sert à rien", () => {
    const choix = choisirLaBoite("contact@atelier-durand.fr", [], jamaisVue);
    assert.ok("refus" in choix);
    assert.match(choix.refus, /^Aucune boîte d'envoi n'est raccordée à votre compte/);
    assert.equal(choix.definitif, true);
  });
});

describe("les deux outils d'envoi", () => {
  test("l'envoi et l'envoi groupé choisissent leur boîte avant la carte", () => {
    for (const nom of ["envoyer_email", "ecrire_aux_contacts"]) {
      assert.equal(typeof outilParNom(nom)?.preparer, "function", nom);
    }
    // Un brouillon ne part de nulle part : il n'a rien à choisir.
    const brouillon = outilParNom("preparer_message");
    assert.ok(brouillon, "l'outil de brouillon existe");
    assert.equal(brouillon.preparer, undefined);
  });
});
