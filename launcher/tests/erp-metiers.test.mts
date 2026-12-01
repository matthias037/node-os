import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RESSOURCES_ERP, type RessourceErp } from "@/config/erp";
import { METIERS_INDUSTRIELS, profilIndustriel } from "@/config/metiers";
import { RESSOURCES_CRM } from "@/config/crm";
import { IDS_DES_METIERS, IDS_DES_TUILES, METIERS, METIER_PAR_DEFAUT, estUnMetier, metierDe, type MetierId, type TuileId } from "@/config/metiers";
import {
  COMMANDES_A_LIVRER,
  DEVIS_EN_ATTENTE,
  FABRICATIONS_EN_COURS,
  FACTURES_OUVERTES,
  PLAFOND_DE_LECTURE,
  TUILES,
  lireLesChiffres,
  type Lecteurs,
} from "@/lib/metier/chiffres";
import {
  ECRANS_MINIMUM,
  ecransAffiches,
  ecransCaches,
  ecransDeLErp,
  ecransDuMetier,
  normaliserReglage,
  reglageDepuisLesCoches,
} from "@/lib/metier/composition";
import { libelleDuPole, ressourcePourLeMetier } from "@/lib/metier/mots";
import { metierDuNaf } from "@/lib/metier/naf";

/**
 * Les métiers : ce que l'ERP propose selon ce que fait l'entreprise
 * (12/10/2026).
 *
 * Demande du propriétaire : « pouvoir choisir ce qu'il propose en fonction de
 * ce que fait l'entreprise — usinage, conseil, assurance… — pour pas qu'ils
 * aient tous le même ». Ces essais fixent ce qui rend l'ensemble sûr :
 *
 *   • le CATALOGUE tient debout — chaque écran nommé existe, aucun écran de
 *     l'ERP n'est orphelin, aucun métier ne laisse un document sans suite ;
 *   • SANS réglage, rien ne change : tout l'ERP, les quatre chiffres d'avant ;
 *   • ce que le Dirigeant coche est ce que l'ERP affiche, au fichier près ;
 *   • un métier n'est jamais PROPOSÉ au hasard, ni appliqué seul ;
 *   • les MOTS changent, pas ce qui part chez Frappe ;
 *   • un chiffre illisible ne fait pas tomber les autres.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const TOUS = RESSOURCES_ERP.map((r) => `erp/${r.slug}`);
const ecran = (slug: string): RessourceErp => {
  const r = RESSOURCES_ERP.find((x) => x.slug === slug);
  assert.ok(r, `l'ERP a un écran « ${slug} »`);
  return r;
};
const AVEC_LISTE = METIERS.filter((m) => m.ecrans !== null);

// ── Le catalogue ──────────────────────────────────────────────────────────

describe("le catalogue des métiers", () => {
  test("quatorze métiers, chacun une fois, dans l'ordre annoncé — les industriels en tête (16/10/2026), l'immobilier avant « Autre activité » (23/10/2026)", () => {
    assert.deepEqual(METIERS.map((m) => m.id), [...IDS_DES_METIERS]);
    assert.deepEqual([...IDS_DES_METIERS], [
      "usinage", "chaudronnerie", "serie", "plasturgie", "agroalimentaire", "carrosserie-industrielle", "atelier",
      "carrosserie", "batiment", "negoce", "conseil", "assurance", "immobilier", "tout",
    ]);
  });

  test("les métiers qui fabriquent ont un profil industriel, et eux seuls", () => {
    const avecProfil = METIERS.filter((m) => m.industrie).map((m) => m.id);
    assert.deepEqual(avecProfil, [...METIERS_INDUSTRIELS]);
    for (const id of METIERS_INDUSTRIELS) {
      const m = metierDe(id);
      assert.deepEqual(m.ecrans, metierDe("atelier").ecrans, `${id} : tout l'atelier`);
      assert.ok(m.industrie!.modeles.length > 0 && m.industrie!.documents.length > 0, id);
    }
    assert.equal(profilIndustriel("conseil"), null);
    assert.equal(profilIndustriel(null), null);
    assert.equal(profilIndustriel("agroalimentaire")?.peremption, true);
    assert.equal(profilIndustriel("serie")?.suivi, "serie");
  });

  test("un seul montre tout l'ERP, et c'est celui de qui n'a rien choisi", () => {
    const entiers = METIERS.filter((m) => m.ecrans === null).map((m) => m.id);
    assert.deepEqual(entiers, ["tout"]);
    assert.equal(METIER_PAR_DEFAUT, "tout");
  });

  for (const m of METIERS) {
    test(`${m.id} : un nom, des exemples, une tuile en dégradé écrite en entier`, () => {
      assert.ok(m.libelle.trim().length > 3);
      assert.ok(m.exemples.trim().length > 10);
      assert.match(m.degrade, /^bg-gradient-to-br from-[a-z]+-\d{3} to-[a-z]+-\d{3}$/);
      assert.ok(m.icone);
    });
  }

  for (const m of AVEC_LISTE) {
    test(`${m.id} : chaque écran nommé existe dans l'ERP, une seule fois`, () => {
      const slugs = m.ecrans!;
      assert.equal(new Set(slugs).size, slugs.length, "aucun doublon");
      for (const slug of slugs) ecran(slug);
    });

    test(`${m.id} : le socle est là — clients, devis, factures, paiements`, () => {
      // La barre du bas d'un téléphone et la première visite guidée mènent à ces écrans.
      for (const slug of ["clients", "devis", "factures-vente", "paiements"]) {
        assert.ok(m.ecrans!.includes(slug), slug);
      }
    });

    test(`${m.id} : un document validé a toujours une suite vers un écran affiché`, () => {
      const affiches = new Set(m.ecrans!);
      for (const slug of m.ecrans!) {
        const suites = ecran(slug).conversions ?? [];
        if (suites.length === 0) continue;
        assert.ok(
          suites.some((c) => affiches.has(c.cible)),
          `« ${slug} » ne mène plus nulle part : ${suites.map((c) => c.cible).join(", ")}`,
        );
      }
    });
  }

  test("aucun écran de l'ERP n'est orphelin : chacun est affiché par au moins un métier", () => {
    const nommes = new Set(AVEC_LISTE.flatMap((m) => m.ecrans!));
    for (const r of RESSOURCES_ERP) assert.ok(nommes.has(r.slug), `« ${r.slug} » n'est rangé dans aucun métier`);
  });

  test("les métiers ne montrent pas tous la même chose — c'est leur raison d'être", () => {
    const nombre = (id: MetierId) => ecransDuMetier(id).length;
    assert.equal(nombre("tout"), TOUS.length);
    assert.equal(nombre("atelier"), TOUS.length);
    assert.ok(nombre("negoce") < nombre("atelier"));
    assert.ok(nombre("batiment") < nombre("negoce"));
    assert.ok(nombre("conseil") < nombre("batiment"));
    // Un cabinet ne voit ni stock, ni fabrication.
    for (const slug of ["entrepots", "mouvements-stock", "bons-livraison", "receptions", "nomenclatures", "ordres-fabrication", "fiches-travail"]) {
      assert.ok(!ecransDuMetier("conseil").includes(`erp/${slug}`), slug);
      assert.ok(!ecransDuMetier("assurance").includes(`erp/${slug}`), slug);
    }
    // Un atelier voit sa fabrication ; un négociant son stock, pas la fabrication.
    assert.ok(ecransDuMetier("atelier").includes("erp/ordres-fabrication"));
    assert.ok(ecransDuMetier("negoce").includes("erp/entrepots"));
    assert.ok(!ecransDuMetier("negoce").includes("erp/ordres-fabrication"));
  });

  test("« estUnMetier » ne reconnaît que le catalogue", () => {
    for (const id of IDS_DES_METIERS) assert.equal(estUnMetier(id), true, id);
    for (const autre of ["", "Atelier", "horlogerie", "constructor", "__proto__", null, undefined, 3, {}, ["atelier"]]) {
      assert.equal(estUnMetier(autre), false, JSON.stringify(autre));
    }
  });

  test("un métier inconnu — retiré du catalogue depuis — se lit comme « tout l'ERP »", () => {
    assert.equal(metierDe("horlogerie").id, "tout");
    assert.equal(metierDe(null).id, "tout");
    assert.equal(metierDe("conseil").id, "conseil");
  });
});

// ── La composition ────────────────────────────────────────────────────────

describe("ce que l'ERP affiche", () => {
  test("sans réglage : tout l'ERP, rien de caché — comme avant les métiers", () => {
    assert.deepEqual(ecransAffiches(null), TOUS);
    assert.deepEqual(ecransCaches(null), []);
    assert.deepEqual(ecransDeLErp(), TOUS);
  });

  test("le métier « tout » ne cache rien non plus", () => {
    const reglage = normaliserReglage({ metier: "tout" });
    assert.deepEqual(ecransAffiches(reglage), TOUS);
    assert.deepEqual(ecransCaches(reglage), []);
  });

  for (const m of METIERS) {
    test(`${m.id} : affichés et cachés se partagent l'ERP, sans reste ni recouvrement, dans l'ordre du registre`, () => {
      const reglage = normaliserReglage({ metier: m.id });
      const affiches = ecransAffiches(reglage);
      const caches = ecransCaches(reglage);
      assert.deepEqual([...affiches, ...caches].sort(), [...TOUS].sort());
      assert.equal(affiches.filter((e) => caches.includes(e)).length, 0);
      assert.deepEqual(affiches, TOUS.filter((e) => affiches.includes(e)));
      assert.deepEqual(affiches, ecransDuMetier(m.id));
    });

    test(`${m.id} : ce que le Dirigeant coche est ce que l'ERP affiche, écran par écran`, () => {
      // Chaque écran, basculé seul depuis ce que le métier prévoit.
      const prevus = ecransDuMetier(m.id);
      for (const e of TOUS) {
        const coches = prevus.includes(e) ? prevus.filter((x) => x !== e) : [...prevus, e];
        const reglage = reglageDepuisLesCoches(m.id, coches);
        assert.deepEqual([...ecransAffiches(reglage)].sort(), [...coches].sort(), e);
        // Les écarts au métier, et eux seuls, sont gardés.
        assert.equal(reglage.ajoutes.length + reglage.retires.length, 1, e);
      }
    });
  }

  test("un métier choisi tel quel ne garde aucun écart", () => {
    for (const m of METIERS) {
      assert.deepEqual(reglageDepuisLesCoches(m.id, ecransDuMetier(m.id)), { metier: m.id, ajoutes: [], retires: [] });
    }
  });

  test("un cabinet qui garde ses commandes, et retire ses fournisseurs", () => {
    const coches = [...ecransDuMetier("conseil").filter((e) => e !== "erp/fournisseurs"), "erp/commandes"];
    const reglage = reglageDepuisLesCoches("conseil", coches);
    assert.deepEqual(reglage, { metier: "conseil", ajoutes: ["erp/commandes"], retires: ["erp/fournisseurs"] });
    assert.ok(ecransAffiches(reglage).includes("erp/commandes"));
    assert.ok(ecransCaches(reglage).includes("erp/fournisseurs"));
    assert.ok(ecransCaches(reglage).includes("erp/entrepots"));
  });

  test("« tout l'ERP » moins un écran : un réglage comme un autre", () => {
    const reglage = reglageDepuisLesCoches("tout", TOUS.filter((e) => e !== "erp/plan-comptable"));
    assert.deepEqual(reglage, { metier: "tout", ajoutes: [], retires: ["erp/plan-comptable"] });
    assert.deepEqual(ecransCaches(reglage), ["erp/plan-comptable"]);
  });

  test("un écran coché qui n'existe pas n'entre pas dans le réglage", () => {
    const reglage = reglageDepuisLesCoches("conseil", [...ecransDuMetier("conseil"), "erp/inconnu", "rh/salaries", "crm/pistes", ""]);
    assert.deepEqual(reglage, { metier: "conseil", ajoutes: [], retires: [] });
  });

  test("tout décocher donne un ERP sans écran — que la route refuse", () => {
    assert.equal(ECRANS_MINIMUM, 1);
    assert.equal(ecransAffiches(reglageDepuisLesCoches("conseil", [])).length, 0);
  });
});

describe("un réglage venu d'ailleurs, relu", () => {
  test("un métier inconnu vaut « tout l'ERP » : mieux vaut trop montrer", () => {
    for (const metier of ["horlogerie", "", null, undefined, 4, "ATELIER"]) {
      const reglage = normaliserReglage({ metier, retires: [], ajoutes: [] });
      assert.equal(reglage.metier, "tout", JSON.stringify(metier));
      assert.deepEqual(ecransCaches(reglage), []);
    }
  });

  test("ni clé inconnue, ni doublon, ni autre chose qu'un texte", () => {
    const reglage = normaliserReglage({
      metier: "conseil",
      ajoutes: ["erp/commandes", "erp/commandes", "erp/nexiste-pas", 12, null, { a: 1 }, "erp/entrepots"],
      retires: ["erp/fournisseurs", "erp/fournisseurs", "rh/salaries", undefined],
    });
    assert.deepEqual(reglage, { metier: "conseil", ajoutes: ["erp/commandes", "erp/entrepots"], retires: ["erp/fournisseurs"] });
  });

  test("retirer ne vaut que pour un écran du métier ; ajouter, que pour un écran qu'il n'affiche pas", () => {
    const reglage = normaliserReglage({ metier: "conseil", ajoutes: ["erp/devis"], retires: ["erp/entrepots"] });
    assert.deepEqual(reglage, { metier: "conseil", ajoutes: [], retires: [] });
  });

  test("le même écran ajouté ET retiré : il reste retiré", () => {
    assert.deepEqual(normaliserReglage({ metier: "conseil", ajoutes: ["erp/commandes"], retires: ["erp/commandes"] }).ajoutes, []);
    assert.deepEqual(normaliserReglage({ metier: "conseil", ajoutes: ["erp/devis"], retires: ["erp/devis"] }).retires, ["erp/devis"]);
  });

  test("les listes sortent dans l'ordre du registre, quel que soit celui d'arrivée", () => {
    const a = normaliserReglage({ metier: "conseil", ajoutes: ["erp/entrepots", "erp/commandes"], retires: ["erp/paiements", "erp/clients"] });
    const b = normaliserReglage({ metier: "conseil", ajoutes: ["erp/commandes", "erp/entrepots"], retires: ["erp/clients", "erp/paiements"] });
    assert.deepEqual(a, b);
    assert.deepEqual(a.retires, ["erp/clients", "erp/paiements"]);
  });

  test("relire deux fois ne change plus rien", () => {
    const une = normaliserReglage({ metier: "batiment", ajoutes: ["erp/entrepots", "x"], retires: ["erp/devis"] });
    assert.deepEqual(normaliserReglage(une), une);
  });

  test("n'importe quoi donne un réglage sans effet, jamais une erreur", () => {
    for (const brut of [null, undefined, 3, "conseil", [], { ajoutes: "erp/devis" }, { retires: { 0: "erp/devis" } }]) {
      const reglage = normaliserReglage(brut);
      assert.deepEqual(reglage, { metier: "tout", ajoutes: [], retires: [] }, JSON.stringify(brut));
    }
  });
});

// ── La proposition, d'après le code d'activité ────────────────────────────

describe("le métier proposé d'après le code d'activité", () => {
  const attendus: Array<[string, MetierId | null, string]> = [
    ["25.62B", "usinage", "mécanique industrielle"],
    ["2562B", "usinage", "le même, sans point"],
    ["25.62b", "usinage", "en minuscule"],
    [" 25.62B ", "usinage", "avec des espaces autour"],
    ["10.71C", "agroalimentaire", "boulangerie"],
    ["33.20A", "atelier", "installation de machines : dernière division de l'industrie"],
    ["43.32A", "batiment", "menuiserie"],
    ["41.20A", "batiment", "construction de maisons"],
    ["81.30Z", "batiment", "paysagiste : la ligne précise passe devant « 81 »"],
    ["81.21Z", "conseil", "nettoyage : la ligne générale de la division"],
    ["47.11F", "negoce", "hypermarché"],
    ["46.69B", "negoce", "commerce de gros"],
    ["45.20A", "carrosserie", "entretien et réparation de véhicules légers"],
    ["45.20B", "carrosserie", "entretien et réparation d'autres véhicules"],
    ["45.11Z", "negoce", "commerce de voitures"],
    ["45.32Z", "negoce", "commerce de détail d'équipements automobiles"],
    ["70.22Z", "conseil", "conseil de gestion"],
    ["62.01Z", "conseil", "programmation informatique"],
    ["69.20Z", "conseil", "expertise comptable"],
    ["71.12B", "conseil", "ingénierie"],
    ["85.59A", "conseil", "formation continue"],
    ["66.22Z", "assurance", "agents et courtiers d'assurances"],
    ["65.12Z", "assurance", "assurance"],
    ["66.19B", "assurance", "conseil en gestion de patrimoine"],
  ];
  for (const [naf, metier, quoi] of attendus) {
    test(`${naf.trim()} (${quoi}) → ${metier}`, () => assert.equal(metierDuNaf(naf), metier));
  }

  test("un code qui ne dit pas le métier ne propose RIEN", () => {
    for (const naf of ["64.20Z", "49.41A", "56.10A", "86.21Z", "01.11Z", "96.02A", "35.11Z", "09.10Z", "34.00Z", "75.00Z", "84.11Z", "99.00Z"]) {
      assert.equal(metierDuNaf(naf), null, naf);
    }
  });

  test("ce qui n'est pas un code d'activité ne propose rien", () => {
    for (const naf of ["", "   ", null, undefined, "atelier", "2", "25.6.2B", "25.622B", "25,62B", "AB.CDE", "25.62BB", "x25.62B", "25.62B x"]) {
      assert.equal(metierDuNaf(naf), null, JSON.stringify(naf));
    }
  });

  test("un code de division ou de groupe, sans la suite, est lu", () => {
    assert.equal(metierDuNaf("25"), "atelier");
    assert.equal(metierDuNaf("43"), "batiment");
    assert.equal(metierDuNaf("25.6"), "atelier");
    assert.equal(metierDuNaf("256"), "atelier");
    assert.equal(metierDuNaf("81.3"), "batiment");
  });

  test("chaque métier se propose à quelqu'un — sauf « tout », qui ne se propose jamais", () => {
    const proposes = new Set<MetierId>();
    for (let division = 1; division <= 99; division += 1) {
      for (const suite of ["", "1", "2", "3", "9", "11", "20", "22", "30", "62"]) {
        const metier = metierDuNaf(`${String(division).padStart(2, "0")}${suite ? `.${suite}` : ""}`);
        if (metier) proposes.add(metier);
      }
    }
    assert.deepEqual([...proposes].sort(), [
      "agroalimentaire", "assurance", "atelier", "batiment", "carrosserie", "carrosserie-industrielle", "chaudronnerie", "conseil", "immobilier", "negoce", "plasturgie", "serie", "usinage",
    ]);
  });

  test("une agence immobilière se voit proposer l'immobilier, plus le conseil (23/10/2026)", () => {
    assert.equal(metierDuNaf("68.31Z"), "immobilier");
    assert.equal(metierDuNaf("68.32A"), "immobilier");
  });
});

// ── Les mots du métier ────────────────────────────────────────────────────

describe("un écran, dans les mots du métier", () => {
  const articles = ecran("articles");
  const devis = ecran("devis");

  test("un cabinet vend des prestations, pas des articles", () => {
    const r = ressourcePourLeMetier(articles, "conseil");
    assert.equal(r.libelle, "Prestations");
    assert.equal(r.libelleSingulier, "prestation");
    assert.equal(r.nouveauLibelle, "Nouvelle prestation");
    assert.equal(r.vide.titre, "Aucune prestation");
    assert.match(r.description, /missions, forfaits, journées/);
    assert.equal(ressourcePourLeMetier(articles, "assurance").libelle, "Prestations");
    assert.equal(ressourcePourLeMetier(articles, "batiment").libelle, "Ouvrages & fournitures");
    assert.equal(ressourcePourLeMetier(articles, "batiment").nouveauLibelle, "Nouvel ouvrage");
  });

  test("un atelier et un négociant gardent « Articles » : c'est leur mot", () => {
    for (const metier of ["atelier", "negoce", "tout"] as const) {
      const r = ressourcePourLeMetier(articles, metier);
      assert.equal(r.libelle, "Articles", metier);
      assert.equal(r.nouveauLibelle, "Nouvel article", metier);
      assert.deepEqual(r.vide, articles.vide, metier);
    }
    // Sans mot ni valeur de départ à poser, la ressource repart telle quelle.
    assert.equal(ressourcePourLeMetier(articles, "tout"), articles);
  });

  test("sans métier, ou hors de l'ERP, la ressource repart TELLE QUELLE", () => {
    assert.equal(ressourcePourLeMetier(articles, null), articles);
    assert.equal(ressourcePourLeMetier(articles, undefined), articles);
    const produits = RESSOURCES_CRM.find((r) => r.slug === "produits")!;
    assert.equal(ressourcePourLeMetier(produits, "conseil"), produits);
    // Même un écran d'un autre logiciel qui porterait la même adresse n'est pas renommé.
    const homonyme: RessourceErp = { ...articles, base: "crm" };
    assert.equal(ressourcePourLeMetier(homonyme, "conseil"), homonyme);
    assert.equal(ressourcePourLeMetier(homonyme, "conseil").libelle, "Articles");
  });

  test("un écran que le métier ne renomme pas n'est pas copié", () => {
    const clients = ecran("clients");
    assert.equal(ressourcePourLeMetier(clients, "conseil"), clients);
  });

  test("une même référence pour une même ressource et un même métier", () => {
    assert.equal(ressourcePourLeMetier(articles, "conseil"), ressourcePourLeMetier(articles, "conseil"));
    assert.equal(ressourcePourLeMetier(devis, "conseil"), ressourcePourLeMetier(devis, "conseil"));
    assert.notEqual(ressourcePourLeMetier(articles, "conseil"), ressourcePourLeMetier(articles, "batiment"));
  });

  test("le registre n'est pas modifié", () => {
    ressourcePourLeMetier(articles, "conseil");
    assert.equal(articles.libelle, "Articles");
    assert.equal(articles.champs.find((c) => c.nom === "item_code")?.libelle, "Code article");
  });

  test("pour un métier sans valeur de départ, les MOTS seulement : ni un champ, ni un type, ni une règle ne change", () => {
    const depouiller = (r: RessourceErp) =>
      [...r.champs, ...(r.champsOptionnels ?? [])].map((c) => ({ nom: c.nom, type: c.type, requis: c.requis, defaut: c.defaut, lien: c.lien }));
    for (const metier of ["conseil", "assurance", "batiment"] as const) {
      const r = ressourcePourLeMetier(articles, metier);
      // Les champs réservés à d'autres métiers (GPAO, 16/10/2026) en moins.
      const siens: RessourceErp = {
        ...articles,
        champs: articles.champs.filter((c) => !c.pourMetiers || c.pourMetiers.includes(metier)),
        champsOptionnels: articles.champsOptionnels?.filter((c) => !c.pourMetiers || c.pourMetiers.includes(metier)),
      };
      assert.deepEqual(depouiller(r), depouiller(siens), metier);
      assert.equal(r.doctype, articles.doctype);
      assert.equal(r.slug, articles.slug);
      assert.deepEqual(r.colonnes, articles.colonnes);
    }
  });

  test("les réglages d'atelier ne s'affichent qu'aux métiers qui stockent ou fabriquent (GPAO, 16/10/2026)", () => {
    const optionnels = (m: Parameters<typeof ressourcePourLeMetier>[1]) =>
      new Set((ressourcePourLeMetier(articles, m).champsOptionnels ?? []).map((c) => c.nom));
    for (const nom of ["has_batch_no", "has_serial_no", "lead_time_days", "safety_stock", "min_order_qty"]) {
      assert.ok(optionnels("atelier").has(nom), `atelier : ${nom}`);
      assert.ok(optionnels(null).has(nom), `sans métier, tout : ${nom}`);
      assert.ok(!optionnels("conseil").has(nom), `conseil : ${nom}`);
      assert.ok(!optionnels("assurance").has(nom), `assurance : ${nom}`);
    }
    // Le bâtiment achète (délai, minimum) mais ne suit pas de lots.
    assert.ok(optionnels("batiment").has("lead_time_days"));
    assert.ok(!optionnels("batiment").has("has_batch_no"));
    // Aucun champ OBLIGATOIRE n'est jamais réservé à un métier : il manquerait à la création.
    for (const r of RESSOURCES_ERP) for (const c of r.champs) assert.equal(c.pourMetiers, undefined, `${r.slug}.${c.nom}`);
    assert.equal(ressourcePourLeMetier(articles, "conseil"), ressourcePourLeMetier(articles, "conseil"), "même référence");
  });

  test("les champs qui nommaient « l'article » parlent du métier", () => {
    const r = ressourcePourLeMetier(articles, "conseil");
    const code = r.champs.find((c) => c.nom === "item_code")!;
    assert.equal(code.libelle, "Code");
    assert.match(code.aide ?? "", /la prestation/);
    assert.equal(r.champsOptionnels?.find((c) => c.nom === "is_stock_item")?.libelle, "Bien stocké");
    // Un champ que le métier ne renomme pas garde son libellé.
    assert.equal(r.champs.find((c) => c.nom === "item_name")?.libelle, "Désignation");
  });

  test("dans les lignes d'un devis, la colonne « Article » prend le mot du métier", () => {
    const colonne = (r: RessourceErp) => r.lignes?.colonnes.find((c) => c.nom === "item_code")?.libelle;
    assert.equal(colonne(devis), "Article");
    assert.equal(colonne(ressourcePourLeMetier(devis, "conseil")), "Prestation");
    assert.equal(colonne(ressourcePourLeMetier(devis, "batiment")), "Ouvrage");
    assert.equal(colonne(ressourcePourLeMetier(devis, "atelier")), "Article");
    // Les autres colonnes, et le reste du devis, ne bougent pas.
    const dansSesMots = ressourcePourLeMetier(devis, "conseil");
    assert.deepEqual(dansSesMots.lignes?.colonnes.map((c) => c.nom), devis.lignes?.colonnes.map((c) => c.nom));
    assert.equal(dansSesMots.libelle, "Devis");
    assert.equal(dansSesMots.champs, devis.champs);
  });

  test("une colonne qui ne s'appelait pas « Article » n'est pas renommée", () => {
    const nomenclatures = ecran("nomenclatures");
    const rendue = ressourcePourLeMetier(nomenclatures, "batiment");
    assert.equal(rendue.libelle, nomenclatures.libelle);
    assert.deepEqual(rendue.lignes?.colonnes.map((c) => c.libelle), nomenclatures.lignes?.colonnes.map((c) => c.libelle));
  });

  test("sans stock ni livraison, le pôle « Logistique & Stock » s'appelle « Catalogue »", () => {
    const erp = "Logistique & Stock";
    for (const metier of ["conseil", "assurance", "batiment"] as const) {
      assert.equal(libelleDuPole("logistique", erp, metier, ["articles"]), "Catalogue", metier);
    }
    // Un atelier et un négociant ont un stock : le pôle garde son nom.
    for (const metier of ["atelier", "negoce", "tout"] as const) {
      assert.equal(libelleDuPole("logistique", erp, metier, ["articles", "entrepots"]), erp, metier);
    }
    assert.equal(libelleDuPole("logistique", erp, null, ["articles"]), erp);
    assert.equal(libelleDuPole("logistique", erp, undefined, ["articles"]), erp);
  });

  test("le nom du métier ne vaut que pour ce que le métier prévoit : des entrepôts rajoutés rendent son nom au pôle", () => {
    const erp = "Logistique & Stock";
    assert.equal(libelleDuPole("logistique", erp, "conseil", ["articles", "entrepots"]), erp);
    assert.equal(libelleDuPole("logistique", erp, "conseil", ["entrepots"]), erp);
    // Les autres pôles ne sont pas renommés, et un nom hérité de tout objet n'est pas un pôle.
    assert.equal(libelleDuPole("comptabilite", "Comptabilité & Finance", "conseil", ["clients"]), "Comptabilité & Finance");
    assert.equal(libelleDuPole("constructor", "x", "conseil", []), "x");
  });

  test("un pôle n'est renommé que par un métier qui en retire des écrans, et ce pôle existe", () => {
    const poles = new Set(RESSOURCES_ERP.map((r) => r.pole));
    for (const m of METIERS) {
      for (const pole of Object.keys(m.poles ?? {})) {
        assert.ok(poles.has(pole), `${m.id} renomme un pôle inconnu : ${pole}`);
        const duPole = RESSOURCES_ERP.filter((r) => r.pole === pole).map((r) => `erp/${r.slug}`);
        const affiches = duPole.filter((e) => ecransDuMetier(m.id).includes(e));
        assert.ok(affiches.length > 0 && affiches.length < duPole.length, `${m.id} / ${pole}`);
      }
    }
  });

  test("les mots d'un métier ne portent que sur des écrans qu'il affiche, et des champs qui existent", () => {
    for (const m of METIERS) {
      for (const [slug, mots] of Object.entries(m.mots ?? {})) {
        assert.ok(ecransDuMetier(m.id).includes(`erp/${slug}`), `${m.id} renomme « ${slug} » sans l'afficher`);
        const noms = new Set([...ecran(slug).champs, ...(ecran(slug).champsOptionnels ?? [])].map((c) => c.nom));
        for (const champ of Object.keys(mots.champs ?? {})) assert.ok(noms.has(champ), `${m.id} / ${slug} / ${champ}`);
        assert.ok(mots.dansUneLigne.length > 2);
      }
    }
  });
});

// ── Les chiffres du tableau de bord ───────────────────────────────────────

interface Lecture {
  genre: "lister" | "compter";
  doctype: string;
  filtres: Record<string, unknown>;
  champs?: string[];
  limite?: number;
}

function lecteursDEssai(donnees: {
  factures?: Record<string, unknown>[];
  duMois?: Record<string, unknown>[];
  devis?: Record<string, unknown>[];
  articles?: number | null;
  aLivrer?: number | null;
  fabrications?: number | null;
  refuse?: string[];
}): { lecteurs: Lecteurs; lectures: Lecture[] } {
  const lectures: Lecture[] = [];
  const refuse = new Set(donnees.refuse ?? []);
  const lecteurs: Lecteurs = {
    async lister(doctype, options) {
      lectures.push({ genre: "lister", doctype, filtres: options.filtres, champs: options.champs, limite: options.limite });
      if (refuse.has(doctype)) throw new Error("403");
      if (doctype === "Quotation") return donnees.devis ?? [];
      return "posting_date" in options.filtres ? (donnees.duMois ?? []) : (donnees.factures ?? []);
    },
    async compter(doctype, filtres) {
      lectures.push({ genre: "compter", doctype, filtres });
      if (refuse.has(doctype)) return null;
      if (doctype === "Item") return donnees.articles ?? 0;
      if (doctype === "Sales Order") return donnees.aLivrer ?? 0;
      return donnees.fabrications ?? 0;
    },
  };
  return { lecteurs, lectures };
}

const AUJOURDHUI = "2026-10-12";

describe("les chiffres du tableau de bord", () => {
  test("chaque métier nomme quatre chiffres connus, tous différents", () => {
    for (const m of METIERS) {
      assert.equal(m.tuiles.length, 4, m.id);
      assert.equal(new Set(m.tuiles).size, 4, m.id);
      for (const id of m.tuiles) assert.ok((IDS_DES_TUILES as readonly string[]).includes(id), `${m.id} / ${id}`);
    }
    assert.deepEqual(Object.keys(TUILES).sort(), [...IDS_DES_TUILES].sort());
  });

  test("sans réglage, ce sont les quatre chiffres d'avant les métiers", () => {
    assert.deepEqual([...metierDe("tout").tuiles], ["a-encaisser", "en-retard", "facture-mois", "articles"]);
  });

  test("un chiffre ne porte que sur un écran que le métier affiche", () => {
    // `null` : le chiffre compte les dossiers de carrosserie, dont l'écran
    // (`/erp/carrosserie`) n'est pas une ressource — seul ce métier les affiche.
    const ecranDuChiffre: Record<TuileId, string | null> = {
      "a-encaisser": "factures-vente",
      "en-retard": "factures-vente",
      "facture-mois": "factures-vente",
      articles: "articles",
      "devis-en-attente": "devis",
      "commandes-a-livrer": "commandes",
      "fabrications-en-cours": "ordres-fabrication",
      "vehicules-sur-parc": null,
      "attente-accord": null,
      "a-restituer": null,
    };
    for (const m of METIERS) {
      for (const id of m.tuiles) {
        if (ecranDuChiffre[id] === null) {
          assert.ok(m.id === "carrosserie" || m.id === "carrosserie-industrielle", `${m.id} / ${id}`);
          continue;
        }
        assert.ok(ecransDuMetier(m.id).includes(`erp/${ecranDuChiffre[id]}`), `${m.id} / ${id}`);
      }
    }
  });

  test("tout le monde voit ce qu'on lui doit et ce qui est en retard", () => {
    for (const m of METIERS) assert.deepEqual(m.tuiles.slice(0, 2), ["a-encaisser", "en-retard"], m.id);
  });

  test("un atelier regarde ses fabrications, un négociant ce qu'il doit livrer, un cabinet ses devis", () => {
    assert.ok(metierDe("atelier").tuiles.includes("fabrications-en-cours"));
    assert.ok(metierDe("negoce").tuiles.includes("commandes-a-livrer"));
    assert.ok(metierDe("conseil").tuiles.includes("devis-en-attente"));
    assert.ok(!metierDe("conseil").tuiles.includes("articles"));
  });

  test("à encaisser et en retard : une SEULE lecture des factures ouvertes pour les deux", async () => {
    const { lecteurs, lectures } = lecteursDEssai({
      factures: [
        { outstanding_amount: 1200, due_date: "2026-10-01" },
        { outstanding_amount: 300.5, due_date: "2026-10-12" },
        { outstanding_amount: 99.5, due_date: "2026-11-30" },
        { outstanding_amount: 50 },
      ],
    });
    const lus = await lireLesChiffres(["a-encaisser", "en-retard"], lecteurs, AUJOURDHUI);

    assert.equal(lectures.length, 1);
    assert.deepEqual(lectures[0], {
      genre: "lister",
      doctype: "Sales Invoice",
      champs: ["outstanding_amount", "due_date", "status"],
      filtres: { docstatus: 1, status: ["in", ["Unpaid", "Overdue", "Partly Paid"]] },
      limite: 500,
    });
    assert.deepEqual(lus["a-encaisser"], { genre: "montant", valeur: 1650, combien: 4, ton: "warn" });
    // Échue : sa date est PASSÉE. Due aujourd'hui, ou sans date, elle ne l'est pas.
    assert.deepEqual(lus["en-retard"], { genre: "montant", valeur: 1200, combien: 1, ton: "danger" });
  });

  test("« en retard » demandé seul lit quand même les factures ouvertes, et « à encaisser » aussi", async () => {
    for (const seule of ["en-retard", "a-encaisser"] as const) {
      const { lecteurs, lectures } = lecteursDEssai({ factures: [{ outstanding_amount: 80, due_date: "2026-01-15" }] });
      const lus = await lireLesChiffres([seule], lecteurs, AUJOURDHUI);
      assert.equal(lectures.length, 1, seule);
      assert.equal(lus[seule]?.valeur, 80, seule);
      assert.deepEqual(Object.keys(lus), [seule]);
    }
  });

  test("rien à encaisser, rien en retard : ni alerte, ni rouge", async () => {
    const { lecteurs } = lecteursDEssai({ factures: [] });
    const lus = await lireLesChiffres(["a-encaisser", "en-retard"], lecteurs, AUJOURDHUI);
    assert.deepEqual(lus["a-encaisser"], { genre: "montant", valeur: 0, combien: 0, ton: "neutral" });
    assert.deepEqual(lus["en-retard"], { genre: "montant", valeur: 0, combien: 0, ton: "ok" });
  });

  test("le mois commence le premier du mois d'aujourd'hui", async () => {
    const { lecteurs, lectures } = lecteursDEssai({ duMois: [{ grand_total: 1000 }, { grand_total: "250.25" }, { grand_total: null }] });
    const lus = await lireLesChiffres(["facture-mois"], lecteurs, "2026-02-28");
    assert.deepEqual(lectures.map((l) => l.filtres), [{ docstatus: 1, posting_date: [">=", "2026-02-01"] }]);
    assert.deepEqual(lus["facture-mois"], { genre: "montant", valeur: 1250.25, combien: 3, ton: "ok" });
  });

  test("les devis en attente : validés, envoyés ou répondus — pas les brouillons, pas les perdus", async () => {
    const { lecteurs, lectures } = lecteursDEssai({ devis: [{ grand_total: 4000 }, { grand_total: 1500 }] });
    const lus = await lireLesChiffres(["devis-en-attente"], lecteurs, AUJOURDHUI);
    assert.deepEqual(lectures, [
      { genre: "lister", doctype: "Quotation", champs: ["grand_total"], filtres: { docstatus: 1, status: ["in", ["Open", "Replied"]] }, limite: 500 },
    ]);
    assert.deepEqual(lus["devis-en-attente"], { genre: "montant", valeur: 5500, combien: 2, ton: "neutral" });
  });

  test("les commandes à livrer et les fabrications en cours se COMPTENT", async () => {
    const { lecteurs, lectures } = lecteursDEssai({ aLivrer: 3, fabrications: 7, articles: 42 });
    const lus = await lireLesChiffres(["commandes-a-livrer", "fabrications-en-cours", "articles"], lecteurs, AUJOURDHUI);
    assert.deepEqual(lectures, [
      { genre: "compter", doctype: "Item", filtres: { disabled: 0 } },
      { genre: "compter", doctype: "Sales Order", filtres: { docstatus: 1, status: ["in", ["To Deliver and Bill", "To Deliver"]] } },
      { genre: "compter", doctype: "Work Order", filtres: { docstatus: 1, status: ["in", ["Not Started", "In Process"]] } },
    ]);
    assert.deepEqual(lus["commandes-a-livrer"], { genre: "nombre", valeur: 3, combien: 3, ton: "warn" });
    assert.deepEqual(lus["fabrications-en-cours"], { genre: "nombre", valeur: 7, combien: 7, ton: "neutral" });
    assert.deepEqual(lus.articles, { genre: "nombre", valeur: 42, combien: 42, ton: "neutral" });
  });

  test("rien à livrer n'est pas une alerte", async () => {
    const { lecteurs } = lecteursDEssai({ aLivrer: 0 });
    assert.equal((await lireLesChiffres(["commandes-a-livrer"], lecteurs, AUJOURDHUI))["commandes-a-livrer"]?.ton, "neutral");
  });

  test("seuls les chiffres demandés sont lus : un cabinet n'interroge pas la fabrication", async () => {
    const { lecteurs, lectures } = lecteursDEssai({});
    const lus = await lireLesChiffres(metierDe("conseil").tuiles, lecteurs, AUJOURDHUI);
    assert.deepEqual(lectures.map((l) => l.doctype).sort(), ["Quotation", "Sales Invoice", "Sales Invoice"]);
    assert.deepEqual(Object.keys(lus).sort(), [...metierDe("conseil").tuiles].sort());
  });

  test("le tableau de bord de chaque métier se lit en entier", async () => {
    for (const m of METIERS) {
      const { lecteurs } = lecteursDEssai({ factures: [{ outstanding_amount: 10, due_date: "2026-01-01" }] });
      const lus = await lireLesChiffres(m.tuiles, lecteurs, AUJOURDHUI);
      for (const id of m.tuiles) assert.ok(lus[id], `${m.id} / ${id}`);
    }
  });

  test("un chiffre illisible vaut « rien », et ne fait PAS tomber les autres", async () => {
    // Un salarié sans accès à la fabrication, dans un atelier.
    const { lecteurs } = lecteursDEssai({ factures: [{ outstanding_amount: 100, due_date: "2026-12-01" }], devis: [], refuse: ["Work Order"] });
    const lus = await lireLesChiffres(metierDe("atelier").tuiles, lecteurs, AUJOURDHUI);
    assert.equal(lus["fabrications-en-cours"], null);
    assert.equal(lus["a-encaisser"]?.valeur, 100);
    assert.equal(lus["en-retard"]?.valeur, 0);
    assert.equal(lus["devis-en-attente"]?.valeur, 0);
  });

  test("les factures illisibles emportent les deux chiffres qui en dépendent, et eux seuls", async () => {
    const { lecteurs } = lecteursDEssai({ devis: [{ grand_total: 10 }], refuse: ["Sales Invoice"] });
    const lus = await lireLesChiffres(metierDe("conseil").tuiles, lecteurs, AUJOURDHUI);
    assert.equal(lus["a-encaisser"], null);
    assert.equal(lus["en-retard"], null);
    assert.equal(lus["facture-mois"], null);
    assert.equal(lus["devis-en-attente"]?.valeur, 10);
  });

  test("les états lus sont ceux d'ERPNext, mot pour mot", () => {
    assert.deepEqual([...FACTURES_OUVERTES], ["Unpaid", "Overdue", "Partly Paid"]);
    assert.deepEqual([...DEVIS_EN_ATTENTE], ["Open", "Replied"]);
    assert.deepEqual([...COMMANDES_A_LIVRER], ["To Deliver and Bill", "To Deliver"]);
    assert.deepEqual([...FABRICATIONS_EN_COURS], ["Not Started", "In Process"]);
    assert.equal(PLAFOND_DE_LECTURE, 500);
  });

  test("la précision d'un chiffre s'accorde, et dit « rien » quand il n'y a rien", () => {
    const c = (combien: number) => ({ genre: "montant" as const, valeur: 0, combien, ton: "neutral" as const });
    assert.equal(TUILES["a-encaisser"].precision(c(0)), "Aucune facture ouverte");
    assert.equal(TUILES["a-encaisser"].precision(c(1)), "1 facture ouverte");
    assert.equal(TUILES["a-encaisser"].precision(c(3)), "3 factures ouvertes");
    assert.equal(TUILES["en-retard"].precision(c(0)), "Rien en retard");
    assert.equal(TUILES["en-retard"].precision(c(1)), "1 facture échue");
    assert.equal(TUILES["en-retard"].precision(c(2)), "2 factures échues");
    assert.equal(TUILES["devis-en-attente"].precision(c(0)), "Aucun devis sans réponse");
    assert.equal(TUILES["devis-en-attente"].precision(c(4)), "4 devis sans réponse");
    assert.equal(TUILES["commandes-a-livrer"].precision(c(0)), "Aucune commande à livrer");
    assert.equal(TUILES["commandes-a-livrer"].precision(c(1)), "Commande validée, pas encore livrée");
    assert.equal(TUILES["commandes-a-livrer"].precision(c(2)), "Commandes validées, pas encore livrées");
    assert.equal(TUILES["fabrications-en-cours"].precision(c(0)), "Aucun ordre lancé");
    assert.equal(TUILES["fabrications-en-cours"].precision(c(1)), "Ordre lancé ou à lancer");
    assert.equal(TUILES["fabrications-en-cours"].precision(c(5)), "Ordres lancés ou à lancer");
  });
});

// ── Ce que le code doit garder ────────────────────────────────────────────

describe("le métier est branché là où l'ERP se compose", () => {
  const acces = sansCommentaires(lire("src/lib/tenancy/acces-pages.ts"));

  test("la liste des écrans non proposés joint le métier, pour TOUT le monde — Dirigeant compris", () => {
    assert.match(acces, /session \? ecransCachesPourLEntreprise\(session\.tenantId\) : \[\],/);
    // Les refus par personne, eux, épargnent toujours le Dirigeant.
    assert.match(acces, /session && !session\.isManager \? pagesRefusees\(session\.tenantId, session\.userId\) : new Set<string>\(\),/);
    assert.match(acces, /return \[\.\.\.new Set\(\[\.\.\.personne, \.\.\.metier, \.\.\.cheminsMasquesParConformite\(\)\]\)\];/);
  });

  test("un écran hors métier n'est pas proposé à cocher salarié par salarié", () => {
    assert.match(acces, /const horsMetier = new Set\(caches\);/);
    assert.match(acces, /ecrans: TOUTES_RESSOURCES\.filter\(\(r\) => !horsMetier\.has\(`\$\{r\.base\}\/\$\{r\.slug\}`\)\)\.map/);
  });

  test("le métier ne FERME aucune adresse : la garde d'un écran ne regarde que les refus par personne", () => {
    for (const base of ["erp", "rh", "gantt", "crm"]) {
      const garde = lire(`src/app/${base}/[ressource]/layout.tsx`);
      assert.doesNotMatch(garde, /metier|ecransRetiresPour|ecransCaches/i, base);
      assert.match(garde, /pagesRefusees\(session\.tenantId, session\.userId\)/, base);
    }
  });

  test("le gabarit de l'ERP dépose le métier pour ses écrans, et une lecture en échec laisse l'ERP entier", () => {
    const gabarit = sansCommentaires(lire("src/app/erp/layout.tsx"));
    assert.match(gabarit, /const reglage = session \? await reglageDeLEntreprise\(session\.tenantId\)\.catch\(\(\) => null\) : null;/);
    assert.match(gabarit, /<FournisseurDeMetier metier=\{reglage\?\.metier \?\? null\} retires=\{refusees\} dirigeant=\{session\?\.isManager \?\? false\}>/);
  });

  test("le métier n'atteint ni le CRM, ni le RH, ni les projets : leurs mots ne changent pas", () => {
    for (const base of ["crm", "rh", "gantt"]) {
      assert.doesNotMatch(lire(`src/app/${base}/layout.tsx`), /FournisseurDeMetier/, base);
    }
  });

  test("le contexte se charge hors de Next : un fichier sans balise", () => {
    const contexte = lire("src/lib/metier/contexte.ts");
    assert.match(contexte, /^"use client";/);
    assert.match(contexte, /return createElement\(Contexte\.Provider, \{ value: valeur \}, children\);/);
    assert.doesNotMatch(sansCommentaires(contexte), /<Contexte\.Provider|<\/|\/>/);
  });

  test("le menu, les listes, les formulaires et les fiches lisent les mots du métier au même endroit", () => {
    const menu = lire("src/components/erp/sidebar.tsx");
    // Le menu rangé (26/10/2026) reçoit les mots du métier pour chaque écran.
    assert.match(menu, /menuErp\(retires, \(r\) => ressourcePourLeMetier\(r, metier\)\.libelle\)/);
    const resolution = sansCommentaires(lire("src/lib/erp/champs-maison.ts"));
    assert.match(resolution, /const \{ metier \} = useMetier\(\);\s*const ressource = ressourcePourLeMetier\(deBase, metier\);/);
  });

  test("le tableau de bord ne propose que les écrans affichés, et invite le SEUL Dirigeant qui n'a rien choisi", () => {
    const tableau = sansCommentaires(lire("src/components/erp/tableau-bord.tsx"));
    assert.match(tableau, /const fiche = metierDe\(metier \?\? METIER_PAR_DEFAUT\);/);
    // « À faire » (26/10/2026) ne compte que les écrans affichés à cette personne.
    assert.match(tableau, /A_FAIRE\.filter\(\(d\) => !horsMenu\.has\(`erp\/\$\{d\.slug\}`\)\)/);
    assert.match(tableau, /\{dirigeant && metier === null \? \(\s*<Link\s+href="\/settings\/metier"/);
    assert.match(tableau, /dirigeant && metier !== null \? \(\s*<Link href="\/settings\/metier"/);
  });

  test("un chiffre illisible s'affiche « — », les autres restent ; tout illisible se DIT", () => {
    const tableau = sansCommentaires(lire("src/components/erp/tableau-bord.tsx"));
    assert.match(tableau, /const indisponible = lus !== null && fiche\.tuiles\.every\(\(id\) => !lus\[id\]\);/);
    assert.match(tableau, /value="—" hint="Non lisible avec votre rôle"/);
    assert.match(tableau, /const lus = chiffres\?\.pour === cleDesTuiles \? chiffres\.lus : null;/);
  });

  test("une fiche ne propose pas de suite vers un écran que l'ERP n'affiche pas ici", () => {
    const fiche = sansCommentaires(lire("src/components/erp/document-view.tsx"));
    assert.match(fiche, /\.filter\(\(c\) => !horsMenu\.has\(`\$\{ressource\.base\}\/\$\{c\.cible\}`\)\)/);
    assert.match(fiche, /const \{ retires \} = useMetier\(\);\s*const horsMenu = new Set\(retires\);/);
  });
});

describe("le réglage, de l'écran à la base", () => {
  const route = sansCommentaires(lire("src/app/api/settings/metier/route.ts"));
  const depot = sansCommentaires(lire("src/lib/metier/depot.ts"));

  test("la route est réservée au Dirigeant, et à un forfait qui a l'ERP", () => {
    assert.match(route, /export async function PUT\(request: NextRequest\) \{\s*const garde = await requireManager\(\);\s*if \(!garde\.ok\) return garde\.response;/);
    assert.match(route, /if \(!planAllows\(session\.plan, "erp"\)\) \{\s*return NextResponse\.json\([^)]*\{ status: 403 \}\);/);
    assert.doesNotMatch(route, /export async function (GET|POST|DELETE|PATCH)/);
  });

  test("un métier hors catalogue est refusé ; un ERP sans écran aussi", () => {
    assert.match(route, /if \(!estUnMetier\(corps\.metier\)\) \{\s*return NextResponse\.json\([^)]*\{ status: 400 \}\);/);
    assert.match(route, /if \(affiches\.length < ECRANS_MINIMUM\) \{\s*return NextResponse\.json\([^)]*\{ status: 400 \}\);/);
  });

  test("ce qui est écrit est ce que le Dirigeant a COCHÉ, relu contre le catalogue ; l'entreprise vient de la session", () => {
    assert.match(route, /const reglage = reglageDepuisLesCoches\(corps\.metier, coches\);/);
    assert.match(route, /await enregistrerLeReglage\(session\.tenantId, reglage\)/);
    assert.doesNotMatch(route, /corps\.tenant|tenantId: corps|withoutTenant/);
  });

  test("sans liste d'écrans, ce sont ceux du métier — pas un ERP vide", () => {
    assert.match(route, /: ecransDuMetier\(corps\.metier\);/);
  });

  test("le dépôt lit et écrit sous le cloisonnement de l'entreprise, et relit tout contre le catalogue", () => {
    assert.match(depot, /withTenant\(tenantId, async \(tx\) => \{\s*const \{ rows \} = await tx\.query<Ligne>\(`SELECT metier, ajoutes, retires FROM erp_metiers WHERE tenant_id = \$1`, \[tenantId\]\);/);
    assert.match(depot, /return ligne \? normaliserReglage\(/);
    assert.match(depot, /const propre = normaliserReglage\(reglage\);/);
    assert.match(depot, /ON CONFLICT \(tenant_id\)\s+DO UPDATE SET metier = EXCLUDED\.metier,/);
    assert.match(depot, /\[tenantId, propre\.metier, propre\.ajoutes, propre\.retires\]/);
    assert.doesNotMatch(depot, /withoutTenant|DELETE FROM/);
  });

  test("un réglage illisible laisse l'ERP ENTIER, et le dit au journal — il ne fait pas tomber les gabarits", () => {
    assert.match(depot, /try \{\s*return ecransCaches\(await reglageDeLEntreprise\(tenantId\)\);\s*\} catch \(err\) \{\s*console\.error\([^;]*;\s*return \[\];/);
  });

  test("l'écran est introuvable pour un salarié, et rien n'est choisi d'office", () => {
    const page = sansCommentaires(lire("src/app/(shell)/settings/metier/page.tsx"));
    assert.match(page, /if \(!session\.isManager\) notFound\(\);/);
    const ecranMetier = sansCommentaires(lire("src/components/settings/metier.tsx"));
    // Le métier proposé porte une pastille ; la sélection de départ est le réglage ENREGISTRÉ, ou rien.
    assert.match(ecranMetier, /useState<MetierId \| null>\(initial\?\.metier \?\? null\)/);
    assert.match(ecranMetier, /const propose = proposition\?\.metier === m\.id;/);
    assert.doesNotMatch(ecranMetier, /useState<MetierId \| null>\([^)]*proposition/);
  });

  test("la proposition n'écrit rien, et n'envoie au registre que le SIREN", () => {
    const proposition = sansCommentaires(lire("src/lib/metier/proposition.ts"));
    assert.doesNotMatch(proposition, /withTenant|INSERT|UPDATE|enregistrer/);
    assert.match(proposition, /const fiche = siren \? await ficheAuRegistre\(siren\) : null;/);
    assert.match(proposition, /const siren = normaliserSiren\(entreprise\?\.siren \?\? ""\);/);
  });
});

describe("la migration 077", () => {
  const sql = lire("migrations/077_erp_metiers.up.sql");
  const code = sql.replace(/^\s*--.*$/gm, "");

  test("une ligne par entreprise, emportée avec elle", () => {
    assert.match(code, /tenant_id\s+uuid PRIMARY KEY REFERENCES tenants\(id\) ON DELETE CASCADE,/);
  });

  test("cloisonnée, y compris pour le propriétaire de la table", () => {
    assert.match(code, /ALTER TABLE erp_metiers ENABLE ROW LEVEL SECURITY;/);
    assert.match(code, /ALTER TABLE erp_metiers FORCE ROW LEVEL SECURITY;/);
    assert.match(code, /CREATE POLICY tenant_isolation ON erp_metiers\s+USING \(tenant_id = app_current_tenant\(\)\)\s+WITH CHECK \(tenant_id = app_current_tenant\(\)\);/);
  });

  test("l'application pose et corrige, sans jamais supprimer", () => {
    assert.match(code, /GRANT SELECT, INSERT, UPDATE ON erp_metiers TO nodeos_app;/);
    assert.doesNotMatch(code, /GRANT[^;]*DELETE|GRANT ALL/);
    assert.equal(code.split("TO nodeos_app").length - 1, 1, "un seul octroi à l'application");
  });

  test("l'exploitant compte les métiers choisis, sans lire le détail des écrans", () => {
    assert.match(code, /REVOKE ALL ON erp_metiers FROM nodeos_admin;/);
    assert.match(code, /GRANT SELECT \(tenant_id, metier, modifie_le\) ON erp_metiers TO nodeos_admin;/);
  });

  test("la base ne garde que des clés d'écrans, et un nom de métier bien formé", () => {
    assert.match(code, /CHECK \(metier ~ '\^\[a-z\]\[a-z-\]\{1,23\}\$'\)/);
    assert.match(code, /CHECK \(array_to_string\(ajoutes \|\| retires, ','\) ~ '\^\(\[a-z\]\+\/\[a-z0-9-\]\+\(,\|\$\)\)\*\$'\)/);
    // Chaque nom du catalogue passe ce contrôle ; chaque clé d'écran aussi.
    for (const id of IDS_DES_METIERS) assert.match(id, /^[a-z][a-z-]{1,23}$/);
    for (const cle of TOUS) assert.match(cle, /^[a-z]+\/[a-z0-9-]+$/);
  });

  test("aucune reprise des entreprises existantes : sans ligne, tout l'ERP", () => {
    assert.doesNotMatch(code, /INSERT INTO|\bUPDATE\s+\w+\s+SET\b/);
  });

  test("le retour retire la table, et rien d'autre", () => {
    const retour = lire("migrations/077_erp_metiers.down.sql").replace(/^\s*--.*$/gm, "").trim();
    assert.equal(retour, "DROP TABLE IF EXISTS erp_metiers;");
  });
});
