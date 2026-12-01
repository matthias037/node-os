/**
 * Essai de bout en bout contre le BAC À SABLE de SUPER PDP.
 *
 *   ./ops/essai-superpdp.sh               valide trois factures, envoie la première
 *   ./ops/essai-superpdp.sh --sans-envoi  s'arrête après la validation
 *
 * ── Ce que cet essai prouve ─────────────────────────────────────────────────
 *
 * `lib/facturation-electronique` a été écrit d'après la norme et le schéma de
 * l'API, sans jamais avoir été confronté au validateur de la plateforme. Deux
 * choix restaient des hypothèses : les cadres de facturation (`S1`, `B1`…) et
 * les trois mentions légales passées en notes codées (PMD, PMT, AAB). Cet essai
 * fait juger NOS factures — la vraie facture et le vrai avoir de test1, plus
 * une facture en franchise de TVA — par LEURS schematrons, puis en envoie une
 * de Burger Queen à Tricatel et constate qu'elle arrive.
 *
 * ── Les identités viennent de la plateforme, le reste vient de nous ─────────
 *
 * En bac à sable les entreprises fictives n'ont pas de SIREN : leur numéro est
 * de schéma `sandbox` et leur adresse de facturation a la forme
 * `315143296_XXX` (FAQ de la plateforme), que notre contrôle de clé de Luhn
 * refuserait à juste titre. On demande donc à la plateforme sa facture de
 * référence, on lui emprunte le VENDEUR et l'ACHETEUR, et on y met NOS lignes,
 * NOTRE TVA, NOS totaux, NOS notes. C'est exactement la part qu'il faut juger.
 *
 * ── Aucun secret ne s'affiche ni ne s'écrit ─────────────────────────────────
 *
 * Les quatre identifiants arrivent par l'environnement du processus, posés par
 * `ops/essai-superpdp.sh` qui les demande sans écho. Ni eux ni les jetons ne
 * sont jamais imprimés, et les fichiers déposés dans le dossier temporaire ne
 * contiennent que des factures fictives.
 *
 * ⚠️  L'essai REFUSE de continuer si l'une des deux entreprises n'est pas en
 *     bac à sable : une clé de production enverrait une vraie facture.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { controlerFacture, versEnInvoice } from "@/lib/facturation-electronique/en16931";
import {
  depuisSalesInvoice,
  type SalesInvoiceErpnext,
} from "@/lib/facturation-electronique/depuis-erpnext";

const API = "https://api.superpdp.tech";
const SANS_ENVOI = process.argv.includes("--sans-envoi");
const DOSSIER = path.join(tmpdir(), "nodeos-superpdp");
mkdirSync(DOSSIER, { recursive: true });

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ── Journal de l'essai ──────────────────────────────────────────────────────
//
// Tout ce qui s'affiche est aussi écrit dans `journal.txt`, pour que le résultat
// se relise sans avoir à recopier le terminal. Rien de secret n'y entre : ce
// script n'imprime jamais ni identifiant secret ni jeton.
const JOURNAL = path.join(DOSSIER, "journal.txt");
writeFileSync(JOURNAL, `essai du ${new Date().toISOString()}\n`);
for (const voie of ["log", "error"] as const) {
  const origine = console[voie].bind(console);
  console[voie] = (...morceaux: unknown[]) => {
    origine(...morceaux);
    appendFileSync(JOURNAL, morceaux.map(String).join(" ") + "\n");
  };
}

function exiger(nom: string): string {
  const v = (process.env[nom] ?? "").trim();
  if (!v) {
    console.error(`✘ ${nom} est absent. Lancez l'essai par ./ops/essai-superpdp.sh.`);
    process.exit(1);
  }
  return v;
}

function titre(t: string) {
  console.log(`\n── ${t} ${"─".repeat(Math.max(0, 70 - t.length))}`);
}

/** Échec d'un appel : le statut et le corps, jamais les en-têtes. */
async function echec(etape: string, r: Response): Promise<never> {
  const corps = (await r.text()).slice(0, 1200);
  console.error(`✘ ${etape} → HTTP ${r.status}\n${corps}`);
  process.exit(1);
}

