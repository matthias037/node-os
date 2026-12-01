import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  DETAILS,
  LOGICIELS,
  NOMS_COURTS,
  PILIERS,
  QUESTIONS,
  REMPLACEMENTS,
  REVERSIBILITE,
  SECTEURS,
  SOCLE,
  coursDe,
  coutsDe,
  descriptionCourte,
  ecransDe,
  secteursDe,
} from "@/config/vitrine";
import sitemap from "@/app/sitemap";
import { CONNECTEURS, IA_ACT, RGPD } from "@/config/confiance";
import { apps } from "@/config/apps.config";
import { FEATURE_BY_APP_ID, planAllows } from "@/config/plans";
import { RESSOURCES_ERP } from "@/config/erp";
import { appDe } from "@/components/vitrine/icones";

/**
 * La page publique — ce qu'elle affirme doit exister.
 *
 * La règle de la vitrine (`docs/brief-vitrine.md`) : ne présenter que ce qui
 * est livrable, et pouvoir pointer dans le code chaque affirmation. Ces tests
 * en vérifient la partie mécanique : chaque logiciel du catalogue est présenté,
 * chaque logiciel présenté existe au catalogue, chaque métier ne cite que des
 * logiciels réels, et le forfait annoncé est bien celui qui l'ouvre.
 */

describe("les logiciels de la vitrine", () => {
  test("les identifiants sont uniques et servent d'ancres", () => {
    const ids = LOGICIELS.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z]+$/, id);
  });

  test("chaque application active du catalogue est présentée", () => {
    const presentes = new Set(LOGICIELS.map((l) => appDe(l.id)));
    for (const app of apps.filter((a) => a.status === "active")) {
      assert.ok(presentes.has(app.id), `${app.id} est active au catalogue mais absente de la vitrine`);
    }
  });

  test("chaque logiciel présenté existe au catalogue — sauf la borne, qui est une fonction des RH", () => {
    const catalogue = new Set(apps.map((a) => a.id));
    for (const l of LOGICIELS) {
      if (l.id === "pointage") continue;
      assert.ok(catalogue.has(appDe(l.id)), `${l.id} n'existe pas au catalogue`);
      assert.equal(apps.find((a) => a.id === appDe(l.id))?.status, "active", `${l.id} n'est pas active`);
    }
  });

  test("le forfait annoncé « dès … » est bien celui qui ouvre le logiciel", () => {
    for (const l of LOGICIELS) {
      const feature = l.id === "pointage" ? "rh" : FEATURE_BY_APP_ID[appDe(l.id)];
      assert.ok(feature, `${l.id} : aucune fonctionnalité de forfait`);
      assert.ok(planAllows(l.forfait, feature), `${l.id} annoncé dès ${l.forfait}, mais ce forfait ne l'ouvre pas`);
      // Et pas un forfait plus haut que nécessaire : on n'annonce pas « dès
      // Pro Business » un logiciel que le Starter contient.
      const inferieur = ({ starter: "freemium", pro_business: "starter", enterprise: "pro_business" } as const)[
        l.forfait as "starter" | "pro_business" | "enterprise"
      ];
      if (inferieur) {
        assert.ok(!planAllows(inferieur, feature), `${l.id} est déjà ouvert dès ${inferieur}`);
      }
    }
  });
});

