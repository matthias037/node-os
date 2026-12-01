import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOGICIELS } from "@/config/vitrine";
import { CLES_EXTRAITS, CLES_ICONES, PAGES_LOGICIELS, type PageLogiciel } from "@/config/pages-logiciels";

/**
 * Les pages de vente de chaque logiciel (16/10/2026).
 *
 * Elles vendent : c'est précisément pour cela qu'elles sont tenues aux règles
 * de la vitrine (`docs/brief-vitrine.md` § 0) — rien qui ne soit en production
 * et ouvert à tous, ni « agréé » ni « certifié » pour NØDE OS, jamais la paie,
 * aucun superlatif, et les nombres de logiciels comptés.
 *
 * Depuis le 25/11/2026, NØDE OS ne se vend plus en ligne : il s'installe chez
 * le client, sur devis, après une démonstration gratuite. Aucune fiche ne cite
 * donc un forfait, un prix de NØDE OS, un essai ni une inscription.
 */

const ids = LOGICIELS.map((l) => l.id);
const entrees = Object.entries(PAGES_LOGICIELS) as Array<[string, PageLogiciel]>;

function texteDe(p: PageLogiciel): string {
  return [
    p.promesse,
    ...p.pastilles,
    ...p.problemes.flatMap((x) => [x.avant, x.apres]),
    ...p.fonctions.flatMap((f) => [f.titre, f.texte]),
    ...p.vitrines.flatMap((v) => [v.titre, v.texte, ...v.points]),
    ...p.journee.flatMap((m) => [m.moment, m.titre, m.texte]),
    ...p.liens.map((l) => l.texte),
    ...p.questions.flatMap((q) => [q.q, q.r]),
    ...p.limites,
  ].join("\n");
}

