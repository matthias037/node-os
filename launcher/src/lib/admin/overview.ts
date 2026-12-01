import { withAdminRead } from "@/lib/db/admin";
import { PLANS, planOf, isPlanId, type PlanId } from "@/config/plans";
import { PRICING_UPDATED_AT, microsToEuros, pricedModels } from "@/config/llm-pricing";
import { revenuDuParc, type LigneDeRevenu } from "@/lib/admin/revenu";
import { margesParNiveau, type MargeDeNiveau } from "@/lib/admin/marge-ia";
import { lireRecharges, type RechargesVendues } from "@/lib/admin/recharges";

/**
 * Vision globale de l'exploitation.
 *
 * ── Deux règles que ce module s'impose ──────────────────────────────────────
 *
 * **1. Ne jamais présenter une estimation comme une mesure.** Le revenu
 * récurrent est celui des ABONNEMENTS EN COURS, au tarif de leur forfait et de
 * leurs places (`lib/admin/revenu.ts`) — pas les règlements réellement encaissés,
 * qui se lisent chez Stripe. Chaque bloc porte donc sa nature (`mesuré` /
 * `théorique`), et l'interface l'affiche.
 *
 * ⚠️  Jusqu'au 04/10/2026, un forfait ACCORDÉ par l'exploitant comptait pour un
 *     revenu : la page annonçait 643 € par mois sans un seul abonné. Les forfaits
 *     accordés sont désormais comptés à part (`revenus.accordes`).
 *
 * **2. Ne rien inventer avant la mise en place du comptage.** Les coûts LLM
 * partent de la migration 011 : `credit_transactions` gardait le modèle, jamais
 * les jetons. `usage.coverageStart` porte la date du premier appel compté, et
 * l'interface l'affiche à côté des montants. Extrapoler un historique à partir
 * des crédits consommés donnerait un chiffre crédible et faux.
 */

export interface AdminOverview {
  generatedAt: string;

  entreprises: {
    total: number;
    /** Espace effectivement provisionné (société créée dans l'ERP). */
    actives: number;
    /** Inscrites mais dont le provisionnement n'a pas abouti. */
    enAttente: number;
    /** Avec base de données dédiée (multi-site). */
    avecSiteDedie: number;
    nouvellesCeMois: number;
    parPlan: Array<{ plan: PlanId; label: string; nombre: number }>;
    /**
     * Les entreprises inscrites, une par ligne, la plus récente d'abord.
     *
     * ⚠️  Des NOMS D'ENTREPRISES CLIENTES, pas des personnes. Aucune adresse,
     *     aucun nom de salarié : cet écran sert à exploiter un parc, pas à
     *     regarder qui travaille chez qui. La règle de `lib/admin/mesure.ts`
     *     vaut ici — les salariés de nos clients ne sont pas nos sujets
     *     d'étude.
     */
    liste: Array<{
      id: string;
      nom: string;
      plan: PlanId;
      planLabel: string;
      /** « month » ou « year ». Un annuel ne se lit pas comme un mensuel. */
      periodicite: string;
      inscriteLe: string;
      /** `null` tant que l'espace n'a pas fini d'être provisionné. */
      activeeLe: string | null;
      /** Le sous-domaine, quand il existe. */
      site: string | null;
      sieges: number;
      siegesPlafond: number;
      /** Un abonnement Stripe est-il en cours ? */
      payante: boolean;
      /** Depuis quand le paiement est en défaut, le cas échéant. */
      impayeDepuis: string | null;
      creditsSolde: number;
    }>;
  };

  utilisateurs: {
    total: number;
    dirigeants: number;
    employes: number;
    desactives: number;
    /** Invitations envoyées et jamais acceptées. */
    invitationsEnAttente: number;
    /** Sièges occupés sur sièges vendus. */
    siegesOccupes: number;
    siegesPlafond: number;
  };

