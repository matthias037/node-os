import { test, describe, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { lignesDeLEvolution, marquesDeLAnnonce } from "@/lib/marches/affichage";
import { lireAnnonce, urlDeLAvis, type Annonce } from "@/lib/marches/annonce";
import { annoncesNommeesSuivies, annoncesSuivies, BoampIndisponible, oublierLesAnnonces, suitesDe, suitesGardees } from "@/lib/marches/boamp";
import { bougesDepuis, decisionDe, JOURS_POUR_UN_NOUVEAU_VENU, nouveauxPour, numerosMontres } from "@/lib/marches/nouveautes";
import { bougeEnClair, estUnMotif, MOTIFS_EN_CLAIR, pastilleDuMenu } from "@/lib/marches/pastille";
import type { ProfilMarches } from "@/lib/marches/profil";
import { adresseDesOrigines, adresseDesSuites, clauseDesRectificatifsDuProfil, clauseDesSuites, JOURS_DE_REPECHAGE, NUMEROS_PAR_QUESTION } from "@/lib/marches/requete";
import { appliquerLesSuites, type Evolution, type Suite } from "@/lib/marches/suites";
import type { Suivi } from "@/lib/marches/suivis";

/**
 * Ce qui est NOUVEAU pour une personne dans les marchés publics — la pastille
 * du menu —, la liste telle que les rectificatifs la laissent, et ce que les
 * écrans en disent.
 *
 * Le BOAMP est un DOUBLE : `fetch` est remplacé, chaque appel est compté.
 * Aucun réseau, aucune base.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8");
const sansCommentaires = (code: string) => code.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** Ces morceaux figurent TOUS dans le code, et dans cet ordre. (Un `indexOf` seul dirait « avant » d'un morceau absent.) */
function dansLOrdre(code: string, ...morceaux: string[]): void {
  const places = morceaux.map((m) => code.indexOf(m));
  for (const [i, place] of places.entries()) assert.ok(place >= 0, `absent : ${morceaux[i]}`);
  assert.deepEqual(places, [...places].sort((a, b) => a - b), morceaux.join(" → "));
}

const RIEN: Evolution = { rectifie: null, ancienJour: null, annule: null, resultat: null, relance: null, remplace: [] };
const renvoi = (id: string, le = "2026-10-09", complet = false) => ({ id, le, url: urlDeLAvis(id), complet });
const vue = (id: string, evolution?: Partial<Evolution>) => ({ id, ...(evolution ? { evolution: { ...RIEN, ...evolution } } : {}) });
const suivi = (etat: Suivi["etat"], s: Partial<Suivi> = {}): Suivi => ({ etat, affaire: etat === "suivie" ? "CRM-DEAL-1" : null, ...s }) as Suivi;

/* ───────────────────────── Ce qui est nouveau ───────────────────────── */

describe("ce qui est nouveau pour une personne", () => {
  test("tout numéro qu'elle n'avait pas sous les yeux — et dont l'équipe n'a rien décidé", () => {
    const annonces = [vue("26-1"), vue("26-2"), vue("26-3"), vue("26-4")];
    const suivis = new Map([
      ["26-3", suivi("suivie")],
      ["26-4", suivi("ecartee")],
    ]);
    assert.deepEqual(nouveauxPour(annonces, new Set(["26-1"]), suivis), ["26-2"]);
  });

  test("⚠️  qui n'est jamais venu n'a rien vu : tout est nouveau pour lui", () => {
    assert.deepEqual(nouveauxPour([vue("26-1"), vue("26-2")], new Set(), new Map()), ["26-1", "26-2"]);
  });

  test("⚠️  un avis republié n'est pas nouveau si l'on avait vu la version qu'il remplace", () => {
    const republie = vue("26-201", { remplace: ["26-100", "26-150"] });
    assert.deepEqual(nouveauxPour([republie], new Set(["26-150"]), new Map()), []);
    assert.deepEqual(nouveauxPour([republie], new Set(["26-999"]), new Map()), ["26-201"]);
  });

  test("ce que l'équipe avait décidé d'une version suit la suivante", () => {
    const republie = vue("26-201", { remplace: ["26-100", "26-150"] });
    const ecarte = suivi("ecartee");
    const suivie = suivi("suivie", { affaire: "CRM-DEAL-7" });
    assert.equal(decisionDe(republie, new Map([["26-150", ecarte]])), ecarte);
    assert.equal(decisionDe(republie, new Map([["26-100", suivie]])), suivie);
    assert.equal(decisionDe(republie, new Map([["26-999", suivie]])), null);
    // Ce qui est décidé de la version elle-même passe d'abord.
    assert.equal(
      decisionDe(
        republie,
        new Map([
          ["26-100", ecarte],
          ["26-201", suivie],
        ]),
      ),
      suivie,
    );
    assert.deepEqual(nouveauxPour([republie], new Set(), new Map([["26-100", ecarte]])), []);
    assert.equal(decisionDe(vue("26-1"), new Map()), null);
  });

  test("ce qu'une liste MONTRE : ses numéros, et ceux des versions qu'ils remplacent", () => {
    assert.deepEqual(numerosMontres([vue("26-1"), vue("26-201", { remplace: ["26-100"] }), vue("26-3", {})]), ["26-1", "26-201", "26-100", "26-3"]);
    assert.deepEqual(numerosMontres([]), []);
  });
});

describe("les marchés suivis qui ont bougé depuis la dernière visite", () => {
  const MAINTENANT = new Date("2026-10-12T08:00:00Z");
  const suivis = new Map<string, Suivi>([
    ["26-1", suivi("suivie", { affaire: "CRM-DEAL-1", bouge: { le: "2026-10-10T06:00:00.000Z", motif: "rectifie" } })],
    ["26-2", suivi("suivie", { affaire: "CRM-DEAL-2", bouge: { le: "2026-10-11T18:00:00.000Z", motif: "annule" } })],
    ["26-3", suivi("suivie", { affaire: "CRM-DEAL-3" })],
    ["26-4", suivi("ecartee", { bouge: { le: "2026-10-11T19:00:00.000Z", motif: "resultat" } })],
    ["26-5", suivi("suivie", { affaire: "CRM-DEAL-5", bouge: { le: "2026-09-01T06:00:00.000Z", motif: "resultat" } })],
  ]);

  test("ceux qui ont bougé APRÈS sa visite, les plus récents d'abord", () => {
    assert.deepEqual(bougesDepuis(suivis, "2026-10-09T12:00:00.000Z", MAINTENANT), [
      { annonce: "26-2", affaire: "CRM-DEAL-2", motif: "annule", le: "2026-10-11T18:00:00.000Z" },
      { annonce: "26-1", affaire: "CRM-DEAL-1", motif: "rectifie", le: "2026-10-10T06:00:00.000Z" },
    ]);
    assert.deepEqual(bougesDepuis(suivis, "2026-10-10T06:00:00.000Z", MAINTENANT).map((b) => b.annonce), ["26-2"]);
    assert.deepEqual(bougesDepuis(suivis, "2026-10-12T00:00:00.000Z", MAINTENANT), []);
  });

  test("⚠️  un marché écarté ne se signale pas, même s'il a bougé", () => {
    assert.ok(!bougesDepuis(suivis, "2026-01-01T00:00:00.000Z", MAINTENANT).some((b) => b.annonce === "26-4"));
  });

  test("⚠️  à qui n'est jamais venu, on ne raconte pas toute l'histoire : deux semaines", () => {
    assert.equal(JOURS_POUR_UN_NOUVEAU_VENU, 14);
    assert.deepEqual(bougesDepuis(suivis, null, MAINTENANT).map((b) => b.annonce), ["26-2", "26-1"]);
    // Qui revient après deux mois, lui, apprend tout ce qui s'est passé depuis.
    assert.deepEqual(bougesDepuis(suivis, "2026-08-01T00:00:00.000Z", MAINTENANT).map((b) => b.annonce), ["26-2", "26-1", "26-5"]);
  });
});

/* ───────────────────── La pastille, hors de l'écran ───────────────────── */

describe("la pastille du menu", () => {
  test("le nombre, et la phrase qui le dit", () => {
    assert.deepEqual(pastilleDuMenu({ nouveaux: 3, bouges: 1 }), { nombre: 4, dit: "3 nouveaux marchés, 1 marché suivi a bougé" });
    assert.deepEqual(pastilleDuMenu({ nouveaux: 1, bouges: 0 }), { nombre: 1, dit: "1 nouveau marché" });
    assert.deepEqual(pastilleDuMenu({ nouveaux: 0, bouges: 2 }), { nombre: 2, dit: "2 marchés suivis ont bougé" });
  });

  test("⚠️  rien à dire : pas de pastille — et une valeur folle n'en fait pas une", () => {
    assert.equal(pastilleDuMenu(null), null);
    assert.equal(pastilleDuMenu({ nouveaux: 0, bouges: 0 }), null);
    assert.equal(pastilleDuMenu({ nouveaux: -3, bouges: Number.NaN }), null);
    assert.deepEqual(pastilleDuMenu({ nouveaux: 2.9, bouges: -1 }), { nombre: 2, dit: "2 nouveaux marchés" });
  });

  test("sur la fiche d'une affaire : ce qui est arrivé à l'avis, et quand la veille l'a vu — le jour de Paris", () => {
    assert.equal(bougeEnClair({ le: "2026-10-12T06:10:00.000Z", motif: "rectifie" }), "Avis rectifié · vu le 12 oct.");
    assert.equal(bougeEnClair({ le: "2026-10-12T23:30:00.000Z", motif: "annule" }), "Avis annulé · vu le 13 oct.");
    assert.equal(bougeEnClair({ le: "2026-12-01T10:00:00.000Z", motif: "resultat" }), "Résultat publié · vu le 1 déc.");
    assert.equal(bougeEnClair({ le: "2026-11-05T10:00:00.000Z", motif: "relance" }), "Nouvel avis paru · vu le 5 nov.");
  });

  test("⚠️  ce que le serveur rend est relu : un motif inconnu ne s'affiche pas, une date illisible ne casse rien", () => {
    assert.equal(bougeEnClair(null), "");
    assert.equal(bougeEnClair(undefined), "");
    assert.equal(bougeEnClair({ le: "2026-10-12T06:10:00.000Z", motif: "toString" }), "");
    assert.equal(bougeEnClair({ le: "2026-10-12T06:10:00.000Z", motif: 4 }), "");
    assert.equal(bougeEnClair({ le: "bientôt", motif: "rectifie" }), "Avis rectifié");
    assert.equal(bougeEnClair({ le: 12, motif: "rectifie" }), "Avis rectifié");
    assert.equal(estUnMotif("relance"), true);
    assert.equal(estUnMotif("constructor"), false);
    // Les quatre motifs de la base, et pas un de plus.
    assert.deepEqual(Object.keys(MOTIFS_EN_CLAIR).sort(), ["annule", "rectifie", "relance", "resultat"]);
    assert.match(source("migrations/076_marches_veille.up.sql"), /CHECK \(motif IS NULL OR motif IN \('rectifie', 'annule', 'resultat', 'relance'\)\)/);
  });

  test("⚠️  « nouvel avis paru », pas « consultation relancée » : on ne tranche pas ce que l'acheteur n'a pas dit", () => {
    assert.equal(MOTIFS_EN_CLAIR.relance, "nouvel avis paru");
    for (const fichier of ["src/lib/marches/pastille.ts", "src/lib/marches/affichage.ts", "src/lib/marches/veille/affaire.ts"]) {
      assert.ok(!/[Cc]onsultation relancée/.test(sansCommentaires(source(fichier))), fichier);
    }
  });
});

/* ───────────────── Ce que les cartes et le dossier en disent ───────────────── */

describe("les marques d'une annonce", () => {
  const marques = (a: { rectificatif?: boolean; jourLimite?: string | null; evolution?: Partial<Evolution> }) =>
    marquesDeLAnnonce({ rectificatif: a.rectificatif ?? false, jourLimite: "jourLimite" in a ? (a.jourLimite ?? null) : "2026-11-13", ...(a.evolution ? { evolution: { ...RIEN, ...a.evolution } } : {}) });

  test("rien à dire d'un avis que rien n'a suivi", () => {
    assert.deepEqual(marques({}), []);
    assert.deepEqual(marques({ evolution: {} }), []);
  });

  test("⚠️  « Repoussé » ou « Avancé », avec le jour d'avant — seulement quand la date affichée est bien la nouvelle", () => {
    assert.deepEqual(marques({ evolution: { rectifie: renvoi("26-201"), ancienJour: "2026-10-30" } }), [{ texte: "Repoussé · avant : 30 oct.", ton: "attention" }]);
    assert.deepEqual(marques({ jourLimite: "2026-11-02", evolution: { rectifie: renvoi("26-201"), ancienJour: "2026-12-02" } }), [{ texte: "Avancé · avant : 2 déc.", ton: "attention" }]);
    // Un rectificatif dont la date ne se lit pas : l'échéance à côté est celle de l'avis d'origine.
    assert.deepEqual(marques({ evolution: { rectifie: renvoi("26-201") } }), [{ texte: "Avis rectifié", ton: "attention" }]);
    assert.deepEqual(marques({ jourLimite: null, evolution: { rectifie: renvoi("26-201"), ancienJour: "2026-10-30" } }), [{ texte: "Avis rectifié", ton: "attention" }]);
  });

  test("l'étiquette du BOAMP suffit à dire « Avis rectifié »", () => {
    assert.deepEqual(marques({ rectificatif: true }), [{ texte: "Avis rectifié", ton: "attention" }]);
    assert.deepEqual(marques({ rectificatif: true, evolution: { remplace: ["26-100"] } }), [{ texte: "Avis rectifié", ton: "attention" }]);
  });

  test("la plus grave d'abord ; courtes, pour tenir sur un téléphone", () => {
    const toutes = marques({ rectificatif: true, evolution: { annule: renvoi("26-250"), resultat: renvoi("26-300"), relance: renvoi("26-260", "2026-11-05", true), rectifie: renvoi("26-201"), ancienJour: "2026-10-30" } });
    assert.deepEqual(toutes.map((m) => m.texte), ["Avis annulé", "Résultat publié", "Nouvel avis paru", "Repoussé · avant : 30 oct."]);
    for (const m of toutes) assert.ok(m.texte.length <= 28, m.texte);
  });
});

describe("le bandeau « ce qui a changé » d'un dossier", () => {
  const echeance = { jour: "2026-11-13", heure: "12:00" };

  test("rien quand rien n'est arrivé", () => {
    assert.deepEqual(lignesDeLEvolution(undefined, echeance), []);
    assert.deepEqual(lignesDeLEvolution({ ...RIEN, remplace: ["26-100"] }, echeance), []);
  });

  test("une date rectifiée : la date en vigueur, celle d'avant, et un lien vers l'avis rectificatif", () => {
    assert.deepEqual(lignesDeLEvolution({ ...RIEN, rectifie: renvoi("26-201"), ancienJour: "2026-10-30" }, echeance), [
      { cle: "rectifie", texte: "Date limite rectifiée : 13 novembre 2026 à 12:00, au lieu du 30 octobre 2026.", lien: { href: urlDeLAvis("26-201"), libelle: "Voir l'avis rectificatif", interne: false } },
    ]);
    // Sans heure sûre, le bandeau le dit.
    assert.equal(lignesDeLEvolution({ ...RIEN, rectifie: renvoi("26-201"), ancienJour: "2026-10-30" }, { jour: "2026-11-13", heure: null })[0].texte, "Date limite rectifiée : 13 novembre 2026, au lieu du 30 octobre 2026. L'heure exacte est sur l'avis.");
  });

  test("⚠️  la consultation republiée a son propre dossier, à jour : c'est là qu'on mène, pas au BOAMP", () => {
    assert.deepEqual(lignesDeLEvolution({ ...RIEN, rectifie: renvoi("26-201", "2026-10-20", true), ancienJour: "2026-10-30" }, echeance)[0].lien, { href: "/crm/marches/26-201", libelle: "Ouvrir la nouvelle version", interne: true });
  });

  test("un rectificatif sans date lisible : il est SIGNALÉ, sans rien affirmer de la date", () => {
    assert.equal(lignesDeLEvolution({ ...RIEN, rectifie: renvoi("26-201") }, echeance)[0].texte, "Avis rectifié le 9 octobre 2026 : vérifiez ce qui change.");
    assert.equal(lignesDeLEvolution({ ...RIEN, rectifie: renvoi("26-201"), ancienJour: "2026-10-30" }, { jour: null, heure: null })[0].texte, "Avis rectifié le 9 octobre 2026 : vérifiez ce qui change.");
  });

  test("annulé, attribué, rouvert — la plus grave d'abord", () => {
    const lignes = lignesDeLEvolution({ ...RIEN, relance: renvoi("26-260", "2026-11-05", true), resultat: renvoi("26-300", "2026-12-01"), annule: renvoi("26-250", "2026-10-10") }, echeance);
    assert.deepEqual(lignes.map((l) => [l.cle, l.texte, l.lien.libelle, l.lien.interne]), [
      ["annule", "Avis annulé le 10 octobre 2026.", "Voir l'avis d'annulation", false],
      ["resultat", "Résultat publié le 1 décembre 2026.", "Voir le résultat", false],
      ["relance", "Nouvel avis de cette consultation, paru le 5 novembre 2026 après la date limite : elle a pu être rouverte.", "Ouvrir ce nouvel avis", true],
    ]);
    assert.equal(lignes[2].lien.href, "/crm/marches/26-260");
  });

  test("le vrai chemin : une annonce, ses suites, son bandeau", () => {
    const annonce = lireAnnonce({ idweb: "26-100", objet: "Marché d'essai", nomacheteur: "Commune d'Essai", dateparution: "2026-10-01", datelimitereponse: "2026-10-30T12:00:00+00:00", famille: "FNS" })!;
    const rectifie = appliquerLesSuites(annonce, [{ id: "26-201", genre: "rectificatif", parution: "2026-10-09", cibles: ["26-100"], echeance: { jour: "2026-11-13", heure: "17:00" }, instant: "2026-11-13T17:00:00.000Z", republie: false, url: urlDeLAvis("26-201") }]);
    assert.deepEqual(lignesDeLEvolution(rectifie.evolution, { jour: rectifie.jourLimite, heure: rectifie.heureLimite }).map((l) => l.texte), ["Date limite rectifiée : 13 novembre 2026 à 17:00, au lieu du 30 octobre 2026."]);
    assert.deepEqual(marquesDeLAnnonce(rectifie), [{ texte: "Repoussé · avant : 30 oct.", ton: "attention" }]);
  });
});

/* ─────────────────────── Les questions posées au BOAMP ─────────────────────── */

const MENUISIER: ProfilMarches = { descripteurs: [222], departements: ["14"], types: [], siege: "14" };

describe("les questions posées au BOAMP pour les suites", () => {
  test("« qui désigne ces avis ? » — des numéros relus, et rien d'autre", () => {
    assert.equal(clauseDesSuites(["26-100", "26-101", "26-100"]), 'annonce_lie in ("26-100", "26-101")');
    assert.equal(clauseDesSuites(["26-100", '26-1") or (1=1', "", "x"]), 'annonce_lie in ("26-100")');
    assert.equal(clauseDesSuites([]), "");
    assert.equal(NUMEROS_PAR_QUESTION, 100);
  });

  test("les rectificatifs récents du métier et de la zone, pour repêcher un marché repoussé", () => {
    assert.equal(clauseDesRectificatifsDuProfil(MENUISIER, "2026-08-28"), `nature="RECTIFICATIF" and descripteur_code in ("222") and code_departement in ("14") and dateparution >= date'2026-08-28'`);
    assert.equal(JOURS_DE_REPECHAGE, 45);
  });

  test("⚠️  sans métier ni zone, on ne relit pas tous les rectificatifs de France ; une date mal écrite n'entre pas dans la question", () => {
    assert.equal(clauseDesRectificatifsDuProfil({ descripteurs: [], departements: [], types: [], siege: null }, "2026-08-28"), "");
    assert.equal(clauseDesRectificatifsDuProfil(MENUISIER, "2026-08-28' or 1=1 --"), "");
    assert.equal(clauseDesRectificatifsDuProfil(MENUISIER, "hier"), "");
  });

  test("le corps n'est demandé qu'en second, et par vingt : il pèse jusqu'à 80 000 caractères", () => {
    const sans = new URL(adresseDesSuites('annonce_lie in ("26-100")'));
    assert.equal(sans.searchParams.get("select"), "idweb,etat,nature,famille,annonce_lie,dateparution,datelimitereponse,url_avis");
    assert.equal(sans.searchParams.get("limit"), "100");
    assert.equal(sans.searchParams.get("offset"), "0");
    const avec = new URL(adresseDesSuites('idweb in ("26-201")', { corps: true }));
    assert.equal(avec.searchParams.get("select"), "idweb,etat,nature,famille,annonce_lie,dateparution,datelimitereponse,url_avis,donnees");
    assert.equal(avec.searchParams.get("limit"), "20");
    assert.equal(new URL(adresseDesSuites("x", { decalage: 100 })).searchParams.get("offset"), "100");
    assert.equal(new URL(adresseDesSuites("x", { decalage: -5 })).searchParams.get("offset"), "0");
  });

  test("relire des avis d'origine demande leur nature : un rectificatif de plus n'est pas un appel d'offres", () => {
    const u = new URL(adresseDesOrigines('idweb in ("26-90")'));
    assert.ok(u.searchParams.get("select")?.endsWith(",annonce_lie,nature"));
    assert.ok(!u.searchParams.get("select")?.includes("donnees"));
  });
});

/* ───────────────────── Le BOAMP, contre un double ───────────────────── */

const fetchDOrigine = globalThis.fetch;
let appels: URL[] = [];
let repondre: (url: URL) => Response | Promise<Response> = () => json({ total_count: 0, results: [] });
const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });
const rendre = (lignes: unknown[]) => json({ total_count: lignes.length, results: lignes });
const ou = (url: URL) => url.searchParams.get("where") ?? "";
const avecCorps = (url: URL) => (url.searchParams.get("select") ?? "").split(",").includes("donnees");
const demandes = () => appels.map((u) => `${ou(u)}${avecCorps(u) ? " +corps" : ""}`);

