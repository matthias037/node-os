import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import sitemap from "@/app/sitemap";
import { documentPourLesModeles } from "@/app/llms.txt/route";
import { fluxDesNouveautes } from "@/app/nouveautes/rss.xml/route";
import { config as configDuProxy } from "@/proxy";
import { GUIDES } from "@/config/guides";
import { LOGICIELS } from "@/config/vitrine";
import { NOUVEAUTES, TYPES_NOUVEAUTE, dateLisible, parMois } from "@/config/nouveautes";
import { CHEMINS_PUBLICS, LIBELLES_CHEMINS } from "@/lib/audience/chemins";

/**
 * Le fil des nouveautés (`/nouveautes`) — demandé le 16/10/2026 : « une page
 * qui annonce les nouvelles fonctionnalités ajoutées au logiciel ».
 *
 * La page porte le SIRET de l'éditeur : une fonction annoncée qu'un client ne
 * peut pas ouvrir est une pratique commerciale trompeuse (art. L121-2). Ces
 * tests ne peuvent pas prouver qu'une entrée est en production — c'est la
 * règle écrite en tête de `config/nouveautes.ts`. Ils tiennent tout le reste :
 * la forme, les dates, les mots interdits, et que chaque entrée soit lisible,
 * comptée, au plan du site et dans le flux.
 */

const texteDe = (n: (typeof NOUVEAUTES)[number]) =>
  [n.titre, n.resume, ...n.description, ...n.points, ...(n.limites ?? [])].join(" ");

describe("les entrées — leur forme", () => {
  test("des adresses uniques et lisibles", () => {
    const vus = new Set<string>();
    for (const n of NOUVEAUTES) {
      assert.match(n.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, n.slug);
      assert.ok(!vus.has(n.slug), `${n.slug} en double`);
      vus.add(n.slug);
    }
  });

  test("⚠️  de vraies dates, jamais dans le futur, du plus récent au plus ancien", () => {
    const demain = Date.now() + 24 * 3600 * 1000;
    for (const [i, n] of NOUVEAUTES.entries()) {
      assert.match(n.date, /^\d{4}-\d{2}-\d{2}$/, n.slug);
      const instant = new Date(`${n.date}T12:00:00Z`);
      assert.equal(instant.toISOString().slice(0, 10), n.date, `${n.slug} : date impossible`);
      assert.ok(instant.getTime() < demain, `${n.slug} : une nouveauté se date du jour de sa mise en ligne`);
      if (i > 0) assert.ok(NOUVEAUTES[i - 1].date >= n.date, `${n.slug} n'est pas à sa place`);
    }
  });

  test("un titre, un résumé qui tient dans un moteur, trois points au plus", () => {
    for (const n of NOUVEAUTES) {
      assert.ok(n.titre.length > 0 && n.titre.length <= 90, `${n.slug} : titre de ${n.titre.length}`);
      assert.ok(n.resume.length <= 160, `${n.slug} : résumé de ${n.resume.length} caractères`);
      assert.ok(n.points.length >= 1 && n.points.length <= 3, `${n.slug} : ${n.points.length} points`);
      assert.ok(n.type in TYPES_NOUVEAUTE, n.slug);
      // « De petites descriptions pour chaque ajout » (16/10/2026) : une ou
      // deux, courtes — un paragraphe qui s'étire, personne ne le lit.
      assert.ok(n.description.length >= 1 && n.description.length <= 2, `${n.slug} : sans description`);
      for (const d of n.description) assert.ok(d.length <= 340, `${n.slug} : paragraphe de ${d.length}`);
    }
  });

  test("le logiciel nommé existe, et un lien ne mène qu'au site public", () => {
    const publics = new Set(sitemap().map((e) => new URL(e.url).pathname));
    for (const n of NOUVEAUTES) {
      if (n.logiciel) assert.ok(LOGICIELS.some((l) => l.id === n.logiciel), `${n.slug} : ${n.logiciel}`);
      if (n.lien) {
        const chemin = n.lien.href.split("#")[0] || "/";
        assert.ok(publics.has(chemin), `${n.slug} : ${n.lien.href} n'est pas une page publique`);
      }
    }
  });

  test("chaque entrée dit d'où elle vient", () => {
    for (const n of NOUVEAUTES) {
      assert.ok(n.preuves.length > 0, n.slug);
      for (const c of n.preuves) assert.match(c, /^[0-9a-f]{7,40}$/, `${n.slug} : ${c}`);
    }
  });

  test("…et ces commits existent (là où le dépôt est lisible)", (t) => {
    try {
      execFileSync("git", ["rev-parse", "--git-dir"], { stdio: "ignore" });
    } catch {
      t.skip("pas de dépôt git ici");
      return;
    }
    for (const n of NOUVEAUTES) {
      for (const c of n.preuves) {
        assert.doesNotThrow(
          () => execFileSync("git", ["cat-file", "-e", `${c}^{commit}`], { stdio: "ignore" }),
          `${n.slug} : le commit ${c} n'existe pas`,
        );
      }
    }
  });
});

