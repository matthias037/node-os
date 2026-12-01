import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RESSOURCES_CRM } from "@/config/crm";
import type { ChampErp, RessourceErp } from "@/config/erp";
import { APP_ROLE_CATALOG } from "@/lib/auth/provisioning-service";
import { completerCommeLEcran } from "@/lib/atelier/comme-l-ecran";
import {
  CHAMP_DU_COMMERCIAL,
  PORTEE_DES_ROLES,
  ROLE_QUI_VOIT_TOUT,
  avecLeCommercial,
  champDuCommercial,
  createurQuiGarde,
  lireMaPortee,
  porteeCrm,
  sansCommercial,
} from "@/lib/crm/commercial";
import { maPortee, oublierMaPortee } from "@/lib/crm/ma-portee";
import { champsModifiables } from "@/lib/erp/actions-groupees";
import { avecSonCommercial, creerDocument } from "@/lib/erp/api";
import { FrappeError } from "@/lib/frappe";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Le commercial d'une piste, et ce que chacun voit du CRM (12/10/2026).
 *
 * Signalé par le propriétaire : « j'ai ajouté un nouveau salarié, il n'a pas
 * accès à mes pistes ». Mesuré sur son espace et sur un Frappe du poste : le
 * CRM ne montre à un « Commercial » que les pistes dont il est le commercial —
 * les 455 de l'entreprise n'en avaient aucun — et une piste qu'un Commercial
 * créait depuis nos écrans, où ce champ restait vide, lui devenait invisible.
 *
 * Ces essais fixent :
 *
 *   • la règle — celui qui crée devient le commercial, sauf le Dirigeant, et
 *     jamais à la place d'un commercial choisi ;
 *   • qu'elle s'applique à TOUT ce que le navigateur crée, et à l'assistant ;
 *   • que rien n'est créé quand on ne sait pas qui crée ;
 *   • que la règle se LIT là où elle se décide (Équipe, formulaire, liste vide).
 *
 * Aucun de ces essais ne parle à Frappe : ce que Frappe fait d'une piste avec
 * ou sans commercial a été mesuré à part, sur un vrai site.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const SALARIE = "luc.martin@exemple.fr";

function ressource(doctype: string): RessourceErp {
  const r = RESSOURCES_CRM.find((x) => x.doctype === doctype);
  assert.ok(r, `le CRM a un écran pour ${doctype}`);
  return r;
}

function champs(r: RessourceErp): ChampErp[] {
  return [...r.champs, ...(r.champsOptionnels ?? [])];
}

// ── La règle ──────────────────────────────────────────────────────────────

describe("le champ qui porte le commercial", () => {
  test("une piste et une affaire, et rien d'autre", () => {
    assert.deepEqual({ ...CHAMP_DU_COMMERCIAL }, { "CRM Lead": "lead_owner", "CRM Deal": "deal_owner" });
    assert.equal(champDuCommercial("CRM Lead"), "lead_owner");
    assert.equal(champDuCommercial("CRM Deal"), "deal_owner");
    for (const autre of ["CRM Organization", "Contact", "CRM Task", "FCRM Note", "Quotation", ""]) {
      assert.equal(champDuCommercial(autre), null, autre);
    }
  });

  test("un nom hérité de tout objet n'est pas un type de document", () => {
    for (const piege of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      assert.equal(champDuCommercial(piege), null, piege);
      assert.equal(sansCommercial(piege, {}), false, piege);
      const donnees = { a: 1 };
      assert.equal(avecLeCommercial(piege, donnees, SALARIE), donnees, piege);
    }
  });

  test("« sans commercial » : absent, vide, ou fait d'espaces — sur une piste ou une affaire seulement", () => {
    for (const valeur of [undefined, null, "", "   ", "\t\n"]) {
      assert.equal(sansCommercial("CRM Lead", { first_name: "Ana", lead_owner: valeur }), true, JSON.stringify(valeur));
      assert.equal(sansCommercial("CRM Deal", { deal_owner: valeur }), true, JSON.stringify(valeur));
    }
    assert.equal(sansCommercial("CRM Lead", { first_name: "Ana" }), true);
    assert.equal(sansCommercial("CRM Lead", { lead_owner: SALARIE }), false);
    assert.equal(sansCommercial("CRM Deal", { deal_owner: SALARIE }), false);
    // Le commercial d'une AFFAIRE ne dit rien d'une piste.
    assert.equal(sansCommercial("CRM Lead", { deal_owner: SALARIE }), true);
    assert.equal(sansCommercial("CRM Task", {}), false);
    assert.equal(sansCommercial("CRM Organization", { lead_owner: "" }), false);
  });
});

