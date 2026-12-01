import { NextResponse, type NextRequest } from "next/server";
import { realignerSieges } from "@/lib/billing/sieges";
import {
  acceptInvitation,
  EmailAlreadyUsedError,
  SeatLimitReachedError,
} from "@/lib/tenancy/provisioning";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";

/**
 * POST /api/invitations/accept — parcours d'inscription d'un collaborateur invité.
 *
 * Non authentifié par nature : le jeton d'invitation EST la preuve
 * d'appartenance. Il fait 256 bits, n'est résolvable que via `invitation_lookup`
 * (cf. migration 003), et son entrée est supprimée dès l'acceptation.
 *
 * Le rate limit est par IP, et volontairement serré : c'est le seul endpoint où
 * un jeton peut être soumis, donc le seul où une énumération serait tentée.
 */
export async function POST(request: NextRequest) {
  const limited = await enforceRateLimit("register", callerIp(request));
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as {
    token?: string;
    fullName?: string;
    password?: string;
  };

  const token = body.token?.trim() ?? "";
  const fullName = body.fullName?.trim() ?? "";
  const password = body.password ?? "";

  if (!token || !fullName) {
    return NextResponse.json(
      { error: "Lien d'invitation ou nom manquant." },
      { status: 400 },
    );
  }
  if (
    password.length < 8 ||
    !/[A-Z]/.test(password) ||
    !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)
  ) {
    return NextResponse.json(
      {
        error:
          "Le mot de passe doit faire au moins 8 caractères, avec une majuscule et un chiffre ou caractère spécial.",
      },
      { status: 400 },
    );
  }

  try {
    const result = await acceptInvitation({ token, fullName, password });

    // ── ⚠️  C'EST ICI QUE LE SIÈGE DEVIENT FACTURABLE, ET NULLE PART AILLEURS ─
    //
    //     Décision du produit : un siège se facture à l'ACCEPTATION, pas à
    //     l'invitation. Le client ne paie donc que les personnes qui utilisent
    //     réellement le logiciel — la position la plus difficile à contester
    //     quand la facture arrive, et celle qui permet d'inviter sans friction.
    //
    //     Sans cet appel, tout le mécanisme est un trou de recette : un client
    //     invite dix personnes, les dix acceptent, et l'abonnement continue de
    //     facturer un seul siège. Rien à l'écran ne le signale — l'équipe
    //     s'affiche complète, chacun travaille, et seule une lecture de Stripe
    //     révélerait l'écart.
    //
    // ⚠️  APRÈS la création du compte, et SANS jamais la remettre en cause.
    //     Refuser une inscription parce que Stripe ne répond pas laisserait un
    //     invité devant une porte close pour un motif qui ne le concerne pas —
    //     et son invitation est déjà consommée, donc son lien ne marche plus.
    //     L'écart de facturation, lui, est rattrapé par `rattraperSieges`.
    //
    //     Le forfait n'est pas passé en paramètre : il n'y a ici AUCUNE session
    //     de Dirigeant, seulement celle d'un invité qui vient de naître.
    //     `realignerSieges` le lit lui-même.
    //
    // ⚠️  LE `catch` N'EST PAS DÉCORATIF, et il ne peut pas être délégué au
    //     `catch` extérieur. `realignerSieges` ne lève pas sur un refus de
    //     Stripe — elle rend un verdict — mais elle PEUT lever sur une erreur de
    //     base de données, et nous sommes ici dans le `try` qui traduit toute
    //     exception en « Cette invitation est invalide ou a expiré ».
    //
    //     La personne verrait donc ce message APRÈS que son compte a été créé et
    //     son invitation consommée : elle serait persuadée d'avoir échoué, son
    //     lien ne fonctionnerait plus, et elle retournerait voir son Dirigeant
    //     qui ne pourrait pas la réinviter — son adresse est désormais celle
    //     d'un compte. Un écart de facturation contre une inscription perdue :
    //     le choix ne se discute pas.
    try {
      await realignerSieges(result.tenantId);
    } catch (err) {
      // Journalisé bruyamment : `rattraperSieges` recalera l'abonnement au
      // prochain passage de l'ordonnanceur, mais le trou mérite une trace.
      console.error(
        `[invitation] siège non facturé pour le tenant ${result.tenantId}`,
        err,
      );
    }

    return NextResponse.json(
      {
        success: true,
        tenantId: result.tenantId,
        userId: result.userId,
        appRoles: result.appRoles,
        frappeSynced: result.frappeSynced,
        message: result.frappeSynced
          ? "Votre compte est prêt. Vous pouvez vous connecter."
          : "Votre compte est créé. L'activation de vos accès est en cours.",
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SeatLimitReachedError) {
      // Cas réel : l'invitation a été émise, puis le forfait a été rétrogradé.
      return NextResponse.json(
        {
          error: "seat_limit_reached",
          message:
            "Le nombre d'utilisateurs autorisés par le forfait de cette entreprise est atteint. Contactez son responsable.",
        },
        { status: 409 },
      );
    }
    if (error instanceof EmailAlreadyUsedError) {
      return NextResponse.json(
        { error: "Un compte existe déjà pour cette adresse." },
        { status: 409 },
      );
    }

    // Jeton inconnu, déjà consommé ou expiré : message unique, pour ne pas
    // permettre de distinguer les trois cas.
    console.warn("[Invitation Accept]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: "Cette invitation est invalide ou a expiré." },
      { status: 400 },
    );
  }
}
