import { after, NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { dernierBilanDeLAssistant, lancerLAssistant } from "@/lib/marches/assistant/service";

export const dynamic = "force-dynamic";

/**
 * L'assistant des marchés publics, appelé par l'ordonnanceur toutes les quinze
 * minutes : pour les entreprises qui regardent leurs marchés, il écrit d'avance
 * la fiche des avis qui n'en ont pas (un titre en clair, une phrase, le métier
 * concerné) et dit de chacun s'il est leur métier.
 *
 * Comme la veille : la route LANCE la passe et répond ; le travail continue
 * après la réponse (`after`). Un appel qui trouve une passe en cours ne fait
 * rien : `occupe`.
 *
 * ⚠️  Elle ne rend AUCUNE donnée d'un client : ni marché, ni métier. Le jeton
 *     interne est partagé avec la plateforme d'agents, exposée sur Internet ;
 *     une route interne qui lit en travers des entreprises ne renvoie que des
 *     comptes.
 *
 * ⚠️  Chaque fiche est un appel payant au modèle. La dépense est bornée par la
 *     passe (`FICHES_PAR_PASSE`) et par jour pour tout le parc
 *     (`MARCHES_FICHES_PAR_JOUR`) : cette route ne peut pas la dépasser, quel
 *     que soit le nombre de fois où elle est appelée.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!isAdminDbConfigured()) {
    console.error("[marches-assistant] DATABASE_URL_ADMIN absent : aucune fiche n'est écrite d'avance.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  // Le bilan de la passe PRÉCÉDENTE part avec la réponse : c'est sur lui que l'ordonnanceur alerte, pas sur le code HTTP.
  const derniere = dernierBilanDeLAssistant();

  const passe = lancerLAssistant();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true, derniere });

  after(async () => {
    try {
      const b = await passe;
      if (b.ecrites + b.refusees + b.juges + b.sansAvis + b.erreurs > 0) {
        console.log(`[marches-assistant] passe : ${b.espaces} entreprise(s), ${b.ecrites} fiche(s) écrite(s), ${b.refusees} refusée(s), ${b.enAttente} en attente, ${b.juges} avis rendu(s), ${b.sansAvis} sans avis, ${b.erreurs} erreur(s)`);
      }
    } catch (err) {
      console.error("[marches-assistant] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true, derniere });
}
