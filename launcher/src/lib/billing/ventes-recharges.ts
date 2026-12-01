import type Stripe from "stripe";
import { withTenant } from "@/lib/db/tenant";

/**
 * Les recharges de crédits VENDUES — ce qui a été payé, gardé pour
 * l'exploitation (migration 073).
 *
 * ── Pourquoi ce module existe (12/10/2026) ──────────────────────────────────
 *
 * Une recharge achetée livrait ses crédits et ne laissait aucune trace du
 * montant : l'écran d'exploitation, qui ne lisait que les abonnements, n'en
 * montrait rien. Le montant est désormais LU SUR LE PAIEMENT au moment où
 * Stripe l'annonce, et écrit une fois.
 *
 * ⚠️  Jamais le prix du catalogue : une remise, une taxe ou un tarif changé
 *     depuis feraient mentir le chiffre. Ce qui n'a pas été payé n'est pas une
 *     vente.
 */

export interface MontantsPayes {
  /** Le revenu : ce qui a été réglé, taxes déduites. En centimes. */
  htCents: number;
  /** Ce que le client a réglé. En centimes. */
  ttcCents: number;
  /** Code ISO en minuscules, comme Stripe l'écrit : « eur ». */
  devise: string;
}

/** Ce qu'il faut d'une session de paiement pour en lire les montants. */
export type SessionPayee = Pick<
  Stripe.Checkout.Session,
  "payment_status" | "amount_total" | "total_details" | "currency"
>;

/**
 * Les montants d'une session de paiement, ou `null` si rien n'a été payé.
 *
 * `payment_status` vaut « paid » quand l'argent est acquis. Les deux autres
 * valeurs ne sont pas des ventes : « unpaid » (un moyen de paiement différé,
 * dont l'issue n'est pas connue) et « no_payment_required » (aucun paiement
 * n'est demandé à cet instant).
 *
 * ⚠️  Un total NUL n'est pas une vente non plus, quel que soit l'état. La
 *     documentation de Stripe (relue le 12/10/2026) ne dit pas lequel porte
 *     une commande à coût zéro — une remise de 100 % : arrivée « paid », elle
 *     aurait écrit une vente à 0 € là où des crédits ont été offerts.
 */
export function montantsPayes(session: SessionPayee): MontantsPayes | null {
  if (session.payment_status !== "paid") return null;
  const ttc = session.amount_total;
  if (typeof ttc !== "number" || !Number.isInteger(ttc)) return null;
  // Rien de payé : des crédits offerts, pas vendus.
  if (ttc === 0) return null;
  const taxe = session.total_details?.amount_tax;
  const ht = ttc - (typeof taxe === "number" && Number.isInteger(taxe) && taxe > 0 ? taxe : 0);
  // Un total négatif, ou une taxe plus grande que lui : une donnée fausse.
  if (ht < 0) return null;
  const devise = (session.currency ?? "").toLowerCase();
  if (!/^[a-z]{3}$/.test(devise)) return null;
  return { htCents: ht, ttcCents: ttc, devise };
}

const NOM_DE_PACK = /^[a-z][a-z0-9_]{1,31}$/;

/**
 * Le nom de la recharge tel que la base l'admet. Il vient de nos propres
 * métadonnées, donc du catalogue ; mais un nom que la base refuserait ferait
 * échouer l'écriture à chaque rejeu de Stripe, pour une vente bien réelle.
 */
export function nomDePack(brut: string | null | undefined): string {
  return brut && NOM_DE_PACK.test(brut) ? brut : "inconnu";
}

/**
 * Écrit la vente. Idempotent : la référence est celle de la SESSION de
 * paiement, la même que la ligne de crédits — ni un rejeu, ni un second
 * événement pour le même paiement n'ajoutent rien. Rend `true` si la ligne
 * vient d'être écrite.
 */
export async function enregistrerVenteRecharge(vente: {
  tenantId: string;
  pack: string;
  credits: number;
  montants: MontantsPayes;
  /**
   * `stripe_session:<identifiant>` — la même que la ligne de crédits. Les
   * achats livrés avant ce changement portent `stripe_event:<identifiant>`.
   */
  ref: string;
  /** L'instant du paiement, tel que Stripe le date. */
  le: Date;
}): Promise<boolean> {
  return withTenant(vente.tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `INSERT INTO ventes_recharges
         (tenant_id, pack, credits, montant_ht_cents, montant_ttc_cents, devise, origine, ref, le)
       VALUES ($1, $2, $3, $4, $5, $6, 'stripe', $7, $8)
       ON CONFLICT (tenant_id, ref) DO NOTHING`,
      [
        vente.tenantId,
        nomDePack(vente.pack),
        vente.credits,
        vente.montants.htCents,
        vente.montants.ttcCents,
        vente.montants.devise,
        vente.ref,
        vente.le,
      ],
    );
    return (rowCount ?? 0) > 0;
  });
}
