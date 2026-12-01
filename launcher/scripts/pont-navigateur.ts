/**
 * Le pont vers le bench, partagé par les essais qui font tourner le VRAI code
 * du navigateur contre l'ERPNext du poste : `essai-atelier-frappe.mts`,
 * `essai-gpao-frappe.mts`.
 *
 * Importer ce module DOUBLE `fetch` : chaque requête que `lib/erp/api.ts`
 * enverrait au réseau est rejouée dans le bench par les fonctions que Frappe
 * appelle pour elle (`scripts/pont-frappe.py`), dans UNE transaction que
 * `fermer()` annule.
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

import { FrappeError } from "@/lib/erp/api";

export const CONTENEUR = process.env.CONTENEUR ?? "crm-frappe-1";
export const SITE = process.env.SITE ?? "node-tech.localhost";

// ── Le pont : une commande par ligne, une réponse par ligne ─────────────────

export type Reponse = { ok: true; r: unknown } | { ok: false; statut: number; corps: unknown; trace?: string };

const bench = spawn(
  "docker",
  [
    "exec", "-i",
    "-e", `SITE=${SITE}`,
    "-e", `PONT=${readFileSync(new URL("./pont-frappe.py", import.meta.url), "utf8")}`,
    CONTENEUR,
    "sh", "-c", 'cd /home/frappe/frappe-bench/sites && exec ../env/bin/python -W ignore -u -c "$PONT"',
  ],
  { stdio: ["pipe", "pipe", "pipe"] },
);
const attentes: ((r: Reponse) => void)[] = [];
let erreursDuBench = "";
bench.stderr.on("data", (d: Buffer) => {
  erreursDuBench += d.toString();
});
createInterface({ input: bench.stdout }).on("line", (ligne) => {
  if (!ligne.startsWith("@@")) return;
  attentes.shift()?.(JSON.parse(ligne.slice(2)) as Reponse);
});
bench.on("exit", () => {
  // Le pont est mort avant de répondre : on ne laisse personne attendre.
  for (const a of attentes.splice(0)) a({ ok: false, statut: 500, corps: { exception: `le pont s'est arrêté : ${erreursDuBench.slice(-600)}` } });
});

export function pont(commande: Record<string, unknown>): Promise<Reponse> {
  return new Promise((resoudre) => {
    attentes.push(resoudre);
    bench.stdin.write(`${JSON.stringify(commande)}\n`);
  });
}

export async function administrer<T>(commande: Record<string, unknown>): Promise<T> {
  const r = await pont(commande);
  if (!r.ok) throw new Error(`le pont a refusé ${String(commande.c)} : ${JSON.stringify(r.corps).slice(0, 400)}`);
  return r.r as T;
}

// ── `fetch`, doublé : chaque requête du navigateur est rejouée dans le bench ─

/** Le dernier refus de Frappe, tel qu'IL l'a levé — pour le diagnostic, jamais pour l'écran. */
let dernierRefus = "";

globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
  const brut = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
  const adresse = new URL(brut, "http://poste");
  const verbe = init?.method ?? "GET";
  const corps = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};

  // La page du Desk, où le navigateur lit son jeton : il n'y en a pas à éprouver ici.
  if (adresse.pathname === "/app") return new Response('<script>frappe.csrf_token = "sans-objet";</script>');
  // Les champs maison : posés avant l'essai par son script (ajouter une colonne
  // valide la transaction) — la route du launcher n'a donc rien à faire.
  if (adresse.pathname === "/api/erp/champs" || adresse.pathname === "/api/crm/champs") return Response.json({ pret: true });

  let commande: Record<string, unknown>;
  let enveloppe: "data" | "message";
  const ressource = /^\/api\/resource\/([^/]+)(?:\/(.+))?$/.exec(adresse.pathname);
  const methode = /^\/api\/method\/(.+)$/.exec(adresse.pathname);
  if (ressource) {
    const doctype = decodeURIComponent(ressource[1]);
    const nom = ressource[2] ? decodeURIComponent(ressource[2]) : null;
    enveloppe = "data";
    if (verbe === "GET" && nom) commande = { c: "lire", doctype, nom };
    else if (verbe === "GET") {
      // Ce que `frappe/api/v1.py` fait de la requête : `fields` est lu comme du
      // JSON, le reste part tel quel à `frappe.client.get_list`.
      const args: Record<string, unknown> = Object.fromEntries(adresse.searchParams);
      if (typeof args.fields === "string") args.fields = JSON.parse(args.fields);
      commande = { c: "lister", doctype, args };
    } else if (verbe === "POST") commande = { c: "creer", doctype, donnees: corps };
    else if (verbe === "PUT" && nom) commande = { c: "modifier", doctype, nom, donnees: corps };
    else if (verbe === "DELETE" && nom) commande = { c: "supprimer", doctype, nom };
    else throw new Error(`requête inattendue : ${verbe} ${adresse.pathname}`);
  } else if (methode) {
    enveloppe = "message";
    commande = {
      c: "methode",
      chemin: decodeURIComponent(methode[1]),
      verbe,
      args: verbe === "GET" ? Object.fromEntries(adresse.searchParams) : corps,
    };
  } else {
    throw new Error(`requête inattendue : ${verbe} ${adresse.pathname}`);
  }

  const r = await pont(commande);
  if (!r.ok) dernierRefus = r.trace ?? "";
  return r.ok ? Response.json({ [enveloppe]: r.r }) : Response.json(r.corps, { status: r.statut });
}) as typeof fetch;

// Le navigateur garde son jeton, et retire les balises d'un refus de Frappe.
const garde = new Map<string, string>();
Object.defineProperty(globalThis, "sessionStorage", {
  configurable: true,
  value: { getItem: (k: string) => garde.get(k) ?? null, setItem: (k: string, v: string) => void garde.set(k, v) },
});
Object.defineProperty(globalThis, "DOMParser", {
  configurable: true,
  value: class {
    parseFromString(html: string) {
      const texte = html
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&");
      return { body: { textContent: texte } };
    }
  },
});

// ── Les outils de l'essai ───────────────────────────────────────────────────

let reussies = 0;
export function reussites(): number {
  return reussies;
}
export async function etape(titre: string, corps: () => Promise<void>): Promise<void> {
  await corps();
  reussies += 1;
  console.log(`   ✔ ${titre}`);
}

/** Le refus attendu d'un geste : son message, tel que l'écran l'afficherait. */
export async function refus(geste: () => Promise<unknown>): Promise<string> {
  try {
    await geste();
  } catch (e) {
    if (e instanceof FrappeError) return e.message;
    throw e;
  }
  throw new Error("le geste aurait dû être refusé, et il a été accepté");
}

/** Ce que Frappe et le bench ont dit de leur dernier refus — pour le diagnostic d'un échec. */
export function diagnostic(): string {
  let t = "";
  if (dernierRefus) t += `\n── dernier refus levé par Frappe\n${dernierRefus.slice(0, 900)}`;
  if (erreursDuBench.trim()) t += `\n── sortie d'erreur du bench\n${erreursDuBench.slice(-1500)}`;
  return t;
}

/** ANNULE la transaction et ferme le pont. Vrai si l'annulation est confirmée. */
export async function fermer(): Promise<boolean> {
  const fin = await pont({ c: "fin" });
  bench.stdin.end();
  return fin.ok && fin.r === "annulé";
}
