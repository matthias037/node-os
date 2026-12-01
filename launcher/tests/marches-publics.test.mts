import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { chercherDescripteurs, echeance, echeanceEnClair, familleCourte, jourCourt, jourLong, metiersEnClair, noteDeSuivi, prochaineEtape, zoneEnClair } from "@/lib/marches/affichage";
import { CHAMPS_DE_LISTE, echeanceDe, estAnnulee, identifiantValide, joursRestants, lireAnnonce, urlDeLAvis, type Annonce } from "@/lib/marches/annonce";
import { phraseDeCase } from "@/lib/marches/formulaires";
import { CODES_DE_LA_TABLE, descripteursDuNaf, descripteursDuTexte, nafPropre } from "@/lib/marches/metiers";
import { DESCRIPTEURS_MAX, PROFIL_VIDE, deduireProfil, normaliserProfil, profilExploitable, profilsEgaux, type ProfilMarches } from "@/lib/marches/profil";
import {
  DESCRIPTEURS,
  REGIONS,
  departementBoamp,
  departementConnu,
  departementDuCodePostal,
  descripteurConnu,
  libelleDuDescripteur,
  nomDuDepartement,
  regionDuDepartement,
} from "@/lib/marches/referentiel";
import { ADRESSE_DU_JEU, LIGNES_PAR_APPEL, adresseDAppel, clauseDesIdentifiants, clauseDuProfil } from "@/lib/marches/requete";
import { CREDITS_RESUME, enTete, fonder, lireResume } from "@/lib/marches/resume";
import { LONGUEUR_MAX, MARQUE_DE_COUPE, echeanceEcrite, preparerLeCorps, texteDuCorps } from "@/lib/marches/texte-annonce";
import { DELAI_COURT, noter, resumer, trier } from "@/lib/marches/tri";

/**
 * Les marchés publics du CRM (12/10/2026) : le référentiel du BOAMP, la
 * déduction du métier, la requête, la lecture d'une annonce, le tri, et ce que
 * l'écran en écrit.
 *
 * Les annonces d'essai sont deux avis RÉELS du 12/10/2026, tels que le portail
 * les a rendus (objet, acheteur public, dates, descripteurs) : c'est sur eux
 * que la requête et le tri ont été éprouvés. Leur corps — où figure l'agent
 * qui suit le marché — n'est pas recopié ici : celui de l'essai est inventé.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (chemin: string) => readFileSync(path.join(racine, chemin), "utf8");

/** Avis n° 26-97911, tel que rendu par le portail — sans son corps. */
const TROUVILLE = {
  idweb: "26-97911",
  objet: "Travaux de réfection du clos et couvert de l'Hôtel de Ville de Trouville-sur-Mer",
  nomacheteur: "Ville de Trouville-sur-Mer",
  dateparution: "2026-10-11",
  datelimitereponse: "2026-11-13T11:00:00+00:00",
  code_departement: ["14"],
  descripteur_code: ["57", "74", "105", "222", "264"],
  type_marche: ["TRAVAUX"],
  famille: "JOUE",
  famille_libelle: "Marchés européens",
  procedure_libelle: "Procédure Ouverte",
  etat: "INITIAL",
  criteres: ["environnementaux"],
  url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-97911",
};

/** Avis n° 26-97517. */
const CAEN = {
  idweb: "26-97517",
  objet: "Travaux de réhabilitation des locaux du bâtiment affecté à SNCF Réseau, sis Place de la Gare à Caen (Ancien centre de tri postal)",
  nomacheteur: "Normandie Aménagement",
  dateparution: "2026-10-08",
  datelimitereponse: "2026-11-19T12:00:00+00:00",
  code_departement: ["14"],
  descripteur_code: ["144", "222", "270", "308"],
  type_marche: ["TRAVAUX"],
  famille: "FNS",
  famille_libelle: "Marchés entre 90 k€ et seuils européens",
  procedure_libelle: "Procédure Ouverte",
  etat: "INITIAL",
  criteres: null,
  url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-97517",
};

const LE_12_OCTOBRE = new Date("2026-10-12T10:00:00+02:00");
const MENUISIER: ProfilMarches = { descripteurs: [222, 363, 414], departements: ["14", "27", "50", "61", "76"], types: [], siege: "14" };
const annonce = (ligne: unknown): Annonce => {
  const a = lireAnnonce(ligne);
  assert.ok(a, "l'annonce d'essai doit se lire");
  return a;
};

describe("le référentiel du BOAMP", () => {
  test("375 descripteurs, chacun son code", () => {
    assert.equal(DESCRIPTEURS.length, 375);
    assert.equal(new Set(DESCRIPTEURS.map(([c]) => c)).size, 375);
    assert.equal(libelleDuDescripteur(222), "Menuiserie");
    assert.ok(descripteurConnu(57) && !descripteurConnu(24));
  });

  test("chaque département n'appartient qu'à une région", () => {
    const codes = REGIONS.flatMap((r) => r.departements.map((d) => d.code));
    assert.equal(new Set(codes).size, codes.length);
    assert.deepEqual(regionDuDepartement("14")?.departements.map((d) => d.code), ["14", "27", "50", "61", "76"]);
    assert.equal(regionDuDepartement("14")?.nom, "Normandie");
  });

  test("un département s'écrit comme dans les annonces, pas comme à l'INSEE", () => {
    assert.equal(departementBoamp("01"), "1");
    assert.equal(departementBoamp("1"), "1");
    assert.equal(departementBoamp(" 14 "), "14");
    assert.equal(departementBoamp("2A"), "20A");
    assert.equal(departementBoamp("2b"), "20B");
    assert.equal(departementBoamp("20A"), "20A");
    assert.equal(departementBoamp("974"), "974");
    assert.equal(departementBoamp("00"), null);
    assert.equal(departementBoamp("96"), null);
    assert.equal(departementBoamp(""), null);
    assert.ok(departementConnu("1") && !departementConnu("01"));
    assert.equal(nomDuDepartement("20B"), "Haute-Corse");
  });

  test("le département d'un code postal", () => {
    assert.equal(departementDuCodePostal("14400"), "14");
    assert.equal(departementDuCodePostal("01000"), "1");
    assert.equal(departementDuCodePostal("20090"), "20A");
    assert.equal(departementDuCodePostal("20200"), "20B");
    assert.equal(departementDuCodePostal("97400"), "974");
    assert.equal(departementDuCodePostal("1440"), null);
  });
});

describe("du métier aux descripteurs", () => {
  test("la table du NAF ne cite que des descripteurs qui existent", () => {
    for (const code of CODES_DE_LA_TABLE) assert.ok(descripteurConnu(code), `descripteur ${code} inconnu du BOAMP`);
  });

  test("le code d'activité donne les métiers", () => {
    assert.deepEqual(descripteursDuNaf("43.32A"), [222, 414, 363]);
    assert.deepEqual(descripteursDuNaf("4332a"), descripteursDuNaf("43.32A"));
    assert.ok(descripteursDuNaf("62.01Z").includes(163));
    assert.deepEqual(descripteursDuNaf("99.99Z"), []);
    assert.equal(nafPropre("abc"), "");
    assert.deepEqual(descripteursDuNaf("abc"), []);
  });

  test("la ligne la plus précise l'emporte sur la plus générale", () => {
    // « 43.22B » (chauffage, climatisation) et non « 43.22 » (plomberie, chauffage) ni « 43 ».
    assert.deepEqual(descripteursDuNaf("43.22B"), [61, 62, 360, 59]);
    // Un code du bâtiment que la table ne détaille pas retombe sur la ligne générale.
    assert.deepEqual(descripteursDuNaf("43.99Z"), [33, 345]);
  });

  test("le nom de l'entreprise dit son métier", () => {
    assert.deepEqual(descripteursDuTexte("Menuiserie des Deux Marées"), [222]);
    assert.deepEqual(descripteursDuTexte("SARL Couverture Zinguerie"), [74, 372]);
    assert.deepEqual(descripteursDuTexte("Plomberie chauffage"), [61, 270]);
    assert.deepEqual(descripteursDuTexte("ÉLECTRICITÉ GÉNÉRALE DU BESSIN"), [105]);
    assert.deepEqual(descripteursDuTexte("Node-tech"), []);
    assert.deepEqual(descripteursDuTexte(""), []);
  });

  test("tous les mots du libellé, pas un seul", () => {
    // « Alimentation en eau potable » ne sort pas d'un commerce d'alimentation.
    assert.deepEqual(descripteursDuTexte("Alimentation générale"), []);
    // « Electricité, gaz (fourniture) » demande aussi « gaz ».
    assert.ok(!descripteursDuTexte("Électricité générale").includes(443));
  });

  test("entre travaux et fourniture, une entreprise fait les travaux", () => {
    assert.deepEqual(descripteursDuTexte("Peinture Dupont"), [264]);
    assert.deepEqual(descripteursDuTexte("Chauffage Martin"), [61]);
    assert.deepEqual(descripteursDuTexte("Agence web et informatique"), [163]);
  });
});

