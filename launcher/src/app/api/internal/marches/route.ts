import { after, NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { dernierBilanDeVeille, lancerLaVeille } from "@/lib/marches/veille/service";

export const dynamic = "force-dynamic";

/**
 * La veille des marchés publics suivis, appelée par l'ordonnanceur toutes les
 * deux heures : quand l'acheteur rectifie un avis qu'une entreprise suit, son
 * affaire et ses relances sont recalées sur la nouvelle date limite.
 *
 * Comme la passe des connecteurs : la route LANCE la passe et répond ; le
 * travail continue après la réponse (`after`). Un appel qui trouve une passe en
 * cours ne fait rien : `occupe`.
 *
 * ⚠️  Elle ne rend AUCUNE donnée d'un client : ni marché, ni affaire. Le jeton
 *     interne est partagé avec la plateforme d'agents, exposée sur Internet ;
 *     une route interne qui lit en travers des entreprises ne doit rien
 *     renvoyer d'autre que des comptes.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!isAdminDbConfigured()) {
    console.error("[marches-veille] DATABASE_URL_ADMIN absent : aucun marché suivi n'est veillé.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  // Le bilan de la passe PRÉCÉDENTE part avec la réponse : c'est sur lui que l'ordonnanceur alerte, pas sur le code HTTP.
  const derniere = dernierBilanDeVeille();

  const passe = lancerLaVeille();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true, derniere });

  after(async () => {
    try {
      const b = await passe;
      if (b.bouges > 0 || b.erreurs > 0) {
        console.log(`[marches-veille] passe : ${b.espaces} entreprise(s), ${b.suivis} marché(s) suivi(s), ${b.bouges} qui ont bougé, ${b.recales} affaire(s) recalée(s), ${b.erreurs} en erreur`);
      }
    } catch (err) {
      console.error("[marches-veille] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true, derniere });
}
