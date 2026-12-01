import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RESSOURCES_ERP, type ChampErp, type RessourceErp } from "@/config/erp";
import { TOUTES_RESSOURCES } from "@/config/ressources";
import { METIERS, type MetierId } from "@/config/metiers";
import { completerCommeLEcran } from "@/lib/atelier/comme-l-ecran";
import { genreDoctype } from "@/lib/erp/liens";
import { ligneIncomplete, nomFige } from "@/lib/erp/saisie";
import { ecransDuMetier } from "@/lib/metier/composition";
import { ressourcePourLeMetier } from "@/lib/metier/mots";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * L'atelier : postes de travail, opérations, gammes, et le coût de revient
 * d'une pièce (12/10/2026).
 *
 * Choisi par le propriétaire comme premier métier à approfondir : l'usinage.
 * Constat de départ : les fiches de travail demandaient une opération et un
 * poste qu'aucun écran ne permettait de créer. Ces essais fixent :
 *
 *   • les trois écrans, et ce qu'ERPNext exige d'eux — relevé sur un vrai
 *     site, pas supposé (un poste se nomme par son champ, une opération se
 *     nomme à la création, une gamme sans poste casse la nomenclature) ;
 *   • la gamme sur la nomenclature : les deux champs et la table vide, sans
 *     lesquels ERPNext ne recopie rien ;
 *   • ce qu'ERPNext CALCULE est montré, jamais saisi ni renvoyé ;
 *   • un atelier et un négociant créent des articles STOCKÉS — à l'écran, à la
 *     volée depuis une ligne, et par l'assistant.
 *
 * Aucun de ces essais ne parle à ERPNext : ce qu'il fait de ces documents a
 * été mesuré à part, sur un vrai site.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const ecran = (slug: string): RessourceErp => {
  const r = RESSOURCES_ERP.find((x) => x.slug === slug);
  assert.ok(r, `l'ERP a un écran « ${slug} »`);
  return r;
};
const champsDe = (r: RessourceErp): ChampErp[] => [...r.champs, ...(r.champsOptionnels ?? [])];
const champ = (r: RessourceErp, nom: string): ChampErp => {
  const c = champsDe(r).find((x) => x.nom === nom);
  assert.ok(c, `« ${r.slug} » déclare le champ ${nom}`);
  return c;
};

const postes = ecran("postes-travail");
const operations = ecran("operations");
const gammes = ecran("gammes");
const nomenclatures = ecran("nomenclatures");
const articles = ecran("articles");
const devis = ecran("devis");

// ── Les trois écrans ──────────────────────────────────────────────────────

