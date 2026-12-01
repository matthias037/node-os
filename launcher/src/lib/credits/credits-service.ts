import { withTenant, type TenantTx } from "@/lib/db/tenant";
import { planOf, type PlanId } from "@/config/plans";

/**
 * Pool de crédits partagé par tenant.
 *
 * ── Ce qui était faux avant ──────────────────────────────────────────────────
 *
 * `creditsUsed` était *calculé* puis *renvoyé au client* par la route de chat,
 * et jamais débité : rien n'existait où le débiter. `/api/credits` renvoyait la
 * constante 1250. Le coût réel des appels LLM n'était donc porté par personne.
 *
 * ── Les trois propriétés à tenir ─────────────────────────────────────────────
 *
 * 1. ATOMICITÉ — le débit est un seul UPDATE conditionnel. Deux employés du
 *    même tenant qui consomment en parallèle ne peuvent pas passer sous zéro :
 *    le second UPDATE voit le solde déjà décrémenté par le premier (verrou de
 *    ligne PostgreSQL), et sa condition `>= montant` échoue si besoin.
 *    La contrainte CHECK (credits_pool_balance >= 0) est le filet de sécurité.
 *
 * 2. DÉBIT AVANT APPEL — on ponctionne avant de solliciter le fournisseur, sinon
 *    un afflux de requêtes concurrentes consommerait un budget déjà dépassé.
 *
 * 3. REMBOURSEMENT SUR ÉCHEC — si l'appel LLM échoue ou expire, le débit est
 *    annulé par une écriture inverse. Le client ne paie pas une réponse qu'il
 *    n'a pas reçue.
 *
 * Le journal `credit_transactions` est append-only (aucun DROIT UPDATE/DELETE
 * pour le rôle applicatif) : un remboursement s'ajoute, il n'efface pas.
 */

export class InsufficientCreditsError extends Error {
  readonly balance: number;
  readonly required: number;
  constructor(balance: number, required: number) {
    super(`Crédits insuffisants : solde ${balance}, requis ${required}.`);
    this.name = "InsufficientCreditsError";
    this.balance = balance;
    this.required = required;
  }
}

export interface DebitResult {
  balanceAfter: number;
  /** Référence d'idempotence, à repasser à `refundCredits` en cas d'échec. */
  ref: string;
  /** Vrai si ce `ref` avait déjà été débité (rejeu). */
  alreadyApplied: boolean;
}

export interface CreditsSnapshot {
  balance: number;
  included: number;
  planName: string;
  renewsOn: string | null;
}

async function balanceOf(tx: TenantTx, tenantId: string): Promise<number> {
  const { rows } = await tx.query<{ credits_pool_balance: number }>(
    "SELECT credits_pool_balance FROM tenants WHERE id = $1",
    [tenantId],
  );
  return rows[0]?.credits_pool_balance ?? 0;
}

/**
 * Débite le pool du tenant, et journalise.
 *
 * `ref` rend l'opération idempotente : rejouer le même `ref` ne ponctionne pas
 * deux fois. Indispensable pour les reprises de requête côté client.
 */
