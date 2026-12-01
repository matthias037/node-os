import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { completerJours, jourISO, type PointSerie } from "@/lib/admin/jours";

/**
 * Les séries PAR JOUR de l'exploitation, hors fréquentation du site (qui a
 * son propre module) : inscriptions, revenu figé par l'instantané, coût de
 * l'IA, écrans ouverts et entreprises actives, temps passé.
 *
 * Une seule lecture pour toutes : les pages qui en ont besoin en lisent une
 * ou deux, et l'aller-retour reste unique. Chaque série couvre chaque jour
 * de la fenêtre, à zéro quand rien ne s'est passé — voir `lib/admin/jours.ts`.
 *
 * ⚠️  Ce qu'elles valent : les inscriptions sont MESURÉES (`tenants.created_at`,
 *     une entreprise supprimée ne s'y voit plus) ; le revenu est celui des
 *     entreprises ABONNÉES dans l'instantané quotidien (THÉORIQUE : le tarif de
 *     leur forfait, pas l'encaissé ; figé au jour le jour, et absent avant le
 *     01/09/2026) ; le coût IA est MESURÉ au jeton ; les écrans
 *     ouverts comptent des entreprises, jamais des personnes.
 */

export const FENETRES_SERIES = [7, 30, 90, 365] as const;

export interface PointRevenu {
  jour: string;
  /** Le revenu des entreprises ABONNÉES ce jour-là — voir `lib/admin/revenu.ts`. */
  mrrCents: number;
  /** Le tarif public des forfaits accordés sans abonnement : jamais perçu, dit pour mémoire. */
  accordeCents: number;
  /** Entreprises photographiées ce jour-là. */
  entreprises: number;
  /** Dont sur un forfait payant avec abonnement enregistré. */
  abonnees: number;
  sieges: number;
}

export interface SeriesExploitation {
  jours: number;
  aujourdhui: string;
  /** Nouvelles entreprises par jour. */
  inscriptions: PointSerie[];
  /** Le revenu de chaque jour photographié — vide avant la première photo. */
  revenu: PointRevenu[];
  /** Coût IA par jour (`valeur` en euros, `secondaire` = appels). */
  coutIa: PointSerie[];
  /** Écrans ouverts par jour (`valeur` = vues, `secondaire` = entreprises actives). */
  ecrans: PointSerie[];
  /** Tickets de support ouverts par jour. */
  tickets: PointSerie[];
  /**
   * Temps passé dans NØDE OS par jour (`valeur` en minutes actives, toutes
   * entreprises ; `secondaire` = personnes actives, au moins). Vide tant que la
   * migration 101 n'est pas passée — `tempsDisponible` le dit.
   */
  temps: PointSerie[];
  tempsDisponible: boolean;
  /** Les entreprises qui passent le plus de temps sur la fenêtre — des noms d'entreprises, jamais de personnes. */
  tempsParEntreprise: Array<{ entreprise: string; minutes: number; joursActifs: number; personnesMax: number }>;
}

