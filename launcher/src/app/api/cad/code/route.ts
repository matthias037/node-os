import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { emettreCode, verifierCode } from "@/lib/auth/verification-email";
import { envoyerCodeNodeCad } from "@/lib/mail/code-node-cad";
import { mailPret } from "@/lib/mail/mailer";
import { inscrire } from "@/lib/newsletter/depot";
import {
  COOKIE_NODE_CAD,
  comptesOuverts,
  jetonApplication,
  ouvrirCompte,
  reglagesDuCompte,
  temoinDuCompte,
} from "@/lib/node-cad/compte";

export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/cad/code — envoie un code à six chiffres pour ouvrir un compte NØDE CAD.
 * PUT  /api/cad/code — vérifie le code ; le navigateur reçoit le témoin du compte,
 *                      ou, avec `application: true`, le logiciel reçoit un jeton
 *                      pour NØDE IA (`lib/node-cad/compte`, `jetonApplication`).
 *
 * ── Ce qui la distingue de `/api/auth/email/code` ───────────────────────────
 *
 * Une adresse déjà cliente de NØDE OS est la BIENVENUE ici : on ne crée pas
 * d'espace, on n'a donc rien à refuser. La route ne dit jamais si l'adresse est
 * connue — elle n'en a pas besoin, et se taire évite d'en faire un annuaire.
 *
 * Mêmes limites que l'inscription (seau `emailCode`, par IP puis par adresse) :
 * un formulaire public qui envoie des e-mails est une arme contre les boîtes
 * des autres s'il n'est pas bridé.
 */
export async function POST(request: NextRequest) {
  const limite = await enforceRateLimit("emailCode", callerIp(request));
  if (limite) return limite;

  if (!comptesOuverts()) {
    console.error("[node-cad] LAUNCHER_ENCRYPTION_KEY absente : aucun compte ne peut être ouvert.");
    return NextResponse.json(
      { error: "ferme", message: "Le téléchargement est momentanément fermé. Réessayez plus tard." },
      { status: 503 },
    );
  }

  const corps = (await request.json().catch(() => ({}))) as { email?: string; application?: boolean };
  const email = corps.email?.trim().toLowerCase() ?? "";
  if (!EMAIL.test(email) || email.length > 255) {
    return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
  }

  const parAdresse = await enforceRateLimit("emailCode", `email:${email}`);
  if (parAdresse) return parAdresse;

  if (!mailPret()) {
    console.error("[node-cad] messagerie non configurée : aucun code ne peut partir.");
    return NextResponse.json(
      { error: "envoi_impossible", message: "Le code n'a pas pu être envoyé. Réessayez plus tard." },
      { status: 503 },
    );
  }

  const { code, expireLe } = await emettreCode(email);
  if (!(await envoyerCodeNodeCad(email, code, corps.application === true ? "application" : "page"))) {
    return NextResponse.json(
      { error: "envoi_impossible", message: "Le code n'a pas pu être envoyé. Réessayez dans un instant." },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, expireLe });
}

const MOTIFS: Record<string, string> = {
  inconnu: "Aucun code n'est en attente pour cette adresse. Demandez-en un nouveau.",
  expire: "Ce code a expiré. Demandez-en un nouveau.",
  trop_essais: "Trop d'essais sur ce code. Demandez-en un nouveau pour repartir de zéro.",
  code_faux: "Code incorrect. Vérifiez les six chiffres reçus par e-mail.",
};

export async function PUT(request: NextRequest) {
  const limite = await enforceRateLimit("emailCode", callerIp(request));
  if (limite) return limite;

  const corps = (await request.json().catch(() => ({}))) as {
    email?: string;
    code?: string;
    nouvelles?: boolean;
    application?: boolean;
  };
  const email = corps.email?.trim().toLowerCase() ?? "";
  const code = corps.code ?? "";
  if (!EMAIL.test(email) || !code) {
    return NextResponse.json({ error: "Adresse ou code manquant." }, { status: 400 });
  }

  const resultat = await verifierCode(email, code);
  if (!resultat.ok) {
    return NextResponse.json({ error: MOTIFS[resultat.motif] ?? "Vérification impossible." }, { status: 400 });
  }

  const application = corps.application === true;
  const temoin = application ? jetonApplication(email, new Date()) : temoinDuCompte(email, new Date());
  if (!temoin) {
    return NextResponse.json({ error: "ferme", message: "Le téléchargement est momentanément fermé." }, { status: 503 });
  }

  await ouvrirCompte(email);
  // La liste de diffusion seulement si la case a été cochée — décochée par défaut.
  if (corps.nouvelles === true) {
    const ip = callerIp(request);
    await inscrire({ email, source: "node-cad", ip: ip === "unknown" ? null : ip });
  }

  // Le logiciel range le jeton dans le trousseau du système ; aucun témoin.
  if (application) return NextResponse.json({ ok: true, jeton: temoin, email });

  const reponse = NextResponse.json({ ok: true });
  reponse.cookies.set(COOKIE_NODE_CAD, temoin, reglagesDuCompte());
  return reponse;
}
