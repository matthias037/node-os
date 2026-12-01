import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

const { DOCUMENTS_A_OUVRIR, ROLE_MESSAGERIE, assurerEnvoiDesDocuments } = await import("@/lib/mail/droit-ecriture");

/**
 * Envoyer un DEVIS par e-mail.
 *
 * ── Le défaut que ce fichier garde fermé ───────────────────────────────────
 *
 * Tout envoi part avec le compte de service, et Frappe exige le droit
 * « e-mail » sur le document envoyé. Le compte de service l'a sur les factures,
 * pas sur les devis : « Envoyer le devis par e-mail » était refusé pour tout le
 * monde. Constaté le 07/10/2026 sur un vrai Frappe, avec les rôles exacts du
 * serveur — `PermissionError` sur le devis, accepté sur la facture.
 *
 * Aucun test ne pouvait le voir : aucun ne parle à un vrai Frappe. Celui-ci non
 * plus. Il tient ce que NOUS demandons à Frappe — dans le bon ordre, une seule
 * fois par site, et rien de plus large que lire, imprimer, envoyer. Que Frappe
 * l'accorde bien ainsi a été vérifié à la main, sur le vrai.
 */

const SERVICE = "nodeos-service@nodeos.local";
const GESTIONNAIRE = "frappe.core.page.permission_manager.permission_manager";

interface Regle {
  parent: string;
  role: string;
  permlevel: number;
  if_owner: 0 | 1;
  read: 0 | 1;
  write: 0 | 1;
  create: 0 | 1;
  print: 0 | 1;
  email: 0 | 1;
}

/** Un Frappe de poche : ses rôles, ceux du compte de service, et ses règles personnalisées. */
function fauxFrappe() {
  const roles = new Set<string>(["System Manager", "Accounts User"]);
  const duService = new Set<string>(["System Manager", "Accounts User"]);
  const regles: Regle[] = [];
  const journal: string[] = [];
  let panne: string | null = null;

  const json = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json" } });

  const repondre = async (adresse: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(adresse);
    const methode = init?.method ?? "GET";
    const chemin = decodeURIComponent(url.pathname);
    const corps = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    journal.push(`${methode} ${chemin}${chemin.endsWith(".update") ? ` ${String(corps.ptype)}` : ""}`);
    if (panne && chemin.includes(panne)) return json(500, { exception: "frappe.exceptions.ValidationError" });

    if (chemin === "/api/resource/Role" && methode === "GET") return json(200, { data: roles.has(ROLE_MESSAGERIE) ? [{ name: ROLE_MESSAGERIE }] : [] });
    if (chemin === "/api/resource/Role" && methode === "POST") {
      roles.add(String(corps.role_name));
      return json(200, { data: { name: corps.role_name } });
    }
    if (chemin === `/api/resource/User/${SERVICE}`) {
      if (methode === "PUT") {
        duService.clear();
        for (const r of corps.roles as Array<{ role: string }>) duService.add(r.role);
      }
      return json(200, { data: { name: SERVICE, roles: [...duService].map((role) => ({ role })) } });
    }
    if (chemin === "/api/resource/Custom DocPerm" && methode === "GET") {
      const filtres = JSON.parse(url.searchParams.get("filters") ?? "[]") as Array<[string, string, string]>;
      const parent = filtres.find((f) => f[0] === "parent")?.[2];
      return json(200, { data: regles.filter((r) => r.parent === parent) });
    }
    if (chemin === `/api/method/${GESTIONNAIRE}.add`) {
      const parent = String(corps.parent);
      // Comme le vrai : la première règle personnalisée COPIE d'abord celles d'origine.
      if (!regles.some((r) => r.parent === parent)) {
        regles.push({ parent, role: "Sales User", permlevel: 0, if_owner: 0, read: 1, write: 1, create: 1, print: 1, email: 1 });
      }
      // …puis ajoute la nôtre, avec la lecture seule.
      regles.push({ parent, role: String(corps.role), permlevel: Number(corps.permlevel), if_owner: 0, read: 1, write: 0, create: 0, print: 0, email: 0 });
      return json(200, { message: null });
    }
    if (chemin === `/api/method/${GESTIONNAIRE}.update`) {
      // Comme le vrai : sans ligne pour ce rôle, `update` ne fait RIEN et ne dit rien.
      const r = regles.find((x) => x.parent === corps.doctype && x.role === corps.role && x.permlevel === Number(corps.permlevel));
      if (r) (r as unknown as Record<string, unknown>)[String(corps.ptype)] = Number(corps.value);
      return json(200, { message: null });
    }
    return json(404, { exception: `appel non prévu : ${methode} ${chemin}` });
  };

  return { roles, duService, regles, journal, repondre, casser: (morceau: string | null) => void (panne = morceau) };
}

