import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { PLANS, planAllows, prixMensuelCents } from "@/config/plans";
import { BESOINS_COMPARES, NON_COMPARES, OUTILS_DEDIES, type BesoinId } from "@/config/outils-dedies";
import {
  comparer,
  coutOutilCents,
  forfaitPour,
  horsTaxesCents,
  offrePour,
  outilDe,
} from "@/lib/billing/comparateur";
import { placesMaxEnLigne } from "@/lib/billing/grille";

const TOUS = BESOINS_COMPARES.map((b) => b.id);
const racine = path.resolve(import.meta.dirname, "..");
const lire = (f: string) => readFileSync(path.join(racine, f), "utf8");

describe("les prix des outils dédiés : sourcés, datés, récents", () => {
  test("un outil par besoin, et chaque besoin a son outil", () => {
    const besoins = OUTILS_DEDIES.map((o) => o.besoin);
    assert.equal(new Set(besoins).size, besoins.length);
    assert.deepEqual([...besoins].sort(), [...TOUS].sort());
  });

  test("chaque offre a sa page (https, chez l'éditeur), sa date et sa citation", () => {
    for (const outil of OUTILS_DEDIES) {
      assert.ok(outil.offres.length > 0, outil.outil);
      assert.equal(outil.offres[outil.offres.length - 1].jusqua, null, `${outil.outil} : la dernière offre couvre toute équipe`);
      for (const o of outil.offres) {
        const url = new URL(o.source.url);
        assert.equal(url.protocol, "https:", o.source.url);
        assert.match(o.source.releveLe, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(!Number.isNaN(Date.parse(o.source.releveLe)), o.source.releveLe);
        const mots = o.source.citation.trim().split(/\s+/).length;
        assert.ok(mots > 0 && mots < 15, `${outil.outil} : citation de ${mots} mots`);
        assert.ok(Number.isInteger(o.cents) && o.cents > 0, `${outil.outil} ${o.nom}`);
        // Le nom de l'outil se retrouve dans l'adresse : un comparateur ou un blog ne vaut pas source.
        const marque = outil.outil.toLowerCase().replace(/\.com$/, "").replace(/[^a-z]/g, "");
        assert.ok(url.hostname.replace(/[^a-z]/g, "").includes(marque.slice(0, 5)), `${outil.outil} lu sur ${url.hostname}`);
      }
      assert.ok(outil.ecarts.length > 0, `${outil.outil} : ce qui diffère doit être dit`);
    }
  });

  test("le relevé a moins de six mois : au-delà, relire chaque page", () => {
    const SIX_MOIS = 183 * 24 * 3600 * 1000;
    for (const outil of OUTILS_DEDIES) {
      for (const o of outil.offres) {
        const age = Date.now() - Date.parse(o.source.releveLe);
        assert.ok(age >= -24 * 3600 * 1000, `${outil.outil} : relevé daté du futur`);
        assert.ok(age < SIX_MOIS, `${outil.outil} : prix relevé le ${o.source.releveLe}, à relire sur ${o.source.url}`);
      }
    }
  });

  test("ce qui n'est pas comparé est dit", () => {
    assert.ok(NON_COMPARES.some((n) => /messagerie/i.test(n)));
    assert.ok(NON_COMPARES.some((n) => /paie/i.test(n)));
  });
});

describe("le calcul ne gonfle jamais l'économie", () => {
  test("un prix sans mention de taxes est ramené au hors-taxes", () => {
    assert.equal(horsTaxesCents(1200, "HT"), 1200);
    assert.equal(horsTaxesCents(1200, "non précisé"), 1000);
  });

  test("le minimum de places et l'option par personne sont comptés", () => {
    const projets = outilDe("projets");
    const o = offrePour(projets, 1);
    assert.equal(coutOutilCents(projets, 1), o.cents * (o.minimum ?? 1));
    const rh = outilDe("rh");
    const r = offrePour(rh, 4);
    assert.equal(coutOutilCents(rh, 4), horsTaxesCents(r.cents + (r.plusParPersonneCents ?? 0) * 4, r.taxes));
  });

  test("NØDE OS est compté au prix de la caisse, au mois, jamais au premier mois", () => {
    for (let n = 1; n <= placesMaxEnLigne(); n++) {
      const c = comparer(TOUS, n);
      assert.ok(c.forfait, `${n} personnes`);
      assert.equal(c.nodeCents, prixMensuelCents(c.forfait!, n));
      assert.equal(c.economieMoisCents, c.autresCents - c.nodeCents!);
      assert.equal(c.economieAnCents, c.economieMoisCents! * 12);
    }
  });

  test("le forfait retenu couvre chaque besoin coché et toute l'équipe, et c'est le plus petit", () => {
    const ordre = ["essentiel", "starter", "pro_business"] as const;
    const parties: BesoinId[][] = [["crm"], ["crm", "ia"], ["facturation"], ["rh", "projets"], TOUS];
    for (const besoins of parties) {
      for (let n = 1; n <= placesMaxEnLigne(); n++) {
        const f = forfaitPour(besoins, n)!;
        assert.ok(f, `${besoins} / ${n}`);
        assert.ok(n <= PLANS[f].maxSeats);
        for (const b of besoins) assert.ok(planAllows(f, BESOINS_COMPARES.find((x) => x.id === b)!.feature));
        const plusPetits = ordre.slice(0, ordre.indexOf(f as (typeof ordre)[number]));
        for (const p of plusPetits) {
          const couvre = n <= PLANS[p].maxSeats && besoins.every((b) => planAllows(p, BESOINS_COMPARES.find((x) => x.id === b)!.feature));
          assert.ok(!couvre, `${p} suffisait pour ${besoins} / ${n}`);
        }
      }
    }
  });

  test("au-delà du plus grand forfait en ligne : sur devis, aucune économie annoncée", () => {
    const c = comparer(TOUS, placesMaxEnLigne() + 1);
    assert.equal(c.forfait, null);
    assert.equal(c.economieMoisCents, null);
  });

  test("une économie négative reste négative (le comparateur sait perdre)", () => {
    // Un CRM seul, une personne : on ne vérifie pas le signe (il suit les prix),
    // mais qu'il n'est jamais ramené à zéro ni retourné.
    const c = comparer(["crm"], 1);
    assert.equal(c.economieMoisCents, coutOutilCents(outilDe("crm"), 1) - prixMensuelCents(c.forfait!, 1)!);
  });
});

describe("aucun prix écrit à la main dans l'écran ni dans le calcul", () => {
  test("ni montant en euros, ni centimes en dur", () => {
    for (const f of ["src/components/vitrine/comparateur.tsx", "src/lib/billing/comparateur.ts"]) {
      const code = lire(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      assert.doesNotMatch(code, /\d+(,\d+)?\s?€/, `${f} écrit un montant`);
      assert.doesNotMatch(code, /\b\d{3,}\b/, `${f} écrit un nombre qui ressemble à des centimes`);
    }
  });

  test("aucun superlatif sur ce que la page affirme", () => {
    const textes = [
      ...OUTILS_DEDIES.flatMap((o) => o.ecarts),
      ...NON_COMPARES,
      lire("src/components/vitrine/comparateur.tsx"),
    ].join("\n");
    assert.doesNotMatch(textes, /meilleur|le plus complet|imbattable|révolutionn|incomparable/i);
  });
});
