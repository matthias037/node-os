import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { PLANS, PREMIER_MOIS_ESSENTIEL_CENTS, prixMensuelCents } from "@/config/plans";
import {
  COMMISSION_POURCENT,
  COMMISSION_PROJETS_POURCENT,
  MOIS_PAR_AN,
  NOUVEAUX_CLIENTS_PAR_AN,
  PERSONNES_MAX_SIMULATEUR,
  commissionMensuelleCents,
  commissionParClientCents,
  euros,
  forfaitPourEquipe,
} from "@/config/parrainage";

/**
 * L'affiliation (19/10/2026).
 *
 * ⚠️  RETIRÉE le 25/11/2026 (« enlève l'affiliation ») : NØDE OS ne se vend plus
 * par abonnement. La page, le questionnaire, le simulateur et l'article 11 des
 * CGV ont disparu ; la fin du fichier vérifie qu'ils ne reviennent pas. Restent
 * les règles de calcul (`config/parrainage.ts`) et la lecture des candidatures
 * déjà reçues, que l'exploitant consulte encore dans /admin/affiliation.
 *
 * Le parrainage entre clients, livré le même jour, a été retiré le soir à la
 * demande de Matthias ; la fin du fichier vérifie qu'il ne revient pas par un
 * reste oublié.
 */

const lire = (fichier: string) => readFileSync(path.join(process.cwd(), fichier), "utf8");

describe("la commission d'un affilié", () => {
  // Calculé depuis la grille, jamais recopié : la grille a changé deux fois en
  // trois jours (16/10, 18/10), un montant écrit ici aurait menti à chaque fois.
  const part = (cents: number) => Math.round((cents * COMMISSION_POURCENT) / 100);

  test("Starter, 3 personnes : la part de douze mois pleins", () => {
    assert.equal(commissionParClientCents("starter", 3), part(prixMensuelCents("starter", 3)! * MOIS_PAR_AN));
  });

  test("Essentiel : le premier mois compte au prix payé, pas au prix affiché", () => {
    const mois = prixMensuelCents("essentiel", 1)!;
    assert.ok(PREMIER_MOIS_ESSENTIEL_CENTS < mois);
    assert.equal(commissionParClientCents("essentiel", 1), part(PREMIER_MOIS_ESSENTIEL_CENTS + mois * (MOIS_PAR_AN - 1)));
  });

  test("Pro Business, 10 personnes", () => {
    assert.equal(commissionParClientCents("pro_business", 10), part(prixMensuelCents("pro_business", 10)! * MOIS_PAR_AN));
  });

  test("le sur-devis n'a pas de commission calculée", () => {
    assert.equal(commissionParClientCents("enterprise", 30), null);
  });

  test("l'offre du 20/10/2026 : 25 % à vie, et une part des projets", () => {
    assert.ok(COMMISSION_POURCENT === 25 && MOIS_PAR_AN === 12 && COMMISSION_PROJETS_POURCENT > 0 && COMMISSION_PROJETS_POURCENT < COMMISSION_POURCENT);
  });
});