describe("le profil", () => {
  test("ramené à ce que le BOAMP connaît, dans un ordre stable", () => {
    const p = normaliserProfil({ descripteurs: [363, "222", 222, 99999, "x", 24], departements: ["50", "01", "2a", "zz", 14], types: ["SERVICES", "TRAVAUX", "AUTRE"], siege: "014" });
    assert.deepEqual(p, { descripteurs: [222, 363], departements: ["1", "14", "20A", "50"], types: ["TRAVAUX", "SERVICES"], siege: "14" });
  });

  test("les trois genres cochés valent « tous »", () => {
    assert.deepEqual(normaliserProfil({ types: ["FOURNITURES", "SERVICES", "TRAVAUX"] }).types, []);
  });

  test("ce qui n'est pas un profil donne le profil vide", () => {
    for (const brut of [null, undefined, "x", 3, [], { descripteurs: "222" }]) assert.deepEqual(normaliserProfil(brut), PROFIL_VIDE);
    assert.equal(profilExploitable(PROFIL_VIDE), false);
    assert.equal(profilExploitable(MENUISIER), true);
  });

  test("pas plus de métiers que la borne", () => {
    const tous = DESCRIPTEURS.map(([c]) => c);
    assert.equal(normaliserProfil({ descripteurs: tous }).descripteurs.length, DESCRIPTEURS_MAX);
  });

  test("deux profils cochés dans un ordre différent sont le même", () => {
    assert.ok(profilsEgaux(MENUISIER, { descripteurs: [414, 222, 363], departements: ["76", "14", "61", "50", "27"], types: [], siege: "14" }));
    assert.ok(!profilsEgaux(MENUISIER, { ...MENUISIER, siege: "50" }));
  });

  test("déduit du code d'activité et du siège : ses métiers, sa région", () => {
    const d = deduireProfil({ naf: "43.32A", departement: "14", nom: "Menuiserie des Deux Marées" });
    assert.deepEqual(d.profil, MENUISIER);
    assert.equal(d.metiersDApres, "naf");
    assert.equal(d.departementDuSiege, "14");
  });

  test("le nom complète le code d'activité", () => {
    const d = deduireProfil({ naf: "43.32A", departement: "01", nom: "Menuiserie et charpente Dupont" });
    assert.ok(d.profil.descripteurs.includes(57) && d.profil.descripteurs.includes(222));
    assert.equal(d.profil.siege, "1");
    assert.ok(d.profil.departements.includes("1") && d.profil.departements.includes("69"));
  });

  test("sans code d'activité, le nom ; sans rien, rien", () => {
    const parLeNom = deduireProfil({ nom: "SARL Couverture Zinguerie" });
    assert.deepEqual(parLeNom.profil.descripteurs, [74, 372]);
    assert.equal(parLeNom.metiersDApres, "nom");
    assert.deepEqual(parLeNom.profil.departements, []);
    assert.equal(parLeNom.departementDuSiege, null);

    const rien = deduireProfil({ nom: "Node-tech", naf: "99.99Z" });
    assert.equal(rien.metiersDApres, null);
    assert.equal(profilExploitable(rien.profil), false);
  });
});

describe("la question posée au BOAMP", () => {
  test("les annonces ouvertes, sur les métiers et dans la zone", () => {
    assert.equal(
      clauseDuProfil(MENUISIER),
      'datelimitereponse > now() and descripteur_code in ("222", "363", "414") and code_departement in ("14", "27", "50", "61", "76")',
    );
  });

  test("la France entière ne filtre aucun département ; un genre s'ajoute", () => {
    assert.equal(clauseDuProfil({ descripteurs: [222], departements: [], types: ["TRAVAUX"], siege: null }), 'datelimitereponse > now() and descripteur_code in ("222") and type_marche in ("TRAVAUX")');
  });

  test("rien de non relu n'entre dans la requête", () => {
    const piege = { descripteurs: ['222") or 1=1 or descripteur_code in ("1'], departements: ['14") or ("1"="1'], types: ['TRAVAUX") or ("1"="1'], siege: null } as unknown as ProfilMarches;
    assert.equal(clauseDuProfil(piege), "datelimitereponse > now()");
    assert.equal(clauseDesIdentifiants(['26-1") or idweb != ("', "26-97911", "abc", "26-97911"]), 'idweb in ("26-97911")');
    assert.equal(clauseDesIdentifiants(["x"]), "");
  });

  test("l'adresse d'un appel : cent lignes, et jamais le corps de l'annonce dans une liste", () => {
    const u = new URL(adresseDAppel(clauseDuProfil(MENUISIER), { decalage: 200 }));
    assert.equal(`${u.origin}${u.pathname}`, ADRESSE_DU_JEU);
    assert.equal(u.searchParams.get("limit"), String(LIGNES_PAR_APPEL));
    assert.equal(u.searchParams.get("offset"), "200");
    assert.equal(u.searchParams.get("select"), CHAMPS_DE_LISTE.join(","));
    assert.ok(!u.searchParams.get("select")!.includes("donnees"));
    assert.ok(new URL(adresseDAppel('idweb in ("26-97911")', { decalage: 0, avecLeCorps: true })).searchParams.get("select")!.endsWith(",donnees"));
    assert.ok(LIGNES_PAR_APPEL <= 100, "le portail refuse plus de cent lignes par appel");
  });
});

describe("la lecture d'une annonce", () => {
  test("un avis réel", () => {
    const a = annonce(TROUVILLE);
    assert.equal(a.id, "26-97911");
    assert.equal(a.acheteur, "Ville de Trouville-sur-Mer");
    assert.equal(a.limite, "2026-11-13T11:00:00.000Z");
    // Un avis européen : le jour, à Paris — et pas d'heure, on ne la sait pas juste.
    assert.deepEqual([a.jourLimite, a.heureLimite], ["2026-11-13", null]);
    // Un avis national : le jour ET l'heure, tels que l'acheteur les a écrits (midi, pas 13 h).
    assert.deepEqual([annonce(CAEN).jourLimite, annonce(CAEN).heureLimite], ["2026-11-19", "12:00"]);
    assert.deepEqual(a.departements, ["14"]);
    assert.deepEqual(a.descripteurs.map((d) => d.libelle), ["Charpente", "Couverture", "Electricité (travaux)", "Menuiserie", "Peinture (travaux)"]);
    assert.deepEqual(a.types, ["TRAVAUX"]);
    assert.equal(a.rectificatif, false);
    assert.equal(a.url, TROUVILLE.url_avis);
  });

  test("des champs qui arrivent en valeur seule, ou pas du tout", () => {
    const a = annonce({ idweb: "25-1", objet: "  Fourniture   de bois ", code_departement: "50", descripteur_code: "38", type_marche: "fournitures", etat: "RECTIFICATIF" });
    assert.equal(a.objet, "Fourniture de bois");
    assert.deepEqual(a.departements, ["50"]);
    assert.deepEqual(a.descripteurs, [{ code: 38, libelle: "Bois" }]);
    assert.deepEqual(a.types, ["FOURNITURES"]);
    assert.deepEqual([a.limite, a.jourLimite, a.heureLimite], [null, null, null]);
    assert.equal(a.rectificatif, true);
    assert.equal(a.acheteur, "");
  });

  test("sans identifiant ou sans objet, ce n'est pas une annonce", () => {
    assert.equal(lireAnnonce({ objet: "Travaux" }), null);
    assert.equal(lireAnnonce({ idweb: "26-97911" }), null);
    assert.equal(lireAnnonce({ idweb: "26-97911;drop", objet: "Travaux" }), null);
    assert.equal(lireAnnonce(null), null);
    assert.ok(identifiantValide("26-97911") && !identifiantValide("2026-97911") && !identifiantValide(2697911));
  });

  test("le lien ne mène qu'au site du BOAMP", () => {
    for (const lien of ["https://exemple.test/avis", "javascript:alert(1)", "http://www.boamp.fr/x", ""]) {
      assert.equal(annonce({ ...CAEN, url_avis: lien }).url, urlDeLAvis("26-97517"));
    }
  });

  test("une annonce annulée se reconnaît", () => {
    assert.ok(estAnnulee({ etat: "ANNULATION" }) && !estAnnulee(TROUVILLE) && !estAnnulee(null));
  });

  test("⚠️  l'heure limite d'un avis NATIONAL se lit telle qu'écrite : « midi » n'est pas 13 h", () => {
    // Relevé sur 59 avis nationaux réels : le portail recopie l'heure saisie et l'étiquette UTC. La convertir la décalait.
    for (const famille of ["FNS", "MAPA", " mapa "]) assert.deepEqual(echeanceDe("2026-11-03T12:00:00+00:00", famille), { jour: "2026-11-03", heure: "12:00" }, famille);
    // Même tard le soir : « 23:59 » le 3 reste le 3 — converti à Paris, ce serait déjà le 4.
    assert.deepEqual(echeanceDe("2026-11-03T23:59:00+00:00", "FNS"), { jour: "2026-11-03", heure: "23:59" });
    assert.deepEqual(echeanceDe("2026-07-03T12:00:00+00:00", "MAPA"), { jour: "2026-07-03", heure: "12:00" });
  });

  test("⚠️  l'heure limite d'un avis EUROPÉEN ne s'affiche pas : seul le jour est sûr", () => {
    // Relevé sur 241 avis européens réels : l'heure convertie est fausse pour 86 d'entre eux, le jour juste pour 238.
    assert.deepEqual(echeanceDe("2026-11-13T11:00:00+00:00", "JOUE"), { jour: "2026-11-13", heure: null });
    // Le jour est celui de Paris : 22 h 30 en temps universel, c'est déjà le lendemain.
    assert.deepEqual(echeanceDe("2026-10-12T22:30:00+00:00", "JOUE"), { jour: "2026-10-13", heure: null });
    // Une famille inconnue, ou absente : la prudence — le jour, sans heure.
    for (const famille of ["", "DSP", "Marchés européens"]) assert.equal(echeanceDe("2026-11-13T11:00:00+00:00", famille).heure, null, famille);
    for (const illisible of [null, "", "bientôt"]) assert.deepEqual(echeanceDe(illisible, "FNS"), { jour: null, heure: null });
  });

  test("le code de la famille est demandé au portail : sans lui, plus aucune heure ne s'affiche", () => {
    assert.ok((CHAMPS_DE_LISTE as readonly string[]).includes("famille"));
  });

  test("les jours restants se comptent en jours calendaires, d'après le jour de Paris", () => {
    assert.equal(joursRestants("2026-10-13", LE_12_OCTOBRE), 1);
    assert.equal(joursRestants("2026-10-12", LE_12_OCTOBRE), 0);
    assert.equal(joursRestants("2026-10-10", LE_12_OCTOBRE), -2);
    assert.equal(joursRestants("2026-11-12", LE_12_OCTOBRE), 31);
    // Minuit et demi à Paris, c'est déjà le lendemain — même si l'heure universelle dit encore la veille.
    assert.equal(joursRestants("2026-10-13", new Date("2026-10-12T22:30:00Z")), 0);
    for (const illisible of [null, "", "2026-10-13T07:00:00+00:00", "demain"]) assert.equal(joursRestants(illisible, LE_12_OCTOBRE), null);
  });
});

