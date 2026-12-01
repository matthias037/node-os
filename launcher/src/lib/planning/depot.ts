import "server-only";

import { randomUUID } from "node:crypto";

import { withTenant } from "@/lib/db/tenant";
import type { ElementAgenda } from "@/lib/agenda/ics";
import type { Contexte } from "@/lib/agenda/lecture";
import { creneauEnElement, type Creneau, type SaisieCreneau } from "@/lib/planning/creneaux";

/**
 * Les créneaux du planning d'équipe, en base (`planning_creneaux`, migration 087).
 *
 * L'entreprise est imposée par la politique de ligne. Qui a le droit d'écrire
 * (le Dirigeant) se décide dans les routes ; ici, tout passe par `withTenant`.
 */

interface Ligne {
  id: string;
  salarie: string;
  salarie_nom: string;
  jour: string;
  debut: string;
  fin: string;
  pause_minutes: number;
  genre: Creneau["genre"];
  titre: string;
  lieu: string;
  note: string;
  lien_type: Creneau["lienType"];
  lien_ref: string | null;
  lien_libelle: string;
  serie: string | null;
  modifie_le: Date;
}

// Dates et heures en TEXTE : un `date` lu par le pilote glisse d'un jour selon le fuseau du serveur.
const COLONNES = `id, salarie, salarie_nom, to_char(jour, 'YYYY-MM-DD') AS jour, to_char(debut, 'HH24:MI') AS debut,
  to_char(fin, 'HH24:MI') AS fin, pause_minutes, genre, titre, lieu, note, lien_type, lien_ref, lien_libelle, serie, modifie_le`;

const versCreneau = (l: Ligne): Creneau => ({
  id: l.id,
  salarie: l.salarie,
  salarieNom: l.salarie_nom,
  jour: l.jour,
  debut: l.debut,
  fin: l.fin,
  pauseMinutes: l.pause_minutes,
  genre: l.genre,
  titre: l.titre,
  lieu: l.lieu,
  note: l.note,
  lienType: l.lien_type,
  lienRef: l.lien_ref,
  lienLibelle: l.lien_libelle,
  serie: l.serie,
  modifieLe: l.modifie_le.toISOString(),
});

/** Au-delà, l'entreprise ne planifie plus, elle archive : l'ajout est refusé. */
export const MAX_PAR_ENTREPRISE = 50_000;

export class PlanningPlein extends Error {
  constructor() {
    super("Le planning compte déjà 50 000 créneaux : les plus anciens partent après treize mois.");
    this.name = "PlanningPlein";
  }
}

