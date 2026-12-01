import "server-only";

import { planAllows, type PlanId } from "@/config/plans";
import type { InstantaneInterne } from "@/lib/marketseek/types";

/**
 * L'instantané des données de l'entreprise, pris AU LANCEMENT de l'étude.
 *
 * ── Pourquoi au lancement, et avec la session de la personne ────────────────
 *
 * Les étapes de l'étude s'exécutent en arrière-plan, sans session. Lire les
 * factures et le pipeline à ce moment-là exigerait une clé — et donnerait à un
 * traitement de fond des droits que la personne n'a peut-être pas. On lit donc
 * ICI, dans la requête de lancement, avec le cookie de la personne : ses
 * permissions Frappe, jamais plus. Un commercial sans accès aux factures lance
 * une étude sans chiffres de facturation, et le rapport le dit.
 *
 * ── Ce qu'on lit, et pourquoi c'est peu ─────────────────────────────────────
 *
 * Douze mois de facturation, les huit premiers clients et articles, le pipeline
 * par état, deux comptages. C'est ce qui permet à la synthèse de dire « vos
 * trois premiers clients font 60 % de votre activité » face à un marché — pas
 * de faire de l'analyse comptable. Tout est agrégé côté Frappe ; aucune ligne
 * de facture ne transite.
 *
 * ⚠️  Chaque lecture est indépendante et peut échouer sans faire échouer les
 *     autres : un forfait sans CRM, un droit manquant, une table vide donnent
 *     un instantané partiel, et `lectures` dit ce qui a pu être lu.
 */

async function lire<T>(
  base: string,
  site: string | null,
  sid: string,
  chemin: string,
): Promise<T | null> {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), 8_000);
  try {
    const r = await fetch(`${base}${chemin}`, {
      headers: {
        Accept: "application/json",
        Cookie: `sid=${sid}`,
        ...(site ? { "X-Frappe-Site-Name": site } : {}),
      },
      cache: "no-store",
      signal: controle.signal,
    });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}

function ressource(
  doctype: string,
  champs: string[],
  filtres: unknown[],
  options: { groupBy?: string; orderBy?: string; limite?: number; parent?: string } = {},
): string {
  const p = new URLSearchParams();
  p.set("fields", JSON.stringify(champs));
  p.set("filters", JSON.stringify(filtres));
  if (options.groupBy) p.set("group_by", options.groupBy);
  if (options.orderBy) p.set("order_by", options.orderBy);
  if (options.parent) p.set("parent", options.parent);
  p.set("limit_page_length", String(options.limite ?? 8));
  return `/api/resource/${encodeURIComponent(doctype)}?${p.toString()}`;
}

function ilYAUnAn(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return d.toISOString().slice(0, 10);
}

export async function instantaneInterne(params: {
  plan: PlanId;
  base: string;
  site: string | null;
  sid: string;
}): Promise<InstantaneInterne | null> {
  const { plan, base, site, sid } = params;
  const avecErp = planAllows(plan, "erp");
  const avecCrm = planAllows(plan, "crm");
  if (!avecErp && !avecCrm) return null;

  const depuis = ilYAUnAn();
  const lectures: string[] = [];
  const instantane: InstantaneInterne = {
    periode: "12 derniers mois",
    facturation: null,
    topClients: [],
    topArticles: [],
    pipeline: [],
    nbClients: null,
    nbPistes: null,
    lectures,
  };

  type Lignes<T> = { data?: T[] };

  const taches: Array<Promise<void>> = [];

  if (avecErp) {
    taches.push(
      (async () => {
        const r = await lire<Lignes<{ n?: number; somme?: number | null }>>(
          base, site, sid,
          ressource("Sales Invoice", ["count(name) as n", "sum(grand_total) as somme"],
            [["docstatus", "=", 1], ["posting_date", ">=", depuis]], { limite: 1 }),
        );
        if (r?.data?.[0]) {
          instantane.facturation = { n: Number(r.data[0].n ?? 0), total: Number(r.data[0].somme ?? 0) };
          lectures.push("factures de vente");
        }
      })(),
      (async () => {
        const r = await lire<Lignes<{ customer_name?: string; customer?: string; somme?: number }>>(
          base, site, sid,
          ressource("Sales Invoice", ["customer", "customer_name", "sum(grand_total) as somme"],
            [["docstatus", "=", 1], ["posting_date", ">=", depuis]],
            { groupBy: "customer", orderBy: "somme desc", limite: 8 }),
        );
        if (r?.data?.length) {
          instantane.topClients = r.data
            .map((l) => ({ nom: String(l.customer_name ?? l.customer ?? ""), montant: Number(l.somme ?? 0) }))
            .filter((l) => l.nom);
          lectures.push("principaux clients");
        }
      })(),
      (async () => {
        const r = await lire<Lignes<{ item_name?: string; item_code?: string; somme?: number }>>(
          base, site, sid,
          ressource("Sales Invoice Item", ["item_code", "item_name", "sum(amount) as somme"],
            [["docstatus", "=", 1]],
            { groupBy: "item_code", orderBy: "somme desc", limite: 8, parent: "Sales Invoice" }),
        );
        if (r?.data?.length) {
          instantane.topArticles = r.data
            .map((l) => ({ nom: String(l.item_name ?? l.item_code ?? ""), montant: Number(l.somme ?? 0) }))
            .filter((l) => l.nom);
          lectures.push("articles vendus");
        }
      })(),
      (async () => {
        const r = await lire<Lignes<{ n?: number }>>(
          base, site, sid, ressource("Customer", ["count(name) as n"], [], { limite: 1 }),
        );
        if (r?.data?.[0]) {
          instantane.nbClients = Number(r.data[0].n ?? 0);
          lectures.push("clients");
        }
      })(),
    );
  }

  if (avecCrm) {
    taches.push(
      (async () => {
        const r = await lire<Lignes<{ status?: string; n?: number; somme?: number | null }>>(
          base, site, sid,
          ressource("CRM Deal", ["status", "count(name) as n", "sum(expected_deal_value) as somme"], [],
            { groupBy: "status", limite: 12 }),
        );
        if (r?.data?.length) {
          instantane.pipeline = r.data
            .map((l) => ({ etat: String(l.status ?? ""), n: Number(l.n ?? 0), montant: Number(l.somme ?? 0) }))
            .filter((l) => l.etat);
          lectures.push("affaires du CRM");
        }
      })(),
      (async () => {
        const r = await lire<Lignes<{ n?: number }>>(
          base, site, sid, ressource("CRM Lead", ["count(name) as n"], [], { limite: 1 }),
        );
        if (r?.data?.[0]) {
          instantane.nbPistes = Number(r.data[0].n ?? 0);
          lectures.push("pistes du CRM");
        }
      })(),
    );
  }

  await Promise.allSettled(taches);

  // Rien n'a pu être lu : pas d'instantané du tout, plutôt qu'une coquille vide
  // que la synthèse prendrait pour « l'entreprise n'a aucune activité ».
  return lectures.length > 0 ? instantane : null;
}
