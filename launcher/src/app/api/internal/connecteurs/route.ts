import { after, NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { dernierBilanGlobal, lancerPasseGlobale } from "@/lib/connecteurs/service";
import { isAdminDbConfigured } from "@/lib/db/admin";

export const dynamic = "force-dynamic";

/**
 * La passe des connecteurs, appelée par l'ordonnanceur toutes les deux minutes.
 *
 * Comme le tri de la messagerie : la route LANCE la passe et répond ; le
 * travail continue après la réponse (`after`). Un appel qui trouve une passe en
 * cours ne fait rien : `occupe`.
 *
 * ⚠️  Elle ne rend AUCUNE donnée d'un client : ni canal, ni fiche, ni message.
 *     Le jeton interne est partagé avec la plateforme d'agents, exposée sur
 *     Internet ; une route interne qui lit en travers des entreprises ne doit
 *     rien renvoyer d'autre que des comptes.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!isAdminDbConfigured()) {
    console.error("[connecteurs] DATABASE_URL_ADMIN absent : aucune entreprise n'est relevée.");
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
      if (b.reperes > 0 || b.envoyes > 0 || b.echecs > 0 || b.coupes > 0 || b.erreurs > 0) {
        console.log(
          `[connecteurs] passe : ${b.espaces} entreprise(s), ${b.reperes} événement(s) repéré(s), ` +
            `${b.envoyes} envoi(s) parti(s), ${b.echecs} refusé(s), ${b.coupes} canal(aux) coupé(s), ${b.erreurs} relève(s) en erreur`,
        );
      }
    } catch (err) {
      console.error("[connecteurs] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true, derniere });
}
