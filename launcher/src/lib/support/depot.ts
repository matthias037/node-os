import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { accepteReponse, peutSupprimer, type StatutTicket } from "@/lib/support/statuts";

export type { StatutTicket } from "@/lib/support/statuts";

/**
 * Les tickets de support.
 *
 * ⚠️  DEUX CHEMINS DE LECTURE, ET UN SEUL D'ÉCRITURE. Le client lit et écrit
 *     sous le contexte de son entreprise (`withTenant`). L'exploitant LIT en
 *     travers de tout le parc (`withAdminRead`, BYPASSRLS en lecture seule) —
 *     mais quand il RÉPOND, il repasse par `withTenant` avec l'entreprise du
 *     ticket. C'est la règle posée dans `lib/db/admin.ts` : toute écriture
 *     d'exploitation passe par le contexte du client concerné, seule façon de
 *     garantir qu'on écrit chez le bon.
 */

export type CategorieTicket = "probleme" | "question" | "suggestion" | "facturation";

export const CATEGORIES: { valeur: CategorieTicket; libelle: string; aide: string }[] = [
  { valeur: "probleme", libelle: "Un problème", aide: "Quelque chose ne fonctionne pas." },
  { valeur: "question", libelle: "Une question", aide: "Vous ne savez pas comment faire." },
  { valeur: "suggestion", libelle: "Une suggestion", aide: "Une idée pour améliorer NØDE OS." },
  { valeur: "facturation", libelle: "Facturation", aide: "Abonnement, crédits, paiement." },
];

export interface MessageTicket {
  id: string;
  deLexploitant: boolean;
  auteurNom: string;
  corps: string;
  creeLe: string;
}

export interface Ticket {
  id: string;
  sujet: string;
  categorie: CategorieTicket;
  statut: StatutTicket;
  auteurNom: string;
  auteurEmail: string;
  ecran: string | null;
  creeLe: string;
  majLe: string;
  /** Vrai quand le dernier message vient de nous et n'a pas encore été lu. */
  reponseNonLue: boolean;
  messages: MessageTicket[];
}

interface LigneTicket {
  id: string;
  sujet: string;
  categorie: CategorieTicket;
  statut: StatutTicket;
  auteur_nom: string;
  auteur_email: string;
  ecran: string | null;
  cree_le: Date;
  maj_le: Date;
  lu_le: Date | null;
}

interface LigneMessage {
  id: string;
  ticket_id: string;
  de_lexploitant: boolean;
  auteur_nom: string;
  corps: string;
  cree_le: Date;
}

function assembler(tickets: LigneTicket[], messages: LigneMessage[]): Ticket[] {
  const parTicket = new Map<string, LigneMessage[]>();
  for (const m of messages) {
    if (!parTicket.has(m.ticket_id)) parTicket.set(m.ticket_id, []);
    parTicket.get(m.ticket_id)!.push(m);
  }

  return tickets.map((t) => {
    const fil = parTicket.get(t.id) ?? [];
    const dernier = fil[fil.length - 1];
    return {
      id: t.id,
      sujet: t.sujet,
      categorie: t.categorie,
      statut: t.statut,
      auteurNom: t.auteur_nom,
      auteurEmail: t.auteur_email,
      ecran: t.ecran,
      creeLe: t.cree_le.toISOString(),
      majLe: t.maj_le.toISOString(),
      reponseNonLue: Boolean(
        dernier?.de_lexploitant && (!t.lu_le || t.lu_le < dernier.cree_le),
      ),
      messages: fil.map((m) => ({
        id: m.id,
        deLexploitant: m.de_lexploitant,
        auteurNom: m.auteur_nom,
        corps: m.corps,
        creeLe: m.cree_le.toISOString(),
      })),
    };
  });
}

/* ────────────────────────── Côté client ─────────────────────────────────── */

