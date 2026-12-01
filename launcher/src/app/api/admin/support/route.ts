import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import {
  fileExploitant,
  repondre,
  changerStatut,
  supprimerTicket,
} from "@/lib/support/depot";
import { estStatut } from "@/lib/support/statuts";

/**
 * Le support, côté exploitant.
 *
 * ── ⚠️  LIRE EN TRAVERS, ÉCRIRE CHEZ LE CLIENT ────────────────────────────
 *
 * La lecture passe par le rôle d'exploitation (BYPASSRLS, READ ONLY) : un
 * support qui ne verrait qu'une entreprise à la fois n'en serait pas un.
 *
 * L'ÉCRITURE, non. Elle repasse par `withTenant` avec l'entreprise du ticket —
 * c'est la règle inscrite dans `lib/db/admin.ts`, et elle a une raison précise :
 * un rôle qui contourne l'isolation ET qui écrit peut déposer la réponse d'un
 * client chez un autre. L'entreprise n'est donc jamais reçue du navigateur, elle
 * est RELUE dans la file à partir de l'identifiant du ticket.
 */

export const dynamic = "force-dynamic";


export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  // Les archives ne sont lues que si l'écran les demande.
  const avecArchives = request.nextUrl.searchParams.get("archives") === "1";

  try {
    return NextResponse.json({ tickets: await fileExploitant(avecArchives) });
  } catch (err) {
    console.error("[admin:support] lecture impossible", err);
    return NextResponse.json({ error: "La file n'a pas pu être lue." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }

  const ticketId = String(corps.ticket ?? "");

  try {
    // ⚠️  L'ENTREPRISE VIENT DE LA BASE, jamais du corps de la requête. La
    //     recevoir du navigateur permettrait de désigner une autre entreprise
    //     que celle du ticket, et d'y écrire.
    const file = await fileExploitant(true);
    const ticket = file.find((t) => t.id === ticketId);
    if (!ticket) return NextResponse.json({ error: "Ticket introuvable." }, { status: 404 });

    const action = String(corps.action ?? "repondre");

    if (action === "repondre") {
      const message = String(corps.message ?? "").trim();
      if (message.length < 2 || message.length > 5000) {
        return NextResponse.json({ error: "Message vide ou trop long." }, { status: 400 });
      }
      // « Support NØDE OS » et non le nom de l'exploitant : le client écrit à
      // une entreprise, pas à une personne, et la réponse doit tenir même si
      // c'est quelqu'un d'autre qui la donne la fois suivante.
      await repondre(ticket.tenantId, ticket.id, "Support NØDE OS", message, true);
      return NextResponse.json({ success: true });
    }

    if (action === "statut") {
      const brut = corps.statut;
      if (!estStatut(brut)) {
        return NextResponse.json({ error: "État inconnu." }, { status: 400 });
      }
      await changerStatut(ticket.tenantId, ticket.id, brut);
      return NextResponse.json({ success: true });
    }
    if (action === "supprimer") {
      // ⚠️  Vérifié dans le dépôt, pas seulement ici : seule une demande close
      //     ou archivée s'efface, et c'est définitif (les messages suivent).
      const r = await supprimerTicket(ticket.tenantId, ticket.id);
      if (r === "refuse") {
        return NextResponse.json(
          { error: "Seule une demande close ou archivée se supprime. Clôturez-la d'abord." },
          { status: 409 },
        );
      }
      if (r === "introuvable") return NextResponse.json({ error: "Ticket introuvable." }, { status: 404 });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (err) {
    console.error("[admin:support] action impossible", err);
    return NextResponse.json({ error: "L'opération n'a pas abouti." }, { status: 500 });
  }
}
