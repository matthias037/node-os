import "server-only";

import { cache } from "react";

import { withTenant } from "@/lib/db/tenant";
import type { MetierId } from "@/config/metiers";
import { ecransCaches, normaliserReglage, type ReglageDeMetier } from "@/lib/metier/composition";

/**
 * Le métier réglé par une entreprise, en base (`erp_metiers`, migration 077).
 *
 * Une ligne par entreprise qui a CHOISI ; aucune pour les autres, qui voient
 * tout l'ERP. Tout ce qui sort d'ici est passé par `normaliserReglage` : un
 * métier que le catalogue ne connaît plus, ou la clé d'un écran retiré du
 * produit, ne remonte jamais jusqu'à un menu.
 */

interface Ligne {
  metier: string;
  ajoutes: string[] | null;
  retires: string[] | null;
}

/**
 * Le réglage de l'entreprise, ou `null` si elle n'a rien choisi.
 *
 * Lu UNE fois par requête : le gabarit, la page et la barre latérale posent la
 * même question.
 */
export const reglageDeLEntreprise = cache(async (tenantId: string): Promise<ReglageDeMetier | null> => {
  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(`SELECT metier, ajoutes, retires FROM erp_metiers WHERE tenant_id = $1`, [tenantId]);
    return rows[0] ?? null;
  });
  return ligne ? normaliserReglage({ metier: ligne.metier, ajoutes: ligne.ajoutes ?? [], retires: ligne.retires ?? [] }) : null;
});

/**
 * Pose — ou remplace — le réglage de l'entreprise, et rend ce qui a été écrit.
 *
 * Ce qui arrive est relu contre le catalogue AVANT d'être écrit : la base ne
 * garde ni métier inventé, ni écran inconnu.
 */
export async function enregistrerLeReglage(tenantId: string, reglage: ReglageDeMetier): Promise<ReglageDeMetier> {
  const propre = normaliserReglage(reglage);
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO erp_metiers (tenant_id, metier, ajoutes, retires, modifie_le)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (tenant_id)
         DO UPDATE SET metier = EXCLUDED.metier,
                       ajoutes = EXCLUDED.ajoutes,
                       retires = EXCLUDED.retires,
                       modifie_le = now()`,
      [tenantId, propre.metier, propre.ajoutes, propre.retires],
    );
  });
  return propre;
}

/**
 * Le métier réglé par l'entreprise, ou `null` — pour qui écrit COMME l'écran
 * (l'assistant) et doit partir des mêmes valeurs de départ.
 *
 * Une lecture qui échoue rend `null` : l'assistant écrit alors comme l'ERP
 * d'avant les métiers, plutôt que de refuser de créer une fiche.
 */
export async function metierDeLEntreprise(tenantId: string): Promise<MetierId | null> {
  try {
    return (await reglageDeLEntreprise(tenantId))?.metier ?? null;
  } catch (err) {
    console.error(`[metier] tenant ${tenantId} — métier illisible, l'assistant écrit sans lui`, err);
    return null;
  }
}

/**
 * Les écrans que l'ERP ne propose pas à cette entreprise, en clés `erp/slug`.
 *
 * ⚠️  Une lecture qui échoue rend une liste VIDE, et le dit au journal : cette
 *     fonction est appelée par le gabarit de chaque logiciel. Un réglage de
 *     confort illisible ne doit pas faire tomber le CRM, le RH et l'ERP —
 *     mieux vaut montrer un écran de trop pendant une panne.
 */
export async function ecransCachesPourLEntreprise(tenantId: string): Promise<string[]> {
  try {
    return ecransCaches(await reglageDeLEntreprise(tenantId));
  } catch (err) {
    console.error(`[metier] tenant ${tenantId} — réglage illisible, l'ERP s'affiche en entier`, err);
    return [];
  }
}