describe("celui qui crée", () => {
  test("le Dirigeant ne devient jamais le commercial : « sans commercial » reste « à répartir »", () => {
    assert.equal(createurQuiGarde({ dirigeant: true, adresse: "patron@exemple.fr" }), null);
  });

  test("un salarié le devient, sous son identifiant Frappe", () => {
    assert.equal(createurQuiGarde({ dirigeant: false, adresse: SALARIE }), SALARIE);
    assert.equal(createurQuiGarde({ dirigeant: false, adresse: `  ${SALARIE} ` }), SALARIE);
  });

  test("sans identifiant, personne n'est désigné — on ne pose pas un commercial vide", () => {
    assert.equal(createurQuiGarde({ dirigeant: false, adresse: "" }), null);
    assert.equal(createurQuiGarde({ dirigeant: false, adresse: "   " }), null);
  });
});

describe("les données d'une création, avec leur commercial", () => {
  test("une piste et une affaire sans commercial reçoivent celui qui crée", () => {
    assert.deepEqual(avecLeCommercial("CRM Lead", { first_name: "Ana", status: "New" }, SALARIE), {
      first_name: "Ana",
      status: "New",
      lead_owner: SALARIE,
    });
    assert.deepEqual(avecLeCommercial("CRM Deal", { organization: "FABREX", deal_owner: "" }, SALARIE), {
      organization: "FABREX",
      deal_owner: SALARIE,
    });
  });

  test("un commercial CHOISI n'est jamais remplacé", () => {
    const piste = { first_name: "Ana", lead_owner: "collegue@exemple.fr" };
    assert.equal(avecLeCommercial("CRM Lead", piste, SALARIE), piste);
    const affaire = { organization: "FABREX", deal_owner: "collegue@exemple.fr" };
    assert.equal(avecLeCommercial("CRM Deal", affaire, SALARIE), affaire);
  });

  test("personne à désigner : les données repartent telles quelles, sans champ ajouté", () => {
    const piste = { first_name: "Ana" };
    const rendu = avecLeCommercial("CRM Lead", piste, null);
    assert.equal(rendu, piste);
    assert.equal(Object.hasOwn(rendu, "lead_owner"), false);
  });

  test("un autre type de document n'est pas touché", () => {
    const tache = { title: "Rappeler", lead_owner: "" };
    assert.equal(avecLeCommercial("CRM Task", tache, SALARIE), tache);
  });

  test("les données reçues ne sont pas modifiées : c'est une copie qui repart", () => {
    const piste = { first_name: "Ana" };
    const rendu = avecLeCommercial("CRM Lead", piste, SALARIE);
    assert.notEqual(rendu, piste);
    assert.deepEqual(piste, { first_name: "Ana" });
  });
});

describe("ce que chacun voit", () => {
  test("le Dirigeant voit tout, quel que soit son rôle sur le CRM", () => {
    for (const role of ["Sales Manager", "Sales User", null, "Autre"]) {
      assert.equal(porteeCrm(true, role), "tout", String(role));
    }
  });

  test("un salarié voit tout s'il est Responsable Commercial, les siennes sinon", () => {
    assert.equal(ROLE_QUI_VOIT_TOUT, "Sales Manager");
    assert.equal(porteeCrm(false, "Sales Manager"), "tout");
    assert.equal(porteeCrm(false, "Sales User"), "les-siennes");
  });

  test("sans rôle connu, la réponse est la plus étroite — jamais « vous voyez tout »", () => {
    assert.equal(porteeCrm(false, null), "les-siennes");
    assert.equal(porteeCrm(false, ""), "les-siennes");
    assert.equal(porteeCrm(false, "sales manager"), "les-siennes");
    assert.equal(porteeCrm(false, "Accounts Manager"), "les-siennes");
  });
});