describe("les entrées — ce qu'elles ne disent jamais", () => {
  test("⚠️  NØDE OS n'est ni agréé ni certifié : il est relié à une plateforme agréée", () => {
    for (const n of NOUVEAUTES) {
      const texte = texteDe(n);
      assert.ok(!/certifi/i.test(texte), `${n.slug} : « certifié »`);
      for (const m of texte.matchAll(/agréée?s?/gi)) {
        const avant = texte.slice(Math.max(0, (m.index ?? 0) - 12), m.index);
        assert.match(avant, /plateformes?\s+$|une\s+$/i, `${n.slug} : « ${avant}${m[0]} »`);
      }
    }
  });

  test("aucun superlatif, et jamais la paie", () => {
    for (const n of NOUVEAUTES) {
      const texte = texteDe(n);
      for (const mot of [/\bmeilleur/i, /\bleader\b/i, /n°\s*1/, /numéro un/i, /révolution/i, /incontournable/i, /bulletin/i]) {
        assert.ok(!mot.test(texte), `${n.slug} : ${mot}`);
      }
    }
  });

  test("⚠️  rien de ce qui n'est pas ouvert à tous au 16/10/2026", () => {
    // Écartés en connaissance de cause (voir l'en-tête de `config/nouveautes`).
    // ⚠️  Le BOUTON WhatsApp des fiches (un lien) est ouvert à tous ; c'est
    //     « WhatsApp pour prévenir l'équipe » qui ne l'est pas.
    // Le jour où l'un d'eux s'ouvre à tous, on le retire d'ici en ajoutant
    // son entrée — pas avant. (La GPAO en est sortie le 17/10/2026 : livrée
    // ouverte à tous le 16/10, sans réglage. Discussions en est sortie le
    // 23/10/2026, ouverte à tous ce jour-là.)
    const fermes = [/Dropbox/i, /WhatsApp pour|prévenir l'équipe|numéro de NØDE OS/i, /OneDrive/i, /Google Drive/i, /Outlook\.com|hotmail/i, /rendez-vous du jour/i, /import des contacts/i];
    for (const n of NOUVEAUTES) {
      for (const f of fermes) assert.ok(!f.test(texteDe(n)), `${n.slug} : ${f}`);
    }
  });

  test("le guide annoncé dit les mêmes deux dates que l'entrée", () => {
    const entree = NOUVEAUTES.find((n) => n.lien?.href === "/guides/facture-electronique-2026-2027" && n.type === "actualite");
    assert.ok(entree);
    const guide = GUIDES.find((g) => g.slug === "facture-electronique-2026-2027");
    assert.ok(guide);
    const texteGuide = JSON.stringify(guide);
    for (const date of ["1er septembre 2026", "1er septembre 2027"]) {
      assert.ok(texteDe(entree).includes(date), date);
      assert.ok(texteGuide.includes(date), `le guide ne dit plus « ${date} »`);
    }
  });
});

describe("chaque entrée est lisible, comptée, indexée, et dans le flux", () => {
  test("⚠️  comptée par la mesure d'audience — et rien d'inventé n'y est compté", () => {
    assert.ok(CHEMINS_PUBLICS.has("/nouveautes"));
    for (const n of NOUVEAUTES) {
      const chemin = `/nouveautes/${n.slug}`;
      assert.ok(CHEMINS_PUBLICS.has(chemin), `${chemin} n'est pas compté (lib/audience/chemins.ts)`);
      assert.ok(LIBELLES_CHEMINS[chemin], `${chemin} n'a pas de libellé`);
    }
    for (const chemin of CHEMINS_PUBLICS) {
      if (!chemin.startsWith("/nouveautes/")) continue;
      assert.ok(
        NOUVEAUTES.some((n) => chemin === `/nouveautes/${n.slug}`),
        `${chemin} est compté mais n'existe pas`,
      );
    }
  });

  test("au plan du site, chacune avec SA date", () => {
    const plan = sitemap();
    assert.ok(plan.some((e) => e.url.endsWith("/nouveautes")));
    for (const n of NOUVEAUTES) {
      const e = plan.find((x) => x.url.endsWith(`/nouveautes/${n.slug}`));
      assert.ok(e, n.slug);
      assert.equal(new Date(e.lastModified as Date).toISOString().slice(0, 10), n.date);
    }
  });

  test("dans /llms.txt", () => {
    const document = documentPourLesModeles();
    assert.ok(document.includes("/nouveautes"));
    assert.ok(document.includes(`/nouveautes/${NOUVEAUTES[0].slug}`));
  });

  test("le flux RSS : une entrée par nouveauté, du XML bien échappé", () => {
    const flux = fluxDesNouveautes();
    assert.equal(flux.match(/<item>/g)?.length, NOUVEAUTES.length);
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;)/.test(flux), "un & non échappé");
    assert.ok(flux.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    for (const n of NOUVEAUTES) assert.ok(flux.includes(`/nouveautes/${n.slug}</guid>`), n.slug);
  });

  test("⚠️  le flux passe HORS du proxy : un lecteur de flux n'a pas de session", () => {
    const matcher = new RegExp(`^${configDuProxy.matcher[0]}$`);
    assert.equal(matcher.test("/nouveautes/rss.xml"), false);
    assert.equal(matcher.test("/nouveautes"), true);
  });
});

describe("l'affichage", () => {
  test("les mois se suivent sans se répéter, et rien ne se perd", () => {
    const groupes = parMois(NOUVEAUTES);
    assert.equal(new Set(groupes.map((g) => g.mois)).size, groupes.length);
    assert.equal(groupes.reduce((n, g) => n + g.entrees.length, 0), NOUVEAUTES.length);
  });

  test("une date murale ne glisse pas d'un jour", () => {
    assert.equal(dateLisible("2026-10-16"), "16 octobre 2026");
    assert.equal(dateLisible("2026-09-01"), "1 septembre 2026");
  });
});
