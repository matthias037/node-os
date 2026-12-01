import { NextResponse } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  InvitationIntrouvableError,
  renouvelerInvitation,
} from "@/lib/tenancy/collaborateurs";
import { envoyerInvitation } from "@/lib/mail/invitation";

/** Forme d'un UUID v1–v5, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * POST /api/tenant/team/invitations/[id]/renvoyer — nouveau lien, nouveau délai.
 *
 * ── Ce que ce geste remplace ───────────────────────────────────────────────
 *
 * Faute de cette route, un Dirigeant dont le collaborateur n'a jamais reçu son
 * invitation — boîte pleine, message en indésirable, adresse mal tapée, délai
 * dépassé — n'avait que deux issues, mauvaises toutes les deux :
 *
 *   • ANNULER PUIS RÉINVITER : entre les deux, le siège est libre. Sur un
 *     forfait plein, il peut être repris, et le Dirigeant se retrouve incapable
 *     de réinviter la personne qu'il vient d'annuler ;
 *   • RÉINVITER SANS ANNULER : rien ne l'en empêche — `invitations` ne porte
 *     aucune contrainte d'unicité sur l'adresse — et il crée une SECONDE
 *     invitation pour la même personne, brûlant un second siège en silence.
 *
 * ── ⚠️  LE JETON EST REGÉNÉRÉ ───────────────────────────────────────────────
 *
 * On renvoie une invitation précisément quand on ne sait pas où le premier lien
 * a atterri. Le conserver laisserait un droit d'entrée ouvert sur une adresse
 * dont on doute. Le nouveau lien invalide l'ancien.
 *
 * ── Le plafonnement d'appels vaut aussi ici ────────────────────────────────
 *
 * Même limite que l'invitation initiale : la route déclenche un envoi d'e-mail
 * depuis notre boîte mutualisée. Sans plafond, une boucle de renvois ferait
 * classer notre domaine en indésirable — et emporterait avec lui les
 * réinitialisations de mot de passe de tous les clients.
 */

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const limited = await enforceRateLimit("invite", session.tenantId);
  if (limited) return limited;

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  try {
    const inv = await renouvelerInvitation({
      tenantId: session.tenantId,
      invitationId: id,
    });

    const lien = `${process.env.NODE_OS_PUBLIC_URL ?? ""}/register?invitation=${inv.token}`;

    const envoye = await envoyerInvitation({
      destinataire: inv.email,
      entreprise: session.tenantName,
      invitePar: session.fullName,
      lien,
      expiresAt: new Date(inv.expiresAt),
    });

    return NextResponse.json({
      success: true,
      email: inv.email,
      expiresAt: inv.expiresAt,
      // `envoye` commande ce que l'écran affiche : une confirmation, ou le lien
      // à transmettre soi-même. Sans ce drapeau, l'interface promettrait un
      // envoi qui n'a peut-être pas eu lieu.
      envoye,
      // Rendu MÊME quand l'envoi réussit : c'est justement parce qu'un e-mail
      // peut se perdre qu'on en est là. Le Dirigeant doit pouvoir transmettre le
      // lien par un autre canal sans repasser par ce bouton.
      inviteUrl: lien,
    });
  } catch (err) {
    if (err instanceof InvitationIntrouvableError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    console.error("[team] renvoi d'invitation impossible", err);
    return NextResponse.json(
      { error: "L'invitation n'a pas pu être renvoyée." },
      { status: 500 },
    );
  }
}
