import "server-only";

import { withTenant } from "@/lib/db/tenant";
import type { Affaire } from "@/lib/pointage/affaires";

/**
 * Le compteur de temps masqué : une affaire qui avance sans opérateur.
 *
 * ⚠️  C'EST UN COMPTEUR D'AFFAIRE, PAS UN COMPTEUR DE PERSONNE. Voir la
 *     migration 043 : le mettre dans la feuille de temps du salarié ferait
 *     facturer deux fois la même heure, et ERPNext refuserait de toute façon le
 *     chevauchement.
 */

export interface MasqueEnCours {
  id: string;
  affaire: string;
  affaireLibelle: string;
  debut: string;
  ouvertParNom: string;
}

export async function masquesEnCours(tenantId: string): Promise<MasqueEnCours[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      affaire: string;
      affaire_libelle: string;
      debut: Date;
      ouvert_par_nom: string;
    }>(
      `SELECT id, affaire, affaire_libelle, debut, ouvert_par_nom
         FROM pointage_temps_masque
        WHERE fin IS NULL
        ORDER BY debut`,
    );
    return rows;
  });

  return rows.map((r) => ({
    id: r.id,
    affaire: r.affaire,
    affaireLibelle: r.affaire_libelle,
    debut: r.debut.toISOString(),
    ouvertParNom: r.ouvert_par_nom,
  }));
}

/**
 * Ouvre un compteur.
 *
 * ⚠️  Rend `false` si l'affaire en a DÉJÀ un — c'est l'index partiel de la
 *     migration 043 qui tranche, pas une lecture préalable. Entre le « est-ce
 *     libre ? » et l'insertion, deux bornes peuvent passer.
 */
export async function ouvrirMasque(
  tenantId: string,
  affaire: Affaire,
  employe: string,
  employeNom: string,
  borneNom: string,
): Promise<boolean> {
  try {
    await withTenant(tenantId, async (tx) => {
      await tx.query(
        `INSERT INTO pointage_temps_masque
           (tenant_id, affaire_type, affaire, affaire_libelle,
            ouvert_par, ouvert_par_nom, borne)
         VALUES (app_current_tenant(), $1, $2, $3, $4, $5, $6)`,
        [
          affaire.type,
          affaire.id,
          affaire.libelle.slice(0, 300),
          employe,
          employeNom.slice(0, 200),
          borneNom.slice(0, 120),
        ],
      );
    });
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/pointage_temps_masque_unicite/.test(message)) return false;
    throw err;
  }
}

/** Ferme le compteur d'une affaire, et rend sa durée en millisecondes. */
export async function fermerMasque(
  tenantId: string,
  affaire: string,
  employe: string,
  employeNom: string,
): Promise<number | null> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ debut: Date; fin: Date }>(
      `UPDATE pointage_temps_masque
          SET fin = now(), ferme_par = $2, ferme_par_nom = $3
        WHERE affaire = $1 AND fin IS NULL
        RETURNING debut, fin`,
      [affaire, employe, employeNom.slice(0, 200)],
    );
    return rows;
  });

  const r = rows[0];
  return r ? r.fin.getTime() - r.debut.getTime() : null;
}

export interface TotalAffaire {
  affaire: string;
  affaireLibelle: string;
  /** Millisecondes cumulées, périodes closes seulement. */
  masqueMs: number;
  /** Vrai si un compteur tourne encore sur cette affaire. */
  enCours: boolean;
}

/**
 * Le cumul par affaire, pour l'écran de réglages.
 *
 * ⚠️  LES PÉRIODES OUVERTES NE SONT PAS COMPTÉES dans le total, mais signalées.
 *     Additionner « maintenant moins le début » ferait grossir un chiffre à
 *     chaque rafraîchissement, y compris pour une machine qu'on a oublié
 *     d'arrêter vendredi soir — et ce total-là finirait dans un devis.
 */
export async function totauxMasques(tenantId: string): Promise<TotalAffaire[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      affaire: string;
      affaire_libelle: string;
      masque_ms: string;
      en_cours: boolean;
    }>(
      `SELECT affaire,
              max(affaire_libelle) AS affaire_libelle,
              coalesce(sum(extract(epoch FROM (fin - debut)) * 1000)
                       FILTER (WHERE fin IS NOT NULL), 0)::bigint AS masque_ms,
              bool_or(fin IS NULL) AS en_cours
         FROM pointage_temps_masque
        GROUP BY affaire
        ORDER BY max(debut) DESC
        LIMIT 50`,
    );
    return rows;
  });

  return rows.map((r) => ({
    affaire: r.affaire,
    affaireLibelle: r.affaire_libelle,
    masqueMs: Number(r.masque_ms),
    enCours: r.en_cours,
  }));
}
