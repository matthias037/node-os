import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { importer } from "@/lib/onboarding/import";
import type { FicheProposee } from "@/config/onboarding-fiches";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * La création des fiches validées, contre un Frappe qui refuse ce que le VRAI
 * refuse.
 *
 * ── Ce que le vrai a montré, le 11/10/2026 ──────────────────────────────────
 *
 * L'import n'avait été éprouvé, en août, que sur quatre clients. Rejoué contre
 * un vrai Frappe avec les 54 fiches d'un classeur : 47 créées, et les SEPT
 * salariés refusés — d'abord parce que leur poste n'existait pas (« gérant »
 * n'est pas un texte, c'est un lien vers `Designation`, que le compte de
 * service ne pouvait ni lire ni créer), puis parce que la société manquait.
 * Corrigé, puis rejoué dans un bac à sable de production : 54 sur 54.
 *
 * Le double ci-dessous reproduit ces refus tels qu'ils ont été relevés. Il ne
 * remplace pas l'essai contre un vrai Frappe : il empêche de défaire ce qu'il
 * a appris.
 */

const SERVICE = "nodeos-service@nodeos.local";
const cible: FrappeTarget = { baseUrl: "http://frappe.test", site: "essai.node-os.fr", apiKey: "cle", apiSecret: "secret", dedicated: true };

interface Faux {
  roles: string[];
  postes: Set<string>;
  societes: string[];
  crees: { doctype: string; corps: Record<string, unknown> }[];
  journal: string[];
  /** Refuser de changer les rôles du compte de service. */
  rolesFiges: boolean;
  /** Un poste que Frappe refuse de créer. */
  posteRefuse: string | null;
  /** La lecture des sociétés échoue. */
  societesIllisibles: boolean;
}

function fauxFrappe(o: Partial<Faux> = {}): Faux {
  return {
    roles: ["System Manager", "HR Manager", "Sales Master Manager", "Purchase Master Manager", "Item Manager", "Accounts User"],
    postes: new Set(["Accountant", "Menuisier"]),
    societes: ["Atelier Essai"],
    crees: [],
    journal: [],
    rolesFiges: false,
    posteRefuse: null,
    societesIllisibles: false,
    ...o,
  };
}

const json = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json" } });
const refus = (statut: number, exception: string) => json(statut, { exception });

function repondre(f: Faux, adresse: string, init?: RequestInit): Response {
  const url = new URL(adresse);
  const methode = init?.method ?? "GET";
  const [, , , doctype, nom] = url.pathname.split("/").map(decodeURIComponent);
  const corps = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  f.journal.push(`${methode} ${doctype}${nom ? `/${nom}` : ""}`);
  const lecteurDePostes = f.roles.includes("HR User");

  if (doctype === "User" && nom === SERVICE) {
    if (methode === "GET") return json(200, { data: { name: SERVICE, roles: f.roles.map((role) => ({ role })) } });
    if (f.rolesFiges) return refus(403, "frappe.exceptions.PermissionError: Not permitted");
    f.roles = (corps.roles as { role: string }[]).map((r) => r.role);
    return json(200, { data: { name: SERVICE } });
  }
  if (doctype === "Designation") {
    // Relevé sur un vrai site : ni lisible ni créable sans « HR User ».
    if (!lecteurDePostes) return refus(403, "frappe.exceptions.PermissionError: No permission for Designation");
    if (methode === "GET") {
      const [[, , voulus]] = JSON.parse(url.searchParams.get("filters") ?? "[]") as [[string, string, string[]]];
      const connus = [...f.postes].map((p) => p.toLowerCase());
      // La base ne distingue pas la casse : « menuisier » trouve « Menuisier ».
      return json(200, { data: [...f.postes].filter((p) => voulus.some((v) => v.toLowerCase() === p.toLowerCase())).map((name) => ({ name })), connus });
    }
    const poste = String(corps.designation_name);
    if (poste === f.posteRefuse) return refus(417, "frappe.exceptions.ValidationError: nom refusé");
    if ([...f.postes].some((p) => p.toLowerCase() === poste.toLowerCase())) return refus(409, "frappe.exceptions.DuplicateEntryError");
    f.postes.add(poste);
    return json(200, { data: { name: poste } });
  }
  if (doctype === "Company") {
    if (f.societesIllisibles) return refus(500, "pymysql.err.OperationalError");
    return json(200, { data: f.societes.slice(0, 1).map((name) => ({ name })) });
  }
  if (methode === "POST") {
    if (doctype === "Employee") {
      const poste = corps.designation as string | undefined;
      if (poste && ![...f.postes].some((p) => p.toLowerCase() === poste.toLowerCase())) {
        return refus(417, `frappe.exceptions.LinkValidationError: Impossible de trouver Désignation: ${poste}`);
      }
      if (!corps.company) return refus(417, "frappe.exceptions.MandatoryError: [Employee, HR-EMP-00001]: company");
    }
    const cle = String(corps.customer_name ?? corps.supplier_name ?? corps.item_code ?? "");
    if (cle && f.crees.some((c) => c.doctype === doctype && String(c.corps.customer_name ?? c.corps.supplier_name ?? c.corps.item_code ?? "") === cle)) {
      return refus(409, "frappe.exceptions.DuplicateEntryError: ('Customer', 'x')");
    }
    f.crees.push({ doctype, corps });
    return json(200, { data: { name: cle || `HR-EMP-${f.crees.length}` } });
  }
  return refus(404, "DoesNotExistError");
}

