import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { segmentsDeNote, texteDeNote } from "@/lib/texte-note";

/**
 * Les notes de la fiche (30/09/2026) : le contenu d'une `FCRM Note` est du HTML
 * côté Frappe, et la fiche l'affichait en clair — balises, « D&#x27;EMPLOI » —
 * en perdant les retours à la ligne des notes tapées dans NØDE OS.
 */
describe("le texte d'une note", () => {
  test("une note tapée garde ses retours à la ligne", () => {
    assert.deepEqual(segmentsDeNote("Appelé le 30/09.\nRappeler lundi."), [
      { type: "texte", valeur: "Appelé le 30/09.\nRappeler lundi." },
    ]);
  });

  test("le HTML d'une note devient du texte lisible, ligne par ligne", () => {
    const html =
      "<p><strong>Métier :</strong> Menuiserie</p><p><strong>Adresse :</strong> ZONE D&#x27;EMPLOI 14360 TROUVILLE</p>";
    assert.equal(texteDeNote(html), "Métier : Menuiserie\nAdresse : ZONE D'EMPLOI 14360 TROUVILLE");
  });

  test("les liens restent cliquables, à leur place", () => {
    const html =
      '<p><a href="https://annuaire-entreprises.data.gouv.fr/entreprise/309687739">Fiche officielle</a> · <a href="https://www.google.com/maps/search/?api=1&amp;query=KAP">Google Maps</a></p>';
    assert.deepEqual(segmentsDeNote(html), [
      { type: "lien", href: "https://annuaire-entreprises.data.gouv.fr/entreprise/309687739", texte: "Fiche officielle" },
      { type: "texte", valeur: " · " },
      { type: "lien", href: "https://www.google.com/maps/search/?api=1&query=KAP", texte: "Google Maps" },
    ]);
  });

  test("une adresse web écrite en clair devient un lien", () => {
    const s = segmentsDeNote("Fiche : https://annuaire-entreprises.data.gouv.fr/entreprise/1.");
    assert.deepEqual(s, [
      { type: "texte", valeur: "Fiche : " },
      { type: "lien", href: "https://annuaire-entreprises.data.gouv.fr/entreprise/1", texte: "https://annuaire-entreprises.data.gouv.fr/entreprise/1" },
      { type: "texte", valeur: "." },
    ]);
  });

  test("⚠️  rien d'actif ne passe : balises hostiles retirées, liens javascript: réduits à leur texte", () => {
    const s = segmentsDeNote('<p>Bonjour<img src=x onerror="alert(1)"></p><p><a href="javascript:alert(1)">Cliquer</a></p>');
    assert.ok(s.every((x) => x.type === "texte"), JSON.stringify(s));
    assert.equal(texteDeNote('<p>Bonjour<img src=x onerror="alert(1)"></p><p><a href="javascript:alert(1)">Cliquer</a></p>'), "Bonjour\nCliquer");
  });

  test("un texte qui n'est que des chiffres n'est pas pris pour un lien", () => {
    const s = segmentsDeNote('<p><a href="https://a.fr/x">Lien</a></p><p>2024</p>');
    assert.deepEqual(s, [
      { type: "lien", href: "https://a.fr/x", texte: "Lien" },
      { type: "texte", valeur: "\n2024" },
    ]);
  });

  test("les listes et les sauts de ligne HTML sont gardés", () => {
    assert.equal(texteDeNote("<ul><li>Devis</li><li>Relance</li></ul>Fin<br>Suite"), "• Devis\n• Relance\nFin\nSuite");
  });
});
