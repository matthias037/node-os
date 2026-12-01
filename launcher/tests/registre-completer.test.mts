import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE } from "@/config/crm-champs";
import { activitesDeNote, indicesDeNote, motsCherches, poidsDeLigne } from "@/lib/atelier/activite";
import { enHtml } from "@/lib/crm/fiche";
import { CANDIDATS_MAX, lireCandidat, lireCandidats, termesPropres, type Candidat } from "@/lib/registre/candidat";
import { EFFECTIF_D_OFFICE, TITRE_DE_LA_NOTE, aAjouter, completion, effectifEnClair, enumeration, euros, montantCourt, noteDuRegistre, phrasesDeLAjout, sirenDesNotes, sirenEnClair, termesDeLaFiche, type Ajout } from "@/lib/registre/completer";
import { DIRIGEANTS_LUS, lireDirigeants } from "@/lib/registre/dirigeants";
import { ajouterALaFiche, chercherAuRegistre, sirenConnu, type Ecritures } from "@/lib/registre/gestes";
import { ACTIVITES, NATURES_JURIDIQUES, TRANCHES_D_EFFECTIF } from "@/lib/registre/nomenclatures";
import { chercherDesEntreprises, ficheAuRegistre } from "@/lib/registre/registre";

/**
 * « Compléter » une piste ou une entreprise du CRM depuis le registre de l'État
 * (12/10/2026).
 *
 * Les FORMES sont celles relevées sur le vrai registre le jour même (38
 * entreprises du Calvados, de la Manche et de l'Orne) : les parties d'une
 * adresse, les qualités des dirigeants, un chiffre d'affaires à « 0 ». Les
 * entreprises, les personnes et leurs coordonnées sont inventées.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });

const fetchDOrigine = globalThis.fetch;
let appels: URL[] = [];
let repondre: (url: URL) => Response | Promise<Response> = () => json({ results: [] });
globalThis.fetch = (async (adresse: string | URL | Request) => {
  // L'écran appelle notre serveur par un chemin relatif.
  const url = new URL(String(adresse), "http://essai.local");
  appels.push(url);
  return repondre(url);
}) as typeof fetch;
beforeEach(() => {
  appels = [];
  repondre = () => json({ results: [] });
});
after(() => {
  globalThis.fetch = fetchDOrigine;
});

/** Une menuiserie, dans la forme que rend `minimal=true&include=siege,dirigeants,finances`. */
const MENUISERIE = {
  siren: "878234525",
  nom_complet: "MENUISERIE D'ESSAI",
  nature_juridique: "5499",
  activite_principale: "43.32A",
  tranche_effectif_salarie: "03",
  annee_tranche_effectif_salarie: "2023",
  date_creation: "1998-04-01",
  etat_administratif: "A",
  statut_diffusion: "O",
  nombre_etablissements: 3,
  nombre_etablissements_ouverts: 2,
  siege: {
    siret: "87823452500012",
    adresse: "ZONE ARTISANALE 3 B RUE DE L'EGLISE 14400 BOURG-TEMOIN",
    complement_adresse: "ZONE ARTISANALE",
    numero_voie: "3",
    indice_repetition: "B",
    type_voie: "RUE",
    libelle_voie: "DE L'EGLISE",
    code_postal: "14400",
    libelle_commune: "BOURG-TEMOIN",
    departement: "14",
    latitude: "49.27",
    longitude: "-0.70",
  },
  dirigeants: [{ nom: "dupontinvente", prenoms: "CAMILLE MARIE", annee_de_naissance: "1971", date_de_naissance: "1971-05", nationalite: "Française", qualite: "Gérant", type_dirigeant: "personne physique" }],
  finances: { "2023": { ca: 397597, resultat_net: 26505 } },
};

const candidat = (surcharge: Record<string, unknown> = {}): Candidat => lireCandidat({ ...MENUISERIE, ...surcharge })!;
const siege = (surcharge: Record<string, unknown>) => ({ siege: { ...MENUISERIE.siege, ...surcharge } });

