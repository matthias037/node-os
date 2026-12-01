import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { sourcesCitees, verifierCitations } from "@/lib/marketseek/citations";
import { adresseLisible, texteDeHtml } from "@/lib/marketseek/lecture";
import { pertinent, souches } from "@/lib/marketseek/pertinence";
import { extraireJson } from "@/lib/marketseek/json";
import { ETAPES_TOTAL, SECTIONS_ETUDE, libelleEtape } from "@/config/marketseek";

/**
 * NØDE MarketSeek — les contrôles qui ne dépendent d'aucun réseau.
 *
 * ⚠️  Le test qui compte est celui des citations : c'est le SEUL contrôle
 *     anti-invention sur un texte libre. Une référence hors des sources
 *     transmises donnerait à un chiffre inventé l'apparence d'une preuve.
 */

describe("verifierCitations", () => {
  test("garde les références qui existent, retire les autres", () => {
    assert.equal(
      verifierCitations("Le marché pèse 3 Md€ [2], en hausse [7] de 4 % [3].", 1, 5),
      "Le marché pèse 3 Md€ [2], en hausse de 4 % [3].",
    );
  });

  test("les sources d'une section sont numérotées à partir de celles des précédentes", () => {
    // La deuxième section reçoit [9]…[16] : [3] appartient à la première.
    assert.equal(verifierCitations("A [3] B [9] C [16] D [17]", 9, 16), "A B [9] C [16] D");
  });

  test("« [1, 11] » et « [1-3] » deviennent des références séparées, chacune vérifiée", () => {
    assert.equal(verifierCitations("prix bas [1, 11]", 1, 12), "prix bas [1][11]");
    assert.equal(verifierCitations("prix bas [1; 14]", 1, 12), "prix bas [1]");
    assert.equal(verifierCitations("selon [2-4]", 1, 12), "selon [2][3][4]");
  });

  test("⚠️  une NOTE entre crochets n'est pas une référence : elle sort des crochets", () => {
    // Relevé sur la première étude de recette : un chiffre inventé, « justifié »
    // par une note qui ressemblait à une référence.
    assert.equal(
      verifierCitations(
        "Caen concentre 12 % de la population[Non trouvé dans les sources consultées, mais logique sectorielle].",
        1,
        13,
      ),
      "Caen concentre 12 % de la population(Non trouvé dans les sources consultées, mais logique sectorielle).",
    );
  });

  test("le style « lien de référence » Markdown est ramené à une référence", () => {
    assert.equal(verifierCitations("ex : [Kôhm][10], [Menuiland][12]", 9, 13), "ex : Kôhm [10], Menuiland [12]");
    assert.equal(verifierCitations("voir [le guide](https://exemple.fr/guide) [8]", 1, 8), "voir le guide [8]");
  });

  test("ne touche pas au texte sans crochet", () => {
    const t = "Aucun chiffre ici ; rien à retirer : la phrase reste telle quelle.";
    assert.equal(verifierCitations(t, 1, 3), t);
  });
});

describe("sourcesCitees", () => {
  test("compte les sources distinctes réellement citées", () => {
    assert.deepEqual([...sourcesCitees("a [2] b [2] c [9][3]")].sort(), [2, 3, 9]);
    assert.equal(sourcesCitees("rien").size, 0);
  });
});

describe("adresseLisible — la garde contre les adresses internes", () => {
  test("accepte un domaine public en HTTPS ou HTTP", () => {
    assert.ok(adresseLisible("https://www.insee.fr/fr/statistiques"));
    assert.ok(adresseLisible("http://exemple.fr/page"));
  });

  test("refuse les adresses privées, locales et réservées", () => {
    for (const u of [
      "http://localhost:3000/",
      "http://127.0.0.1/",
      "http://10.0.0.5/admin",
      "http://192.168.1.10/",
      "http://172.16.4.2/",
      "http://169.254.169.254/latest/meta-data", // métadonnées cloud
      "http://[::1]/",
      "http://launcher:3000/api/internal/autopilot", // nom de conteneur
      "http://node-os-postgres/",
      "ftp://exemple.fr/",
      "https://user:pass@exemple.fr/",
    ]) {
      assert.equal(adresseLisible(u), null, `« ${u} » aurait dû être refusée`);
    }
  });
});