describe("les montants se lisent, ils ne s'écrivent pas", () => {
  test("euros arrondit et sépare les milliers à la française", () => {
    assert.equal(euros(15_000), "150 €");
    assert.equal(euros(179_760).replace(/\s/g, " "), "1 798 €");
    assert.equal(euros(31_920), "319 €");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Questionnaires, suivi et garde-fous (19/10/2026)
// ═══════════════════════════════════════════════════════════════════════════

import { lireCandidature } from "@/lib/parrainage/lecture";

const MAINTENANT = new Date("2026-10-19T10:00:00Z");
const OUVERT = MAINTENANT.getTime() - 60_000;

const CANDIDAT = {
  metier: "agence",
  secteurs: ["batiment", "industrie"],
  portefeuille: "51-200",
  canaux: ["rendez-vous"],
  prenom: "Claire",
  nom: "Martin",
  entreprise: "Cabinet Martin",
  siren: "123 456 789",
  email: "Claire@Cabinet-Martin.fr",
  telephone: "02 31 00 00 00",
  ouvertA: OUVERT,
};

describe("la candidature d'affilié", () => {
  test("une candidature complète est relue et normalisée", () => {
    const l = lireCandidature(CANDIDAT, MAINTENANT);
    assert.ok(l.ok);
    assert.equal(l.valeur.email, "claire@cabinet-martin.fr");
    assert.equal(l.valeur.siren, "123456789");
    assert.equal(l.suspecte, false);
  });

  test("une valeur hors liste est refusée, jamais enregistrée", () => {
    const l = lireCandidature({ ...CANDIDAT, metier: "pirate", secteurs: ["inconnu"] }, MAINTENANT);
    assert.ok(!l.ok);
    assert.ok(l.erreurs.metier && l.erreurs.secteurs);
  });

  test("un SIREN mal formé est dit ; absent, il passe", () => {
    assert.ok(!lireCandidature({ ...CANDIDAT, siren: "12345" }, MAINTENANT).ok);
    assert.ok(lireCandidature({ ...CANDIDAT, siren: "" }, MAINTENANT).ok);
  });

  test("le robot (champ piège, envoi trop rapide) est accepté sans suite", () => {
    const piege = lireCandidature({ ...CANDIDAT, site_web: "http://spam" }, MAINTENANT);
    const vite = lireCandidature({ ...CANDIDAT, ouvertA: MAINTENANT.getTime() - 500 }, MAINTENANT);
    assert.ok(piege.ok && piege.suspecte);
    assert.ok(vite.ok && vite.suspecte);
  });
});

describe("les garde-fous autour du code", () => {
  test("la purge tient la durée écrite dans la politique", () => {
    const purge = lire("../ops/purger-donnees-perimees.sh");
    const politique = lire("src/app/(legal)/politique-confidentialite/page.tsx");
    assert.match(purge, /DELETE FROM candidatures_affilie WHERE recue_le < now\(\) - interval '\$CANDIDATURES_ANNEES years'/);
    assert.match(politique, /Candidature d'affilié/);
  });

});

// ═══════════════════════════════════════════════════════════════════════════
// Le parrainage est retiré (19/10/2026, le soir de sa mise en ligne)
// ═══════════════════════════════════════════════════════════════════════════
//
// « Enlève le parrainage et laisse que l'affiliation. » Aucune invitation
// n'était partie. Ce qui suit vérifie qu'aucun reste ne le promet encore.

import { existsSync } from "node:fs";
import { METIERS_AFFILIE } from "@/config/parrainage";

describe("le parrainage n'existe plus", () => {
  test("ni écran, ni route, ni cookie", () => {
    for (const f of [
      "src/app/(shell)/settings/parrainage",
      "src/app/api/parrainage",
      "src/app/parrainage",
      "src/components/parrainage/espace-parrainage.tsx",
      "src/lib/parrainage/cookie.ts",
    ]) {
      assert.equal(existsSync(path.join(process.cwd(), f)), false, f);
    }
    assert.doesNotMatch(lire("src/lib/rgpd/consentement.ts"), /nodeos_parrain/);
  });

  test("l'inscription et le webhook Stripe n'y touchent plus", () => {
    assert.doesNotMatch(lire("src/app/api/auth/register/route.ts"), /parrain/i);
    assert.doesNotMatch(lire("src/app/api/stripe/webhook/route.ts"), /parrain|filleul/i);
  });

  test("ni les réglages, ni les CGV, ni la page n'en parlent", () => {
    assert.doesNotMatch(lire("src/app/(shell)/settings/page.tsx"), /parrain/i);
    assert.doesNotMatch(lire("src/config/parametres.ts"), /parrain/i);
    assert.doesNotMatch(lire("src/components/vitrine/entete.tsx"), /href: "\/parrainage"/);
    // Sans les commentaires ni les imports : le fichier des règles garde son nom.
    const code = (f: string) => lire(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^.*from "@\/config\/parrainage";$/gm, "");
    assert.doesNotMatch(code("src/app/(legal)/conditions-generales/page.tsx"), /parrain|filleul/i);
  });

  test("les anciennes adresses mènent à l'accueil", () => {
    const config = lire("next.config.ts");
    assert.match(config, /source: "\/parrainage", destination: "\/", permanent: true/);
    assert.match(config, /source: "\/nouveautes\/parrainage-et-affiliation", destination: "\/nouveautes\/programme-affiliation"/);
  });
});

describe("les profils des candidatures déjà reçues restent lisibles", () => {
  test("chaque profil se retrouve dans le questionnaire", () => {
    const libelles = METIERS_AFFILIE.map((m) => m.libelle);
    for (const l of ["Agence IA", "Consultant / freelance", "Créateur de contenus B2B", "Formateur", "Expert automatisation", "Closer / business developer"]) {
      assert.ok(libelles.includes(l), l);
    }
  });
});

describe("la règle du 23/10/2026 : à vie, si l'affilié reste actif", () => {
  test("au moins un nouveau client par an", () => {
    assert.equal(NOUVEAUX_CLIENTS_PAR_AN, 1);
  });

  test("l'expertise comptable n'est plus proposée", () => {
    assert.ok(!METIERS_AFFILIE.some((m) => m.valeur === "comptable"));
  });
});

describe("le simulateur : la taille des entreprises et leur nombre", () => {
  test("le forfait se déduit de la taille, le moins cher qui accueille l'équipe", () => {
    assert.equal(forfaitPourEquipe(1), "essentiel");
    assert.equal(forfaitPourEquipe(PLANS.essentiel.maxSeats), "essentiel");
    assert.equal(forfaitPourEquipe(PLANS.essentiel.maxSeats + 1), "starter");
    assert.equal(forfaitPourEquipe(PLANS.starter.maxSeats), "starter");
    assert.equal(forfaitPourEquipe(PLANS.starter.maxSeats + 1), "pro_business");
    assert.equal(forfaitPourEquipe(PERSONNES_MAX_SIMULATEUR), "pro_business");
    assert.equal(forfaitPourEquipe(PERSONNES_MAX_SIMULATEUR + 1), null);
  });

  test("la part d'un mois plein suit la grille", () => {
    const mensuel = prixMensuelCents("starter", 5)!;
    assert.equal(commissionMensuelleCents("starter", 5), Math.round((mensuel * COMMISSION_POURCENT) / 100));
    assert.equal(commissionMensuelleCents("enterprise", 30), null);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// L'affiliation est retirée (25/11/2026)
// ═══════════════════════════════════════════════════════════════════════════
//
// « Enlève l'affiliation. » NØDE OS s'installe chez le client, sur devis : il
// n'y a plus d'abonnement sur lequel verser une part.

describe("l'affiliation n'est plus proposée", () => {
  test("ni page, ni questionnaire, ni simulateur", () => {
    for (const f of [
      "src/app/affiliation",
      "src/components/parrainage/candidature-affilie.tsx",
      "src/components/parrainage/questionnaire.tsx",
      "src/components/vitrine/simulateur-commission.tsx",
    ]) {
      assert.equal(existsSync(path.join(process.cwd(), f)), false, f);
    }
  });

  test("aucun lien public n'y mène : barre du haut, pied, plan du site, chemins ouverts", () => {
    for (const f of [
      "src/components/vitrine/entete.tsx",
      "src/components/vitrine/gabarit.tsx",
      "src/app/sitemap.ts",
      "src/proxy.ts",
      "src/config/nouveautes.ts",
    ]) {
      assert.doesNotMatch(lire(f), /["`}]\/affiliation/, f);
    }
  });

  test("les conditions générales n'ont plus d'article sur l'affiliation", () => {
    const cgv = lire("src/app/(legal)/conditions-generales/page.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(cgv, /affili|commission|config\/parrainage/i);
    // Les articles se suivent sans trou, de 1 à 14.
    const numeros = [...cgv.matchAll(/<Section titre="(\d+)\. /g)].map((m) => Number(m[1]));
    assert.deepEqual(numeros, Array.from({ length: 14 }, (_, i) => i + 1));
  });

  test("la route publique refuse toute candidature, sans rien enregistrer", () => {
    const route = lire("src/app/api/affiliation/route.ts");
    assert.match(route, /status: 410/);
    assert.doesNotMatch(route, /enregistrerCandidature/);
  });

  test("les anciennes adresses mènent à l'accueil, pas à une erreur", () => {
    const config = lire("next.config.ts");
    assert.match(config, /source: "\/affiliation", destination: "\/", permanent: true/);
    assert.match(config, /source: "\/affiliation\/:reste\*", destination: "\/", permanent: true/);
  });
});