describe("la réponse du serveur, relue", () => {
  test("les deux formes attendues", () => {
    assert.deepEqual(lireMaPortee({ createur: SALARIE, portee: "les-siennes" }), { createur: SALARIE, portee: "les-siennes" });
    assert.deepEqual(lireMaPortee({ createur: null, portee: "tout" }), { createur: null, portee: "tout" });
    // Un Responsable Commercial salarié : il voit tout ET devient le commercial de ce qu'il crée.
    assert.deepEqual(lireMaPortee({ createur: SALARIE, portee: "tout" }), { createur: SALARIE, portee: "tout" });
  });

  test("rien d'autre que ces deux champs ne ressort", () => {
    assert.deepEqual(lireMaPortee({ createur: null, portee: "tout", role: "Sales Manager", error: "x" }), {
      createur: null,
      portee: "tout",
    });
    assert.deepEqual(lireMaPortee({ createur: SALARIE, portee: "les-siennes", role: "Sales User", tenant: "t-1" }), {
      createur: SALARIE,
      portee: "les-siennes",
    });
  });

  test("une réponse illisible vaut « on ne sait pas », pas « personne à désigner »", () => {
    const illisibles: unknown[] = [
      null,
      undefined,
      "tout",
      42,
      [],
      {},
      { portee: "tout" },
      { createur: SALARIE },
      { createur: null, portee: "toutes" },
      { createur: null, portee: null },
      { createur: 12, portee: "tout" },
      { createur: "", portee: "les-siennes" },
      { createur: "   ", portee: "les-siennes" },
      { createur: { adresse: SALARIE }, portee: "tout" },
      { error: "portee_illisible" },
    ];
    for (const recu of illisibles) assert.equal(lireMaPortee(recu), null, JSON.stringify(recu));
  });
});

// ── L'accord avec les écrans ──────────────────────────────────────────────

describe("le registre des écrans porte la règle", () => {
  for (const [doctype, champ] of Object.entries(CHAMP_DU_COMMERCIAL)) {
    test(`${doctype} : le champ « Commercial » existe, désigne une personne, et dit ce qu'il décide`, () => {
      const declare = champs(ressource(doctype)).find((c) => c.nom === champ);
      assert.ok(declare, `${champ} est déclaré`);
      assert.equal(declare.libelle, "Commercial");
      assert.equal(declare.type, "lien");
      assert.equal(declare.lien, "User");
      assert.match(declare.aide ?? "", /« Commercial » ne voit que celles dont il est le commercial/);
      // Facultatif : le Dirigeant doit pouvoir laisser une piste « à répartir ».
      assert.notEqual(declare.requis, true);
      // Constante exclue : aucune adresse ne vaut pour tous les créateurs.
      assert.equal(declare.defaut, undefined);
    });

    test(`${doctype} : une liste vide ne dit pas la même chose à qui ne voit que les siennes`, () => {
      const r = ressource(doctype);
      assert.ok(r.videRestreint, "un message est prévu");
      assert.notEqual(r.videRestreint.titre, r.vide.titre);
      assert.match(r.videRestreint.titre, /à votre nom$/);
      assert.match(r.videRestreint.description, /dont vous êtes le commercial/);
      assert.match(r.videRestreint.description, /demandez à votre Dirigeant de vous en confier/);
      // « Créez la première » est ce qui faisait croire à un CRM vide.
      assert.doesNotMatch(r.videRestreint.description, /la première|votre premi/i);
    });

    test(`${doctype} : le Dirigeant peut confier plusieurs fiches d'un coup par « Modifier un champ »`, () => {
      assert.ok(champsModifiables(ressource(doctype)).some((c) => c.nom === champ));
    });
  }

  test("aucun autre écran du CRM n'annonce un message restreint qu'aucune règle ne fonde", () => {
    const annonces = RESSOURCES_CRM.filter((r) => r.videRestreint).map((r) => r.doctype).sort();
    assert.deepEqual(annonces, Object.keys(CHAMP_DU_COMMERCIAL).sort());
  });
});