const cible = (site: string): FrappeTarget => ({ baseUrl: "http://frappe.essai:8000", site, apiKey: "cle", apiSecret: "secret", dedicated: true });

describe("⚠️  le compte de service doit pouvoir envoyer un devis", () => {
  const fetchDOrigine = globalThis.fetch;
  let frappe: ReturnType<typeof fauxFrappe>;
  let numero = 0;
  const site = () => `essai-${++numero}.node-os.fr`;

  beforeEach(() => {
    frappe = fauxFrappe();
    globalThis.fetch = ((adresse: string | URL | Request, init?: RequestInit) => frappe.repondre(String(adresse), init)) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  const laNotre = () => frappe.regles.find((r) => r.parent === "Quotation" && r.role === ROLE_MESSAGERIE);

  test("sur un site neuf : le rôle est créé, donné au compte de service, et reçoit LIRE, IMPRIMER, ENVOYER — rien d'autre", async () => {
    assert.equal(await assurerEnvoiDesDocuments(cible(site()), "Quotation"), true);
    assert.ok(frappe.roles.has(ROLE_MESSAGERIE));
    assert.deepEqual([...frappe.duService].sort(), ["Accounts User", ROLE_MESSAGERIE, "System Manager"].sort(), "ses autres rôles sont rendus avec le nouveau : la table est REMPLACÉE");
    const r = laNotre()!;
    assert.deepEqual([r.read, r.print, r.email], [1, 1, 1]);
    assert.deepEqual([r.write, r.create], [0, 0], "ni écrire, ni créer un devis");
    assert.deepEqual([r.permlevel, r.if_owner], [0, 0]);
  });

  test("⚠️  la règle est AJOUTÉE avant d'être réglée : régler une règle qui n'existe pas ne fait rien, et ne le dit pas", async () => {
    await assurerEnvoiDesDocuments(cible(site()), "Quotation");
    const appels = frappe.journal.filter((a) => a.includes(GESTIONNAIRE));
    assert.deepEqual(appels, [
      `POST /api/method/${GESTIONNAIRE}.add`,
      `POST /api/method/${GESTIONNAIRE}.update print`,
      `POST /api/method/${GESTIONNAIRE}.update email`,
    ]);
    // La lecture vient avec l'ajout : elle n'est pas réglée une seconde fois.
    assert.equal(frappe.journal.some((a) => a.endsWith(".update read")), false);
  });

  test("les règles d'origine du doctype restent là : les commerciaux gardent leurs devis", async () => {
    await assurerEnvoiDesDocuments(cible(site()), "Quotation");
    const commerciaux = frappe.regles.find((r) => r.parent === "Quotation" && r.role === "Sales User")!;
    assert.deepEqual([commerciaux.read, commerciaux.write, commerciaux.create, commerciaux.print, commerciaux.email], [1, 1, 1, 1, 1]);
  });

  test("constaté une fois, plus aucun appel pour ce site — et un autre site est vérifié pour lui-même", async () => {
    const un = cible(site());
    await assurerEnvoiDesDocuments(un, "Quotation");
    const avant = frappe.journal.length;
    assert.equal(await assurerEnvoiDesDocuments(un, "Quotation"), true);
    assert.equal(frappe.journal.length, avant, "chaque envoi de devis ne refait pas le tour des permissions");
    await assurerEnvoiDesDocuments(cible(site()), "Quotation");
    assert.ok(frappe.journal.length > avant);
  });

  test("déjà en place : rien n'est réécrit, tout est seulement relu", async () => {
    frappe.roles.add(ROLE_MESSAGERIE);
    frappe.duService.add(ROLE_MESSAGERIE);
    frappe.regles.push({ parent: "Quotation", role: ROLE_MESSAGERIE, permlevel: 0, if_owner: 0, read: 1, write: 0, create: 0, print: 1, email: 1 });
    assert.equal(await assurerEnvoiDesDocuments(cible(site()), "Quotation"), true);
    assert.deepEqual(frappe.journal.filter((a) => !a.startsWith("GET ")), []);
  });

  test("une règle à moitié posée (lecture seule) est complétée", async () => {
    frappe.roles.add(ROLE_MESSAGERIE);
    frappe.duService.add(ROLE_MESSAGERIE);
    frappe.regles.push({ parent: "Quotation", role: ROLE_MESSAGERIE, permlevel: 0, if_owner: 0, read: 1, write: 0, create: 0, print: 0, email: 0 });
    assert.equal(await assurerEnvoiDesDocuments(cible(site()), "Quotation"), true);
    assert.deepEqual([laNotre()!.print, laNotre()!.email], [1, 1]);
    assert.equal(frappe.journal.some((a) => a.endsWith(".add")), false, "pas de seconde ligne pour le même rôle");
    assert.equal(frappe.regles.filter((r) => r.role === ROLE_MESSAGERIE).length, 1);
  });

  test("⚠️  les factures ne sont pas touchées : le compte de service les lit déjà, et une règle figerait leurs permissions", async () => {
    assert.deepEqual([...DOCUMENTS_A_OUVRIR], ["Quotation"]);
    assert.equal(await assurerEnvoiDesDocuments(cible(site()), "Sales Invoice"), true);
    assert.deepEqual(frappe.journal, [], "aucun appel");
    assert.deepEqual(frappe.regles, []);
  });

  test("Frappe ne se laisse pas régler : `false`, sans lever — l'envoi suit son cours et c'est son refus qui parlera", async () => {
    const un = cible(site());
    frappe.casser(".add");
    assert.equal(await assurerEnvoiDesDocuments(un, "Quotation"), false);
    // Et l'échec n'est PAS mémorisé : la fois suivante, on réessaie.
    frappe.casser(null);
    assert.equal(await assurerEnvoiDesDocuments(un, "Quotation"), true);
    assert.ok(laNotre());
  });

  test("⚠️  une règle qui ne « prend » pas n'est pas annoncée conforme : elle est RELUE après écriture", async () => {
    const un = cible(site());
    frappe.casser(".update");
    assert.equal(await assurerEnvoiDesDocuments(un, "Quotation"), false);
    frappe.casser(null);
    // Frappe répond « fait » sans rien faire (rôle sans ligne) : on ne le croit pas sur parole.
    const repondre = frappe.repondre;
    frappe.repondre = async (adresse, init) =>
      String(adresse).includes(".update") ? new Response(JSON.stringify({ message: null }), { status: 200 }) : repondre(adresse, init);
    assert.equal(await assurerEnvoiDesDocuments(cible(site()), "Quotation"), false);
  });
});

describe("où cette garantie est demandée", () => {
  const envoi = readFileSync("src/lib/mail/envoi.ts", "utf8");

  test("⚠️  avant TOUT envoi d'un document, par Frappe comme par Microsoft 365", () => {
    const garantie = envoi.indexOf("if (d.document) await assurerEnvoiDesDocuments(target, d.document.doctype);");
    assert.ok(garantie > 0);
    assert.ok(garantie < envoi.indexOf('if (boite.transport === "microsoft") {'), "avant l'aiguillage : Microsoft 365 en a besoin pour lire le PDF");
    assert.ok(garantie < envoi.indexOf('"frappe.core.doctype.communication.email.make"'), "et avant l'appel à Frappe, qui la vérifie");
  });

  test("les documents ouverts sont ceux que l'écran propose d'envoyer et que le compte de service ne lit pas", () => {
    const erp = readFileSync("src/config/erp.ts", "utf8");
    assert.match(erp, /libelle: "Envoyer le devis par e-mail"/);
    assert.match(erp, /libelle: "Envoyer la facture par e-mail"/);
    assert.equal((erp.match(/envoiEmail: \{/g) ?? []).length, 2, "un troisième bouton d'envoi demande de vérifier les droits du compte de service sur SON doctype");
  });
});