export async function debitCredits(params: {
  tenantId: string;
  userId: string;
  amount: number;
  reason: string;
  feature?: string;
  model?: string;
  ref: string;
}): Promise<DebitResult> {
  const { tenantId, userId, amount, reason, feature, model, ref } = params;

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error(`Montant de débit invalide : ${amount}`);
  }

  return withTenant(tenantId, async (tx) => {
    // Rejeu ? La contrainte unique (tenant_id, ref) est l'autorité.
    const existing = await tx.query<{ balance_after: number }>(
      "SELECT balance_after FROM credit_transactions WHERE tenant_id = $1 AND ref = $2",
      [tenantId, ref],
    );
    if (existing.rows[0]) {
      return {
        balanceAfter: existing.rows[0].balance_after,
        ref,
        alreadyApplied: true,
      };
    }

    // Les crédits ACHETÉS avant le débit, ligne verrouillée jusqu'à la fin de la
    // transaction : la différence dit combien ce débit en a pris, et c'est ce
    // qu'un remboursement devra rendre (migration 057). Le verrou garantit
    // qu'aucun débit concurrent ne s'intercale entre cette lecture et l'écriture.
    const avant = await tx.query<{ credits_achetes: number }>(
      "SELECT credits_achetes FROM tenants WHERE id = $1 FOR UPDATE",
      [tenantId],
    );

    // Le débit atomique. `AND credits_pool_balance >= $2` fait tout le travail :
    // aucune lecture préalable, donc aucune fenêtre entre le contrôle et l'écriture.
    // `credits_achetes` suit le solde vers le bas, jamais plus vite que lui :
    // on consomme D'ABORD les crédits du forfait, et l'on n'entame les crédits
    // PAYÉS qu'une fois le forfait épuisé. C'est la règle qui rend vraie la
    // mention « les recharges n'expirent jamais » de l'écran de facturation —
    // l'inverse ferait fondre l'achat en premier, puis disparaître le reste au
    // renouvellement suivant.
    const updated = await tx.query<{ credits_pool_balance: number; credits_achetes: number }>(
      `UPDATE tenants
          SET credits_pool_balance = credits_pool_balance - $2,
              credits_achetes = LEAST(credits_achetes, credits_pool_balance - $2),
              updated_at = now()
        WHERE id = $1
          AND credits_pool_balance >= $2
        RETURNING credits_pool_balance, credits_achetes`,
      [tenantId, amount],
    );

    if (updated.rowCount === 0) {
      throw new InsufficientCreditsError(await balanceOf(tx, tenantId), amount);
    }

    const balanceAfter = updated.rows[0].credits_pool_balance;
    const achetesConsommes = Math.max(0, (avant.rows[0]?.credits_achetes ?? 0) - updated.rows[0].credits_achetes);

    await tx.query(
      `INSERT INTO credit_transactions
         (tenant_id, user_id, delta, balance_after, reason, feature, model, ref, achetes_consommes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [tenantId, userId, -amount, balanceAfter, reason, feature ?? null, model ?? null, ref, achetesConsommes],
    );

    return { balanceAfter, ref, alreadyApplied: false };
  });
}

/**
 * Annule un débit dont l'opération sous-jacente a échoué.
 *
 * Idempotent lui aussi : le remboursement porte le `ref` du débit suffixé, donc
 * un double appel (retry du gestionnaire d'erreur) ne recrédite pas deux fois.
 *
 * Rend aussi les crédits ACHETÉS que le débit avait pris (migration 057) :
 * sans eux, un échec après une recharge la faisait fondre en silence.
 *
 * Rend le solde après remboursement — `null` s'il n'y avait rien à rendre —
 * pour que l'écran l'affiche aussitôt.
 */
export async function refundCredits(params: {
  tenantId: string;
  userId: string;
  ref: string;
  reason: string;
}): Promise<number | null> {
  const { tenantId, userId, ref, reason } = params;
  const refundRef = `${ref}:refund`;

  return withTenant(tenantId, async (tx) => {
    const alreadyRefunded = await tx.query(
      "SELECT 1 FROM credit_transactions WHERE tenant_id = $1 AND ref = $2",
      [tenantId, refundRef],
    );
    if (alreadyRefunded.rowCount > 0) return null;

    // On ne rembourse que ce qui a effectivement été débité, et on lit le
    // montant dans le journal plutôt que de le recalculer.
    const debit = await tx.query<{ delta: number; achetes_consommes: number | null }>(
      "SELECT delta, achetes_consommes FROM credit_transactions WHERE tenant_id = $1 AND ref = $2",
      [tenantId, ref],
    );
    const debited = debit.rows[0]?.delta;
    if (debited === undefined || debited >= 0) return null;

    const amount = -debited;
    const achetes = Math.max(0, Math.min(amount, debit.rows[0]?.achetes_consommes ?? 0));

    // Dans le SET, `credits_pool_balance` est l'ANCIENNE valeur : le plafond
    // `credits_pool_balance + $2` est donc bien le nouveau solde.
    const updated = await tx.query<{ credits_pool_balance: number }>(
      `UPDATE tenants
          SET credits_pool_balance = credits_pool_balance + $2,
              credits_achetes = LEAST(credits_achetes + $3, credits_pool_balance + $2),
              updated_at = now()
        WHERE id = $1
        RETURNING credits_pool_balance`,
      [tenantId, amount, achetes],
    );
    const solde = updated.rows[0].credits_pool_balance;

    await tx.query(
      `INSERT INTO credit_transactions
         (tenant_id, user_id, delta, balance_after, reason, ref)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, userId, amount, solde, reason, refundRef],
    );
    return solde;
  });
}