/**
 * Les tickets visibles par cette personne.
 *
 * ⚠️  UN SALARIÉ NE VOIT QUE LES SIENS. Un ticket peut porter sur la
 *     facturation, un litige, une gêne avec un collègue : les ouvrir à toute
 *     l'entreprise ferait du support un forum interne. Le Dirigeant, lui, voit
 *     tout — c'est lui qui répond de l'abonnement.
 */
export async function ticketsDe(
  tenantId: string,
  userId: string,
  estDirigeant: boolean,
): Promise<Ticket[]> {
  return withTenant(tenantId, async (tx) => {
    const { rows: tickets } = await tx.query<LigneTicket>(
      `SELECT id, sujet, categorie, statut, auteur_nom, auteur_email, ecran,
              cree_le, maj_le, lu_le
         FROM support_tickets
        WHERE $1 OR auteur = $2
        ORDER BY maj_le DESC
        LIMIT 100`,
      [estDirigeant, userId],
    );
    if (tickets.length === 0) return [];

    const { rows: messages } = await tx.query<LigneMessage>(
      `SELECT id, ticket_id, de_lexploitant, auteur_nom, corps, cree_le
         FROM support_messages
        WHERE ticket_id = ANY($1::uuid[])
        ORDER BY cree_le`,
      [tickets.map((t) => t.id)],
    );
    return assembler(tickets, messages);
  });
}

export async function ouvrirTicket(
  tenantId: string,
  auteur: { id: string; nom: string; email: string },
  t: { sujet: string; categorie: CategorieTicket; corps: string; ecran?: string },
): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO support_tickets
         (tenant_id, auteur, auteur_nom, auteur_email, sujet, categorie, ecran)
       VALUES (app_current_tenant(), $1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        auteur.id,
        auteur.nom.slice(0, 200),
        auteur.email.slice(0, 320),
        t.sujet.slice(0, 200),
        t.categorie,
        t.ecran?.slice(0, 200) ?? null,
      ],
    );
    const id = rows[0].id;
    await tx.query(
      `INSERT INTO support_messages (tenant_id, ticket_id, de_lexploitant, auteur_nom, corps)
       VALUES (app_current_tenant(), $1, false, $2, $3)`,
      [id, auteur.nom.slice(0, 200), t.corps],
    );
    return id;
  });
}

/**
 * Ajoute un message au fil.
 *
 * ⚠️  Un ticket RÉSOLU redevient ouvert quand le client y répond. Laisser le
 *     statut à « résolu » ferait disparaître de la file de l'exploitant une
 *     demande qui vient de repartir — c'est la façon la plus sûre de perdre un
 *     client qui insiste.
 */
export async function repondre(
  tenantId: string,
  ticketId: string,
  auteurNom: string,
  corps: string,
  deLexploitant: boolean,
): Promise<"ok" | "introuvable" | "close"> {
  return withTenant(tenantId, async (tx) => {
    // ⚠️  Une demande CLOSE ou ARCHIVÉE ne reçoit plus de réponse du client :
    //     une suite est une nouvelle demande (16/09/2026). L'exploitant, lui,
    //     peut toujours y écrire un dernier mot.
    const { rows: etat } = await tx.query<{ statut: StatutTicket }>(
      "SELECT statut FROM support_tickets WHERE id = $1",
      [ticketId],
    );
    if (etat.length === 0) return "introuvable";
    if (!deLexploitant && !accepteReponse(etat[0].statut)) return "close";

    const { rowCount } = await tx.query(
      `INSERT INTO support_messages (tenant_id, ticket_id, de_lexploitant, auteur_nom, corps)
       SELECT app_current_tenant(), id, $2, $3, $4 FROM support_tickets WHERE id = $1`,
      [ticketId, deLexploitant, auteurNom.slice(0, 200), corps],
    );
    if (!rowCount) return "introuvable";

    await tx.query(
      `UPDATE support_tickets
          SET maj_le = now(),
              statut = CASE
                WHEN $2 THEN (CASE WHEN statut = 'ouvert' THEN 'en_cours' ELSE statut END)
                ELSE (CASE WHEN statut = 'resolu' THEN 'ouvert' ELSE statut END)
              END,
              -- Le client qui écrit a forcément lu ; l'exploitant qui répond
              -- laisse le fil non lu, c'est ce qui fait apparaître la pastille.
              lu_le = CASE WHEN $2 THEN lu_le ELSE now() END
        WHERE id = $1`,
      [ticketId, deLexploitant],
    );
    return "ok";
  });
}