globalThis.fetch = (async (adresse: string | URL | Request) => {
  const url = new URL(String(adresse));
  appels.push(url);
  return repondre(url);
}) as typeof fetch;

beforeEach(() => {
  appels = [];
  oublierLesAnnonces();
  repondre = () => rendre([]);
});
after(() => {
  globalThis.fetch = fetchDOrigine;
});

const ligne = (n: number, suite: Record<string, unknown> = {}) => ({
  idweb: `26-${n}`,
  objet: `Marché d'essai n° ${n}`,
  nomacheteur: "Commune d'Essai",
  dateparution: "2026-10-01",
  datelimitereponse: "2026-10-30T12:00:00+00:00",
  code_departement: ["14"],
  descripteur_code: ["222"],
  type_marche: ["TRAVAUX"],
  famille: "FNS",
  etat: "INITIAL",
  nature: "APPEL_OFFRE",
  url_avis: `https://www.boamp.fr/pages/avis/?q=idweb:26-${n}`,
  ...suite,
});
const rectificatif = (n: number, cibles: string[], texte: string | null, suite: Record<string, unknown> = {}) => ({
  idweb: `26-${n}`,
  nature: "RECTIFICATIF",
  etat: "RECTIFICATIF",
  famille: "FNS",
  annonce_lie: cibles,
  dateparution: "2026-10-09",
  datelimitereponse: null,
  url_avis: `https://www.boamp.fr/pages/avis/?q=idweb:26-${n}`,
  ...(texte === null ? {} : { donnees: JSON.stringify({ FNSimple: { rectificatif: { infosRectif: texte } } }) }),
  ...suite,
});
const sansCorps = (l: Record<string, unknown>) => Object.fromEntries(Object.entries(l).filter(([cle]) => cle !== "donnees"));
const REPORT = "La date limite de remise des offres est reportée au 13/11/2026 à 12h00.";

