import "server-only";

import type { EnTetesExecution } from "@/lib/autopilot/identite";

/**
 * Lire Frappe au nom de quelqu'un — jamais avec le compte de service.
 *
 * Deux façons d'être quelqu'un : le cookie de session de la personne qui
 * regarde l'écran (l'aperçu de l'audience), ou la clé d'API du créateur de la
 * séquence (la passe, la nuit, sans session). Les deux donnent les mêmes
 * en-têtes à ce module, qui ne sait rien d'autre.
 */

export interface Lecteur {
  base: string;
  entetes: Record<string, string>;
}

export function lecteurDeSession(base: string, site: string | null, sid: string): Lecteur {
  return {
    base,
    entetes: {
      Cookie: `sid=${sid}`,
      ...(site ? { "X-Frappe-Site-Name": site } : {}),
    },
  };
}

export function lecteurDeCle(base: string, entetes: EnTetesExecution): Lecteur {
  return { base, entetes: { ...entetes } };
}

export class LectureFrappeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LectureFrappeError";
  }
}

async function lire<T>(l: Lecteur, chemin: string): Promise<T> {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), 12_000);
  try {
    const r = await fetch(`${l.base}${chemin}`, {
      headers: { Accept: "application/json", ...l.entetes },
      cache: "no-store",
      signal: controle.signal,
    });
    if (!r.ok) {
      throw new LectureFrappeError(`Frappe a répondu HTTP ${r.status} sur ${chemin.split("?")[0]}.`);
    }
    return (await r.json()) as T;
  } catch (err) {
    if (err instanceof LectureFrappeError) throw err;
    throw new LectureFrappeError(err instanceof Error ? err.message : "lecture impossible");
  } finally {
    clearTimeout(minuteur);
  }
}

function ressource(
  doctype: string,
  champs: string[],
  filtres: unknown[],
  options: { groupBy?: string; orderBy?: string; limite?: number } = {},
): string {
  const p = new URLSearchParams();
  p.set("fields", JSON.stringify(champs));
  p.set("filters", JSON.stringify(filtres));
  if (options.groupBy) p.set("group_by", options.groupBy);
  if (options.orderBy) p.set("order_by", options.orderBy);
  p.set("limit_page_length", String(options.limite ?? 200));
  return `/api/resource/${encodeURIComponent(doctype)}?${p.toString()}`;
}

/** Les lignes d'un doctype, ou une erreur explicite. */
export async function lireLignes<T extends Record<string, unknown>>(
  l: Lecteur,
  doctype: string,
  champs: string[],
  filtres: unknown[],
  options: { groupBy?: string; orderBy?: string; limite?: number } = {},
): Promise<T[]> {
  const r = await lire<{ data?: T[] }>(l, ressource(doctype, champs, filtres, options));
  return r.data ?? [];
}

/** « AAAA-MM-JJ » il y a N jours, pour les filtres de date de Frappe. */
export function ilYA(jours: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - Math.max(0, Math.round(jours)));
  return d.toISOString().slice(0, 10);
}

/** « AAAA-MM-JJ HH:MM:SS » d'un instant, en UTC — le format des datetimes Frappe. */
export function horodatageFrappe(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}
