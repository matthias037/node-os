import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { comptesAutorises } from "@/lib/mail/messages";
import { dispositionPieceJointe, servirPieceJointe } from "@/lib/mail/piece-jointe";

/**
 * Sert une pièce jointe, sous NOS en-têtes.
 *
 * ── Pourquoi ne pas relayer les en-têtes de Frappe ──────────────────────────
 *
 * ⚠️  Frappe sert `inline` par défaut, sur une liste NOIRE d'extensions plutôt
 *     qu'une liste blanche, et n'émet jamais `X-Content-Type-Options`. Un `.pdf`
 *     sort inline, et tout format non listé aussi. Recopier ses en-têtes ferait
 *     donc exécuter un `.html` ou un `.svg` reçu par e-mail DANS L'ORIGINE du
 *     launcher — c'est-à-dire avec le cookie de session du client à portée.
 *
 * Les trois en-têtes ci-dessous sont la contrepartie exacte du bac à sable de
 * `corps-message.tsx` : le corps du message ne s'exécute pas, ses pièces jointes
 * non plus. Un aperçu intégré réintroduirait précisément le risque qu'on vient
 * d'écarter.
 *
 * ── Le type MIME n'est jamais celui du fichier ──────────────────────────────
 *
 * `application/octet-stream` sans exception. On ne cherche pas à deviner : avec
 * `Content-Disposition: attachment` et `nosniff`, le navigateur enregistre au
 * lieu d'interpréter, et le système d'exploitation choisit l'application depuis
 * l'extension du nom — ce que l'utilisateur attend. Servir le vrai type ne
 * gagnerait qu'un aperçu, au prix de devoir avoir raison sur le type de chaque
 * fichier reçu de l'extérieur.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const { id } = await ctx.params;

  const acces = { userId, isManager };
  const comptes = await comptesAutorises(tenantId, acces);

  let flux;
  try {
    flux = await servirPieceJointe({
      tenantId,
      acces,
      fileId: decodeURIComponent(id),
      comptesAutorises: comptes,
      range: request.headers.get("range"),
      ifNoneMatch: request.headers.get("if-none-match"),
    });
  } catch {
    return NextResponse.json(
      { error: "Cette pièce jointe n'a pas pu être lue sur votre serveur." },
      { status: 502 },
    );
  }

  // ⚠️  UN SEUL cas de sortie pour « inexistant » et « refusé ». Distinguer les
  //     deux dirait à un salarié qu'un fichier existe dans la boîte d'un
  //     collègue — c'est-à-dire la fuite de métadonnées que Frappe laisse déjà
  //     passer de son côté, et qu'on ne va pas reproduire.
  if (!flux) {
    return NextResponse.json({ error: "Pièce jointe introuvable." }, { status: 404 });
  }

  const enTetes = new Headers({
    "Content-Type": "application/octet-stream",
    "Content-Disposition": dispositionPieceJointe(flux.nom),
    "X-Content-Type-Options": "nosniff",
    // Le fichier vient d'un tiers : rien ne doit pouvoir le charger dans un
    // cadre, ni s'en servir comme ressource depuis une autre page.
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    // Privé : la réponse dépend de la session. Un cache partagé qui la garderait
    // servirait la pièce jointe d'un client à un autre.
    "Cache-Control": "private, no-store",
  });
  if (flux.etag) enTetes.set("ETag", flux.etag);
  if (flux.taille !== null) enTetes.set("Content-Length", String(flux.taille));
  if (flux.rangeReponse) enTetes.set("Content-Range", flux.rangeReponse);
  enTetes.set("Accept-Ranges", "bytes");

  if (flux.statut === 304) return new NextResponse(null, { status: 304, headers: enTetes });

  return new NextResponse(flux.corps, { status: flux.statut, headers: enTetes });
}
