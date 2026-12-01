import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { idsAutorises } from "@/lib/mail/marquage";
import { estNouveau } from "@/lib/mail/lecture-calcul";
import type { Boite } from "@/lib/mail/depot";
import type { MessageResume } from "@/lib/mail/messages";
import type { AccesMail } from "@/lib/mail/visibilite";

/**
 * Lu ou pas encore : l'état de lecture de chaque message, PAR PERSONNE.
 *
 * Demandé par le propriétaire le 20/10/2026 : « on ne voit pas quand un mail a
 * déjà été ouvert et est nouveau ». La règle est dans `lecture-calcul.ts`, les
 * raisons dans la migration 094 : pas chez Frappe (son état « lu » ne tient
 * pas, et il serait celui du compte de service, donc de toute l'équipe).
 */

/**
 * Parmi ces messages, lesquels sont nouveaux pour cette personne ?
 *
 * Deux requêtes pour toute la page, jamais une par ligne : les gestes sur ces
 * messages, et l'heure de découverte de ses boîtes.
 */
export async function nouveauxParmi(
  tenantId: string,
  userId: string,
  messages: readonly MessageResume[],
  boites: readonly Boite[],
): Promise<Set<string>> {
  if (messages.length === 0) return new Set();

  const { gestes, decouvertes } = await withTenant(tenantId, async (tx) => {
    const g = await tx.query<{ message_id: string; lu: boolean }>(
      `SELECT message_id, lu FROM mail_lectures
        WHERE tenant_id = app_current_tenant() AND user_id = $1
          AND message_id = ANY($2::varchar[])`,
      [userId, messages.map((m) => m.id)],
    );
    const d = await tx.query<{ boite_id: string; decouverte_le: Date }>(
      `SELECT boite_id, decouverte_le FROM mail_vus
        WHERE user_id = $1 AND boite_id = ANY($2::uuid[])`,
      [userId, boites.map((b) => b.id)],
    );
    return { gestes: g.rows, decouvertes: d.rows };
  });

  const geste = new Map(gestes.map((r) => [r.message_id, r.lu]));
  const parId = new Map(decouvertes.map((r) => [r.boite_id, r.decouverte_le]));
  // Le message porte le compte Frappe ; le repère, l'identifiant de NOTRE boîte.
  const parCompte = new Map<string, Date>();
  for (const b of boites) {
    const d = parId.get(b.id);
    if (b.compteFrappe && d) parCompte.set(b.compteFrappe, d);
  }

  const maintenant = Date.now();
  return new Set(
    messages
      .filter((m) => estNouveau(m, geste.get(m.id), parCompte.get(m.boite), maintenant))
      .map((m) => m.id),
  );
}

/** Pose l'état de ces messages, sans contrôle : réservé aux appelants qui l'ont fait. */
async function poser(tenantId: string, userId: string, ids: string[], lu: boolean): Promise<void> {
  if (ids.length === 0) return;
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO mail_lectures (tenant_id, user_id, message_id, lu)
            SELECT app_current_tenant(), $1, m, $3 FROM unnest($2::varchar[]) AS m
       ON CONFLICT (tenant_id, user_id, message_id)
       DO UPDATE SET lu = EXCLUDED.lu, le = now()`,
      [userId, ids, lu],
    );
  });
}

/**
 * « Je l'ai ouvert. »
 *
 * ⚠️  Appelé par l'écran `/mail` pour le message qu'il AFFICHE, que
 *     `lireMessage` a déjà refusé hors des boîtes de la personne : le droit est
 *     vérifié, ne pas le refaire ici coûte une requête Frappe de moins.
 */
export async function marquerOuvert(tenantId: string, userId: string, messageId: string): Promise<void> {
  await poser(tenantId, userId, [messageId], true);
}

/**
 * « Marquer comme lu » / « comme non lu », sur un lot coché.
 *
 * ⚠️  Le droit de marquer est celui de LIRE : sans ce contrôle, `mail_lectures`
 *     dirait si un identifiant existe dans la boîte d'un collègue. Les deux
 *     nombres sont rendus, comme pour la corbeille.
 */
export async function marquerLecture(
  tenantId: string,
  acces: AccesMail,
  ids: string[],
  lu: boolean,
): Promise<{ faits: number; ignores: number }> {
  const demandes = new Set(ids.map((i) => i.trim()).filter(Boolean));
  const autorises = await idsAutorises(tenantId, acces, ids);
  await poser(tenantId, acces.userId, autorises, lu);
  return { faits: autorises.length, ignores: demandes.size - autorises.length };
}