/** Les créneaux de la période (jours inclus), pour toute l'entreprise ou pour certains salariés. */
export async function creneauxEntre(tenantId: string, du: string, au: string, salaries?: readonly string[]): Promise<Creneau[]> {
  if (salaries && salaries.length === 0) return [];
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES} FROM planning_creneaux
        WHERE tenant_id = app_current_tenant() AND jour BETWEEN $1::date AND $2::date
          ${salaries ? "AND salarie = ANY($3::text[])" : ""}
        ORDER BY jour, debut, salarie_nom
        LIMIT 5000`,
      salaries ? [du, au, salaries] : [du, au],
    ),
  );
  return rows.map(versCreneau);
}

/**
 * Pose des créneaux d'un coup — une saisie et sa répétition, ou une semaine
 * copiée. Tout ou rien : une ligne refusée par la base annule le lot.
 *
 * @param serie Vrai pour relier les créneaux (une répétition) : ils se retirent ensemble.
 */
export async function poserCreneaux(
  tenantId: string,
  creePar: string,
  saisies: readonly SaisieCreneau[],
  serie: boolean,
): Promise<Creneau[]> {
  if (saisies.length === 0) return [];
  const idSerie = serie && saisies.length > 1 ? randomUUID() : null;
  return withTenant(tenantId, async (tx) => {
    const { rows: compte } = await tx.query<{ n: string }>(
      "SELECT count(*) AS n FROM planning_creneaux WHERE tenant_id = app_current_tenant()",
    );
    if (Number(compte[0]?.n ?? 0) + saisies.length > MAX_PAR_ENTREPRISE) throw new PlanningPlein();
    const sortie: Creneau[] = [];
    for (const s of saisies) {
      const { rows } = await tx.query<Ligne>(
        `INSERT INTO planning_creneaux
           (tenant_id, salarie, salarie_nom, jour, debut, fin, pause_minutes, genre, titre, lieu, note,
            lien_type, lien_ref, lien_libelle, serie, cree_par)
         VALUES (app_current_tenant(), $1, $2, $3::date, $4::time, $5::time, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING ${COLONNES}`,
        [s.salarie, s.salarieNom, s.jour, s.debut, s.fin, s.pauseMinutes, s.genre, s.titre, s.lieu, s.note,
          s.lienType, s.lienRef, s.lienLibelle, idSerie, creePar],
      );
      sortie.push(versCreneau(rows[0]));
    }
    return sortie;
  });
}

/** Remplace un créneau (déplacé, modifié). `null` s'il n'existe plus. */
export async function modifierCreneau(tenantId: string, id: string, s: SaisieCreneau): Promise<Creneau | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `UPDATE planning_creneaux
          SET salarie = $2, salarie_nom = $3, jour = $4::date, debut = $5::time, fin = $6::time, pause_minutes = $7,
              genre = $8, titre = $9, lieu = $10, note = $11, lien_type = $12, lien_ref = $13, lien_libelle = $14,
              modifie_le = now()
        WHERE tenant_id = app_current_tenant() AND id = $1
        RETURNING ${COLONNES}`,
      [id, s.salarie, s.salarieNom, s.jour, s.debut, s.fin, s.pauseMinutes, s.genre, s.titre, s.lieu, s.note,
        s.lienType, s.lienRef, s.lienLibelle],
    ),
  );
  return rows[0] ? versCreneau(rows[0]) : null;
}

/**
 * Retire un créneau — ou, avec `toute`, toute sa série à partir de ce jour
 * (les jours passés d'une série restent : ils ont eu lieu).
 *
 * @returns les créneaux retirés (pour mettre à jour l'agenda des salariés concernés).
 */
export async function retirerCreneau(tenantId: string, id: string, toute: boolean): Promise<Array<{ salarie: string }>> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return [];
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ salarie: string }>(
      toute
        ? `DELETE FROM planning_creneaux
            WHERE tenant_id = app_current_tenant()
              AND (id = $1 OR (serie IS NOT NULL AND serie = (SELECT serie FROM planning_creneaux WHERE id = $1)
                   AND jour >= (SELECT jour FROM planning_creneaux WHERE id = $1)))
            RETURNING salarie`
        : "DELETE FROM planning_creneaux WHERE tenant_id = app_current_tenant() AND id = $1 RETURNING salarie",
      [id],
    ),
  );
  return rows;
}

/**
 * Fait entrer « Mon planning » dans l'agenda de ces personnes (lien
 * d'abonnement et miroirs), s'il y en a un et que la source n'y est pas — la
 * même règle que `inscrireLaSource` pour les rendez-vous.
 *
 * @param courriels Les adresses des salariés planifiés (`Employee.user_id`).
 * @returns les comptes NØDE OS qui ont un miroir à mettre à jour.
 */
export async function inscrirePlanning(tenantId: string, courriels: readonly string[]): Promise<string[]> {
  if (courriels.length === 0) return [];
  return withTenant(tenantId, async (tx) => {
    const { rows: comptes } = await tx.query<{ id: string }>(
      "SELECT id FROM users WHERE tenant_id = app_current_tenant() AND lower(email) = ANY($1::text[])",
      [courriels.map((c) => c.toLowerCase())],
    );
    const ids = comptes.map((c) => c.id);
    if (ids.length === 0) return [];
    await tx.query(
      `UPDATE agenda_abonnements SET sources = array_append(sources, 'planning'), maj_le = now()
        WHERE tenant_id = app_current_tenant() AND user_id = ANY($1::uuid[]) AND NOT ('planning' = ANY(sources))`,
      [ids],
    );
    await tx.query(
      `UPDATE agenda_miroirs SET sources = array_append(sources, 'planning'), maj_le = now()
        WHERE tenant_id = app_current_tenant() AND user_id = ANY($1::uuid[]) AND NOT ('planning' = ANY(sources))`,
      [ids],
    );
    const { rows } = await tx.query<{ user_id: string }>(
      "SELECT DISTINCT user_id FROM agenda_miroirs WHERE tenant_id = app_current_tenant() AND user_id = ANY($1::uuid[])",
      [ids],
    );
    return rows.map((r) => r.user_id);
  });
}

/** La lecture que `lireAgenda` attend pour la source « Mon planning », dans cette entreprise. */
export const lecteurDuPlanning =
  (tenantId: string, contexte: Contexte) =>
  async (fiches: string[], du: string, au: string): Promise<ElementAgenda[]> =>
    (await creneauxEntre(tenantId, du, au, fiches)).map((c) => creneauEnElement(c, contexte));