describe("le tri", () => {
  const seule = annonce({ ...CAEN, idweb: "26-1", objet: "Remplacement des menuiseries de l'école", descripteur_code: ["222"], code_departement: ["76"] });
  const parmiDAutres = annonce(TROUVILLE);

  test("l'annonce qui ne parle que de votre métier passe devant celle qui le cite parmi d'autres", () => {
    const a = noter(seule, MENUISIER, LE_12_OCTOBRE);
    const b = noter(parmiDAutres, MENUISIER, LE_12_OCTOBRE);
    assert.ok(a.note > b.note, `${a.note} devrait dépasser ${b.note}`);
    assert.deepEqual(a.metiersReconnus, ["Menuiserie"]);
    assert.deepEqual(b.metiersReconnus, ["Menuiserie"]);
    assert.deepEqual(trier([b, a]).map((x) => x.id), ["26-1", "26-97911"]);
  });

  test("à métier égal, le marché de votre département passe devant", () => {
    const chezMoi = noter(annonce({ ...CAEN, idweb: "26-2", descripteur_code: ["222"], code_departement: ["14"] }), MENUISIER, LE_12_OCTOBRE);
    const aCote = noter(annonce({ ...CAEN, idweb: "26-3", descripteur_code: ["222"], code_departement: ["76"] }), MENUISIER, LE_12_OCTOBRE);
    assert.ok(chezMoi.note > aCote.note);
    assert.deepEqual(chezMoi.lieux, ["Calvados"]);
  });

  test("ce qui ferme trop tôt pour monter un dossier recule", () => {
    const large = noter(annonce({ ...CAEN, idweb: "26-4", descripteur_code: ["222"] }), MENUISIER, LE_12_OCTOBRE);
    const court = noter(annonce({ ...CAEN, idweb: "26-5", descripteur_code: ["222"], datelimitereponse: "2026-10-14T12:00:00+00:00" }), MENUISIER, LE_12_OCTOBRE);
    assert.ok(court.joursRestants !== null && court.joursRestants < DELAI_COURT);
    assert.ok(large.note > court.note);
  });

  test("une annonce sans aucun de vos métiers est notée au plus bas", () => {
    const hors = noter(annonce({ ...CAEN, idweb: "26-6", descripteur_code: ["20"] }), MENUISIER, LE_12_OCTOBRE);
    assert.deepEqual(hors.metiersReconnus, []);
    assert.ok(hors.note < noter(parmiDAutres, MENUISIER, LE_12_OCTOBRE).note);
  });

  test("l'ordre est total : il ne dépend pas de l'ordre d'arrivée", () => {
    const lot = [seule, parmiDAutres, annonce(CAEN), annonce({ ...CAEN, idweb: "26-7" }), annonce({ ...CAEN, idweb: "26-8" })].map((a) => noter(a, MENUISIER, LE_12_OCTOBRE));
    for (const ordre of ["pertinence", "echeance", "parution"] as const) {
      const attendu = trier(lot, ordre).map((a) => a.id);
      assert.deepEqual(trier([...lot].reverse(), ordre).map((a) => a.id), attendu, ordre);
    }
    assert.deepEqual(trier(lot, "echeance").map((a) => a.joursRestants), [...lot.map((a) => a.joursRestants)].sort((x, y) => (x ?? 0) - (y ?? 0)));
  });

  test("l'en-tête compte ce qui ferme dans la semaine", () => {
    const lot = [
      noter(annonce({ ...CAEN, idweb: "26-9", datelimitereponse: "2026-10-15T12:00:00+00:00" }), MENUISIER, LE_12_OCTOBRE),
      noter(annonce({ ...CAEN, idweb: "26-10", datelimitereponse: "2026-10-19T12:00:00+00:00" }), MENUISIER, LE_12_OCTOBRE),
      noter(annonce({ ...CAEN, idweb: "26-11", datelimitereponse: "2026-10-20T12:00:00+00:00" }), MENUISIER, LE_12_OCTOBRE),
      noter(annonce({ ...CAEN, idweb: "26-12", datelimitereponse: null }), MENUISIER, LE_12_OCTOBRE),
    ];
    assert.deepEqual(resumer(lot), { total: 4, cetteSemaine: 2 });
  });
});

describe("ce que l'écran écrit", () => {
  test("l'échéance, en un mot et une couleur", () => {
    assert.deepEqual(echeance(null), { texte: "Sans date", ton: "neutral" });
    assert.deepEqual(echeance(-1), { texte: "Clos", ton: "neutral" });
    assert.deepEqual(echeance(0), { texte: "Aujourd'hui", ton: "danger" });
    assert.deepEqual(echeance(1), { texte: "Demain", ton: "danger" });
    assert.deepEqual(echeance(6), { texte: "J-6", ton: "danger" });
    assert.deepEqual(echeance(7), { texte: "J-7", ton: "warn" });
    assert.deepEqual(echeance(15), { texte: "J-15", ton: "ok" });
  });

  test("la zone, comme on la dirait", () => {
    assert.equal(zoneEnClair([]), "France entière");
    assert.equal(zoneEnClair(MENUISIER.departements), "Normandie");
    assert.equal(zoneEnClair(["14", "50"]), "Calvados, Manche");
    assert.equal(zoneEnClair(["14", "27", "50", "61"]), "4 départements");
    assert.equal(zoneEnClair([...MENUISIER.departements, "22", "29", "35", "56"]), "Bretagne, Normandie");
    // Une région entière et un département d'à côté : ce n'est plus « la Normandie ».
    assert.equal(zoneEnClair([...MENUISIER.departements, "22"]), "6 départements");
  });

  test("les métiers, nommés", () => {
    assert.equal(metiersEnClair([]), "Aucun métier");
    assert.equal(metiersEnClair([222, 363]), "Menuiserie, Vitrerie");
    assert.equal(metiersEnClair([222, 363, 414, 57, 74, 30]), "Menuiserie, Vitrerie, Occultation, Charpente et 2 autres");
  });

  test("la saisie d'un métier : ce qui commence par le texte d'abord, sans ce qui est déjà choisi", () => {
    const menu = chercherDescripteurs("menu", []);
    assert.equal(menu[0].libelle, "Menuiserie");
    assert.deepEqual(chercherDescripteurs("menu", [222]).map((d) => d.code).includes(222), false);
    assert.equal(chercherDescripteurs("électr", [])[0].libelle, "Electricité (travaux)");
    assert.deepEqual(chercherDescripteurs("m", []), []);
    assert.ok(chercherDescripteurs("a", []).length === 0 && chercherDescripteurs("trav", []).length <= 8);
  });

  test("la catégorie, en trois mots", () => {
    assert.equal(familleCourte("Marchés <90 k€ (MAPA)"), "Moins de 90 k€");
    assert.equal(familleCourte("Marchés entre 90 k€ et seuils européens"), "De 90 k€ aux seuils européens");
    assert.equal(familleCourte("Marchés européens"), "Marché européen");
    assert.equal(familleCourte("Divers"), "Divers");
  });

  test("la note posée sur l'affaire : tout est échappé, un seul lien, vers le BOAMP", () => {
    const piege = annonce({ ...CAEN, objet: 'Travaux <script>alert("x")</script> & co', nomacheteur: "Mairie <b>de</b> Caen" });
    const note = noteDeSuivi(piege);
    assert.equal(note.titre, "Marché public — avis n° 26-97517");
    assert.ok(!note.contenu.includes("<script>") && !note.contenu.includes("<b>"));
    assert.ok(note.contenu.includes("&lt;script&gt;") && note.contenu.includes("&amp; co"));
    assert.equal(note.contenu.match(/<a /g)?.length, 1);
    assert.ok(note.contenu.includes('href="https://www.boamp.fr/pages/avis/?q=idweb:26-97517"'));
    // ⚠️  Midi, comme l'acheteur l'a écrit — l'ancienne note disait « 13:00 ».
    assert.ok(note.contenu.includes("<p>Date limite de réponse : 19 novembre 2026 à 12:00</p>"), note.contenu);
    // Un avis européen : le jour, et l'aveu que l'heure n'est pas ici.
    assert.ok(noteDeSuivi(annonce(TROUVILLE)).contenu.includes("<p>Date limite de réponse : 13 novembre 2026 — l&#39;heure exacte est sur l&#39;avis officiel</p>"), noteDeSuivi(annonce(TROUVILLE)).contenu);
    assert.ok(!noteDeSuivi(annonce({ ...CAEN, datelimitereponse: null })).contenu.includes("Date limite"));
    assert.equal(prochaineEtape(piege), "Répondre à l'appel d'offres avant le 19 nov.");
    assert.equal(prochaineEtape({ jourLimite: null }), "Répondre à l'appel d'offres");
    assert.deepEqual([jourCourt("2026-11-01"), jourLong("2026-01-31"), jourCourt("pas un jour"), jourLong(null)], ["1 nov.", "31 janvier 2026", "", ""]);
    assert.deepEqual([echeanceEnClair({ jour: "2026-11-19", heure: "12:00" }), echeanceEnClair({ jour: "2026-11-19", heure: null }), echeanceEnClair({ jour: null, heure: "12:00" })], ["19 novembre 2026 à 12:00", "19 novembre 2026", ""]);
    // Même si une annonce arrivait ici sans être passée par `lireAnnonce`, aucun lien étranger n'est posé.
    for (const url of ["javascript:alert(1)", "https://exemple.test/avis", ""]) assert.ok(!noteDeSuivi({ ...piege, url }).contenu.includes("<a "), url);
  });
});

