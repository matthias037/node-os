import { NextResponse, type NextRequest } from "next/server";

import { MAX_CANAUX, evenementsValides } from "@/config/connecteurs";
import { requireManager } from "@/lib/auth/session";
import { espaceDe } from "@/lib/connecteurs/depot";
import { afficherCode, texteDInvitation, tirerCode } from "@/lib/connecteurs/whatsapp/codes";
import { creerInvitation, INVITATIONS_MAX } from "@/lib/connecteurs/whatsapp/depot";
import { whatsappOuvertA } from "@/lib/connecteurs/whatsapp/reglages";
import { empreinteDuCode } from "@/lib/connecteurs/whatsapp/sceau";
import { numeroExpediteur } from "@/lib/connecteurs/whatsapp/service";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { lienWhatsApp } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/**
 * POST — inviter quelqu'un à recevoir les notifications sur son WhatsApp.
 *
 * ── Ce que cette route ne fait PAS ──────────────────────────────────────────
 *
 * ⚠️  Elle ne crée aucun canal, et ne reçoit aucun numéro de téléphone. Elle
 *     rend un code : c'est la personne qui, en l'envoyant depuis son téléphone,
 *     fera naître le canal (`app/api/whatsapp/webhook`). Rien de ce que le
 *     Dirigeant saisit ici ne peut faire partir un message vers quelqu'un.
 *
 * ── Le code n'est montré qu'une fois ────────────────────────────────────────
 *
 * Il part dans cette réponse et n'est écrit nulle part : la base n'en garde que
 * l'empreinte. Une invitation perdue ne se retrouve pas — on en crée une autre.
 */

const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });

export async function POST(request: NextRequest) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Fermé à cet espace : la route se tait comme si elle n'existait pas.
  if (!whatsappOuvertA(session.tenantId)) return refus(404, "non_propose", "WhatsApp n'est pas proposé à votre espace.");

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as { libelle?: unknown; evenements?: unknown };

  const libelle = String(corps.libelle ?? "").trim().slice(0, 80);
  if (!libelle) return refus(422, "libelle_vide", "Dites qui vous invitez : un prénom suffit.");

  const evenements = evenementsValides(corps.evenements, session.plan);
  if (evenements.length === 0) {
    return refus(422, "aucun_evenement", "Choisissez au moins un événement : sans cela, ce téléphone ne recevrait jamais rien.");
  }

  const espace = await espaceDe(session.tenantId);
  if (!espace) return refus(409, "espace_indisponible", "Votre espace n'est pas encore prêt : réessayez dans un instant.");

  // Le numéro auquel écrire, relu chez Meta. S'il ne répond pas, on n'invite
  // pas : un lien vers nulle part serait pire qu'un refus.
  const numero = await numeroExpediteur();
  if (!numero) return refus(503, "whatsapp_injoignable", "WhatsApp ne répond pas pour l'instant : réessayez dans un instant.");

  const code = tirerCode();
  const creation = await creerInvitation(session.tenantId, {
    empreinte: empreinteDuCode(code),
    libelle,
    evenements,
    creePar: session.userId,
  });
  if (!creation.ok) {
    return creation.motif === "plein"
      ? refus(409, "trop_de_canaux", `Un espace garde ${MAX_CANAUX} canaux au plus : supprimez-en un avant d'en ajouter.`)
      : refus(409, "trop_d_invitations", `${INVITATIONS_MAX} invitations attendent déjà une réponse : elles s'effacent d'elles-mêmes au bout d'un quart d'heure.`);
  }

  const texte = texteDInvitation(espace.nom, code);
  return NextResponse.json({
    ok: true,
    invitation: creation.invitation,
    code: afficherCode(code),
    texte,
    lien: lienWhatsApp(`+${numero}`, texte),
    numero: `+${numero}`,
  });
}