describe("une entreprise proposée par le registre", () => {
  test("sa fiche, et ce que le CRM sait ranger en plus : rue, choix d'effectif, chiffre d'affaires, dirigeants", () => {
    assert.deepEqual(candidat(), {
      siren: "878234525",
      siret: "87823452500012",
      nom: "MENUISERIE D'ESSAI",
      forme: NATURES_JURIDIQUES["5499"],
      naf: "43.32A",
      activite: ACTIVITES["43.32A"],
      adresse: "ZONE ARTISANALE 3 B RUE DE L'EGLISE 14400 BOURG-TEMOIN",
      codePostal: "14400",
      ville: "BOURG-TEMOIN",
      departement: "14",
      effectif: TRANCHES_D_EFFECTIF["03"],
      anneeDeLEffectif: "2023",
      creation: "1998",
      cessee: false,
      etablissements: 2,
      rue: "3 B RUE DE L'EGLISE",
      taille: "1-10",
      sansSalarie: false,
      chiffre: { annee: "2023", montant: 397597 },
      dirigeants: [{ nom: "Camille DUPONTINVENTE", qualite: "Gérant" }],
    });
    for (const rien of [null, "texte", {}, { siren: "87823452" }, { nom_complet: "SANS SIREN" }]) assert.equal(lireCandidat(rien), null);
  });

  test("⚠️  la rue n'est pas l'adresse : ni complément, ni code postal, ni commune", () => {
    // Les formes relevées : sans numéro, sans type de voie, type abrégé.
    assert.equal(candidat(siege({ numero_voie: null, indice_repetition: null, type_voie: null, libelle_voie: "ZA ST EXUPERE" })).rue, "ZA ST EXUPERE");
    assert.equal(candidat(siege({ numero_voie: "7", indice_repetition: null, type_voie: null, libelle_voie: "LOTISSEMENT LE CALLOUET" })).rue, "7 LOTISSEMENT LE CALLOUET");
    assert.equal(candidat(siege({ numero_voie: null, indice_repetition: null, type_voie: "RTE", libelle_voie: "DE COLOMBY" })).rue, "RTE DE COLOMBY");
    assert.equal(candidat(siege({ numero_voie: 24, indice_repetition: null, type_voie: "ROUTE", libelle_voie: "  D'ESQUAY-SUR-SEULLES " })).rue, "24 ROUTE D'ESQUAY-SUR-SEULLES");
    // Un siège sur plusieurs numéros (relevé : « 59-61 RUE LA FAYETTE ») garde les deux.
    assert.equal(candidat(siege({ numero_voie: "59", dernier_numero_voie: "61", indice_repetition: null, type_voie: "RUE", libelle_voie: "LA FAYETTE" })).rue, "59-61 RUE LA FAYETTE");
    assert.equal(candidat(siege({ numero_voie: null, dernier_numero_voie: "61", indice_repetition: null, type_voie: "RUE", libelle_voie: "LA FAYETTE" })).rue, "61 RUE LA FAYETTE");
    // Sans voie : l'adresse entière, moins sa commune — et rien si elle ne finit pas par elle.
    assert.equal(candidat(siege({ libelle_voie: null, adresse: "LA GRANDE FERME 14400 BOURG-TEMOIN" })).rue, "LA GRANDE FERME");
    assert.equal(candidat(siege({ libelle_voie: "", adresse: "LA GRANDE FERME 14400 AUTRE-BOURG" })).rue, "");
    assert.equal(candidat(siege({ libelle_voie: null, adresse: "14400 BOURG-TEMOIN" })).rue, "");
    assert.equal(candidat(siege({ libelle_voie: null, code_postal: "", adresse: "LA GRANDE FERME  BOURG-TEMOIN" })).rue, "");
    // Une adresse dont la diffusion est refusée n'a pas de rue, même si le registre en rend les parties.
    assert.equal(candidat(siege({ adresse: "[NON-DIFFUSIBLE]" })).rue, "");
    assert.equal(lireCandidat({ ...MENUISERIE, siege: undefined })!.rue, "");
  });

  test("⚠️  un chiffre d'affaires de « 0 » n'est pas zéro euro : seul un chiffre positif est retenu, le plus récent", () => {
    // Relevé : `ca: 0` à côté d'un résultat net de 77 674 € — le compte de résultat n'est pas public.
    assert.equal(candidat({ finances: { "2024": { ca: 0, resultat_net: 77674 } } }).chiffre, null);
    assert.deepEqual(candidat({ finances: { "2024": { ca: 0, resultat_net: 5 }, "2022": { ca: 120000.4 }, "2023": { ca: 150000.6 }, "2021": { ca: 999999 } } }).chiffre, { annee: "2023", montant: 150001 });
    for (const finances of [null, undefined, "2023", [], {}, { "2023": null }, { "2023": { ca: "397597" } }, { "2023": { ca: -5 } }, { "2023": { ca: Number.NaN } }, { "2023": { ca: Number.POSITIVE_INFINITY } }, { "23": { ca: 5 } }, { annee: { ca: 5 } }]) {
      assert.equal(candidat({ finances }).chiffre, null, JSON.stringify(finances));
    }
    // Le résultat net n'est jamais rendu.
    assert.ok(!JSON.stringify(candidat()).includes("26505"));
  });

  test("la tranche du registre tombe dans une des six cases du CRM — ou dans aucune", () => {
    const cases: Record<string, string> = { NN: "", "00": "", "01": "1-10", "02": "1-10", "03": "1-10", "11": "11-50", "12": "11-50", "21": "51-200", "22": "51-200", "31": "201-500", "32": "201-500", "41": "501-1000", "42": "1000+", "51": "1000+", "52": "1000+", "53": "1000+" };
    // Toutes les tranches officielles sont rangées : aucune n'est oubliée.
    assert.deepEqual(Object.keys(cases).sort(), Object.keys(TRANCHES_D_EFFECTIF).sort());
    for (const [tranche, taille] of Object.entries(cases)) assert.equal(candidat({ tranche_effectif_salarie: tranche }).taille, taille, tranche);
    // Les six cases sont celles que `config/crm.ts` propose.
    const choix = [...source("src/config/crm.ts").matchAll(/\{ valeur: "([^"]+)", libelle: "[^"]+" \},/g)].map((m) => m[1]);
    for (const taille of new Set(Object.values(cases).filter(Boolean))) assert.ok(choix.includes(taille), taille);
    for (const inconnue of ["77", "", null, 12]) assert.equal(candidat({ tranche_effectif_salarie: inconnue }).taille, inconnue === 12 ? "11-50" : "", String(inconnue));
  });

  test("⚠️  « NN » : « sans salarié déclaré », pas une tranche — et pas « zéro salarié »", () => {
    const sans = candidat({ tranche_effectif_salarie: "NN" });
    assert.deepEqual([sans.sansSalarie, sans.effectif, sans.taille, sans.anneeDeLEffectif], [true, "", "", ""]);
    assert.equal(candidat({ tranche_effectif_salarie: "00" }).sansSalarie, false);
    assert.equal(candidat({ tranche_effectif_salarie: null }).sansSalarie, false);
    assert.equal(effectifEnClair(sans), "sans salarié déclaré");
    assert.equal(effectifEnClair(candidat()), `${TRANCHES_D_EFFECTIF["03"]} (relevé en 2023)`);
    assert.equal(effectifEnClair(candidat({ annee_tranche_effectif_salarie: null })), TRANCHES_D_EFFECTIF["03"]);
    assert.equal(effectifEnClair(candidat({ tranche_effectif_salarie: null })), "");
  });

  test("cinq propositions au plus, une par entreprise, sans celles qui n'ont pas de SIREN", () => {
    const sept = Array.from({ length: 7 }, (_, i) => ({ ...MENUISERIE, siren: `87823452${i}`, nom_complet: `ENTREPRISE ${i}` }));
    assert.equal(CANDIDATS_MAX, 5);
    assert.deepEqual(lireCandidats(sept).map((c) => c.nom), ["ENTREPRISE 0", "ENTREPRISE 1", "ENTREPRISE 2", "ENTREPRISE 3", "ENTREPRISE 4"]);
    // Le registre peut rendre la même entreprise deux fois ; une ligne sans SIREN est ignorée, pas comptée.
    assert.deepEqual(lireCandidats([sept[0], { nom_complet: "SANS SIREN" }, sept[0], null, sept[1]]).map((c) => c.siren), ["878234520", "878234521"]);
    for (const rien of [null, undefined, {}, "texte"]) assert.deepEqual(lireCandidats(rien), []);
  });

  test("celles qui sont en activité passent devant ; à état égal, l'ordre du registre", () => {
    const rendus = [
      { ...MENUISERIE, siren: "100000001", nom_complet: "CESSEE UN", etat_administratif: "C" },
      { ...MENUISERIE, siren: "100000002", nom_complet: "ACTIVE UN" },
      { ...MENUISERIE, siren: "100000003", nom_complet: "CESSEE DEUX", etat_administratif: "C" },
      { ...MENUISERIE, siren: "100000004", nom_complet: "ACTIVE DEUX" },
    ];
    assert.deepEqual(lireCandidats(rendus).map((c) => c.nom), ["ACTIVE UN", "ACTIVE DEUX", "CESSEE UN", "CESSEE DEUX"]);
    // Seule de son nom, une entreprise cessée est rendue quand même : le savoir, c'est déjà une information.
    assert.deepEqual(lireCandidats([rendus[0]]).map((c) => [c.nom, c.cessee]), [["CESSEE UN", true]]);
  });

  test("ce que la personne cherche est mis aux bornes avant de partir", () => {
    assert.equal(termesPropres("  Menuiserie\td'essai \n SARL  "), "Menuiserie d'essai SARL");
    assert.equal(termesPropres(`MENUISERIE\u0000\u001f\u007fD'ESSAI`), "MENUISERIE D'ESSAI");
    assert.equal(termesPropres("x".repeat(300)).length, 120);
    for (const rien of [null, undefined, 878234525, ["menuiserie"], {}]) assert.equal(termesPropres(rien), "");
  });
});

