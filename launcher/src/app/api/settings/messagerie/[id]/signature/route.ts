import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import {
  enregistrerSignatureBoite,
  enregistrerSignatureExpediteur,
} from "@/lib/mail/depot";
import { lireSignature, signatureHtml } from "@/lib/mail/signature";

/**
 * Les deux signatures d'une boîte.
 *
 * ── Deux niveaux, deux droits ───────────────────────────────────────────────
 *
 * `niveau: "boite"` porte l'identité de l'entreprise ou du service, et exige
 * d'administrer la boîte : un membre de `compta@` n'a pas à réécrire la raison
 * sociale au bas des messages de ses deux collègues.
 *
 * `niveau: "moi"` porte la ligne nominative. Elle n'exige que le droit
 * d'expédier depuis cette boîte — chacun doit pouvoir dire qui il est sans
 * passer par son Dirigeant — et l'identifiant vient de la SESSION, jamais du
 * corps de la requête : personne ne signe à la place de quelqu'un d'autre.
 *
 * ── Ce qui entre en base ────────────────────────────────────────────────────
 *
 * Uniquement ce que `lireSignature` a normalisé : des champs de texte bornés,
 * une URL de logo en https. Pas de HTML, donc pas de désinfecteur à maintenir,
 * donc pas de contournement possible. La réponse rend l'APERÇU composé par nous,
 * ce qui permet à l'écran de montrer ce qui partira réellement plutôt qu'une
 * reconstitution côté navigateur qui divergerait au premier changement.
 */

export const dynamic = "force-dynamic";

export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const acces = { userId, isManager };
  const { id } = await ctx.params;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const signature = lireSignature(corps.signature);
  const niveau = corps.niveau === "boite" ? "boite" : "moi";

  const fait =
    niveau === "boite"
      ? await enregistrerSignatureBoite(tenantId, acces, id, signature, corps.active === true)
      : await enregistrerSignatureExpediteur(tenantId, acces, id, signature);

  if (!fait) {
    return NextResponse.json(
      {
        error:
          niveau === "boite"
            ? "Seule la direction règle la signature d'une boîte partagée."
            : "Vous ne pouvez pas écrire depuis cette boîte.",
      },
      { status: 403 },
    );
  }

  return NextResponse.json({
    ok: true,
    // L'aperçu vient du serveur : c'est littéralement le HTML qui sera collé au
    // bas des messages. Le recomposer côté navigateur donnerait deux vérités
    // qui divergeraient dès la première correction de mise en forme.
    apercu:
      niveau === "boite"
        ? signatureHtml({ membre: null, boite: signature })
        : signatureHtml({ membre: signature, boite: null }),
  });
}
