import "server-only";

import { withTenant } from "@/lib/db/tenant";

/**
 * Les conversations IA, côté serveur.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CE MODULE REMPLACE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le `localStorage` du navigateur. Les conversations du propriétaire avaient
 * survécu à la suppression de son compte ; sur un poste partagé, elles passaient
 * d'un utilisateur au suivant. Voir la migration 040 pour le détail.
 *
 * ── Ce que « partagées avec l'équipe » veut dire ici ──────────────────────
 *
 * `tenants.ai_conversations_shared` existait déjà, mais ne gouvernait QUE le
 * CRM : il était poussé vers les réglages Frappe et n'avait aucune prise sur ces
 * conversations-là, faute d'exister ailleurs que dans un navigateur.
 *
 * ⚠️  INTERPRÉTATION RETENUE, et c'est un choix : réglage actif, un MANAGER voit
 *     aussi celles de son équipe ; un salarié ne voit jamais que les siennes.
 *     Faire que tout le monde voie tout serait une extension de visibilité que
 *     personne n'a demandée, et le produit tranche partout ailleurs dans le même
 *     sens — le Dirigeant voit plus, mais jamais les boîtes personnelles.
 *
 *     Réglage inactif : chacun ne voit que les siennes, sans exception.
 */

import type { ModuleIA } from "@/config/modules-ia";
export type { ModuleIA };

export interface ConversationVue {
  id: string;
  titre: string;
  majLe: string;
  epingle: boolean;
  /** Renseigné seulement quand ce n'est pas la conversation de l'appelant. */
  auteurNom: string | null;
}

export interface MessageIA {
  role: "user" | "assistant";
  contenu: string;
  meta: Record<string, unknown> | null;
  creeLe: string;
}

export interface Appelant {
  tenantId: string;
  userId: string;
  isManager: boolean;
}

/** Le tenant partage-t-il les conversations avec l'équipe ? */
async function partageActif(tenantId: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ partage: boolean }>(
      "SELECT ai_conversations_shared AS partage FROM tenants WHERE id = app_current_tenant()",
    );
    // Par défaut FERMÉ. Une valeur absente ne doit pas ouvrir la lecture des
    // conversations d'autrui : en cas de doute, on montre moins.
    return rows[0]?.partage === true;
  });
}

export async function lister(
  a: Appelant,
  module: ModuleIA,
  limite = 50,
): Promise<ConversationVue[]> {
  const partage = a.isManager && (await partageActif(a.tenantId));

  const rows = await withTenant(a.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      titre: string;
      maj_le: Date;
      epingle: boolean;
      auteur: string;
      auteur_nom: string;
    }>(
      `SELECT c.id, c.titre, c.maj_le, c.epingle, c.auteur, u.full_name AS auteur_nom
         FROM ia_conversations c
         JOIN users u ON u.id = c.auteur
        WHERE c.module = $1
          AND NOT c.archivee
          AND ($2::boolean OR c.auteur = $3)
        ORDER BY c.epingle DESC, c.maj_le DESC
        LIMIT $4`,
      [module, partage, a.userId, Math.min(Math.max(limite, 1), 200)],
    );
    return rows;
  });

  return rows.map((r) => ({
    id: r.id,
    titre: r.titre,
    majLe: r.maj_le.toISOString(),
    epingle: r.epingle,
    auteurNom: r.auteur === a.userId ? null : r.auteur_nom,
  }));
}