async function jeton(id: string, secret: string, qui: string): Promise<string> {
  const corps = new URLSearchParams({ grant_type: "client_credentials" });
  // Authentification du client par en-tête, la forme que recommande OAuth 2.1…
  let r = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}`,
    },
    body: corps,
  });
  // … et, si le serveur ne l'entend pas ainsi, par le corps.
  if (r.status === 400 || r.status === 401) {
    r = await fetch(`${API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: id,
        client_secret: secret,
      }),
    });
  }
  if (!r.ok) await echec(`jeton de ${qui}`, r);
  const j = (await r.json()) as Json;
  if (!j.access_token) {
    console.error(`✘ jeton de ${qui} : la réponse ne porte pas d'access_token.`);
    process.exit(1);
  }
  console.log(`✔ jeton de ${qui} obtenu (valide ${j.expires_in ?? "?"} s)`);
  return j.access_token as string;
}

async function lire(chemin: string, tk: string, etape: string): Promise<Json> {
  const r = await fetch(`${API}${chemin}`, { headers: { Authorization: `Bearer ${tk}` } });
  if (!r.ok) await echec(etape, r);
  return (await r.json()) as Json;
}

/** Notre JSON → le format demandé, par la plateforme. Rend le corps brut. */
async function convertir(doc: Json, vers: string, tk: string, etape: string): Promise<string> {
  const r = await fetch(`${API}/v1.beta/invoices/convert?from=en16931&to=${vers}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
    body: JSON.stringify(doc),
  });
  if (!r.ok) await echec(etape, r);
  return await r.text();
}

async function valider(xml: string, nom: string, tk: string): Promise<boolean> {
  const forme = new FormData();
  forme.append("file_name", new Blob([xml], { type: "application/xml" }), nom);
  const r = await fetch(`${API}/v1.beta/validation_reports`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tk}` },
    body: forme,
  });
  if (!r.ok) await echec(`validation de ${nom}`, r);
  const rapport = (await r.json()) as Json;
  writeFileSync(path.join(DOSSIER, `${nom}.rapport.json`), JSON.stringify(rapport, null, 2));
  let tousValides = true;
  for (const rep of rapport.data ?? []) {
    console.log(
      `${rep.is_valid ? "✔" : "✘"} ${nom} — format ${rep.format}, niveau ${rep.conformance_level}${rep.error ? `, erreur : ${rep.error}` : ""}`,
    );
    if (!rep.is_valid) tousValides = false;
    for (const sous of rep.subreports ?? []) {
      const n = (sous.failures ?? []).length;
      console.log(`    ${n === 0 ? "✔" : "✘"} ${sous.validator} : ${sous.checks_count} contrôles, ${n} échec(s)`);
      for (const f of (sous.failures ?? []).slice(0, 12)) {
        console.log(`        · ${String(f.message).slice(0, 260)}`);
        if (f.location) console.log(`          ↳ ${String(f.location).slice(0, 160)}`);
      }
    }
  }
  return tousValides;
}

// ── Les pièces : de VRAIES factures de test1 (relevées le 17/09/2026) ───────
const FACTURE: SalesInvoiceErpnext = {
  name: "",
  posting_date: new Date().toISOString().slice(0, 10),
  due_date: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
  currency: "EUR",
  is_return: 0,
  net_total: 1200,
  total_taxes_and_charges: 240,
  grand_total: 1440,
  outstanding_amount: 1440,
  items: [
    { item_code: "TEST-PRESTA", item_name: "Prestation test", description: "Prestation test", qty: 1, uom: "Unit", net_rate: 1200, net_amount: 1200, item_tax_rate: "{}" },
  ],
  taxes: [{ charge_type: "On Net Total", rate: 20, tax_amount: 240 }],
};
const AVOIR: SalesInvoiceErpnext = {
  ...FACTURE,
  is_return: 1,
  net_total: -1000,
  total_taxes_and_charges: -200,
  grand_total: -1200,
  outstanding_amount: -1200,
  items: [
    { item_code: "TEST-PRESTA", item_name: "Prestation test", description: "Prestation test", qty: -2, uom: "Unit", net_rate: 500, net_amount: -1000, item_tax_rate: "{}" },
  ],
  taxes: [{ charge_type: "On Net Total", rate: 20, tax_amount: -200 }],
};
const FRANCHISE: SalesInvoiceErpnext = {
  ...FACTURE,
  total_taxes_and_charges: 0,
  grand_total: 1200,
  outstanding_amount: 1200,
  taxes: [],
};