describe("les trois écrans de l'atelier", () => {
  test("postes, opérations et gammes : dans le pôle Production, sur les doctypes d'ERPNext", () => {
    assert.deepEqual(
      [postes, operations, gammes].map((r) => [r.slug, r.doctype, r.pole, r.soumettable]),
      [
        ["postes-travail", "Workstation", "production", false],
        ["operations", "Operation", "production", false],
        ["gammes", "Routing", "production", false],
      ],
    );
  });

  test("ils précèdent la nomenclature dans le menu : on décrit COMMENT avant de dire DE QUOI", () => {
    const production = RESSOURCES_ERP.filter((r) => r.pole === "production").map((r) => r.slug);
    assert.deepEqual(production, ["postes-travail", "operations", "gammes", "nomenclatures", "ordres-fabrication", "fiches-travail"]);
  });

  test("chaque adresse reste unique à travers tous les logiciels", () => {
    const slugs = TOUTES_RESSOURCES.map((r) => r.slug);
    assert.equal(new Set(slugs).size, slugs.length);
  });

  test("chacun a un nom français accordable, pour les gestes groupés", () => {
    assert.deepEqual(genreDoctype("Workstation"), { un: "poste de travail", des: "postes de travail", feminin: false });
    assert.deepEqual(genreDoctype("Operation"), { un: "opération", des: "opérations", feminin: true });
    assert.deepEqual(genreDoctype("Routing"), { un: "gamme", des: "gammes", feminin: true });
  });

  test("un poste se nomme par son champ, et son coût se saisit en quatre parts", () => {
    const nom = champ(postes, "workstation_name");
    assert.equal(nom.requis, true);
    assert.equal(nom.type, "texte");
    for (const part of ["hour_rate_labour", "hour_rate_electricity", "hour_rate_consumable", "hour_rate_rent"]) {
      assert.equal(champ(postes, part).type, "montant", part);
      assert.notEqual(champ(postes, part).requis, true, part);
    }
    // ERPNext exige une capacité, et pose 1 quand elle manque : l'écran la propose à 1.
    assert.equal(champ(postes, "production_capacity").defaut, 1);
  });

  test("une opération se NOMME à la création : c'est le champ `name` qui part", () => {
    const nom = champ(operations, "name");
    assert.equal(nom.requis, true);
    assert.equal(operations.champs[0].nom, "name");
    const poste = champ(operations, "workstation");
    assert.equal(poste.lien, "Workstation");
    assert.notEqual(poste.requis, true);
  });

  test("une gamme est une suite d'opérations : opération, poste, minutes", () => {
    assert.equal(champ(gammes, "routing_name").requis, true);
    assert.equal(gammes.lignes?.champ, "operations");
    assert.deepEqual(
      gammes.lignes?.colonnes.map((c) => [c.nom, c.type, c.lien ?? null, c.requis ?? false]),
      [
        ["operation", "lien", "Operation", false],
        ["workstation", "lien", "Workstation", true],
        ["time_in_mins", "nombre", null, true],
        // La taille du lot d'une opération « par lots » (17/10/2026).
        ["batch_size", "nombre", null, false],
        // Le réglage, compté une fois par ordre (GPAO, 16/10/2026).
        ["fixed_time", "case", null, false],
      ],
    );
    // La première colonne décide des lignes gardées : c'est l'opération.
    assert.equal(gammes.lignes?.colonnes[0].nom, "operation");
    assert.equal(gammes.champDesactivation, "disabled");
  });

  test("depuis une ligne de gamme, une opération ou un poste se crée à la volée avec ce qu'ERPNext exige", () => {
    const [operation, poste] = gammes.lignes!.colonnes;
    assert.deepEqual(operation.creationRapide?.construire?.("Tournage"), { name: "Tournage" });
    assert.equal(operation.creationRapide?.champNom, "name");
    assert.deepEqual(poste.creationRapide?.construire?.("Tour CN"), { workstation_name: "Tour CN" });
    assert.deepEqual(champ(operations, "workstation").creationRapide?.construire?.("Tour CN"), { workstation_name: "Tour CN" });
  });

  test("chaque écran dit quoi faire quand il est vide", () => {
    for (const r of [postes, operations, gammes]) {
      assert.match(r.vide.titre, /^Aucun/, r.slug);
      assert.ok(r.vide.description.length > 30, r.slug);
      assert.ok(r.description.length > 20, r.slug);
    }
  });
});

// ── Ce qu'ERPNext calcule ─────────────────────────────────────────────────

describe("ce qu'ERPNext calcule est montré, jamais saisi", () => {
  test("le coût horaire d'un poste, et les trois coûts d'une nomenclature", () => {
    assert.deepEqual(postes.champsCalcules?.map((c) => [c.nom, c.type]), [
      ["hour_rate", "montant"],
      // La somme des horaires du poste (GPAO, 16/10/2026) : sa capacité.
      ["total_working_hours", "nombre"],
    ]);
    assert.deepEqual(
      nomenclatures.champsCalcules?.map((c) => [c.nom, c.libelle, c.type]),
      [
        ["raw_material_cost", "Coût matière", "montant"],
        ["operating_cost", "Coût des opérations", "montant"],
        ["total_cost", "Coût de revient", "montant"],
      ],
    );
  });

  test("une valeur calculée n'est jamais AUSSI un champ du formulaire, sur aucun écran", () => {
    for (const r of TOUTES_RESSOURCES) {
      const saisis = new Set(champsDe(r).map((c) => c.nom));
      for (const c of r.champsCalcules ?? []) {
        assert.ok(!saisis.has(c.nom), `${r.slug} : « ${c.nom} » serait saisi ET calculé`);
        assert.equal(c.requis, undefined, `${r.slug} / ${c.nom}`);
        assert.equal(c.serialiser, undefined, `${r.slug} / ${c.nom}`);
      }
    }
  });

  test("la fiche les affiche à la suite des champs ; le formulaire ne les lit nulle part", () => {
    const fiche = sansCommentaires(lire("src/components/erp/document-view.tsx"));
    assert.match(
      fiche,
      /const champsAffiches: ChampErp\[\] = \[\s*\.\.\.ressource\.champs,\s*\.\.\.\(ressource\.champsOptionnels \?\? \[\]\),\s*\.\.\.\(ressource\.champsCalcules \?\? \[\]\),\s*\];/,
    );
    assert.doesNotMatch(lire("src/components/erp/formulaire-view.tsx"), /champsCalcules/);
    // Ni l'assistant, qui écrit comme l'écran.
    assert.doesNotMatch(lire("src/lib/atelier/comme-l-ecran.ts"), /champsCalcules/);
  });
});

