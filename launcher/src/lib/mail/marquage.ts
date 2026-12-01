import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { callMethodOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { comptesAutorises } from "@/lib/mail/messages";
import { assurerEcritureMessages } from "@/lib/mail/droit-ecriture";
import type { AccesMail } from "@/lib/mail/visibilite";

/**
 * Ranger sa boîte : corbeille, indésirables, retour en réception, et suivi.
 *
 * ── Les deux marquages n'ont PAS la même nature, et c'est structurant ──────
 *
 * L'ÉTAT (`email_status`) est une propriété DU MESSAGE : mettre à la corbeille
 * le retire de la boîte de réception de tous ceux qui la relèvent. Il vit donc
 * chez Frappe, avec le message.
 *
 * LE SUIVI (l'étoile) est un marque-page PERSONNEL : il n'appartient qu'à celui
 * qui le pose. Il vit dans `mail_suivis`, chez nous, avec `user_id` dans sa clé.
 *
 * ⚠️  Les confondre serait le défaut le plus vraisemblable de ce fichier. Une
 *     étoile posée chez Frappe apparaîtrait chez tous les collègues qui
 *     partagent la boîte — et sous l'identité du compte de service, puisque
 *     c'est lui qui écrit. Voir la migration 035.
 */

/** Les trois états que Frappe accepte, et rien d'autre. */
export type EtatMessage = "Open" | "Trash" | "Spam";

const ETATS = new Set<EtatMessage>(["Open", "Trash", "Spam"]);

export function estEtat(v: unknown): v is EtatMessage {
  return typeof v === "string" && ETATS.has(v as EtatMessage);
}

/**
 * Ne garde, parmi ces identifiants, que ceux que l'appelant a le droit de voir.
 *
 * ── Le contrôle est dans le FILTRE ─────────────────────────────────────────
 *
 * ⚠️  On demande à Frappe « parmi ces identifiants, lesquels sont dans MES
 *     boîtes ? » plutôt que « ces identifiants existent-ils ? » suivi d'une
 *     comparaison en TypeScript. La différence est décisive : un `return`
 *     oublié dans une comparaison laisse passer ; un filtre absent ne rend
 *     rien. La faute la plus probable doit être celle qui bloque.
 *
 * Rendre les seuls identifiants AUTORISÉS, plutôt qu'un booléen global, évite
 * aussi qu'un identifiant étranger glissé dans un lot de vingt fasse échouer
 * l'opération entière — ou, pire, la fasse réussir sur les vingt.
 */
export async function idsAutorises(
  tenantId: string,
  acces: AccesMail,
  ids: string[],
): Promise<string[]> {
  const demandes = [...new Set(ids.map((i) => i.trim()).filter(Boolean))].slice(0, 50);
  if (demandes.length === 0) return [];

  const comptes = await comptesAutorises(tenantId, acces);
  if (comptes.length === 0) return [];

  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<{ name: string }>(target, "Communication", {
    fields: ["name"],
    filters: [
      ["name", "in", demandes],
      ["email_account", "in", comptes],
    ],
    limit: demandes.length,
  });
  return lignes.map((l) => l.name);
}

export interface ResultatMarquage {
  /** Messages effectivement marqués. */
  faits: number;
  /**
   * Messages écartés parce qu'ils ne sont pas dans les boîtes de l'appelant,
   * ou qu'ils n'existent plus.
   *
   * ⚠️  Compté et RENDU, jamais avalé. Sans ce nombre, l'écran annoncerait
   *     « 20 messages déplacés » après en avoir déplacé trois, et l'utilisateur
   *     croirait sa boîte rangée.
   */
  ignores: number;
}

/**
 * Déplace des messages entre réception, corbeille et indésirables.
 *
 * ── Ce que cela ne fait PAS ────────────────────────────────────────────────
 *
 * ⚠️  RIEN N'EST SUPPRIMÉ, ni chez nous ni chez l'hébergeur du client. « Mettre
 *     à la corbeille » pose un état sur le message, et les libellés du rail le
 *     disent : « mis à la corbeille ICI ». Nous ne relevons qu'INBOX et
 *     n'écrivons dans aucun dossier distant — vider cette corbeille ne toucherait
 *     pas Gmail, et laisser croire le contraire ferait perdre des messages à
 *     quelqu'un qui compte dessus.
 *
 * ── Un par un, et non en lot ───────────────────────────────────────────────
 *
 * `frappe.client.set_value` ne prend qu'un document. La boucle est donc bornée
 * à cinquante par `idsAutorises` : au-delà, une seule requête d'écran
 * occuperait le serveur assez longtemps pour que le navigateur abandonne.
 */
export async function changerEtat(
  tenantId: string,
  acces: AccesMail,
  ids: string[],
  etat: EtatMessage,
): Promise<ResultatMarquage> {
  const autorises = await idsAutorises(tenantId, acces, ids);
  const demandes = new Set(ids.map((i) => i.trim()).filter(Boolean));

  const target = await resolveTenantTarget(tenantId);
  // ⚠️  Sans ce droit, CHAQUE `set_value` ci-dessous répond 403 — et la boucle
  //     les compte tous en « ignorés », comme des messages hors de ses boîtes.
  //     C'est ainsi que la corbeille n'a jamais marché sans que rien ne le dise.
  //     Voir `lib/mail/droit-ecriture.ts`.
  if (autorises.length > 0) await assurerEcritureMessages(target);
  let faits = 0;
  for (const id of autorises) {
    try {
      await callMethodOnTarget(target, "frappe.client.set_value", {
        doctype: "Communication",
        name: id,
        fieldname: "email_status",
        value: etat,
      });
      faits++;
    } catch (err) {
      // Un message qui refuse ne doit pas emporter les dix-neuf autres. Il
      // sera compté comme ignoré, ce que l'écran annonce — mais le refus est
      // JOURNALISÉ : avalé, il a caché trois semaines une corbeille inopérante.
      console.error(`[mail] changement d'état refusé pour ${id}`, err);
    }
  }
  return { faits, ignores: demandes.size - faits };
}

/**
 * Pose ou retire l'étoile, et rend l'état APRÈS le geste.
 *
 * ── Pourquoi une bascule plutôt qu'un « poser » et un « retirer » ──────────
 *
 * Parce que l'écran ne sait pas toujours l'état courant au moment du clic — la
 * liste peut dater de quelques secondes. Deux routes obligeraient le navigateur
 * à décider, et un double-clic rapide poserait deux fois l'étoile ou la
 * retirerait deux fois. La bascule est décidée par la base, sous transaction.
 *
 * ⚠️  Le droit de suivre un message est le droit de le LIRE, vérifié ici comme
 *     ailleurs. Sans ce contrôle, `mail_suivis` deviendrait un moyen d'établir
 *     qu'un identifiant existe dans la boîte d'un collègue.
 */
export async function basculerSuivi(
  tenantId: string,
  acces: AccesMail,
  messageId: string,
): Promise<{ suivi: boolean } | null> {
  const [autorise] = await idsAutorises(tenantId, acces, [messageId]);
  if (!autorise) return null;

  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `DELETE FROM mail_suivis
        WHERE tenant_id = app_current_tenant() AND user_id = $1 AND message_id = $2`,
      [acces.userId, autorise],
    );
    if (rowCount && rowCount > 0) return { suivi: false };

    await tx.query(
      `INSERT INTO mail_suivis (tenant_id, user_id, message_id)
       VALUES (app_current_tenant(), $1, $2)
       ON CONFLICT DO NOTHING`,
      [acces.userId, autorise],
    );
    return { suivi: true };
  });
}

