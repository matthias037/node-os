import { after, NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { lancerPasse } from "@/lib/growth/moteur";

/**
 * La passe de l'ordonnanceur sur les séquences actives.
 *
 * Appelée toutes les dix minutes par `ops/scheduler.sh`. Répond aussitôt, la
 * passe continue derrière la réponse (`after`), une seule à la fois — même
 * mécanisme que MarketSeek, pour la même raison : ne jamais retenir la boucle
 * d'exploitation, qui pose aussi les occurrences d'Autopilot.
 *
 * ⚠️  Service à service, réseau interne, jeton partagé : jamais exposée par
 *     Caddy.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  if (!isAdminDbConfigured()) {
    console.error("[growth] DATABASE_URL_ADMIN absent : aucune séquence ne peut être découverte.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  const passe = lancerPasse();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true });

  after(async () => {
    try {
      const b = await passe;
      if (b.sequences > 0) {
        console.log(
          `[growth] passe : ${b.sequences} séquence(s), ${b.inscrits} inscrit(s), ${b.envoyes} envoi(s), ${b.echecs} échec(s), ${b.pauses} mise(s) en pause`,
        );
      }
    } catch (err) {
      console.error("[growth] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true });
}