export async function creer(a: Appelant, module: ModuleIA, titre?: string): Promise<string> {
  return withTenant(a.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO ia_conversations (tenant_id, auteur, module, titre)
       VALUES (app_current_tenant(), $1, $2, coalesce($3, 'Nouvelle conversation'))
       RETURNING id`,
      [a.userId, module, titre?.trim().slice(0, 200) || null],
    );
    return rows[0].id;
  });
}

/**
 * Vérifie que l'appelant a le droit de lire cette conversation.
 *
 * ⚠️  Contrôle indispensable, et il ne peut PAS vivre dans la RLS : celle-ci
 *     cloisonne les entreprises, pas les personnes. Sans lui, un salarié qui
 *     devine l'identifiant d'une conversation d'un collègue la lirait — c'est
 *     exactement la fuite qu'on répare, transposée du poste partagé au réseau.
 */
export async function accessible(a: Appelant, id: string): Promise<boolean> {
  const partage = a.isManager && (await partageActif(a.tenantId));
  return withTenant(a.tenantId, async (tx) => {
    const { rows } = await tx.query<{ auteur: string }>(
      "SELECT auteur FROM ia_conversations WHERE id = $1 AND NOT archivee",
      [id],
    );
    if (!rows[0]) return false;
    return rows[0].auteur === a.userId || partage;
  });
}

/** L'ÉCRITURE reste à l'auteur, même quand la lecture est partagée. */
export async function estAuteur(a: Appelant, id: string): Promise<boolean> {
  return withTenant(a.tenantId, async (tx) => {
    const { rows } = await tx.query(
      "SELECT 1 FROM ia_conversations WHERE id = $1 AND auteur = $2 AND NOT archivee",
      [id, a.userId],
    );
    return rows.length > 0;
  });
}

export async function fil(tenantId: string, id: string): Promise<MessageIA[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      role: "user" | "assistant";
      contenu: string;
      meta: Record<string, unknown> | null;
      cree_le: Date;
    }>(
      `SELECT role, contenu, meta, cree_le
         FROM ia_messages WHERE conversation_id = $1 ORDER BY rang`,
      [id],
    );
    return rows;
  });
  return rows.map((r) => ({
    role: r.role,
    contenu: r.contenu,
    meta: r.meta,
    creeLe: r.cree_le.toISOString(),
  }));
}

/**
 * Ajoute des messages au fil, et titre la conversation à la première question.
 *
 * ⚠️  Le rang est calculé DANS la transaction, par `max(rang)+1`. Le calculer
 *     chez l'appelant ouvrirait la porte à deux messages de même rang, que
 *     l'unicité rejetterait — au milieu d'un échange déjà facturé.
 */
export async function ajouter(
  tenantId: string,
  id: string,
  messages: Array<{ role: "user" | "assistant"; contenu: string; meta?: Record<string, unknown> }>,
): Promise<void> {
  if (messages.length === 0) return;

  await withTenant(tenantId, async (tx) => {
    for (const m of messages) {
      await tx.query(
        `INSERT INTO ia_messages (tenant_id, conversation_id, rang, role, contenu, meta)
         SELECT app_current_tenant(), $1, coalesce(max(rang), 0) + 1, $2, $3, $4::jsonb
           FROM ia_messages WHERE conversation_id = $1`,
        [id, m.role, m.contenu, m.meta ? JSON.stringify(m.meta) : null],
      );
    }

    const premiere = messages.find((m) => m.role === "user");
    if (premiere) {
      // Sans titre, une liste de vingt « Nouvelle conversation » est
      // inutilisable — et c'est exactement ce qu'on retrouve un mois plus tard.
      await tx.query(
        `UPDATE ia_conversations
            SET titre = $2, maj_le = now()
          WHERE id = $1 AND titre = 'Nouvelle conversation'`,
        [id, premiere.contenu.trim().replace(/\s+/g, " ").slice(0, 120) || "Nouvelle conversation"],
      );
    }
    await tx.query("UPDATE ia_conversations SET maj_le = now() WHERE id = $1", [id]);
  });
}

/**
 * Supprime une conversation, pour de bon.
 *
 * ⚠️  Une VRAIE suppression, et non un archivage. Ce module existe parce qu'une
 *     conversation personnelle ne devait pas survivre à qui l'a écrite : offrir
 *     une corbeille invisible reproduirait le défaut sous un autre nom. Les
 *     messages partent avec, par la clé étrangère.
 */
export async function supprimer(a: Appelant, id: string): Promise<boolean> {
  return withTenant(a.tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      "DELETE FROM ia_conversations WHERE id = $1 AND auteur = $2",
      [id, a.userId],
    );
    return (rowCount ?? 0) > 0;
  });
}

/** Épingle ou désépingle. Réservé à l'auteur, comme toute écriture. */
export async function epingler(a: Appelant, id: string, valeur: boolean): Promise<boolean> {
  return withTenant(a.tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      "UPDATE ia_conversations SET epingle = $3 WHERE id = $1 AND auteur = $2",
      [id, a.userId, valeur],
    );
    return (rowCount ?? 0) > 0;
  });
}

/**
 * Reprend un historique laissé dans le navigateur.
 *
 * ── Pourquoi un geste EXPLICITE, et pas une reprise automatique ───────────
 *
 * ⚠️  Reprendre en silence rejouerait la fuite qu'on répare : sur un poste
 *     partagé, le `localStorage` peut contenir les conversations de QUELQU'UN
 *     D'AUTRE, et les importer les attacherait définitivement au compte de celui
 *     qui passe. À l'inverse, effacer sans demander détruirait l'historique d'un
 *     client qui paie.
 *
 *     Seule la personne devant l'écran sait si ces conversations sont les
 *     siennes. On lui pose donc la question, une fois.
 */
export async function reprendre(
  a: Appelant,
  module: ModuleIA,
  anciennes: Array<{
    titre: string;
    messages: Array<{ role: "user" | "assistant"; contenu: string; meta?: Record<string, unknown> }>;
  }>,
): Promise<number> {
  let reprises = 0;
  for (const c of anciennes.slice(0, 100)) {
    if (c.messages.length === 0) continue;
    const id = await creer(a, module, c.titre);
    await ajouter(a.tenantId, id, c.messages.slice(0, 200));
    reprises++;
  }
  return reprises;
}
