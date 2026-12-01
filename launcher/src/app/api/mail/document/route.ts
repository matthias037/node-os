import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { ADRESSES_MAX, DOCTYPES_A_ADRESSES, adressesDuDocument, reunir } from "@/lib/mail/echanges";
import { lienDuMessage, messagesDesAdresses, messagesDuDocument } from "@/lib/mail/messages";
import { readAsUser, FrappeServerError } from "@/lib/frappe-server";

/**
 * Les échanges rattachés à un document ERP ou CRM.
 *
 * ── Pourquoi une route serveur, alors que la fiche lit Frappe côté navigateur ─
 *
 * ⚠️  Parce que le `sid` d'un salarié ne rend AUCUNE `Communication`. Les rôles
 *     sur ce doctype sont étroits — System Manager, Inbox User, et « All » avec
 *     `if_owner` — et Frappe pose en outre une condition de requête qui limite
 *     la liste aux comptes e-mail de l'utilisateur. Vérifié en direct : un
 *     profil `Sales User` obtient 0 ligne là où l'Administrateur en obtient une.
 *
 *     Un bloc « Échanges » branché sur `lib/erp/api.ts` afficherait donc TOUT au
 *     Dirigeant et RIEN à ses salariés. Et comme les deux voient la même page,
 *     la différence passerait pour un défaut d'affichage intermittent.
 *
 * ── Le droit vient du DOCUMENT, pas de la boîte ─────────────────────────────
 *
 * On ne filtre pas par les boîtes de l'appelant, à dessein : un commercial qui
 * peut ouvrir un devis doit voir la réponse du client, même si elle est arrivée
 * sur `contact@`, qu'il ne relève pas. Sinon la correspondance d'un document
 * serait invisible à ceux qui le suivent.
 *
 * D'où la garde ci-dessous : le droit d'ouvrir le document est vérifié AVEC LA
 * SESSION DE L'APPELANT, avant que le compte de service ne lise quoi que ce soit.
 *
 * ── Et ce qui n'est PAS rattaché : par adresse, au droit de la BOÎTE ───────
 *
 * Depuis le 15/10/2026, une piste, une affaire, un contact ou un client montre
 * aussi les messages reçus de ses adresses ou envoyés à elles — lues dans le
 * document, avec la session de l'appelant — mais SEULEMENT dans les boîtes
 * qu'il peut déjà lire dans NØDE Mail (`messagesDesAdresses`). Voir
 * `lib/mail/echanges.ts`.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  const doctype = request.nextUrl.searchParams.get("doctype") ?? "";
  const nom = request.nextUrl.searchParams.get("nom") ?? "";
  if (!doctype || !nom) {
    return NextResponse.json({ error: "Document manquant." }, { status: 400 });
  }

  let adresses: string[];
  try {
    // Le document ENTIER, lu avec la session de l'appelant : c'est la garde, et
    // c'est là que sont ses adresses (tables d'interlocuteurs comprises).
    // Pour un devis ou une facture, le seul nom suffit, comme avant.
    const avecAdresses = (DOCTYPES_A_ADRESSES as readonly string[]).includes(doctype);
    const lu = await readAsUser<{ data?: unknown }>(
      `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nom)}${avecAdresses ? "" : `?fields=${encodeURIComponent('["name"]')}`}`,
    );
    adresses = adressesDuDocument(doctype, lu?.data).slice(0, ADRESSES_MAX);
  } catch (err) {
    if (err instanceof FrappeServerError) {
      // Même sortie pour « inexistant » et « refusé » : ne pas révéler
      // l'existence d'un document qu'on n'a pas le droit d'ouvrir.
      return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
    }
    throw err;
  }

  try {
    const { session } = guard;
    const [rattaches, parAdresse] = await Promise.all([
      messagesDuDocument(session.tenantId, doctype, nom),
      messagesDesAdresses(session.tenantId, { userId: session.userId, isManager: session.isManager }, adresses),
    ]);
    const messages = reunir(rattaches, parAdresse, 30);
    return NextResponse.json({
      // Celles de la fiche, que l'appelant vient de lire lui-même : l'écran s'en
      // sert pour « Tout voir dans NØDE Mail ».
      adresses,
      messages: messages.map((m) => ({
        ...m,
        lien: lienDuMessage(m.lienDoctype, m.lienNom),
      })),
    });
  } catch {
    // L'écran affiche « indisponible », jamais « aucun échange » : dire qu'il
    // n'y a rien alors qu'on n'a pas pu regarder ferait conclure à tort que le
    // client n'a jamais répondu.
    return NextResponse.json({ error: "indisponible" }, { status: 502 });
  }
}
