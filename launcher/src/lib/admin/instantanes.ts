import "server-only";

import { withAdminRead, withAdminWrite } from "@/lib/db/admin";
import { isPlanId, type PlanId } from "@/config/plans";
import { tarifMensuelCents } from "@/lib/admin/revenu";

/**
 * Historique des abonnements : l'écrire, puis le lire.
 *
 * ── Ce que cette table permet, et que rien d'autre ne permettait ────────────
 *
 * `tenants` ne porte que l'état courant. Net New MRR, Quick Ratio, churn (logo
 * et revenu), NRR et GRR comparent tous un AVANT à un APRÈS — et l'avant
 * n'existait nulle part. Un instantané quotidien le fabrique.
 *
 * ── Une seule définition du MRR ─────────────────────────────────────────────
 *
 * Celle de `lib/admin/revenu.ts`, lue aussi par `overview.ts` : le tarif du
 * forfait pour les places de CETTE entreprise, un annuel ramené au mois — et
 * compté comme revenu seulement s'il y a un abonnement. Deux définitions
 * concurrentes donneraient deux chiffres, et c'est la façon la plus sûre de ne
 * plus croire ni l'un ni l'autre (c'est arrivé : 643 € ici, 675 € là, le
 * 04/10/2026).
 *
 * ⚠️  `mrr_cents` garde le TARIF de chaque entreprise, abonnée ou non : c'est
 *     `avec_abonnement`, photographié avec lui, qui dit s'il est perçu. Les
 *     lectures ne comptent donc que les lignes abonnées — et l'historique reste
 *     lisible : un forfait accordé puis payé se voit passer de l'un à l'autre.
 */

/** Un client, photographié un jour donné. */
interface Ligne {
  tenantId: string;
  plan: PlanId;
  sieges: number;
  mrrCents: number;
  avecAbonnement: boolean;
  pastDue: boolean;
}

/**
 * MRR d'un client, en centimes.
 *
 * `null` = forfait sur devis (Enterprise) : aucun montant public, donc rien à
 * compter. L'inclure à zéro le ferait disparaître du raisonnement au lieu de le
 * signaler — même choix qu'`overview.ts`.
 */
function mrrDe(plan: PlanId, sieges: number, periodicite: "month" | "year"): number {
  // Depuis le 29/09/2026, les prix sont dégressifs par tranches : le montant
  // n'est plus « prix × sièges », il se lit sur la grille du forfait — et un
  // abonnement annuel paie dix mois sur douze.
  return tarifMensuelCents(plan, sieges, periodicite);
}

/**
 * Écrit l'instantané du jour. Idempotent : rejouer le même jour réécrit la même
 * ligne, ce qui rattrape un passage manqué dans la journée — mais JAMAIS un
 * jour révolu, dont l'état est perdu.
 *
 * Rend le nombre de clients photographiés.
 */
export async function enregistrerInstantaneDuJour(): Promise<number> {
  return withAdminWrite(async (tx) => {
    // `count(us.id)` et non `count(*)` : la jointure externe produit une ligne
    // même sans utilisateur, et `count(*)` compterait 1 siège pour une
    // entreprise qui n'en a aucun.
    const { rows } = await tx.query<{
      id: string;
      plan: string;
      billing_interval: string;
      sieges: string;
      avec_abonnement: boolean;
      past_due: boolean;
    }>(
      `SELECT t.id,
              t.plan,
              t.billing_interval,
              count(us.id)                        AS sieges,
              (t.stripe_subscription_id IS NOT NULL) AS avec_abonnement,
              (t.past_due_since IS NOT NULL)         AS past_due
         FROM tenants t
         LEFT JOIN users us ON us.tenant_id = t.id AND us.deactivated_at IS NULL
        GROUP BY t.id, t.plan, t.billing_interval, t.stripe_subscription_id, t.past_due_since`,
    );

    let ecrites = 0;
    for (const r of rows) {
      if (!isPlanId(r.plan)) {
        console.error(
          `[instantanes] forfait « ${r.plan} » inconnu pour le tenant ${r.id} : ignoré.`,
        );
        continue;
      }
      const sieges = Number(r.sieges) || 0;
      await tx.query(
        `INSERT INTO instantanes_abonnement
           (tenant_id, jour, plan, sieges, mrr_cents, avec_abonnement, past_due)
         VALUES ($1, current_date, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, jour) DO UPDATE
           SET plan = EXCLUDED.plan,
               sieges = EXCLUDED.sieges,
               mrr_cents = EXCLUDED.mrr_cents,
               avec_abonnement = EXCLUDED.avec_abonnement,
               past_due = EXCLUDED.past_due`,
        [r.id, r.plan, sieges, mrrDe(r.plan, sieges, r.billing_interval === "year" ? "year" : "month"), r.avec_abonnement, r.past_due],
      );
      ecrites += 1;
    }
    return ecrites;
  });
}