  revenus: {
    nature: "théorique";
    /** Ce que les abonnements en cours rapportent par mois, en centimes — un annuel ramené au mois. */
    mrrCents: number;
    /** Entreprises qui ont un abonnement sur un forfait payant. */
    clientsPayants: number;
    /** Dont celles qui paient à l'année. */
    clientsAnnuels: number;
    /** Abonnements Stripe réellement enregistrés. */
    abonnementsStripe: number;
    /** Forfait payant demandé à l'inscription, jamais réglé. */
    forfaitsDemandesNonPayes: number;
    /** Forfaits payants que personne ne paie : accordés par l'exploitant. Valeur au tarif public, NON perçue. */
    accordes: { entreprises: number; valeurCents: number };
    /** Entreprises sur un forfait sans prix public. */
    surDevis: number;
  };

  /**
   * Les recharges de crédits VENDUES — mesurées, elles : chaque montant est lu
   * sur un paiement abouti. À part du revenu des abonnements, jamais ajoutées.
   */
  recharges: RechargesVendues;

  couts: {
    nature: "mesuré";
    /** Date du premier appel compté. `null` si aucun. */
    coverageStart: string | null;
    tarifsReleveLe: string;
    totalEuros: number;
    moisEnCoursEuros: number;
    trenteJoursEuros: number;
    appels: number;
    /** Appels dont le modèle n'était pas au catalogue tarifaire. */
    appelsSansTarif: number;
    jetonsEntree: number;
    jetonsSortie: number;
    parModele: Array<{ modele: string; appels: number; euros: number }>;
    /** Le tarif appliqué à chaque famille de modèles, en dollars par million de jetons. */
    tarifs: Array<{ modele: string; entreeUsd: number; sortieUsd: number }>;
    /** Ce que coûte et rapporte un tour d'agent, par niveau — voir `marge-ia.ts`. */
    niveaux: MargeDeNiveau[];
  };

  marge: {
    nature: "indicative";
    /** MRR théorique moins coût LLM des 30 derniers jours, en euros. */
    trenteJoursEuros: number;
  };

  credits: {
    /** Crédits inclus par les forfaits en cours, tous clients confondus. */
    inclusParLesForfaits: number;
    consommesTotal: number;
    consommes30j: number;
    soldeRestant: number;
  };

  /** Les cinq entreprises qui coûtent le plus sur 30 jours. */
  plusGrosConsommateurs: Array<{
    entreprise: string;
    plan: string;
    euros: number;
    appels: number;
  }>;

  sante: {
    fileEnAttente: number;
    fileEnEchec: number;
    /** Entreprises sans site dédié : non cloisonnées par base. */
    sansCloisonnement: number;
    derniereInscription: string | null;
  };
}

/** Un `COUNT` PostgreSQL revient en `bigint`, donc en chaîne côté driver. */
const n = (v: unknown): number => Number(v ?? 0);