describe("les dirigeants d'une entreprise", () => {
  const personne = (prenoms: string, nom: string, qualite: string | null) => ({ prenoms, nom, qualite, type_dirigeant: "personne physique", annee_de_naissance: "1971", date_de_naissance: "1971-05", nationalite: "Française" });
  const lus = (dirigeants: unknown, surcharge: Record<string, unknown> = {}) => lireDirigeants({ ...MENUISERIE, dirigeants, ...surcharge });

  test("un prénom, un nom, une qualité — écrits comme on écrit un nom", () => {
    assert.deepEqual(lus([personne("CAMILLE MARIE", "dupontinvente", "Gérant")]), [{ nom: "Camille DUPONTINVENTE", qualite: "Gérant" }]);
    assert.deepEqual(lus([personne("JEAN-PIERRE, LOUIS", "De La Tourinventee", "Président de SAS")]), [{ nom: "Jean-Pierre DE LA TOURINVENTEE", qualite: "Président de SAS" }]);
    assert.deepEqual(lus([personne("ÉLOÏSE", "Martininvente", null)]), [{ nom: "Éloïse MARTININVENTE", qualite: "" }]);
    // Sans prénom, le nom seul ; sans nom ni prénom, personne.
    assert.deepEqual(lus([personne("", "Seulinvente", "Gérant"), personne("", "", "Gérant"), { qualite: "Gérant" }]), [{ nom: "SEULINVENTE", qualite: "Gérant" }]);
  });

  test("⚠️  ni l'année de naissance, ni le mois, ni la nationalité ne sont lus", () => {
    const rendu = JSON.stringify(lus([personne("CAMILLE", "DUPONTINVENTE", "Gérant")]));
    for (const interdit of ["1971", "05", "Française", "naissance", "nationalite"]) assert.ok(!rendu.includes(interdit), interdit);
    const code = sansCommentaires(source("src/lib/registre/dirigeants.ts"));
    assert.ok(!/naissance|nationalite|elus|complements/.test(code), "ce module ne lit que le prénom, le nom et la qualité");
  });

  test("⚠️  un commissaire aux comptes n'est pas un dirigeant ; ceux qui mènent passent devant ; trois au plus", () => {
    // Les qualités relevées sur le vrai registre.
    const conseil = [
      personne("ALIX", "ADMINUN", "Administrateur"),
      { denomination: "CABINET D'AUDIT INVENTE", qualite: "Commissaire aux comptes titulaire", type_dirigeant: "personne morale", siren: "111111111" },
      personne("BERTILLE", "ADMINDEUX", "Administrateurs représentant les salariés"),
      personne("CAMILLE", "PRESIDENTE", "Président du conseil d’administration et directeur général"),
      personne("DOMINIQUE", "SUPPLEANT", "Commissaire aux comptes suppléant"),
      personne("EDEN", "DIRECTEUR", "Directeur Général"),
      personne("FLORENCE", "AUTRE", "Autre"),
    ];
    assert.equal(DIRIGEANTS_LUS, 3);
    assert.deepEqual(lus(conseil), [
      { nom: "Camille PRESIDENTE", qualite: "Président du conseil d’administration et directeur général" },
      { nom: "Eden DIRECTEUR", qualite: "Directeur Général" },
      { nom: "Alix ADMINUN", qualite: "Administrateur" },
    ]);
    assert.ok(!JSON.stringify(lus(conseil)).includes("AUDIT"));
    // La petite société par actions, telle que le registre la rend : son président, et ses deux commissaires.
    // Sans la règle, ils rempliraient les deux places restantes.
    const sas = [personne("CAMILLE", "PRESIDENTE", "Président de SAS"), { denomination: "CABINET D'AUDIT INVENTE", qualite: "Commissaire aux comptes titulaire", type_dirigeant: "personne morale", siren: "111111111" }, personne("DOMINIQUE", "SUPPLEANT", "Commissaire aux comptes suppléant")];
    assert.deepEqual(lus(sas), [{ nom: "Camille PRESIDENTE", qualite: "Président de SAS" }]);
    assert.deepEqual(lus(sas.slice(1)), []);
    // À rang égal, l'ordre du registre ; un liquidateur dit où en est l'entreprise : il passe devant.
    assert.deepEqual(lus([personne("ALIX", "UN", "Gérant"), personne("BERTILLE", "DEUX", "Gérant et associé indéfiniment responsable"), personne("CAMILLE", "TROIS", "Gérant"), personne("DOMINIQUE", "QUATRE", "Gérant")]).map((d) => d.nom), ["Alix UN", "Bertille DEUX", "Camille TROIS"]);
    assert.deepEqual(lus([personne("ALIX", "ASSOCIE", "Associé"), personne("BERTILLE", "LIQUIDE", "Liquidateur")]).map((d) => d.nom), ["Bertille LIQUIDE", "Alix ASSOCIE"]);
    for (const qualite of ["Gérante", "Présidente", "Directrice générale", "Entrepreneur individuel", "Exploitant", "Dirigeant"]) assert.deepEqual(lus([personne("ALIX", "AUTRE", "Autre"), personne("BERTILLE", "MENE", qualite)])[0].nom, "Bertille MENE", qualite);
  });

  test("une société qui en dirige une autre est dite par sa dénomination ; une personne à deux mandats, une fois", () => {
    assert.deepEqual(lus([{ denomination: "  HOLDING   D'ESSAI ", qualite: "Président de SAS", type_dirigeant: "personne morale", siren: "222222222", nom: "IGNORE" }]), [{ nom: "HOLDING D'ESSAI", qualite: "Président de SAS" }]);
    assert.deepEqual(lus([personne("CAMILLE", "DUPONTINVENTE", "Président de SAS"), personne("CAMILLE ROSE", "Dupontinvente", "Directeur Général")]), [{ nom: "Camille DUPONTINVENTE", qualite: "Président de SAS" }]);
  });

  test("⚠️  une entreprise qui a refusé la diffusion n'a pas de dirigeant pour nous", () => {
    const gerant = [personne("CAMILLE", "DUPONTINVENTE", "Gérant")];
    for (const statut of ["P", "N", "", null, undefined]) assert.deepEqual(lus(gerant, { statut_diffusion: statut }), [], String(statut));
    assert.deepEqual(lus([personne("[NON-DIFFUSIBLE]", "[NON-DIFFUSIBLE]", "Gérant"), personne("CAMILLE", "DUPONTINVENTE", "[NON-DIFFUSIBLE]")]), [{ nom: "Camille DUPONTINVENTE", qualite: "" }]);
    for (const rien of [null, "texte", {}, { statut_diffusion: "O" }, { statut_diffusion: "O", dirigeants: "aucun" }, { statut_diffusion: "O", dirigeants: [null, "texte", 3] }]) assert.deepEqual(lireDirigeants(rien), []);
  });

  test("⚠️  un organisme de droit public n'a pas de dirigeant pour nous : s'il en venait, ce seraient ses élus", () => {
    const maire = [personne("CAMILLE", "ELUEINVENTEE", "Maire")];
    // Commune, département, région, intercommunalité, chambre consulaire : les formes « 7… ».
    for (const forme of ["7210", "7220", "7230", "7346", "7381", 7210]) assert.deepEqual(lus(maire, { nature_juridique: forme }), [], String(forme));
    // Une société, une association, un établissement public industriel et commercial gardent les leurs.
    for (const forme of ["5499", "5710", "9220", "4110", "1000", "", null, "72100", "721"]) assert.equal(lus(maire, { nature_juridique: forme }).length, 1, String(forme));
  });
});