// Parties factices : elles ne servent qu'à passer NOTRE contrôle ; le document
// envoyé porte les identités de la plateforme (voir l'en-tête).
const FICTIF = {
  vendeur: { nom: "Vendeur", siren: "853322915", adresse: { pays: "FR" } },
  acheteur: { nom: "Acheteur", siren: "303265045", adresse: { pays: "FR" } },
  nature: "services" as const,
};

const horodatage = new Date().toISOString().replace(/\D/g, "").slice(0, 14);

function preparer(doc: SalesInvoiceErpnext, suffixe: string, reference: Json, extra: Partial<Parameters<typeof depuisSalesInvoice>[1]> = {}): Json {
  const numero = `NODEOS-${horodatage}-${suffixe}`;
  const f = depuisSalesInvoice(
    { ...doc, name: numero, return_against: doc.is_return ? `NODEOS-${horodatage}-F` : null },
    { ...FICTIF, ...extra, dateFactureOrigine: doc.posting_date },
  );
  const pb = controlerFacture(f);
  if (pb.length) {
    console.error(`✘ ${numero} refusée par NOTRE contrôle :\n   ${pb.join("\n   ")}`);
    process.exit(1);
  }
  const en = versEnInvoice(f) as Json;
  en.seller = reference.seller;
  en.buyer = reference.buyer;
  return en;
}

// ── Déroulé ─────────────────────────────────────────────────────────────────
titre("1. Connexion des deux entreprises fictives");
const tkVendeur = await jeton(exiger("SUPERPDP_VENDEUR_ID"), exiger("SUPERPDP_VENDEUR_SECRET"), "l'entreprise qui vend");
const tkAcheteur = await jeton(exiger("SUPERPDP_ACHETEUR_ID"), exiger("SUPERPDP_ACHETEUR_SECRET"), "l'entreprise qui achète");

const vendeur = await lire("/v1.beta/companies/me", tkVendeur, "entreprise qui vend");
const acheteur = await lire("/v1.beta/companies/me", tkAcheteur, "entreprise qui achète");
for (const [role, c] of [["vend", vendeur], ["achète", acheteur]] as const) {
  console.log(`  ${role} : ${c.formal_name} — n° ${c.number} (${c.number_scheme}), environnement ${c.env}, TVA ${JSON.stringify(c.vat_regime)}`);
}
if (vendeur.env !== "sandbox" || acheteur.env !== "sandbox") {
  console.error("✘ ARRÊT : l'une des entreprises n'est PAS en bac à sable. Cet essai n'envoie jamais rien en production.");
  process.exit(1);
}

titre("2. Adresses de réception de l'acheteur dans l'annuaire");
const annuaire = await lire("/v1.beta/directory_entries", tkAcheteur, "annuaire de l'acheteur");
for (const e of annuaire.data ?? []) {
  console.log(`  ${e.directory} : ${e.identifier} — ${e.status}${e.is_replyto ? " (adresse de retour)" : ""}`);
}
if (!(annuaire.data ?? []).length) console.log("  (aucune ligne d'annuaire : la réception n'est pas ouverte pour cette entreprise)");

titre("3. La facture de référence de la plateforme");
const rRef = await fetch(`${API}/v1.beta/invoices/generate_test_invoice?format=en16931`, {
  headers: { Authorization: `Bearer ${tkVendeur}` },
});
if (!rRef.ok) await echec("facture de référence", rRef);
const reference = (await rRef.json()) as Json;
writeFileSync(path.join(DOSSIER, "reference.en16931.json"), JSON.stringify(reference, null, 2));
console.log(`  cadre (BT-23)        : ${reference.process_control?.business_process_type ?? "—"}`);
console.log(`  spécification (BT-24): ${reference.process_control?.specification_identifier ?? "—"}`);
console.log(`  vendeur              : ${reference.seller?.name} — adresse ${JSON.stringify(reference.seller?.electronic_address)} — immatriculation ${JSON.stringify(reference.seller?.legal_registration_identifier)}`);
console.log(`  acheteur             : ${reference.buyer?.name} — adresse ${JSON.stringify(reference.buyer?.electronic_address)} — immatriculation ${JSON.stringify(reference.buyer?.legal_registration_identifier)}`);
console.log(`  notes                : ${(reference.notes ?? []).map((n: Json) => n.subject_code ?? "∅").join(", ") || "aucune"}`);
console.log(`  clés du document     : ${Object.keys(reference).join(", ")}`);
console.log(`  clés d'une ligne     : ${Object.keys(reference.lines?.[0] ?? {}).join(", ")}`);