/** Ce que l'historique couvre réellement — pour ne rien affirmer au-delà. */
export interface CouvertureHistorique {
  premierJour: string | null;
  dernierJour: string | null;
  /** Jours effectivement photographiés (pas l'écart entre les deux bornes). */
  joursCouverts: number;
  /** Jours manquants entre la première et la dernière photo. Non rattrapables. */
  trous: number;
}

export interface Mouvements {
  debut: string;
  fin: string;
  /** MRR total au début et à la fin, en centimes. */
  mrrDebutCents: number;
  mrrFinCents: number;

  /** Clients apparus après le début : leur MRR de fin. */
  nouveauCents: number;
  /** Clients présents aux deux dates dont le MRR a monté : la hausse. */
  expansionCents: number;
  /** Idem, dont le MRR a baissé sans disparaître : la baisse, en positif. */
  contractionCents: number;
  /** Clients présents au début et absents à la fin : leur MRR de début. */
  churnCents: number;

  netNewCents: number;
  /** (Nouveau + Expansion) / (Churn + Contraction). `null` si rien n'est perdu. */
  quickRatio: number | null;

  /** Rétention nette, en %. `null` si le MRR de début est nul. */
  nrrPct: number | null;
  /** Rétention brute, plafonnée à 100 %. `null` si le MRR de début est nul. */
  grrPct: number | null;

  clientsDebut: number;
  clientsFin: number;
  /** Clients perdus / clients au début, en %. */
  logoChurnPct: number | null;
  /** MRR de fin / clients payants de fin, en centimes. */
  arpaCents: number | null;
}

async function lireJour(tx: { query: (t: string, v?: unknown[]) => Promise<{ rows: unknown[] }> }, jour: string) {
  const { rows } = (await tx.query(
    `SELECT tenant_id, plan, sieges, mrr_cents, avec_abonnement, past_due
       FROM instantanes_abonnement WHERE jour = $1`,
    [jour],
  )) as {
    rows: Array<{
      tenant_id: string;
      plan: string;
      sieges: number;
      mrr_cents: number;
      avec_abonnement: boolean;
      past_due: boolean;
    }>;
  };
  const carte = new Map<string, Ligne>();
  for (const r of rows) {
    if (!isPlanId(r.plan)) continue;
    carte.set(r.tenant_id, {
      tenantId: r.tenant_id,
      plan: r.plan,
      sieges: Number(r.sieges) || 0,
      // ⚠️  Sans abonnement, le tarif photographié n'est perçu par personne : il
      //     ne compte ni dans le revenu, ni dans ses mouvements. Une entreprise
      //     qui souscrit après un forfait accordé apparaît donc en HAUSSE, de
      //     zéro à son tarif — ce qu'elle est.
      mrrCents: r.avec_abonnement ? Number(r.mrr_cents) || 0 : 0,
      avecAbonnement: r.avec_abonnement,
      pastDue: r.past_due,
    });
  }
  return carte;
}

