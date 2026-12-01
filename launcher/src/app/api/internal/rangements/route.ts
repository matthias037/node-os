import { after, NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { dernierBilanGlobal, lancerPasseGlobale } from "@/lib/rangement/service";

export const dynamic = "force-dynamic";

/**
 * La passe du rangement des documents (Google Drive, OneDrive), appelée par
 * l'ordonnanceur toutes les cinq minutes.
 *
 * Comme la passe des agendas : la route LANCE la passe et répond ; le travail
 * continue après la réponse (`after`). Un appel qui trouve une passe en cours
 * ne fait rien : `occupe`.
 *
 * ⚠️  Elle ne rend AUCUNE donnée d'un client : ni compte, ni nom de document.
 *     Le jeton interne est partagé avec la plateforme d'agents, exposée sur
 *     Internet ; une route interne qui lit en travers des entreprises ne doit
 *     rien renvoyer d'autre que des comptes.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!isAdminDbConfigured()) {
    console.error("[rangement] DATABASE_URL_ADMIN absent : aucun document n'est rangé.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  // Le bilan de la passe PRÉCÉDENTE part avec la réponse : c'est sur lui que
  // l'ordonnanceur alerte, pas sur le code HTTP.
  const derniere = dernierBilanGlobal();

  const passe = lancerPasseGlobale();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true, derniere });

  after(async () => {
    try {
      const b = await passe;
      if (b.deposes > 0 || b.aLaPersonne > 0 || b.passageres > 0 || b.erreurs > 0) {
        console.log(
          `[rangement] passe : ${b.rangements} entreprise(s), ${b.deposes} document(s) déposé(s), ` +
            `${b.aLaPersonne} à la personne, ${b.passageres} report(s), ${b.erreurs} en erreur chez nous`,
        );
      }
    } catch (err) {
      console.error("[rangement] passe interrompue", err instanceof Error ? err.name : err);
    }
  });

  return NextResponse.json({ declenche: true, derniere });
}