describe("les pages de vente des logiciels", () => {
  test("chaque logiciel présenté a sa page, et chaque page un logiciel", () => {
    assert.deepEqual(Object.keys(PAGES_LOGICIELS).sort(), [...ids].sort());
  });

  test("les écrans montrés existent, et un logiciel n'en montre pas plus de trois en tête", () => {
    for (const [id, p] of entrees) {
      assert.ok(p.ecrans.length >= 1 && p.ecrans.length <= 3, `${id} : de un à trois écrans en tête`);
      for (const e of [...p.ecrans, ...p.vitrines.map((v) => v.ecran)]) {
        assert.ok((CLES_EXTRAITS as readonly string[]).includes(e), `${id} : écran inconnu « ${e} »`);
      }
      for (const f of p.fonctions) assert.ok((CLES_ICONES as readonly string[]).includes(f.icone), `${id} : icône inconnue`);
    }
  });

  test("la forme : trois agacements, des fonctions en nombre lisible, des blocs courts", () => {
    for (const [id, p] of entrees) {
      assert.equal(p.problemes.length, 3, `${id} : trois agacements, pour une rangée égale`);
      assert.ok(p.fonctions.length >= 6 && p.fonctions.length <= 12, `${id} : de six à douze fonctions`);
      assert.equal(new Set(p.fonctions.map((f) => f.titre)).size, p.fonctions.length, `${id} : deux fonctions du même nom`);
      assert.ok(p.vitrines.length >= 1 && p.vitrines.length <= 4, `${id} : de une à quatre fonctions phares`);
      assert.ok(p.journee.length >= 3 && p.journee.length <= 5, `${id} : de trois à cinq moments`);
      assert.ok(p.pastilles.length >= 3 && p.pastilles.length <= 4, `${id} : trois ou quatre pastilles`);
      assert.ok(p.questions.length >= 2, `${id} : au moins deux questions`);
      assert.ok(p.limites.length >= 1, `${id} : ce qu'il ne fait pas doit être dit`);
      for (const f of p.fonctions) assert.ok(f.texte.length <= 140, `${id} : « ${f.titre} » — une phrase, pas un paragraphe`);
      for (const v of p.vitrines) assert.ok(v.points.length <= 3, `${id} : trois points au plus`);
    }
  });

  test("ce qui relie un logiciel aux autres mène à un logiciel présenté, jamais à lui-même", () => {
    for (const [id, p] of entrees) {
      assert.ok(p.liens.length >= 2, `${id} : au moins deux liens`);
      for (const l of p.liens) {
        assert.ok(ids.includes(l.vers), `${id} : lien vers « ${l.vers} », absent de la vitrine`);
        assert.notEqual(l.vers, id, `${id} : lien vers lui-même`);
      }
    }
  });

  test("ni agréé ni certifié pour NØDE OS, jamais la paie, aucun superlatif", () => {
    for (const [id, p] of entrees) {
      // « plateforme agréée » se dit de SUPER PDP, et de lui seul.
      const texte = texteDe(p).replace(/plateformes? agréées?/g, "");
      assert.ok(!/agréée?s?|certifiée?s?/i.test(texte), `${id} : « agréé » ou « certifié »`);
      assert.ok(!/bulletin/i.test(texte), `${id} : la paie ne figure jamais en vitrine`);
      assert.ok(!/\bmeilleur|n° ?1\b|leader|révolution|incroyable|ultime|le plus puissant/i.test(texte), `${id} : superlatif`);
      assert.ok(!/\b(onze|11) logiciels\b/i.test(texte), `${id} : le nombre de logiciels se compte`);
    }
  });

  test("rien de ce qui est fermé aux clients n'est vendu", () => {
    for (const [id, p] of entrees) {
      const texte = texteDe(p);
      // Fermés le 16/10/2026 (réglages `…_ESPACES` ou pas encore livrés).
      assert.ok(!/Ajouter à l'agenda/.test(texte), `${id} : « Ajouter à l'agenda » est fermé aux clients`);
      assert.ok(!/tableau de bord d'un marché|explique (chaque|les) marchés?/i.test(texte), `${id} : le tableau d'un marché est fermé`);
      assert.ok(!/Documents d'entreprise|vos documents déposés/i.test(texte), `${id} : « Documents d'entreprise » n'est pas livré`);
      assert.ok(!/visite guidée/i.test(texte), `${id} : les visites guidées dépendent d'un réglage`);
      assert.ok(!/Google Drive|OneDrive|Dropbox/.test(texte), `${id} : le rangement des documents est fermé`);
    }
  });

  test("la conversation ne se vante pas de lire les données de l'entreprise", () => {
    const p = PAGES_LOGICIELS.conversation;
    assert.ok(!/lit vos (documents|devis|dossiers)/i.test(p.promesse + p.fonctions.map((f) => f.texte).join(" ")));
    const conversation = LOGICIELS.find((l) => l.id === "conversation")!;
    assert.ok(!/document/i.test(conversation.accroche + conversation.detail + conversation.points.join(" ")));
  });

  test("aucune fiche ne cite un forfait, un prix de NØDE OS, un essai ni une inscription", () => {
    for (const [id, p] of entrees) {
      const texte = texteDe(p);
      assert.ok(!/forfait/i.test(texte), `${id} : un forfait est cité`);
      assert.ok(!/\bEssentiel\b|\bStarter\b|Pro Business|\bEnterprise\b/.test(texte), `${id} : un nom de forfait est cité`);
      // Un montant, pas le mot : « les devises autres que l'euro » (ERP) reste vrai.
      assert.ok(!/€|\d\s?euros?\b/i.test(texte), `${id} : un prix est écrit`);
      // « une fois par mois » (une alerte) et « par abonnement » (un agenda) restent permis.
      assert.ok(!/mensuel|(crédits?|utilisateurs?|personnes?|entreprise) par mois|crédits chaque mois/i.test(texte), `${id} : un prix ou un quota au mois`);
      assert.ok(!/(l'|votre |son |d')abonnement|recharges? s'ach/i.test(texte), `${id} : l'abonnement à NØDE OS n'existe plus`);
      assert.ok(!/essai gratuit|essayer gratuitement|période d'essai|premier mois/i.test(texte), `${id} : un essai en ligne est promis`);
      // « Désinscription » (Growth) n'est pas une inscription.
      assert.ok(!/(?<![a-zà-ÿ])inscri(ption|re|vez)|créer (votre|mon|un) (espace|compte)|\/register/i.test(texte), `${id} : une inscription est proposée`);
      assert.ok(!/sans installation|rien à installer|hébergée?s?\b|\bcloud\b|en mode SaaS/i.test(texte), `${id} : un service en ligne est promis`);
    }
  });

  test("la mise en place est dite au moins une fois : chez vous, sur devis, après une démonstration", () => {
    const tout = entrees.map(([, p]) => texteDe(p)).join("\n");
    assert.match(tout, /s'installe chez vous/);
    assert.match(tout, /sur devis/);
    assert.match(tout, /démonstration gratuite/);
  });

  test("les deux pages ne montrent ni prix ni inscription, et mènent à la démo et à l'installation", () => {
    const fiche = readFileSync(new URL("../src/app/logiciels/[id]/page.tsx", import.meta.url), "utf8");
    const liste = readFileSync(new URL("../src/app/logiciels/page.tsx", import.meta.url), "utf8");
    for (const [nom, source] of [["la fiche", fiche], ["la liste", liste]] as const) {
      assert.ok(!/\/register|\/login|#tarifs/.test(source), `${nom} : un lien vers l'inscription ou les tarifs`);
      assert.ok(!/@\/lib\/billing|prixAffiche|tranchesAffichees|forfaitMinimal|OFFRE_ESSENTIEL|REMISE_ANNUELLE/.test(source), `${nom} : un prix est encore lu`);
      assert.ok(!/premier mois|Créer mon espace|Voir les tarifs|Comparer les forfaits/.test(source), `${nom} : un reste de la vente en ligne`);
      assert.match(source, /href="\/installation"/);
    }
    // L'offre publiée aux moteurs : sans prix, vers la démonstration.
    assert.ok(!/priceCurrency|priceSpecification|\bprice:/.test(fiche), "le JSON-LD ne porte plus de prix");
    assert.match(fiche, /description: "Installé chez vous, sur devis après une démonstration"/);
    assert.match(fiche, /url: `\$\{base\}\/demo`/);
    assert.ok(!/operatingSystem: "Web/.test(fiche), "le logiciel n'est plus un service « Web »");
    // NØDE CAD, produit distinct, reste utilisable dans le navigateur.
    assert.match(liste, /href=\{NODE_CAD\.application\}/);
  });

  test("la page publie ses questions en données structurées, et mène à la démo", () => {
    const source = readFileSync(new URL("../src/app/logiciels/[id]/page.tsx", import.meta.url), "utf8");
    assert.match(source, /"FAQPage"/);
    assert.match(source, /\/demo\?depuis=logiciel-/);
    // Le piège du débordement au téléphone (brief § 7) : les extraits vivent dans des colonnes `minmax(0, …)`.
    assert.match(source, /minmax\(0,/);
  });
});
