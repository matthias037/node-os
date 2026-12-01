import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  inviteUser,
  EmailAlreadyUsedError,
  SeatLimitReachedError,
} from "@/lib/tenancy/provisioning";
import { planOf } from "@/config/plans";
import { monteeDepuis } from "@/lib/billing/sieges";
import { envoyerInvitation } from "@/lib/mail/invitation";
import {
  invitationEnAttentePour,
  renouvelerInvitation,
} from "@/lib/tenancy/collaborateurs";

/**
 * POST /api/tenant/team/invite — invite un collaborateur.
 *
 * ── Le plafond de sièges est ici, côté serveur ───────────────────────────────
 *
 * Il n'existait que dans le curseur de l'assistant d'inscription
 * (`maxSeatsPerPlan` côté client). Un appel API direct pouvait inviter un
 * troisième collaborateur en Freemium, ou en déclarer 500.
 *
 * Le plafond appliqué vient du forfait EN BASE (`session.maxSeats`), et compte
 * les invitations en attente en plus des utilisateurs actifs — sinon N
 * invitations simultanées passeraient toutes sous un plafond de 2.
 */
export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const limited = await enforceRateLimit("invite", session.tenantId);
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    role?: string;
  };

  const email = body.email?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
  }

  // Seules deux valeurs sont acceptées ; toute autre est ramenée à `employee`
  // plutôt que propagée telle quelle vers la base.
  const role: "manager" | "employee" = body.role === "manager" ? "manager" : "employee";

  try {
    // ── ⚠️  RÉINVITER UNE ADRESSE DÉJÀ INVITÉE RENOUVELLE, N'EMPILE PAS ──────
    //
    //     `invitations` ne porte AUCUNE contrainte d'unicité sur l'adresse, et
    //     `emailTaken` n'interroge que `user_directory` — c'est-à-dire les
    //     comptes ACCEPTÉS. Rien n'empêchait donc de créer une deuxième, puis
    //     une troisième invitation pour la même personne.
    //
    //     Or chacune RÉSERVE UN SIÈGE dans le décompte du plafond. Un Dirigeant
    //     dont le collaborateur n'a rien reçu recliquait « inviter » — le geste
    //     évident — et brûlait un siège de plus à chaque tentative, sans qu'un
    //     seul message ne le lui dise. Sur un Freemium à deux sièges, deux
    //     clics suffisaient à bloquer l'entreprise.
    //
    //     On renouvelle donc celle qui existe : même ligne, même siège, jeton
    //     neuf et délai remis à quatorze jours.
    const dejaInvitee = await invitationEnAttentePour(session.tenantId, email);
    if (dejaInvitee) {
      const renouvelee = await renouvelerInvitation({
        tenantId: session.tenantId,
        invitationId: dejaInvitee.id,
      });
      const lienRenouvele = `${process.env.NODE_OS_PUBLIC_URL ?? ""}/register?invitation=${renouvelee.token}`;
      const renvoye = await envoyerInvitation({
        destinataire: email,
        entreprise: session.tenantName,
        invitePar: session.fullName,
        lien: lienRenouvele,
        expiresAt: new Date(renouvelee.expiresAt),
      });
      return NextResponse.json({
        success: true,
        invitationId: dejaInvitee.id,
        expiresAt: renouvelee.expiresAt,
        envoye: renvoye,
        inviteUrl: lienRenouvele,
        // L'écran le dit à l'utilisateur : il croyait inviter, il a renouvelé.
        // Le taire lui ferait chercher deux lignes dans la liste.
        renouvelee: true,
      });
    }

    const invitation = await inviteUser({
      tenantId: session.tenantId,
      invitedBy: session.userId,
      email,
      role,
      maxSeats: session.maxSeats,
    });

    const inviteUrl = `${process.env.NODE_OS_PUBLIC_URL ?? ""}/register?invitation=${invitation.token}`;

    const envoye = await envoyerInvitation({
      destinataire: email,
      entreprise: session.tenantName,
      invitePar: session.fullName,
      lien: inviteUrl,
      expiresAt: new Date(invitation.expiresAt),
    });

    return NextResponse.json(
      {
        success: true,
        invitationId: invitation.invitationId,
        expiresAt: invitation.expiresAt,
        // `envoye` commande ce que l'écran affiche : une confirmation d'envoi,
        // ou le lien à transmettre soi-même. Sans ce drapeau, l'interface
        // devrait deviner, et elle devinait mal — elle promettait un envoi qui
        // n'avait jamais lieu.
        envoye,
        // Le lien reste renvoyé MÊME quand l'envoi réussit : un e-mail peut
        // atterrir en indésirable, et le Dirigeant doit pouvoir dépanner sans
        // consommer un second siège avec une nouvelle invitation.
        inviteUrl,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SeatLimitReachedError) {
      return NextResponse.json(
        {
          error: "seat_limit_reached",
          activeSeats: error.activeSeats,
          maxSeats: error.maxSeats,
          message: `Votre forfait ${planOf(session.plan).labelFr} comprend ${error.maxSeats} siège${error.maxSeats > 1 ? "s" : ""}, tous occupés (invitations en attente incluses).`,
          // ── ⚠️  LE PLAFOND NE DOIT PAS ÊTRE UN MUR ─────────────────────────
          //
          //     Décision du propriétaire : au plafond, on PROPOSE la montée en
          //     un clic. Le plafond reste — c'est le seul garde-fou contre une
          //     facture qui s'emballe — mais un refus sec au moment précis où
          //     l'entreprise grandit est la façon la plus sûre de la perdre.
          //
          //     La marche suivante est donc renvoyée AVEC le refus : l'écran
          //     n'a pas à connaître la grille tarifaire, et n'a pas à deviner
          //     quel forfait proposer.
          montee: monteeDepuis(session.plan),
        },
        { status: 409 },
      );
    }
    if (error instanceof EmailAlreadyUsedError) {
      return NextResponse.json(
        { error: "Cette adresse est déjà rattachée à un compte." },
        { status: 409 },
      );
    }

    console.error("[Invite Error]", error);
    return NextResponse.json({ error: "Invitation impossible." }, { status: 500 });
  }
}
