import { after, NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { dernierBilanGlobal, lancerTriGlobal } from "@/lib/mail/tri";

export const dynamic = "force-dynamic";

/**
 * La passe de tri de la messagerie, appelée par l'ordonnanceur.
 *
 * Comme la facturation électronique : la route LANCE la passe et répond ; le
 * travail continue après la réponse (`after`) et le bilan part dans les logs.
 * Un appel qui trouve une passe en cours ne fait rien : `occupe`.
 *
 * ── Il n'y a plus de mode « à blanc » ici, et c'est délibéré ────────────────
 *
 * ⚠️  Un `?a_blanc=<entreprise>` rendait l'expéditeur et l'objet des messages
 *     non classés de N'IMPORTE QUELLE entreprise, contre le seul jeton interne.
 *     Or ce jeton est aussi celui de la plateforme d'agents (`agent-crm`),
 *     exposée sur Internet : une plateforme compromise aurait moissonné le
 *     courrier entrant de tous les clients, sans qu'aucun journal ne le dise.
 *     Les autres routes internes qui LISENT des données exigent en plus une
 *     session ; celle-ci était la seule à s'en passer. Relevé par l'audit du
 *     23/09/2026.
 *
 *     Pour juger le classeur sur une vraie boîte, on exporte expéditeur + objet
 *     + drapeau de désinscription par `bench console` et l'on rejoue
 *     `classer()` en local : c'est pur, et rien ne quitte le serveur par HTTP.
 *     `passeDeTri(…, { aBlanc: true })` reste disponible pour un script.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!isAdminDbConfigured()) {
    console.error("[mail-tri] DATABASE_URL_ADMIN absent : aucune boîte n'est triée.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  // ── Le bilan de la passe PRÉCÉDENTE part avec la réponse ──────────────────
  //
  // La route répond avant de travailler : un 200 ne dit rien de ce que la passe
  // a réussi. Le seul défaut grave qu'on ait eu (Frappe refusant chaque
  // étiquette, trois semaines) aurait produit un 200 toutes les cinq minutes.
  // L'ordonnanceur alerte sur `derniere.erreurs`, pas sur le code HTTP.
  const derniere = dernierBilanGlobal();

  const passe = lancerTriGlobal();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true, derniere });

  after(async () => {
    try {
      const bilan = await passe;
      if (bilan.classes > 0 || bilan.erreurs > 0) {
        console.log(
          `[mail-tri] passe : ${bilan.espaces} entreprise(s), ${bilan.classes} message(s) classé(s), ${bilan.erreurs} en erreur`,
        );
      }
    } catch (err) {
      console.error("[mail-tri] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true, derniere });
}