describe("les métiers", () => {
  test("chaque métier ne cite que des logiciels présentés, sans doublon", () => {
    const ids = new Set(LOGICIELS.map((l) => l.id));
    for (const s of SECTEURS) {
      assert.ok(s.logiciels.length >= 3, `${s.id} : trop peu de logiciels`);
      assert.equal(new Set(s.logiciels).size, s.logiciels.length, `${s.id} : doublon`);
      for (const id of s.logiciels) assert.ok(ids.has(id), `${s.id} cite ${id}, qui n'existe pas`);
      assert.equal(s.exemples.length, 4, `${s.id} : quatre usages attendus`);
    }
  });

  test("les identifiants de métiers sont uniques", () => {
    const ids = SECTEURS.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("les écrans annoncés", () => {
  test("la vitrine compte exactement les écrans du registre ERP, avec leurs noms", () => {
    // ⚠️  La page affiche ce nombre (« Ses 16 écrans ») ET le texte dit « seize » :
    //     un écran fusionné ou oublié dans la vitrine rend les deux visiblement
    //     contradictoires. C'est arrivé — « Clients & fournisseurs » comptait
    //     pour un.
    const erp = DETAILS.find((d) => d.module === "ERP");
    assert.ok(erp);
    const noms = erp.poles.flatMap((p) => p.ecrans.map((e) => e.nom));
    assert.equal(noms.length, RESSOURCES_ERP.length);
    const registre = new Set(RESSOURCES_ERP.map((r) => r.libelle));
    for (const nom of noms) assert.ok(registre.has(nom), `« ${nom} » n'est pas un écran du registre ERP`);
  });
});

describe("les pages par logiciel", () => {
  test("chaque logiciel a un nom court, une formation intégrée et au moins un métier", () => {
    for (const l of LOGICIELS) {
      assert.ok(NOMS_COURTS[l.id], `${l.id} : pas de nom court`);
      assert.ok(coursDe(l.id), `${l.id} : aucune formation « logiciel-… » ne lui correspond`);
      assert.ok(secteursDe(l.id).length >= 1, `${l.id} : aucun métier ne le cite`);
    }
  });

  test("les écrans détaillés existent pour les modules qui en ont, et pour eux seuls", () => {
    for (const id of ["crm", "erp", "rh", "projets", "sessions", "autopilot", "conversation"]) {
      assert.ok(ecransDe(id).length > 0, id);
    }
    for (const id of ["mail", "marketseek", "growth", "pointage"]) assert.equal(ecransDe(id).length, 0, id);
  });

  test("les coûts en crédits : la borne et les discussions n'en ont aucun, les autres au moins un", () => {
    assert.equal(coutsDe("pointage").length, 0);
    assert.equal(coutsDe("discussions").length, 0);
    for (const l of LOGICIELS) {
      if (l.id === "pointage" || l.id === "discussions") continue;
      assert.ok(coutsDe(l.id).length >= 1, `${l.id} : aucun coût trouvé`);
    }
  });

  test("la description d'une page tient dans ce qu'un moteur affiche", () => {
    for (const l of LOGICIELS) {
      const d = descriptionCourte(l);
      assert.ok(d.length <= 160, `${l.id} : ${d.length} caractères`);
      assert.ok(!/\s…$/.test(d), `${l.id} : espace avant les points de suspension`);
    }
  });

  test("le plan du site liste la liste et chaque logiciel", () => {
    const urls = sitemap().map((e) => e.url);
    assert.ok(urls.some((u) => u.endsWith("/logiciels")));
    for (const l of LOGICIELS) {
      assert.ok(urls.some((u) => u.endsWith(`/logiciels/${l.id}`)), `${l.id} absent du plan du site`);
    }
  });
});

describe("la page confiance et conformité", () => {
  // Les pages publiques vers lesquelles un engagement peut renvoyer. Un lien
  // vers une page absente ou privée enverrait le lecteur sur /login au moment
  // précis où il vérifie qu'on tient parole.
  const PAGES_PUBLIQUES = new Set([
    "/mentions-legales",
    "/politique-confidentialite",
    "/conditions-generales",
    "/cookies",
    "/sous-traitants",
    "/newsletter/desinscription",
  ]);

  test("chaque preuve RGPD renvoie vers une page publique du site", () => {
    for (const e of RGPD) {
      if (!e.preuve) continue;
      assert.ok(PAGES_PUBLIQUES.has(e.preuve.href), `${e.titre} → ${e.preuve.href}`);
    }
    assert.ok(RGPD.length >= 8);
  });

  test("les connecteurs portent chacun un état, et les trois états existent", () => {
    const etats = new Set(CONNECTEURS.map((c) => c.etat));
    for (const e of ["tourne", "bientot", "absent"]) assert.ok(etats.has(e as never), e);
    // Les connecteurs Google ne sont PAS « en service » tant que la synchronisation
    // n'a pas été constatée sur un site client (voir config/confiance.ts).
    const google = CONNECTEURS.find((c) => /Google Agenda/.test(c.nom));
    assert.equal(google?.etat, "bientot");
  });

  test("l'AI Act cite ses articles, et la formation compte les sept cours", () => {
    assert.ok(IA_ACT.length >= 6);
    const art4 = IA_ACT.find((p) => p.article === "Article 4");
    assert.ok(art4 && /7 formations/.test(art4.texte), "l'article 4 doit compter les formations IA");
    const urls = sitemap().map((e) => e.url);
    assert.ok(urls.some((u) => u.endsWith("/confiance")));
  });
});

describe("ce que le logiciel remplace, et ce qui répond à « et si l'éditeur s'arrête ? »", () => {
  test("chaque besoin renvoie à un logiciel présenté, une seule fois", () => {
    const ids = new Set(LOGICIELS.map((l) => l.id));
    assert.ok(REMPLACEMENTS.length >= 6);
    for (const r of REMPLACEMENTS) assert.ok(ids.has(r.logiciel), `${r.besoin} → ${r.logiciel}`);
    const cites = REMPLACEMENTS.map((r) => r.logiciel);
    assert.equal(new Set(cites).size, cites.length, "un logiciel ne remplace pas deux fois le même outil");
    // Une catégorie, jamais une marque : la comparaison doit rester objective.
    for (const r of REMPLACEMENTS) assert.match(r.outil, /^un[e]? /, r.outil);
  });

  test("la réversibilité renvoie vers des pages publiques, et la question a sa réponse", () => {
    const publiques = new Set(["/confiance", "/conditions-generales", "/politique-confidentialite", "/sous-traitants"]);
    assert.equal(REVERSIBILITE.length, 4);
    for (const r of REVERSIBILITE) {
      if (r.lien) assert.ok(publiques.has(r.lien.href), `${r.titre} → ${r.lien.href}`);
    }
    assert.ok(QUESTIONS.some((q) => /cessait son activité/.test(q.q)), "la question « et si l'éditeur cessait son activité ? » manque");
  });
});

describe("le reste de la page", () => {
  test("les piliers renvoient vers des ancres de la page", () => {
    assert.equal(PILIERS.length, 3);
    for (const p of PILIERS) assert.match(p.ancre, /^#[a-z]+$/, p.titre);
  });

  test("le socle a quatre entrées, et la paie n'apparaît nulle part", () => {
    assert.equal(SOCLE.length, 4);
    const texte = JSON.stringify({ LOGICIELS, SECTEURS, SOCLE, DETAILS });
    assert.ok(!/bulletin/i.test(texte), "la paie ne doit jamais figurer en vitrine");
  });

  test("la page d'accueil garde la balise qui prouve à Google que le site est à nous", () => {
    // La retirer fait PERDRE la propriété dans la Search Console — et avec
    // elle la validation de l'application chez Google, qui s'appuie dessus.
    const accueil = readFileSync(path.join(import.meta.dirname, "..", "src/app/page.tsx"), "utf8");
    const bloc = /export const metadata: Metadata = \{([\s\S]*?)\n\};/.exec(accueil);
    assert.ok(bloc, "les métadonnées de la page d'accueil sont introuvables");
    assert.match(bloc[1], /verification: \{ google: "[A-Za-z0-9_-]{43}" \}/);
    // Et la page reste proposée aux moteurs de recherche : sans cela, la
    // balise prouverait la propriété d'un site que Google ne lit pas.
    assert.match(bloc[1], /robots: \{ index: true, follow: true \}/);
  });
});

describe("la facture électronique, telle que la page la présente", async () => {
  const { FACTURE_ELECTRONIQUE, LOGICIEL_FACTURE, LIMITES } = await import("@/config/vitrine");
  const { decrireEtat } = await import("@/lib/facturation-electronique/etats");
  const { SOUS_TRAITANTS } = await import("@/config/legal");
  const { readFileSync } = await import("node:fs");

  test("les étapes de l'extrait sont de VRAIES étapes du produit, dans un ordre qui avance", () => {
    // Un code inconnu de `etats.ts` retombe sur le code brut, de rang 0 : la page
    // afficherait « fr:999 » à un visiteur. Chaque étape doit donc être connue,
    // et la suite doit progresser — une facture n'est pas encaissée avant d'être émise.
    let precedent = -1;
    for (const e of FACTURE_ELECTRONIQUE.etapesExtrait) {
      const d = decrireEtat(e.code);
      assert.notEqual(d.libelle, e.code, `${e.code} n'est pas une étape connue`);
      assert.ok(d.rang > precedent, `${e.code} (${d.rang}) ne suit pas l'étape précédente (${precedent})`);
      precedent = d.rang;
    }
    assert.equal(decrireEtat(FACTURE_ELECTRONIQUE.etapesExtrait.at(-1)!.code).ton, "succes");
  });

  test("elle est portée par l'ERP, et ouverte par le forfait qui ouvre l'ERP — jamais le Freemium", () => {
    assert.equal(LOGICIEL_FACTURE.id, "erp");
    assert.equal(planAllows(LOGICIEL_FACTURE.forfait, "erp"), true);
    assert.equal(planAllows("freemium", "erp"), false);
    assert.ok(LOGICIEL_FACTURE.points.some((p) => /lectronique/.test(p)));
  });

  test("la plateforme citée figure à la liste publique des sous-traitants", () => {
    // La page renvoie vers /sous-traitants pour dire « qui reçoit quoi » : la
    // plateforme nommée ici doit y être, sinon le lien ne prouve rien.
    assert.ok(
      SOUS_TRAITANTS.some((st) => st.nom.includes(FACTURE_ELECTRONIQUE.plateforme.nom)),
      `${FACTURE_ELECTRONIQUE.plateforme.nom} absente de SOUS_TRAITANTS`,
    );
  });

  test("la page ne se dit ni agréée ni certifiée, et n'annonce plus que la fonction manque", () => {
    const vitrine = readFileSync(new URL("../src/config/vitrine.ts", import.meta.url), "utf8");
    const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
    // L'ancienne limite disait l'INVERSE de la réalité depuis le 18/09/2026.
    assert.ok(!LIMITES.some((l) => /n'est pas encore généré/.test(l.texte)));
    // « NØDE OS n'est pas une plateforme agréée » doit rester écrit en clair…
    assert.match(vitrine, /NØDE OS n'est pas (lui-même )?une plateforme agréée/);
    // …et aucune phrase ne doit prêter le statut à l'éditeur ou à son logiciel.
    for (const source of [vitrine, page]) {
      assert.doesNotMatch(source, /NØDE OS (est|,) (une |la )?(plateforme agréée|solution (agréée|certifiée))/i);
      assert.doesNotMatch(source, /logiciel (agréé|certifié) (par|DGFiP)/i);
    }
  });

  test("ce que la fonction ne fait PAS encore est dit : particuliers, devises, avoirs reçus", () => {
    const limite = LIMITES.find((l) => /facture électronique/i.test(l.titre));
    assert.ok(limite, "la limite de la facture électronique a disparu");
    for (const mot of [/particuliers/, /devise/, /avoir/]) assert.match(limite!.texte, mot);
  });
});

describe("le logotype « Solution compatible » de la DGFiP", async () => {
  const { LABEL_SOLUTION_COMPATIBLE: LABEL, FACTURE_ELECTRONIQUE, LIMITES } = await import("@/config/vitrine");
  const { readFileSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
  const fichier = readFileSync(new URL(`../public${LABEL.fichier}`, import.meta.url));

  test("le fichier servi est CELUI de l'État, à l'octet près", () => {
    // La charte interdit toute modification. Un fichier recompressé, recadré ou
    // détouré « pour faire plus propre » change d'empreinte, et s'arrête ici.
    assert.equal(createHash("sha256").update(fichier).digest("hex"), LABEL.empreinte);
  });

  test("les dimensions annoncées sont celles du fichier : l'image n'est ni étirée ni aplatie", () => {
    // Un JPEG porte ses dimensions dans son segment SOF (0xFFC0 à 0xFFC2).
    let i = 2;
    let lues: { largeur: number; hauteur: number } | null = null;
    while (i < fichier.length && !lues) {
      const marque = fichier[i + 1];
      const taille = fichier.readUInt16BE(i + 2);
      if (marque >= 0xc0 && marque <= 0xc2) {
        lues = { hauteur: fichier.readUInt16BE(i + 5), largeur: fichier.readUInt16BE(i + 7) };
      }
      i += 2 + taille;
    }
    assert.deepEqual(lues, { largeur: LABEL.largeur, hauteur: LABEL.hauteur });
    // La page passe ces deux nombres, et laisse la hauteur suivre la largeur.
    assert.match(page, /width=\{LABEL_SOLUTION_COMPATIBLE\.largeur\}/);
    assert.match(page, /height=\{LABEL_SOLUTION_COMPATIBLE\.hauteur\}/);
  });

  test("il ne s'affiche jamais sous la taille minimale de la charte (X ≥ 12 px)", () => {
    const xAffiche = (LABEL.x * LABEL.largeurAffichee) / LABEL.largeur;
    assert.ok(xAffiche >= LABEL.xMinimal, `bandeau affiché à ${xAffiche.toFixed(1)} px`);
    // Même sur le plus étroit des téléphones visés (320 px, gouttières de la page
    // et carte déduites : 2 × 20 + 2 × 16 + 2), `max-w-full` ne doit pas le
    // faire passer sous le minimum.
    const largeurAuPire = Math.min(LABEL.largeurAffichee, 320 - 40 - 34);
    assert.ok((LABEL.x * largeurAuPire) / LABEL.largeur >= LABEL.xMinimal);
  });

  test("ni plus grand que ce que le fichier permet : au-delà, le logotype de l'État serait flou", () => {
    // Un écran à double densité demande deux pixels de fichier par pixel affiché.
    // Il n'existe pas de fichier officiel plus fin : on s'arrête à la moitié.
    assert.ok(LABEL.largeurAffichee * 2 <= LABEL.largeur, `${LABEL.largeurAffichee} px pour un fichier de ${LABEL.largeur}`);
  });

  test("ni arrondi, ni ombre, ni filtre, ni rotation sur l'image — et toujours sur fond blanc", () => {
    const balise = page.match(/<img\s[^>]*LABEL_SOLUTION_COMPATIBLE\.fichier[\s\S]*?\/>/);
    assert.ok(balise, "le logotype n'est plus sur la page");
    assert.doesNotMatch(balise![0], /rounded|shadow|opacity|grayscale|invert|blur|rotate|scale-|dark:/);
    // La carte qui le porte prolonge son cartouche : blanche, sans jeton de thème,
    // et sans ombre — c'est le contraste avec la section qui le rend visible.
    const position = page.indexOf(balise![0]);
    const carte = page.slice(page.lastIndexOf("<figure", position), position);
    assert.match(carte, /bg-white/);
    assert.doesNotMatch(carte, /dark:bg-|shadow|bg-(surface|canvas|accent)/);
  });

  test("il est accompagné de sa mention, de sa portée, et de la plateforme qui le rend légitime", () => {
    assert.equal(LABEL.mention, "solution compatible facturation électronique");
    assert.match(page, /LABEL_SOLUTION_COMPATIBLE\.mention/);
    assert.match(page, /LABEL_SOLUTION_COMPATIBLE\.portee/);
    // Le label s'apprécie fonction par fonction : envoi et réception, rien de plus.
    assert.match(LABEL.portee, /envoi/);
    assert.match(LABEL.portee, /réception/);
    assert.doesNotMatch(LABEL.portee, /particuliers|reporting|déclaration/i);
    // La condition du label — être raccordé à une plateforme agréée — tient à elle.
    assert.match(FACTURE_ELECTRONIQUE.plateforme.qualite, /immatriculée/);
    // Et ce que le label ne couvre pas reste dit plus bas sur la page.
    assert.ok(LIMITES.some((l) => /particuliers/.test(l.texte)));
  });

  test("la charte citée est celle de l'administration", () => {
    assert.match(LABEL.charte, /^https:\/\/www\.impots\.gouv\.fr\//);
  });
});

describe("le nom d'un forfait au milieu d'une phrase", async () => {
  const { forfaitEnPhrase } = await import("@/config/vitrine");
  test("garde sa majuscule : « dès Starter », jamais « dès starter »", () => {
    assert.equal(forfaitEnPhrase("starter"), "dès Starter");
    assert.equal(forfaitEnPhrase("freemium"), "dès le Freemium");
  });
});

describe("la page d'accueil symétrique (16/10/2026) : chaque tuile a son icône", async () => {
  const { CONTROLES, FACTURE_ELECTRONIQUE, IA_CAPACITES, PREUVES } = await import("@/config/vitrine");
  const icones = await import("@/components/vitrine/icones");
  const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");

  // Les icônes sont trouvées par le TITRE de l'entrée. Une entrée ajoutée ou
  // renommée que plus aucun motif ne reconnaît recevrait l'étoile par défaut,
  // en silence : elle s'arrête ici.
  const listes = [
    ["la facture électronique", FACTURE_ELECTRONIQUE.points, icones.ICONES_FACTURE],
    ["l'intelligence artificielle", IA_CAPACITES, icones.ICONES_IA],
    ["les preuves", PREUVES, icones.ICONES_PREUVES],
    ["et si l'éditeur s'arrêtait", REVERSIBILITE, icones.ICONES_REVERSIBILITE],
    ["qui voit quoi", CONTROLES, icones.ICONES_CONTROLES],
  ] as const;

  for (const [nom, entrees, table] of listes) {
    test(`${nom} : une icône par entrée, jamais deux fois la même`, () => {
      const trouvees = entrees.map((e: { titre: string }) => icones.iconeDe(e.titre, table));
      entrees.forEach((e: { titre: string }, i: number) =>
        assert.notEqual(trouvees[i], icones.ICONE_PAR_DEFAUT, `« ${e.titre} » n'a pas d'icône`),
      );
      assert.equal(new Set(trouvees).size, trouvees.length, `${nom} : deux entrées ont la même icône`);
    });
  }

  test("chacune des trois raisons a son icône et sa couleur, par son ancre", () => {
    for (const p of PILIERS) assert.ok(icones.VISUELS_PILIERS[p.ancre], `${p.ancre} sans visuel`);
    assert.equal(new Set(PILIERS.map((p) => icones.VISUELS_PILIERS[p.ancre].teinte)).size, PILIERS.length);
  });

  test("une grille de tuiles ne met jamais deux fois la même couleur côte à côte", () => {
    // Huit teintes pour huit capacités de l'IA, la plus longue des grilles.
    assert.ok(icones.TEINTES.length >= IA_CAPACITES.length);
    assert.equal(new Set(icones.TEINTES).size, icones.TEINTES.length);
  });

  test("le film du héros : muet au départ, son au choix, dit fictif, léger, et calme si on le demande", () => {
    // 21/10/2026 : le film de lancement (méthode cinetic) remplace l'écran fixe.
    assert.match(page, /<VideoDemo /, "le film a quitté le héros");
    const racine = path.join(import.meta.dirname, "..");
    const video = readFileSync(path.join(racine, "src/components/vitrine/video-demo.tsx"), "utf8");
    for (const attribut of ["muted", "loop", "playsInline", "poster=", "Activer le son", "Lire le film"]) assert.ok(video.includes(attribut), attribut);
    assert.match(video, /prefers-reduced-motion/);
    assert.match(video, /données fictives/);
    for (const f of ["public/videos/nodeos-lancement.mp4", "public/videos/nodeos-lancement.jpg"]) {
      const taille = statSync(path.join(racine, f)).size;
      assert.ok(taille > 0 && taille < 6 * 1024 * 1024, `${f} : ${taille} octets`);
    }
  });
});
