import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { FAMILLES_DU_MENU, PAGES_METIERS } from "@/config/pages-metiers";
import { IDS_DES_METIERS } from "@/config/metiers";
import { OUTILS } from "@/config/outils";
import { LOGICIELS } from "@/config/vitrine";
import { CHEMINS_PUBLICS, LIBELLES_CHEMINS } from "@/lib/audience/chemins";
import sitemap from "@/app/sitemap";
import { documentPourLesModeles } from "@/app/llms.txt/route";

/**
 * Les pages par métier et la page de la facture électronique (20/10/2026).
 *
 * Elles s'adressent à des inconnus qui cherchent leur métier : elles ne
 * doivent annoncer ni un métier que l'ERP n'a pas, ni une fonction absente.
 */

describe("les pages par métier", () => {
  test("une page par métier de l'ERP, sauf « Autre activité »", () => {
    const attendus = IDS_DES_METIERS.filter((id) => id !== "tout").sort();
    assert.deepEqual(PAGES_METIERS.map((p) => p.metier).sort(), attendus);
  });

  test("des adresses uniques, des descriptions courtes, au moins une limite", () => {
    assert.equal(new Set(PAGES_METIERS.map((p) => p.slug)).size, PAGES_METIERS.length);
    for (const p of PAGES_METIERS) {
      assert.ok(p.description.length <= 160, `${p.slug} : ${p.description.length}`);
      assert.ok(p.limites.length > 0, `${p.slug} sans limite`);
      assert.ok(p.usages.length === 3, `${p.slug} : trois usages`);
    }
  });

  test("chaque outil cité existe", () => {
    const slugs = new Set(OUTILS.map((o) => o.slug));
    for (const p of PAGES_METIERS) for (const o of p.outils) assert.ok(slugs.has(o), `${p.slug} → ${o}`);
  });

  test("ni « agréé » ni « certifié » pour NØDE OS, et jamais la paie promise", () => {
    const sources = [
      readFileSync(new URL("../src/config/pages-metiers.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../src/app/facture-electronique/page.tsx", import.meta.url), "utf8"),
    ];
    for (const s of sources) {
      assert.doesNotMatch(s, /NØDE OS (est )?(agréé|certifié)/i);
      assert.doesNotMatch(s, /\b(gère|calcule|fait) (la|les) paies?\b/i);
    }
    const fe = sources[1];
    assert.match(fe, /n'est ni agréé ni certifié|Non\. NØDE OS est une solution compatible/);
  });

  test("chaque page est détaillée : deux paragraphes, quatre à six écrans, six questions (23/10/2026)", () => {
    for (const p of PAGES_METIERS) {
      assert.equal(p.intro.length, 2, p.slug);
      for (const para of p.intro) assert.ok(para.length >= 200, `${p.slug} : paragraphe trop court`);
      assert.ok(p.etapes.length >= 4 && p.etapes.length <= 6, `${p.slug} : ${p.etapes.length} étapes`);
      for (const e of p.etapes) {
        assert.ok(e.texte.length >= 80, `${p.slug} / ${e.titre}`);
        assert.ok((e.points ?? []).length <= 3, `${p.slug} / ${e.titre} : trois points au plus`);
      }
      assert.ok(p.questions.length >= 6, `${p.slug} : ${p.questions.length} questions`);
      assert.equal(new Set(p.questions.map((q) => q.q)).size, p.questions.length, `${p.slug} : question en double`);
      assert.match(p.maj, /^\d{4}-\d{2}-\d{2}$/);
    }
  });

  test("le tableau de bord de chaque page est celui de SON métier", () => {
    for (const p of PAGES_METIERS) {
      const tableaux = p.etapes.filter((e) => e.ecran.genre === "tableau-de-bord");
      assert.equal(tableaux.length, 1, `${p.slug} : un tableau de bord`);
    }
  });

  test("les logiciels cités existent, les voisins aussi, et ne sont pas la page elle-même", () => {
    const ids = new Set(LOGICIELS.map((l) => l.id));
    for (const p of PAGES_METIERS) {
      for (const l of p.logiciels) assert.ok(ids.has(l), `${p.slug} → ${l}`);
      assert.equal(p.voisins.length, 3, p.slug);
      for (const v of p.voisins) {
        assert.notEqual(v, p.metier, p.slug);
        assert.ok(PAGES_METIERS.some((x) => x.metier === v), `${p.slug} → ${v}`);
      }
    }
  });

  test("chaque vraie capture existe dans public/", () => {
    for (const p of PAGES_METIERS) {
      for (const e of p.etapes) {
        if (e.ecran.genre !== "capture") continue;
        assert.ok(existsSync(new URL(`../public${e.ecran.capture.src}`, import.meta.url)), `${p.slug} : ${e.ecran.capture.src}`);
      }
    }
  });

  test("aucune promesse retirée ne revient : ni Factur-X, ni « Ajouter à l'agenda », ni « mot pour mot »", () => {
    const source = readFileSync(new URL("../src/config/pages-metiers.ts", import.meta.url), "utf8");
    assert.doesNotMatch(source, /Factur-X/);
    assert.doesNotMatch(source, /s'ajoute à l'agenda|Ajouter à l'agenda/);
    assert.doesNotMatch(source, /mot pour mot/);
  });

  test("plus rien ne vend l'abonnement : ni forfait, ni prix de NØDE OS, ni inscription, ni hébergement (25/11/2026)", () => {
    // Le texte tel qu'un visiteur le lit (les données d'exemple gardent leurs
    // euros : un devis de 4 800 € décrit le métier, pas notre prix).
    const textes = JSON.stringify(PAGES_METIERS);
    const pages = ["../src/app/metiers/[slug]/page.tsx", "../src/app/metiers/page.tsx"].map((f) =>
      readFileSync(new URL(f, import.meta.url), "utf8"),
    );
    for (const s of [textes, ...pages]) {
      assert.doesNotMatch(s, /\/register|#tarifs|\/tarifs/);
      assert.doesNotMatch(s, /\b(Essentiel|Starter)\b|forfait (Pro|Business)\b/);
      assert.doesNotMatch(s, /par mois|\/ ?mois|mensuel|abonnement/i);
      assert.doesNotMatch(s, /essai gratuit|jours? d'essai|1\s?€ le premier/i);
      assert.doesNotMatch(s, /Créer (mon|votre) espace|s'inscrire|inscription/i);
      assert.doesNotMatch(s, /sans (rien )?install|rien à installer|hébergé|serveurs en France|dans le cloud/i);
    }
    // Le seul « en ligne » qui reste est une limite du métier (pas de boutique en ligne).
    for (const m of textes.matchAll(/.{0,12}en ligne/g)) assert.match(m[0], /boutique en ligne/);
  });

  test("chaque page dit la nouvelle offre, sans chiffre : chez vous, démonstration gratuite, sur devis (25/11/2026)", () => {
    for (const p of PAGES_METIERS) {
      const offre = p.questions.filter((q) => /s'installe/.test(q.q));
      assert.equal(offre.length, 1, `${p.slug} : une question sur l'installation`);
      const r = offre[0].r;
      assert.match(r, /chez vous/, p.slug);
      assert.match(r, /dans vos locaux/, p.slug);
      assert.match(r, /démonstration gratuite/, p.slug);
      assert.match(r, /sur devis/, p.slug);
      // Aucun engagement chiffré : ni prix, ni délai, ni disponibilité.
      assert.doesNotMatch(r, /\d/, `${p.slug} : un chiffre dans l'offre`);
      assert.ok(p.maj >= "2026-11-25", `${p.slug} : date de mise à jour`);
    }
    const page = readFileSync(new URL("../src/app/metiers/[slug]/page.tsx", import.meta.url), "utf8");
    assert.match(page, /href="\/demo"/);
    assert.match(page, /href="\/installation"/);
    assert.match(page, /"@type": "FAQPage"/);
  });

  test("le menu « Métiers » de l'en-tête mène à chaque page, une fois (23/10/2026)", () => {
    const auMenu = FAMILLES_DU_MENU.flatMap((f) => f.metiers);
    assert.deepEqual([...auMenu].sort(), PAGES_METIERS.map((p) => p.metier).sort());
    assert.equal(new Set(auMenu).size, auMenu.length);
    const barre = readFileSync(new URL("../src/components/vitrine/entete.tsx", import.meta.url), "utf8");
    assert.match(barre, /href=\{`\/metiers\/\$\{m\.slug\}`\}/);
  });

  test("l'immobilier dit ce qu'il ne fait pas : ni mandats, ni gestion locative, ni portails", () => {
    const page = PAGES_METIERS.find((p) => p.metier === "immobilier");
    assert.ok(page);
    const limites = page.limites.join(" ");
    assert.match(limites, /mandats/);
    assert.match(limites, /gestion locative/);
    assert.match(limites, /portails/);
  });

  test("chaque page est comptée, au plan du site et dans /llms.txt", () => {
    const plan = sitemap();
    const doc = documentPourLesModeles();
    for (const chemin of ["/metiers", "/facture-electronique", ...PAGES_METIERS.map((p) => `/metiers/${p.slug}`)]) {
      assert.ok(CHEMINS_PUBLICS.has(chemin), `${chemin} n'est pas compté`);
      assert.ok(LIBELLES_CHEMINS[chemin], `${chemin} sans libellé`);
      assert.ok(plan.some((e) => e.url.endsWith(chemin)), `${chemin} absent du plan`);
      assert.ok(doc.includes(chemin), `${chemin} absent de /llms.txt`);
    }
  });
});
