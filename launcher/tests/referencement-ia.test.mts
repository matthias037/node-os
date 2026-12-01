import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { documentPourLesModeles } from "@/app/llms.txt/route";
import sitemap from "@/app/sitemap";
import { config as configDuProxy } from "@/proxy";
import { DERNIERE_MISE_A_JOUR, dateDeMiseAJourLegale } from "@/config/legal";
import { ORDRE_FORFAITS, PLANS, prixPremierSiegeCents, tranchesAffichees } from "@/config/plans";
import { prixDEntreprise } from "@/lib/billing/grille";
import { LIMITES, LOGICIELS, MISE_A_JOUR_VITRINE } from "@/config/vitrine";
import { GUIDES } from "@/config/guides";
import { CHEMINS_PUBLICS, LIBELLES_CHEMINS } from "@/lib/audience/chemins";

/**
 * « Augmente le référencement par IA » — le propriétaire, 16/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUI A ÉTÉ MESURÉ CE JOUR-LÀ, ET QUI DONNE SON SENS À CE LOT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le journal du serveur couvrait un mois entier (17/09 → 16/10) et portait
 * l'agent de chaque visiteur : **zéro passage de robot**. Ni Googlebot, ni
 * Bingbot, ni GPTBot, ni ClaudeBot, ni PerplexityBot. Le site était
 * techniquement irréprochable et personne ne venait le lire.
 *
 * Ce lot prépare donc ce qui sera lu quand ils viendront — et ces tests
 * protègent la seule chose qui compte alors : que les faits soient JUSTES.
 * Un fichier de faits qui vieillit devient un fichier de mensonges, et c'est
 * une IA qui les répétera.
 */

const document = documentPourLesModeles();
const pageAccueil = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");

