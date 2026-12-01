import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { authorizeAgentCall } from "@/lib/agents/agent-session";
import { boitesRelevees, adressesExpedition } from "@/lib/mail/depot";
import { enTexte } from "@/lib/mail/texte";
import {
  derniersMessages,
  lireMessage,
  estVue,
  type VueMail,
} from "@/lib/mail/messages";

/**
 * La lecture de la messagerie POUR L'AGENT — et rien d'autre.
 *
 * ── Pourquoi cette route existe, alors que les autres agents lisent Frappe ──
 *
 * L'agent CRM interroge Frappe directement, avec le `sid` de l'utilisateur : il
 * hérite ainsi de ses droits, et la frontière tient toute seule.
 *
 * ⚠️  CE RAISONNEMENT NE TIENT PAS POUR LA MESSAGERIE. Qui a le droit de lire
 *     quelle boîte n'est écrit NULLE PART dans Frappe : c'est notre modèle à
 *     nous, en PostgreSQL — `mail_boites`, sa portée, son propriétaire, ses
 *     membres. Pour Frappe, une `Communication` est un document comme un autre,
 *     et un salarié muni d'un `sid` valide peut parfaitement lister celles de la
 *     boîte de son Dirigeant.
 *
 *     Un agent qui interrogerait Frappe en direct offrirait donc, par la
 *     conversation, exactement ce que l'écran refuse. Et la faille serait
 *     invisible : rien n'échoue, l'agent répond, simplement il répond sur le
 *     courrier de quelqu'un d'autre.
 *
 * Toute lecture passe donc par `derniersMessages` et `lireMessage`, qui portent
 * la restriction DANS LEUR FILTRE — le même code que l'écran, sans exception ni
 * chemin parallèle.
 *
 * ── Deux gardes, pas une ───────────────────────────────────────────────────
 *
 *   1. `INTERNAL_TASK_TOKEN` : seule notre plateforme d'agents entre ici.
 *   2. le `sid` de l'utilisateur, revalidé par Frappe via `authorizeAgentCall`.
 *
 * La première seule ne suffirait pas : une plateforme compromise lirait le
 * courrier de tous les clients. La seconde ancre chaque réponse sur une
 * personne précise.
 *
 * ── Elle ne facture pas, et elle n'écrit pas ───────────────────────────────
 *
 * PAS DE PRÉLÈVEMENT : `/api/internal/agent/authorize` a déjà débité le tour de
 * parole. Débiter ici encore ferait payer deux à cinq fois la même question,
 * selon le nombre de lectures que l'agent juge utiles.
 *
 * PAS D'ÉCRITURE : aucune action de cette route ne fait partir, ne modifie ni
 * ne supprime un message. Rédiger est une PROPOSITION que l'agent rend en
 * texte, et que l'utilisateur relit dans le formulaire d'envoi avant de
 * l'expédier lui-même. C'est la règle du produit — un agent propose, il
 * n'exécute pas — et elle vaut ici plus qu'ailleurs : un e-mail parti ne se
 * rattrape pas.
 */

export const dynamic = "force-dynamic";

/** Ce que l'agent peut demander. Une liste FERMÉE, jamais un nom libre. */
type Action = "boites" | "liste" | "message";

const ACTIONS = new Set<Action>(["boites", "liste", "message"]);

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  const body = (await request.json().catch(() => ({}))) as {
    sid?: string;
    site?: string;
    host?: string;
    action?: string;
    vue?: string;
    recherche?: string;
    boite?: string;
    id?: string;
    limite?: number;
  };

  const sid = body.sid?.trim() ?? "";
  const action = (body.action ?? "liste") as Action;

  if (!sid) {
    return NextResponse.json({ error: "missing_session" }, { status: 401 });
  }
  if (!ACTIONS.has(action)) {
    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  }

  // Identité revalidée par Frappe, sur le site demandé. C'est aussi ce qui
  // vérifie que le forfait du client comprend bien la messagerie : `mail` porte
  // `feature: "mail"` dans le registre des agents.
  const auth = await authorizeAgentCall({ agentId: "mail", sid, site: body.site, host: body.host });
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, message: auth.message }, { status: auth.status });
  }

  const { tenantId, userId, role } = auth.context;
  const acces = { userId, isManager: role === "manager" };

  try {
    if (action === "boites") {
      const [relevees, expedition] = await Promise.all([
        boitesRelevees(tenantId, acces),
        adressesExpedition(tenantId, acces),
      ]);
      return NextResponse.json({
        relevees: relevees.map((b) => ({
          libelle: b.libelle,
          adresse: b.adresse,
          portee: b.portee,
        })),
        // ⚠️  Distinctes des précédentes. Une boîte peut être relevée sans être
        //     expéditrice — et l'agent qui rédige doit proposer une adresse
        //     d'envoi RÉELLE, sans quoi le formulaire s'ouvre sur un choix
        //     impossible et l'utilisateur croit à une panne.
        expedition: expedition.map((e) => ({ adresse: e.adresse, libelle: e.libelle })),
      });
    }

    if (action === "message") {
      const id = body.id?.trim() ?? "";
      if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

      const m = await lireMessage(tenantId, acces, id);
      // `null` = introuvable OU hors de ses boîtes. On ne distingue pas les
      // deux : dire « ce message existe mais pas pour vous » renseignerait déjà
      // sur le courrier d'autrui.
      if (!m) return NextResponse.json({ error: "introuvable" }, { status: 404 });

      return NextResponse.json({
        id: m.id,
        objet: m.objet,
        expediteur: m.expediteur,
        expediteurNom: m.expediteurNom,
        destinataires: m.destinataires,
        copie: m.copie,
        date: m.date,
        recu: m.recu,
        piecesJointes: m.piecesJointes,
        corps: enTexte(m.contenuHtml, m.texteBrut),
      });
    }

    const vue: VueMail = estVue(body.vue) ? body.vue : "reception";
    const messages = await derniersMessages(tenantId, acces, {
      vue,
      recherche: body.recherche?.trim() || null,
      boiteFrappe: null,
      // ⚠️  PLAFOND DUR, sans quoi une demande large (« résume ma semaine »)
      //     emporterait des centaines d'en-têtes dans le contexte du modèle :
      //     la question s'y noierait, et le client paierait les jetons.
      limite: Math.min(Math.max(Number(body.limite) || 25, 1), 50),
    });

    return NextResponse.json({
      vue,
      messages: messages.map((m) => ({
        id: m.id,
        objet: m.objet,
        expediteur: m.expediteur,
        expediteurNom: m.expediteurNom,
        destinataires: m.destinataires,
        date: m.date,
        recu: m.recu,
        piecesJointes: m.piecesJointes,
      })),
    });
  } catch (err) {
    // Une panne de lecture reste une panne, jamais une liste vide : l'agent
    // conclurait « vous n'avez aucun message » et le client le croirait.
    console.error("[agent/mail] lecture impossible", err);
    return NextResponse.json({ error: "lecture_impossible" }, { status: 502 });
  }
}
