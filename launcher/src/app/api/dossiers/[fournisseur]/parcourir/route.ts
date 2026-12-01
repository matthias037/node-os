import { NextResponse, type NextRequest } from "next/server";

import { phraseDuParcours, type RefusDeParcours } from "@/config/dossiers";
import { requireSession } from "@/lib/auth/session";
import { estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { dossiersOuvertsA } from "@/lib/dossiers/ouverture";
import { RefusDesDossiers, parcourir } from "@/lib/dossiers/service";
import { consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Jamais gardé par un navigateur ni par un intermédiaire : ce sont les dossiers de quelqu'un. */
const SANS_GARDE = { "Cache-Control": "no-store, private" };

/** Ce qu'un refus du service veut dire sur cet écran, et le statut qui va avec. Aucun n'est 429. */
const REFUS: Record<RefusDeParcours, number> = { a_relier: 409, autorisation: 409, introuvable: 404, indisponible: 503 };

/**
 * GET /api/dossiers/<fournisseur>/parcourir?dans=<dossier> — les sous-dossiers
 * d'un dossier du stockage de la personne connectée (ou de sa racine), pour
 * l'écran où elle choisit ce qu'elle ouvre à son assistant.
 *
 * ── À qui elle répond ───────────────────────────────────────────────────────
 *
 * À la personne de la session, pour SON stockage : ni l'entreprise ni la
 * personne ne se choisissent dans l'adresse. Le Dirigeant n'y parcourt pas le
 * stockage d'un salarié — il n'existe aucun paramètre pour le demander.
 *
 * ── Ce qu'elle rend, et ce qu'elle n'en fait pas ────────────────────────────
 *
 * Des NOMS DE DOSSIERS et leur identifiant. Aucun fichier, aucun contenu. Rien
 * n'en est gardé : la réponse est marquée `no-store`, et n'existe plus ici une
 * fois envoyée. Ce parcours n'est pas soumis à l'enclos — la personne regarde
 * chez elle — et il n'est offert à aucun assistant.
 *
 * ⚠️  Elle ne répond JAMAIS 429 : déplier des dossiers est le geste même de cet
 *     écran, et le pare-feu du serveur bannit une adresse au vingtième 429 en
 *     cinq minutes (`lib/rate-limit.ts`). Passé la borne, elle répond 200
 *     « patientez » : rien n'est demandé au fournisseur, et personne n'est banni.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseur(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("dossiersParcours", session.userId);
  if (!frein.allowed) return NextResponse.json({ patientez: frein.retryAfter }, { headers: SANS_GARDE });

  if (!(await dossiersOuvertsA(fournisseur, session.tenantId))) {
    return NextResponse.json(
      { error: "lecture_fermee", message: "La lecture de vos dossiers par l'assistant n'est pas ouverte à votre espace." },
      { status: 403, headers: SANS_GARDE },
    );
  }

  const dans = request.nextUrl.searchParams.get("dans");
  try {
    return NextResponse.json(await parcourir(session, fournisseur, dans ? dans : null), { headers: SANS_GARDE });
  } catch (err) {
    if (err instanceof RefusDesDossiers) {
      const refus: RefusDeParcours =
        err.motif === "a_relier" || err.motif === "autorisation" || err.motif === "introuvable" ? err.motif : "indisponible";
      return NextResponse.json({ error: refus, message: phraseDuParcours(fournisseur, refus) }, { status: REFUS[refus], headers: SANS_GARDE });
    }
    // Le nom de l'erreur, jamais son contenu : rien d'un stockage ne doit finir dans un journal.
    console.error("[dossiers] parcours interrompu", err instanceof Error ? err.name : "erreur");
    return NextResponse.json({ error: "indisponible", message: phraseDuParcours(fournisseur, "indisponible") }, { status: 503, headers: SANS_GARDE });
  }
}