export async function loadAdminOverview(): Promise<AdminOverview> {
  return withAdminRead(async (tx) => {
    // ── Entreprises ─────────────────────────────────────────────────────────
    const tenants = await tx.query<{
      total: string;
      actives: string;
      avec_site: string;
      nouvelles: string;
      derniere: Date | null;
    }>(
      `SELECT count(*)                                              AS total,
              count(*) FILTER (WHERE onboarding_completed_at IS NOT NULL) AS actives,
              count(*) FILTER (WHERE frappe_site IS NOT NULL)       AS avec_site,
              count(*) FILTER (WHERE created_at >= date_trunc('month', now())) AS nouvelles,
              max(created_at)                                       AS derniere
         FROM tenants`,
    );
    const t = tenants.rows[0];

    const parPlanRows = await tx.query<{ plan: string; nombre: string }>(
      "SELECT plan, count(*) AS nombre FROM tenants GROUP BY plan",
    );

    // ── La liste des entreprises ────────────────────────────────────────────
    //
    // Les sièges occupés sont comptés PAR ENTREPRISE, dans la même requête :
    // une boucle qui interrogerait `users` une fois par tenant ferait N+1
    // requêtes, et cette page charge déjà une douzaine d'agrégats.
    //
    // Un compte désactivé n'occupe pas de siège — c'est la règle de
    // facturation, et l'écran d'exploitation doit montrer le même nombre que
    // celui qui part chez Stripe, sans quoi les deux se contredisent.
    const { rows: listeRows } = await tx.query<{
      id: string;
      name: string;
      plan: string;
      billing_interval: string;
      created_at: Date;
      onboarding_completed_at: Date | null;
      frappe_site: string | null;
      sieges: string;
      max_seats: number;
      payante: boolean;
      past_due_since: Date | null;
      credits_pool_balance: number;
    }>(
      `SELECT t.id, t.name, t.plan, t.billing_interval, t.created_at,
              t.onboarding_completed_at, t.frappe_site, t.max_seats,
              t.past_due_since, t.credits_pool_balance,
              (t.stripe_subscription_id IS NOT NULL) AS payante,
              coalesce(u.n, 0)::text                 AS sieges
         FROM tenants t
         LEFT JOIN (
           SELECT tenant_id, count(*) AS n
             FROM users
            WHERE deactivated_at IS NULL
            GROUP BY tenant_id
         ) AS u ON u.tenant_id = t.id
        ORDER BY t.created_at DESC`,
    );

    // ── Utilisateurs et sièges ──────────────────────────────────────────────
    const users = await tx.query<{
      total: string;
      dirigeants: string;
      employes: string;
      desactives: string;
    }>(
      `SELECT count(*)                                          AS total,
              count(*) FILTER (WHERE role = 'manager'
                                 AND deactivated_at IS NULL)    AS dirigeants,
              count(*) FILTER (WHERE role = 'employee'
                                 AND deactivated_at IS NULL)    AS employes,
              count(*) FILTER (WHERE deactivated_at IS NOT NULL) AS desactives
         FROM users`,
    );
    const u = users.rows[0];

    const invitations = await tx.query<{ en_attente: string }>(
      `SELECT count(*) AS en_attente FROM invitations
        WHERE accepted_at IS NULL AND expires_at > now()`,
    );

    const sieges = await tx.query<{ plafond: string }>(
      "SELECT coalesce(sum(max_seats), 0) AS plafond FROM tenants",
    );

    // ── Facturation ─────────────────────────────────────────────────────────
    //
    // Le revenu se calcule PAR ENTREPRISE, sur la liste déjà lue plus haut : les
    // places occupées (jamais le plafond du forfait), la périodicité, et
    // l'abonnement. Voir `lib/admin/revenu.ts` pour les trois défauts que
    // l'ancienne requête — groupée par forfait — produisait.

    // Les espaces qui attendent leur premier paiement : `en_attente` depuis le
    // 16/10/2026 (tout nouvel inscrit) ; avant, un Freemium qui avait demandé
    // un forfait payant.
    const demandesNonPayees = await tx.query<{ nombre: string }>(
      `SELECT count(*) AS nombre FROM tenants
        WHERE plan = 'en_attente'
           OR (requested_plan IS NOT NULL AND requested_plan <> 'freemium' AND plan = 'freemium')`,
    );

    // ── Coûts LLM ───────────────────────────────────────────────────────────
    const usage = await tx.query<{
      appels: string;
      sans_tarif: string;
      total_micros: string;
      mois_micros: string;
      trente_j_micros: string;
      jetons_in: string;
      jetons_out: string;
      debut: Date | null;
    }>(
      `SELECT count(*)                                     AS appels,
              count(*) FILTER (WHERE NOT price_known)      AS sans_tarif,
              coalesce(sum(cost_micros), 0)                AS total_micros,
              coalesce(sum(cost_micros) FILTER (
                WHERE created_at >= date_trunc('month', now())), 0) AS mois_micros,
              coalesce(sum(cost_micros) FILTER (
                WHERE created_at >= now() - interval '30 days'), 0) AS trente_j_micros,
              coalesce(sum(prompt_tokens), 0)              AS jetons_in,
              coalesce(sum(completion_tokens), 0)          AS jetons_out,
              min(created_at)                              AS debut
         FROM llm_usage`,
    );
    const g = usage.rows[0];

    const parModele = await tx.query<{
      model: string;
      appels: string;
      micros: string;
    }>(
      `SELECT model, count(*) AS appels, coalesce(sum(cost_micros), 0) AS micros
         FROM llm_usage
        GROUP BY model ORDER BY sum(cost_micros) DESC`,
    );

    const gros = await tx.query<{
      name: string;
      plan: string;
      micros: string;
      appels: string;
    }>(
      `SELECT t.name, t.plan,
              coalesce(sum(l.cost_micros), 0) AS micros,
              count(l.id)                     AS appels
         FROM llm_usage l JOIN tenants t ON t.id = l.tenant_id
        WHERE l.created_at >= now() - interval '30 days'
        GROUP BY t.id, t.name, t.plan
        ORDER BY sum(l.cost_micros) DESC
        LIMIT 5`,
    );

    // ── Crédits ─────────────────────────────────────────────────────────────
    //
    // `delta` est négatif pour un débit : la consommation est donc l'opposé de
    // la somme des deltas négatifs.
    const credits = await tx.query<{
      inclus: string;
      consommes: string;
      consommes_30j: string;
      solde: string;
    }>(
      // L'attribution initiale écrit `credits_pool_balance` directement sur le
      // tenant, SANS ligne au grand livre : sommer les deltas positifs
      // renverrait donc zéro, ce qui se lirait comme « rien n'a été distribué ».
      // Le chiffre juste est la somme des crédits inclus par les forfaits.
      `SELECT (SELECT coalesce(sum(credits_included), 0) FROM tenants)      AS inclus,
              coalesce(-sum(delta) FILTER (WHERE delta < 0), 0)           AS consommes,
              coalesce(-sum(delta) FILTER (
                WHERE delta < 0 AND created_at >= now() - interval '30 days'), 0) AS consommes_30j,
              (SELECT coalesce(sum(credits_pool_balance), 0) FROM tenants) AS solde
         FROM credit_transactions`,
    );
    const c = credits.rows[0];

    // ── Santé ───────────────────────────────────────────────────────────────
    const file = await tx.query<{ en_attente: string; en_echec: string }>(
      `SELECT count(*) FILTER (WHERE status IN ('pending','processing')) AS en_attente,
              count(*) FILTER (WHERE status = 'failed')                  AS en_echec
         FROM frappe_sync_queue`,
    );

    // ── Composition ─────────────────────────────────────────────────────────
    const parPlan = (Object.keys(PLANS) as PlanId[]).map((plan) => ({
      plan,
      label: PLANS[plan].labelFr,
      nombre: n(parPlanRows.rows.find((r) => r.plan === plan)?.nombre),
    }));

    const lignesDeRevenu: LigneDeRevenu[] = listeRows.flatMap((r) =>
      isPlanId(r.plan)
        ? [
            {
              plan: r.plan,
              sieges: n(r.sieges),
              periodicite: r.billing_interval === "year" ? ("year" as const) : ("month" as const),
              avecAbonnement: r.payante,
            },
          ]
        : [],
    );
    const revenu = revenuDuParc(lignesDeRevenu);
    const mrrCents = revenu.mrrCents;
    const siegesOccupes = listeRows.reduce((s, r) => s + n(r.sieges), 0);
    const abonnementsStripe = listeRows.filter((r) => r.payante).length;

    const trenteJoursEuros = microsToEuros(n(g.trente_j_micros));

    // ── Les recharges vendues ───────────────────────────────────────────────
    //
    // Absentes de cette page jusqu'au 12/10/2026 : une recharge payée la veille
    // n'apparaissait nulle part, l'écran ne connaissant que les abonnements.
    const recharges = await lireRecharges(tx);

    return {
      generatedAt: new Date().toISOString(),

      entreprises: {
        total: n(t.total),
        actives: n(t.actives),
        enAttente: n(t.total) - n(t.actives),
        avecSiteDedie: n(t.avec_site),
        nouvellesCeMois: n(t.nouvelles),
        parPlan,
        liste: listeRows.map((r) => {
          // Un plan inconnu en base ne doit pas faire tomber la page entière :
          // on retombe sur « sans forfait », le moins-disant, donc le repli qui
          // ne surestime jamais ce qu'un client a payé.
          const plan: PlanId = isPlanId(r.plan) ? r.plan : "en_attente";
          return {
            id: r.id,
            nom: r.name,
            plan,
            planLabel: planOf(plan).labelFr,
            periodicite: r.billing_interval === "year" ? "year" : "month",
            inscriteLe: r.created_at.toISOString(),
            activeeLe: r.onboarding_completed_at?.toISOString() ?? null,
            site: r.frappe_site,
            sieges: n(r.sieges),
            siegesPlafond: r.max_seats,
            payante: r.payante,
            impayeDepuis: r.past_due_since?.toISOString() ?? null,
            creditsSolde: r.credits_pool_balance,
          };
        }),
      },

      utilisateurs: {
        total: n(u.total),
        dirigeants: n(u.dirigeants),
        employes: n(u.employes),
        desactives: n(u.desactives),
        invitationsEnAttente: n(invitations.rows[0]?.en_attente),
        siegesOccupes,
        siegesPlafond: n(sieges.rows[0]?.plafond),
      },

      revenus: {
        nature: "théorique",
        mrrCents,
        clientsPayants: revenu.clientsPayants,
        clientsAnnuels: revenu.clientsAnnuels,
        abonnementsStripe,
        forfaitsDemandesNonPayes: n(demandesNonPayees.rows[0]?.nombre),
        accordes: revenu.accordes,
        surDevis: revenu.surDevis,
      },

      recharges,

      couts: {
        nature: "mesuré",
        coverageStart: g.debut ? g.debut.toISOString() : null,
        tarifsReleveLe: PRICING_UPDATED_AT,
        totalEuros: microsToEuros(n(g.total_micros)),
        moisEnCoursEuros: microsToEuros(n(g.mois_micros)),
        trenteJoursEuros,
        appels: n(g.appels),
        appelsSansTarif: n(g.sans_tarif),
        jetonsEntree: n(g.jetons_in),
        jetonsSortie: n(g.jetons_out),
        parModele: parModele.rows.map((r) => ({
          modele: r.model,
          appels: n(r.appels),
          euros: microsToEuros(n(r.micros)),
        })),
        tarifs: pricedModels().map((m) => ({
          modele: m.model,
          entreeUsd: m.inputUsdPerMillion,
          sortieUsd: m.outputUsdPerMillion,
        })),
        niveaux: margesParNiveau(),
      },

      marge: {
        nature: "indicative",
        trenteJoursEuros: mrrCents / 100 - trenteJoursEuros,
      },

      credits: {
        inclusParLesForfaits: n(c.inclus),
        consommesTotal: n(c.consommes),
        consommes30j: n(c.consommes_30j),
        soldeRestant: n(c.solde),
      },

      plusGrosConsommateurs: gros.rows.map((r) => ({
        entreprise: r.name,
        plan: isPlanId(r.plan) ? planOf(r.plan).labelFr : r.plan,
        euros: microsToEuros(n(r.micros)),
        appels: n(r.appels),
      })),

      sante: {
        fileEnAttente: n(file.rows[0]?.en_attente),
        fileEnEchec: n(file.rows[0]?.en_echec),
        sansCloisonnement: n(t.total) - n(t.avec_site),
        derniereInscription: t.derniere ? t.derniere.toISOString() : null,
      },
    };
  });
}