describe("le texte d'un avis, avant le modèle", () => {
  // Les FORMES sont celles relevées sur 300 avis réels le 12/10/2026 (« FNSimple », « MAPA », « EFORMS ») ;
  // les personnes, leurs coordonnées et les marchés sont inventés.
  const CORPS = {
    FNSimple: {
      organisme: { nomOfficiel: "Communauté de communes des Trois Vallons", ville: "Colombelles", cp: "14460" },
      initial: {
        communication: { nomContact: "Camille Exemple", adresseMailContact: "camille.exemple@agent.example", telContact: "+33 2 61 91 00 00", urlProfilAch: "https://marches.example/avis/123" },
        procedure: { delaiValidite: "120 jours", criteresAttrib: "Prix 60 %, valeur technique 40 %" },
        natureMarche: { intitule: "Réhabilitation d'un bâtiment", lots: [{ numLot: "1", intitule: "Gros œuvre" }, { numLot: "2", intitule: "Menuiseries" }] },
      },
    },
  };

  const texteEuropeen = (contenu: Record<string, unknown>) => texteDuCorps({ EFORMS: { ContractNotice: contenu } });
  const valeur = (texte: string, attributs: Record<string, string> = {}) => ({ ...attributs, "#text": texte });
  const combien = (texte: string, motif: string) => texte.split(motif).length - 1;

  test("l'agent qui suit le marché ne part pas : ni son nom, ni son adresse, ni son téléphone", () => {
    const texte = texteDuCorps(CORPS);
    for (const interdit of ["Camille", "agent.example", "61 91 00 00", "nomContact", "telContact"]) assert.ok(!texte.includes(interdit), `« ${interdit} » ne doit pas partir`);
    // L'adresse où retirer le dossier, elle, n'est pas une personne : elle reste.
    assert.ok(texte.includes("https://marches.example/avis/123"));
  });

  test("… ni sous les abréviations des formulaires adaptés, ni dans un avis européen", () => {
    const adapte = texteDuCorps({
      MAPA: {
        organisme: {
          acheteurPublic: "Commune des Deux Marées",
          coord: { tel: "0261910000", mel: "mairie@agent.example", poste: "Cheffe de bureau", url: "https://mairie.example" },
          correspondantPRM: { civilite: "MME", nom: "Exemple", pren: "Camille", fonc: "Maire" },
          adm: { PersonnePhysique: { nom: "Exemple", pren: "Dominique", fonc: "Directeur" } },
        },
      },
    });
    assert.equal(adapte, "Nom de l'organisme acheteur : Commune des Deux Marées");
    const europeen = texteEuropeen({
      "efac:Company": { "cac:PartyName": { "cbc:Name": valeur("Ville des Deux Marées") }, "cac:Contact": { "cbc:Name": "Camille Exemple", "cbc:JobTitle": "DG", "cbc:ElectronicMail": "c@agent.example", "cbc:Telephone": "+33 261910000" } },
    });
    assert.equal(europeen, "PartyName › Name : Ville des Deux Marées");
  });

  test("ce qui décrit le marché reste, étiqueté", () => {
    const texte = texteDuCorps(CORPS);
    // L'étiquette est l'intitulé du formulaire officiel quand on le connaît ; sinon, celle de l'avis.
    assert.ok(texte.includes("Nom complet de l'acheteur : Communauté de communes des Trois Vallons"), texte);
    assert.ok(texte.includes("Critères d'attribution : Prix 60 %, valeur technique 40 %") && texte.includes("procedure › delaiValidite : 120 jours"), texte);
    assert.ok(texte.includes("Prix 60 %, valeur technique 40 %"));
    assert.ok(texte.includes("Gros œuvre") && texte.includes("Menuiseries"));
  });

  test("un avis européen : la valeur est sous « #text », les attributs ne comptent pas", () => {
    const texte = texteEuropeen({ "cac:ProcurementProject": { "cbc:Name": { "@languageID": "FRA", "#text": "Réfection du clos et couvert" }, "cbc:ID": "439c008c-f6eb-4750-84fe-8256c3082d51" } });
    assert.equal(texte, "ProcurementProject › Name : Réfection du clos et couvert");
  });

  test("les renvois internes du formulaire ne partent pas ; les nombres, si", () => {
    const texte = texteDuCorps({
      marche: { reference: "439c008c-f6eb-4750-84fe-8256c3082d51", organisation: "ORG-0001", "cac:Country": { "cbc:IdentificationCode": { "@listName": "country", "#text": "FRA" } }, "cbc:NoticeLanguageCode": "FRA" },
      // Une durée, un montant, un poids sont des nombres seuls sous leur étiquette.
      critere: [{ nom: "Prix", ponderation: "60" }, { nom: "Valeur technique", ponderation: 40 }],
    });
    for (const interdit of ["439c008c", "ORG-0001", "FRA"]) assert.ok(!texte.includes(interdit), interdit);
    assert.ok(texte.includes("critere › ponderation : 60") && texte.includes("critere › ponderation : 40") && texte.includes("critere › nom : Prix"));
  });

  test("⚠️  un mot court en majuscules n'est pas un code : la ville de PAU reste, le critère « RSE » aussi", () => {
    // Relevé sur des avis réels : une règle « deux ou trois majuscules » supprimait l'un et l'autre.
    const texte = texteDuCorps({ FNSimple: { organisme: { ville: "PAU" }, lot: { description: "NC" } } });
    assert.equal(texte, "organisme › ville : PAU\nlot › description : NC");
  });

  test("⚠️  un code européen part avec le nom de sa liste ; les nomenclatures ne partent pas", () => {
    // « required » seul : le vrai modèle en a fait une « remise physique obligatoire ». Avec « esubmission », c'est le dépôt en ligne.
    const code = (liste: string, texte: string) => valeur(texte, { "@listName": liste });
    const texte = texteEuropeen({
      "cac:TenderingProcess": { "cbc:SubmissionMethodCode": code("esubmission", "required") },
      "cac:TenderingTerms": {
        "cbc:VariantConstraintCode": code("permission", "not-allowed"),
        "cac:ContractExecutionRequirement": [{ "cbc:ExecutionRequirementCode": code("einvoicing", "required") }, { "cbc:ExecutionRequirementCode": code("reserved-execution", "no") }],
      },
      "cac:ProcurementProject": {
        "cbc:ProcurementTypeCode": code("contract-nature", "works"),
        "cac:MainCommodityClassification": { "cbc:ItemClassificationCode": code("cpv", "45262660") },
        "cac:RealizedLocation": { "cac:Address": { "cbc:CountrySubentityCode": code("nuts", "FRD11"), "cbc:CityName": "Trouville-sur-Mer" } },
      },
      "cac:ContractingPartyType": { "cbc:PartyTypeCode": code("buyer-legal-type", "body-pl") },
    });
    // Un code VU sur boamp.fr s'écrit comme boamp.fr l'écrit.
    assert.deepEqual(texte.split("\n"), [
      "Présentation par voie électronique : requise",
      "Variantes : non autorisées",
      "Facturation en ligne : requise",
      "Exécution dans le cadre de programmes d'emplois protégés : non",
      "Nature du marché : travaux",
      "Address › CityName : Trouville-sur-Mer",
    ]);
    // Un code qu'on n'y a pas vu n'est PAS traduit au jugé : il garde le nom de sa liste — et le même mot,
    // « allowed », ne se traduit que sous l'étiquette où il a été lu.
    const inconnus = texteEuropeen({
      "cac:TenderingTerms": { "cbc:RequiredCurriculaCode": code("requirement-stage", "t-requ"), "cbc:MultipleTendersCode": code("permission", "allowed"), "cbc:VariantConstraintCode": code("permission", "allowed") },
      "cac:ProcurementProject": { "cbc:SMESuitableIndicator": "true", "cbc:AutreIndicator": "false" },
      "cac:LotDistribution": { "cbc:MaximumLotsSubmittedNumeric": "2" },
    });
    assert.deepEqual(inconnus.split("\n"), [
      "TenderingTerms › RequiredCurriculaCode (requirement-stage) : t-requ",
      "TenderingTerms › MultipleTendersCode (permission) : allowed",
      "Variantes : autorisées",
      "Le marché convient aussi aux petites et moyennes entreprises (PME) : oui",
      "ProcurementProject › AutreIndicator : false",
      "Nombre maximal de lots pour lesquels un soumissionnaire peut présenter une offre : 2",
    ]);
    // L'identifiant de l'ACHETEUR n'est pas une pièce à remettre : il ne part pas.
    assert.equal(texteDuCorps({ FNSimple: { organisme: { nomOfficiel: "Commune d'Essai", typeIdentificationNational: { siret: "" }, codeIdentificationNational: "21770132500011" } } }), "Nom complet de l'acheteur : Commune d'Essai");
    assert.equal(texteEuropeen({ "cac:TenderingTerms": { "cbc:TendererRequirementTypeCode": code("exclusion-grounds-source", "epo-procurement-document") } }), "");
  });

  test("⚠️  l'unité d'une durée et la monnaie d'un montant restent avec leur valeur", () => {
    const texte = texteEuropeen({
      "cac:PlannedPeriod": { "cbc:DurationMeasure": valeur("12", { "@unitCode": "MONTH" }) },
      "cac:TenderValidityPeriod": { "cbc:DurationMeasure": valeur("90", { "@unitCode": "DAY" }) },
      "cac:Garantie": { "cbc:DurationMeasure": valeur("1", { "@unitCode": "YEAR" }) },
      "cac:Autre": { "cbc:DurationMeasure": valeur("3", { "@unitCode": "HUR" }) },
      "cac:RequestedTenderTotal": { "cbc:EstimatedOverallContractAmount": valeur("2800000", { "@currencyID": "EUR" }), "efbc:FrameworkMaximumAmount": valeur("500000", { "@currencyID": "CHF" }) },
    });
    assert.deepEqual(texte.split("\n"), [
      "PlannedPeriod › DurationMeasure : 12 mois",
      "TenderValidityPeriod › DurationMeasure : 90 jours",
      "Garantie › DurationMeasure : 1 an",
      // Une unité que nous ne connaissons pas est rendue telle quelle, pas traduite au hasard.
      "Autre › DurationMeasure : 3 HUR",
      "RequestedTenderTotal › EstimatedOverallContractAmount : 2800000 euros",
      "RequestedTenderTotal › FrameworkMaximumAmount : 500000 CHF",
    ]);
    // Un avis national annonce la monnaie sur le parent, et l'écrit pour toute la fourchette.
    const national = texteDuCorps({ FNSimple: { valeurEstimee: { "@devise": "EUR", valeur: "50000", fourchette: { valeurBasse: "0", valeurHaute: "110000" } }, duree: { valeur: "au plus tôt" }, natureMarche: { dureeMois: "9" } } });
assert.deepEqual(national.split("\n"), ["valeurEstimee › valeur : 50000 euros", "Valeur estimée (H.T.), basse : 0 euros", "Valeur estimée (H.T.), haute : 110000 euros", "duree › valeur : au plus tôt", "Durée du marché (en mois) : 9"]);
  });

  test("⚠️  un critère et son poids tiennent en UNE ligne : deux critères au même poids gardent chacun le leur", () => {
    const poids = (code: string, nombre: string) => ({ "ext:UBLExtension": { "ext:ExtensionContent": { "efext:EformsExtension": { "efac:AwardCriterionParameter": { "efbc:ParameterCode": valeur(code, { "@listName": "number-weight" }), "efbc:ParameterNumeric": nombre } } } } });
    const critere = (type: string, description: string, suite: Record<string, unknown> = {}) => ({ "cbc:AwardingCriterionTypeCode": valeur(type, { "@listName": "award-criterion-type" }), "cbc:Description": valeur(description, { "@languageID": "FRA" }), ...suite });
    const texte = texteEuropeen({
      "cac:AwardingTerms": {
        "cac:AwardingCriterion": {
          "cac:SubordinateAwardingCriterion": [
            critere("price", "Prix des prestations", { "ext:UBLExtensions": poids("per-exa", "40") }),
            critere("quality", "Valeur technique", { "ext:UBLExtensions": poids("per-exa", "40") }),
            critere("quality", "Délai d'exécution", { "cbc:Name": valeur("Délai"), "ext:UBLExtensions": poids("per-exa", "20") }),
            critere("cost", "Coût d'usage", { "ext:UBLExtensions": poids("poi-exa", "30"), "cbc:CalculationExpression": valeur("Note = 30 × moins-disant / offre") }),
            critere("autre", "Prix fixé", { "ext:UBLExtensions": poids("fix-tot", "1000") }),
            critere("quality", "Sans poids écrit"),
          ],
        },
      },
    });
    assert.deepEqual(texte.split("\n"), [
      "Critère d'attribution : Prix des prestations [prix] — pondération : 40 %",
      "Critère d'attribution : Valeur technique [qualité] — pondération : 40 %",
      "Critère d'attribution : Délai — Délai d'exécution [qualité] — pondération : 20 %",
      "Critère d'attribution : Coût d'usage [coût] — pondération : 30 points — calcul : Note = 30 × moins-disant / offre",
      // Un type ou un code de poids inconnus sont rendus tels quels.
      "Critère d'attribution : Prix fixé [autre] — pondération : 1000 (fix-tot)",
      "Critère d'attribution : Sans poids écrit [qualité]",
    ]);
    // Dans un avis adapté le poids est écrit AVANT le libellé : même ligne, même forme.
    const adapte = texteDuCorps({ MAPA: { initial: { criteres: { criterePondere: [{ criterePCT: "45", critere: "Valeur technique" }, { criterePCT: "45", critere: "Prix" }, { criterePCT: "10", critere: "RSE" }] } } } });
    assert.deepEqual(adapte.split("\n"), ["Critère d'attribution : Valeur technique — pondération : 45 %", "Critère d'attribution : Prix — pondération : 45 %", "Critère d'attribution : RSE — pondération : 10 %"]);
    // … et un seul critère, que le formulaire écrit sans liste.
    assert.equal(texteDuCorps({ MAPA: { criteres: { criterePondere: { criterePCT: "100", critere: "Prix" } } } }), "Critère d'attribution : Prix — pondération : 100 %");
  });

  test("⚠️  ce qui vaut pour tous les lots est dit une fois ; ce qui est propre à un lot reste sous son numéro", () => {
    const lot = (id: string | null, nom: string, mois: string, suite: Record<string, unknown> = {}) => ({
      ...(id ? { "cbc:ID": valeur(id, { "@schemeName": "Lot" }) } : {}),
      "cac:TenderingTerms": { "efac:SelectionCriteria": { "cbc:Description": valeur("Attestation d'assurance") } },
      "cac:ProcurementProject": { "cbc:Name": valeur(nom), "cac:PlannedPeriod": { "cbc:DurationMeasure": valeur(mois, { "@unitCode": "MONTH" }) }, ...suite },
    });
    const texte = texteEuropeen({
      "cac:ProcurementProject": { "cbc:Name": valeur("Réfection de l'hôtel de ville") },
      "cac:ProcurementProjectLot": [lot("LOT-0001", "Charpente", "6"), lot("LOT-0002", "Couverture", "9"), lot("LOT-0005", "Menuiseries", "6", { "cbc:Note": valeur("Visite obligatoire") })],
    });
    assert.deepEqual(texte.split("\n"), [
      "ProcurementProject › Name : Réfection de l'hôtel de ville",
      "— Commun à tous les lots —",
      "SelectionCriteria › Description : Attestation d'assurance",
      "— Lot 1 : Charpente —",
      "ProcurementProject › Name : Charpente",
      "PlannedPeriod › DurationMeasure : 6 mois",
      "— Lot 2 : Couverture —",
      "ProcurementProject › Name : Couverture",
      "PlannedPeriod › DurationMeasure : 9 mois",
      // Le numéro est celui de l'avis, pas le rang ; et la durée, égale à celle du lot 1, y figure quand même.
      "— Lot 5 : Menuiseries —",
      "ProcurementProject › Name : Menuiseries",
      "PlannedPeriod › DurationMeasure : 6 mois",
      "ProcurementProject › Note : Visite obligatoire",
    ]);
    // Un seul lot : le marché n'est pas alloti, rien n'est séparé.
    const seul = texteEuropeen({ "cac:ProcurementProjectLot": lot("LOT-0000", "Entretien des espaces verts", "12") });
    assert.ok(!seul.includes("— ") && seul.includes("ProcurementProject › Name : Entretien des espaces verts"), seul);
    // Sans numéro lisible, c'est le rang qui nomme le lot.
    const sansNumero = texteEuropeen({ "cac:ProcurementProjectLot": [lot(null, "A", "1"), lot("LOT-0000", "B", "2")] });
    assert.ok(sansNumero.includes("— Lot 1 : A —") && sansNumero.includes("— Lot 2 : B —"), sansNumero);
    // Hors des lots, une phrase redite n'est écrite qu'une fois — y compris quand l'avis est découpé en lots.
    const redit = texteEuropeen({ "cac:Recours": [{ "cbc:Note": "Référé précontractuel possible" }, { "cbc:Note": "Référé précontractuel possible" }], "cac:ProcurementProjectLot": [lot("LOT-0001", "A", "1"), lot("LOT-0002", "B", "2")] });
    assert.equal(combien(redit, "Recours › Note : Référé précontractuel possible"), 1, redit);
    // ⚠️  Les critères, même identiques d'un lot à l'autre, restent dans CHAQUE lot : un lot se lit avec les siens.
    const critere = { "cac:AwardingCriterion": { "cac:SubordinateAwardingCriterion": { "cbc:Description": valeur("Prix") } } };
    const juges = texteEuropeen({ "cac:ProcurementProjectLot": [lot("LOT-0001", "A", "1", critere), lot("LOT-0002", "B", "2", critere)] });
    assert.deepEqual(juges.split("\n"), [
      "— Commun à tous les lots —",
      "SelectionCriteria › Description : Attestation d'assurance",
      "— Lot 1 : A —",
      "ProcurementProject › Name : A",
      "PlannedPeriod › DurationMeasure : 1 mois",
      "Critère d'attribution : Prix",
      "— Lot 2 : B —",
      "ProcurementProject › Name : B",
      "PlannedPeriod › DurationMeasure : 2 mois",
      "Critère d'attribution : Prix",
    ]);
    // ⚠️  Quand l'acheteur numérote lui-même ses lots, c'est SON numéro qui compte : « LOT-0001 » peut être son lot n° 5.
    const renumerote = texteEuropeen({ "cac:ProcurementProjectLot": [lot("LOT-0001", "Lot n°5 - Viandes fraîches", "12"), lot("LOT-0002", "LOT 7 : Volailles", "24"), lot("LOT-0003", "", "36")] });
    assert.deepEqual(renumerote.split("\n").filter((l) => l.startsWith("— ")), ["— Commun à tous les lots —", "— Lot n°5 - Viandes fraîches —", "— LOT 7 : Volailles —", "— Lot 3 —"]);
  });

  test("⚠️  les cases cochées d'un formulaire national sont dites avec la phrase du formulaire officiel", () => {
    const texte = texteDuCorps({
      MAPA: {
        initial: {
          justifications: { DC1: "", DC2: null, DC3: {}, chiffresAffaires: {}, attestationObligationsFiscales: " ", caseInconnue: "", justificationAutre: "Mémoire technique" },
          criteres: { critereCDC: "" },
          caracteristiques: { variantes: { non: "" } },
          procedure: { procedureAdaptee: "" },
          marcheUnique: "",
          infosSup: "\n   ",
        },
      },
    });
    assert.deepEqual(texte.split("\n"), [
      "À produire avec la candidature : Formulaire DC1 — lettre de candidature, habilitation du mandataire",
      "À produire avec la candidature : Formulaire DC2 — déclaration du candidat",
      // La case s'appelle DC3 ; le formulaire officiel écrit « ATTRI1, acte d'engagement ».
      "À produire avec la candidature : Formulaire ATTRI1 — acte d'engagement",
      "À produire avec la candidature : Déclaration de chiffre d'affaires, global et pour l'objet du marché, sur les trois derniers exercices",
      "À produire si vous êtes retenu : Attestations et certificats fiscaux et sociaux",
      // Une case jamais vue sur une page officielle garde ses propres mots : rien n'est inventé pour elle.
      "justifications : case inconnue",
      "justifications › justificationAutre : Mémoire technique",
      "Critères d'attribution : offre économiquement la plus avantageuse appréciée en fonction des critères énoncés dans le cahier des charges (règlement de la consultation, lettre d'invitation ou document descriptif)",
      "Refus des variantes",
      "Type de procédure : procédure adaptée",
    ]);
    // Dans un avis européen, un élément vide n'est pas une case : il ne dit rien.
    assert.equal(texteEuropeen({ "cac:TenderingTerms": { "cbc:Note": "", "cac:Vide": {} } }), "");
  });

  test("⚠️  la même case ne dit pas la même chose d'un formulaire à l'autre : « variantes › non »", () => {
    // Avis ADAPTÉ : les variantes sont refusées. Avis NATIONAL : l'acheteur n'en EXIGE pas — elles ne sont pas interdites.
    // Lu sans cette distinction, le vrai modèle a écrit « variantes interdites » pour un avis national.
    assert.equal(texteDuCorps({ MAPA: { initial: { caracteristiques: { variantes: { non: "" } } } } }), "Refus des variantes");
    assert.equal(texteDuCorps({ MAPA: { initial: { caracteristiques: { variantes: { oui: { "@xsi:type": "xs:string" } } } } } }), "Des variantes seront prises en compte");
    assert.equal(texteDuCorps({ FNSimple: { initial: { procedure: { variantes: { oui: "" } } } } }), "L'acheteur exige la présentation de variantes : Oui");
    // Le « Non » national ne dit qu'une absence : il ne part plus au modèle (le dossier, lui, l'affiche avec sa phrase exacte).
    assert.equal(texteDuCorps({ FNSimple: { initial: { procedure: { variantes: { non: "" } } } } }), "");
    assert.equal(phraseDeCase("FNSimple", "variantes", "non"), "L'acheteur exige la présentation de variantes : Non");
    // Les quatre écritures relevées d'une même case cochée.
    for (const cochee of ["", {}, { "@xsi:type": "xs:string" }, { "@ns2:type": "ns4:boolean", "#text": "true" }]) {
      assert.equal(texteDuCorps({ FNSimple: { initial: { procedure: { attributionSansNegociation: { oui: cochee } } } } }), "Possibilité d'attribution sans négociation : Oui", JSON.stringify(cochee));
    }
  });

  test("⚠️  un « Non » qui ne dit qu'une absence ne part pas au modèle : il en faisait une phrase", () => {
    // Relevé sur le vrai modèle (12/10/2026) : de « Groupement de commandes : Non », qui parle de l'ACHETEUR, il a écrit
    // « sans groupement obligatoire ».
    const procedure = { grpCommandes: { non: "" }, urlSecurite: { non: "" }, nbCandidatReduit: { non: "" }, reservationMarche: { non: "" }, variantes: { non: "" }, tranches: { non: "" }, lotsMarche: { non: "" }, informComplementaire: { non: "" } };
    assert.equal(texteDuCorps({ FNSimple: { initial: { procedure } } }), "");
    // Deux « Non » apprennent quelque chose : l'acheteur négociera ; tous les documents ne sont pas sur son profil.
    assert.equal(texteDuCorps({ FNSimple: { initial: { procedure: { ...procedure, attributionSansNegociation: { non: "" }, docSecurite: { non: "" } } } } }), "Possibilité d'attribution sans négociation : Non\nIntégralité des documents sur le profil d'acheteur : Non");
    // Les « Oui » partent tous.
    assert.equal(texteDuCorps({ FNSimple: { initial: { procedure: { grpCommandes: { oui: "" }, tranches: { oui: "" } } } } }), "Groupement de commandes : Oui\nLa consultation comporte des tranches : Oui");
  });

  test("un avis national : la réponse à une question, puis son détail — la visite obligatoire", () => {
    const texte = texteDuCorps({
      FNSimple: {
        initial: {
          procedure: { presOffres: { interdite: "" }, techAchat: { accordCadre: "" }, capaciteTech: "Références de moins de trois ans" },
          natureMarche: { natureMarche: { travaux: "" }, lotsMarche: { non: "" }, tranches: { non: { "#text": "true" } } },
          informComplementaire: { oui: { visiteDetail: "Visite le mardi, sur rendez-vous" }, autresInformComplementaire: "Marché reconductible deux fois" },
        },
      },
    });
    assert.deepEqual(texte.split("\n"), [
      "Présentation des offres par catalogue électronique : Interdite",
      "Technique d'achat : Accord-cadre",
      "Capacités techniques et professionnelles — conditions et moyens de preuve : Références de moins de trois ans",
      "Type de marché : Travaux",
      // Le formulaire range la visite sous « informations complémentaires » : c'est la visite qui est obligatoire, ou non.
      "Visite obligatoire : Oui",
      "Détail sur la visite : Visite le mardi, sur rendez-vous",
      "Autres informations complémentaires : Marché reconductible deux fois",
    ]);
    // Pas de visite obligatoire : rien à dire. (« Visite obligatoire : Non » faisait écrire « pas de visite exigée » au modèle.)
    assert.equal(texteDuCorps({ FNSimple: { initial: { informComplementaire: { non: "" } } } }), "");
  });

  test("⚠️  un avis national garde tout, même ce qui se répète : le lot 4 a le même montant que le lot 2", () => {
    const lot = (description: string, montant: string) => ({ description, estimationValeur: { "@devise": "EUR", valeur: montant } });
    const texte = texteDuCorps({ FNSimple: { lots: { lot: [lot("Lot 1", "22825"), lot("Lot 2", "21580"), lot("Lot 3", "22410"), lot("Lot 4", "21580")] } } });
    assert.equal(combien(texte, "estimationValeur › valeur : 21580 euros"), 2);
    assert.equal(texte.split("\n").length, 8);
    // Un avis européen, lui, ne redit pas hors des lots ce qu'il a déjà écrit.
    assert.equal(texteEuropeen({ a: { titre: "Même phrase" }, b: [{ titre: "Même phrase" }, { titre: "Même phrase" }] }), "a › titre : Même phrase\nb › titre : Même phrase");
  });

  test("borné — et la coupe se dit, à une fin de ligne", () => {
    const phrase = (i: number) => `Phrase numéro ${i} de l'avis, assez longue pour compter.`;
    const long = { EFORMS: { a: Array.from({ length: 4000 }, (_, i) => ({ texte: phrase(i) })) } };
    const coupe = preparerLeCorps(long);
    assert.equal(coupe.coupe, true);
    assert.ok(coupe.texte.length <= LONGUEUR_MAX, String(coupe.texte.length));
    const lignes = coupe.texte.split("\n");
    assert.equal(lignes.at(-1), MARQUE_DE_COUPE);
    assert.match(lignes.at(-2)!, /^a › texte : Phrase numéro \d+ de l'avis, assez longue pour compter\.$/);
    // Une seule ligne plus longue que la place : son début part, marqué — pas rien.
    const bloc = preparerLeCorps({ EFORMS: { ContractNotice: { "cbc:Description": "x".repeat(LONGUEUR_MAX * 2) } } });
    assert.ok(bloc.coupe && bloc.texte.length <= LONGUEUR_MAX, String(bloc.texte.length));
    assert.ok(bloc.texte.startsWith("ContractNotice › Description : xxx") && bloc.texte.endsWith(`x\n${MARQUE_DE_COUPE}`));
    // Un avis ordinaire n'est ni coupé, ni marqué.
    const court = preparerLeCorps(CORPS);
    assert.ok(!court.coupe && !court.texte.includes(MARQUE_DE_COUPE));
    assert.equal(texteDuCorps(CORPS), court.texte);
    assert.deepEqual(preparerLeCorps(null), { texte: "", coupe: false });
    assert.equal(texteDuCorps("une phrase seule"), "une phrase seule");
  });
});

describe("le résumé rendu par le modèle", () => {
  test("ramené à ce que l'écran affiche", () => {
    const r = lireResume({ enBref: "  Réfection   de la toiture. ", lots: ["Lot 1 : charpente", 3, "", "Lot 2 : couverture"], criteres: "prix", montant: 12, duree: "6 mois", aSurveiller: ["Visite obligatoire"], autre: "ignoré" });
    // Un nombre seul ne dit rien (« 3 », « 12 ») : il ne s'affiche pas. Une liste d'un élément rendue sans crochets reste une liste.
    assert.deepEqual(r, { enBref: "Réfection de la toiture.", lots: ["Lot 1 : charpente", "Lot 2 : couverture"], criteres: ["prix"], aRemettre: [], dates: [], montant: "", duree: "6 mois", aSurveiller: ["Visite obligatoire"] });
  });

  test("⚠️  le vrai modèle rend des objets malgré la consigne : ils deviennent des phrases, rien n'est jeté", () => {
    // La forme exacte de la première réponse du vrai modèle (12/10/2026) ; l'ancienne relecture en affichait : zéro lot, zéro date, aucun montant.
    const r = lireResume({
      enBref: "Trois lots de services informatiques pour une agglomération.",
      lots: [{ "numéro": "Lot 1", objet: "Infrastructure informatique" }, { "numéro": "Lot 2", objet: "Télécommunications", montant: 240000 }],
      criteres: ["Prix : 60 %", { critere: "Valeur technique", poids: "40 %" }],
      dates: [{ date: "22 octobre 2026 à 16h00", marque: "Date limite de dépôt des offres" }, { date: "1er avril 2027", marque: ["Début du lot 1", "Début du lot 2"] }],
      montant: { "Lot 1": "2 400 000,00 € HT / 4 ans", "Lot 2": "240 000,00 € HT / 4 ans" },
      duree: ["4 ans", "non reconductible"],
      aSurveiller: [null, {}, { remarque: "  " }, "Échantillons à déposer"],
    });
    assert.deepEqual(r, {
      enBref: "Trois lots de services informatiques pour une agglomération.",
      lots: ["Lot 1 : Infrastructure informatique", "Lot 2 : Télécommunications : 240000"],
      criteres: ["Prix : 60 %", "Valeur technique : 40 %"],
      aRemettre: [],
      dates: ["22 octobre 2026 à 16h00 : Date limite de dépôt des offres", "1er avril 2027 : Début du lot 1 ; Début du lot 2"],
      // Dans un champ seul, les clés disent de quel lot on parle : elles restent.
      montant: "Lot 1 : 2 400 000,00 € HT / 4 ans ; Lot 2 : 240 000,00 € HT / 4 ans",
      duree: "4 ans ; non reconductible",
      aSurveiller: ["Échantillons à déposer"],
    });
    // ⚠️  « Non précisé » n'est pas un renseignement : la rubrique se tait. « Non reconductible », lui, en est un.
    const muet = lireResume({
      enBref: { fr: "Entretien des espaces verts d'une commune." },
      criteres: ["Critère d'attribution non précisé dans l'avis", "Prix : 60 %"],
      dates: ["Date de début non communiquée", { date: "Non spécifiée", marque: "fin du marché" }],
      montant: "Montant total maximum non précisé (plafonds par lot : voir les lots)",
      duree: "4 ans, non reconductible",
      aSurveiller: ["Marché non reconductible", "Visite : non renseigné"],
    });
    // Un objet à une seule clé ne garde pas sa clé : pas de « fr : » en tête du résumé.
    assert.equal(muet?.enBref, "Entretien des espaces verts d'une commune.");
    assert.deepEqual([muet?.criteres, muet?.dates, muet?.montant, muet?.duree, muet?.aSurveiller], [["Prix : 60 %"], [], "", "4 ans, non reconductible", ["Marché non reconductible"]]);
    // ⚠️  Ni mise en forme, ni puce ; et ce que l'avis n'exige PAS n'est ni « à remettre » ni « à surveiller ».
    const propre = lireResume({
      enBref: "Dépôt **obligatoirement** en ligne.",
      lots: ["- Lot 1 : `charpente`"],
      aRemettre: ["Pas de visite ou échantillon requis", "Formulaire DC1", "Aucun justificatif spécifique", "Sans objet"],
      aSurveiller: ["Pas de groupement imposé", "Variantes interdites", "pas d'allotissement", "Passage par la plateforme de l'acheteur"],
      dates: ["Pas de date de début écrite", "12 novembre 2026 à 12h00 : remise des offres"],
    });
    assert.deepEqual([propre?.enBref, propre?.lots], ["Dépôt obligatoirement en ligne.", ["Lot 1 : charpente"]]);
    // Un lien écrit en Markdown redevient son texte.
    assert.equal(lireResume({ enBref: "Dépôt sur [marches-publics.info](http://www.marches-publics.info) uniquement." })?.enBref, "Dépôt sur marches-publics.info uniquement.");
    assert.deepEqual([propre?.aRemettre, propre?.aSurveiller], [["Formulaire DC1"], ["Variantes interdites", "Passage par la plateforme de l'acheteur"]]);
    // Les autres rubriques ne sont pas filtrées ainsi : une date peut s'écrire à la négative sans être inventée.
    assert.equal(propre?.dates.length, 2);
    // Borné quoi qu'il arrive : un élément ne dépasse pas 400 caractères, une liste sa taille.
    const long = lireResume({ enBref: "x", lots: Array.from({ length: 80 }, (_, i) => ({ titre: `Lot ${i}`, detail: "y".repeat(900) })) });
    assert.equal(long?.lots.length, 30);
    assert.ok(long!.lots.every((l) => l.length <= 400));
  });

  test("⚠️  ce que le résumé affirme est confronté à l'avis : un critère ou un montant qui n'y sont pas ne s'affichent pas", () => {
    const resume = lireResume({
      enBref: "Classes de découvertes pour une commune.",
      lots: ["Lot 1 : classe de neige — 22 825 €", "Lot 2 : classe médiévale — 99 999 €", "Lot 3 : classe de mer, de 2026 à 2027"],
      criteres: ["Critère d'attribution : prix"],
      montant: "entre 0 € et 110 000 €",
      duree: "9 mois",
      aSurveiller: ["Variantes interdites"],
    })!;
    // L'avis n'écrit AUCUN critère : celui que le modèle a rendu est retiré. Le lot au montant inventé aussi.
    const sansCriteres = "lot › description : Lot 1 CLASSE DE NEIGE\nestimationValeur › valeur : 22825 euros\nfourchette › valeurHaute : 110000 euros\nvariantes : non";
    const garde = fonder(resume, sansCriteres);
    assert.deepEqual([garde.criteres, garde.lots, garde.montant], [[], ["Lot 1 : classe de neige — 22 825 €", "Lot 3 : classe de mer, de 2026 à 2027"], "entre 0 € et 110 000 €"]);
    assert.deepEqual([garde.enBref, garde.duree, garde.aSurveiller], [resume.enBref, "9 mois", ["Variantes interdites"]]);
    // Dès qu'une étiquette de l'avis parle de critère, la rubrique reste — sous ses trois écritures.
    for (const etiquette of ["Critère d'attribution : Prix — pondération : 60 %", "procedure › criteresAttrib : Prix 60 %, valeur technique 40 %", "criteres : critere CDC"]) {
      assert.deepEqual(fonder(resume, `${sansCriteres}\n${etiquette}`).criteres, ["Critère d'attribution : prix"], etiquette);
    }
    // « SelectionCriteria » est une pièce à fournir, pas un critère de jugement ; et le mot dans une phrase n'est pas une étiquette.
    assert.deepEqual(fonder(resume, `${sansCriteres}\nSelectionCriteria › Description : Attestation\nNote : les critères sont au règlement`).criteres, []);
    // Un montant écrit autrement dans l'avis (« 2.400.000,00 », « 2 400 000 ») se retrouve quand même.
    const ecrit = lireResume({ enBref: "x", montant: "2 400 000 € HT", lots: ["Lot 1 — 240 000 €"] })!;
    assert.deepEqual([fonder(ecrit, "Montant maximum : 2.400.000,00 euro(s) HT\nDescription : 240 000,00").montant, fonder(ecrit, "Montant maximum : 2.400.000,00 euro(s) HT\nDescription : 240 000,00").lots.length], ["2 400 000 € HT", 1]);
    assert.equal(fonder(ecrit, "rien de chiffré").montant, "");
    // ⚠️  Un marché en lots : le plafond du lot 1 n'est pas le montant de l'ensemble.
    const enLots = "Objet : Services informatiques\nProcurementProject › Name : Services informatiques\n— Commun à tous les lots —\nTenderValidityPeriod › DurationMeasure : 5 mois\n— Lot 1 : Infrastructure —\nProcurementProject › Description : Montant maximum : 2 400 000,00 euro(s) HT";
    // (Et « 240 000 » n'est pas « fondé » par « 2 400 000 », dont il n'est qu'un morceau : le lot qui le cite tombe.)
    assert.deepEqual([fonder(ecrit, enLots).montant, fonder(ecrit, enLots).lots.length], ["", 0]);
    assert.deepEqual(fonder({ ...ecrit, lots: ["Lot 1 : Infrastructure — 2 400 000 € HT"] }, enLots).lots, ["Lot 1 : Infrastructure — 2 400 000 € HT"]);
    // Écrit avant les lots, il vaut pour l'ensemble.
    assert.equal(fonder(ecrit, `RequestedTenderTotal › EstimatedOverallContractAmount : 2400000 euros\n${enLots}`).montant, "2 400 000 € HT");
  });

  test("sans phrase d'ensemble, ce n'est pas un résumé", () => {
    for (const brut of [null, "texte", {}, { enBref: "" }, { lots: ["Lot 1"] }]) assert.equal(lireResume(brut), null);
  });

  test("l'en-tête ne dit que ce que la liste sait déjà", () => {
    const t = enTete(annonce(TROUVILLE));
    assert.ok(t.startsWith("Objet : Travaux de réfection"));
    assert.ok(t.includes("Départements : Calvados") && t.includes("Mots-clés : Charpente, Couverture"));
    // La catégorie part sans son sigle : « (MAPA) » a été lu « réservé aux petites entreprises » par le vrai modèle.
    assert.ok(t.includes("\nCatégorie : Marché européen\n"), t);
    assert.ok(enTete(annonce({ ...CAEN, famille_libelle: "Marchés <90 k€ (MAPA)" })).includes("\nCatégorie : Moins de 90 k€\n"));
    assert.ok(CREDITS_RESUME > 0);
  });

  test("⚠️  la date limite annoncée au modèle est celle que l'avis ÉCRIT — jamais une écriture en temps universel", () => {
    // Ce que la liste sait d'un avis européen : le jour seul.
    const liste = enTete(annonce(TROUVILLE));
    assert.ok(liste.includes("\nDate limite de réponse : 13 novembre 2026\n"), liste);
    assert.ok(!/T\d{2}:\d{2}|\dZ\b|\+00:00|heure écrite/.test(liste), "ni temps universel, ni heure qu'on ne sait pas");
    // … et ce que le corps de l'avis écrit, quand on l'a : « 12:00:00+02:00 » en novembre veut dire midi.
    const corps = { EFORMS: { ContractNotice: { "cac:TenderingProcess": { "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": "2026-11-13+01:00", "cbc:EndTime": "12:00:00+02:00" } } } } };
    assert.deepEqual(echeanceEcrite(corps), { jour: "2026-11-13", heure: "12:00" });
    assert.ok(enTete(annonce(TROUVILLE), echeanceEcrite(corps)).includes("Date limite de réponse : 13 novembre 2026 à 12:00 (heure écrite dans l'avis)"));
    // Un avis national sait son heure dès la liste.
    assert.ok(enTete(annonce(CAEN)).includes("Date limite de réponse : 19 novembre 2026 à 12:00 (heure écrite dans l'avis)"));
    assert.ok(!enTete(annonce({ ...TROUVILLE, datelimitereponse: null })).includes("Date limite"));
  });

  test("la date limite écrite dans l'avis : les trois formulaires, et la première quand les lots en ont plusieurs", () => {
    assert.deepEqual(echeanceEcrite({ FNSimple: { initial: { procedure: { dateReceptionOffres: "2026-10-28T12:00:00" } } } }), { jour: "2026-10-28", heure: "12:00" });
    assert.deepEqual(echeanceEcrite({ MAPA: { initial: { delais: { receptionOffres: "2026-11-04T09:30:00Z" } } } }), { jour: "2026-11-04", heure: "09:30" });
    assert.deepEqual(echeanceEcrite({ MAPA: { delais: { receptionOffres: "2026-11-04" } } }), { jour: "2026-11-04", heure: null });
    const periode = (jour: string, heure?: string) => ({ "cac:TenderingProcess": { "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": `${jour}+01:00`, ...(heure ? { "cbc:EndTime": `${heure}:00.000+02:00` } : {}) } } });
    assert.deepEqual(echeanceEcrite({ EFORMS: { "cac:ProcurementProjectLot": [periode("2026-11-20", "16:00"), periode("2026-11-16", "17:30"), periode("2026-11-16", "12:00")] } }), { jour: "2026-11-16", heure: "12:00" });
    assert.deepEqual(echeanceEcrite({ EFORMS: { "cac:ProcurementProjectLot": periode("2026-11-20") } }), { jour: "2026-11-20", heure: null });
    for (const sans of [null, {}, { EFORMS: { "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": "bientôt" } } }]) assert.equal(echeanceEcrite(sans), null);
  });

  test("⚠️  dans le texte de l'avis, une date ou une heure perd le décalage horaire que la plateforme y a collé", () => {
    // « +02:00 » sur une échéance de novembre : l'heure d'été du jour de la saisie. Ce que l'acheteur a tapé, c'est 12:00.
    const texte = texteDuCorps({ EFORMS: { ContractNotice: { "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": "2026-11-19+01:00", "cbc:EndTime": "12:00:00+02:00" }, "cac:OpenTenderEvent": { "cbc:OccurrenceTime": "13:30:00.000+02:00" }, "cbc:IssueDate": "2026-10-11Z", "cbc:Note": "Visite le 2026-10-20 à 9h" } } });
    assert.deepEqual(texte.split("\n"), ["TenderSubmissionDeadlinePeriod › EndDate : 2026-11-19", "TenderSubmissionDeadlinePeriod › EndTime : 12:00", "OpenTenderEvent › OccurrenceTime : 13:30", "ContractNotice › IssueDate : 2026-10-11", "ContractNotice › Note : Visite le 2026-10-20 à 9h"]);
    assert.equal(texteDuCorps({ MAPA: { delais: { receptionOffres: "2026-11-04T12:00:00" } } }), "Date limite de réception des offres : 2026-11-04 à 12:00");
  });
});