describe("la règle se lit là où le rôle se choisit", () => {
  test("chaque rôle du CRM au catalogue a sa phrase, et aucune phrase n'est sans rôle", () => {
    const roles = APP_ROLE_CATALOG.filter((r) => r.appKey === "crm").map((r) => r.frappeRole).sort();
    assert.deepEqual(Object.keys(PORTEE_DES_ROLES).sort(), roles);
    assert.ok(roles.includes(ROLE_QUI_VOIT_TOUT));
  });

  test("la phrase d'un rôle dit ce que la règle calcule pour lui", () => {
    for (const role of Object.keys(PORTEE_DES_ROLES)) {
      const phrase = PORTEE_DES_ROLES[role];
      if (porteeCrm(false, role) === "tout") assert.match(phrase, /^Voit toutes les pistes/, role);
      else assert.match(phrase, /^Ne voit que les pistes et les affaires dont il est le commercial/, role);
    }
  });

  test("aucun rôle d'un autre logiciel ne porte un nom du CRM : la phrase ne peut pas s'afficher ailleurs", () => {
    const ailleurs = APP_ROLE_CATALOG.filter((r) => r.appKey !== "crm").map((r) => r.frappeRole);
    for (const role of ailleurs) assert.equal(Object.hasOwn(PORTEE_DES_ROLES, role), false, role);
  });

  test("un salarié invité naît « Commercial » : c'est le cas que la phrase doit éclairer", () => {
    const code = lire("src/lib/tenancy/provisioning.ts");
    const defauts = /export function defaultAppRoles[\s\S]*?\n}\n/.exec(code)?.[0] ?? "";
    const salarie = /:\s*\{([^}]*)\};/.exec(defauts)?.[1] ?? "";
    const dirigeant = /\?\s*\{([^}]*)\}/.exec(defauts)?.[1] ?? "";
    const roleCrm = (bloc: string) => /crm:\s*"([^"]+)"/.exec(bloc)?.[1] ?? null;
    // Le rôle est LU, pas supposé : sans lui, la ligne suivante passerait à vide.
    assert.equal(roleCrm(salarie), "Sales User");
    assert.equal(porteeCrm(false, roleCrm(salarie)), "les-siennes");
    assert.equal(roleCrm(dirigeant), ROLE_QUI_VOIT_TOUT);
  });

  test("la carte Équipe affiche la phrase du rôle choisi, sous son choix", () => {
    const carte = lire("src/components/settings/team-roles-card.tsx");
    assert.match(carte, /import \{ PORTEE_DES_ROLES \} from "@\/lib\/crm\/commercial";/);
    const apres = carte.slice(carte.indexOf("</select>", carte.indexOf("app.roles.map")));
    // La phrase du rôle du CRM d'abord ; à défaut, celle d'un rôle de l'ERP
    // (l'atelier, 13/10/2026). Toujours la MÊME expression pour décider
    // d'afficher et pour afficher : l'une sans l'autre laisserait un paragraphe
    // vide sous le choix.
    assert.match(
      apres.slice(0, 1100),
      /\{\(PORTEE_DES_ROLES\[current\] \?\? PORTEE_DES_ROLES_ERP\[current\]\) \? \(\s*<p [^>]*>\s*\{PORTEE_DES_ROLES\[current\] \?\? PORTEE_DES_ROLES_ERP\[current\]\}\s*<\/p>\s*\) : null\}/,
    );
  });
});

// ── Ce que le navigateur écrit ────────────────────────────────────────────

interface Appel {
  adresse: string;
  methode: string;
  corps: Record<string, unknown> | null;
}

/**
 * Le réseau, doublé : la page du Desk (jeton), la route de portée, et Frappe.
 * `portee` est ce que la route répond — un objet, un code d'erreur, ou une
 * panne de réseau.
 */
function doublerLeReseau(portee: () => { statut: number; corps: unknown } | "panne") {
  const appels: Appel[] = [];
  globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
    const adresse = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const corps = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    appels.push({ adresse, methode: init?.method ?? "GET", corps });

    if (adresse === "/app") return new Response('<script>frappe.csrf_token = "jeton-d-essai";</script>');
    if (adresse === "/api/crm/portee") {
      const reponse = portee();
      if (reponse === "panne") throw new TypeError("fetch failed");
      return Response.json(reponse.corps, { status: reponse.statut });
    }
    if (adresse.startsWith("/api/resource/")) return Response.json({ data: { name: "CRM-LEAD-2026-00042", ...corps } });
    throw new Error(`appel inattendu : ${adresse}`);
  }) as typeof fetch;
  return {
    appels,
    versLaPortee: () => appels.filter((a) => a.adresse === "/api/crm/portee"),
    versFrappe: () => appels.filter((a) => a.adresse.startsWith("/api/resource/")),
  };
}

