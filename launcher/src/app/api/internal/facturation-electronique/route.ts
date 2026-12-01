import { after, NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { santeFacturation } from "@/lib/facturation-electronique/connexion";
import { plateformeConfiguree } from "@/lib/facturation-electronique/superpdp";
import { lancerPasse } from "@/lib/facturation-electronique/synchronisation";

export const dynamic = "force-dynamic";

/**
 * La passe de fond de la facturation électronique, appelée par l'ordonnanceur :
 * événements des factures émises, factures reçues, brouillons d'achat.
 *
 * Une plateforme non configurée n'est PAS une panne : la route répond 200 avec
 * `configuree: false`, sans quoi l'ordonnanceur alerterait à chaque minute sur
 * un serveur où la fonction n'est simplement pas branchée.
 *
 * ── Répond tout de suite, travaille ensuite ─────────────────────────────────
 *
 * Comme MarketSeek : la route LANCE la passe et répond ; le travail continue
 * après la réponse (`after`) et le bilan part dans les logs. L'ordonnanceur
 * n'attend donc jamais la plateforme, et Autopilot garde sa résolution à la
 * minute. Un appel qui trouve une passe en cours ne fait rien : `occupe`.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!plateformeConfiguree()) return NextResponse.json({ configuree: false });
  if (!isAdminDbConfigured()) {
    console.error("[facturation-electronique] DATABASE_URL_ADMIN absent : aucune entreprise n'est synchronisée.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  const passe = lancerPasse();
  if (!passe) {
    const sante = await santeFacturation().catch(() => null);
    return NextResponse.json({ configuree: true, declenche: false, occupe: true, ...(sante ?? {}) });
  }

  after(async () => {
    try {
      const bilan = await passe;
      if (bilan.erreurs.length) {
        console.error("[facturation-electronique] passe incomplète :", JSON.stringify(bilan.erreurs));
      }
      if (bilan.evenements + bilan.recues + bilan.brouillons + bilan.encaissements + bilan.reconciliees > 0) {
        console.log(
          `[facturation-electronique] passe : ${bilan.entreprises} entreprise(s), ${bilan.evenements} événement(s), ${bilan.recues} facture(s) reçue(s), ${bilan.brouillons} brouillon(s) d'achat, ${bilan.encaissements} encaissement(s) signalé(s), ${bilan.reconciliees} envoi(s) tranché(s)`,
        );
      }
    } catch (err) {
      console.error("[facturation-electronique] passe interrompue", err);
    }
  });

  // Les compteurs de santé partent AVEC la réponse : c'est sur eux que
  // l'ordonnanceur alerte, et ils ne dépendent pas de la passe en cours.
  const sante = await santeFacturation().catch(() => null);
  return NextResponse.json({ configuree: true, declenche: true, ...(sante ?? {}) });
}