describe("/llms.txt — les faits donnés aux modèles", () => {
  test("les douze logiciels y sont, avec leur adresse", () => {
    assert.equal(LOGICIELS.length, 12, "si ce nombre change, le fichier le dit tout seul");
    for (const l of LOGICIELS) {
      assert.ok(document.includes(`**${l.nom}**`), l.nom);
      assert.ok(document.includes(`/logiciels/${l.id}`), l.id);
    }
    assert.match(document, new RegExp(`## Les ${LOGICIELS.length} logiciels`));
  });

  test("⚠️  aucune phrase tronquée : un modèle citerait la coupe", () => {
    // `descriptionCourte` coupe à 160 signes pour une balise `description` et
    // finit par des points de suspension. Ici on donne l'accroche et le détail
    // en entier.
    assert.ok(!document.includes("…"), "des points de suspension = une phrase coupée");
    for (const l of LOGICIELS) assert.ok(document.includes(l.accroche), l.nom);
  });

  test("plus aucun prix public : installé chez le client, sur devis (25/11/2026)", () => {
    // Un modèle qui lirait encore « 24,90 € par mois » le citerait à un client
    // pour une offre qui n'existe plus.
    assert.ok(document.includes("installé chez le client"));
    assert.ok(document.includes("Sur devis, après une démonstration gratuite"));
    assert.ok(!/\d\s?€ par (mois|personne)/.test(document), "un prix d'abonnement subsiste");
    for (const id of ORDRE_FORFAITS) assert.ok(!document.includes(`**${PLANS[id].labelFr}** :`), id);
    assert.ok(!document.includes("/register"));
  });

  test("⚠️  ce que le produit NE fait PAS y est, en entier", () => {
    // Un modèle qui ne connaît pas la limite la comble : il annoncera la paie,
    // ou l'e-reporting. Une promesse fausse faite par une IA au nom de NØDE OS
    // reste une promesse fausse.
    assert.ok(LIMITES.length > 0);
    for (const limite of LIMITES) {
      assert.ok(document.includes(limite.titre), limite.titre);
      assert.ok(document.includes(limite.texte), `le texte de « ${limite.titre} »`);
    }
  });

  test("⚠️  l'homonymie avec la distribution Linux est dite d'entrée", () => {
    assert.match(document, /## À ne pas confondre/);
    assert.match(document, /NodeOS/);
    assert.match(document, /node-os\.com/);
    // Avant la section des logiciels : un modèle lit dans l'ordre.
    assert.ok(document.indexOf("À ne pas confondre") < document.indexOf("## Les "));
  });

  test("⚠️  aucun superlatif : un modèle ne citerait que nous nous vantant", () => {
    for (const mot of [/\bmeilleur/i, /\bleader\b/i, /n°\s*1/, /numéro un/i, /le plus performant/i, /incontournable/i]) {
      assert.ok(!mot.test(document), `« ${mot} » n'a rien à faire dans un fichier de faits`);
    }
  });

  test("la phrase de la facture électronique reste exacte", () => {
    // Jamais « agréé » pour NØDE OS : il est RELIÉ à une plateforme agréée.
    assert.match(document, /solution compatible/);
    assert.match(document, /ce n'est pas lui-même une plateforme agréée/);
  });

  test("il dit qu'il n'existe aucun avis — pour qu'aucune IA n'en invente", () => {
    assert.match(document, /aucun avis ni note/);
  });
});

describe("le plan du site", () => {
  const plan = sitemap();
  const dansLePlan = (chemin: string) => plan.find((e) => e.url.endsWith(chemin));

  test("⚠️  /login n'y est plus : un formulaire n'a rien à indexer", () => {
    assert.equal(
      plan.some((e) => e.url.endsWith("/login")),
      false,
    );
  });

  test("⚠️  plus aucune date figée : chacune est adossée à un mécanisme", () => {
    // Jusqu'au 16/10/2026, les 22 entrées portaient « 2026-09-07 », six semaines
    // après. Un `lastmod` immobile apprend au moteur à repasser moins souvent.
    for (const entree of plan) {
      // Une nouveauté porte la date de SA livraison, qui peut tomber ce jour-là
      // (la connexion Microsoft, le 07/09) : `nouveautes.test.mts` la tient.
      if (entree.url.includes("/nouveautes/")) continue;
      assert.notEqual(
        new Date(entree.lastModified as Date).toISOString().slice(0, 10),
        "2026-09-07",
        entree.url,
      );
    }
  });

  test("la vitrine porte sa date, les pages légales la leur", () => {
    const jour = (e: { lastModified?: string | Date } | undefined) =>
      new Date(e?.lastModified as Date).toISOString().slice(0, 10);
    assert.equal(jour(dansLePlan("/")), MISE_A_JOUR_VITRINE);
    assert.equal(jour(dansLePlan("/logiciels/crm")), MISE_A_JOUR_VITRINE);

    const legal = dateDeMiseAJourLegale();
    assert.ok(legal, `« ${DERNIERE_MISE_A_JOUR} » doit se relire`);
    const attendu = legal.toISOString().slice(0, 10);
    for (const page of ["/mentions-legales", "/conditions-generales", "/politique-confidentialite", "/sous-traitants", "/cookies"]) {
      assert.equal(jour(dansLePlan(page)), attendu, page);
    }
  });

  test("toutes les adresses sont absolues", () => {
    for (const entree of plan) assert.match(entree.url, /^https:\/\//);
  });
});

describe("la date légale, relue sans être recopiée", () => {
  test("elle suit la phrase affichée", () => {
    const d = dateDeMiseAJourLegale();
    assert.ok(d);
    // Avancée le 16/10/2026 par les conditions générales (forfait Essentiel),
    // puis le 18/10 par la politique de confidentialité (planning d'équipe),
    // puis le 19/10 par les conditions générales (parrainage, article 11),
    // puis le 23/10 (affiliation : un nouveau client par an, article 11).
    assert.equal(d.toISOString().slice(0, 10), "2026-10-23");
  });

  test("une phrase non reconnue ne rend AUCUNE date, jamais une inventée", () => {
    // Le comportement voulu : pas de `lastmod` plutôt qu'un faux.
    assert.equal(dateDeMiseAJourLegale.length, 0, "aucun paramètre : elle lit la constante");
  });
});

describe("⚠️  /llms.txt doit rester HORS de la garde d'authentification", () => {
  test("le proxy ne l'attrape pas — comme sitemap.xml et robots.txt", () => {
    const matcher = new RegExp(`^${configDuProxy.matcher[0]}$`);
    for (const chemin of ["/llms.txt", "/sitemap.xml", "/robots.txt"]) {
      assert.equal(matcher.test(chemin), false, `${chemin} ne doit pas passer par le proxy`);
    }
    // Et la garde reste en place pour les pages, elle.
    assert.equal(matcher.test("/apps"), true);
  });
});

describe("les métadonnées de l'accueil", () => {
  test("⚠️  la description tient dans ce que Google affiche (~160)", () => {
    const m = /const DESCRIPTION_META =\s*\n?\s*"([^"]+)"/.exec(pageAccueil);
    assert.ok(m, "DESCRIPTION_META doit exister");
    assert.ok(
      m[1].length <= 160,
      `${m[1].length} caractères : au-delà de 160, la fin n'atteint personne`,
    );
    assert.ok(m[1].length >= 100, "trop courte, elle gâche la place disponible");
  });

  test("le graphe nomme les autres graphies, et le site comme entité", () => {
    assert.match(pageAccueil, /alternateName: \["NØDE OS", "NODE OS", "NodeOS", "NØDE"\]/);
    assert.match(pageAccueil, /"@type": "WebSite"/);
  });
});

describe("les guides — ce qui peut être cité", () => {
  // La référence des échéances, dans le dépôt : le guide ne doit pas en dériver.
  const dossier = readFileSync(
    new URL("../../docs/facturation-electronique.md", import.meta.url),
    "utf8",
  );

  test("chaque guide tient ses contraintes de forme", () => {
    assert.ok(GUIDES.length > 0);
    for (const g of GUIDES) {
      assert.ok(g.description.length <= 160, `${g.slug} : ${g.description.length} caractères`);
      assert.ok(g.h1.length < g.titre.length, `${g.slug} : le H1 doit être plus court que le titre`);
      assert.ok(g.sections.length >= 3, `${g.slug} : trois sections au moins`);
      assert.ok(g.questions.length >= 3, `${g.slug} : trois questions au moins`);
      assert.match(g.maj, /^\d{4}-\d{2}-\d{2}$/, `${g.slug} : date de mise à jour`);
      assert.ok(!Number.isNaN(new Date(g.maj).getTime()), g.slug);
      for (const q of g.questions) {
        assert.ok(q.r.length > 80, `${g.slug} : « ${q.q} » mérite une vraie réponse`);
      }
    }
  });

  test("⚠️  les deux échéances du guide sont celles du dossier de référence", () => {
    // Si quelqu'un corrige une date ici sans l'autre, ce test tombe. C'est le
    // seul endroit du produit où une date LÉGALE est écrite en prose.
    const guide = GUIDES.find((g) => g.slug === "facture-electronique-2026-2027");
    assert.ok(guide);
    const texte = [guide.chapeau, ...guide.sections.flatMap((s) => s.paragraphes), ...guide.questions.map((q) => q.r)].join(" ");
    for (const date of ["1er septembre 2026", "1er septembre 2027"]) {
      assert.ok(texte.includes(date), `le guide doit dire « ${date} »`);
      assert.ok(dossier.includes(date), `docs/facturation-electronique.md doit dire « ${date} »`);
    }
  });

  test("⚠️  aucun guide ne nous dit agréé, ni ne vante", () => {
    for (const g of GUIDES) {
      const texte = [g.titre, g.h1, g.description, g.chapeau, ...g.sections.flatMap((s) => s.paragraphes), ...g.questions.flatMap((q) => [q.q, q.r])].join(" ");
      for (const interdit of [/\bmeilleur/i, /\bleader\b/i, /n°\s*1/, /certifié/i]) {
        assert.ok(!interdit.test(texte), `${g.slug} : « ${interdit} »`);
      }
      // « agréé » est permis — mais seulement pour parler de la PLATEFORME.
      if (/agréé/i.test(texte)) {
        assert.match(
          texte,
          /n'est pas lui-même une plateforme agréée/,
          `${g.slug} : s'il parle d'agrément, il doit dire que NØDE OS n'en a pas`,
        );
      }
    }
  });

  test("⚠️  chaque guide est COMPTÉ par la mesure d'audience", () => {
    // La liste de `lib/audience/chemins.ts` est écrite à la main (ce module part
    // dans le navigateur). Ce test est ce qui empêche d'ajouter un guide que
    // personne ne compterait — le défaut relevé le 11/10/2026 sur trois pages.
    for (const g of GUIDES) {
      const chemin = `/guides/${g.slug}`;
      assert.ok(CHEMINS_PUBLICS.has(chemin), `${chemin} n'est pas compté`);
      assert.ok(LIBELLES_CHEMINS[chemin], `${chemin} n'a pas de libellé au tableau de bord`);
    }
    assert.ok(CHEMINS_PUBLICS.has("/guides"));
  });

  test("ils sont dans le plan du site, avec LEUR date, et dans /llms.txt", () => {
    const plan = sitemap();
    for (const g of GUIDES) {
      const entree = plan.find((e) => e.url.endsWith(`/guides/${g.slug}`));
      assert.ok(entree, `${g.slug} absent du plan du site`);
      assert.equal(
        new Date(entree.lastModified as Date).toISOString().slice(0, 10),
        g.maj,
        `${g.slug} : le plan doit porter la date du guide, pas celle de la vitrine`,
      );
      assert.ok(document.includes(`/guides/${g.slug}`), `${g.slug} absent de /llms.txt`);
    }
    assert.ok(plan.some((e) => e.url.endsWith("/guides")), "la liste des guides");
  });
});
