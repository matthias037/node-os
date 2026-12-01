import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { markdownEnTexte } from "@/lib/mail/texte";

/**
 * Un e-mail rédigé par l'atelier part en texte brut.
 *
 * Constaté sur un envoi réel : le modèle écrivait « **Objet** », des puces « - »
 * et des titres « ## », et tout arrivait tel quel dans la messagerie du client.
 * La consigne (`boucle.ts`, règle 15) l'interdit ; `markdownEnTexte` le garantit
 * dans l'outil `envoyer_email`, quoi que le modèle ait écrit.
 */

describe("le corps d'un e-mail, sans markdown", () => {
  test("gras, titres, puces, liens et code disparaissent, le texte reste", () => {
    const source = [
      "## Relance de facture",
      "",
      "Bonjour **Madame Martin**,",
      "",
      "Sauf erreur de notre part, la facture *FAC-2026-0042* reste à régler :",
      "- montant : 1 250,00 €",
      "- échéance : 30 août",
      "",
      "Vous pouvez la consulter ici : [votre espace](https://exemple.fr/factures).",
      "Cordialement,",
      "`Jean Dupont`",
    ].join("\n");

    const attendu = [
      "Relance de facture",
      "",
      "Bonjour Madame Martin,",
      "",
      "Sauf erreur de notre part, la facture FAC-2026-0042 reste à régler :",
      "– montant : 1 250,00 €",
      "– échéance : 30 août",
      "",
      "Vous pouvez la consulter ici : votre espace (https://exemple.fr/factures).",
      "Cordialement,",
      "Jean Dupont",
    ].join("\n");

    assert.equal(markdownEnTexte(source), attendu);
  });

  test("les tirets bas d'une adresse ou d'une URL sont laissés intacts", () => {
    const source = "Écrivez à prenom_nom@exemple.fr ou ouvrez https://exemple.fr/a_b_c.";
    assert.equal(markdownEnTexte(source), source);
  });

  test("une multiplication ou un astérisque isolé ne sont pas de la mise en forme", () => {
    assert.equal(markdownEnTexte("Soit 3 * 4 = 12, et l'article *."), "Soit 3 * 4 = 12, et l'article *.");
  });

  test("un texte déjà brut ressort inchangé", () => {
    const source = "Bonjour,\n\nVotre devis est prêt.\n\nCordialement,\nMarie";
    assert.equal(markdownEnTexte(source), source);
  });
});
