import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { enregistreEnElement, type RendezVousEnregistre, type SaisieRendezVous } from "@/lib/agenda/enregistres";
import type { ElementAgenda } from "@/lib/agenda/ics";
import type { Contexte } from "@/lib/agenda/lecture";

/**
 * Les rendez-vous enregistrés, dans la base (`rendez_vous`, migration 081).
 *
 * ⚠️  CHAQUE requête filtre sur `user_id` EN PLUS de l'entreprise (que la
 *     politique de ligne impose) : un rendez-vous est à une personne. Le
 *     Dirigeant ne lit pas ceux de ses salariés — rien ici ne le permet.
 */

/** Au-delà, l'ajout est refusé : de quoi tenir des années d'agenda, pas de quoi remplir la base. */
const MAX_PAR_PERSONNE = 2000;

interface Ligne {
  id: string;
  titre: string;
  jour: string;
  dernier_jour: string | null;
  debut: string | null;
  fin: string | null;
  lieu: string;
  visio: string | null;
  note: string;
  origine: string | null;
  modifie_le: Date;
}

// Les dates et les heures sortent en TEXTE : un `date` lu par le pilote devient un
// instant à minuit dans le fuseau du processus, et glisse d'un jour selon le serveur.
const COLONNES = `id, titre, to_char(jour, 'YYYY-MM-DD') AS jour, to_char(dernier_jour, 'YYYY-MM-DD') AS dernier_jour,
  to_char(debut, 'HH24:MI') AS debut, to_char(fin, 'HH24:MI') AS fin, lieu, visio, note, origine, modifie_le`;

const versRendezVous = (l: Ligne): RendezVousEnregistre => ({
  id: l.id,
  titre: l.titre,
  jour: l.jour,
  dernierJour: l.dernier_jour,
  debut: l.debut,
  fin: l.fin,
  lieu: l.lieu,
  visio: l.visio,
  note: l.note,
  origine: l.origine,
  modifieLe: l.modifie_le,
});

export class TropDeRendezVous extends Error {
  constructor() {
    super(`Vous avez déjà ${MAX_PAR_PERSONNE} rendez-vous enregistrés : retirez-en avant d'en ajouter.`);
    this.name = "TropDeRendezVous";
  }
}

/**
 * Enregistre le rendez-vous — ou rend celui qui l'est déjà, si le même message
 * a déjà donné le même rendez-vous (`deja`). Deux clics ne font qu'une ligne.
 */
export async function enregistrerRendezVous(
  tenantId: string,
  userId: string,
  s: SaisieRendezVous,
): Promise<{ rendezVous: RendezVousEnregistre; deja: boolean }> {
  return withTenant(tenantId, async (tx) => {
    if (s.origine) {
      const { rows } = await tx.query<Ligne>(
        `SELECT ${COLONNES} FROM rendez_vous
          WHERE tenant_id = app_current_tenant() AND user_id = $1 AND origine = $2 AND jour = $3::date
            AND COALESCE(debut, '00:00'::time) = COALESCE($4::time, '00:00'::time)`,
        [userId, s.origine, s.jour, s.debut],
      );
      if (rows[0]) return { rendezVous: versRendezVous(rows[0]), deja: true };
    }
    const { rows: compte } = await tx.query<{ n: string }>(
      "SELECT count(*) AS n FROM rendez_vous WHERE tenant_id = app_current_tenant() AND user_id = $1",
      [userId],
    );
    if (Number(compte[0]?.n ?? 0) >= MAX_PAR_PERSONNE) throw new TropDeRendezVous();

    const { rows } = await tx.query<Ligne>(
      `INSERT INTO rendez_vous (tenant_id, user_id, titre, jour, dernier_jour, debut, fin, lieu, visio, note, origine)
       VALUES (app_current_tenant(), $1, $2, $3::date, $4::date, $5::time, $6::time, $7, $8, $9, $10)
       RETURNING ${COLONNES}`,
      [userId, s.titre, s.jour, s.dernierJour, s.debut, s.fin, s.lieu, s.visio, s.note, s.origine],
    );
    return { rendezVous: versRendezVous(rows[0]), deja: false };
  });
}

