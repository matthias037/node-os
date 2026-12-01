import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  FENETRE_EN_LIGNE_MS,
  dureeEnHeures,
  lireEnDirect,
  noterActiviteCad,
  noterPageSite,
  noterPouls,
  nouvelEtat,
  poulsDeLOnglet,
} from "@/lib/admin/presence";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const T0 = Date.parse("2026-10-29T09:00:00Z");
const pouls = (empreinte: string, entreprise: string, maintenant: number, actif = true, jour = "2026-10-29") => ({
  empreinte,
  entreprise,
  actif,
  maintenant,
  jour,
});

describe("le temps passé : une minute par personne et par minute", () => {
  test("deux onglets de la même personne ne comptent pas double", () => {
    const etat = nouvelEtat();
    assert.equal(noterPouls(etat, pouls("a", "t1", T0)).minutes, 1);
    // Second onglet, même minute : rien de plus.
    assert.equal(noterPouls(etat, pouls("a", "t1", T0 + 5_000)).minutes, 0);
    // La minute suivante compte.
    assert.equal(noterPouls(etat, pouls("a", "t1", T0 + 60_000)).minutes, 1);
  });

  test("un onglet ouvert sans geste ne crédite rien, mais reste « en ligne »", () => {
    const etat = nouvelEtat();
    assert.equal(noterPouls(etat, pouls("a", "t1", T0, false)).minutes, 0);
    assert.equal(lireEnDirect(etat, T0 + 1_000, T0).personnes, 1);
  });

  test("les personnes du jour se comptent une fois, et le compte repart à minuit", () => {
    const etat = nouvelEtat();
    assert.equal(noterPouls(etat, pouls("a", "t1", T0)).personnes, 1);
    assert.equal(noterPouls(etat, pouls("a", "t1", T0 + 60_000)).personnes, null);
    assert.equal(noterPouls(etat, pouls("b", "t1", T0 + 60_000)).personnes, 2);
    assert.equal(noterPouls(etat, pouls("c", "t2", T0 + 60_000)).personnes, 1);
    assert.equal(noterPouls(etat, pouls("a", "t1", T0 + 86_400_000, true, "2026-10-30")).personnes, 1);
  });
});

describe("en direct", () => {
  test("une personne disparaît deux minutes après son dernier pouls", () => {
    const etat = nouvelEtat();
    noterPouls(etat, pouls("a", "t1", T0));
    noterPouls(etat, pouls("b", "t2", T0));
    noterPouls(etat, pouls("c", "t2", T0 + 90_000));
    const d = lireEnDirect(etat, T0 + 100_000, T0);
    assert.equal(d.personnes, 3);
    assert.equal(d.entreprises, 2);
    const plusTard = lireEnDirect(etat, T0 + FENETRE_EN_LIGNE_MS + 1_000, T0);
    assert.equal(plusTard.personnes, 1);
    assert.equal(plusTard.entreprises, 1);
  });

  test("le site public : des horodates, rien qui distingue un visiteur", () => {
    const etat = nouvelEtat();
    noterPageSite(etat, T0, true);
    noterPageSite(etat, T0 + 60_000, false);
    noterPageSite(etat, T0 + 10 * 60_000, true);
    const d = lireEnDirect(etat, T0 + 11 * 60_000, T0);
    assert.equal(d.pagesSite5min, 1);
    assert.equal(d.visitesSite60min, 2);
    assert.equal(lireEnDirect(etat, T0 + 2 * 3_600_000, T0).visitesSite60min, 0);
  });
});

