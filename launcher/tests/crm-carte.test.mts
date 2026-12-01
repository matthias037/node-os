import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CHAMPS_MAISON_PISTE,
  CHAMPS_PERSONNALISES_CRM,
  CHAMP_ADRESSE,
  CHAMP_CODE_POSTAL,
  CHAMP_COULEUR,
  CHAMP_VILLE,
  COULEURS_PISTE,
  libelleCouleur,
  teinteDe,
} from "@/config/crm-champs";
import { RESSOURCES_CRM } from "@/config/crm";
import {
  ADRESSES_PAR_APPEL,
  NOTE_MINIMALE,
  NOTE_MINIMALE_COMMUNE,
  NOUVELLES_PAR_APPEL,
  accepterAdresse,
  accepterCommune,
  adresseEnTexte,
  cleDAdresse,
  codePostalDe,
  communeAmbigue,
  communeEnTexte,
  depuisLeNumero,
  lireReponse,
  nomDeCommune,
  situable,
  type PositionDAdresse,
} from "@/lib/crm/position";
import {
  ETATS_SUR_CARTE,
  SANS_COULEUR,
  TEINTE_NEUTRE,
  TEINTE_SANS_COULEUR,
  legendeDeCarte,
  pointsDeCarte,
  resumeDeCarte,
  teinteDEtat,
  titreDePiste,
  valeurDeFiltre,
  type PisteDeCarte,
} from "@/lib/crm/carte";
import { sansChampsMaison } from "@/lib/erp/champs-maison";
import { DERNIERE_MISE_A_JOUR, SOUS_TRAITANTS } from "@/config/legal";
import { champsModifiables } from "@/lib/erp/actions-groupees";

/**
 * La couleur d'une piste, son adresse, et la carte du CRM (12/10/2026).
 *
 * Demandes du propriétaire : « pouvoir mettre une couleur » sur une piste, et
 * « une carte interactive où l'on voit toutes nos entreprises avec leurs
 * statuts ». Ces essais fixent ce qui rend l'ensemble sûr :
 *
 *   • les champs ajoutés aux pistes sont FACULTATIFS partout — un site qui ne
 *     les a pas garde sa liste de pistes ;
 *   • une adresse ne devient un point que si le service en est sûr — jamais un
 *     point au hasard ;
 *   • ce que la carte ne montre pas se compte.
 *
 * La base est éprouvée par `ESSAIS=positions ./ops/essai-connecteurs.sh`, la
 * géométrie par `tests/carte-mercator.test.mts`.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
const pistes = RESSOURCES_CRM.find((r) => r.slug === "pistes")!;

/** Une réponse du service, dans le format relevé sur le vrai le 12/10/2026. */
const reponse = (...features: { lon: number; lat: number; p: Record<string, unknown> }[]) => ({
  type: "FeatureCollection",
  features: features.map((f) => ({ type: "Feature", geometry: { type: "Point", coordinates: [f.lon, f.lat] }, properties: f.p })),
});
const LAITIERE = { adresse: "19 rue Laitière", codePostal: "14400", ville: "Bayeux" };