const salarie = (prenom: string, nom: string, poste = "", email = ""): FicheProposee => ({ nature: "salarie", champs: { prenom, nom, poste, email } });
const client = (nom: string, o: Record<string, string> = {}): FicheProposee => ({ nature: "client", champs: { nom, email: "", telephone: "", ville: "", siret: "", ...o } });
const article = (nom: string, o: Record<string, string> = {}): FicheProposee => ({ nature: "article", champs: { nom, reference: "", prix: "", unite: "", ...o } });

describe("la création des fiches validées", () => {
  const fetchDOrigine = globalThis.fetch;
  let frappe: Faux;
  const brancher = (f: Faux) => {
    frappe = f;
    globalThis.fetch = (async (adresse: string | URL | Request, init?: RequestInit) => repondre(f, String(adresse), init)) as typeof fetch;
  };
  beforeEach(() => brancher(fauxFrappe()));
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  const employes = () => frappe.crees.filter((c) => c.doctype === "Employee").map((c) => c.corps);

  describe("les salariés et leur poste", () => {
    test("⚠️  un poste que le logiciel ne connaît pas est CRÉÉ, et le salarié n'est plus refusé", async () => {
      const r = await importer(cible, [salarie("Michel", "LEBRUN", "gérant"), salarie("Kévin", "MAUGER", "menuisier poseur")]);
      assert.deepEqual([r.crees, r.echecs.length], [2, 0]);
      assert.ok(frappe.postes.has("gérant") && frappe.postes.has("menuisier poseur"));
      assert.deepEqual(employes().map((e) => e.designation), ["gérant", "menuisier poseur"]);
    });

    test("le compte de service reçoit « HR User » EN PLUS de ses rôles, jamais à leur place", async () => {
      const avant = [...frappe.roles];
      await importer(cible, [salarie("Michel", "LEBRUN", "gérant")]);
      assert.deepEqual(frappe.roles, [...avant, "HR User"]);
      // Déjà posé : il n'est pas réécrit.
      frappe.journal.length = 0;
      await importer(cible, [salarie("Josiane", "LEBRUN", "compta")]);
      assert.ok(!frappe.journal.includes(`PUT User/${SERVICE}`));
    });

    test("un poste déjà là n'est pas recréé — à la casse près, comme la base", async () => {
      await importer(cible, [salarie("Ludovic", "HAMEL", "menuisier"), salarie("Paul", "HENRY", "menuisier")]);
      assert.equal(frappe.journal.filter((l) => l === "POST Designation").length, 0);
      assert.deepEqual(employes().map((e) => e.designation), ["menuisier", "menuisier"]);
    });

    test("les postes se lisent en UNE requête : une barre oblique ne tient pas dans l'adresse d'un document", async () => {
      await importer(cible, [salarie("Josiane", "LEBRUN", "secrétariat / compta"), salarie("Michel", "LEBRUN", "gérant"), salarie("Paul", "HENRY", "gérant")]);
      assert.equal(frappe.journal.filter((l) => l === "GET Designation").length, 1);
      assert.equal(frappe.journal.filter((l) => l === "POST Designation").length, 2, "un poste voulu deux fois n'est créé qu'une");
      assert.ok(!frappe.journal.some((l) => l.startsWith("GET Designation/")));
    });

    test("⚠️  le rôle ne se laisse pas poser : le salarié est créé SANS poste, et la réserve le dit", async () => {
      brancher(fauxFrappe({ rolesFiges: true }));
      const r = await importer(cible, [salarie("Michel", "LEBRUN", "gérant")]);
      assert.deepEqual([r.crees, r.echecs.length], [1, 0]);
      assert.equal(employes()[0].designation, undefined);
      assert.match(r.reserves[0].raison, /^Poste « gérant » non repris : choisissez-le dans sa fiche\. /);
    });

    test("un seul poste refusé ne prive pas les autres salariés du leur", async () => {
      brancher(fauxFrappe({ posteRefuse: "chef d'atelier" }));
      const r = await importer(cible, [salarie("Thierry", "LEPETIT", "chef d'atelier"), salarie("Michel", "LEBRUN", "gérant")]);
      assert.equal(r.crees, 2);
      assert.deepEqual(employes().map((e) => e.designation), [undefined, "gérant"]);
      assert.deepEqual(r.reserves.map((x) => /non repris/.test(x.raison)), [true, false]);
    });

    test("⚠️  la société du site part avec le salarié — sans elle Frappe le refuse", async () => {
      await importer(cible, [salarie("Michel", "LEBRUN")]);
      assert.equal(employes()[0].company, "Atelier Essai");
      brancher(fauxFrappe({ societesIllisibles: true }));
      const r = await importer(cible, [salarie("Michel", "LEBRUN")]);
      assert.deepEqual([r.crees, r.echecs.length, r.reserves.length], [0, 1, 0]);
      assert.deepEqual(r.echecs[0], { nom: "Michel LEBRUN", raison: "Un champ obligatoire manque pour ce type de fiche." });
    });

    test("l'adresse de la fiche est l'adresse PROFESSIONNELLE", async () => {
      await importer(cible, [salarie("Sandrine", "OZENNE", "", "sandrine@atelier.example")]);
      assert.equal(employes()[0].company_email, "sandrine@atelier.example");
      assert.equal(employes()[0].personal_email, undefined);
    });

    test("⚠️  chaque salarié créé est dit « à compléter » : son genre et ses dates sont provisoires", async () => {
      const r = await importer(cible, [salarie("Michel", "LEBRUN", "gérant"), client("Garage du Pont")]);
      assert.deepEqual(r.reserves, [{ nom: "Michel LEBRUN", raison: "Genre, date de naissance et date d'entrée sont provisoires : à corriger dans sa fiche." }]);
      assert.deepEqual([employes()[0].gender, employes()[0].date_of_birth], ["Ne se prononce pas", "1990-01-01"]);
    });

    test("un salarié sans poste ne demande ni rôle ni liste des postes", async () => {
      await importer(cible, [salarie("Amandine", "VOISIN")]);
      assert.ok(!frappe.journal.some((l) => l.includes("Designation") || l.includes("User")));
      assert.equal(frappe.roles.includes("HR User"), false);
    });

    test("sans salarié, rien n'est demandé au logiciel RH", async () => {
      await importer(cible, [client("Garage du Pont"), article("Pose fenêtre")]);
      assert.deepEqual(frappe.journal, ["POST Customer", "POST Item"]);
    });
  });

  describe("les clients, les articles, et ce qu'on dit d'un refus", () => {
    test("⚠️  un nom qui commence par une civilité est un particulier ; les autres, des sociétés", async () => {
      const noms = ["M. Tostain", "Mme Guérin", "M. et Mme LEFEVRE", "Dr Marchand", "Famille Hébert", "Mlle Roussel", "Mme Vve Lecoq", "Madame Anquetil"];
      const societes = ["SARL LEMOINE CHARPENTE", "Maison de retraite Les Tamaris", "Menuiserie Dr. Bois", "POULAIN (le fils)", "Mmes et Cie"];
      await importer(cible, [...noms, ...societes].map((n) => client(n)));
      const types = Object.fromEntries(frappe.crees.map((c) => [c.corps.customer_name, c.corps.customer_type]));
      for (const n of noms) assert.equal(types[n], "Individual", n);
      for (const n of societes) assert.equal(types[n], "Company", n);
    });

    test("ce qui est vide n'est pas envoyé ; le SIRET part dans le numéro de TVA", async () => {
      await importer(cible, [client("Garage du Pont", { telephone: "02 61 91 10 02", siret: "41234567800010" })]);
      assert.deepEqual(frappe.crees[0].corps, { customer_name: "Garage du Pont", customer_type: "Company", mobile_no: "02 61 91 10 02", tax_id: "41234567800010" });
    });

    test("l'unité française devient celle du logiciel, « m² » compris", async () => {
      await importer(cible, [article("Vitrification", { unite: "m²", prix: "28" }), article("Main d'œuvre", { unite: "heure", prix: "42.5" }), article("Escalier", { unite: "forfait" })]);
      assert.deepEqual(frappe.crees.map((c) => [c.corps.stock_uom, c.corps.standard_rate]), [["Square Meter", 28], ["Hour", 42.5], ["Unit", undefined]]);
    });

    test("un refus est dit en clair, sans nom d'exception", async () => {
      const r = await importer(cible, [client("Garage du Pont"), client("Garage du Pont")]);
      assert.deepEqual([r.crees, r.echecs], [1, [{ nom: "Garage du Pont", raison: "Une fiche portant ce nom existe déjà." }]]);
    });

    test("un lien introuvable nomme ce qui manque, sans « Frappe a répondu 417 »", () => {
      const source = readFileSync(path.resolve(import.meta.dirname, "..", "src", "lib", "onboarding", "import.ts"), "utf8");
      assert.match(source, /\.replace\(\/\^Frappe a répondu \\d\+\\s\*\[—-\]\\s\*\/i, ""\)/);
      assert.match(source, /if \(\/LinkValidationError\|Impossible de trouver\|Could not find\/i\.test\(message\)\)/);
    });

    test("une fiche refusée n'empêche pas les suivantes", async () => {
      const r = await importer(cible, [client("A et B"), client("A et B"), client("Autre"), salarie("Michel", "LEBRUN")]);
      assert.deepEqual([r.crees, r.echecs.length], [3, 1]);
    });
  });

  test("l'écran montre ce qui est « à compléter », à part de ce qui est refusé", () => {
    const ecran = readFileSync(path.resolve(import.meta.dirname, "..", "src", "components", "onboarding", "assistant-parametrage.tsx"), "utf8");
    assert.match(ecran, /setBilan\(\{ \.\.\.d, reserves: d\.reserves \?\? \[\] \}\);/);
    assert.match(ecran, /\{bilan\.reserves\.length\} fiche\{bilan\.reserves\.length > 1 \? "s" : ""\} à compléter :/);
    assert.match(ecran, /\{bilan\.reserves\.length > 0 \? \(\s+<div className="mt-2 space-y-1 rounded-lg border/);
  });
});