describe("ce que le navigateur écrit chez Frappe", () => {
  const fetchDOrigine = globalThis.fetch;
  const stockageDOrigine = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");

  beforeEach(() => {
    oublierMaPortee();
    const garde = new Map<string, string>();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: { getItem: (k: string) => garde.get(k) ?? null, setItem: (k: string, v: string) => void garde.set(k, v) },
    });
  });

  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
    if (stockageDOrigine) Object.defineProperty(globalThis, "sessionStorage", stockageDOrigine);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
    oublierMaPortee();
  });

  const salarie = () => ({ statut: 200, corps: { createur: SALARIE, portee: "les-siennes" } });
  const dirigeant = () => ({ statut: 200, corps: { createur: null, portee: "tout" } });

  test("un salarié crée une piste sans commercial : elle part avec lui pour commercial", async () => {
    const reseau = doublerLeReseau(salarie);
    const creee = await creerDocument("CRM Lead", { first_name: "Ana", status: "New" });

    assert.equal(creee.name, "CRM-LEAD-2026-00042");
    assert.equal(reseau.versLaPortee().length, 1);
    const [ecriture] = reseau.versFrappe();
    assert.equal(reseau.versFrappe().length, 1);
    assert.equal(ecriture.adresse, "/api/resource/CRM%20Lead");
    assert.equal(ecriture.methode, "POST");
    assert.deepEqual(ecriture.corps, { first_name: "Ana", status: "New", lead_owner: SALARIE });
  });

  test("une affaire aussi — c'est ce que « Suivre » un marché crée", async () => {
    const reseau = doublerLeReseau(salarie);
    await creerDocument("CRM Deal", { organization: "Mairie de Bayeux", status: "Qualification" });
    assert.deepEqual(reseau.versFrappe()[0].corps, {
      organization: "Mairie de Bayeux",
      status: "Qualification",
      deal_owner: SALARIE,
    });
  });

  test("le Dirigeant : sa piste part SANS commercial, comme avant", async () => {
    const reseau = doublerLeReseau(dirigeant);
    await creerDocument("CRM Lead", { first_name: "Ana" });
    assert.deepEqual(reseau.versFrappe()[0].corps, { first_name: "Ana" });
  });

  test("un commercial choisi : rien n'est demandé au serveur, rien n'est changé", async () => {
    const reseau = doublerLeReseau(salarie);
    await creerDocument("CRM Lead", { first_name: "Ana", lead_owner: "collegue@exemple.fr" });
    assert.equal(reseau.versLaPortee().length, 0);
    assert.deepEqual(reseau.versFrappe()[0].corps, { first_name: "Ana", lead_owner: "collegue@exemple.fr" });
  });

  test("un autre type de document ne demande rien et ne gagne aucun champ", async () => {
    const reseau = doublerLeReseau(salarie);
    await creerDocument("CRM Task", { title: "Rappeler", status: "Todo" });
    await creerDocument("FCRM Note", { title: "Note", content: "<p>…</p>" });
    assert.equal(reseau.versLaPortee().length, 0);
    assert.deepEqual(reseau.versFrappe().map((a) => a.corps), [
      { title: "Rappeler", status: "Todo" },
      { title: "Note", content: "<p>…</p>" },
    ]);
  });

  test("la question n'est posée qu'une fois par page, même pour vingt pistes ajoutées d'un coup", async () => {
    const reseau = doublerLeReseau(salarie);
    await Promise.all(Array.from({ length: 20 }, (_, i) => creerDocument("CRM Lead", { first_name: `Piste ${i}` })));
    assert.equal(reseau.versLaPortee().length, 1);
    assert.equal(reseau.versFrappe().length, 20);
    for (const ecriture of reseau.versFrappe()) assert.equal(ecriture.corps?.lead_owner, SALARIE);
  });

  for (const [cas, portee] of [
    ["le serveur répond 503", () => ({ statut: 503, corps: { error: "portee_illisible" } })],
    ["la session a expiré (401)", () => ({ statut: 401, corps: { error: "unauthorized" } })],
    // Un code d'erreur ne se lit pas, même s'il porte une réponse bien formée.
    ["une erreur 500 porte une réponse bien formée", () => ({ statut: 500, corps: { createur: null, portee: "tout" } })],
    ["la réponse n'a pas la forme attendue", () => ({ statut: 200, corps: {} })],
    ["la réponse désigne un commercial vide", () => ({ statut: 200, corps: { createur: "", portee: "les-siennes" } })],
    ["le réseau tombe", () => "panne" as const],
  ] as const) {
    test(`on ne sait pas qui crée (${cas}) : RIEN n'est écrit, et c'est dit`, async () => {
      const reseau = doublerLeReseau(portee);
      await assert.rejects(
        () => creerDocument("CRM Lead", { first_name: "Ana" }),
        (err: unknown) => {
          assert.ok(err instanceof FrappeError);
          assert.equal(err.status, 503);
          assert.match(err.message, /Vos droits sur le CRM n'ont pas pu être lus : rien n'a été créé/);
          return true;
        },
      );
      assert.equal(reseau.versFrappe().length, 0, "aucune écriture chez Frappe");
    });
  }

  test("un échec n'est pas gardé : l'essai suivant repose la question, et la piste se crée", async () => {
    let panne = true;
    const reseau = doublerLeReseau(() => (panne ? { statut: 503, corps: null } : salarie()));
    await assert.rejects(() => creerDocument("CRM Lead", { first_name: "Ana" }));
    panne = false;
    await creerDocument("CRM Lead", { first_name: "Ana" });
    assert.equal(reseau.versLaPortee().length, 2);
    assert.deepEqual(reseau.versFrappe().map((a) => a.corps), [{ first_name: "Ana", lead_owner: SALARIE }]);
  });

  test("une réponse lue est gardée pour la page", async () => {
    const reseau = doublerLeReseau(salarie);
    assert.deepEqual(await maPortee(), { createur: SALARIE, portee: "les-siennes" });
    assert.deepEqual(await maPortee(), { createur: SALARIE, portee: "les-siennes" });
    assert.equal(reseau.versLaPortee().length, 1);
  });

  test("la question part avec la session, sans paramètre, et sans réponse gardée par le navigateur", async () => {
    const vus: { adresse: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
      vus.push({ adresse: String(entree), init });
      return Response.json({ createur: null, portee: "tout" });
    }) as typeof fetch;
    await maPortee();
    assert.equal(vus.length, 1);
    assert.equal(vus[0].adresse, "/api/crm/portee");
    assert.equal(vus[0].init?.credentials, "include");
    assert.equal(vus[0].init?.cache, "no-store");
    assert.equal(vus[0].init?.method, undefined);
    assert.ok(vus[0].init?.signal instanceof AbortSignal, "un délai borne l'attente");
  });
});