export async function couvertureHistorique(): Promise<CouvertureHistorique> {
  return withAdminRead(async (tx) => {
    const { rows } = await tx.query<{
      premier: string | null;
      dernier: string | null;
      jours: string;
    }>(
      `SELECT min(jour)::text AS premier, max(jour)::text AS dernier,
              count(DISTINCT jour) AS jours
         FROM instantanes_abonnement`,
    );
    const r = rows[0];
    const premier = r?.premier ?? null;
    const dernier = r?.dernier ?? null;
    const joursCouverts = Number(r?.jours ?? 0);

    let trous = 0;
    if (premier && dernier) {
      const attendus =
        Math.round(
          (Date.parse(`${dernier}T00:00:00Z`) - Date.parse(`${premier}T00:00:00Z`)) /
            86_400_000,
        ) + 1;
      trous = Math.max(0, attendus - joursCouverts);
    }
    return { premierJour: premier, dernierJour: dernier, joursCouverts, trous };
  });
}

/**
 * Compare deux instantanés et rend les mouvements entre eux.
 *
 * ── Comment chaque catégorie est décidée ────────────────────────────────────
 *
 * Un client présent aux deux dates est une RÉTENTION : son écart de MRR va en
 * expansion (positif) ou en contraction (négatif). Présent seulement à la fin,
 * c'est un NOUVEAU. Présent seulement au début, c'est un CHURN — et c'est là
 * que l'instantané prouve sa valeur : un client supprimé de `tenants` ne laisse
 * aucune trace ailleurs, mais sa photo du premier jour, elle, demeure.
 *
 * ⚠️  La cohorte du NRR est celle du DÉBUT, jamais celle de la fin : le NRR
 *     mesure ce que devient un ensemble de clients donné. Y mêler les nouveaux
 *     le ferait dépasser 100 % en permanence, et il ne voudrait plus rien dire.
 */
export async function calculerMouvements(
  debut: string,
  fin: string,
): Promise<Mouvements | null> {
  return withAdminRead(async (tx) => {
    const [avant, apres] = await Promise.all([lireJour(tx, debut), lireJour(tx, fin)]);
    if (avant.size === 0 && apres.size === 0) return null;

    let nouveau = 0;
    let expansion = 0;
    let contraction = 0;
    let churn = 0;

    for (const [id, a] of avant) {
      const b = apres.get(id);
      if (!b) {
        churn += a.mrrCents;
        continue;
      }
      const ecart = b.mrrCents - a.mrrCents;
      if (ecart > 0) expansion += ecart;
      else if (ecart < 0) contraction += -ecart;
    }
    for (const [id, b] of apres) {
      if (!avant.has(id)) nouveau += b.mrrCents;
    }

    const mrrDebut = [...avant.values()].reduce((s, l) => s + l.mrrCents, 0);
    const mrrFin = [...apres.values()].reduce((s, l) => s + l.mrrCents, 0);
    const perdu = churn + contraction;

    const clientsPayantsFin = [...apres.values()].filter((l) => l.mrrCents > 0).length;
    const clientsPerdus = [...avant.keys()].filter((id) => !apres.has(id)).length;

    return {
      debut,
      fin,
      mrrDebutCents: mrrDebut,
      mrrFinCents: mrrFin,
      nouveauCents: nouveau,
      expansionCents: expansion,
      contractionCents: contraction,
      churnCents: churn,
      netNewCents: nouveau + expansion - contraction - churn,
      // `null` plutôt qu'une division par zéro : « rien n'a été perdu » n'est
      // pas un ratio infini, c'est une absence de ratio. Afficher ∞ ferait
      // passer un mois sans donnée pour un mois exceptionnel.
      quickRatio: perdu > 0 ? Number(((nouveau + expansion) / perdu).toFixed(2)) : null,
      nrrPct:
        mrrDebut > 0
          ? Math.round(((mrrDebut - churn - contraction + expansion) / mrrDebut) * 100)
          : null,
      // Plafonné à 100 par définition : le brut ignore les montées en gamme.
      grrPct:
        mrrDebut > 0
          ? Math.min(100, Math.round(((mrrDebut - churn - contraction) / mrrDebut) * 100))
          : null,
      clientsDebut: avant.size,
      clientsFin: apres.size,
      logoChurnPct: avant.size > 0 ? Math.round((clientsPerdus / avant.size) * 100) : null,
      arpaCents: clientsPayantsFin > 0 ? Math.round(mrrFin / clientsPayantsFin) : null,
    };
  });
}
