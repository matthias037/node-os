import "server-only";

import { withTenant } from "@/lib/db/tenant";

/**
 * Lecture et écriture du fil de l'atelier.
 *
 * Le tenant vient toujours de la SESSION, jamais d'un paramètre : la RLS fait le
 * reste, et un identifiant de conversation valide appartenant à un autre client
 * ne résout rien.
 */

export interface MessageAtelier {
  id: string;
  rang: number;
  role: "user" | "assistant" | "outil";
  contenu: string;
  outilNom: string | null;
  outilAppelId: string | null;
  outilParams: Record<string, unknown> | null;
  outilResultat: unknown;
  outilStatut: "execute" | "en_attente" | "refuse" | "echec" | null;
  /** Les tableaux joints à une consigne (migration 058), pour l'outil d'import. */
  pieces: unknown;
  creeLe: string;
}

/** D'où vient une conversation, à quel niveau, depuis quel écran (migration 058). */
export interface CadreConversation {
  origine: string;
  niveau: "faible" | "moyen" | "fort" | null;
  contexte: unknown;
}

export interface ConversationVue {
  id: string;
  titre: string;
  majLe: string;
  /** Vrai si un geste sensible attend une décision. */
  enAttente: boolean;
}

export async function listerConversations(
  tenantId: string,
  userId: string,
  /** « atelier » par défaut : chaque panneau ne liste que ses conversations. */
  origine = "atelier",
): Promise<ConversationVue[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      titre: string;
      maj_le: Date;
      en_attente: boolean;
    }>(
      `SELECT c.id, c.titre, c.maj_le,
              EXISTS (
                SELECT 1 FROM atelier_messages m
                 WHERE m.conversation_id = c.id AND m.outil_statut = 'en_attente'
              ) AS en_attente
         FROM atelier_conversations c
        WHERE c.auteur = $1 AND c.origine = $2 AND NOT c.archivee
        ORDER BY c.maj_le DESC
        LIMIT 50`,
      [userId, origine],
    );
    return rows;
  });
  return rows.map((r) => ({
    id: r.id,
    titre: r.titre,
    majLe: r.maj_le.toISOString(),
    enAttente: r.en_attente,
  }));
}