describe("la décision d'écrire, hors réseau", () => {
  const jamais = async () => {
    throw new Error("la portée ne devait pas être demandée");
  };

  test("sans rien à poser, la portée n'est pas lue et les données repartent telles quelles", async () => {
    const choisie = { first_name: "Ana", lead_owner: "collegue@exemple.fr" };
    assert.equal(await avecSonCommercial("CRM Lead", choisie, jamais), choisie);
    const tache = { title: "Rappeler" };
    assert.equal(await avecSonCommercial("CRM Task", tache, jamais), tache);
  });

  test("une piste sans commercial lit la portée, une fois, et s'y conforme", async () => {
    let lectures = 0;
    const lecture = async () => {
      lectures += 1;
      return { createur: SALARIE, portee: "les-siennes" as const };
    };
    assert.deepEqual(await avecSonCommercial("CRM Lead", { first_name: "Ana" }, lecture), {
      first_name: "Ana",
      lead_owner: SALARIE,
    });
    assert.equal(lectures, 1);
  });

  test("portée inconnue : un refus, jamais une piste sans commercial", async () => {
    await assert.rejects(() => avecSonCommercial("CRM Deal", { organization: "FABREX" }, async () => null), FrappeError);
  });
});

// ── L'assistant écrit comme l'écran ───────────────────────────────────────

