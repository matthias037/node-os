import "server-only";

import { visiteParId } from "@/config/visites";
import { espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { withTenant } from "@/lib/db/tenant";

/**
 * Ce que chaque personne a déjà suivi des visites guidées.
 *
 * ── La personne, pas l'entreprise ───────────────────────────────────────────
 *
 * La politique de la table cloisonne par ENTREPRISE ; c'est chaque requête, ici,
 * qui s'en tient à la personne connectée. Rien de secret dans ces lignes — mais
 * un collègue qui a passé la visite ne doit pas la faire disparaître chez les
 * autres.
 */

/**
 * Les visites guidées sont-elles ouvertes à cet espace ?
 *
 * ── Fermées par défaut ──────────────────────────────────────────────────────
 *
 * `VISITES_GUIDEES_ESPACES`, même grammaire que les autres ouvertures
 * (`lib/comptes-relies/ouverture.ts`) : vide = personne, des identifiants
 * d'entreprise = celles-là, `*` = tout le monde.
 *
 * Une visite guidée pose un voile sur l'écran de quelqu'un qui arrive. Elle a
 * été regardée sur la planche de design, jamais sur un vrai écran connecté :
 * tant qu'elle n'y a pas été vue, aucun client ne doit la rencontrer — une
 * visite qui se coincerait sur le premier écran d'un nouveau client ferait
 * l'inverse de ce qu'on lui demande.
 */
export function visitesOuvertesA(tenantId: string): boolean {
  return espaceOuvert(tenantId, process.env.VISITES_GUIDEES_ESPACES);
}

export type EtatDeVisite = "faite" | "passee";

export function estUnEtat(v: unknown): v is EtatDeVisite {
  return v === "faite" || v === "passee";
}

/**
 * Les visites que cette personne ne doit plus se voir proposer.
 *
 * ── Chacun, une fois ────────────────────────────────────────────────────────
 *
 * La première version ne proposait les gestes guidés qu'aux comptes de moins de
 * trente jours. Matthias a tranché le 12/10/2026 : CHAQUE personne voit chaque
 * visite, une seule fois — les anciens comptes compris. Il n'y a donc plus
 * qu'une question à poser à la base : qu'a-t-elle déjà vu ?
 */
export async function visitesVues(tenantId: string, userId: string): Promise<string[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ visite: string }>("SELECT visite FROM visites_guidees WHERE user_id = $1 ORDER BY visite", [userId]);
    return rows.map((r) => r.visite);
  });
}

/**
 * Note qu'une visite a été suivie, ou passée.
 *
 * ⚠️  « faite » ne redevient jamais « passee » : quelqu'un qui REVOIT une visite
 *     déjà suivie et la quitte en route ne l'a pas « dé-suivie ». L'inverse,
 *     lui, se met à jour — passer une visite puis la suivre vaut « faite ».
 *
 * Rend `false` pour une visite que le code ne connaît pas : rien n'est écrit.
 */
export async function noterVisite(tenantId: string, userId: string, visite: string, etat: EtatDeVisite): Promise<boolean> {
  if (!visiteParId(visite)) return false;
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO visites_guidees (tenant_id, user_id, visite, etat)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, visite) DO UPDATE
         SET etat = EXCLUDED.etat, le = now()
       WHERE visites_guidees.etat <> 'faite'`,
      [tenantId, userId, visite, etat],
    ),
  );
  return true;
}
