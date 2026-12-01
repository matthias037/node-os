import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  BLOCS_MAX, COLONNES, LIGNES_IMPORT_MAX, MODELES, RANGEES_MAX,
  adresseDIntegration, adresseIntegrable, deplacer, dispositionDOrigine, normaliserDisposition,
} from "@/lib/tableau/disposition";
import { derniersMois, nombreDeTexte, parCategorie, parMois } from "@/lib/tableau/series-calcul";
import { enTableau, lireCsv } from "@/lib/tableau/import";

/**
 * Le tableau de bord composé par chacun (26/10/2026). Ce qui compte : tout ce
 * qui arrive de l'écran est filtré avant d'être gardé, les modèles sont des
 * dispositions valides, et un fichier importé se lit comme un tableur français.
 */

describe("la disposition", () => {
  test("⚠️  ce qui arrive du navigateur est filtré : type inconnu, tailles, adresses, volume", () => {
    const d = normaliserDisposition({
      blocs: [
        { id: "a", type: "indicateur", cle: "erp-impayes", l: 9, h: -2 },
        { id: "b", type: "inconnu" },
        { id: "c", type: "integration", url: "javascript:alert(1)" },
        { id: "d", type: "integration", url: "http://exemple.fr" },
        { id: "e", type: "integration", url: "https://docs.google.com/spreadsheets/d/x/edit", titre: "Ventes" },
        { id: "a", type: "note", texte: "x".repeat(9000), couleur: "violet" },
        { id: "f", type: "graphique", serie: "inexistante", forme: "camembert" },
      ],
    });
    assert.deepEqual(d.blocs.map((b) => b.type), ["indicateur", "integration", "note", "graphique"]);
    assert.equal(d.blocs[0].l, COLONNES);
    assert.equal(d.blocs[0].h, 1);
    const note = d.blocs[2] as { texte: string; couleur: string; id: string };
    assert.equal(note.texte.length, 4000);
    assert.equal(note.couleur, "jaune");
    assert.notEqual(note.id, "a", "deux blocs ne partagent jamais un identifiant");
    const g = d.blocs[3] as { serie: string; forme: string };
    assert.deepEqual([g.serie, g.forme], ["ca_mois", "barres"]);
    assert.equal(normaliserDisposition({ blocs: Array.from({ length: 90 }, (_, i) => ({ id: `n${i}`, type: "activite" })) }).blocs.length, BLOCS_MAX);
  });

  test("un tableau importé est borné", () => {
    const d = normaliserDisposition({
      blocs: [{ type: "tableau", colonnes: ["Mois", "Ventes"], lignes: Array.from({ length: 900 }, () => ["janv.", "1 200"]), colY: 7 }],
    });
    const t = d.blocs[0] as { lignes: string[][]; colY: number };
    assert.equal(t.lignes.length, LIGNES_IMPORT_MAX);
    assert.equal(t.colY, 1);
  });

  test("les modèles sont des dispositions valides, dans les bornes", () => {
    assert.ok(MODELES.length >= 4);
    for (const m of MODELES) {
      const blocs = m.blocs();
      assert.equal(normaliserDisposition({ blocs }).blocs.length, blocs.length, m.cle);
      for (const b of blocs) assert.ok(b.l >= 1 && b.l <= COLONNES && b.h >= 1 && b.h <= RANGEES_MAX, `${m.cle} ${b.type}`);
      assert.equal(new Set(blocs.map((b) => b.id)).size, blocs.length, `${m.cle} : identifiants uniques`);
    }
  });

  test("la disposition d'origine reprend l'écran d'avant : les groupes, puis activité, crédits, consommation", () => {
    const d = dispositionDOrigine(["CRM", "Gestion"]);
    assert.deepEqual(d.blocs.map((b) => b.type), ["groupe", "groupe", "activite", "credits", "consommation"]);
  });

  test("déplacer un bloc", () => {
    assert.deepEqual(deplacer(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
    assert.deepEqual(deplacer(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
    assert.deepEqual(deplacer(["a", "b"], 5, 0), ["a", "b"]);
  });

  test("intégrer : https seulement, et les adresses de partage connues deviennent intégrables", () => {
    assert.equal(adresseIntegrable("ftp://x.fr"), null);
    assert.equal(adresseIntegrable("https://localhost/x"), null);
    assert.equal(adresseDIntegration("https://www.youtube.com/watch?v=abc123"), "https://www.youtube-nocookie.com/embed/abc123");
    assert.equal(adresseDIntegration("https://docs.google.com/spreadsheets/d/XYZ/edit"), "https://docs.google.com/spreadsheets/d/XYZ/preview");
  });
});

describe("les séries des graphiques", () => {
  test("douze mois, du plus ancien au plus récent, à l'heure de Paris", () => {
    const m = derniersMois(12, new Date("2026-01-10T12:00:00Z"));
    assert.equal(m.length, 12);
    assert.equal(m[0], "2025-02");
    assert.equal(m[11], "2026-01");
    // Le 31 décembre à 23 h 30 à Paris, on est déjà en janvier.
    assert.equal(derniersMois(1, new Date("2025-12-31T23:30:00Z"))[0], "2026-01");
  });

  test("un mois sans ligne vaut zéro, et il est montré", () => {
    const p = parMois([{ d: "2026-10-03", v: 100 }, { d: "2026-10-20", v: 50 }, { d: "2025-01-01", v: 999 }], (x) => x.d, (x) => x.v, ["2026-09", "2026-10"]);
    assert.deepEqual(p.map((x) => x.valeur), [0, 150]);
  });

  test("par catégorie, la plus grosse d'abord", () => {
    assert.deepEqual(parCategorie([{ s: "A", v: 1 }, { s: "B", v: 5 }, { s: "A", v: 2 }], (x) => x.s, (x) => x.v).map((x) => x.libelle), ["B", "A"]);
  });

  test("un nombre de tableur français se lit", () => {
    assert.equal(nombreDeTexte("1 234,50 €"), 1234.5);
    assert.equal(nombreDeTexte("12%"), 12);
    assert.equal(nombreDeTexte("1,234.5"), 1234.5);
    assert.equal(nombreDeTexte("janvier"), null);
  });
});

describe("l'import d'un fichier", () => {
  test("un CSV français : point-virgule, guillemets, retours Windows", () => {
    const l = lireCsv('﻿Client;Montant\r\n"Dupont; et fils";"1 200,00"\r\n"Il dit ""oui""";300\r\n');
    assert.deepEqual(l, [["Client", "Montant"], ["Dupont; et fils", "1 200,00"], ['Il dit "oui"', "300"]]);
  });

  test("la première ligne donne les colonnes, une colonne sans nom en reçoit un", () => {
    const t = enTableau([["Mois", ""], ["janv.", "12"]]);
    assert.deepEqual(t?.colonnes, ["Mois", "Colonne 2"]);
    assert.deepEqual(t?.lignes, [["janv.", "12"]]);
    assert.equal(enTableau([]), null);
  });
});