describe("l'appel au registre", () => {
  test("une recherche ne demande que le siège, les dirigeants et les comptes — jamais les élus", async () => {
    repondre = () => json({ results: [MENUISERIE] });
    const trouves = await chercherDesEntreprises("  Menuiserie   d'essai ", "14400");
    assert.equal(trouves?.[0].siren, "878234525");
    assert.equal(appels.length, 1);
    assert.equal(`${appels[0].origin}${appels[0].pathname}`, "https://recherche-entreprises.api.gouv.fr/search");
    assert.deepEqual(Object.fromEntries(appels[0].searchParams), { q: "Menuiserie d'essai", per_page: "5", minimal: "true", include: "siege,dirigeants,finances", code_postal: "14400" });
  });

  test("le code postal ne part que s'il en est un ; deux caractères au moins, sinon aucun appel", async () => {
    for (const cp of ["", "1440", "144000", "14 400", "abcde"]) {
      appels = [];
      await chercherDesEntreprises("menuiserie", cp);
      assert.equal(appels[0].searchParams.has("code_postal"), false, cp);
    }
    appels = [];
    assert.deepEqual(await chercherDesEntreprises("m"), []);
    assert.deepEqual(await chercherDesEntreprises("   "), []);
    assert.equal(appels.length, 0);
    assert.deepEqual(await chercherDesEntreprises("me"), []);
    assert.equal(appels.length, 1);
  });

  test("⚠️  une panne du registre n'est pas « aucune entreprise »", async () => {
    // Un refus qui porterait quand même des résultats reste un refus.
    for (const panne of [() => json({ erreur: "trop de demandes" }, 429), () => json({}, 500), () => json({ results: [MENUISERIE] }, 503), () => new Response("<html>", { status: 200 }), () => json({ results: "aucun" }), () => json({}), () => Promise.reject(new Error("réseau coupé"))]) {
      repondre = panne;
      assert.equal(await chercherDesEntreprises("menuiserie"), null);
      assert.equal(await ficheAuRegistre("878234525"), null);
    }
    repondre = () => json({ results: [] });
    assert.deepEqual(await chercherDesEntreprises("menuiserie"), []);
  });

  test("⚠️  la fiche d'un acheteur ne demande plus que le siège : ni dirigeants, ni élus ne transitent", async () => {
    repondre = () => json({ results: [MENUISERIE] });
    assert.equal((await ficheAuRegistre("878234525"))?.nom, "MENUISERIE D'ESSAI");
    assert.deepEqual(Object.fromEntries(appels[0].searchParams), { q: "878234525", per_page: "1", minimal: "true", include: "siege" });
    // Aucun appel n'écrit « complements » : c'est là que le registre range les élus.
    const code = sansCommentaires(source("src/lib/registre/registre.ts"));
    // La recherche par position (14/10/2026, `entreprisesPresDe`) : l'établissement du
    // rayon et le siège — ni dirigeants, ni élus.
    assert.deepEqual([...code.matchAll(/include: "([^"]+)"/g)].map((m) => m[1]), ["siege", "siege,dirigeants,finances", "matching_etablissements,siege"]);
    assert.equal((code.match(/minimal: "true"/g) ?? []).length, 3);
    assert.ok(!code.includes("complements"));
  });
});

describe("ce qu'on cherche pour une fiche", () => {
  test("le nom de l'entreprise, et le code postal de la piste quand elle en porte un", () => {
    assert.deepEqual(termesDeLaFiche("piste", { organization: "  Menuiserie   d'Essai ", [CHAMP_CODE_POSTAL]: " 14400 ", lead_name: "Camille Dupontinvente" }), { q: "Menuiserie d'Essai", codePostal: "14400" });
    for (const cp of ["1440", "Bayeux", "", null, 14400]) assert.equal(termesDeLaFiche("piste", { organization: "X SARL", [CHAMP_CODE_POSTAL]: cp }).codePostal, "", String(cp));
    assert.deepEqual(termesDeLaFiche("entreprise", { name: "Menuiserie d'Essai", organization_name: "Menuiserie d'Essai SARL", [CHAMP_CODE_POSTAL]: "14400" }), { q: "Menuiserie d'Essai SARL", codePostal: "" });
    assert.equal(termesDeLaFiche("entreprise", { name: "Menuiserie d'Essai" }).q, "Menuiserie d'Essai");
  });

  test("⚠️  le nom d'une personne ne part jamais au registre : une piste sans entreprise ne cherche rien", () => {
    assert.deepEqual(termesDeLaFiche("piste", { lead_name: "Camille Dupontinvente", first_name: "Camille", last_name: "Dupontinvente", name: "CRM-LEAD-2026-00001" }), { q: "", codePostal: "" });
    assert.equal(termesDeLaFiche("piste", { organization: "   ", lead_name: "Camille Dupontinvente" }).q, "");
    const code = sansCommentaires(source("src/lib/registre/completer.ts"));
    assert.ok(!/lead_name|first_name|last_name/.test(code));
  });

  test("le SIREN qu'une note donne déjà — celle d'un import, ou la nôtre", () => {
    // Les formes des notes du vrai CRM : du HTML, un libellé en gras, des espaces dans le numéro.
    assert.equal(sirenDesNotes(["<p>Menuiserie bois (NAF 43.32A) · 6 à 9 salariés</p><p><strong>SIREN :</strong> 878 234 525</p><p>Fiche officielle : https://exemple.test/entreprise/111111111</p>"]), "878234525");
    assert.equal(sirenDesNotes(["Adresse : 3 rue de l'Église\nSIREN : 878234525"]), "878234525");
    assert.equal(sirenDesNotes(["SIRET : 878 234 525 00012"]), "878234525");
    assert.equal(sirenDesNotes(["N° SIREN 878.234.525 (siège)"]), "878234525");
    assert.equal(sirenDesNotes(["siren:878234525"]), "878234525");
    // Au milieu d'une ligne aussi, pourvu que le numéro suive le mot.
    assert.equal(sirenDesNotes(["Menuiserie bois (NAF 43.32A) · SIREN 878234525 · 6 à 9 salariés"]), "878234525");
    // La première note qui en donne un l'emporte : les plus récentes sont lues d'abord.
    assert.equal(sirenDesNotes(["Rappeler jeudi", null, 12, "SIREN : 111 111 111", "SIREN : 222 222 222"]), "111111111");
    // La nôtre se relit.
    assert.equal(sirenDesNotes([enHtml(noteDuRegistre(candidat(), "12/10/2026"))]), "878234525");
  });

  test("⚠️  un numéro qui n'est pas dit « SIREN » n'en est pas un", () => {
    for (const note of ["Téléphone : 02 31 00 00 00", "878234525", "Dossier 878 234 525", "SIREN : 12345", "SIREN : 878 234 52", "SIREN : 8782345251", "Le SIREN est 878234525", "SIREN : inconnu", "Désiren 878234525", "", "<p></p>"]) assert.equal(sirenDesNotes([note]), "", note);
    assert.equal(sirenDesNotes([]), "");
  });
});

describe("ce que « Ajouter à la fiche » écrit dans les champs", () => {
  const vide = { name: "CRM-LEAD-2026-00001", organization: "Menuiserie d'Essai" };
  const ADRESSE = { [CHAMP_ADRESSE]: "3 B RUE DE L'EGLISE", [CHAMP_CODE_POSTAL]: "14400", [CHAMP_VILLE]: "BOURG-TEMOIN" };

  test("une piste vide reçoit l'effectif, le chiffre d'affaires et l'adresse", () => {
    assert.deepEqual(completion("piste", vide, candidat(), true), {
      champs: { no_of_employees: "1-10", annual_revenue: 397597, ...ADRESSE },
      remplis: ["l'effectif", "le chiffre d'affaires", "l'adresse"],
      gardes: [],
    });
  });

  test("⚠️  ce que la personne a saisi n'est jamais écrasé — et l'écran saura le dire", () => {
    const saisi = { ...vide, no_of_employees: "51-200", annual_revenue: 1200000, [CHAMP_ADRESSE]: "8 rue du Port", [CHAMP_CODE_POSTAL]: "50100", [CHAMP_VILLE]: "Cherbourg" };
    assert.deepEqual(completion("piste", saisi, candidat(), true), { champs: {}, remplis: [], gardes: ["l'effectif", "le chiffre d'affaires", "l'adresse"] });
    // La même valeur que le registre : rien à écrire, rien à signaler.
    const pareil = { ...vide, no_of_employees: "1-10", annual_revenue: 397597, ...ADRESSE };
    assert.deepEqual(completion("piste", pareil, candidat(), true), { champs: {}, remplis: [], gardes: [] });
    assert.deepEqual(completion("piste", { ...pareil, annual_revenue: "397597.4" }, candidat(), true).gardes, []);
    // Un chiffre d'affaires à zéro est un champ vide.
    for (const zero of [0, "0", "", null, undefined, "abc", -5]) assert.equal(completion("piste", { ...pareil, annual_revenue: zero }, candidat(), true).champs.annual_revenue, 397597, String(zero));
  });

  test("⚠️  « 1-10 » n'est pas un choix : Frappe le pose sur toute fiche neuve, la tranche du registre le remplace", () => {
    // Mesuré sur un vrai Frappe : la liste n'a pas de ligne vide, son premier choix est posé d'office.
    assert.equal(EFFECTIF_D_OFFICE, "1-10");
    const grande = candidat({ tranche_effectif_salarie: "12", finances: null });
    assert.deepEqual(completion("piste", { ...vide, no_of_employees: "1-10" }, grande, false), { champs: { no_of_employees: "11-50" }, remplis: ["l'effectif"], gardes: [] });
    assert.deepEqual(completion("entreprise", { name: "X", no_of_employees: "1-10" }, grande, false), { champs: { no_of_employees: "11-50" }, remplis: ["l'effectif"], gardes: [] });
    // Le registre dit la même chose : rien à écrire, rien à signaler.
    assert.deepEqual(completion("piste", { ...vide, no_of_employees: "1-10" }, candidat({ finances: null }), false), { champs: {}, remplis: [], gardes: [] });
    // Tout AUTRE choix est celui de quelqu'un — y compris quand le registre dit « 1 à 10 ».
    for (const choisi of ["11-50", "51-200", "201-500", "501-1000", "1000+"]) {
      assert.deepEqual(completion("piste", { ...vide, no_of_employees: choisi }, candidat({ finances: null }), false), { champs: {}, remplis: [], gardes: ["l'effectif"] }, choisi);
    }
    assert.deepEqual(completion("piste", { ...vide, no_of_employees: "11-50" }, grande, false), { champs: {}, remplis: [], gardes: [] });
    // Sans tranche à proposer, le « 1-10 » d'office reste où il est.
    assert.deepEqual(completion("piste", { ...vide, no_of_employees: "1-10" }, candidat({ tranche_effectif_salarie: "NN", finances: null }), false), { champs: {}, remplis: [], gardes: [] });
  });

  test("ce qui sera écrit se dit AVANT le clic : les champs, et la note d'une piste", () => {
    assert.deepEqual(aAjouter("piste", vide, candidat(), true), ["l'effectif", "le chiffre d'affaires", "l'adresse", "une note"]);
    // Une piste déjà complète garde sa note à mettre à jour ; une entreprise complète n'a plus rien à recevoir.
    assert.deepEqual(aAjouter("piste", { ...vide, no_of_employees: "1-10", annual_revenue: 397597, ...ADRESSE }, candidat(), true), ["une note"]);
    assert.deepEqual(aAjouter("entreprise", { name: "X" }, candidat(), true), ["l'effectif", "le chiffre d'affaires"]);
    assert.deepEqual(aAjouter("entreprise", { name: "X", no_of_employees: "1-10", annual_revenue: 397597 }, candidat(), true), []);
    assert.deepEqual([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(enumeration), ["", "a", "a et b", "a, b et c"]);
  });

  test("rien n'est écrit que le registre ne dit pas : sans tranche rangeable ni chiffre publié, pas de champ", () => {
    const muet = candidat({ tranche_effectif_salarie: "NN", finances: null });
    assert.deepEqual(completion("piste", { ...vide, ...ADRESSE }, muet, true), { champs: {}, remplis: [], gardes: [] });
    // …et un champ déjà saisi n'est pas dit « gardé » quand le registre n'avait rien à proposer.
    assert.deepEqual(completion("piste", { ...vide, ...ADRESSE, no_of_employees: "11-50", annual_revenue: 5 }, muet, true).gardes, []);
  });

  test("l'adresse : entière sur une piste sans adresse, complétée dans la même commune, intouchée ailleurs", () => {
    const adresse = (doc: Record<string, unknown>, c = candidat({ tranche_effectif_salarie: null, finances: null })) => completion("piste", { ...vide, ...doc }, c, true);
    // Même code postal : la rue qui manquait, sans toucher à la ville telle qu'elle est écrite.
    assert.deepEqual(adresse({ [CHAMP_CODE_POSTAL]: "14400", [CHAMP_VILLE]: "Bourg-Témoin" }), { champs: { [CHAMP_ADRESSE]: "3 B RUE DE L'EGLISE" }, remplis: ["l'adresse"], gardes: [] });
    assert.deepEqual(adresse({ [CHAMP_CODE_POSTAL]: "14400" }).champs, { [CHAMP_ADRESSE]: "3 B RUE DE L'EGLISE", [CHAMP_VILLE]: "BOURG-TEMOIN" });
    assert.deepEqual(adresse({ [CHAMP_ADRESSE]: "3 bis rue de l'Église", [CHAMP_CODE_POSTAL]: "14400", [CHAMP_VILLE]: "Bourg-Témoin" }), { champs: {}, remplis: [], gardes: [] });
    // Sans code postal, le nom de la ville départage — accents, casse et tirets mis à part.
    assert.deepEqual(adresse({ [CHAMP_VILLE]: "Bourg Témoin" }).champs, { [CHAMP_ADRESSE]: "3 B RUE DE L'EGLISE", [CHAMP_CODE_POSTAL]: "14400" });
    assert.deepEqual(adresse({ [CHAMP_VILLE]: "Autre-Bourg" }), { champs: {}, remplis: [], gardes: ["l'adresse"] });
    // Une rue seule ne dit pas dans quelle commune : on n'y ajoute pas celle du siège.
    assert.deepEqual(adresse({ [CHAMP_ADRESSE]: "8 rue du Port" }), { champs: {}, remplis: [], gardes: ["l'adresse"] });
    // Un autre code postal : mêler sa ville à la rue du siège ferait une adresse qui n'existe pas.
    assert.deepEqual(adresse({ [CHAMP_CODE_POSTAL]: "14000", [CHAMP_VILLE]: "BOURG-TEMOIN" }), { champs: {}, remplis: [], gardes: ["l'adresse"] });
  });

  test("⚠️  l'adresse ne s'écrit ni sur un site sans ses champs, ni sur une entreprise, ni quand le registre n'en a pas", () => {
    assert.deepEqual(completion("piste", vide, candidat(), false).champs, { no_of_employees: "1-10", annual_revenue: 397597 });
    assert.deepEqual(completion("entreprise", { name: "Menuiserie d'Essai" }, candidat(), true), { champs: { no_of_employees: "1-10", annual_revenue: 397597 }, remplis: ["l'effectif", "le chiffre d'affaires"], gardes: [] });
    for (const sans of [siege({ code_postal: "" }), siege({ code_postal: "1440" }), siege({ libelle_commune: "" }), siege({ adresse: "[NON-DIFFUSIBLE]", code_postal: "[NON-DIFFUSIBLE]", libelle_commune: "[NON-DIFFUSIBLE]" })]) {
      const c = candidat({ ...sans, tranche_effectif_salarie: null, finances: null });
      assert.deepEqual(completion("piste", vide, c, true), { champs: {}, remplis: [], gardes: [] });
      // Rien à proposer : l'adresse saisie n'est pas dite « gardée ».
      assert.deepEqual(completion("piste", { ...vide, [CHAMP_VILLE]: "Cherbourg" }, c, true).gardes, []);
    }
  });

  test("⚠️  Frappe refuse un champ de plus de 140 caractères, et toute l'écriture avec : une rue trop longue n'est pas écrite", () => {
    const longue = candidat({ ...siege({ numero_voie: null, indice_repetition: null, type_voie: null, libelle_voie: "V".repeat(141) }), tranche_effectif_salarie: null, finances: null });
    assert.deepEqual(completion("piste", vide, longue, true).champs, { [CHAMP_CODE_POSTAL]: "14400", [CHAMP_VILLE]: "BOURG-TEMOIN" });
    const juste = candidat({ ...siege({ numero_voie: null, indice_repetition: null, type_voie: null, libelle_voie: "V".repeat(140) }), tranche_effectif_salarie: null, finances: null });
    assert.equal(String(completion("piste", vide, juste, true).champs[CHAMP_ADRESSE]).length, 140);
    const ville = candidat({ ...siege({ libelle_commune: "C".repeat(141) }), tranche_effectif_salarie: null, finances: null });
    assert.deepEqual(completion("piste", vide, ville, true).champs, {});
  });

  test("⚠️  ni le secteur, ni le nom de la piste, ni son entreprise ne sont touchés", () => {
    const permis = new Set(["no_of_employees", "annual_revenue", CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE]);
    for (const cible of ["piste", "entreprise"] as const) for (const champ of Object.keys(completion(cible, {}, candidat(), true).champs)) assert.ok(permis.has(champ), champ);
    const code = sansCommentaires(source("src/lib/registre/completer.ts"));
    assert.ok(!/industry|website|territory/.test(code));
  });
});

describe("la note déposée sur une piste", () => {
  test("une ligne par fait, sous son libellé, datée", () => {
    assert.equal(
      noteDuRegistre(candidat(), "12/10/2026"),
      [
        `Activité : ${ACTIVITES["43.32A"]} (NAF 43.32A)`,
        `Forme : ${NATURES_JURIDIQUES["5499"]}`,
        `Effectif : ${TRANCHES_D_EFFECTIF["03"]} (relevé en 2023)`,
        "Chiffre d'affaires : 397 597 € (2023)",
        "Création : 1998",
        "Dirigeant : Camille DUPONTINVENTE (Gérant)",
        "Adresse : ZONE ARTISANALE 3 B RUE DE L'EGLISE 14400 BOURG-TEMOIN",
        "SIREN : 878 234 525",
        "Établissements ouverts : 2",
        "Source : registre des entreprises (État), lu le 12/10/2026",
      ].join("\n"),
    );
    assert.equal(TITRE_DE_LA_NOTE, "Registre des entreprises");
  });

  test("elle ne dit que ce que le registre dit : une ligne absente n'est pas une ligne vide", () => {
    const nue = candidat({ nature_juridique: "0001", activite_principale: "", tranche_effectif_salarie: null, finances: null, date_creation: null, dirigeants: [], nombre_etablissements_ouverts: 1, siege: { ...MENUISERIE.siege, adresse: "[NON-DIFFUSIBLE]" } });
    assert.equal(noteDuRegistre(nue, "12/10/2026"), "SIREN : 878 234 525\nSource : registre des entreprises (État), lu le 12/10/2026");
    // Un code sans libellé reste un code ; plusieurs dirigeants, un pluriel ; cessée, en tête ; sans salarié, dit ainsi.
    assert.equal(noteDuRegistre(candidat({ activite_principale: "99.99X" }), "j").split("\n")[0], "Activité : (NAF 99.99X)");
    const deux = noteDuRegistre(candidat({ dirigeants: [...MENUISERIE.dirigeants, { prenoms: "ALIX", nom: "SANSQUALITE", qualite: null, type_dirigeant: "personne physique" }] }), "j");
    assert.ok(deux.includes("\nDirigeants : Camille DUPONTINVENTE (Gérant), Alix SANSQUALITE\n"), deux);
    assert.equal(noteDuRegistre(candidat({ etat_administratif: "C" }), "j").split("\n")[0], "État : cessée, d'après le registre");
    assert.ok(noteDuRegistre(candidat({ tranche_effectif_salarie: "NN" }), "j").includes("\nEffectif : sans salarié déclaré\n"));
    assert.ok(!noteDuRegistre(candidat({ nombre_etablissements_ouverts: null }), "j").includes("Établissements"));
    assert.ok(!noteDuRegistre(candidat({ nombre_etablissements_ouverts: 0 }), "j").includes("Établissements"));
  });

  test("⚠️  la recherche par métier de l'assistant la lit comme il faut : l'activité compte, le dirigeant et l'adresse non", () => {
    const charpentier = candidat({ dirigeants: [{ prenoms: "PAUL", nom: "CHARPENTIER", qualite: "Gérant", type_dirigeant: "personne physique" }], ...siege({ libelle_voie: "DU BOIS", adresse: "3 RUE DU BOIS 14400 BOURG-TEMOIN" }) });
    const note = noteDuRegistre(charpentier, "12/10/2026");
    const poids = Object.fromEntries(note.split("\n").map((ligne) => [ligne.split(" : ")[0], poidsDeLigne(ligne)]));
    assert.deepEqual(poids, { Activité: "activite", Forme: "texte", Effectif: "texte", "Chiffre d'affaires": "texte", Création: "texte", Dirigeant: "hors", Adresse: "hors", SIREN: "hors", "Établissements ouverts": "texte", Source: "hors" });
    // Telle que Frappe la garde (du HTML), elle déclare UNE activité : le libellé, sans son code.
    assert.deepEqual(activitesDeNote(enHtml(note)), [ACTIVITES["43.32A"]]);
    // Un gérant nommé CHARPENTIER, rue du Bois : ni charpentier, ni marchand de bois.
    for (const mot of ["charpentier", "bois"]) {
      const indices = indicesDeNote(enHtml(note), motsCherches([mot]).mots);
      assert.deepEqual(indices.filter((i) => !/Activité/.test(i.texte)).map((i) => i.poids).filter((p) => p !== "hors"), [], mot);
    }
    assert.equal(indicesDeNote(enHtml(note), motsCherches(["menuiserie"]).mots)[0].poids, "activite");
    // Un pluriel reste écarté.
    assert.equal(poidsDeLigne("Dirigeants : Paul CHARPENTIER (Gérant), Alix BOIS"), "hors");
  });

  test("les montants et le SIREN se lisent et se recopient", () => {
    assert.deepEqual([397597, 73611839, 950, 1000, 0, 1234.6].map(euros), ["397 597 €", "73 611 839 €", "950 €", "1 000 €", "0 €", "1 235 €"]);
    assert.deepEqual([397597, 73611839, 950, 1000, 999499, 999500, 1000000, 1049999, 12000000, 999].map(montantCourt), ["398 k€", "73,6 M€", "950 €", "1 k€", "999 k€", "1 M€", "1 M€", "1 M€", "12 M€", "999 €"]);
    assert.deepEqual(["878234525", "87823452", "878 234 525"].map(sirenEnClair), ["878 234 525", "87823452", "878 234 525"]);
  });
});

describe("ce que l'écran dit après « Ajouter à la fiche »", () => {
  const ajout = (a: Partial<Ajout>): Ajout => ({ remplis: [], gardes: [], note: null, refusDesChamps: null, ...a });

  test("ce qui a été écrit, dans l'ordre et avec ses liaisons", () => {
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif", "le chiffre d'affaires", "l'adresse"], note: "creee" })), { faits: ["Ajouté à la fiche : l'effectif, le chiffre d'affaires, l'adresse et une note."], reserves: [] });
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif"], note: "creee" })).faits, ["Ajouté à la fiche : l'effectif et une note."]);
    assert.deepEqual(phrasesDeLAjout(ajout({ note: "creee" })).faits, ["Ajouté à la fiche : une note."]);
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif"] })).faits, ["Ajouté à la fiche : l'effectif."]);
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'adresse"], note: "mise-a-jour" })).faits, ["Ajouté à la fiche : l'adresse.", "La note « Registre des entreprises » est mise à jour."]);
    assert.deepEqual(phrasesDeLAjout(ajout({ note: "mise-a-jour" })), { faits: ["La note « Registre des entreprises » est mise à jour."], reserves: [] });
  });

  test("⚠️  rien n'est annoncé qui n'a pas été écrit", () => {
    // Les champs refusés ne sont pas dits « ajoutés » ; la note, elle, l'a été.
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif", "l'adresse"], note: "creee", refusDesChamps: "Prénom est obligatoire" })), { faits: ["Ajouté à la fiche : une note."], reserves: ["Les champs n'ont pas pu être remplis : Prénom est obligatoire"] });
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif"], note: "refusee" })), { faits: ["Ajouté à la fiche : l'effectif."], reserves: ["La note n'a pas pu être ajoutée."] });
    // Tout refusé : aucune phrase verte.
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif"], note: "refusee", refusDesChamps: "Refusé" })), { faits: [], reserves: ["Les champs n'ont pas pu être remplis : Refusé", "La note n'a pas pu être ajoutée."] });
    assert.deepEqual(phrasesDeLAjout(ajout({ note: "refusee" })).faits, []);
    // Une entreprise dont les champs sont refusés : pas de note, et pas de « rien à ajouter » non plus.
    assert.deepEqual(phrasesDeLAjout(ajout({ remplis: ["l'effectif"], refusDesChamps: "Refusé" })), { faits: [], reserves: ["Les champs n'ont pas pu être remplis : Refusé"] });
    // Rien à écrire, rien de refusé : on le dit, plutôt que de se taire.
    assert.deepEqual(phrasesDeLAjout(ajout({})), { faits: ["Rien à ajouter : la fiche le disait déjà."], reserves: [] });
    assert.deepEqual(phrasesDeLAjout(ajout({ gardes: ["l'effectif", "l'adresse"], note: "creee" })).reserves, ["Gardé tel que vous l'aviez saisi : l'effectif et l'adresse."]);
  });
});

describe("les gestes de « Compléter »", () => {
  /** Un Frappe de papier : il note ce qu'on lui demande, et répond ce qu'on lui a dit de répondre. */
  function frappe(options: { notes?: Array<{ name: string } & Record<string, unknown>>; refuser?: (geste: string, doctype: string) => string | null } = {}) {
    const journal: Array<[string, string, unknown, unknown?]> = [];
    const refus = (geste: string, doctype: string) => {
      const message = options.refuser?.(geste, doctype);
      if (message) throw new Error(message);
    };
    const ecritures: Ecritures = {
      async lister(doctype, o) {
        journal.push(["lister", doctype, o]);
        refus("lister", doctype);
        return options.notes ?? [];
      },
      async creer(doctype, doc) {
        journal.push(["creer", doctype, doc]);
        refus("creer", doctype);
        return { name: "NOTE-NEUVE" };
      },
      async mettreAJour(doctype, nom, doc) {
        journal.push(["mettreAJour", doctype, nom, doc]);
        refus("mettreAJour", doctype);
        return {};
      },
    };
    return { journal, ecritures };
  }
  const demande = { cible: "piste" as const, nom: "CRM-LEAD-2026-00001", doc: { name: "CRM-LEAD-2026-00001", organization: "Menuiserie d'Essai" }, candidat: candidat(), avecAdresse: true, jour: "12/10/2026" };
  const contenu = enHtml(noteDuRegistre(candidat(), "12/10/2026"));

  test("une piste : ses champs vides en UNE écriture, puis la note, rattachée à elle", async () => {
    const { journal, ecritures } = frappe();
    assert.deepEqual(await ajouterALaFiche(demande, ecritures), { remplis: ["l'effectif", "le chiffre d'affaires", "l'adresse"], gardes: [], note: "creee", refusDesChamps: null });
    assert.deepEqual(journal, [
      ["mettreAJour", "CRM Lead", "CRM-LEAD-2026-00001", { no_of_employees: "1-10", annual_revenue: 397597, [CHAMP_ADRESSE]: "3 B RUE DE L'EGLISE", [CHAMP_CODE_POSTAL]: "14400", [CHAMP_VILLE]: "BOURG-TEMOIN" }],
      // `name` est demandé : Frappe ne rend que les champs qu'on lui demande, et c'est par lui qu'on met à jour.
      ["lister", "FCRM Note", { champs: ["name"], filtres: { reference_doctype: "CRM Lead", reference_docname: "CRM-LEAD-2026-00001", title: "Registre des entreprises" }, limite: 1 }],
      ["creer", "FCRM Note", { title: "Registre des entreprises", content: contenu, reference_doctype: "CRM Lead", reference_docname: "CRM-LEAD-2026-00001" }],
    ]);
    // La note part en HTML échappé : une apostrophe du registre ne devient pas une balise.
    assert.match(contenu, /^<p>Activité : .*<br>Forme : .*L&#39;EGLISE.*<br>Source : .*<\/p>$/);
  });

  test("⚠️  un second clic met la note à jour : il ne la redouble pas", async () => {
    const { journal, ecritures } = frappe({ notes: [{ name: "NOTE-0007", title: "Registre des entreprises" }] });
    const deja = { ...demande, doc: { ...demande.doc, no_of_employees: "1-10", annual_revenue: 397597, [CHAMP_ADRESSE]: "3 B RUE DE L'EGLISE", [CHAMP_CODE_POSTAL]: "14400", [CHAMP_VILLE]: "BOURG-TEMOIN" } };
    assert.deepEqual(await ajouterALaFiche(deja, ecritures), { remplis: [], gardes: [], note: "mise-a-jour", refusDesChamps: null });
    // Rien à écrire sur la piste : elle n'est pas touchée, sa date de dernier échange non plus.
    assert.deepEqual(journal.map(([geste, doctype, a]) => [geste, doctype, typeof a === "string" ? a : ""]), [["lister", "FCRM Note", ""], ["mettreAJour", "FCRM Note", "NOTE-0007"]]);
    assert.deepEqual(journal[1][3], { content: contenu });
    // Une note rendue sans son nom (une API qui ne rend que ce qu'on lui demande) n'est pas « mise à jour » dans le vide : on en dépose une.
    const sansNom = frappe({ notes: [{ title: "Registre des entreprises" } as unknown as { name: string }] });
    assert.equal((await ajouterALaFiche(deja, sansNom.ecritures)).note, "creee");
    assert.deepEqual(sansNom.journal.map((l) => l[0]), ["lister", "creer"]);
  });

  test("⚠️  les champs refusés n'empêchent pas la note, et la note refusée n'efface pas les champs", async () => {
    const champsRefuses = frappe({ refuser: (geste, doctype) => (geste === "mettreAJour" && doctype === "CRM Lead" ? "Prénom est obligatoire" : null) });
    assert.deepEqual(await ajouterALaFiche(demande, champsRefuses.ecritures), { remplis: ["l'effectif", "le chiffre d'affaires", "l'adresse"], gardes: [], note: "creee", refusDesChamps: "Prénom est obligatoire" });
    assert.deepEqual(champsRefuses.journal.map((l) => l[0]), ["mettreAJour", "lister", "creer"]);

    for (const geste of ["lister", "creer"]) {
      const noteRefusee = frappe({ refuser: (g, doctype) => (g === geste && doctype === "FCRM Note" ? "Refusé" : null) });
      const rendu = await ajouterALaFiche(demande, noteRefusee.ecritures);
      assert.deepEqual([rendu.note, rendu.refusDesChamps, rendu.remplis.length], ["refusee", null, 3], geste);
      assert.equal(noteRefusee.journal[0][0], "mettreAJour");
    }
    // Tout est refusé : les deux refus sont rendus, aucun n'efface l'autre.
    const toutRefuse = frappe({ refuser: (geste) => (geste === "mettreAJour" ? "Prénom est obligatoire" : geste === "creer" ? "Refusé" : null) });
    assert.deepEqual(await ajouterALaFiche(demande, toutRefuse.ecritures), { remplis: ["l'effectif", "le chiffre d'affaires", "l'adresse"], gardes: [], note: "refusee", refusDesChamps: "Prénom est obligatoire" });
    // Une erreur sans message a quand même une phrase.
    const muet = frappe({ refuser: (geste, doctype) => (geste === "mettreAJour" && doctype === "CRM Lead" ? " " : null) });
    muet.ecritures.mettreAJour = async () => Promise.reject(new Error(""));
    assert.equal((await ajouterALaFiche(demande, muet.ecritures)).refusDesChamps, "Frappe les a refusés.");
  });

  test("une entreprise du carnet : ses champs, et aucune note", async () => {
    const { journal, ecritures } = frappe();
    assert.deepEqual(await ajouterALaFiche({ ...demande, cible: "entreprise", nom: "Menuiserie d'Essai", doc: { name: "Menuiserie d'Essai", no_of_employees: "11-50" } }, ecritures), { remplis: ["le chiffre d'affaires"], gardes: ["l'effectif"], note: null, refusDesChamps: null });
    assert.deepEqual(journal, [["mettreAJour", "CRM Organization", "Menuiserie d'Essai", { annual_revenue: 397597 }]]);
  });

  test("le SIREN déjà noté sur la piste est relu dans ses notes, les plus récentes d'abord", async () => {
    const { journal, ecritures } = frappe({ notes: [{ name: "N2", content: "<p>Rappeler jeudi</p>" }, { name: "N1", content: "<p>SIREN : 878 234 525</p>" }] });
    assert.equal(await sirenConnu("CRM-LEAD-2026-00001", ecritures), "878234525");
    assert.deepEqual(journal, [["lister", "FCRM Note", { champs: ["name", "content"], filtres: { reference_doctype: "CRM Lead", reference_docname: "CRM-LEAD-2026-00001" }, triPar: "modified", sens: "desc", limite: 20 }]]);
    // Une lecture refusée ne bloque rien : on cherchera par le nom.
    assert.equal(await sirenConnu("CRM-LEAD-2026-00001", frappe({ refuser: () => "Refusé" }).ecritures), "");
    assert.equal(await sirenConnu("CRM-LEAD-2026-00001", frappe().ecritures), "");
  });

  test("la recherche passe par NOTRE serveur, avec le nom et le code postal", async () => {
    repondre = () => json({ candidats: [candidat()] });
    const rendu = await chercherAuRegistre("Menuiserie d'Essai", "14400");
    assert.equal("candidats" in rendu && rendu.candidats[0].siren, "878234525");
    assert.equal(appels.length, 1);
    assert.equal(`${appels[0].origin}${appels[0].pathname}`, "http://essai.local/api/crm/registre");
    assert.deepEqual(Object.fromEntries(appels[0].searchParams), { q: "Menuiserie d'Essai", cp: "14400" });
    appels = [];
    await chercherAuRegistre("Menuiserie d'Essai");
    assert.deepEqual(Object.fromEntries(appels[0].searchParams), { q: "Menuiserie d'Essai" });
  });

  test("⚠️  un SIREN, même écrit avec des espaces, ne ramène que l'entreprise qui le porte", async () => {
    // Interrogé avec neuf chiffres qu'il ne connaît pas, le registre cherche un nom et rend autre chose.
    repondre = () => json({ candidats: [candidat({ siren: "111111111" }), candidat()] });
    const rendu = await chercherAuRegistre("878 234 525", "14400");
    assert.deepEqual("candidats" in rendu && rendu.candidats.map((c) => c.siren), ["878234525"]);
    // Un SIREN se cherche sans code postal.
    assert.deepEqual(Object.fromEntries(appels[0].searchParams), { q: "878234525" });
    repondre = () => json({ candidats: [candidat({ siren: "111111111" })] });
    assert.deepEqual(await chercherAuRegistre("87823452500012"), { candidats: [] });
    // Un nom, lui, garde tout ce que le registre propose.
    const parNom = await chercherAuRegistre("menuiserie");
    assert.equal("candidats" in parNom && parNom.candidats.length, 1);
  });

  test("⚠️  une panne n'est pas « aucune entreprise »", async () => {
    for (const panne of [() => json({ error: "registre_indisponible" }, 503), () => json({ error: "introuvable" }, 404), () => json({ candidats: [candidat()] }, 500), () => json({}), () => json({ candidats: "aucun" }), () => new Response("<html>", { status: 200 }), () => Promise.reject(new Error("réseau coupé"))]) {
      repondre = panne;
      assert.deepEqual(await chercherAuRegistre("menuiserie"), { panne: true });
    }
  });
});

describe("où « Compléter » est monté, et à qui il est ouvert", () => {
  test("⚠️  la route : une session avec le CRM, puis l'ouverture de l'espace — sinon « introuvable »", () => {
    const route = sansCommentaires(source("src/app/api/crm/registre/route.ts"));
    assert.match(route, /const garde = await requireFeature\("crm"\);\s+if \(!garde\.ok\) return garde\.response;\s+if \(!marchesOuvertsA\(garde\.session\.tenantId\)\) return NextResponse\.json\(\{ error: "introuvable" \}, \{ status: 404 \}\);/);
    // Rien avant la garde, et un seul verbe.
    assert.ok(route.indexOf("requireFeature(") < route.indexOf("searchParams"));
    assert.deepEqual([...route.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["GET"]);
    // Une panne rend 503, pas une liste vide ; des termes trop courts, 400 sans appel.
    assert.match(route, /if \(candidats === null\) return NextResponse\.json\(\{ error: "registre_indisponible" \}, \{ status: 503 \}\);/);
    assert.match(route, /if \(q\.length < TERMES_MIN\) return NextResponse\.json\(\{ error: "termes_requis" \}, \{ status: 400 \}\);/);
    assert.ok(route.indexOf("termes_requis") < route.indexOf("chercherDesEntreprises("));
    // Ce qui vient de l'adresse est mis aux bornes ICI : des termes nettoyés, un code postal qui en est un.
    assert.match(route, /const q = termesPropres\(request\.nextUrl\.searchParams\.get\("q"\)\);/);
    assert.match(route, /chercherDesEntreprises\(q, \/\^\\d\{5\}\$\/\.test\(cp\) \? cp : ""\)/);
  });

  test("⚠️  rien n'est gardé : ni base, ni journal, ni mémoire", () => {
    for (const fichier of ["src/app/api/crm/registre/route.ts", "src/lib/registre/registre.ts", "src/lib/registre/candidat.ts", "src/lib/registre/dirigeants.ts", "src/lib/registre/termes.ts", "src/lib/registre/siren.ts"]) {
      const code = sansCommentaires(source(fichier));
      assert.ok(!/console\.|@\/lib\/db|withTenant|new Map|localStorage|sessionStorage/.test(code), fichier);
    }
  });

  test("⚠️  les nomenclatures du registre (60 Ko) ne partent pas au navigateur : aucun écran ne les atteint, même de loin", () => {
    // Vu dans la construction de production le 12/10/2026 : le bandeau pesait 76 Ko, parce qu'il prenait une FONCTION
    // dans un module qui importe les tables. On suit donc les imports de chaque écran, de proche en proche.
    const src = path.join(racine, "src");
    const fichiers = (dossier: string): string[] => readdirSync(dossier, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(path.join(dossier, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dossier, e.name)] : []));
    const resoudre = (depuis: string, cible: string): string | null => {
      const base = cible.startsWith("@/") ? path.join(src, cible.slice(2)) : cible.startsWith(".") ? path.resolve(path.dirname(depuis), cible) : null;
      if (!base) return null;
      return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((suffixe) => base + suffixe).find((f) => existsSync(f) && statSync(f).isFile()) ?? null;
    };
    // Ce qui survit à la compilation : tout import ou ré-export, sauf `import type` — et les imports à la demande.
    const IMPORTS = [/^\s*(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+"([^"]+)"/gm, /^\s*import\s+"([^"]+)"/gm, /\bimport\(\s*"([^"]+)"\s*\)/g];
    const tous = fichiers(src);
    const code = new Map(tous.map((f) => [f, readFileSync(f, "utf8")]));
    const importePar = new Map<string, string[]>();
    for (const f of tous) {
      for (const motif of IMPORTS) {
        for (const m of code.get(f)!.matchAll(motif)) {
          const cible = resoudre(f, m[1]);
          if (cible) importePar.set(cible, [...(importePar.get(cible) ?? []), f]);
        }
      }
    }
    // De proche en proche, tout ce qui embarque les tables — et par quel chemin.
    const TABLES = path.join(src, "lib/registre/nomenclatures.ts");
    assert.ok(code.has(TABLES));
    const vers = new Map<string, string>();
    const file = [TABLES];
    while (file.length > 0) {
      const f = file.shift()!;
      for (const parent of importePar.get(f) ?? []) {
        if (parent !== TABLES && !vers.has(parent)) {
          vers.set(parent, f);
          file.push(parent);
        }
      }
    }
    const court = (f: string) => path.relative(src, f);
    const chemin = (f: string): string => (f === TABLES ? court(f) : `${court(f)} → ${chemin(vers.get(f)!)}`);
    // Le serveur, lui, les lit : c'est bien là qu'elles servent.
    assert.ok(vers.has(path.join(src, "lib/registre/fiche.ts")) && vers.has(path.join(src, "lib/registre/registre.ts")));
    const ecrans = tous.filter((f) => /^\s*["']use client["']/.test(code.get(f)!));
    assert.ok(ecrans.length > 100, "les écrans sont bien reconnus");
    assert.deepEqual(ecrans.filter((f) => vers.has(f)).map(chemin), []);
    // Ce que le bandeau et ses gestes prennent du registre : des types, et deux modules sans table.
    for (const f of ["lib/registre/completer.ts", "lib/registre/gestes.ts", "lib/registre/siren.ts", "lib/registre/termes.ts", "components/crm/registre-de-la-fiche.tsx", "components/admin/temoin-registre.tsx"]) assert.ok(!vers.has(path.join(src, f)), f);
    assert.ok(!/^import /m.test(code.get(path.join(src, "lib/registre/siren.ts"))!) && !/^import /m.test(code.get(path.join(src, "lib/registre/termes.ts"))!));
  });

  test("la fiche d'une piste et celle d'une entreprise le montent — là où l'espace y a droit, et seulement là", () => {
    const fiche = source("src/components/crm/fiche.tsx");
    assert.equal((fiche.match(/<RegistreDeLaFiche /g) ?? []).length, 2);
    assert.match(fiche, /\{registre \? \(\s+\/\/[^\n]*\n\s+<RegistreDeLaFiche cible="piste" nom=\{nom\} doc=\{ctx\.doc\} avecAdresse=\{Boolean\(ressource\.champsMaison\?\.includes\(CHAMP_ADRESSE\)\)\} \/>\s+\) : null\}/);
    assert.match(fiche, /\{registre \? <RegistreDeLaFiche cible="entreprise" nom=\{nom\} doc=\{ctx\.doc\} avecAdresse=\{false\} \/> : null\}/);
    assert.match(fiche, /registre = false,/);
    const page = source("src/app/crm/[ressource]/[id]/page.tsx");
    assert.match(page, /const ouvert = session \? marchesOuvertsA\(session\.tenantId\) : false;/);
    assert.match(page, /registre=\{ouvert\}/);
  });

  test("⚠️  ouvrir une fiche n'envoie rien au registre : tout part d'un clic", () => {
    const ecran = sansCommentaires(source("src/components/crm/registre-de-la-fiche.tsx"));
    assert.ok(!/useEffect|useLayoutEffect/.test(ecran), "aucun appel au montage");
    assert.match(ecran, /useState<EtatDuRegistre>\(\{ phase: "repos" \}\)/);
    // Une seule action « primary » par fiche : celle-ci n'en ajoute pas.
    assert.ok(!ecran.includes('variant="primary"'));
    // Le SIREN d'une note passe avant le nom ; sans résultat avec le code postal, on cherche sans lui.
    assert.match(ecran, /const siren = cible === "piste" \? await sirenConnu\(nom\) : "";/);
    assert.match(ecran, /if \("candidats" in recherche && recherche\.candidats\.length === 0 && codePostal\) recherche = await chercherAuRegistre\(q\);/);
    // Une seule entreprise : sa fiche ; plusieurs, ou aucune : le choix. Un double clic n'ajoute pas deux fois.
    assert.match(ecran, /if \(recherche\.candidats\.length === 1\) setEtat\(\{ phase: "fiche", candidat: recherche\.candidats\[0\], parSiren: false \}\);\s+else setEtat\(\{ phase: "choix", candidats: recherche\.candidats, cherche: true \}\);/);
    assert.match(ecran, /if \(etat\.phase !== "fiche" \|\| etat\.envoi\) return;/);
    // Le bouton n'existe que s'il y a quelque chose à écrire, et l'écran dit quoi avant le clic.
    assert.match(ecran, /\{ajouts\.length > 0 \? \(\s+<Button icon=\{Check\} onClick=\{surAjouter\}/);
    assert.match(ecran, /ajouts=\{affiche \? aAjouter\(cible, doc, affiche, avecAdresse\) : \[\]\}/);
    // Après l'écriture, la fiche et ses notes relisent ce qu'elles affichent.
    assert.match(ecran, /setEtat\(\{ phase: "fait", candidat, ajout \}\);\s+signalerDonneesModifiees\(\);/);
    assert.match(source("src/components/crm/panneaux.tsx"), /setNotes\(\[\]\);\s+\}\s+\}, \[doctype, nom\]\);\s+useEffect\(\(\) => \{[^}]+\}, \[charger\]\);\s+\/\/[^\n]*\n\s+useDonneesModifiees\(charger\);/);
  });
});