/** Ceux de la personne qui touchent la période « du … au … » (jours inclus), dans l'ordre du temps. */
export async function rendezVousEntre(
  tenantId: string,
  userId: string,
  du: string,
  au: string,
): Promise<RendezVousEnregistre[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES} FROM rendez_vous
        WHERE tenant_id = app_current_tenant() AND user_id = $1
          AND jour <= $3::date AND COALESCE(dernier_jour, jour) >= $2::date
        ORDER BY jour, debut NULLS FIRST, titre
        LIMIT 1000`,
      [userId, du, au],
    ),
  );
  return rows.map(versRendezVous);
}

/** L'un des rendez-vous de la personne, par son identifiant ; `null` s'il n'existe pas ou n'est pas le sien. */
export async function rendezVousParId(tenantId: string, userId: string, id: string): Promise<RendezVousEnregistre | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES} FROM rendez_vous WHERE tenant_id = app_current_tenant() AND user_id = $1 AND id = $2`,
      [userId, id],
    ),
  );
  return rows[0] ? versRendezVous(rows[0]) : null;
}

/**
 * Corrige l'un des rendez-vous de la personne : la saisie COMPLÈTE, déjà relue
 * par `saisieValide`. Rend `null` s'il n'existe pas ou n'est pas le sien.
 *
 * Demandé le 23/10/2026 : « précise que c'est en visioconférence » — faute de ce
 * chemin, l'assistant ajoutait un SECOND rendez-vous au lieu de corriger le premier.
 */
export async function modifierRendezVous(
  tenantId: string,
  userId: string,
  id: string,
  s: SaisieRendezVous,
): Promise<RendezVousEnregistre | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `UPDATE rendez_vous
          SET titre = $3, jour = $4::date, dernier_jour = $5::date, debut = $6::time, fin = $7::time,
              lieu = $8, visio = $9, note = $10, modifie_le = now()
        WHERE tenant_id = app_current_tenant() AND user_id = $1 AND id = $2
        RETURNING ${COLONNES}`,
      [userId, id, s.titre, s.jour, s.dernierJour, s.debut, s.fin, s.lieu, s.visio, s.note],
    ),
  );
  return rows[0] ? versRendezVous(rows[0]) : null;
}

/** @returns `true` si la personne avait bien ce rendez-vous, et qu'il est retiré. */
export async function retirerRendezVous(tenantId: string, userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const { rowCount } = await withTenant(tenantId, (tx) =>
    tx.query("DELETE FROM rendez_vous WHERE tenant_id = app_current_tenant() AND user_id = $1 AND id = $2", [userId, id]),
  );
  return (rowCount ?? 0) > 0;
}

/** La lecture que `lireAgenda` attend pour la source « Mes rendez-vous », pour cette personne. */
export const lecteurDesEnregistres =
  (tenantId: string, userId: string, contexte: Contexte) =>
  async (du: string, au: string): Promise<ElementAgenda[]> =>
    (await rendezVousEntre(tenantId, userId, du, au)).map((r) => enregistreEnElement(r, contexte));

/**
 * Fait entrer « Mes rendez-vous » dans l'agenda de la personne — lien
 * d'abonnement et miroirs — s'il y en a un et que la source n'y est pas.
 *
 * Appelé quand elle ENREGISTRE un rendez-vous : le geste dit qu'elle le veut
 * dans son agenda. Sans cela, un agenda réglé avant l'arrivée de cette source
 * ne le montrerait jamais, et le bouton aurait l'air de ne rien faire. Une
 * personne qui décoche ensuite la case n'est plus touchée qu'à son prochain
 * enregistrement.
 *
 * @returns `true` si la personne a un agenda relié (un miroir) à mettre à jour.
 */
export async function inscrireLaSource(tenantId: string, userId: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE agenda_abonnements SET sources = array_append(sources, 'rendezvous'), maj_le = now()
        WHERE tenant_id = app_current_tenant() AND user_id = $1 AND NOT ('rendezvous' = ANY(sources))`,
      [userId],
    );
    await tx.query(
      `UPDATE agenda_miroirs SET sources = array_append(sources, 'rendezvous'), maj_le = now()
        WHERE tenant_id = app_current_tenant() AND user_id = $1 AND NOT ('rendezvous' = ANY(sources))`,
      [userId],
    );
    const { rows } = await tx.query<{ n: string }>(
      "SELECT count(*) AS n FROM agenda_miroirs WHERE tenant_id = app_current_tenant() AND user_id = $1",
      [userId],
    );
    return Number(rows[0]?.n ?? 0) > 0;
  });
}