// ── La gamme sur la nomenclature ──────────────────────────────────────────

describe("la gamme d'une nomenclature", () => {
  const gamme = champ(nomenclatures, "routing");

  test("un lien facultatif vers une gamme active", () => {
    assert.equal(gamme.type, "lien");
    assert.equal(gamme.lien, "Routing");
    assert.deepEqual(gamme.filtresLien, { disabled: 0 });
    assert.notEqual(gamme.requis, true);
    assert.ok(nomenclatures.champsOptionnels?.some((c) => c.nom === "routing"));
  });

  test("choisie, elle part avec `with_operations` ET une table vide — sans quoi ERPNext ne recopie rien", () => {
    assert.deepEqual(gamme.serialiser?.("Gamme axe"), { routing: "Gamme axe", with_operations: 1, operations: [] });
  });

  test("retirée, tout repart à zéro : ni gamme, ni opérations d'avant", () => {
    for (const vide of ["", null, undefined]) {
      assert.deepEqual(gamme.serialiser?.(vide), { routing: "", with_operations: 0, operations: [] }, JSON.stringify(vide));
    }
  });

  test("la liste des composants n'a pas bougé", () => {
    assert.equal(nomenclatures.lignes?.champ, "items");
    assert.deepEqual(nomenclatures.lignes?.colonnes.map((c) => c.nom), ["item_code", "qty"]);
    assert.deepEqual(nomenclatures.champs.map((c) => c.nom), ["item", "quantity"]);
  });

  test("un article dit ce qu'il coûte : c'est ce que la nomenclature lit pour la matière", () => {
    const cout = champ(articles, "valuation_rate");
    assert.equal(cout.type, "montant");
    assert.notEqual(cout.requis, true);
    assert.match(cout.aide ?? "", /coût de revient/);
    assert.ok(articles.champsOptionnels?.some((c) => c.nom === "valuation_rate"));
  });
});

// ── Les règles de saisie ──────────────────────────────────────────────────