export async function creerConversation(
  tenantId: string,
  userId: string,
  origine = "atelier",
): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO atelier_conversations (tenant_id, auteur, origine)
       VALUES (app_current_tenant(), $1, $2) RETURNING id`,
      [userId, origine],
    );
    return rows[0].id;
  });
}

/** Le cadre d'une conversation : origine, niveau et écran de la dernière consigne. */
export async function cadreDeConversation(
  tenantId: string,
  conversationId: string,
): Promise<CadreConversation | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ origine: string; niveau: CadreConversation["niveau"]; contexte: unknown }>(
      "SELECT origine, niveau, contexte FROM atelier_conversations WHERE id = $1",
      [conversationId],
    );
    return rows[0] ?? null;
  });
}

/** Retient le niveau et l'écran de la consigne qui part : la reprise repartira avec. */
export async function poserCadre(
  tenantId: string,
  conversationId: string,
  cadre: { niveau: CadreConversation["niveau"]; contexte: unknown },
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      "UPDATE atelier_conversations SET niveau = $2, contexte = $3::jsonb WHERE id = $1",
      [conversationId, cadre.niveau, cadre.contexte === undefined ? null : JSON.stringify(cadre.contexte)],
    );
  });
}

/**
 * Le fil complet.
 *
 * ⚠️  Trié par `rang`, jamais par date. Un tour de boucle écrit plusieurs
 *     messages dans la même milliseconde ; un tri sur l'horodatage rendrait au
 *     modèle un dialogue dont les réponses précèdent les questions.
 */
export async function filDeConversation(
  tenantId: string,
  conversationId: string,
): Promise<MessageAtelier[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      rang: number;
      role: MessageAtelier["role"];
      contenu: string;
      outil_nom: string | null;
      outil_appel_id: string | null;
      outil_params: Record<string, unknown> | null;
      outil_resultat: unknown;
      outil_statut: MessageAtelier["outilStatut"];
      pieces: unknown;
      cree_le: Date;
    }>(
      `SELECT id, rang, role, contenu, outil_nom, outil_appel_id,
              outil_params, outil_resultat, outil_statut, pieces, cree_le
         FROM atelier_messages
        WHERE conversation_id = $1
        ORDER BY rang`,
      [conversationId],
    );
    return rows;
  });

  return rows.map((r) => ({
    id: r.id,
    rang: r.rang,
    role: r.role,
    contenu: r.contenu,
    outilNom: r.outil_nom,
    outilAppelId: r.outil_appel_id,
    outilParams: r.outil_params,
    outilResultat: r.outil_resultat,
    outilStatut: r.outil_statut,
    pieces: r.pieces ?? null,
    creeLe: r.cree_le.toISOString(),
  }));
}

export interface NouveauMessage {
  role: "user" | "assistant" | "outil";
  contenu?: string;
  outilNom?: string;
  outilAppelId?: string;
  outilParams?: Record<string, unknown>;
  outilResultat?: unknown;
  outilStatut?: "execute" | "en_attente" | "refuse" | "echec";
  /** Tableaux joints à une consigne (voir la migration 058). */
  pieces?: unknown;
}

/**
 * Ajoute un message au fil, et rend son identifiant.
 *
 * ⚠️  Le rang est calculé DANS la transaction, par `max(rang)+1`. Le calculer
 *     chez l'appelant ouvrirait la porte à deux messages de même rang, que
 *     l'unicité rejetterait au milieu d'un tour de boucle — donc après qu'un
 *     outil a déjà agi.
 */
export async function ajouterMessage(
  tenantId: string,
  conversationId: string,
  m: NouveauMessage,
): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO atelier_messages
         (tenant_id, conversation_id, rang, role, contenu,
          outil_nom, outil_appel_id, outil_params, outil_resultat, outil_statut, pieces)
       SELECT app_current_tenant(), $1,
              coalesce(max(rang), 0) + 1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9::jsonb
         FROM atelier_messages WHERE conversation_id = $1
       RETURNING id`,
      [
        conversationId,
        m.role,
        m.contenu ?? "",
        m.outilNom ?? null,
        m.outilAppelId ?? null,
        m.outilParams ? JSON.stringify(m.outilParams) : null,
        m.outilResultat !== undefined ? JSON.stringify(m.outilResultat) : null,
        m.outilStatut ?? null,
        m.pieces !== undefined ? JSON.stringify(m.pieces) : null,
      ],
    );
    await tx.query(
      "UPDATE atelier_conversations SET maj_le = now() WHERE id = $1",
      [conversationId],
    );
    return rows[0].id;
  });
}

/** Le premier geste sensible qui attend une décision, s'il y en a un. */
export async function gesteEnAttente(
  tenantId: string,
  conversationId: string,
): Promise<MessageAtelier | null> {
  return (await gestesEnAttente(tenantId, conversationId))[0] ?? null;
}

/** TOUS les gestes qui attendent une décision — un lot, depuis la migration 058. */
export async function gestesEnAttente(
  tenantId: string,
  conversationId: string,
): Promise<MessageAtelier[]> {
  const fil = await filDeConversation(tenantId, conversationId);
  return fil.filter((m) => m.outilStatut === "en_attente");
}

/**
 * RÉSERVE un geste avant de l'exécuter : vrai si c'est nous qui l'avons pris.
 *
 * ⚠️  L'exécution précédait la mise à jour conditionnelle : deux accords
 *     simultanés — deux onglets, un double clic — exécutaient tous deux le geste
 *     (relevé le 30/09/2026). Désormais une seule requête le fait passer de
 *     « en attente » à « exécuté » ; l'autre n'en trouve plus.
 */
