import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { authorizeAgentCall } from "@/lib/agents/agent-session";
import { listerSessions, lireSession } from "@/lib/sessions/depot";

/**
 * La lecture des comptes-rendus POUR L'AGENT — et rien d'autre.
 *
 * ── Pourquoi cette route existe ────────────────────────────────────────────
 *
 * Même raison que pour la messagerie, et elle est encore plus tranchée ici :
 * les sessions ne sont PAS dans Frappe du tout. Elles vivent dans notre
 * PostgreSQL (`ia_sessions`), avec un modèle de visibilité que Frappe ignore —
 * privée, entreprise, et le COFFRE : une session qu'une personne a enregistrée
 * sur elle-même, que son Dirigeant lui-même ne lit pas.
 *
 * ⚠️  LE COFFRE EST LA RAISON D'ÊTRE DE CE FICHIER. `peutLire` le fait respecter
 *     DANS LE FILTRE SQL. Un agent qui lirait `ia_sessions` par un autre chemin
 *     — ou qui recevrait un `tenantId` sans l'identité de l'appelant — livrerait
 *     à un Dirigeant l'entretien annuel que son salarié s'est enregistré. C'est
 *     la donnée la plus sensible du produit.
 *
 * ── Ce qu'elle ne fait pas ─────────────────────────────────────────────────
 *
 * Aucune écriture : ni analyse, ni transcription, ni suppression. Ces deux
 * premières sont facturées par la session elle-même, et les lancer depuis une
 * conversation ferait payer un traitement que personne n'a demandé.
 */

export const dynamic = "force-dynamic";

type Action = "liste" | "session";
const ACTIONS = new Set<Action>(["liste", "session"]);

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => ({}))) as {
    sid?: string;
    site?: string;
    host?: string;
    action?: string;
    id?: string;
    limite?: number;
  };

  const sid = body.sid?.trim() ?? "";
  const action = (body.action ?? "liste") as Action;

  if (!sid) return NextResponse.json({ error: "missing_session" }, { status: 401 });
  if (!ACTIONS.has(action)) {
    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  }

  const auth = await authorizeAgentCall({
    agentId: "sessions",
    sid,
    site: body.site,
    host: body.host,
  });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, message: auth.message }, { status: auth.status });
  }

  const { tenantId, userId, role } = auth.context;
  const acces = { userId, isManager: role === "manager" };

  try {
    if (action === "session") {
      const id = body.id?.trim() ?? "";
      if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

      const s = await lireSession(tenantId, acces, id);
      // `null` = inexistante OU hors de sa portée. On ne distingue pas : dire
      // « elle existe mais pas pour vous » renseignerait déjà sur ce que
      // quelqu'un a enregistré.
      if (!s) return NextResponse.json({ error: "introuvable" }, { status: 404 });

      return NextResponse.json({
        id: s.id,
        titre: s.titre,
        type: s.type,
        statut: s.statut,
        dureeMs: s.dureeMs,
        creeLe: s.creeLe,
        auteur: s.auteur,
        locuteurs: s.locuteurs.map((l) => ({ nom: l.nom ?? l.id, tempsMs: l.tempsMs })),
        // ⚠️  LE RAPPORT, PAS LA TRANSCRIPTION. Un entretien d'une heure fait
        //     50 000 mots : le transmettre noierait la question et ferait payer
        //     au client des jetons pour un verbatim qu'il n'a pas demandé. Le
        //     rapport est précisément ce qu'on a déjà payé pour en extraire.
        rapport: s.rapport,
        // Le début de la transcription seulement, pour situer — jamais la
        // totalité, et c'est dit à l'agent pour qu'il ne prétende pas l'avoir.
        debutTranscription: (s.transcription ?? "").slice(0, 2000) || null,
        transcriptionTronquee: (s.transcription ?? "").length > 2000,
      });
    }

    const sessions = await listerSessions(
      tenantId,
      acces,
      // Plafond dur : « résume mes réunions » ne doit pas emporter deux ans de
      // comptes-rendus dans le contexte du modèle.
      Math.min(Math.max(Number(body.limite) || 25, 1), 50),
    );

    return NextResponse.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        titre: s.titre,
        type: s.type,
        statut: s.statut,
        dureeMs: s.dureeMs,
        auteur: s.auteur,
        creeLe: s.creeLe,
      })),
    });
  } catch (err) {
    // Une panne de lecture reste une panne, jamais une liste vide : l'agent
    // conclurait « vous n'avez aucune session » et le client le croirait.
    console.error("[agent/sessions] lecture impossible", err);
    return NextResponse.json({ error: "lecture_impossible" }, { status: 502 });
  }
}