export async function marquerLu(tenantId: string, ticketId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query("UPDATE support_tickets SET lu_le = now() WHERE id = $1", [ticketId]);
  });
}

export async function changerStatut(
  tenantId: string,
  ticketId: string,
  statut: StatutTicket,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      "UPDATE support_tickets SET statut = $2, maj_le = now() WHERE id = $1",
      [ticketId, statut],
    );
    return (rowCount ?? 0) > 0;
  });
}

/**
 * Suppression définitive — les messages suivent (ON DELETE CASCADE).
 *
 * ⚠️  Réservée aux demandes closes ou archivées, et vérifiée ICI, pas
 *     seulement à l'écran : une demande encore ouverte ne s'efface pas,
 *     quelle que soit la requête. Écrite chez le client (`withTenant`), comme
 *     toute écriture d'exploitation.
 */
export async function supprimerTicket(
  tenantId: string,
  ticketId: string,
): Promise<"ok" | "introuvable" | "refuse"> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ statut: StatutTicket }>(
      "SELECT statut FROM support_tickets WHERE id = $1",
      [ticketId],
    );
    if (rows.length === 0) return "introuvable";
    if (!peutSupprimer(rows[0].statut)) return "refuse";
    await tx.query("DELETE FROM support_tickets WHERE id = $1", [ticketId]);
    return "ok";
  });
}

/* ───────────────────────── Côté exploitant ──────────────────────────────── */

export interface TicketExploitant extends Ticket {
  tenantId: string;
  entreprise: string;
}

/**
 * La file de l'exploitant, tous clients confondus.
 *
 * ⚠️  Lecture SEULE et en travers du parc : c'est le seul endroit du produit,
 *     avec la reconnaissance d'une borne de pointage, où l'on regarde sans
 *     contexte de tenant. Ici c'est la finalité même — un support qui ne verrait
 *     qu'une entreprise à la fois ne serait pas un support.
 */
export async function fileExploitant(avecArchives = false): Promise<TicketExploitant[]> {
  return withAdminRead(async (tx) => {
    const { rows: tickets } = await tx.query<LigneTicket & { tenant_id: string; entreprise: string }>(
      `SELECT t.id, t.tenant_id, e.name AS entreprise, t.sujet, t.categorie, t.statut,
              t.auteur_nom, t.auteur_email, t.ecran, t.cree_le, t.maj_le, t.lu_le
         FROM support_tickets t
         JOIN tenants e ON e.id = t.tenant_id
        -- Les archives ne sont lues que si l'écran les demande : rangées, pas
        -- perdues.
        WHERE $1 OR t.statut <> 'archive'
        ORDER BY
          -- Les demandes en attente d'abord : un ticket résolu n'a plus rien à
          -- réclamer, et le laisser en tête ferait défiler pour trouver le
          -- travail.
          CASE t.statut
            WHEN 'ouvert' THEN 0 WHEN 'en_cours' THEN 1 WHEN 'resolu' THEN 2
            WHEN 'clos' THEN 3 ELSE 4
          END,
          t.maj_le DESC
        LIMIT 300`,
      [avecArchives],
    );
    if (tickets.length === 0) return [];

    const { rows: messages } = await tx.query<LigneMessage>(
      `SELECT id, ticket_id, de_lexploitant, auteur_nom, corps, cree_le
         FROM support_messages
        WHERE ticket_id = ANY($1::uuid[])
        ORDER BY cree_le`,
      [tickets.map((t) => t.id)],
    );

    const assembles = assembler(tickets, messages);
    return assembles.map((a, i) => ({
      ...a,
      tenantId: tickets[i].tenant_id,
      entreprise: tickets[i].entreprise,
    }));
  });
}