describe("les suites, lues au BOAMP", () => {
  test("rien ne désigne ces avis : une seule question, aucun corps", async () => {
    assert.deepEqual([...(await suitesDe(["26-100", "26-101"])).entries()], []);
    assert.deepEqual(demandes(), ['annonce_lie in ("26-100", "26-101")']);
  });

  test("un rectificatif national : trouvé SANS son corps, puis relu avec — pour y lire une date", async () => {
    const r = rectificatif(201, ["26-100"], REPORT);
    repondre = (url) => (ou(url) === 'annonce_lie in ("26-100")' ? rendre([sansCorps(r)]) : ou(url) === 'idweb in ("26-201")' && avecCorps(url) ? rendre([r]) : rendre([]));
    const parAvis = await suitesDe(["26-100"]);
    assert.deepEqual(parAvis.get("26-100"), [
      { id: "26-201", genre: "rectificatif", parution: "2026-10-09", cibles: ["26-100"], echeance: { jour: "2026-11-13", heure: "12:00" }, instant: "2026-11-13T12:00:00.000Z", republie: false, url: urlDeLAvis("26-201") },
    ]);
    // La question, puis « qui désigne ce rectificatif ? » (un second rectificatif désigne parfois le premier), puis son corps.
    assert.deepEqual(demandes(), ['annonce_lie in ("26-100")', 'annonce_lie in ("26-201")', 'idweb in ("26-201") +corps']);
  });

  test("⚠️  le corps n'est demandé que pour les rectificatifs NATIONAUX : ni résultat, ni annulation, ni avis republié", async () => {
    const lignes = [
      { idweb: "26-300", nature: "ATTRIBUTION", etat: "INITIAL", annonce_lie: ["26-100"], dateparution: "2026-12-01" },
      { idweb: "26-250", nature: "ANNULATION", etat: "INITIAL", annonce_lie: ["26-100"], dateparution: "2026-10-10" },
      ligne(201, { famille: "JOUE", etat: "RECTIFICATIF", annonce_lie: ["26-100"], dateparution: "2026-10-09", datelimitereponse: "2026-11-13T11:00:00+00:00" }),
    ];
    repondre = (url) => (ou(url) === 'annonce_lie in ("26-100")' ? rendre(lignes) : rendre([]));
    const siennes = (await suitesDe(["26-100"])).get("26-100")!;
    assert.deepEqual(siennes.map((s) => [s.id, s.genre, s.republie, s.echeance?.jour ?? null]), [
      ["26-201", "rectificatif", true, "2026-11-13"],
      ["26-250", "annulation", false, null],
      ["26-300", "resultat", false, null],
    ]);
    assert.ok(!demandes().some((d) => d.endsWith("+corps")));
    // Seul l'avis republié est suivi plus loin : un nouvel avis peut le désigner à son tour.
    assert.deepEqual(demandes(), ['annonce_lie in ("26-100")', 'annonce_lie in ("26-201")']);
  });

  test("le rectificatif d'un rectificatif est rattaché à l'avis d'origine", async () => {
    const premier = rectificatif(201, ["26-100"], "Le lot 2 est supprimé.");
    const second = rectificatif(202, ["26-201"], REPORT, { dateparution: "2026-10-11" });
    repondre = (url) => {
      const q = ou(url);
      if (q === 'annonce_lie in ("26-100")') return rendre([sansCorps(premier)]);
      if (q === 'annonce_lie in ("26-201")') return rendre([sansCorps(second)]);
      if (avecCorps(url)) return rendre([premier, second]);
      return rendre([]);
    };
    const siennes = (await suitesDe(["26-100"])).get("26-100")!;
    assert.deepEqual(siennes.map((s) => [s.id, s.echeance?.jour ?? null]), [
      ["26-201", null],
      ["26-202", "2026-11-13"],
    ]);
    // Deux tours, pas trois : on ne suit pas une chaîne sans fin.
    assert.deepEqual(demandes(), ['annonce_lie in ("26-100")', 'annonce_lie in ("26-201")', 'idweb in ("26-201", "26-202") +corps']);
  });

  test("cent numéros par question : cent cinquante avis font deux questions", async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `26-${1000 + i}`);
    await suitesDe(ids);
    assert.equal(appels.length, 2);
    assert.equal((ou(appels[0]).match(/"/g) ?? []).length / 2, 100);
    assert.equal((ou(appels[1]).match(/"/g) ?? []).length / 2, 50);
  });

  test("des numéros mal formés ne partent pas ; sans numéro, aucun appel", async () => {
    await suitesDe(["26-100", "x' or 1=1", ""]);
    assert.deepEqual(demandes(), ['annonce_lie in ("26-100")']);
    appels = [];
    assert.equal((await suitesDe([])).size, 0);
    assert.equal(appels.length, 0);
    // ⚠️  Que des numéros mal formés : surtout pas une question SANS condition, qui rendrait tout le BOAMP.
    assert.equal((await suitesDe(["x' or 1=1", ""])).size, 0);
    assert.equal(appels.length, 0);
  });

  test("⚠️  le BOAMP ne répond pas : « je n'ai pas pu savoir » — pas « rien n'a changé »", async () => {
    repondre = () => json({}, 503);
    await assert.rejects(() => suitesDe(["26-100"]), BoampIndisponible);
    repondre = () => json({}, 429);
    await assert.rejects(
      () => suitesDe(["26-100"]),
      (err: unknown) => err instanceof BoampIndisponible && err.sature === true,
    );
  });

  test("⚠️  le corps ne revient pas : la suite reste, sans date — et la panne se dit", async () => {
    const r = rectificatif(201, ["26-100"], REPORT);
    repondre = (url) => (avecCorps(url) ? json({}, 503) : ou(url) === 'annonce_lie in ("26-100")' ? rendre([sansCorps(r)]) : rendre([]));
    await assert.rejects(() => suitesDe(["26-100"]), BoampIndisponible);
  });
});

describe("la mémoire des suites, partagée par les écrans", () => {
  const r = rectificatif(201, ["26-100"], REPORT);
  const portail = (url: URL) => (ou(url) === 'annonce_lie in ("26-100")' || ou(url) === 'annonce_lie in ("26-100", "26-101")' ? rendre([sansCorps(r)]) : avecCorps(url) ? rendre([r]) : rendre([]));

  test("ce qui a été lu il y a moins de vingt minutes n'est pas redemandé", async () => {
    repondre = portail;
    const une = await suitesGardees(["26-100"]);
    const apres = appels.length;
    const deux = await suitesGardees(["26-100"]);
    assert.equal(appels.length, apres);
    assert.deepEqual(deux.get("26-100"), une.get("26-100"));
    assert.equal(une.get("26-100")?.[0].echeance?.jour, "2026-11-13");
  });

  test("⚠️  au bout de vingt minutes, elle est relue : un rectificatif paru entre-temps doit se voir", async (t) => {
    repondre = portail;
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-10-12T08:00:00Z") });
    await suitesGardees(["26-100"]);
    const apres = appels.length;
    t.mock.timers.tick(19 * 60_000);
    await suitesGardees(["26-100"]);
    assert.equal(appels.length, apres, "dix-neuf minutes : encore en mémoire");
    t.mock.timers.tick(2 * 60_000);
    await suitesGardees(["26-100"]);
    assert.ok(appels.length > apres, "vingt et une minutes : redemandé");
  });

  test("⚠️  « rien ne lui fait suite » se retient aussi : un avis sans suite n'est pas redemandé à chaque écran", async () => {
    assert.equal((await suitesGardees(["26-500"])).size, 0);
    assert.equal(appels.length, 1);
    assert.equal((await suitesGardees(["26-500"])).size, 0);
    assert.equal(appels.length, 1);
  });

  test("seuls les avis qu'on ne connaît pas sont demandés", async () => {
    repondre = portail;
    await suitesGardees(["26-100"]);
    appels = [];
    const tous = await suitesGardees(["26-100", "26-700", "26-700"]);
    assert.deepEqual(demandes(), ['annonce_lie in ("26-700")']);
    assert.deepEqual([...tous.keys()], ["26-100"]);
  });

  test("⚠️  une panne ne se retient pas : l'écran suivant redemande", async () => {
    repondre = () => json({}, 503);
    await assert.rejects(() => suitesGardees(["26-100"]), BoampIndisponible);
    repondre = portail;
    assert.equal((await suitesGardees(["26-100"])).get("26-100")?.length, 1);
  });

  test("la veille de fond, elle, ne s'y fie pas : `suitesDe` relit toujours", async () => {
    repondre = portail;
    await suitesGardees(["26-100"]);
    appels = [];
    await suitesDe(["26-100"]);
    assert.ok(appels.length > 0);
  });
});

describe("la liste du profil, telle que les suites la laissent", () => {
  const LE_12 = new Date("2026-10-12T08:00:00Z");
  const estLaListe = (url: URL) => ou(url).startsWith("datelimitereponse > now()");
  const estLeRepechage = (url: URL) => ou(url).startsWith('nature="RECTIFICATIF"');

  test("les dates en vigueur, l'avis annulé retiré, le marché repoussé REPÊCHÉ", async () => {
    const report = rectificatif(201, ["26-100"], REPORT);
    const annulation = { idweb: "26-250", nature: "ANNULATION", etat: "INITIAL", annonce_lie: ["26-101"], dateparution: "2026-10-10" };
    // Clos le 8 d'après sa propre ligne — mais un rectificatif du 9 le repousse au 22.
    const repousse = rectificatif(290, ["26-90"], "La date limite de remise des offres est reportée au 22/10/2026 à 12h00.");
    repondre = (url) => {
      const q = ou(url);
      if (estLaListe(url)) return rendre([ligne(100), ligne(101), ligne(102)]);
      if (estLeRepechage(url)) return rendre([sansCorps(repousse)]);
      if (q === 'idweb in ("26-90")') return rendre([ligne(90, { datelimitereponse: "2026-10-08T12:00:00+00:00" })]);
      if (q.startsWith("annonce_lie in (") && q.includes('"26-100"')) return rendre([sansCorps(report), annulation, sansCorps(repousse)]);
      if (avecCorps(url)) return rendre([report, repousse]);
      return rendre([]);
    };
    const lot = await annoncesSuivies(MENUISIER, LE_12);
    assert.equal(lot.suitesLues, true);
    assert.deepEqual(lot.annonces.map((a) => [a.id, a.jourLimite, a.evolution?.ancienJour ?? null]), [
      ["26-100", "2026-11-13", "2026-10-30"],
      ["26-102", "2026-10-30", null],
      ["26-90", "2026-10-22", "2026-10-08"],
    ]);
    // Ce que le portail s'est vu demander : la liste, les rectificatifs du métier depuis 45 jours, l'avis repoussé, les suites, leurs corps.
    assert.equal(demandes().find((d) => d.startsWith('nature="RECTIFICATIF"')), `nature="RECTIFICATIF" and descripteur_code in ("222") and code_departement in ("14") and dateparution >= date'2026-08-28'`);
    assert.ok(demandes().includes('idweb in ("26-90")'));
    assert.ok(demandes().some((d) => d.startsWith("annonce_lie in (") && d.includes('"26-90"')));
  });

  test("⚠️  une ligne repêchée qui n'est pas un appel d'offres — ou qui est annulée — n'entre pas dans la liste", async () => {
    const repousse = rectificatif(290, ["26-90", "26-91"], null);
    repondre = (url) => {
      if (estLaListe(url)) return rendre([ligne(100)]);
      if (estLeRepechage(url)) return rendre([repousse]);
      if (ou(url) === 'idweb in ("26-90", "26-91")') return rendre([ligne(90, { nature: "RECTIFICATIF" }), ligne(91, { etat: "ANNULATION" })]);
      return rendre([]);
    };
    assert.deepEqual((await annoncesSuivies(MENUISIER, LE_12)).annonces.map((a) => a.id), ["26-100"]);
  });

  test("ce qui est déjà dans la liste n'est pas relu pour être repêché", async () => {
    const dejaLa = rectificatif(201, ["26-100"], null);
    repondre = (url) => (estLaListe(url) ? rendre([ligne(100)]) : estLeRepechage(url) ? rendre([dejaLa]) : rendre([]));
    await annoncesSuivies(MENUISIER, LE_12);
    assert.ok(!demandes().some((d) => d.startsWith("idweb in (") && !d.endsWith("+corps")));
  });

  test("gardée vingt minutes comme la liste : une seconde lecture ne demande rien", async () => {
    repondre = (url) => (estLaListe(url) ? rendre([ligne(100)]) : rendre([]));
    const une = await annoncesSuivies(MENUISIER, LE_12);
    const apres = appels.length;
    assert.equal(await annoncesSuivies(MENUISIER, LE_12), une);
    assert.equal(appels.length, apres);
  });

  test("deux écrans demandent la même liste en même temps : une seule lecture", async () => {
    repondre = (url) => (estLaListe(url) ? rendre([ligne(100)]) : rendre([]));
    const [a, b] = await Promise.all([annoncesSuivies(MENUISIER, LE_12), annoncesSuivies(MENUISIER, LE_12)]);
    assert.equal(a, b);
    assert.equal(appels.filter(estLaListe).length, 1);
  });

  test("⚠️  les suites ne se lisent pas : la liste est rendue SANS ses corrections, et le dit", async () => {
    repondre = (url) => (estLaListe(url) ? rendre([ligne(100), ligne(101)]) : json({}, 503));
    const lot = await annoncesSuivies(MENUISIER, LE_12);
    assert.equal(lot.suitesLues, false);
    assert.deepEqual(lot.annonces.map((a) => [a.id, a.jourLimite, a.evolution]), [
      ["26-100", "2026-10-30", undefined],
      ["26-101", "2026-10-30", undefined],
    ]);
  });

  test("⚠️  la liste elle-même ne se lit pas : la panne remonte — une liste vide dirait « aucun marché »", async () => {
    repondre = () => json({}, 503);
    await assert.rejects(() => annoncesSuivies(MENUISIER, LE_12), BoampIndisponible);
  });

  test("la liste remplit la mémoire des suites : ouvrir un dossier, ou « Suivre », ne redemande rien", async () => {
    const report = rectificatif(201, ["26-100"], REPORT);
    repondre = (url) => (estLaListe(url) ? rendre([ligne(100), ligne(101)]) : ou(url).startsWith("annonce_lie in (") && ou(url).includes('"26-100"') ? rendre([sansCorps(report)]) : avecCorps(url) ? rendre([report]) : rendre([]));
    await annoncesSuivies(MENUISIER, LE_12);
    appels = [];
    assert.equal((await suitesGardees(["26-100"])).get("26-100")?.[0].id, "26-201");
    assert.equal((await suitesGardees(["26-101"])).size, 0);
    assert.equal(appels.length, 0);
  });

  test("une consultation republiée : la dernière version seule, qui porte le numéro de l'ancienne", async () => {
    const nouvelle = ligne(201, { famille: "JOUE", dateparution: "2026-10-09", datelimitereponse: "2026-11-13T11:00:00+00:00", annonce_lie: ["26-100"] });
    repondre = (url) => (estLaListe(url) ? rendre([nouvelle, ligne(100, { famille: "JOUE" })]) : ou(url).startsWith("annonce_lie in (") && ou(url).includes('"26-100"') ? rendre([nouvelle]) : rendre([]));
    const lot = await annoncesSuivies(MENUISIER, LE_12);
    assert.deepEqual(lot.annonces.map((a) => a.id), ["26-201"]);
    assert.deepEqual(lot.annonces[0].evolution?.remplace, ["26-100"]);
    assert.equal(lot.annonces[0].evolution?.ancienJour, "2026-10-30");
  });
});

describe("des annonces nommées — suivies, écartées —, avec ce qui leur est arrivé", () => {
  test("les dates en vigueur ; un avis annulé y RESTE, marqué : c'est ici qu'on le retrouve", async () => {
    const report = rectificatif(201, ["26-100"], REPORT);
    const annulation = { idweb: "26-250", nature: "ANNULATION", etat: "INITIAL", annonce_lie: ["26-101"], dateparution: "2026-10-10" };
    repondre = (url) => {
      const q = ou(url);
      if (q === 'idweb in ("26-100", "26-101")') return rendre([ligne(100), ligne(101)]);
      if (q === 'annonce_lie in ("26-100", "26-101")') return rendre([sansCorps(report), annulation]);
      if (avecCorps(url)) return rendre([report]);
      return rendre([]);
    };
    const { annonces, suitesLues } = await annoncesNommeesSuivies(["26-100", "26-101"]);
    assert.equal(suitesLues, true);
    assert.deepEqual(annonces.map((a) => [a.id, a.jourLimite, a.evolution?.annule?.id ?? null]), [
      ["26-100", "2026-11-13", null],
      ["26-101", "2026-10-30", "26-250"],
    ]);
  });

  test("⚠️  les suites ne se lisent pas : les annonces sont rendues telles quelles, et le disent", async () => {
    repondre = (url) => (ou(url) === 'idweb in ("26-100")' ? rendre([ligne(100)]) : json({}, 503));
    const { annonces, suitesLues } = await annoncesNommeesSuivies(["26-100"]);
    assert.equal(suitesLues, false);
    assert.equal(annonces[0].evolution, undefined);
  });

  test("aucune annonce : aucun appel", async () => {
    assert.deepEqual(await annoncesNommeesSuivies([]), { annonces: [], suitesLues: true });
    assert.equal(appels.length, 0);
  });
});

/* ───────────────────────── Les routes ───────────────────────── */

describe("les routes de la veille", () => {
  const liste = sansCommentaires(source("src/app/api/crm/marches/route.ts"));
  const pastille = sansCommentaires(source("src/app/api/crm/marches/nouveautes/route.ts"));
  const dossier = sansCommentaires(source("src/app/api/crm/marches/avis/[id]/route.ts"));
  const suivis = sansCommentaires(source("src/app/api/crm/marches/suivis/route.ts"));

  test("⚠️  la pastille : la garde des marchés, PUIS l'ouverture de la veille — sinon « introuvable »", () => {
    dansLOrdre(pastille, "gardeDesMarches()", "veilleOuverteA(tenantId)", "lireVus(");
    assert.match(pastille, /if \(!veilleOuverteA\(tenantId\)\) return NextResponse\.json\(\{ error: "introuvable" \}, \{ status: 404 \}\);/);
    assert.deepEqual([...pastille.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["GET"]);
  });

  test("⚠️  elle COMPTE et ne retient rien : afficher un menu n'est pas avoir lu les annonces", () => {
    assert.ok(!pastille.includes("marquerVus"));
    assert.deepEqual([...pastille.matchAll(/NextResponse\.json\((\{[^}]*\})/g)].map((m) => m[1]).filter((r) => !r.includes("error")), ["{ nouveaux: 0, bouges }", "{ nouveaux: nouveauxPour(montrees, vus.vues, suivis).length, bouges }"]);
    // Les mêmes annonces que la liste : ce que l'équipe a écarté n'en est pas.
    assert.match(pastille, /const montrees = lot\.annonces\.filter\(\(a\) => decisionDe\(a, suivis\)\?\.etat !== "ecartee"\);/);
    assert.match(liste, /annonces = lot\.annonces\.filter\(\(a\) => decisionDe\(a, suivis\)\?\.etat !== "ecartee"\)/);
  });

  test("⚠️  jamais de 429 sur ces deux routes : le menu et la page les appellent à chaque ouverture", () => {
    for (const code of [liste, pastille]) assert.ok(!/rateLimit|limiter\(|status: 429/.test(code));
  });

  test("⚠️  la liste n'est corrigée, et la personne suivie, que là où la veille est ouverte", () => {
    assert.match(liste, /const veille = veilleOuverteA\(tenantId\);/);
    assert.match(liste, /const lot = veille \? await annoncesSuivies\(profil, maintenant\) : \{ \.\.\.\(await annoncesDuProfil\(profil\)\), suitesLues: true \};/);
    assert.match(liste, /const lues = veille \? await annoncesNommeesSuivies\(ids\) : \{ annonces: await annoncesNommees\(ids\), suitesLues: true \};/);
    assert.match(liste, /if \(veille\) \{\s*try \{\s*const vus = await lireVus\(tenantId, userId\);/);
  });

  test("⚠️  c'est la liste « pour vous » qui remet la pastille à zéro — et elle seule", () => {
    assert.match(liste, /if \(vue === "pour-vous" && profilExploitable\(profil\)\) \{\s*nouveaux = nouveauxPour\(annonces, vus\.vues, suivis\);\s*await marquerVus\(tenantId, userId, numerosMontres\(annonces\), vus\.vues\);/);
    assert.equal((liste.match(/marquerVus\(/g) ?? []).length, 1);
    // Ce qui a bougé est calculé AVANT de noter la visite : après, il n'y aurait plus rien à dire.
    dansLOrdre(liste, "bougesDepuis(suivis, vus.vuLe, maintenant)", "await marquerVus(");
    assert.match(liste, /premiere = vus\.vuLe === null;/);
  });

  test("⚠️  une base qui ne répond pas ne prive pas de la liste", () => {
    const bloc = liste.slice(liste.indexOf("if (veille) {"), liste.indexOf("return NextResponse.json({"));
    assert.match(bloc, /\} catch \(err\) \{\s*console\.error\(/);
    assert.match(bloc, /await annoncesNommees\(inconnus\)\.catch\(\(\) => \[\]\)/);
  });

  test("le dossier lit la mémoire des écrans, et dit si les rectificatifs n'ont pas pu être lus", () => {
    assert.match(dossier, /annonce = appliquerLesSuites\(annonce, \(await suitesGardees\(\[id\]\)\)\.get\(id\) \?\? \[\]\);/);
    assert.match(dossier, /if \(!\(err instanceof BoampIndisponible\)\) throw err;\s*suitesLues = false;/);
    assert.match(dossier, /const dossier = rectifiee && annonce\.jourLimite \? \{ \.\.\.lu, echeance: \{ jour: annonce\.jourLimite, heure: annonce\.heureLimite \} \} : lu;/);
    // Les étapes proposées sont datées d'après la date EN VIGUEUR.
    assert.match(dossier, /etapes: etapesDeReponse\(\{ dossier, annonce, aujourdHui: jourDeParis\(new Date\(\)\) \}\),/);
  });

  test("« Suivre » retient ce qui était déjà paru — sans jamais attendre le BOAMP plus de trois secondes", () => {
    assert.match(suivis, /if \(etat === "suivie" && veilleOuverteA\(tenantId\)\) \{/);
    assert.match(suivis, /const DELAI_DES_SUITES_MS = 3_000;/);
    assert.match(suivis, /Promise\.race\(\[\s*suitesGardees\(\[annonce\]\)\.then\(\(parAvis\) => parAvis\.get\(annonce\) \?\? \[\]\),\s*new Promise<null>\(\(fini\) => setTimeout\(\(\) => fini\(null\), DELAI_DES_SUITES_MS\)\),\s*\]\)\.catch\(\(\) => null\);/);
    assert.match(suivis, /if \(lues\) suites = suitesDejaLa\(lues, limite\);/);
    dansLOrdre(suivis, "gardeDesMarches()", "veilleOuverteA(tenantId)", "await decider(");
  });

  test("une affaire dit ce qui est arrivé à son avis", () => {
    assert.match(suivis, /return NextResponse\.json\(\{ annonce: suivi\?\.annonce \?\? null, limite: suivi\?\.limite \?\? null, bouge: suivi\?\.bouge \?\? null \}\);/);
  });
});

/* ───────────────────────── La base ───────────────────────── */

describe("la base de la veille", () => {
  const migration = source("migrations/076_marches_veille.up.sql");
  const depot = sansCommentaires(source("src/lib/marches/suivis.ts"));

  test("ce qu'une personne a vu : des numéros d'avis et une date — ni objet, ni acheteur, ni texte", () => {
    const table = migration.slice(migration.indexOf("CREATE TABLE IF NOT EXISTS marches_vus"), migration.indexOf("ALTER TABLE marches_vus ENABLE"));
    assert.deepEqual([...table.matchAll(/^ {2}(\w+)\s+(?:uuid|text\[\]|timestamptz)/gm)].map((m) => m[1]), ["tenant_id", "user_id", "vues", "vu_le"]);
    assert.match(table, /CHECK \(cardinality\(vues\) <= 600\)/);
  });

  test("⚠️  cloisonnée : la politique est forcée, la ligne ne peut pas être celle de la personne d'une autre entreprise", () => {
    assert.match(migration, /ALTER TABLE marches_vus ENABLE ROW LEVEL SECURITY;\nALTER TABLE marches_vus FORCE ROW LEVEL SECURITY;/);
    assert.match(migration, /CREATE POLICY tenant_isolation ON marches_vus\n\s+USING \(tenant_id = app_current_tenant\(\)\)\n\s+WITH CHECK \(tenant_id = app_current_tenant\(\)\);/);
    assert.match(migration, /FOREIGN KEY \(user_id, tenant_id\) REFERENCES users\(id, tenant_id\) ON DELETE CASCADE/);
    assert.match(migration, /tenant_id\s+uuid NOT NULL REFERENCES tenants\(id\) ON DELETE CASCADE/);
  });

  test("⚠️  le rôle d'exploitation ne sait pas quels avis une personne a regardés", () => {
    assert.match(migration, /REVOKE ALL ON marches_vus FROM nodeos_admin;\nGRANT SELECT \(tenant_id, vu_le\) ON marches_vus TO nodeos_admin;/);
    assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON marches_vus TO nodeos_app;/);
    assert.ok(!/GRANT[^;]*DELETE[^;]*marches_vus/.test(migration));
  });

  test("sur un avis suivi : les suites déjà traitées, et ce qui a bougé — un motif ne va pas sans sa date", () => {
    assert.match(migration, /ADD COLUMN IF NOT EXISTS suites {3}text\[\] NOT NULL DEFAULT '\{\}',/);
    assert.match(migration, /CHECK \(cardinality\(suites\) <= 60\)/);
    assert.match(migration, /CHECK \(\(motif IS NULL\) = \(bouge_le IS NULL\)\)/);
    assert.match(depot, /const SUITES_GARDEES = 60;/);
  });

  test("le retour arrière défait tout, dans l'ordre", () => {
    const retour = source("migrations/076_marches_veille.down.sql");
    assert.match(retour, /DROP TABLE IF EXISTS marches_vus;/);
    for (const nom of ["marches_suivis_bouge", "marches_suivis_motif", "marches_suivis_suites"]) assert.match(retour, new RegExp(`DROP CONSTRAINT IF EXISTS ${nom}`));
    for (const colonne of ["motif", "bouge_le", "suites"]) assert.match(retour, new RegExp(`DROP COLUMN IF EXISTS ${colonne}`));
    dansLOrdre(retour, "DROP CONSTRAINT", "DROP COLUMN");
  });

  test("⚠️  toute lecture et toute écriture passent par l'entreprise de la personne", () => {
    for (const fonction of ["lireVus", "marquerVus", "suivisAVeiller", "noterLesSuites"]) {
      const corps = depot.slice(depot.indexOf(`export async function ${fonction}(`));
      assert.match(corps.slice(0, corps.indexOf("\n}\n")), /withTenant\(tenantId,/, fonction);
    }
    assert.match(depot, /WHERE marches_vus\.tenant_id = EXCLUDED\.tenant_id/);
    assert.match(depot, /FROM marches_vus WHERE tenant_id = \$1 AND user_id = \$2/);
    // La seule lecture en travers : quelles entreprises suivent un marché — une colonne, aucun numéro d'avis.
    assert.equal((depot.match(/withAdminRead\(/g) ?? []).length, 1);
    assert.match(depot, /SELECT DISTINCT tenant_id FROM marches_suivis WHERE etat = 'suivie'/);
  });

  test("⚠️  la veille ne ranime pas un avis écarté entre-temps, et un second « Suivre » n'oublie pas ce qu'elle a retenu", () => {
    assert.match(depot, /WHERE tenant_id = \$1 AND annonce = \$2 AND etat = 'suivie'`/);
    assert.match(depot, /suites = CASE WHEN cardinality\(EXCLUDED\.suites\) > 0 THEN EXCLUDED\.suites ELSE marches_suivis\.suites END/);
    assert.match(depot, /bouge_le = CASE WHEN \$5::text IS NULL THEN bouge_le ELSE now\(\) END,\s*motif = COALESCE\(\$5, motif\)/);
  });

  test("on ne veille plus un marché clos depuis quatre mois, ni un avis sans affaire", () => {
    assert.match(depot, /export const JOURS_DE_VEILLE = 120;/);
    assert.match(depot, /WHERE tenant_id = \$1 AND etat = 'suivie' AND affaire IS NOT NULL\s+AND COALESCE\(limite, le\) > now\(\) - make_interval\(days => \$2\)/);
  });

  test("⚠️  ce qu'une personne a vu se purge treize mois après sa dernière visite — et la politique de confidentialité le dit", () => {
    const purge = source("../ops/purger-donnees-perimees.sh");
    // Dans la boucle de purge — qui se poursuit depuis par les fiches de l'assistant (079).
    assert.match(purge, /^for couple in [^\n]+\n(?:\s+"[^"\n]+" \\\n)*\s+"marches_vus:vu_le < now\(\) - interval '\$MARCHES_MOIS months':dont la personne n'est plus venue depuis \$MARCHES_MOIS mois" \\\n(?:\s+"[^"\n]+" \\\n)*\s+"[^"\n]+"; do$/m);
    assert.match(purge, /MARCHES_MOIS="\$\{MARCHES_MOIS:-13\}"/);
    const politique = source("src/app/(legal)/politique-confidentialite/page.tsx");
    assert.match(politique, /"Si vous ouvrez les marchés publics du CRM : la date de votre dernière visite et les numéros des avis qui vous ont été affichés — des numéros d'avis publics, pas leur contenu",/);
    assert.match(politique, /"13 mois après votre dernière visite, ou la fin du compte",/);
    // Chaque durée est adossée à un mécanisme, nommé en tête de la page.
    assert.match(politique, /marchés publics déjà vus, 13 mois sans visite →\n \*\s+`MARCHES_MOIS` \(ops\/purger-donnees-perimees\.sh\),\n \*\s+sur `marches_vus\.vu_le` \(migration 076\)/);
  });
});

/* ───────────────────────── Les écrans ───────────────────────── */

describe("les écrans de la veille", () => {
  const menu = sansCommentaires(source("src/components/crm/sidebar.tsx"));
  const crochet = sansCommentaires(source("src/lib/marches/use-nouveautes.ts"));
  const liste = sansCommentaires(source("src/components/crm/marches/marches-publics.tsx"));

  test("⚠️  la pastille n'est demandée que si l'entrée du menu existe — et une seule fois pour la colonne et le tiroir", () => {
    assert.match(menu, /const nouveautes = pastilleDuMenu\(useNouveautesDesMarches\(veille && marches && !retires\.has\("crm\/affaires"\)\)\);/);
    assert.equal((menu.match(/useNouveautesDesMarches\(/g) ?? []).length, 1);
    assert.equal((menu.match(/nouveautes=\{nouveautes\}/g) ?? []).length, 2);
    assert.match(sansCommentaires(source("src/app/crm/layout.tsx")), /veille=\{session \? veilleOuverteA\(session\.tenantId\) : false\}/);
  });

  test("le nombre se voit, la phrase se lit ; au-delà de 99, « 99+ »", () => {
    assert.match(menu, /\{pastille\.nombre > 99 \? "99\+" : pastille\.nombre\}/);
    assert.match(menu, /<span className="sr-only">\{` — \$\{pastille\.dit\}`\}<\/span>/);
    assert.match(menu, /aria-hidden="true"\s+title=\{pastille\.dit\}/);
  });

  test("sur un téléphone, l'entrée est dans le tiroir : un point sur les deux boutons qui l'ouvrent", () => {
    assert.match(menu, /aria-label=\{nouveautes \? `Ouvrir le menu — \$\{nouveautes\.dit\}` : "Ouvrir le menu"\}/);
    assert.match(menu, /pointSurMenu=\{nouveautes\?\.dit\}/);
    const barre = sansCommentaires(source("src/components/ui/barre-mobile.tsx"));
    assert.match(barre, /\{pointSurMenu \? <span aria-hidden="true" className="[^"]*rounded-full bg-accent[^"]*" \/> : null\}/);
    assert.match(barre, /\{pointSurMenu \? <span className="sr-only">\{` — \$\{pointSurMenu\}`\}<\/span> : null\}/);
  });

  test("⚠️  un onglet caché ne demande rien ; une relecture de routine en panne garde la dernière valeur, pas celle d'après une visite", () => {
    assert.match(crochet, /const PERIODE_MS = 20 \* 60_000;/);
    assert.match(crochet, /if \(document\.visibilityState === "visible" && Date\.now\(\) - luLe\.current >= PERIODE_MS - 5_000\) void lire\(true\);/);
    assert.match(crochet, /const surVus = \(\) => void lire\(false\);/);
    assert.match(crochet, /if \(lu\) setConnu\(lu\);\s*else if \(!garderSiPanne\) setConnu\(null\);/);
    assert.match(crochet, /if \(!actif\) return;/);
    assert.match(crochet, /return actif \? connu : null;/);
    // Ce qui est posé est retiré.
    for (const pose of ["window.clearInterval(horloge)", "window.removeEventListener(MARCHES_VUS, surVus)", 'document.removeEventListener("visibilitychange", deRoutine)']) assert.ok(crochet.includes(pose), pose);
  });

  test("⚠️  la liste retient ce qui était nouveau le temps de la visite — même d'une réponse arrivée trop tard pour être affichée", () => {
    dansLOrdre(liste, "if (reponse.ok) retenir(corps as unknown as DonneesDesMarches);", "if (moi !== tour.current) return;");
    assert.match(liste, /if \(!d\.veille\) return;/);
    assert.match(liste, /if \(!d\.premiere && \(d\.nouveaux \?\? \[\]\)\.length > 0\) setNouveaux\(\(deja\) => new Set\(\[\.\.\.deja, \.\.\.\(d\.nouveaux \?\? \[\]\)\]\)\);/);
    assert.match(liste, /if \(d\.vue === "pour-vous"\) signalerMarchesVus\(\);/);
  });

  test("les nouveaux passent devant, dans l'ordre d'arrivée seulement ; rien n'est marqué quand tout le serait", () => {
    assert.match(liste, /const estNouveau = \(a: AnnonceAffichee\): boolean => vue === "pour-vous" && Boolean\(nouveaux\?\.has\(a\.id\)\);/);
    assert.match(liste, /const groupes = nbNouveaux > 0 && nbNouveaux < visibles\.length && ordre === "pertinence";/);
    assert.match(liste, /hint=\{nbNouveaux > 0 \? `dont \$\{nbNouveaux\} nouveau\$\{nbNouveaux > 1 \? "x" : ""\}` : undefined\}/);
  });

  test("les cartes et le dossier disent ce que les suites ont changé ; la fiche d'une affaire aussi", () => {
    assert.match(sansCommentaires(source("src/components/crm/marches/annonce-carte.tsx")), /\{marquesDeLAnnonce\(annonce\)\.map\(\(m\) => \(/);
    const dossier = sansCommentaires(source("src/components/crm/marches/dossier-du-marche.tsx"));
    assert.match(dossier, /const changements = lignesDeLEvolution\(a\.evolution, \{ jour, heure \}\);/);
    assert.match(dossier, /recalage=\{suivie && Boolean\(etat\.d\.veille\) && changements\.some\(\(l\) => l\.cle === "rectifie"\)\}/);
    assert.match(sansCommentaires(source("src/components/crm/fiche.tsx")), /bouge: bougeEnClair\(corps\.bouge\)/);
  });

  test("⚠️  si les rectificatifs n'ont pas pu être lus, la liste et le dossier le DISENT", () => {
    assert.match(liste, /\{d\.veille && d\.suitesLues === false && !quiGagne \? \(/);
    assert.match(sansCommentaires(source("src/components/crm/marches/dossier-du-marche.tsx")), /\{etat\.d\.veille && etat\.d\.suitesLues === false \? \(/);
  });

  test("⚠️  le référentiel du BOAMP (30 Ko) ne monte pas sur toutes les pages du CRM : ni le menu ni la fiche ne l'atteignent, même de loin", () => {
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
    const importes = new Map<string, string[]>();
    for (const f of tous) for (const motif of IMPORTS) for (const m of code.get(f)!.matchAll(motif)) importes.set(f, [...(importes.get(f) ?? []), ...(resoudre(f, m[1]) ? [resoudre(f, m[1])!] : [])]);
    const atteint = (depart: string): Set<string> => {
      const vus = new Set([depart]);
      const file = [depart];
      while (file.length > 0) for (const suivant of importes.get(file.shift()!) ?? []) if (!vus.has(suivant)) file.push((vus.add(suivant), suivant));
      return vus;
    };
    const REFERENTIEL = path.join(src, "lib/marches/referentiel.ts");
    assert.ok(code.has(REFERENTIEL) && code.get(REFERENTIEL)!.length > 15_000);
    // L'écran des marchés, lui, le charge : c'est bien là qu'il sert — et la preuve que la recherche le trouve.
    assert.ok(atteint(path.join(src, "components/crm/marches/marches-publics.tsx")).has(REFERENTIEL));
    for (const ecran of ["components/crm/sidebar.tsx", "components/crm/fiche.tsx", "components/ui/barre-mobile.tsx", "lib/marches/use-nouveautes.ts", "lib/marches/pastille.ts"]) {
      assert.ok(!atteint(path.join(src, ecran)).has(REFERENTIEL), `${ecran} embarque le référentiel`);
    }
    // Le module de la pastille n'importe RIEN : c'est ce qui le garde léger.
    assert.ok(!/^\s*import /m.test(code.get(path.join(src, "lib/marches/pastille.ts"))!));
  });
});

describe("une annonce porte les numéros qu'elle désigne", () => {
  test("ils sont demandés avec la liste", () => {
    const annonce: Annonce = lireAnnonce(ligne(201, { annonce_lie: ["26-100"] }))!;
    assert.deepEqual(annonce.precedents, ["26-100"]);
    const dateeParLeBilan: Suite = { id: "26-300", genre: "resultat", parution: "2026-12-01", cibles: ["26-201"], echeance: null, instant: null, republie: false, url: urlDeLAvis("26-300") };
    assert.deepEqual(appliquerLesSuites(annonce, [dateeParLeBilan]).evolution?.remplace, ["26-100"]);
    assert.match(source("src/lib/marches/annonce.ts"), /"url_avis",\n\s+\/\/[^\n]*\n\s+"annonce_lie",\n\] as const;/);
  });
});
