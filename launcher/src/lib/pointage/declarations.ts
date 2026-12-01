import "server-only";

import { withTenant } from "@/lib/db/tenant";

/**
 * Ce que l'opérateur déclare en quittant sa production.
 *
 * ⚠️  ÉCRIT UNE FOIS, À LA FIN, ET JAMAIS RELU POUR CONNAÎTRE L'ÉTAT. Savoir si
 *     quelqu'un est en production reste la ligne sans heure de fin dans Frappe.
 *     Voir la migration 044.
 */

export interface Declaration {
  numero: string;
  affaireType: "projet" | "tache" | "fiche";
  affaire: string;
  affaireLibelle: string;
  employe: string;
  employeNom: string;
  debut: Date;
  fin: Date;
  bonnes: number;
  rebutees: number;
  borne: string;
}

/** Le plafond de la contrainte SQL, appliqué avant d'écrire pour dire pourquoi. */
export const PIECES_MAX = 1_000_000;

export function bornerPieces(valeur: unknown): number {
  const n = Math.trunc(Number(valeur));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, PIECES_MAX);
}

export async function enregistrerDeclaration(
  tenantId: string,
  d: Declaration,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO pointage_declarations
         (tenant_id, numero, affaire_type, affaire, affaire_libelle,
          employe, employe_nom, debut, fin, pieces_bonnes, pieces_rebutees, borne)
       VALUES (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        d.numero.slice(0, 40),
        d.affaireType,
        d.affaire.slice(0, 140),
        d.affaireLibelle.slice(0, 300),
        d.employe.slice(0, 140),
        d.employeNom.slice(0, 200),
        d.debut,
        d.fin,
        bornerPieces(d.bonnes),
        bornerPieces(d.rebutees),
        d.borne.slice(0, 120),
      ],
    );
  });
}

export interface ProductionAffaire {
  affaire: string;
  affaireLibelle: string;
  /** Le numéro tel que les opérateurs le tapent — c'est celui de leur fiche. */
  numero: string;
  bonnes: number;
  rebutees: number;
  passages: number;
  dernier: string;
}

/**
 * Le cumul par production, pour l'écran de réglages.
 *
 * ⚠️  Le rebut est rendu À PART, jamais soustrait des bonnes : c'est une
 *     information de qualité, et un solde net effacerait la seule trace qu'un
 *     lot s'est mal passé.
 */
export async function totauxProduction(tenantId: string): Promise<ProductionAffaire[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      affaire: string;
      affaire_libelle: string;
      numero: string;
      bonnes: string;
      rebutees: string;
      passages: string;
      dernier: Date;
    }>(
      `SELECT affaire,
              max(affaire_libelle) AS affaire_libelle,
              max(numero)          AS numero,
              sum(pieces_bonnes)::bigint   AS bonnes,
              sum(pieces_rebutees)::bigint AS rebutees,
              count(*)::bigint             AS passages,
              max(fin)                     AS dernier
         FROM pointage_declarations
        GROUP BY affaire
        ORDER BY max(fin) DESC
        LIMIT 50`,
    );
    return rows;
  });

  return rows.map((r) => ({
    affaire: r.affaire,
    affaireLibelle: r.affaire_libelle,
    numero: r.numero,
    bonnes: Number(r.bonnes),
    rebutees: Number(r.rebutees),
    passages: Number(r.passages),
    dernier: r.dernier.toISOString(),
  }));
}

export interface PassagesDeFiche {
  bonnes: number;
  rebutees: number;
  passages: number;
  operateurs: { nom: string; bonnes: number; rebutees: number }[];
}

/**
 * Ce que la borne a reçu pour UNE fiche de travail (17/10/2026).
 *
 * Les pièces bonnes partent sur la fiche, chez ERPNext ; les REBUTS, eux, ne
 * peuvent pas y aller — mesuré : le champ de perte d'une fiche en cours est
 * recalculé par ERPNext (à faire − fait) et ne garde aucune saisie. Ils restent
 * donc ici, et la fiche les montre : sans cela, un lot mal parti ne se voyait
 * nulle part avant la fin de l'ordre.
 */
export async function passagesDeLaFiche(tenantId: string, fiche: string): Promise<PassagesDeFiche> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ employe_nom: string; bonnes: string; rebutees: string; passages: string }>(
      `SELECT employe_nom,
              sum(pieces_bonnes)::bigint   AS bonnes,
              sum(pieces_rebutees)::bigint AS rebutees,
              count(*)::bigint             AS passages
         FROM pointage_declarations
        WHERE affaire_type = 'fiche' AND affaire = $1
        GROUP BY employe_nom
        ORDER BY employe_nom`,
      [fiche.slice(0, 140)],
    );
    return rows;
  });
  const operateurs = rows.map((r) => ({ nom: r.employe_nom, bonnes: Number(r.bonnes), rebutees: Number(r.rebutees), passages: Number(r.passages) }));
  return {
    bonnes: operateurs.reduce((s, o) => s + o.bonnes, 0),
    rebutees: operateurs.reduce((s, o) => s + o.rebutees, 0),
    passages: operateurs.reduce((s, o) => s + o.passages, 0),
    operateurs: operateurs.map(({ nom, bonnes, rebutees }) => ({ nom, bonnes, rebutees })),
  };
}
