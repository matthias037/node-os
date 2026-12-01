import type { TenantTx } from "@/lib/db/tenant";
import { getCreditPack } from "@/config/credit-packs";

/**
 * Les recharges de crédits vendues, pour l'écran d'exploitation.
 *
 * ── Ce que ces chiffres sont (12/10/2026) ───────────────────────────────────
 *
 * Une MESURE, et la seule de la page des revenus : chaque montant a été lu sur
 * un paiement Stripe abouti (`ventes_recharges`, migration 073). Le revenu des
 * abonnements, à côté, reste théorique — un tarif, pas un règlement.
 *
 * Les deux ne s'additionnent pas : une recharge est une vente d'un jour, un
 * abonnement revient chaque mois.
 *
 * ⚠️  Hors taxes, et en euros seulement. Une vente réglée dans une autre
 *     monnaie est comptée À PART (`horsEuro`) : l'ajouter à une somme en euros
 *     donnerait un nombre qui ne veut rien dire.
 */

export interface VenteRecharge {
  le: string;
  entreprise: string;
  /** Le nom que le client a vu : « Pack Découverte ». */
  pack: string;
  credits: number;
  htCents: number;
  /**
   * Vrai pour un achat d'avant le 12/10/2026 : son montant n'avait pas été
   * gardé, il est repris du catalogue. L'écran le signale.
   */
  reconstitue: boolean;
}

export interface RechargesVendues {
  nature: "mesuré";
  trenteJours: { nombre: number; htCents: number };
  total: { nombre: number; htCents: number };
  /** Ventes réglées hors euro : comptées, jamais additionnées. */
  horsEuro: number;
  /** Les dix plus récentes, la dernière d'abord. */
  dernieres: VenteRecharge[];
}

/** Le nom public d'une recharge ; à défaut son nom de code, jamais rien. */
export function libelleDePack(pack: string): string {
  return getCreditPack(pack)?.name ?? pack;
}

const n = (v: unknown): number => Number(v ?? 0);

/** À appeler dans une lecture d'exploitation (`withAdminRead`). */
export async function lireRecharges(tx: TenantTx): Promise<RechargesVendues> {
  const sommes = await tx.query<{
    nombre: string;
    cents: string;
    nombre_30j: string;
    cents_30j: string;
    hors_euro: string;
  }>(
    `SELECT count(*) FILTER (WHERE devise = 'eur')                                  AS nombre,
            coalesce(sum(montant_ht_cents) FILTER (WHERE devise = 'eur'), 0)        AS cents,
            count(*) FILTER (WHERE devise = 'eur' AND le >= now() - interval '30 days') AS nombre_30j,
            coalesce(sum(montant_ht_cents)
                     FILTER (WHERE devise = 'eur' AND le >= now() - interval '30 days'), 0) AS cents_30j,
            count(*) FILTER (WHERE devise <> 'eur')                                 AS hors_euro
       FROM ventes_recharges`,
  );
  const s = sommes.rows[0];

  const dernieres = await tx.query<{
    le: Date;
    name: string;
    pack: string;
    credits: number;
    montant_ht_cents: number;
    origine: string;
  }>(
    `SELECT v.le, t.name, v.pack, v.credits, v.montant_ht_cents, v.origine
       FROM ventes_recharges v
       JOIN tenants t ON t.id = v.tenant_id
      WHERE v.devise = 'eur'
      ORDER BY v.le DESC
      LIMIT 10`,
  );

  return {
    nature: "mesuré",
    trenteJours: { nombre: n(s?.nombre_30j), htCents: n(s?.cents_30j) },
    total: { nombre: n(s?.nombre), htCents: n(s?.cents) },
    horsEuro: n(s?.hors_euro),
    dernieres: dernieres.rows.map((r) => ({
      le: r.le.toISOString(),
      entreprise: r.name,
      pack: libelleDePack(r.pack),
      credits: r.credits,
      htCents: r.montant_ht_cents,
      reconstitue: r.origine !== "stripe",
    })),
  };
}
