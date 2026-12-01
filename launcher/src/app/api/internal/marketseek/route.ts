import { after, NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { lancerPasse } from "@/lib/marketseek/moteur";

/**
 * La passe de l'ordonnanceur sur les études de marché.
 *
 * Appelée toutes les minutes par `ops/scheduler.sh`. Elle fait avancer d'une
 * étape les études en cours que personne ne traite — c'est ce qui tient la
 * promesse « en une heure » quand le client a fermé l'onglet.
 *
 * ── Répond tout de suite, travaille ensuite ─────────────────────────────────
 *
 * Une passe peut durer plusieurs minutes. La route la LANCE et répond ; le
 * travail continue après la réponse (`after`), et le bilan part dans les logs
 * du conteneur. Un appel qui trouve une passe en cours ne fait rien : `occupe`.
 *
 * ⚠️  Service à service, réseau interne, jeton partagé : jamais exposée par
 *     Caddy. Même garde que les autres routes `/api/internal/*`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  if (!isAdminDbConfigured()) {
    console.error("[marketseek] DATABASE_URL_ADMIN absent : aucune étude ne peut être découverte.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  const passe = lancerPasse();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true });

  after(async () => {
    try {
      const bilan = await passe;
      if (bilan.avancees + bilan.echecs + bilan.verrouillees > 0) {
        console.log(
          `[marketseek] passe : ${bilan.avancees} étape(s) exécutée(s), ${bilan.terminees} étude(s) terminée(s), ${bilan.echecs} échec(s) définitif(s), ${bilan.verrouillees} verrouillée(s)`,
        );
      }
    } catch (err) {
      console.error("[marketseek] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true });
}
