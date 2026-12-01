import { NextResponse } from "next/server";

import { enregistrerConnexion } from "@/lib/facturation-electronique/connexion";
import { exigerDirigeantGestion } from "@/lib/facturation-electronique/garde";
import { espaceProprietaire } from "@/lib/facturation-electronique/ouverture";
import {
  ErreurPlateforme,
  entrepriseCourante,
  jetonDApplication,
  plateformeConfiguree,
} from "@/lib/facturation-electronique/superpdp";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Relie l'espace PROPRIÉTAIRE de l'application, sans passer par l'assistant
 * d'autorisation de la plateforme.
 *
 * ── Pourquoi cette route existe ─────────────────────────────────────────────
 *
 * L'assistant de la plateforme identifie l'entreprise par une recherche de
 * SIREN qui ne voit pas une entreprise en diffusion restreinte. L'entreprise de
 * l'exploitant est dans ce cas : inscrite chez la plateforme, en règle dans
 * l'annuaire, et pourtant impossible à relier par le parcours ordinaire.
 *
 * Or l'application OAuth a été créée SOUS cette entreprise : son accès propre
 * (« client credentials ») l'ouvre directement.
 *
 * ── La garde qui compte ─────────────────────────────────────────────────────
 *
 * Cet accès ouvre l'entreprise de l'EXPLOITANT, quel que soit l'espace d'où
 * part le clic. Sans garde, n'importe quel Dirigeant client pourrait émettre au
 * nom de l'exploitant et lire ses factures d'achat. Seul l'espace désigné sur le
 * serveur (`SUPERPDP_ESPACE_PROPRIETAIRE`) passe ; un refus rend 404, comme si
 * la route n'existait pas.
 */
export async function POST() {
  const garde = await exigerDirigeantGestion();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  if (!espaceProprietaire(session.tenantId)) {
    return NextResponse.json({ error: "introuvable" }, { status: 404 });
  }
  if (!plateformeConfiguree()) {
    return NextResponse.json(
      { error: "plateforme_non_configuree", message: "La plateforme agréée n'est pas encore branchée sur ce serveur." },
      { status: 503 },
    );
  }
  const trop = await enforceRateLimit("facturationSynchro", session.tenantId);
  if (trop) return trop;

  try {
    const jetons = await jetonDApplication();
    const entreprise = await entrepriseCourante(jetons.acces);
    await enregistrerConnexion({
      tenantId: session.tenantId,
      userId: session.userId,
      jetons,
      entreprise,
      mode: "application",
    });
    return NextResponse.json({ ok: true, entreprise: entreprise.nom, environnement: entreprise.environnement });
  } catch (err) {
    console.error(
      "[facturation-electronique] liaison par l'application impossible :",
      err instanceof Error ? err.message : err,
    );
    const verification = err instanceof ErreurPlateforme && err.statut === 403;
    return NextResponse.json(
      {
        error: "liaison_impossible",
        message: verification
          ? "SUPER PDP n'a pas encore fini de vérifier l'entreprise qui détient l'application."
          : "SUPER PDP n'a pas accepté la liaison. Réessayez ; si cela persiste, vérifiez les identifiants de l'application sur le serveur.",
      },
      { status: 502 },
    );
  }
}
