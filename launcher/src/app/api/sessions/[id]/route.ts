import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import {
  consignerAcces,
  lireSession,
  supprimerSession,
  titrePourSuppression,
} from "@/lib/sessions/depot";

/** Une session : lecture et suppression. */
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;
  // Qui demande, et à quel titre. Lu EN BASE par `requireFeature`, jamais
  // accepté du corps de la requête.
  const acces = {
    userId: guard.session.userId,
    isManager: guard.session.isManager,
  };
  const { id } = await params;

  // ⚠️  AUCUNE TRACE ICI. Cette route n'est PAS le chemin par lequel un humain
  //     lit un compte-rendu : la fiche est un composant serveur qui appelle
  //     `lireSession` directement. Elle n'est appelée que par le SONDAGE, qui
  //     interroge toutes les cinq secondes pendant un traitement.
  //
  //     Y consigner la lecture produisait le pire des deux mondes : rien quand
  //     un Dirigeant ouvrait vraiment une séance, et une cinquantaine de lignes
  //     identiques quand il en relançait une — de quoi chasser du journal
  //     visible toutes les suppressions et écoutes réelles.
  //
  //     La trace est posée dans `app/sessions/[id]/page.tsx`.
  const session = await lireSession(guard.session.tenantId, acces, id);
  if (!session) {
    return NextResponse.json({ error: "Session introuvable." }, { status: 404 });
  }
  return NextResponse.json({ session });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;
  // Qui demande, et à quel titre. Lu EN BASE par `requireFeature`, jamais
  // accepté du corps de la requête.
  const acces = {
    userId: guard.session.userId,
    isManager: guard.session.isManager,
  };
  const { id } = await params;

  // La suppression efface AUSSI le fichier audio : c'est le seul geste par
  // lequel un client peut faire disparaître une parole enregistrée, il doit
  // donc être complet. Voir `supprimerSession`.
  // ⚠️  Lu sous le prédicat de SUPPRESSION, pas de lecture. Un Dirigeant qui
  //     détruit un coffre — l'entretien qu'un salarié a enregistré sur
  //     lui-même — ne peut pas le LIRE : `lireSession` rendait donc `null`, et
  //     la trace s'écrivait « (session supprimée) », sans titre. Précisément le
  //     cas pour lequel la migration recopie le titre.
  const avant = await titrePourSuppression(guard.session.tenantId, acces, id);
  const supprimee = await supprimerSession(guard.session.tenantId, acces, id);
  if (supprimee) {
    // Toute suppression est consignée, par qui que ce soit : une session
    // détruite était jusqu'ici indiscernable d'une session qui n'a jamais existé.
    void consignerAcces({
      tenantId: guard.session.tenantId,
      sessionId: id,
      titre: avant ?? "(séance sans titre)",
      userId: acces.userId,
      auteur: guard.session.fullName ?? null,
      geste: "suppression",
    });
  }
  if (!supprimee) {
    return NextResponse.json({ error: "Session introuvable." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