export async function reserverGeste(tenantId: string, messageId: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query(
      `UPDATE atelier_messages
          SET outil_statut = 'execute',
              -- Si le processus s'arrête avant d'écrire le résultat, c'est CETTE
              -- valeur qui reste : elle dit, au modèle comme à l'écran, que
              -- l'issue est inconnue — pas que le geste a réussi.
              outil_resultat = '{"interrompu": "Exécution lancée, résultat non confirmé : vérifier avant de recommencer."}'::jsonb
        WHERE id = $1 AND outil_statut = 'en_attente'`,
      [messageId],
    );
    return (r.rowCount ?? 0) > 0;
  });
}

/** Le résultat d'un geste réservé, une fois exécuté (ou en échec). */
export async function finaliserGeste(
  tenantId: string,
  messageId: string,
  statut: "execute" | "echec",
  resultat: unknown,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      "UPDATE atelier_messages SET outil_statut = $2, outil_resultat = $3::jsonb WHERE id = $1",
      [messageId, statut, JSON.stringify(resultat ?? null)],
    );
  });
}

export async function trancherGeste(
  tenantId: string,
  messageId: string,
  statut: "execute" | "refuse" | "echec",
  resultat: unknown,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE atelier_messages
          SET outil_statut = $2, outil_resultat = $3::jsonb
        WHERE id = $1 AND outil_statut = 'en_attente'`,
      [messageId, statut, JSON.stringify(resultat ?? null)],
    );
  });
}

/**
 * Retouche à la main les paramètres d'un geste EN ATTENTE de cette conversation.
 * Vrai si c'est fait.
 *
 * ⚠️  Conditionnel, comme `reserverGeste` : un geste déjà pris par un accord —
 *     dans un autre onglet — part tel qu'il a été accordé, jamais retouché
 *     pendant qu'il s'exécute.
 */
export async function retoucherGeste(
  tenantId: string,
  conversationId: string,
  messageId: string,
  params: Record<string, unknown>,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const r = await tx.query(
      `UPDATE atelier_messages SET outil_params = $3::jsonb
        WHERE id = $2 AND conversation_id = $1 AND outil_statut = 'en_attente'`,
      [conversationId, messageId, JSON.stringify(params)],
    );
    return (r.rowCount ?? 0) > 0;
  });
}

/**
 * Donne un titre à la conversation à partir de la première consigne.
 *
 * Sans cela, une liste de vingt « Nouvelle conversation » est inutilisable — et
 * c'est exactement ce qu'on retrouve un mois plus tard en cherchant pourquoi un
 * message est parti.
 */
export async function titrerSiNecessaire(
  tenantId: string,
  conversationId: string,
  consigne: string,
): Promise<void> {
  const titre = consigne.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!titre) return;
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE atelier_conversations SET titre = $2
        WHERE id = $1 AND titre = 'Nouvelle conversation'`,
      [conversationId, titre],
    );
  });
}

export async function archiverConversation(
  tenantId: string,
  conversationId: string,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      "UPDATE atelier_conversations SET archivee = true WHERE id = $1 AND NOT archivee",
      [conversationId],
    );
    return (rowCount ?? 0) > 0;
  });
}

/**
 * Vérifie que cette conversation appartient bien à l'appelant.
 *
 * ⚠️  La RLS cloisonne les ENTREPRISES, pas les personnes. Sans ce contrôle, un
 *     salarié qui devine l'identifiant d'une conversation d'un collègue la
 *     reprendrait — et pourrait faire exécuter, avec SA propre clé, un geste
 *     préparé par quelqu'un d'autre.
 */
export async function conversationDe(
  tenantId: string,
  conversationId: string,
  userId: string,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ un: number }>(
      `SELECT 1 AS un FROM atelier_conversations
        WHERE id = $1 AND auteur = $2 AND NOT archivee`,
      [conversationId, userId],
    );
    return rows.length > 0;
  });
}