/**
 * Parmi ces messages, lesquels la personne suit-elle ?
 *
 * Une seule requête pour toute la page : interroger ligne par ligne ferait
 * cinquante allers-retours PostgreSQL sur le chemin de rendu.
 */
export async function suivisParmi(
  tenantId: string,
  userId: string,
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ message_id: string }>(
      `SELECT message_id FROM mail_suivis
        WHERE tenant_id = app_current_tenant() AND user_id = $1 AND message_id = ANY($2::varchar[])`,
      [userId, ids],
    );
    return rows;
  });
  return new Set(rows.map((r) => r.message_id));
}

/**
 * Tous les messages suivis par cette personne, les plus récents d'abord.
 *
 * ⚠️  Rend des IDENTIFIANTS, pas des messages. Le contenu est ensuite lu chez
 *     Frappe avec le filtre habituel sur les boîtes autorisées : un message
 *     suivi dans une boîte à laquelle on a perdu l'accès ne doit pas
 *     réapparaître par cette porte.
 */
export async function idsSuivis(
  tenantId: string,
  userId: string,
  limite = 100,
): Promise<string[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ message_id: string }>(
      `SELECT message_id FROM mail_suivis
        WHERE tenant_id = app_current_tenant() AND user_id = $1
        ORDER BY cree_le DESC
        LIMIT $2`,
      [userId, limite],
    );
    return rows;
  });
  return rows.map((r) => r.message_id);
}