describe("l'assistant crée une piste comme l'écran", () => {
  // Une piste n'a aucun défaut à demander à Frappe : la cible ne sert pas.
  const cible = {} as FrappeTarget;
  const fetchDOrigine = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = (async (entree: string | URL | Request) => {
      throw new Error(`l'assistant ne devait rien demander : ${String(entree)}`);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  test("pour un salarié : il en devient le commercial, et le modèle l'apprend", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Lead", { first_name: "Ana", organization: "FABREX" }, true, SALARIE, null);
    assert.equal(prep.valeurs.lead_owner, SALARIE);
    assert.equal(prep.valeurs.first_name, "Ana");
    assert.ok(prep.notes.some((n) => /Vous en êtes le commercial/.test(n)), prep.notes.join(" | "));
  });

  test("pour une affaire aussi", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Deal", { organization: "FABREX" }, true, SALARIE, null);
    assert.equal(prep.valeurs.deal_owner, SALARIE);
  });

  test("pour le Dirigeant : ni commercial, ni note", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Lead", { first_name: "Ana" }, true, null, null);
    assert.equal(Object.hasOwn(prep.valeurs, "lead_owner"), false);
    assert.equal(prep.notes.some((n) => /commercial/i.test(n)), false);
  });

  test("le commercial demandé par la personne survit", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Lead", { first_name: "Ana", lead_owner: "collegue@exemple.fr" }, true, SALARIE, null);
    assert.equal(prep.valeurs.lead_owner, "collegue@exemple.fr");
    assert.equal(prep.notes.some((n) => /Vous en êtes le commercial/.test(n)), false);
  });

  test("un commercial « vide » en toutes lettres ne compte pas pour un choix", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Lead", { first_name: "Ana", lead_owner: "N/A" }, true, SALARIE, null);
    assert.equal(prep.valeurs.lead_owner, SALARIE);
  });

  test("une MODIFICATION ne confie jamais la fiche à celui qui la modifie", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Lead", { status: "Contacted" }, false, SALARIE, null);
    assert.deepEqual(prep.valeurs, { status: "Contacted" });
    assert.deepEqual(prep.notes, []);
  });

  test("un autre type de document n'en reçoit pas", async () => {
    const prep = await completerCommeLEcran(cible, "CRM Organization", { organization_name: "FABREX" }, true, SALARIE, null);
    assert.equal(Object.hasOwn(prep.valeurs, "lead_owner"), false);
    assert.equal(Object.hasOwn(prep.valeurs, "deal_owner"), false);
  });
});

// ── Ce que le code doit garder ────────────────────────────────────────────

describe("la règle est branchée partout où une piste se crée", () => {
  test("tout ce que le navigateur crée passe par la règle, dans `creerDocument`", () => {
    const api = lire("src/lib/erp/api.ts");
    const corps = /export async function creerDocument\([\s\S]*?\n}\n/.exec(api)?.[0] ?? "";
    assert.match(corps, /`\/api\/resource\/\$\{encodeURIComponent\(doctype\)\}`,\s*await avecSonCommercial\(doctype, await avecTvaParDefaut\(doctype, await avecEntrepotsDeVente\(doctype, donnees\)\)\),/);
    // Aucune autre création ne part d'ici sans elle.
    assert.equal(api.split("`/api/resource/${encodeURIComponent(doctype)}`,").length - 1, 1);
  });

  test("les écrans qui créent une piste ou une affaire le font par `creerDocument`", () => {
    assert.match(lire("src/lib/agents/executer-proposition.ts"), /await creerDocument\("CRM Lead", donnees\)/);
    assert.match(lire("src/lib/marches/suivre.ts"), /const PAR_LE_NAVIGATEUR: Ecritures = \{ creer: creerDocument, /);
    assert.match(lire("src/components/erp/formulaire-view.tsx"), /: await creerDocument\(ressource\.doctype, donnees\);/);
  });

  test("l'assistant : chaque appelant dit qui crée, et il n'y en a pas d'autre", () => {
    const sources = ["src/lib/atelier/outils/documents.ts", "src/lib/atelier/outils/tableaux.ts"].map(lire);
    const appels = sources.flatMap((s) => s.match(/completerCommeLEcran\([^\n]*/g) ?? []);
    assert.equal(appels.length, 3);
    const creations = appels.filter((a) => /, true, /.test(a));
    assert.equal(creations.length, 2);
    assert.match(creations[0], /, true, createurQuiGarde\(\{ dirigeant: ctx\.dirigeant, adresse: ctx\.email \}\), await metierDe\(ctx\.tenantId\)\);$/);
    assert.match(creations[1], /, true, createur, metier\);$/);
    assert.match(sources[1], /const createur = createurQuiGarde\(\{ dirigeant: ctx\.dirigeant, adresse: ctx\.email \}\);/);
    // La modification ne désigne personne.
    assert.match(appels.find((a) => /, false, /.test(a)) ?? "", /, false, null, null\);$/);
  });

  test("la préparation de l'assistant exige de savoir qui crée", () => {
    const code = lire("src/lib/atelier/comme-l-ecran.ts");
    assert.match(code, /creation: boolean,\n {2}createur: string \| null,\n {2}metier: MetierId \| null,\n\): Promise<Preparation>/);
  });
});

