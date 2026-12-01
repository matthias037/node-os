import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { noterEtapeInscription } from "@/lib/admin/mesure";
import { estUnRobot, sourceDeLaVisite } from "@/lib/audience/source";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * POST /api/telemetrie/inscription — avancement dans le tunnel.
 *
 * ── Route anonyme, et elle doit le rester ──────────────────────────────────
 *
 * Elle n'accepte QUE ce qui sert au tunnel : un jeton d'onglet, un numéro
 * d'étape, un forfait. Ni adresse, ni nom, ni entreprise — la tentation serait
 * de « profiter » de l'appel pour enrichir la mesure, et on tiendrait alors un
 * fichier de prospects qui ne se sont jamais inscrits.
 *
 * Depuis le 11/10/2026 elle reçoit aussi trois FAITS, toujours sans identité :
 * une adresse a été envoyée (pas laquelle), le bouton d'un fournisseur a été
 * cliqué (lequel), et d'où venait la visite (le site, rangé ici par
 * `sourceDeLaVisite` — jamais la valeur brute du navigateur).
 *
 * ── Ni robots, ni nous ──────────────────────────────────────────────────────
 *
 * Un robot qui exécute la page ouvrait une « inscription » sans suite : il est
 * écarté d'après son agent. Nos propres visites le sont dans le navigateur
 * (l'écran ne nous appelle pas quand il est marqué « interne »).
 *
 * ── Ne fait jamais échouer l'inscription ───────────────────────────────────
 *
 * Toute erreur est avalée et répond 204. Perdre une ligne de statistique est
 * sans conséquence ; bloquer un client qui s'inscrit parce que la mesure est
 * indisponible serait absurde.
 */
export async function POST(request: NextRequest) {
  // Bride généreuse : un visiteur légitime émet une dizaine d'appels sur son
  // parcours. Elle ne protège que d'un script qui gonflerait les chiffres.
  const limite = await enforceRateLimit("telemetrie", callerIp(request));
  if (limite) return new NextResponse(null, { status: 204 });
  // Même réponse qu'à tout le monde : un robot n'a pas à savoir qu'on l'écarte.
  if (estUnRobot(request.headers.get("user-agent"))) return new NextResponse(null, { status: 204 });

  try {
    const corps = (await request.json().catch(() => ({}))) as {
      jeton?: string;
      etape?: number;
      plan?: string;
      via?: string;
      abouti?: boolean;
      adresseEnvoyee?: boolean;
      fournisseur?: string;
      referent?: string;
      campagne?: string;
    };

    const jeton = (corps.jeton ?? "").trim();
    // 16 à 64 caractères : le format qu'engendre le navigateur. Un jeton hors
    // de ces bornes vient d'ailleurs, on ne l'enregistre pas.
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(jeton)) {
      return new NextResponse(null, { status: 204 });
    }
    if (typeof corps.etape !== "number") return new NextResponse(null, { status: 204 });

    await noterEtapeInscription({
      jeton,
      etape: corps.etape,
      plan: typeof corps.plan === "string" ? corps.plan.slice(0, 32) : null,
      via: typeof corps.via === "string" ? corps.via.slice(0, 16) : null,
      abouti: corps.abouti === true,
      adresseEnvoyee: corps.adresseEnvoyee === true,
      fournisseur: corps.fournisseur === "google" || corps.fournisseur === "microsoft" ? corps.fournisseur : null,
      // Rangée ICI : ce que le navigateur envoie s'écrit à la main. Sans rien
      // reçu, on n'invente pas « direct » — la provenance reste inconnue.
      source:
        typeof corps.referent === "string" || typeof corps.campagne === "string"
          ? sourceDeLaVisite({ referent: corps.referent, campagne: corps.campagne, site: new URL(urlPublique()).hostname })
          : null,
    });
  } catch (err) {
    console.error("[telemetrie] étape non enregistrée.", err);
  }

  return new NextResponse(null, { status: 204 });
}
