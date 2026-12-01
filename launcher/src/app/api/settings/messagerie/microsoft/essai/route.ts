import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { boiteMicrosoftDe } from "@/lib/mail/boite-microsoft";
import { CompteMailError } from "@/lib/mail/comptes";
import { boiteExpeditrice } from "@/lib/mail/depot";
import { expedier } from "@/lib/mail/envoi";
import { offreMicrosoft } from "@/lib/mail/offre-microsoft";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/settings/messagerie/microsoft/essai — la personne s'envoie un
 * message d'essai depuis SA boîte Microsoft 365, à sa propre adresse.
 *
 * C'est le VRAI chemin : la même fonction `expedier()` que pour un devis. Ce
 * que l'essai montre, il le montre donc de ce qui partira chez un client.
 *
 * ── Ce que la réponse ne dit pas ───────────────────────────────────────────
 *
 * « Microsoft a pris le message en charge » — pas « il est arrivé ». NØDE OS
 * ne lit pas la boîte : c'est la personne qui le voit arriver, ou non, dans
 * Outlook. La phrase le lui demande.
 *
 * Le destinataire n'est JAMAIS un paramètre : c'est l'adresse de la boîte.
 * Sans cela, la route serait un moyen d'écrire à n'importe qui.
 *
 * Réservé aux espaces qui éprouvent la fonction (nommés dans
 * `MICROSOFT365_COURRIER_ESPACES`) : l'outil de qui vérifie avant d'ouvrir.
 */
export async function POST() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { tenantId, userId, isManager } = garde.session;

  const trop = await enforceRateLimit("connecteurs", userId);
  if (trop) return trop;

  const offre = await offreMicrosoft(tenantId);
  if (!offre.ouvert || !offre.enEssai) {
    return NextResponse.json({ error: "L'essai de l'envoi n'est pas proposé à votre espace." }, { status: 403 });
  }

  const mienne = await boiteMicrosoftDe(tenantId, userId);
  const boite = mienne ? await boiteExpeditrice(tenantId, { userId, isManager }, mienne.id) : null;
  if (!boite) {
    return NextResponse.json({ error: "Reliez d'abord votre boîte Microsoft 365." }, { status: 409 });
  }

  try {
    const r = await expedier(tenantId, boite, {
      destinataires: boite.adresse,
      objet: "Essai NØDE OS — envoi par Microsoft 365",
      message:
        "Ce message a été envoyé par NØDE OS depuis votre boîte Microsoft 365, à votre demande.\n\nS'il est arrivé, l'envoi fonctionne : vos devis, vos factures et vos relances partiront de la même façon.\n\nVous pouvez le supprimer.",
    });
    if (r.etat === "inconnu") {
      return NextResponse.json({ error: r.detail ?? "Microsoft n'a pas répondu : le message est peut-être parti." }, { status: 502 });
    }
    return NextResponse.json({
      ok: true,
      message: `Microsoft a pris le message en charge. Regardez la boîte de réception de ${boite.adresse} dans Outlook : il doit y arriver dans la minute. S'il n'arrive pas, l'envoi ne fonctionne pas — dites-le-nous.`,
    });
  } catch (err) {
    if (err instanceof CompteMailError) return NextResponse.json({ error: err.message }, { status: 422 });
    throw err;
  }
}