describe("la route qui décrit la portée", () => {
  const route = lire("src/app/api/crm/portee/route.ts");
  const code = route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  test("réservée à une personne connectée, et calculée à chaque demande", () => {
    assert.match(code, /export async function GET\(\) \{\s*const garde = await requireSession\(\);\s*if \(!garde\.ok\) return garde\.response;/);
    assert.match(code, /export const dynamic = "force-dynamic";/);
  });

  test("rien n'est lu du navigateur : on ne demande pas la portée d'un collègue", () => {
    assert.doesNotMatch(code, /request|searchParams|\.json\(\)|headers\(|cookies\(/i);
  });

  test("le rôle est lu en base sous le cloisonnement de l'entreprise, pour la personne de la session", () => {
    assert.match(code, /withTenant\(session\.tenantId,/);
    assert.match(code, /"SELECT frappe_role FROM user_app_roles WHERE user_id = \$1 AND app_key = 'crm'",\s*\[session\.userId\]/);
    assert.doesNotMatch(code, /withoutTenant/);
  });

  test("le Dirigeant ne coûte aucune lecture, et sa réponse vient de la même règle", () => {
    assert.match(code, /session\.isManager\s*\?\s*null\s*:\s*await withTenant/);
    assert.match(code, /createur: createurQuiGarde\(\{ dirigeant: session\.isManager, adresse: session\.frappeUser \}\),/);
    assert.match(code, /portee: porteeCrm\(session\.isManager, roleCrm\),/);
  });

  test("un échec se dit (503) : l'écran refusera d'écrire plutôt que de deviner", () => {
    assert.match(code, /catch \(err\) \{[\s\S]*status: 503/);
  });

  test("sans bride : elle est appelée à l'ouverture d'un formulaire", () => {
    assert.doesNotMatch(code, /limiter|rateLimit|bride|429/i);
  });
});

describe("le formulaire et la liste", () => {
  const formulaire = lire("src/components/erp/formulaire-view.tsx");
  const liste = lire("src/components/erp/liste-view.tsx");

  test("le formulaire montre le commercial prérempli, à la création seulement", () => {
    const effet = /const champ = champDuCommercial\(ressource\.doctype\);[\s\S]*?\}, \[modification, ressource\]\);/.exec(formulaire)?.[0] ?? "";
    assert.ok(effet, "l'effet existe");
    const avant = formulaire.slice(0, formulaire.indexOf(effet));
    assert.match(avant.slice(-120), /useEffect\(\(\) => \{\s*if \(modification\) return;\s*$/);
    assert.match(effet, /if \(!champ \|\| !declare\) return;/);
    // Un choix déjà fait prime sur le préremplissage.
    assert.match(effet, /setValeurs\(\(v\) => \(v\[champ\] \? v : \{ \.\.\.v, \[champ\]: createur \}\)\);/);
    assert.match(effet, /if \(annule \|\| !createur\) return;/);
  });

  test("la liste ne pose la question que devant une liste vide, là où un message est prévu", () => {
    assert.match(liste, /const aucun = documents !== null && documents\.length === 0;/);
    assert.match(liste, /if \(!aucun \|\| !aUnMessageRestreint\) return;/);
    assert.match(liste, /if \(vivant && moi\?\.portee === "les-siennes"\) setRestreint\(true\);/);
  });

  test("le message restreint ne remplace l'accueil que pour qui ne voit que les siennes", () => {
    assert.match(liste, /const vide = \(restreint && ressource\.videRestreint\) \|\| ressource\.vide;/);
    // Sous un onglet qui filtre, c'est le message de l'onglet — le sien, s'il
    // en porte un (13/10/2026) — et jamais l'accueil.
    assert.match(liste, /title: ongletFiltrant \? \(ongletFiltrant\.vide\?\.titre \?\? "Aucun résultat"\) : vide\.titre,/);
    assert.match(liste, /: vide\.description,/);
    assert.doesNotMatch(liste, /ressource\.vide\.(titre|description)/);
  });
});