describe("une ligne gardée est complète", () => {
  const colonnes = gammes.lignes!.colonnes;

  test("toutes complètes : rien à dire", () => {
    assert.equal(ligneIncomplete(colonnes, [{ operation: "Tournage", workstation: "Tour CN", time_in_mins: 30 }]), null);
    assert.equal(ligneIncomplete(colonnes, []), null);
  });

  test("un poste manquant est dit à la bonne ligne", () => {
    const lignes = [
      { operation: "Tournage", workstation: "Tour CN", time_in_mins: 30 },
      { operation: "Fraisage", workstation: "", time_in_mins: 12 },
    ];
    assert.equal(ligneIncomplete(colonnes, lignes), "Ligne 2 : poste est à renseigner.");
    assert.equal(ligneIncomplete(colonnes, [{ operation: "Fraisage", workstation: "   ", time_in_mins: 12 }]), "Ligne 1 : poste est à renseigner.");
    assert.equal(ligneIncomplete(colonnes, [{ operation: "Fraisage", time_in_mins: 12 }]), "Ligne 1 : poste est à renseigner.");
  });

  test("zéro minute n'est pas un temps d'opération", () => {
    for (const temps of [0, "0", "", null, undefined, -5, "abc"]) {
      assert.equal(
        ligneIncomplete(colonnes, [{ operation: "Tournage", workstation: "Tour CN", time_in_mins: temps }]),
        "Ligne 1 : minutes est à renseigner.",
        JSON.stringify(temps),
      );
    }
    assert.equal(ligneIncomplete(colonnes, [{ operation: "Tournage", workstation: "Tour CN", time_in_mins: "12,5".replace(",", ".") }]), null);
    assert.equal(ligneIncomplete(colonnes, [{ operation: "Tournage", workstation: "Tour CN", time_in_mins: 0.5 }]), null);
  });

  test("le premier manque trouvé est rendu, dans l'ordre des lignes puis des colonnes", () => {
    const lignes = [
      { operation: "A", workstation: "P", time_in_mins: 1 },
      { operation: "B", workstation: "", time_in_mins: 0 },
      { operation: "C", workstation: "", time_in_mins: 5 },
    ];
    assert.equal(ligneIncomplete(colonnes, lignes), "Ligne 2 : poste est à renseigner.");
  });

  test("une colonne facultative vide ne bloque rien", () => {
    assert.equal(ligneIncomplete(devis.lignes!.colonnes, [{ item_code: "AXE", qty: 0, rate: 0 }]), null);
    assert.equal(ligneIncomplete(nomenclatures.lignes!.colonnes, [{ item_code: "BARRE", qty: 0 }]), null);
  });

  test("seules la gamme et les horaires d'un poste ont des colonnes obligatoires aujourd'hui : rien d'autre ne se durcit", () => {
    const obligatoires = TOUTES_RESSOURCES.flatMap((r) => (r.lignes?.colonnes ?? []).filter((c) => c.requis).map((c) => `${r.slug}/${c.nom}`));
    // Une plage horaire sans début ou sans fin ne compte pas dans la capacité (GPAO, 16/10/2026).
    assert.deepEqual(obligatoires, ["postes-travail/start_time", "postes-travail/end_time", "gammes/workstation", "gammes/time_in_mins"]);
  });

  test("le formulaire ne contrôle que les lignes GARDÉES, et le dit à la place de l'erreur générale", () => {
    const formulaire = sansCommentaires(lire("src/components/erp/formulaire-view.tsx"));
    assert.match(
      formulaire,
      /if \(remplies\.length === 0\) \{\s*trouvees\._lignes = `Ajoutez au moins une ligne[^\n]*\n\s*\} else \{\s*const manque = ligneIncomplete\(ressource\.lignes\.colonnes, remplies\);\s*if \(manque\) trouvees\._lignes = manque;\s*\}/,
    );
  });
});

describe("le nom d'un document nommé à sa création", () => {
  test("il se saisit à la création, et ne se renvoie pas en modification", () => {
    assert.equal(nomFige("name", true), true);
    assert.equal(nomFige("name", false), false);
    for (const autre of ["workstation_name", "routing_name", "item_name", "Name", "names", ""]) {
      assert.equal(nomFige(autre, true), false, autre);
    }
  });

  test("le formulaire ne le montre ni ne l'envoie en modification", () => {
    const formulaire = sansCommentaires(lire("src/components/erp/formulaire-view.tsx"));
    assert.match(formulaire, /if \(nomFige\(champ, modification\)\) continue;/);
    assert.match(formulaire, /ressource\.champs\.filter\(\(champ\) => !nomFige\(champ\.nom, modification\)\)\.map\(/);
  });

  test("un seul écran en dépend : l'opération", () => {
    const nommes = TOUTES_RESSOURCES.filter((r) => champsDe(r).some((c) => c.nom === "name")).map((r) => r.slug);
    assert.deepEqual(nommes, ["operations"]);
  });
});

describe("les refus d'ERPNext propres à l'atelier sont dits en français", () => {
  const api = lire("src/lib/erp/api.ts");
  const table = /const TRADUCTIONS: \{ motif: RegExp; message: string \}\[\] = \[[\s\S]*?\n\];/.exec(api)?.[0] ?? "";
  // Les messages, mot pour mot, relevés sur un vrai ERPNext le 12/10/2026.
  const RELEVES: Array<[string, RegExp]> = [
    ["You can disable this Routing instead of deleting it.", /désactivez-la plutôt que de la supprimer/],
    ["Row 2: Workstation or Workstation Type is mandatory for an operation Fraisage", /n'a pas de poste de travail/],
    ["Please set the document name", /Donnez un nom à ce document/],
  ];
  const motifs = [...table.matchAll(/motif: (\/[^\n]*?\/i),\s*message:\s*(?:\n\s*)?("[^"]*")/g)].map((m) => ({
    // Le motif est relu comme le navigateur le lira.
    motif: new RegExp(m[1].slice(1, m[1].lastIndexOf("/")), "i"),
    message: JSON.parse(m[2]) as string,
  }));

  test("la table se lit, et elle est longue", () => {
    assert.ok(motifs.length >= 10, `${motifs.length} lignes lues`);
  });

  for (const [refus, attendu] of RELEVES) {
    test(`« ${refus.slice(0, 48)}… » : la PREMIÈRE ligne qui s'applique est la sienne`, () => {
      const premiere = motifs.find((t) => t.motif.test(refus));
      assert.ok(premiere, "une ligne s'applique");
      assert.match(premiere.message, attendu);
    });
  }

  test("les refus de lien nomment toujours le document qui se rattache", () => {
    // « Cannot delete or cancel because Workstation … is linked with Operation … »
    // passe par `messageLienExistant`, AVANT cette table.
    assert.ok(api.indexOf("const lien = messageLienExistant(texte);") < api.indexOf("for (const t of TRADUCTIONS)"));
  });
});

// ── Les métiers ───────────────────────────────────────────────────────────

describe("l'atelier, et lui seul, affiche ces écrans", () => {
  const TROIS = ["erp/postes-travail", "erp/operations", "erp/gammes"];

  test("un atelier les voit ; « tout l'ERP » aussi", () => {
    for (const metier of ["atelier", "tout"] as const) {
      for (const e of TROIS) assert.ok(ecransDuMetier(metier).includes(e), `${metier} / ${e}`);
    }
  });

  test("ni un négociant, ni un artisan du bâtiment, ni un cabinet, ni un courtier", () => {
    for (const metier of ["negoce", "batiment", "conseil", "assurance"] as const) {
      for (const e of TROIS) assert.ok(!ecransDuMetier(metier).includes(e), `${metier} / ${e}`);
    }
  });
});

describe("un atelier et un négociant créent des articles stockés", () => {
  const stocke = (r: RessourceErp) => champ(r, "is_stock_item").defaut;
  const AVEC: MetierId[] = ["usinage", "chaudronnerie", "serie", "plasturgie", "agroalimentaire", "carrosserie-industrielle", "atelier", "negoce"];
  const SANS: MetierId[] = ["batiment", "carrosserie", "conseil", "assurance", "tout"];

  test("la case « Article stocké » part cochée pour eux, décochée pour les autres", () => {
    for (const metier of AVEC) assert.equal(stocke(ressourcePourLeMetier(articles, metier)), 1, metier);
    for (const metier of SANS) assert.equal(stocke(ressourcePourLeMetier(articles, metier)), undefined, metier);
    assert.equal(stocke(ressourcePourLeMetier(articles, null)), undefined);
  });

  test("c'est une valeur de départ, pas une règle : la case reste à l'écran, facultative", () => {
    for (const metier of AVEC) {
      const r = ressourcePourLeMetier(articles, metier);
      const caseStock = champ(r, "is_stock_item");
      assert.equal(caseStock.type, "case");
      assert.notEqual(caseStock.requis, true);
      // Rien d'autre que cette valeur n'a changé.
      // Les champs réservés à d'autres métiers en moins ; les valeurs de départ du métier en plus.
      const poses = new Set(Object.keys(METIERS.find((m) => m.id === metier)?.departs?.articles ?? {}));
      const sansDefaut = (x: RessourceErp) =>
        champsDe(x)
          .filter((c) => !c.pourMetiers || c.pourMetiers.includes(metier))
          .map((c) => ({ ...c, defaut: poses.has(c.nom) ? undefined : c.defaut }));
      assert.deepEqual(sansDefaut(r), sansDefaut(articles));
      assert.equal(r.libelle, "Articles");
    }
  });

  test("le registre n'est pas modifié", () => {
    ressourcePourLeMetier(articles, "atelier");
    assert.equal(champ(articles, "is_stock_item").defaut, undefined);
    assert.deepEqual(devis.lignes?.colonnes.find((c) => c.nom === "item_code")?.creationRapide?.construire?.("Axe"), {
      item_code: "Axe",
      item_name: "Axe",
      item_group: "All Item Groups",
      stock_uom: "Unit",
      is_stock_item: 0,
    });
  });

  test("un article créé à la volée depuis une ligne de devis naît stocké, lui aussi", () => {
    const aLaVolee = (metier: MetierId | null) =>
      ressourcePourLeMetier(devis, metier).lignes?.colonnes.find((c) => c.nom === "item_code")?.creationRapide?.construire?.("Axe Ø20");
    for (const metier of AVEC) {
      // L'agroalimentaire suit TOUT par lot, matières comprises (16/10/2026).
      const lots = metier === "agroalimentaire" ? { has_batch_no: 1, create_new_batch: 1 } : {};
      assert.deepEqual(aLaVolee(metier), { item_code: "Axe Ø20", item_name: "Axe Ø20", item_group: "All Item Groups", stock_uom: "Unit", is_stock_item: 1, ...lots }, metier);
    }
    // Un cabinet crée une prestation : la valeur de l'ERP.
    for (const metier of [...SANS, null]) assert.equal(aLaVolee(metier)?.is_stock_item, 0, String(metier));
  });

  test("partout où une ligne crée un article à la volée — commandes, factures — la même valeur", () => {
    const avecArticleALaVolee = RESSOURCES_ERP.filter((r) => r.lignes?.colonnes.some((c) => c.lien === "Item" && c.creationRapide));
    assert.ok(avecArticleALaVolee.length >= 3, "au moins les devis, les commandes et les factures");
    for (const r of avecArticleALaVolee) {
      for (const c of ressourcePourLeMetier(r, "atelier").lignes!.colonnes.filter((x) => x.lien === "Item" && x.creationRapide)) {
        assert.equal(c.creationRapide?.construire?.("X").is_stock_item, 1, `${r.slug} / ${c.nom}`);
      }
      for (const c of ressourcePourLeMetier(r, "conseil").lignes!.colonnes.filter((x) => x.lien === "Item" && x.creationRapide)) {
        assert.equal(c.creationRapide?.construire?.("X").is_stock_item, 0, `${r.slug} / ${c.nom}`);
      }
    }
  });

  test("une création à la volée d'AUTRE chose qu'un article n'est pas touchée", () => {
    const avant = gammes.lignes!.colonnes.map((c) => c.creationRapide);
    const apres = ressourcePourLeMetier(gammes, "atelier").lignes!.colonnes.map((c) => c.creationRapide);
    assert.deepEqual(apres, avant);
    assert.equal(ressourcePourLeMetier(gammes, "atelier"), gammes);
  });

  test("une même référence pour une même ressource et un même métier, valeurs de départ comprises", () => {
    assert.equal(ressourcePourLeMetier(articles, "atelier"), ressourcePourLeMetier(articles, "atelier"));
    assert.equal(ressourcePourLeMetier(devis, "atelier"), ressourcePourLeMetier(devis, "atelier"));
    assert.notEqual(ressourcePourLeMetier(articles, "atelier"), articles);
  });

  test("les valeurs de départ d'un métier ne portent que sur des écrans qu'il affiche, et des champs qui existent", () => {
    for (const m of METIERS) {
      for (const [slug, valeurs] of Object.entries(m.departs ?? {})) {
        assert.ok(ecransDuMetier(m.id).includes(`erp/${slug}`), `${m.id} pose une valeur sur « ${slug} » sans l'afficher`);
        const noms = new Set(champsDe(ecran(slug)).map((c) => c.nom));
        for (const nom of Object.keys(valeurs)) assert.ok(noms.has(nom), `${m.id} / ${slug} / ${nom}`);
      }
    }
    assert.deepEqual(METIERS.filter((m) => m.departs).map((m) => m.id), [
      "usinage", "chaudronnerie", "serie", "plasturgie", "agroalimentaire", "carrosserie-industrielle", "atelier", "negoce",
    ]);
  });
});

// ── L'assistant écrit comme l'écran ───────────────────────────────────────

describe("l'assistant crée un article comme l'écran de l'entreprise", () => {
  // Un article n'a aucun défaut à demander à ERPNext : la cible ne sert pas.
  const cible = {} as FrappeTarget;
  const fetchDOrigine = globalThis.fetch;
  const demande = { item_code: "AXE-20", item_name: "Axe Ø20" };

  beforeEach(() => {
    globalThis.fetch = (async (entree: string | URL | Request) => {
      throw new Error(`l'assistant ne devait rien demander : ${String(entree)}`);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  test("pour un atelier ou un négociant : stocké", async () => {
    for (const metier of ["atelier", "negoce"] as const) {
      const prep = await completerCommeLEcran(cible, "Item", demande, true, null, metier);
      assert.equal(prep.valeurs.is_stock_item, 1, metier);
      assert.equal(prep.valeurs.item_group, "All Item Groups");
      assert.equal(prep.valeurs.stock_uom, "Unit");
    }
  });

  test("pour les autres, et sans métier : rien n'est ajouté à ce que l'ERP posait", async () => {
    const sansMetier = await completerCommeLEcran(cible, "Item", demande, true, null, null);
    for (const metier of ["conseil", "assurance", "batiment", "tout"] as const) {
      const prep = await completerCommeLEcran(cible, "Item", demande, true, null, metier);
      assert.deepEqual(prep.valeurs, sansMetier.valeurs, metier);
      assert.equal(Object.hasOwn(prep.valeurs, "is_stock_item"), false, metier);
    }
  });

  test("ce que la personne a demandé survit : une prestation reste une prestation, même dans un atelier", async () => {
    const prep = await completerCommeLEcran(cible, "Item", { ...demande, is_stock_item: 0 }, true, null, "atelier");
    assert.equal(prep.valeurs.is_stock_item, 0);
  });

  test("une MODIFICATION ne repasse pas un article en stock", async () => {
    const prep = await completerCommeLEcran(cible, "Item", { item_name: "Axe Ø22" }, false, null, "atelier");
    assert.deepEqual(prep.valeurs, { item_name: "Axe Ø22" });
  });

  test("chaque appelant donne le métier de l'entreprise, lu une fois ; une lecture en échec n'empêche pas d'écrire", () => {
    const documents = sansCommentaires(lire("src/lib/atelier/outils/documents.ts"));
    const tableaux = sansCommentaires(lire("src/lib/atelier/outils/tableaux.ts"));
    assert.match(documents, /completerCommeLEcran\(ctx\.cible, doctype, demandes, true, createurQuiGarde\([^)]*\), await metierDe\(ctx\.tenantId\)\);/);
    assert.match(documents, /completerCommeLEcran\(ctx\.cible, doctype, demandes, false, null, null\);/);
    assert.match(tableaux, /const metier = await metierDeLEntreprise\(ctx\.tenantId\);/);
    assert.match(tableaux, /completerCommeLEcran\(ctx\.cible, doctype, tache\.valeurs, true, createur, metier\);/);
    // Lu AVANT la boucle d'écriture, pas à chaque ligne.
    assert.ok(tableaux.indexOf("const metier = await metierDeLEntreprise") < tableaux.indexOf("async function ouvrier()"));

    const depot = sansCommentaires(lire("src/lib/metier/depot.ts"));
    assert.match(depot, /export async function metierDeLEntreprise\(tenantId: string\): Promise<MetierId \| null> \{\s*try \{\s*return \(await reglageDeLEntreprise\(tenantId\)\)\?\.metier \?\? null;\s*\} catch \(err\) \{\s*console\.error\([^\n]*\n\s*return null;/);
  });

  test("la préparation lit l'écran tel que l'entreprise le voit, et exige de savoir pour quel métier", () => {
    const code = lire("src/lib/atelier/comme-l-ecran.ts");
    assert.match(code, /createur: string \| null,\n {2}metier: MetierId \| null,\n\): Promise<Preparation>/);
    assert.match(sansCommentaires(code), /const ressource = ressourcePourLeMetier\(duRegistre, metier\);/);
  });
});