describe("l'ouverture par espace", () => {
  const A = "ab19c3f1-0000-4000-8000-000000000001";
  const B = "cd29c3f1-0000-4000-8000-000000000002";
  const avec = async (valeur: string | undefined, f: () => void) => {
    const avant = process.env.MARCHES_PUBLICS_ESPACES;
    if (valeur === undefined) delete process.env.MARCHES_PUBLICS_ESPACES;
    else process.env.MARCHES_PUBLICS_ESPACES = valeur;
    try {
      f();
    } finally {
      if (avant === undefined) delete process.env.MARCHES_PUBLICS_ESPACES;
      else process.env.MARCHES_PUBLICS_ESPACES = avant;
    }
  };

  test("fermée par défaut ; ouverte aux espaces nommés ; à tous par l'étoile", async () => {
    const { marchesOuvertsA, marchesEnEssai } = await import("@/lib/marches/ouverture");
    await avec(undefined, () => assert.equal(marchesOuvertsA(A), false));
    await avec("", () => assert.equal(marchesOuvertsA(A), false));
    await avec(` ${A.toUpperCase()} , autre`, () => {
      assert.equal(marchesOuvertsA(A), true);
      assert.equal(marchesOuvertsA(B), false);
      assert.equal(marchesEnEssai(A), true);
    });
    await avec("*", () => {
      assert.equal(marchesOuvertsA(B), true);
      assert.equal(marchesEnEssai(B), false);
    });
  });

  test("le réglage d'une autre fonction ne l'ouvre pas", async () => {
    const { marchesOuvertsA } = await import("@/lib/marches/ouverture");
    const avant = process.env.VISITES_GUIDEES_ESPACES;
    process.env.VISITES_GUIDEES_ESPACES = "*";
    try {
      await avec("", () => assert.equal(marchesOuvertsA(A), false));
    } finally {
      if (avant === undefined) delete process.env.VISITES_GUIDEES_ESPACES;
      else process.env.VISITES_GUIDEES_ESPACES = avant;
    }
  });
});

