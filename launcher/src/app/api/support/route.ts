import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import {
  ticketsDe,
  ouvrirTicket,
  repondre,
  marquerLu,
  type CategorieTicket,
} from "@/lib/support/depot";

/**
 * Le support, côté client.
 *
 * ⚠️  `requireSession` et NON `requireManager` : un salarié bloqué doit pouvoir
 *     demander de l'aide sans passer par son dirigeant. Il ne verra que ses
 *     propres tickets — voir `ticketsDe`.
 */

export const dynamic = "force-dynamic";

const CATEGORIES = ["probleme", "question", "suggestion", "facturation"];

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  try {
    const tickets = await ticketsDe(session.tenantId, session.userId, session.isManager);
    return NextResponse.json({ tickets });
  } catch (err) {
    console.error("[support] lecture impossible", err);
    return NextResponse.json({ error: "Vos demandes n'ont pas pu être lues." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }

  const action = String(corps.action ?? "ouvrir");

  try {
    if (action === "ouvrir") {
      const sujet = String(corps.sujet ?? "").trim();
      const message = String(corps.message ?? "").trim();
      // ⚠️  Bornes vérifiées ICI, pas seulement dans le formulaire : un appel
      //     direct ne doit pas pouvoir déposer un roman dans la file.
      if (sujet.length < 3) {
        return NextResponse.json({ error: "Donnez un objet à votre demande." }, { status: 400 });
      }
      if (message.length < 10) {
        return NextResponse.json(
          { error: "Décrivez en quelques mots ce qui se passe." },
          { status: 400 },
        );
      }
      if (message.length > 5000) {
        return NextResponse.json({ error: "Message trop long." }, { status: 400 });
      }
      const brute = String(corps.categorie ?? "question");
      const categorie = (CATEGORIES.includes(brute) ? brute : "question") as CategorieTicket;

      const id = await ouvrirTicket(
        session.tenantId,
        { id: session.userId, nom: session.fullName, email: session.email },
        { sujet, categorie, corps: message, ecran: String(corps.ecran ?? "") || undefined },
      );
      return NextResponse.json({ id });
    }

    if (action === "repondre") {
      const message = String(corps.message ?? "").trim();
      if (message.length < 2 || message.length > 5000) {
        return NextResponse.json({ error: "Message vide ou trop long." }, { status: 400 });
      }
      const fait = await repondre(
        session.tenantId,
        String(corps.ticket ?? ""),
        session.fullName,
        message,
        false,
      );
      if (fait === "close") {
        return NextResponse.json(
          { error: "Cette demande est clôturée. Pour une suite, ouvrez une nouvelle demande." },
          { status: 409 },
        );
      }
      return fait === "ok"
        ? NextResponse.json({ success: true })
        : NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    }

    if (action === "lu") {
      await marquerLu(session.tenantId, String(corps.ticket ?? ""));
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (err) {
    console.error("[support] action impossible", err);
    return NextResponse.json({ error: "L'opération n'a pas abouti." }, { status: 500 });
  }
}