describe("NØDE OS et NØDE CAD ne se mélangent pas", () => {
  test("un compte NØDE CAD ne compte ni parmi les personnes ni parmi les entreprises de NØDE OS", () => {
    const etat = nouvelEtat();
    noterPouls(etat, pouls("a", "t1", T0));
    noterActiviteCad(etat, "cad-1", T0);
    noterActiviteCad(etat, "cad-1", T0 + 30_000);
    noterActiviteCad(etat, "cad-2", T0 + 60_000);
    const d = lireEnDirect(etat, T0 + 90_000, T0);
    assert.equal(d.personnes, 1);
    assert.equal(d.entreprises, 1);
    assert.equal(d.comptesCad5min, 2);
    // Cinq minutes sans appel : le compte n'est plus « en ce moment ».
    assert.equal(lireEnDirect(etat, T0 + 6 * 60_000, T0).comptesCad5min, 1);
  });

  test("NØDE CAD se signale à chaque appel authentifié, sans rien écrire", () => {
    const http = lire("../src/lib/node-cad/ia-http.ts");
    assert.match(http, /enregistrerActiviteCad\(compte\.id\);\n\s+return compte;/);
    assert.ok(!/INSERT/.test(lire("../src/lib/admin/presence-serveur.ts").split("export function enregistrerActiviteCad")[1]));
  });

  test("l'écran range chaque chiffre sous son logiciel", () => {
    const ecran = lire("../src/components/admin/en-direct.tsx");
    for (const titre of ['titre="NØDE OS"', 'titre="NØDE CAD"', 'titre="Site node-os.fr"', "NØDE OS · entreprises", "NØDE CAD · comptes NØDE IA"]) {
      assert.ok(ecran.includes(titre), titre);
    }
    assert.match(ecran, /Temps passé dans NØDE OS/);
    assert.match(lire("../src/components/admin/vue-ensemble.tsx"), /cad=\{logiciels\.data\?\.cad \?\? null\}/);
  });
});

describe("le pouls d'un onglet", () => {
  test("caché ou endormi, il se tait ; actif s'il y a eu un geste dans les deux minutes", () => {
    assert.equal(poulsDeLOnglet({ visible: false, derniereInteraction: T0, maintenant: T0 }), null);
    assert.equal(poulsDeLOnglet({ visible: true, derniereInteraction: T0, maintenant: T0 + 6 * 60_000 }), null);
    assert.deepEqual(poulsDeLOnglet({ visible: true, derniereInteraction: T0, maintenant: T0 + 60_000 }), { actif: true });
    assert.deepEqual(poulsDeLOnglet({ visible: true, derniereInteraction: T0, maintenant: T0 + 3 * 60_000 }), { actif: false });
  });

  test("il se tait dans /admin et ne garde rien dans le navigateur", () => {
    const composant = lire("../src/components/telemetrie/pouls.tsx");
    assert.match(composant, /chemin === "\/admin" \|\| chemin\.startsWith\("\/admin\/"\)/);
    assert.ok(!/localStorage|sessionStorage|document\.cookie/.test(composant));
    assert.match(lire("../src/app/layout.tsx"), /<Pouls \/>/);
  });
});

describe("ce qui est écrit en base", () => {
  test("la table ne porte que des totaux : ni personne, ni heure", () => {
    const migration = lire("../migrations/101_temps_utilisation.up.sql");
    const colonnes = [...migration.matchAll(/^\s{2}(\w+)\s+(uuid|date|integer|text|varchar|timestamptz)/gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ["tenant_id", "jour", "minutes", "personnes"]);
    assert.match(migration, /FORCE\s+ROW LEVEL SECURITY/);
    assert.match(migration, /GRANT SELECT ON temps_utilisation TO nodeos_backup/);
  });

  test("les personnes gardent le maximum du jour, les minutes s'additionnent", () => {
    const serveur = lire("../src/lib/admin/presence-serveur.ts");
    assert.match(serveur, /minutes = temps_utilisation\.minutes \+ EXCLUDED\.minutes/);
    assert.match(serveur, /personnes = GREATEST\(temps_utilisation\.personnes, EXCLUDED\.personnes\)/);
    // Un registre par processus, partagé par toutes les routes.
    assert.match(serveur, /globalThis/);
  });

  test("les séries de /admin survivent à une migration pas encore passée", () => {
    assert.match(lire("../src/lib/admin/series.ts"), /to_regclass\('public\.temps_utilisation'\)/);
  });
});

test("des minutes lues par un humain", () => {
  assert.equal(dureeEnHeures(0), "0 min");
  assert.equal(dureeEnHeures(45), "45 min");
  assert.equal(dureeEnHeures(60), "1 h");
  assert.equal(dureeEnHeures(200), "3 h 20");
  assert.equal(dureeEnHeures(65), "1 h 05");
});