describe("les gardes, lues dans le code", () => {
  const routes = "src/app/api/crm/marches";
  const fichiers = ["route.ts", "profil/route.ts", "deduire/route.ts", "suivis/route.ts", "resume/route.ts", "avis/[id]/route.ts", "avis/[id]/acheteur/route.ts", "gagnants/route.ts", "courrier/route.ts", "nouveautes/route.ts", "metier/route.ts"];

  test("chaque route passe par la garde commune", () => {
    assert.deepEqual(readdirSync(path.join(racine, routes), { recursive: true }).filter((f) => String(f).endsWith("route.ts")).map(String).sort(), [...fichiers].sort());
    for (const f of fichiers) {
      const code = source(`${routes}/${f}`);
      const entrees = code.match(/^export async function (GET|POST|PUT|PATCH|DELETE)\(/gm)?.length ?? 0;
      assert.ok(entrees > 0, f);
      // Chaque entrée appelle la garde ET s'arrête si elle refuse : une garde dont on ignore la réponse ne garde rien.
      assert.equal(code.match(/await gardeDesMarches\(/g)?.length, entrees, f);
      assert.equal(code.match(/if \(!garde\.ok\) return garde\.response;/g)?.length, entrees, f);
    }
  });

  test("régler le tri, interroger le registre et dire le métier de l'entreprise sont réservés au Dirigeant", () => {
    for (const f of ["profil/route.ts", "deduire/route.ts", "metier/route.ts"]) {
      const code = source(`${routes}/${f}`);
      assert.equal(code.match(/gardeDesMarches\(/g)?.length, code.match(/gardeDesMarches\(\{ dirigeant: true \}\)/g)?.length, f);
    }
  });

  test("la garde : le forfait, l'ouverture, puis l'accès aux affaires", () => {
    const code = source("src/lib/marches/garde.ts");
    const [forfait, ouverture, acces] = ['requireFeature("crm")', "marchesOuvertsA(session.tenantId)", 'pageAutorisee(refusees, "crm", "affaires")'].map((m) => code.indexOf(m));
    assert.ok(forfait > 0 && ouverture > forfait && acces > ouverture);
    assert.match(source("src/app/crm/marches/page.tsx"), /!marchesOuvertsA\(session\.tenantId\)\) notFound\(\)/);
  });

  test("le résumé : débité avant l'appel, remboursé à chaque sortie sans résumé", () => {
    const code = source(`${routes}/resume/route.ts`);
    assert.ok(code.indexOf("debitCredits(") < code.indexOf("annonceEntiere("));
    assert.ok(code.indexOf("annonceEntiere(") < code.indexOf("resumerAvis("));
    // Avis introuvable, et le « catch » qui couvre le BOAMP, le modèle et l'imprévu.
    assert.equal(code.match(/await rembourser\(\)/g)?.length, 2);
    assert.match(code, /enforceRateLimit\("ai"/);
  });

  test("la liste n'est jamais bridée : un 429 y ferait bannir une personne qui travaille", () => {
    assert.ok(!source(`${routes}/route.ts`).includes("RateLimit("));
  });

  test("rien du BOAMP n'est écrit en base", () => {
    assert.ok(!/from "@\/lib\/db/.test(source("src/lib/marches/boamp.ts")));
    const migration = source("migrations/075_marches_publics.up.sql");
    // Toute ligne « nom type » d'une table, quel que soit le type : une colonne de texte libre ne passerait pas inaperçue.
    const colonnes = [...migration.matchAll(/^ {2}([a-z_]+) +[a-z]/gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ["tenant_id", "descripteurs", "departements", "types", "siege", "modifie_le", "tenant_id", "annonce", "etat", "affaire", "limite", "le"]);
    assert.equal(migration.match(/FORCE ROW LEVEL SECURITY/g)?.length, 2);
    assert.equal(migration.match(/REVOKE ALL ON marches_\w+ FROM nodeos_admin/g)?.length, 2);
  });

  test("l'entrée du menu n'existe que si la fonction est ouverte, et disparaît avec les affaires", () => {
    const barre = source("src/components/crm/sidebar.tsx");
    // C'est bien L'ENTRÉE du menu qui porte la condition : la pastille de la veille l'écrit aussi, deux lignes plus haut,
    // et une recherche du seul morceau « marches && !retires… » ne distinguait plus l'une de l'autre.
    assert.match(barre, /\{marches && !retires\.has\("crm\/affaires"\) \? \(\s*<Lien\s+href="\/crm\/marches"/);
    assert.match(source("src/app/crm/layout.tsx"), /marches=\{session \? marchesOuvertsA\(session\.tenantId\) : false\}/);
  });

  test("le prix du résumé affiché est celui que la route facture", () => {
    assert.match(source("src/components/crm/marches/marches-publics.tsx"), new RegExp(`const COUT_DU_RESUME = ${CREDITS_RESUME};`));
  });
});