/** État du pool, pour l'affichage. */
export async function creditsSnapshot(
  tenantId: string,
  plan: PlanId,
): Promise<CreditsSnapshot> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      credits_pool_balance: number;
      credits_included: number;
      current_period_end: Date | null;
    }>(
      "SELECT credits_pool_balance, credits_included, current_period_end FROM tenants WHERE id = $1",
      [tenantId],
    );
    const row = rows[0];
    return {
      balance: row?.credits_pool_balance ?? 0,
      included: row?.credits_included ?? planOf(plan).monthlyCredits,
      planName: planOf(plan).labelFr,
      renewsOn: row?.current_period_end?.toISOString() ?? null,
    };
  });
}

/**
 * Recharge le pool au montant du forfait — SANS effacer les recharges achetées.
 *
 * Appelé au renouvellement de période (webhook Stripe pour un abonnement
 * mensuel, tâche périodique pour un abonnement annuel) et à tout changement de
 * forfait. Jamais depuis une requête utilisateur.
 *
 * ── ⚠️ LE DÉFAUT CORRIGÉ LE 08/09/2026 : LES RECHARGES ÉTAIENT EFFACÉES ─────
 *
 * Cette fonction posait `credits_pool_balance = <crédits du forfait>`, une
 * remise à plat. `addCredits` promet pourtant, dans son propre commentaire,
 * qu'une recharge achetée « reste acquise sans péréquation ». Les deux ne
 * pouvaient pas être vrais en même temps.
 *
 * Concrètement : un client Starter qui achetait 30 000 crédits pour 200 €
 * voyait son solde ramené à 3 000 à l'échéance suivante. Deux cents euros
 * disparaissaient, sans erreur, sans ligne de journal expliquant la perte — le
 * journal enregistrait bien le delta négatif, mais sous le motif d'un
 * renouvellement.
 *
 * ── ⚠️ LA PREMIÈRE CORRECTION NE SUFFISAIT PAS ──────────────────────────────
 *
 * Elle a d'abord été écrite `max(0, solde − compris) + compris du forfait` :
 * « ce qui dépasse l'allocation est de l'acheté, donc il survit ». Cette
 * soustraction ne dit la vérité QUE si le client n'a pas touché à son forfait.
 *
 *     inclus 3 000, acheté 500, solde 3 500
 *     le client consomme 2 700 → solde 800
 *     max(0, 800 − 3 000) + 3 000 = 3 000  ← les 500 achetés ont disparu
 *
 * Constaté sur un vrai paiement Stripe de test le 08/09/2026 : 3 500 attendus,
 * 3 000 obtenus. Le journal n'en garde même pas trace, un delta nul n'y étant
 * pas écrit.
 *
 * La règle, désormais, repose sur un compteur DISTINCT (`credits_achetes`,
 * migration 049) tenu par `addCredits` et `debitCredits` :
 *
 *     nouveau solde = crédits achetés non consommés + compris du forfait
 *
 * Les crédits compris ne se cumulent pas d'une période sur l'autre — ce qui
 * reste du mois écoulé est perdu — mais l'acheté n'est jamais repris, quel que
 * soit ce que le client a consommé entre-temps.
 *
 * ⚠️  Ce correctif devient indispensable avec l'abonnement annuel : la tâche
 *     de renouvellement mensuel appelle cette fonction douze fois par an au
 *     lieu d'une, et multiplie donc par douze les occasions d'effacer une
 *     recharge.
 */