export async function chargerSeries(jours: number): Promise<SeriesExploitation> {
  return withAdminRead(async (tx) => {
    const n = (v: string | null | undefined) => Number(v ?? 0) || 0;
    const aujourdhui = jourISO(new Date());

    const { rows: inscriptions } = await tx.query<{ jour: string; n: string }>(
      `SELECT (created_at AT TIME ZONE 'Europe/Paris')::date::text AS jour, count(*)::text AS n
         FROM tenants
        WHERE created_at > now() - ($1::int || ' days')::interval
        GROUP BY 1 ORDER BY 1`,
      [jours],
    );

    const { rows: revenu } = await tx.query<{
      jour: string;
      mrr: string;
      accorde: string;
      entreprises: string;
      abonnees: string;
      sieges: string;
    }>(
      // ⚠️  Seules les lignes ABONNÉES font un revenu. La somme de toutes les
      //     lignes comptait les forfaits accordés par l'exploitant : 675 € par
      //     mois affichés le 04/10/2026, sans un seul abonnement.
      `SELECT jour::text AS jour,
              coalesce(sum(mrr_cents) FILTER (WHERE avec_abonnement), 0)::text AS mrr,
              coalesce(sum(mrr_cents) FILTER (WHERE NOT avec_abonnement), 0)::text AS accorde,
              count(*)::text AS entreprises,
              count(*) FILTER (WHERE avec_abonnement)::text AS abonnees,
              sum(sieges)::text AS sieges
         FROM instantanes_abonnement
        WHERE jour > current_date - $1::int
        GROUP BY jour ORDER BY jour`,
      [jours],
    );

    const { rows: coutIa } = await tx.query<{ jour: string; micros: string; appels: string }>(
      `SELECT (created_at AT TIME ZONE 'Europe/Paris')::date::text AS jour,
              sum(cost_micros)::text AS micros, count(*)::text AS appels
         FROM llm_usage
        WHERE created_at > now() - ($1::int || ' days')::interval
        GROUP BY 1 ORDER BY 1`,
      [jours],
    );

    const { rows: ecrans } = await tx.query<{ jour: string; vues: string; entreprises: string }>(
      `SELECT jour::text AS jour, sum(vues)::text AS vues,
              count(DISTINCT tenant_id)::text AS entreprises
         FROM vues_ecrans
        WHERE jour > current_date - $1::int
        GROUP BY jour ORDER BY jour`,
      [jours],
    );

    const { rows: tickets } = await tx.query<{ jour: string; n: string }>(
      `SELECT (cree_le AT TIME ZONE 'Europe/Paris')::date::text AS jour, count(*)::text AS n
         FROM support_tickets
        WHERE cree_le > now() - ($1::int || ' days')::interval
        GROUP BY 1 ORDER BY 1`,
      [jours],
    );

    // ── Le temps passé (migration 101) ──────────────────────────────────────
    //
    // ⚠️  Lu seulement si la table existe : livrer le code avant la migration ne
    //     doit pas faire tomber TOUTES les séries de /admin avec elle.
    const { rows: tableTemps } = await tx.query<{ existe: boolean }>(
      "SELECT to_regclass('public.temps_utilisation') IS NOT NULL AS existe",
    );
    const tempsDisponible = Boolean(tableTemps[0]?.existe);
    let temps: { jour: string; minutes: string; personnes: string }[] = [];
    let tempsParEntreprise: { entreprise: string; minutes: string; jours: string; personnes: string }[] = [];
    if (tempsDisponible) {
      ({ rows: temps } = await tx.query(
        `SELECT jour::text AS jour, sum(minutes)::text AS minutes, sum(personnes)::text AS personnes
           FROM temps_utilisation
          WHERE jour > current_date - $1::int
          GROUP BY jour ORDER BY jour`,
        [jours],
      ));
      ({ rows: tempsParEntreprise } = await tx.query(
        `SELECT t.name AS entreprise, sum(u.minutes)::text AS minutes,
                count(*) FILTER (WHERE u.minutes > 0)::text AS jours,
                max(u.personnes)::text AS personnes
           FROM temps_utilisation u JOIN tenants t ON t.id = u.tenant_id
          WHERE u.jour > current_date - $1::int
          GROUP BY t.id, t.name
          ORDER BY sum(u.minutes) DESC, t.name
          LIMIT 20`,
        [jours],
      ));
    }

    return {
      jours,
      aujourdhui,
      inscriptions: completerJours(
        inscriptions.map((r) => ({ jour: r.jour, valeur: n(r.n) })),
        jours,
        aujourdhui,
      ),
      revenu: revenu.map((r) => ({
        jour: r.jour,
        mrrCents: n(r.mrr),
        accordeCents: n(r.accorde),
        entreprises: n(r.entreprises),
        abonnees: n(r.abonnees),
        sieges: n(r.sieges),
      })),
      coutIa: completerJours(
        coutIa.map((r) => ({ jour: r.jour, valeur: n(r.micros) / 1_000_000, secondaire: n(r.appels) })),
        jours,
        aujourdhui,
      ),
      ecrans: completerJours(
        ecrans.map((r) => ({ jour: r.jour, valeur: n(r.vues), secondaire: n(r.entreprises) })),
        jours,
        aujourdhui,
      ),
      tickets: completerJours(
        tickets.map((r) => ({ jour: r.jour, valeur: n(r.n) })),
        jours,
        aujourdhui,
      ),
      temps: completerJours(
        temps.map((r) => ({ jour: r.jour, valeur: n(r.minutes), secondaire: n(r.personnes) })),
        jours,
        aujourdhui,
      ),
      tempsDisponible,
      tempsParEntreprise: tempsParEntreprise.map((r) => ({
        entreprise: r.entreprise,
        minutes: n(r.minutes),
        joursActifs: n(r.jours),
        personnesMax: n(r.personnes),
      })),
    };
  });
}