describe("texteDeHtml", () => {
  test("retire scripts, styles, menus, et garde les paragraphes", () => {
    const html = `<html><head><style>p{color:red}</style><script>alert(1)</script></head>
      <body><nav>Accueil · Contact</nav><h1>Le marché des fenêtres</h1>
      <p>Il pèse <b>3&nbsp;Md&euro;</b> en 2024.</p><footer>Mentions</footer></body></html>`;
    const t = texteDeHtml(html);
    assert.ok(t.includes("Le marché des fenêtres"));
    assert.ok(t.includes("Il pèse 3 Md€ en 2024."));
    assert.ok(!t.includes("alert"));
    assert.ok(!t.includes("Accueil · Contact"));
    assert.ok(!t.includes("Mentions"));
  });
});

describe("pertinence — un résultat parle-t-il du sujet ?", () => {
  const criteres = {
    fortes: souches("Fenêtres aluminium sur mesure pour les particuliers"),
    faibles: souches("Normandie Caen acteurs fenêtres aluminium sur mesure Caen 2026"),
  };

  test("les souches ignorent accents, mots vides et années", () => {
    assert.deepEqual(souches("Fenêtres aluminium sur mesure pour les particuliers 2026"), ["fenet", "alumi"]);
  });

  test("⚠️  relevé sur la deuxième étude de recette : les hors-sujet tombent", () => {
    for (const r of [
      { title: "Les meilleurs acteurs - Liste de 437 personnalités - SensCritique", snippet: "Liste des meilleurs acteurs de cinéma", url: "https://www.senscritique.com/liste/les_meilleurs_acteurs/924862" },
      { title: "ADIDAS ZX | ZAPATILLAS PARA MUJER Y HOMBRE", snippet: "Compra zapatillas ZX", url: "https://www.adidas.es/zx" },
      { title: "PROFIL | AGENCE D'ACCUEIL HÔTES ET HÔTESSES", snippet: "Agence d'hôtesses à Paris", url: "https://www.profil.fr/fr" },
      { title: "Accueil − Insee", snippet: "Institut national de la statistique", url: "https://www.insee.fr/fr/accueil" },
    ]) {
      assert.equal(pertinent(r, criteres), false, `« ${r.title} » aurait dû tomber`);
    }
  });

  test("les pages du sujet passent, même sans le mot exact", () => {
    assert.ok(pertinent({ title: "Marché de la fenêtre en France : bilan 2024", snippet: "9 millions de fenêtres vendues", url: "https://www.elcia.com/ressources/" }, criteres));
    assert.ok(pertinent({ title: "PVC, aluminium ou bois : quel matériau choisir", snippet: "Comparatif pour vos menuiseries", url: "https://www.atelier-caen.example/" }, criteres));
    // Deux souches faibles suffisent : Caen + acteurs, sans « fenêtre ».
    assert.ok(pertinent({ title: "Les acteurs de la menuiserie à Caen", snippet: "Annuaire des entreprises", url: "https://exemple.fr/" }, criteres));
  });
});

describe("extraireJson — réparer ce qui se répare", () => {
  test("lit un objet propre, avec ou sans clôture ```json", () => {
    assert.deepEqual(extraireJson('{"a":1}'), { a: 1 });
    assert.deepEqual(extraireJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(extraireJson('Voici :\n{"a":1}\nVoilà.'), { a: 1 });
  });

  test("un retour à la ligne brut dans une chaîne", () => {
    assert.deepEqual(extraireJson('{"contenu":"ligne 1\nligne 2","n":2}'), { contenu: "ligne 1\nligne 2", n: 2 });
  });

  test("⚠️  un guillemet non échappé dans une chaîne — la faute qui a fait tomber l'étude 2", () => {
    assert.deepEqual(extraireJson('{"contenu":"le segment "premium" progresse","fiabilite":"haute"}'), {
      contenu: 'le segment "premium" progresse',
      fiabilite: "haute",
    });
  });

  test("rend null quand rien ne se répare", () => {
    assert.equal(extraireJson("pas de JSON ici"), null);
    assert.equal(extraireJson('{"contenu":"tronqu'), null);
  });
});

describe("les étapes", () => {
  test("le plan, une par section, la synthèse", () => {
    assert.equal(ETAPES_TOTAL, SECTIONS_ETUDE.length + 2);
    assert.equal(libelleEtape(0), "Plan de recherche");
    assert.equal(libelleEtape(1), SECTIONS_ETUDE[0].titre);
    assert.equal(libelleEtape(ETAPES_TOTAL - 1), "Synthèse et recommandations");
  });
});