titre("4. NOS factures, jugées par LEUR validateur");
const pieces: Array<[string, Json]> = [
  ["facture", preparer(FACTURE, "F", reference)],
  ["avoir", preparer(AVOIR, "A", reference)],
  ["franchise", preparer(FRANCHISE, "X", reference, { franchiseTva: true })],
];
const verdicts: Record<string, boolean> = {};
const xmls: Record<string, string> = {};
for (const [nom, en] of pieces) {
  writeFileSync(path.join(DOSSIER, `${nom}.en16931.json`), JSON.stringify(en, null, 2));
  const xml = await convertir(en, "cii", tkVendeur, `conversion de ${nom}`);
  writeFileSync(path.join(DOSSIER, `${nom}.cii.xml`), xml);
  xmls[nom] = xml;
  if (!xml.trimStart().startsWith("<")) {
    console.log(`✘ ${nom} : la conversion n'a pas rendu du XML (début : ${xml.slice(0, 120)})`);
    verdicts[nom] = false;
    continue;
  }
  verdicts[nom] = await valider(xml, `${nom}.cii.xml`, tkVendeur);
}

titre("5. Envoi de la facture, et arrivée chez l'acheteur");
if (SANS_ENVOI) {
  console.log("  (envoi sauté : --sans-envoi)");
} else if (!verdicts.facture) {
  console.log("  (envoi sauté : la facture n'a pas passé la validation)");
} else {
  const numero = String(pieces[0][1].number);
  const r = await fetch(`${API}/v1.beta/invoices?external_id=${encodeURIComponent(numero)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tkVendeur}`, "Content-Type": "application/xml" },
    body: xmls.facture,
  });
  if (!r.ok) await echec("envoi de la facture", r);
  const envoyee = (await r.json()) as Json;
  console.log(`✔ déposée : identifiant ${envoyee.id}, règle ${envoyee.processing_rule ?? "—"}`);
  const vus = new Set<string>();
  for (let tour = 0; tour < 10; tour += 1) {
    await new Promise((f) => setTimeout(f, 3000));
    const ev = await lire(`/v1.beta/invoice_events?invoice_id=${envoyee.id}`, tkVendeur, "événements");
    for (const e of ev.data ?? []) {
      const cle = `${e.id}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
      console.log(`    · ${e.status_code} — ${e.status_text}`);
    }
    const codes = (ev.data ?? []).map((e: Json) => e.status_code);
    if (codes.some((c: string) => /invalid|rejected|fr:20[2-9]|api:received|api:acknowledged|api:sent/.test(c))) break;
  }
  const recues = await lire("/v1.beta/invoices?direction=in&order=desc&limit=5", tkAcheteur, "factures reçues par l'acheteur");
  for (const i of (recues.data ?? []).slice(0, 5)) {
    console.log(`    · reçue n° ${i.id} le ${String(i.created_at).slice(0, 19)} — ${JSON.stringify(i.en_invoice ?? {}).slice(0, 160)}`);
  }
  const trouvee = (recues.data ?? []).find((i: Json) => JSON.stringify(i.en_invoice ?? {}).includes(numero));
  console.log(
    trouvee
      ? `✔ reçue par ${acheteur.formal_name} : identifiant ${trouvee.id}, ${trouvee.en_invoice?.totals?.total_with_vat ?? "?"} TTC`
      : `… pas encore visible chez ${acheteur.formal_name} (${recues.count ?? "?"} facture(s) reçue(s) au total) — l'acheminement est asynchrone`,
  );
}

titre("Bilan");
for (const [nom, ok] of Object.entries(verdicts)) console.log(`  ${ok ? "✔" : "✘"} ${nom}`);
console.log(`\n  Pièces et rapports déposés dans ${DOSSIER}`);
process.exit(Object.values(verdicts).every(Boolean) ? 0 : 2);