describe("les champs que NØDE OS ajoute à une piste", () => {
  test("quatre champs, et la position n'en fait pas partie", () => {
    assert.deepEqual([...CHAMPS_MAISON_PISTE], [CHAMP_COULEUR, CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE]);
    assert.deepEqual(
      CHAMPS_PERSONNALISES_CRM.map((c) => `${c.dt}.${c.fieldname}`),
      ["CRM Lead.nodeos_couleur", "CRM Lead.nodeos_adresse", "CRM Lead.nodeos_code_postal", "CRM Lead.nodeos_ville"],
    );
    // ⚠️  L'écrire sur la piste changerait sa date de « dernier échange ».
    assert.ok(!CHAMPS_PERSONNALISES_CRM.some((c) => /lat|lon|position/.test(c.fieldname)));
  });

  test("chacun se range après un champ qui existe : le précédent, ou un champ d'origine", () => {
    const poses = new Set<string>(["status"]);
    for (const c of CHAMPS_PERSONNALISES_CRM) {
      assert.ok(poses.has(c.insert_after), `${c.fieldname} après ${c.insert_after}`);
      poses.add(c.fieldname);
    }
  });

  test("⚠️  la couleur est un choix dont la PREMIÈRE ligne est vide : une piste naît sans couleur", () => {
    const couleur = CHAMPS_PERSONNALISES_CRM.find((c) => c.fieldname === CHAMP_COULEUR)!;
    assert.equal(couleur.fieldtype, "Select");
    assert.deepEqual(couleur.options?.split("\n"), ["", "rouge", "orange", "jaune", "vert", "bleu", "violet"]);
  });

  test("six couleurs, aux valeurs que la base garde — elles ne se renomment pas", () => {
    assert.deepEqual(COULEURS_PISTE.map((c) => c.valeur), ["rouge", "orange", "jaune", "vert", "bleu", "violet"]);
    assert.equal(new Set(COULEURS_PISTE.map((c) => c.teinte)).size, 6);
    for (const c of COULEURS_PISTE) assert.match(c.teinte, /^#[0-9a-f]{6}$/);
  });

  test("une valeur vide ou inconnue n'a pas de teinte", () => {
    assert.equal(teinteDe("rouge"), "#e5484d");
    assert.equal(libelleCouleur("vert"), "Vert");
    for (const v of ["", null, undefined, "fuchsia", 3]) {
      assert.equal(teinteDe(v), null);
      assert.equal(libelleCouleur(v), null);
    }
  });
});

describe("la piste les porte, sans en dépendre", () => {
  test("le registre les déclare facultatifs, et nomme la couleur", () => {
    assert.deepEqual([...(pistes.champsMaison ?? [])], [CHAMP_COULEUR, CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE]);
    assert.equal(pistes.champCouleur, CHAMP_COULEUR);
  });

  test("la ville est une colonne — c'est ce qui la rend cherchable", () => {
    assert.ok(pistes.colonnes.some((c) => c.nom === CHAMP_VILLE && c.secondaire));
  });

  test("adresse, code postal, ville et couleur se saisissent dans la fiche", () => {
    const noms = (pistes.champsOptionnels ?? []).map((c) => c.nom);
    for (const champ of CHAMPS_MAISON_PISTE) assert.ok(noms.includes(champ), champ);
    const couleur = pistes.champsOptionnels!.find((c) => c.nom === CHAMP_COULEUR)!;
    assert.equal(couleur.type, "liste");
    assert.deepEqual(couleur.choix?.map((c) => c.valeur), COULEURS_PISTE.map((c) => c.valeur));
    assert.equal(couleur.requis, undefined);
  });

  test("la couleur se pose d'un coup sur plusieurs pistes cochées", () => {
    assert.ok(champsModifiables(pistes).some((c) => c.nom === CHAMP_COULEUR));
  });

  test("⚠️  sur un site qui ne les a pas, la piste est servie sans eux — ni colonne, ni champ, ni couleur", () => {
    const nue = sansChampsMaison(pistes);
    const tout = [...nue.colonnes.map((c) => c.nom), ...nue.champs.map((c) => c.nom), ...(nue.champsOptionnels ?? []).map((c) => c.nom)];
    for (const champ of CHAMPS_MAISON_PISTE) assert.ok(!tout.includes(champ), champ);
    assert.equal(nue.champCouleur, undefined);
    assert.equal(nue.champsMaison, undefined);
    // Le reste est intact : les deux champs obligatoires, les colonnes d'origine.
    assert.deepEqual(nue.champs.map((c) => c.nom), pistes.champs.map((c) => c.nom));
    assert.equal(nue.colonnes.length, pistes.colonnes.length - 1);
    assert.equal(nue.kanban, pistes.kanban);
  });

  test("une ressource sans champ maison est rendue telle quelle", () => {
    const affaires = RESSOURCES_CRM.find((r) => r.slug === "affaires")!;
    assert.equal(sansChampsMaison(affaires), affaires);
  });

  test("aucune autre ressource du CRM ne demande ces champs", () => {
    for (const r of RESSOURCES_CRM.filter((x) => x.slug !== "pistes")) {
      assert.equal(r.champsMaison, undefined, r.slug);
      assert.equal(r.champCouleur, undefined, r.slug);
    }
  });
});

describe("l'écran ne les demande qu'une fois le site vérifié", () => {
  const liste = lire("src/components/erp/liste-view.tsx");
  const maison = lire("src/lib/erp/champs-maison.ts");
  const api = lire("src/lib/erp/api.ts");

  test("la liste attend la réponse avant de lire", () => {
    assert.match(liste, /useEffect\(\(\) => \{\s+if \(!connu\) return;\s+void lire\(true\);\s+\}, \[lire, connu\]\);/);
  });

  test("⚠️  si Frappe refuse quand même un champ, la liste se relit sans eux au lieu d'échouer", () => {
    assert.match(liste, /if \(\(ressource\.champsMaison\?\.length \?\? 0\) > 0 && estChampRefuse\(e\)\) \{\s+setRefuse\(true\);\s+return;\s+\}/);
    assert.match(liste, /\(refuse \? sansChampsMaison\(duSite\.ressource\) : duSite\.ressource\)/);
    // Vérifié sur un vrai Frappe 15 : 417, « Field not permitted in query ».
    assert.match(api, /return \/Field not permitted in query\|Unknown column\/i\.test\(corps\);/);
  });

  test("la couleur est demandée avec les colonnes, et seulement si la ressource la porte encore", () => {
    assert.match(liste, /\.\.\.\(ressource\.champCouleur \? \[ressource\.champCouleur\] : \[\]\),/);
  });

  test("le filtre par couleur porte sur ce qui est chargé — jamais une requête de plus", () => {
    assert.match(liste, /champCouleur && couleur && documents \? documents\.filter\(\(d\) => d\[champCouleur\] === couleur\) : documents;/);
    assert.match(liste, /rows=\{affiches \?\? documents\}/);
    // Les gestes groupés, eux, gardent toute la liste : une piste cochée puis filtrée reste cochée.
    assert.match(liste, /<ActionsGroupees\s+ressource=\{ressource\}\s+documents=\{documents\}/);
  });

  test("le filtre ne s'affiche que si une piste porte une couleur", () => {
    assert.match(liste, /champCouleur && documents && affiches && \(colorees \|\| couleur\) \?/);
  });

  test("une ressource change : le filtre et le refus repartent de zéro", () => {
    // Le filtre par projet et ses noms aussi (16/10/2026) : ceux des relances
    // n'ont rien à faire sur la liste des notes.
    assert.match(
      liste,
      /setChoisis\(new Set\(\)\);\s+setCouleur\(null\);\s+setProjetChoisi\(null\);\s+setLibellesProjets\(new Map\(\)\);\s+setRefuse\(false\);/,
    );
  });

  test("une seule demande par page, et un « non » n'est pas gardé", () => {
    assert.match(maison, /let demande = demandes\.get\(base\);\s+if \(!demande\) \{/);
    assert.match(maison, /if \(!pret\) demandes\.delete\(base\);/);
    assert.match(maison, /\.catch\(\(\) => false\);/);
  });

  test("⚠️  la liste n'attend pas le serveur indéfiniment", () => {
    assert.match(maison, /const DELAI_MS = 6_000;/);
    assert.match(maison, /signal: AbortSignal\.timeout\(DELAI_MS\) \}\)/);
  });

  test("un logiciel sans champ maison répond oui sans rien demander", () => {
    assert.match(maison, /const route = ROUTES\[base\];\s+if \(!route\) return Promise\.resolve\(true\);/);
    // L'ERP a les siens depuis le 16/10/2026 (sous-traitance, catégorie d'un document).
    assert.match(maison, /const ROUTES: Record<string, string> = \{ crm: "\/api\/crm\/champs", erp: "\/api\/erp\/champs" \};/);
  });

  test("⚠️  la ressource servie ne change pas d'identité à chaque rendu", () => {
    assert.match(maison, /const nue = useMemo\(\(\) => sansChampsMaison\(ressource\), \[ressource\]\);/);
  });

  test("le formulaire ne se monte qu'une fois la réponse connue", () => {
    const formulaire = lire("src/components/erp/formulaire-view.tsx");
    assert.match(formulaire, /const \{ ressource, connu \} = useRessourceDuSite\(ressourceParSlug\(slug\)!\);\s+if \(!connu\) \{/);
    assert.match(formulaire, /return <FormulaireDuSite ressource=\{ressource\} nom=\{nom\} \/>;/);
  });

  test("une liste déroulante facultative peut rester vide", () => {
    const formulaire = lire("src/components/erp/formulaire-view.tsx");
    assert.match(formulaire, /!champ\.requis && champ\.defaut === undefined && !champ\.choix\?\.some\(\(c\) => c\.valeur === ""\) \? \(\s+<option value="">—<\/option>/);
  });
});

describe("le serveur pose les champs, une fois par entreprise", () => {
  const route = lire("src/app/api/crm/champs/route.ts");
  const pose = lire("src/lib/frappe-sync/champs-crm.ts");

  test("la route n'a ni bride ni entrée lue du navigateur", () => {
    assert.doesNotMatch(route, /enforceRateLimit|consumeRateLimit/);
    assert.doesNotMatch(route, /request\.json|NextRequest/);
    assert.match(route, /export async function POST\(\) \{\s+const garde = await requireSession\(\);\s+if \(!garde\.ok\) return garde\.response;/);
  });

  test("deux onglets ouverts ensemble attendent la même vérification", () => {
    assert.match(route, /let verification = verifiees\.get\(tenantId\);\s+if \(!verification\) \{/);
    assert.match(route, /verifiees\.set\(tenantId, verification\);/);
  });

  test("un échec n'est pas gardé, et ne se montre pas comme une erreur", () => {
    assert.match(route, /verification\.catch\(\(\) => verifiees\.delete\(tenantId\)\);/);
    assert.match(route, /return NextResponse\.json\(\{ pret: false \}\);/);
    assert.doesNotMatch(route, /status: 5\d\d/);
  });

  test("un champ qui existe n'est jamais recréé, et tous sont lus d'une seule requête", () => {
    assert.match(pose, /if \(presents\.has\(`\$\{champ\.dt\}\/\$\{champ\.fieldname\}`\)\) continue;/);
    assert.equal((pose.match(/listDocsOnTarget</g) ?? []).length, 1);
    assert.match(pose, /await createDocOnTarget\(target, "Custom Field", \{ \.\.\.champ \}\);/);
  });

  test("un nouvel espace les reçoit dès sa création", () => {
    const ouvrier = lire("src/lib/frappe-sync/worker.ts");
    // Dans le provisionnement, et sans pouvoir le faire échouer : l'espace est
    // utilisable sans eux, la route les reposera à la première ouverture du CRM.
    assert.match(ouvrier, /try \{\s+await ensureCrmFields\(target\);\s+\} catch \(err\) \{\s+console\.error\(/);
  });
});

describe("d'une adresse à un texte", () => {
  test("la rue, puis le code postal et la ville", () => {
    assert.equal(adresseEnTexte(LAITIERE), "19 rue Laitière 14400 Bayeux");
    assert.equal(adresseEnTexte({ adresse: "", codePostal: "14400", ville: "Bayeux" }), "14400 Bayeux");
    assert.equal(adresseEnTexte({ adresse: "  19   rue\tLaitière ", codePostal: 14400, ville: " Bayeux " }), "19 rue Laitière 14400 Bayeux");
    assert.equal(adresseEnTexte({}), "");
    assert.equal(communeEnTexte(LAITIERE), "14400 Bayeux");
  });

  test("la clé d'une adresse ignore la casse et les espaces", () => {
    assert.equal(cleDAdresse(LAITIERE), "19 rue laitière 14400 bayeux");
    assert.equal(cleDAdresse({ adresse: "19  RUE  LAITIÈRE", codePostal: "14400", ville: "BAYEUX" }), cleDAdresse(LAITIERE));
    assert.notEqual(cleDAdresse({ ...LAITIERE, adresse: "21 rue Laitière" }), cleDAdresse(LAITIERE));
  });

  test("un code postal français a cinq chiffres ; le reste est du texte", () => {
    assert.equal(codePostalDe("14400"), "14400");
    assert.equal(codePostalDe(" 14 400 "), "14400");
    assert.equal(codePostalDe(14400), "14400");
    for (const v of ["1440", "144000", "14A00", "", null, "Bayeux"]) assert.equal(codePostalDe(v), null);
  });

  test("⚠️  la commune se demande par son NOM ; le code postal filtre, il ne se demande pas", () => {
    // Relevé sur le vrai service : « 14740 Thue et Mue » est noté 0,59 (refusé),
    // « Thue et Mue » 0,94 — une commune nouvelle porte plusieurs codes postaux.
    assert.equal(nomDeCommune({ adresse: "5 Voie des Alliés", codePostal: "14740", ville: "Thue et Mue" }), "Thue et Mue");
    assert.equal(nomDeCommune({ codePostal: "14400", ville: "" }), "14400");
    assert.equal(nomDeCommune({}), "");
  });

  test("⚠️  un lieu-dit ou une zone devant le numéro : la rue se redemande depuis son numéro", () => {
    // Relevé sur le vrai service : la première forme est notée 0,49, la seconde 0,95.
    assert.equal(depuisLeNumero("Zone Artisanale de la Colombe 46 Rue de la Herviere"), "46 Rue de la Herviere");
    assert.equal(depuisLeNumero("Le Calvaire 7 Route du Moto-Cross"), "7 Route du Moto-Cross");
    assert.equal(depuisLeNumero("Bretteville l'Orgueilleuse 5 bis Voie des Allies"), "5 bis Voie des Allies");
    assert.equal(depuisLeNumero("Résidence du Parc 12B rue Haute"), "12B rue Haute");
  });

  test("une adresse qui commence par son numéro, ou n'en a pas, n'a rien à retirer", () => {
    assert.equal(depuisLeNumero("19 rue Laitière"), null);
    assert.equal(depuisLeNumero("Zone Artisanale d'Hennequeville"), null);
    assert.equal(depuisLeNumero("rue qui n'existe nulle part 999"), null, "un nombre en fin de ligne n'est pas un numéro de rue");
    assert.equal(depuisLeNumero("Bat 12345 ZI Nord"), null, "cinq chiffres : un code, pas un numéro");
    assert.equal(depuisLeNumero(""), null);
    assert.equal(depuisLeNumero(null), null);
  });

  test("⚠️  sans ville ni code postal, il n'y a rien à chercher", () => {
    assert.equal(situable(LAITIERE), true);
    assert.equal(situable({ adresse: "", codePostal: "", ville: "Bayeux" }), true);
    assert.equal(situable({ adresse: "", codePostal: "14400", ville: "" }), true);
    // « 12 rue de la Paix », seule, a été posée à Cherbourg par le vrai service.
    assert.equal(situable({ adresse: "12 rue de la Paix", codePostal: "", ville: "" }), false);
    assert.equal(situable({}), false);
  });
});

describe("ce qu'on croit d'une réponse du service", () => {
  const bonne = reponse({ lon: -0.702637, lat: 49.276188, p: { score: 0.97, type: "housenumber", postcode: "14400", label: "19 Rue Laitière 14400 Bayeux" } });

  test("⚠️  les coordonnées sont rendues longitude D'ABORD", () => {
    const r = lireReponse(bonne)!;
    assert.equal(r.lat, 49.276188);
    assert.equal(r.lon, -0.702637);
    assert.equal(r.note, 0.97);
    assert.equal(r.codePostal, "14400");
  });

  test("une réponse vide ou illisible ne donne rien", () => {
    for (const corps of [null, {}, { features: [] }, { features: [{}] }, { features: [{ geometry: { coordinates: ["a", "b"] } }] }, "texte", { features: [{ geometry: { coordinates: [200, 95] } }] }]) {
      assert.equal(lireReponse(corps), null, JSON.stringify(corps));
    }
  });

  test("une adresse bien notée, au bon code postal, est une position", () => {
    assert.deepEqual(accepterAdresse(lireReponse(bonne), LAITIERE), { lat: 49.276188, lon: -0.702637, precision: "adresse", libelle: "19 Rue Laitière 14400 Bayeux" });
  });

  test("⚠️  une ressemblance n'est pas une adresse : « Place de la Liberté » a rendu « Rue de la Poterie », notée 0,53", () => {
    const ressemblance = reponse({ lon: -0.707218, lat: 49.274648, p: { score: 0.5254669377990431, type: "street", postcode: "14400", label: "Rue de la Poterie 14400 Bayeux" } });
    assert.equal(accepterAdresse(lireReponse(ressemblance), { adresse: "Place de la Liberté", codePostal: "14400", ville: "Bayeux" }), null);
    assert.equal(NOTE_MINIMALE, 0.7);
    const limite = (note: number) => accepterAdresse(lireReponse(reponse({ lon: 1, lat: 45, p: { score: note, type: "street", postcode: "14400" } })), LAITIERE);
    assert.equal(limite(0.69), null);
    assert.notEqual(limite(0.7), null);
  });

  test("une réponse sans note n'est pas une réponse sûre", () => {
    const sansNote = reponse({ lon: -0.7, lat: 49.27, p: { type: "housenumber", postcode: "14400" } });
    assert.equal(lireReponse(sansNote)!.note, 0);
    assert.equal(accepterAdresse(lireReponse(sansNote), LAITIERE), null);
    assert.equal(accepterCommune(lireReponse(sansNote), LAITIERE), null);
  });

  test("un autre code postal que celui de la fiche est refusé", () => {
    const ailleurs = reponse({ lon: 2.35, lat: 48.85, p: { score: 0.95, type: "housenumber", postcode: "75004" } });
    assert.equal(accepterAdresse(lireReponse(ailleurs), LAITIERE), null);
    // Sans code postal sur la fiche, il n'y a rien à comparer.
    assert.notEqual(accepterAdresse(lireReponse(ailleurs), { adresse: "1 rue X", codePostal: "", ville: "Paris" }), null);
  });

  test("une commune rendue pour une adresse n'est pas « à l'adresse »", () => {
    const commune = reponse({ lon: -0.702334, lat: 49.278188, p: { score: 0.95, type: "municipality", postcode: "14400", label: "Bayeux" } });
    assert.equal(accepterAdresse(lireReponse(commune), LAITIERE), null);
    assert.deepEqual(accepterCommune(lireReponse(commune), LAITIERE), { lat: 49.278188, lon: -0.702334, precision: "commune", libelle: "Bayeux" });
  });

  test("la commune doit être dans le bon département", () => {
    const antilles = reponse({ lon: -63.079427, lat: 18.087387, p: { score: 0.9, type: "municipality", postcode: "97150", label: "Saint-Martin" } });
    assert.equal(accepterCommune(lireReponse(antilles), { adresse: "", codePostal: "14400", ville: "Saint-Martin" }), null);
    assert.equal(accepterCommune(lireReponse(reponse({ lon: 1, lat: 45, p: { score: NOTE_MINIMALE_COMMUNE - 0.01, type: "municipality" } })), {}), null);
    assert.equal(NOTE_MINIMALE_COMMUNE, 0.6);
  });

  test("⚠️  deux communes du même nom, sans code postal pour départager : on renonce", () => {
    const homonymes = reponse(
      { lon: -63.07, lat: 18.08, p: { score: 0.9, type: "municipality", name: "Saint-Martin", postcode: "97150" } },
      { lon: 6.75, lat: 48.57, p: { score: 0.88, type: "municipality", name: "Saint Martin", postcode: "54450" } },
      { lon: 0.2, lat: 43.2, p: { score: 0.8, type: "municipality", name: "Saint-Martin-de-Ré", postcode: "17410" } },
    );
    assert.equal(communeAmbigue(homonymes), true);
    const unique = reponse(
      { lon: -0.7, lat: 49.27, p: { score: 0.95, type: "municipality", name: "Bayeux", postcode: "14400" } },
      { lon: -0.6, lat: 49.2, p: { score: 0.4, type: "municipality", name: "Bayeux-sur-Mer", postcode: "14000" } },
    );
    assert.equal(communeAmbigue(unique), false);
    assert.equal(communeAmbigue(reponse()), false);
    assert.equal(communeAmbigue(null), false);
  });

  test("six décimales sont gardées : une dizaine de centimètres", () => {
    const fine = reponse({ lon: -0.70263749, lat: 49.27618851, p: { score: 0.97, type: "housenumber", postcode: "14400" } });
    const p = accepterAdresse(lireReponse(fine), LAITIERE)!;
    assert.equal(p.lat, 49.276189);
    assert.equal(p.lon, -0.702637);
  });
});

describe("le serveur demande l'adresse, puis la commune", () => {
  const geocodage = lire("src/lib/crm/geocodage.ts");
  const route = lire("src/app/api/crm/positions/route.ts");
  const positions = lire("src/lib/crm/positions.ts");

  test("l'adresse du service est celle de la Géoplateforme, sans clé", () => {
    assert.match(geocodage, /const SERVICE = "https:\/\/data\.geopf\.fr\/geocodage\/search";/);
    assert.doesNotMatch(geocodage, /apikey|api_key|Authorization/i);
  });

  test("une rue sans ville n'est jamais envoyée", () => {
    assert.match(geocodage, /export async function situer\(a: AdresseDePiste\): Promise<PositionTrouvee \| null> \{[^}]*if \(!situable\(a\)\) return null;/);
  });

  test("⚠️  une saturation arrête la série ; toute autre panne vaut « rien trouvé »", () => {
    assert.match(geocodage, /if \(reponse\.status === 429\) throw new ServiceSature\(\);/);
    assert.match(geocodage, /if \(erreur instanceof ServiceSature\) throw erreur;\s+return null;/);
    assert.match(geocodage, /else if \(r\.reason instanceof ServiceSature\) sature = true;/);
    assert.match(geocodage, /for \(let debut = 0; debut < adresses\.length && !sature; debut \+= EN_PARALLELE\)/);
  });

  test("chaque appel au service a un délai", () => {
    assert.match(geocodage, /signal: AbortSignal\.timeout\(DELAI_MS\),/);
  });

  test("sans code postal, la commune est demandée en trois exemplaires pour repérer un homonyme", () => {
    assert.match(geocodage, /\.\.\.\(codePostal \? \{\} : \{ limit: "3" \}\)/);
    assert.match(geocodage, /if \(!codePostal && communeAmbigue\(corps\)\) return null;/);
  });

  test("la commune est demandée par son nom, le code postal en filtre", () => {
    assert.match(geocodage, /const nom = nomDeCommune\(a\);\s+const corps = await sansEchec\(\{ q: nom, type: "municipality", \.\.\.filtre,/);
    assert.doesNotMatch(geocodage, /q: commune, type: "municipality"/);
  });

  test("l'adresse est redemandée depuis son numéro avant de se rabattre sur la commune", () => {
    assert.match(geocodage, /const rue = depuisLeNumero\(a\.adresse\);\s+if \(rue\) \{\s+const seconde = accepterAdresse\(lireReponse\(await sansEchec\(\{ q: `\$\{rue\} \$\{commune\}`, \.\.\.filtre \}\)\), a\);\s+if \(seconde\) return seconde;/);
  });

  test("un code postal qui ne donne rien : la commune par son nom, et un homonyme fait renoncer", () => {
    assert.match(geocodage, /if \(parFiltre \|\| !codePostal \|\| nom === codePostal\) return parFiltre;/);
    assert.match(geocodage, /const sansFiltre = await sansEchec\(\{ q: nom, type: "municipality", limit: "3" \}\);\s+if \(communeAmbigue\(sansFiltre\)\) return null;\s+return accepterCommune\(lireReponse\(sansFiltre\), a\);/);
  });

  test("⚠️  la route ne rend jamais 429 : la bride reporte, elle ne refuse pas", () => {
    assert.doesNotMatch(route, /enforceRateLimit/);
    assert.match(route, /const bride = await consumeRateLimit\("geocodage", tenantId\);\s+plusTard = !bride\.allowed;\s+return bride\.allowed;/);
    assert.doesNotMatch(route, /status: 429/);
  });

  test("la route borne ce qu'elle reçoit, et ne lit que trois champs par adresse", () => {
    assert.match(route, /corps\.adresses\.length === 0 \|\| corps\.adresses\.length > ADRESSES_PAR_APPEL/);
    assert.match(route, /return \{ adresse: texte\(o\.adresse\), codePostal: texte\(o\.codePostal\), ville: texte\(o\.ville\) \};/);
    assert.equal(ADRESSES_PAR_APPEL, 200);
    assert.equal(NOUVELLES_PAR_APPEL, 24);
  });

  test("l'empreinte mêle l'entreprise à l'adresse, l'entreprise d'abord", () => {
    assert.match(positions, /createHash\("sha256"\)\.update\(`\$\{tenantId\}\\n\$\{cle\}`\)\.digest\("hex"\)/);
  });

  test("la base n'est pas tenue ouverte pendant qu'on interroge le service", () => {
    const lecture = positions.indexOf("const connues = await withTenant(");
    const demande = positions.indexOf("await situerPlusieurs(");
    const ecriture = positions.indexOf("await withTenant(tenantId, async (tx) => {\n        for (const { cle, p } of aEcrire)");
    assert.ok(lecture > 0 && demande > lecture && ecriture > demande);
  });

  test("ce qui n'a pas été demandé (saturation) n'est pas écrit", () => {
    assert.match(positions, /\.filter\(\(x\): x is \{ cle: string; p: NonNullable<typeof x\.p> \| null \} => x\.p !== undefined\);/);
  });
});

describe("la carte : quelles pistes, de quelle couleur", () => {
  const P = (name: string, plus: Record<string, unknown> = {}): PisteDeCarte => ({ name, lead_name: name, status: "New", nodeos_ville: "Bayeux", ...plus });
  const ici = (precision: "adresse" | "commune" = "adresse"): PositionDAdresse => ({ etat: "trouvee", lat: 49.27, lon: -0.7, precision });
  const lot = [
    P("A", { status: "New", nodeos_couleur: "rouge" }),
    P("B", { status: "Qualified" }),
    P("C", { status: "Qualified", nodeos_couleur: "rouge" }),
    P("D", { status: "Étudie" }),
    P("E", { nodeos_ville: "", nodeos_code_postal: "" }),
    P("F"),
    P("G"),
  ];
  const positions = new Map<string, PositionDAdresse>([
    ["A", ici()],
    ["B", ici("commune")],
    ["C", ici()],
    ["D", ici()],
    ["F", { etat: "introuvable" }],
    ["G", { etat: "reportee" }],
  ]);

  test("seules les pistes situées ont un point", () => {
    const points = pointsDeCarte(lot, positions, "etat", new Set());
    assert.deepEqual(points.map((p) => p.id), ["A", "B", "C", "D"]);
    assert.equal(points[1].precision, "commune");
  });

  test("par état : la couleur de l'état, et le gris pour un état ajouté par l'entreprise", () => {
    const points = pointsDeCarte(lot, positions, "etat", new Set());
    assert.equal(points[0].teinte, teinteDEtat("New"));
    assert.equal(points[1].teinte, teinteDEtat("Qualified"));
    assert.equal(points[3].teinte, TEINTE_NEUTRE);
    assert.equal(new Set(ETATS_SUR_CARTE.map((e) => e.teinte)).size, ETATS_SUR_CARTE.length);
  });

  test("par couleur : celle de la piste, et un gris pour celles qui n'en ont pas", () => {
    const points = pointsDeCarte(lot, positions, "couleur", new Set());
    assert.equal(points[0].teinte, teinteDe("rouge"));
    assert.equal(points[1].teinte, TEINTE_SANS_COULEUR);
  });

  test("une valeur masquée dans la légende retire ses pistes", () => {
    assert.deepEqual(pointsDeCarte(lot, positions, "etat", new Set(["Qualified"])).map((p) => p.id), ["A", "D"]);
    assert.deepEqual(pointsDeCarte(lot, positions, "couleur", new Set([SANS_COULEUR])).map((p) => p.id), ["A", "C"]);
    assert.deepEqual(pointsDeCarte(lot, positions, "couleur", new Set(["rouge"])).map((p) => p.id), ["B", "D"]);
  });

  test("une couleur inconnue vaut « sans couleur »", () => {
    assert.equal(valeurDeFiltre(P("X", { nodeos_couleur: "fuchsia" }), "couleur"), SANS_COULEUR);
    assert.equal(valeurDeFiltre(P("X", { nodeos_couleur: "bleu" }), "couleur"), "bleu");
    assert.equal(valeurDeFiltre(P("X", { status: "Contacted" }), "etat"), "Contacted");
  });

  test("⚠️  ce que la carte ne montre pas se compte, avec sa raison", () => {
    assert.deepEqual(resumeDeCarte(lot, positions), { pistes: 7, situees: 4, aLaCommune: 1, sansAdresse: 1, introuvables: 1, enAttente: 1 });
    const r = resumeDeCarte(lot, positions);
    assert.equal(r.situees + r.sansAdresse + r.introuvables + r.enAttente, r.pistes, "aucune piste n'échappe au compte");
  });

  test("une piste sans réponse du tout est « en attente », pas « introuvable »", () => {
    assert.deepEqual(resumeDeCarte([P("Z")], new Map()), { pistes: 1, situees: 0, aLaCommune: 0, sansAdresse: 0, introuvables: 0, enAttente: 1 });
  });

  test("la légende ne liste que ce qui est sur la carte, dans l'ordre du processus", () => {
    assert.deepEqual(
      legendeDeCarte(lot, positions, "etat", COULEURS_PISTE).map((l) => [l.valeur, l.nombre]),
      [
        ["New", 1],
        ["Qualified", 2],
        ["Étudie", 1],
      ],
    );
    assert.deepEqual(
      legendeDeCarte(lot, positions, "couleur", COULEURS_PISTE).map((l) => [l.libelle, l.nombre]),
      [
        ["Rouge", 2],
        ["Sans couleur", 2],
      ],
    );
  });

  test("le nom lu sur la carte : la personne, puis son entreprise", () => {
    assert.equal(titreDePiste({ name: "L-1", lead_name: "Claire Duval", organization: "Menuiserie Duval" }), "Claire Duval — Menuiserie Duval");
    assert.equal(titreDePiste({ name: "L-1", lead_name: "Menuiserie Duval", organization: "Menuiserie Duval" }), "Menuiserie Duval");
    assert.equal(titreDePiste({ name: "L-1", lead_name: "", organization: "Menuiserie Duval" }), "Menuiserie Duval");
    assert.equal(titreDePiste({ name: "L-1" }), "L-1");
  });
});

describe("l'écran de la carte", () => {
  const ecran = lire("src/components/crm/carte-pistes.tsx");
  const carte = lire("src/components/carte/carte.tsx");
  const page = lire("src/app/crm/carte/page.tsx");

  test("⚠️  seules des adresses partent au serveur — pas un nom", () => {
    assert.match(ecran, /body: JSON\.stringify\(\{ adresses: lot\.map\(adresseDe\) \}\),/);
    assert.doesNotMatch(ecran, /JSON\.stringify\(\{[^}]*(lead_name|organization|name)[^}]*\}\)/);
  });

  test("⚠️  l'écran s'arrête quand rien n'avance, au lieu de redemander sans fin", () => {
    assert.match(ecran, /if \(rendu\.plusTard \|\| encore\.length === lot\.length\) \{/);
  });

  test("les pistes sont lues en entier, dans un ordre total", () => {
    assert.match(ecran, /listerDocuments\("CRM Lead", \{ champs: CHAMPS, ordre: ordreStable\("modified", "desc"\), limite, depart \}\)/);
  });

  test("un site sans les champs ne casse pas l'écran : il le dit", () => {
    assert.match(ecran, /if \(!\(await champsMaisonPrets\("crm"\)\)\) \{\s+if \(moi === tour\.current\) setEtat\(\{ phase: "indisponible" \}\);/);
    assert.match(ecran, /estChampRefuse\(e\)\s+\? \{ phase: "indisponible" \}/);
  });

  test("la carte suit l'accès aux pistes", () => {
    assert.match(page, /if \(!pageAutorisee\(refusees, "crm", "pistes"\)\) notFound\(\);/);
    assert.match(lire("src/components/crm/sidebar.tsx"), /\{retires\.has\("crm\/pistes"\) \? null : \(\s+<Lien\s+href="\/crm\/carte"/);
  });

  test("le fond dit d'où il vient, et la carte se pilote au doigt", () => {
    assert.match(carte, /© IGN — Géoplateforme/);
    assert.match(carte, /touch-none/);
    assert.match(carte, /element\.addEventListener\("wheel", surMolette, \{ passive: false \}\);/);
  });

  test("un glissement n'ouvre pas le rond sur lequel il se termine", () => {
    assert.match(carte, /if \(vientDeGlisser\.current\) return;\s+onChoisir\?\./);
  });

  test("une capture de pointeur qui échoue ne casse pas l'écran", () => {
    assert.match(carte, /try \{\s+cadre\.current\?\.setPointerCapture\(e\.pointerId\);\s+\} catch \{/);
  });
});

describe("la couleur, en tête de la fiche", () => {
  const choix = lire("src/components/crm/choisir-couleur.tsx");

  test("rien ne s'affiche sur un site sans le champ", () => {
    assert.match(choix, /const champ = ressource\.champCouleur;\s+if \(!champ\) return null;/);
  });

  test("recliquer la couleur de la fiche la retire", () => {
    assert.match(choix, /onClick=\{\(\) => poser\(active \? "" : c\.valeur\)\}/);
  });

  test("la fiche d'une piste la porte à côté de l'état", () => {
    assert.match(lire("src/components/crm/fiche.tsx"), /<ChangerEtat ressource=\{ressource\} ctx=\{ctx\} \/>\s+<ChoisirCouleur ressource=\{ressource\} ctx=\{ctx\} \/>/);
  });
});

describe("ce que les pages légales en disent", () => {
  const ign = SOUS_TRAITANTS.find((s) => /IGN/.test(s.nom));

  test("l'IGN figure parmi les tiers, avec ses DEUX flux", () => {
    assert.ok(ign, "tout service tiers qui voit passer une donnée client s'inscrit AVANT d'être branché");
    assert.equal(ign.horsUe, false);
    assert.equal(ign.pays, "France");
    // L'adresse part de notre serveur ; le fond est chargé par le navigateur.
    assert.match(ign.donnees, /son adresse postale[^.]*envoyée par notre serveur/);
    assert.match(ign.donnees, /sans le nom de la piste, sans celui de votre entreprise, sans votre adresse IP/);
    assert.match(ign.donnees, /Pour le fond de carte : votre navigateur le charge directement chez l'IGN, qui voit donc votre adresse IP et la zone que vous regardez/);
    // « Le fond », pas « les images » : la carte dessine des tracés, et ne
    // demande des images que sur un poste qui ne sait pas les dessiner.
    assert.doesNotMatch(ign.donnees, /charge les images/);
  });

  test("rien n'y est promis qui ne soit vrai du code", () => {
    assert.ok(ign);
    assert.doesNotMatch(`${ign.role} ${ign.donnees} ${ign.garantie ?? ""}`, /agréé|certifié|en cours d'essai|anonym/i);
    // « ne garde que deux coordonnées et une empreinte » : c'est ce que la table porte.
    assert.match(ign.garantie ?? "", /deux coordonnées et une empreinte/);
    assert.match(lire("migrations/074_positions_adresses.up.sql"), /empreinte    text NOT NULL/);
  });

  test("la politique de confidentialité dit ce qui est gardé, et pour combien de temps", () => {
    const politique = lire("src/app/(legal)/politique-confidentialite/page.tsx");
    assert.match(politique, /Si vous ouvrez la carte du CRM : pour chaque adresse de piste déjà placée, une empreinte de cette adresse et ses deux coordonnées/);
    assert.match(politique, /"13 mois après la dernière ouverture de la carte qui l'a demandée, ou la fin du compte",/);
    // Chaque durée est adossée à un mécanisme, nommé en tête de la page.
    assert.match(politique, /position d'une adresse sur la carte du CRM, 13 mois sans demande →\n \*\s+`POSITIONS_MOIS` \(ops\/purger-donnees-perimees\.sh\)/);
  });

  test("la date des pages légales est celle de cette mise en ligne — ou d'une plus récente", () => {
    // Le 14/10/2026, le moteur de recherche libre l'a avancée ; le 15/10, le
    // dernier secours de la recherche (Mistral → Brave) l'a avancée encore
    // (`moteur-libre.test.mts`). La liste est un cran d'arrêt VOULU : toute
    // modification des pages légales doit se remarquer ici, et la date de
    // référence de cette page-ci (la carte du CRM) n'a pas bougé pour autant.
    assert.ok(
      // Le 16/10, la hausse des tarifs et le forfait Essentiel (conditions
      // générales, articles 3 et 8) l'ont avancée encore ; le 18/10, le planning
      // d'équipe (politique de confidentialité) ; le 23/10, la condition de
      // l'affiliation (conditions générales, article 11).
      ["12 octobre 2026", "14 octobre 2026", "15 octobre 2026", "16 octobre 2026", "18 octobre 2026", "19 octobre 2026", "23 octobre 2026"].includes(DERNIERE_MISE_A_JOUR),
      DERNIERE_MISE_A_JOUR,
    );
  });
});

describe("la base et la purge", () => {
  const migration = lire("migrations/074_positions_adresses.up.sql");

  test("la table ne porte ni adresse ni nom", () => {
    assert.doesNotMatch(migration, /^\s+(adresse|libelle|nom|ville)\s/m);
    assert.match(migration, /empreinte    text NOT NULL CHECK \(empreinte ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  });

  test("l'exploitation ne lit pas où sont les prospects d'un client", () => {
    assert.match(migration, /REVOKE ALL ON positions_adresses FROM nodeos_admin;\s+GRANT SELECT \(tenant_id, precision, calculee_le\) ON positions_adresses TO nodeos_admin;/);
  });

  test("la purge tient la durée annoncée", () => {
    const purge = readFileSync(new URL("../../ops/purger-donnees-perimees.sh", import.meta.url), "utf8");
    assert.match(purge, /POSITIONS_MOIS="\$\{POSITIONS_MOIS:-13\}"/);
    assert.match(purge, /"positions_adresses:demandee_le < now\(\) - interval '\$POSITIONS_MOIS months':/);
  });
});