export async function grantPlanCredits(params: {
  tenantId: string;
  plan: PlanId;
  reason: string;
  ref: string;
}): Promise<void> {
  const { tenantId, plan, reason, ref } = params;
  const credits = planOf(plan).monthlyCredits;

  await withTenant(tenantId, async (tx) => {
    const already = await tx.query(
      "SELECT 1 FROM credit_transactions WHERE tenant_id = $1 AND ref = $2",
      [tenantId, ref],
    );
    if (already.rowCount > 0) return;

    // Le journal doit porter la variation RÉELLE — sinon la somme des deltas ne
    // reconstitue plus le solde. `RETURNING` fournit l'ancien et le nouveau en
    // une seule requête.
    //
    // `credits_renewed_at` est posée ici, au seul endroit qui accorde des
    // crédits de forfait : c'est ce que la tâche annuelle relit pour savoir si
    // le mois courant est déjà servi.
    // ⚠️  Le nouveau solde est `crédits achetés + forfait`, et RIEN d'autre.
    //
    //     La version précédente déduisait le surplus (`GREATEST(0, solde −
    //     inclus)`), ce qui ne dit la vérité que si le client n'a pas touché à
    //     son forfait : dès qu'il en consomme une partie, le surplus calculé
    //     s'effondre et emporte les crédits PAYÉS. Mesuré — 3 500 attendus,
    //     3 000 obtenus. Cf. migration 049.
    const updated = await tx.query<{ before: number; after: number }>(
      `UPDATE tenants AS t
          SET credits_pool_balance = prev.achetes + $2,
              credits_included = $2,
              credits_renewed_at = now(),
              updated_at = now()
         FROM (
           SELECT credits_pool_balance AS before, credits_achetes AS achetes
             FROM tenants WHERE id = $1
         ) AS prev
        WHERE t.id = $1
        RETURNING prev.before, t.credits_pool_balance AS after`,
      [tenantId, credits],
    );
    if (updated.rowCount === 0) return;

    const { before, after } = updated.rows[0];
    const delta = after - before;

    // Un delta nul est légitime (renouvellement d'un pool intact) mais viole la
    // contrainte `delta <> 0` du journal : rien à écrire dans ce cas.
    if (delta === 0) return;

    await tx.query(
      `INSERT INTO credit_transactions
         (tenant_id, delta, balance_after, reason, ref)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, delta, after, reason, ref],
    );
  });
}

/**
 * Ajoute une recharge de crédits achetée (top-up) au pool du tenant.
 *
 * Contrairement au renouvellement d'abonnement qui remet le solde à niveau,
 * une recharge s'AJOUTE au solde existant et reste acquise sans péréquation.
 */
export async function addCredits(params: {
  tenantId: string;
  userId?: string;
  amount: number;
  reason: string;
  ref: string;
}): Promise<{ balanceAfter: number; alreadyApplied: boolean }> {
  const { tenantId, userId, amount, reason, ref } = params;

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error(`Montant de crédit invalide : ${amount}`);
  }

  return withTenant(tenantId, async (tx) => {
    const existing = await tx.query<{ balance_after: number }>(
      "SELECT balance_after FROM credit_transactions WHERE tenant_id = $1 AND ref = $2",
      [tenantId, ref],
    );
    if (existing.rows[0]) {
      return {
        balanceAfter: existing.rows[0].balance_after,
        alreadyApplied: true,
      };
    }

    // Les DEUX compteurs montent : le solde, qui est ce qu'on dépense, et la
    // part achetée, qui est ce qu'aucun renouvellement ne pourra reprendre.
    const updated = await tx.query<{ credits_pool_balance: number }>(
      `UPDATE tenants
          SET credits_pool_balance = credits_pool_balance + $2,
              credits_achetes = credits_achetes + $2,
              updated_at = now()
        WHERE id = $1
        RETURNING credits_pool_balance`,
      [tenantId, amount],
    );

    if (updated.rowCount === 0) {
      throw new Error(`Tenant introuvable : ${tenantId}`);
    }

    const balanceAfter = updated.rows[0].credits_pool_balance;

    await tx.query(
      `INSERT INTO credit_transactions
         (tenant_id, user_id, delta, balance_after, reason, ref)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, userId ?? null, amount, balanceAfter, reason, ref],
    );

    return { balanceAfter, alreadyApplied: false };
  });
}

