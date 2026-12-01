import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { loadTeam } from "@/lib/tenancy/team";
import { effetDuRetrait, monteeDepuis } from "@/lib/billing/sieges";

/**
 * GET /api/tenant/team — composition réelle de l'équipe.
 *
 * ── Pourquoi `requireSession` et non `requireManager` ────────────────────────
 *
 * Un collaborateur a le droit de savoir avec qui il travaille et quel accès il
 * possède. Ce qu'il ne peut pas faire, c'est MODIFIER — et cela se joue sur
 * `/api/settings/team/roles` et `/api/tenant/team/invite`, qui exigent tous deux
 * `requireManager()`.
 *
 * Faire dépendre l'écran d'un rôle de lecture plus strict n'aurait rien protégé
 * de plus : la liste des collègues est déjà visible dans chaque logiciel.
 *
 * Le tenant vient de la SESSION, jamais d'un paramètre : il n'existe aucun moyen
 * pour l'appelant de désigner l'équipe d'une autre entreprise.
 */
export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  try {
    const team = await loadTeam({
      tenantId: session.tenantId,
      plan: session.plan,
      maxSeats: session.maxSeats,
    });

    // ── L'effet d'un retrait sur la facture, calculé PAR LE SERVEUR ─────────
    //
    // ⚠️  Une seule valeur suffit pour toutes les lignes : retirer n'importe
    //     quel collaborateur libère UN siège. L'écran n'a donc rien à
    //     recalculer — et ne doit pas : deux définitions du montant finiraient
    //     par diverger, et c'est le chiffre qu'on montre juste avant de couper
    //     l'accès de quelqu'un.
    //
    // Réservé au Dirigeant : un salarié n'a pas à connaître le montant de
    // l'abonnement de son entreprise, et il ne peut de toute façon rien retirer.
    const facturation = session.isManager
      ? {
          ...(await effetDuRetrait(session.tenantId, session.plan)),
          // La marche suivante, si le plafond est atteint. Calculée ici pour que
          // l'écran d'invitation n'ait pas à connaître la grille tarifaire.
          montee: monteeDepuis(session.plan),
        }
      : null;

    return NextResponse.json({
      ...team,
      facturation,
      // Qui consulte : l'interface en a besoin pour désactiver les commandes
      // réservées au Dirigeant. Ce n'est qu'un confort d'affichage — le refus
      // réel est prononcé par les routes d'écriture.
      viewer: {
        userId: session.userId,
        isManager: session.isManager,
        companyName: session.tenantName,
      },
    });
  } catch (error) {
    console.error("[team] lecture impossible", error);
    return NextResponse.json(
      { error: "Impossible de charger votre équipe." },
      { status: 500 },
    );
  }
}
