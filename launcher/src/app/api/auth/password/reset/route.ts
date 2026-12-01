import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import {
  appliquerNouveauMotDePasse,
  verifierJeton,
  JetonInvalideError,
} from "@/lib/auth/password-reset";

export const dynamic = "force-dynamic";

/**
 * Politique de mot de passe — la MÊME que celle de l'acceptation d'invitation.
 *
 * Deux règles divergentes, c'est un utilisateur qui compose un mot de passe
 * accepté ici et refusé ailleurs, sans comprendre.
 */
function motDePasseRefuse(motDePasse: string): string | null {
  if (
    motDePasse.length < 8 ||
    !/[A-Z]/.test(motDePasse) ||
    !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(motDePasse)
  ) {
    return "Le mot de passe doit faire au moins 8 caractères, avec une majuscule et un chiffre ou caractère spécial.";
  }
  return null;
}

/**
 * GET /api/auth/password/reset?jeton=… — le lien est-il encore valable ?
 *
 * Consulté par l'écran de saisie à son ouverture, pour annoncer un lien périmé
 * AVANT que la personne ait composé un mot de passe. Ne consomme rien.
 *
 * Ne renvoie PAS l'adresse du compte : le porteur du lien est présumé être son
 * destinataire, mais un lien transféré ou retrouvé dans un historique ne doit
 * pas révéler à qui il appartient.
 */
export async function GET(request: NextRequest) {
  const limite = await enforceRateLimit("passwordReset", callerIp(request));
  if (limite) return limite;

  const jeton = request.nextUrl.searchParams.get("jeton") ?? "";
  const valide = await verifierJeton(jeton);
  return NextResponse.json({ valide: valide !== null });
}

/**
 * POST /api/auth/password/reset — pose le nouveau mot de passe.
 *
 * Le jeton est consommé de façon atomique côté base (cf. `password-reset.ts`) :
 * deux requêtes concurrentes portant le même lien, une seule aboutit.
 */
export async function POST(request: NextRequest) {
  const limite = await enforceRateLimit("passwordReset", callerIp(request));
  if (limite) return limite;

  const body = (await request.json().catch(() => ({}))) as {
    jeton?: string;
    motDePasse?: string;
  };
  const jeton = body.jeton ?? "";
  const motDePasse = body.motDePasse ?? "";

  if (!jeton) {
    return NextResponse.json({ error: "Lien manquant." }, { status: 400 });
  }

  const refus = motDePasseRefuse(motDePasse);
  if (refus) return NextResponse.json({ error: refus }, { status: 400 });

  try {
    await appliquerNouveauMotDePasse({ jeton, motDePasse });
    // L'adresse n'est pas renvoyée : elle servirait à qui a intercepté le lien.
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof JetonInvalideError) {
      return NextResponse.json({ error: error.message }, { status: 410 });
    }
    console.error("[auth] réinitialisation en échec.", error);
    return NextResponse.json(
      { error: "La réinitialisation a échoué. Réessayez dans un instant." },
      { status: 500 },
    );
  }
}
