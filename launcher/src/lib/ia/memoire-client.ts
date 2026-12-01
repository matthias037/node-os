"use client";

/**
 * L'historique des conversations IA, vu du navigateur.
 *
 * ⚠️  CE MODULE REMPLACE LE `localStorage`. Les conversations vivaient dans le
 *     navigateur : elles survivaient à la suppression du compte, et passaient
 *     d'un utilisateur au suivant sur un poste partagé. Voir la migration 040.
 *
 * ⚠️  AUCUNE ÉCRITURE LOCALE ICI. La seule chose que ce module lit encore dans
 *     le navigateur, ce sont les ANCIENNES conversations, pour proposer de les
 *     reprendre une fois. Tout ce qui est écrit part au serveur.
 */

import type { ModuleIA } from "@/config/modules-ia";
export type { ModuleIA };

export interface ConversationDistante {
  id: string;
  titre: string;
  majLe: string;
  epingle: boolean;
  /** Renseigné quand la conversation est celle d'un collègue (lecture partagée). */
  auteurNom: string | null;
}

export interface MessageDistant {
  role: "user" | "assistant";
  contenu: string;
  meta: Record<string, unknown> | null;
  creeLe: string;
}

export async function listerConversations(module: ModuleIA): Promise<ConversationDistante[]> {
  try {
    const r = await fetch(`/api/ia/conversations?module=${module}`, { cache: "no-store" });
    if (!r.ok) return [];
    return ((await r.json())?.conversations ?? []) as ConversationDistante[];
  } catch {
    return [];
  }
}

export async function creerConversation(module: ModuleIA): Promise<string | null> {
  try {
    const r = await fetch(`/api/ia/conversations?module=${module}`, { method: "POST" });
    if (!r.ok) return null;
    return ((await r.json())?.id ?? null) as string | null;
  } catch {
    return null;
  }
}

export async function chargerFil(id: string): Promise<MessageDistant[]> {
  try {
    const r = await fetch(`/api/ia/conversations/${id}`, { cache: "no-store" });
    if (!r.ok) return [];
    return ((await r.json())?.messages ?? []) as MessageDistant[];
  } catch {
    return [];
  }
}

/**
 * Enregistre les messages d'un tour.
 *
 * ⚠️  NE LÈVE PAS, et n'affiche rien. Un échec d'enregistrement ne doit pas
 *     effacer de l'écran une réponse déjà produite et FACTURÉE : la personne l'a
 *     sous les yeux, elle la relit, elle la copie. Perdre l'historique est
 *     regrettable ; perdre la réponse en cours l'est bien davantage.
 */
export async function enregistrer(
  id: string,
  messages: Array<{ role: "user" | "assistant"; contenu: string; meta?: Record<string, unknown> }>,
): Promise<void> {
  if (messages.length === 0) return;
  try {
    await fetch(`/api/ia/conversations/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    });
  } catch {
    /* voir la docstring */
  }
}

export async function epinglerConversation(id: string, epingle: boolean): Promise<boolean> {
  try {
    const r = await fetch(`/api/ia/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ epingle }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export async function supprimerConversation(id: string): Promise<boolean> {
  try {
    const r = await fetch(`/api/ia/conversations/${id}`, { method: "DELETE" });
    return r.ok;
  } catch {
    return false;
  }
}

/* ────────────────── L'historique resté dans le navigateur ────────────────── */

export interface AncienneConversation {
  titre: string;
  messages: Array<{ role: "user" | "assistant"; contenu: string; meta?: Record<string, unknown> }>;
}

/** Les clés héritées, par module. Elles ne se devinent pas : elles se listent. */
function clesHeritees(module: ModuleIA): { liste: string; contenu: (id: string) => string } | null {
  if (module === "conversation") return null; // forme différente, traitée à part
  return {
    liste: `nodeos_${module}_conversations`,
    contenu: (id) => `nodeos_${module}_conv_${id}`,
  };
}

/**
 * Ce qui traîne encore dans ce navigateur pour ce module.
 *
 * ⚠️  ON NE REPREND JAMAIS TOUT SEUL. Sur un poste partagé, ce stockage peut
 *     contenir les conversations de QUELQU'UN D'AUTRE : les importer les
 *     attacherait définitivement au compte de celui qui passe — la fuite qu'on
 *     répare, rendue permanente. Et les effacer sans demander détruirait
 *     l'historique d'un client qui paie.
 *
 *     Seule la personne devant l'écran sait si ces conversations sont les
 *     siennes. On lui pose la question, une fois.
 */
export function anciennesConversations(module: ModuleIA): AncienneConversation[] {
  try {
    if (module === "conversation") {
      const brut = localStorage.getItem("node_os_sessions");
      if (!brut) return [];
      const sessions = JSON.parse(brut) as Array<{
        title?: string;
        messages?: Array<{ role?: string; content?: string }>;
      }>;
      return sessions
        .map((s) => ({
          titre: String(s.title ?? "Conversation").slice(0, 200),
          messages: (s.messages ?? [])
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role as "user" | "assistant", contenu: String(m.content ?? "") })),
        }))
        .filter((c) => c.messages.length > 0);
    }

    const cles = clesHeritees(module);
    if (!cles) return [];
    const liste = JSON.parse(localStorage.getItem(cles.liste) ?? "[]") as Array<{
      id?: string;
      titre?: string;
    }>;
    return liste
      .map((c) => {
        const brut = c.id ? localStorage.getItem(cles.contenu(c.id)) : null;
        const messages = brut
          ? (JSON.parse(brut) as Array<{ role?: string; contenu?: string }>)
          : [];
        return {
          titre: String(c.titre ?? "Conversation").slice(0, 200),
          messages: messages
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role as "user" | "assistant", contenu: String(m.contenu ?? "") })),
        };
      })
      .filter((c) => c.messages.length > 0);
  } catch {
    return [];
  }
}

/** Efface les clés héritées. Appelé APRÈS une reprise, ou sur refus explicite. */
export function effacerAnciennes(module: ModuleIA): void {
  try {
    if (module === "conversation") {
      localStorage.removeItem("node_os_sessions");
      return;
    }
    const cles = clesHeritees(module);
    if (!cles) return;
    const liste = JSON.parse(localStorage.getItem(cles.liste) ?? "[]") as Array<{ id?: string }>;
    for (const c of liste) if (c.id) localStorage.removeItem(cles.contenu(c.id));
    localStorage.removeItem(cles.liste);
  } catch {
    /* rien à effacer */
  }
}

/** Reprend l'historique local dans le compte, puis efface le stockage local. */
export async function reprendreAnciennes(module: ModuleIA): Promise<number> {
  const anciennes = anciennesConversations(module);
  if (anciennes.length === 0) return 0;
  try {
    const r = await fetch(`/api/ia/conversations?module=${module}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reprise: anciennes }),
    });
    if (!r.ok) return 0;
    const reprises = Number((await r.json())?.reprises ?? 0);
    // ⚠️  L'effacement local N'A LIEU QU'APRÈS un enregistrement réussi. Effacer
    //     d'abord perdrait tout si le serveur refusait.
    if (reprises > 0) effacerAnciennes(module);
    return reprises;
  } catch {
    return 0;
  }
}
