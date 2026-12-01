import { NextResponse, type NextRequest } from "next/server";
import { inscriptionFermee, REPONSE_INSCRIPTION_FERMEE } from "@/lib/inscription-fermee";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { emettreCode, verifierCode } from "@/lib/auth/verification-email";
import { envoyerCodeVerification } from "@/lib/mail/code-verification";
import { mailPret } from "@/lib/mail/mailer";
import { emailTaken } from "@/lib/tenancy/provisioning";
import { COOKIE_PREUVE, porteurDePreuve, reglagesDuPorteur } from "@/lib/auth/porteur-preuve";
import { noterRefusInscription } from "@/lib/admin/mesure";

export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/auth/email/code — envoie un code de vérification.
 * PUT  /api/auth/email/code — vérifie le code saisi.
 *
 * ── Pourquoi cette route DIT si l'adresse est déjà prise ───────────────────
 *
 * C'est l'inverse du choix fait pour « mot de passe oublié », et la différence
 * n'est pas une inconséquence.
 *
 * Sur la réinitialisation, révéler l'existence d'un compte donne un annuaire de
 * nos clients sans rien apporter à l'utilisateur légitime, qui reçoit son
 * e-mail de toute façon.
 *
 * Ici, l'information sort SEULE au bout du parcours : `/api/auth/register`
 * répond déjà `email_already_used`. La taire à cette étape ferait remplir sept
 * écrans à quelqu'un pour lui opposer un refus à la fin — et le renseignement
 * aurait fuité quand même.
 */
export async function POST(request: NextRequest) {
  // Aucun code n'est envoyé pour une inscription qui n'existe plus (25/11/2026).
  if (inscriptionFermee()) return NextResponse.json(REPONSE_INSCRIPTION_FERMEE, { status: 410 });

  // ── Chaque refus est COMPTÉ, sans l'adresse (11/10/2026) ──────────────────
  //
  // L'écran d'exploitation ne voyait que « n'est pas allé plus loin » : il ne
  // distinguait pas la personne partie d'elle-même de celle à qui l'on venait
  // de répondre « adresse déjà utilisée ». `noterRefusInscription` ne lève
  // jamais et n'écrit qu'un compteur du jour.
  const limite = await enforceRateLimit("emailCode", callerIp(request));
  if (limite) {
    await noterRefusInscription("adresse", "trop_de_demandes", request);
    return limite;
  }

  const corps = (await request.json().catch(() => ({}))) as { email?: string };
  const email = corps.email?.trim().toLowerCase() ?? "";

  if (!EMAIL.test(email)) {
    await noterRefusInscription("adresse", "adresse_invalide", request);
    return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
  }

  // Second seau, par ADRESSE : sans lui, changer d'IP suffirait à inonder la
  // boîte de quelqu'un dont on connaît l'adresse.
  const parAdresse = await enforceRateLimit("emailCode", `email:${email}`);
  if (parAdresse) {
    await noterRefusInscription("adresse", "trop_de_demandes", request);
    return parAdresse;
  }

  if (await emailTaken(email)) {
    await noterRefusInscription("adresse", "adresse_deja_utilisee", request);
    return NextResponse.json(
      {
        error: "email_already_used",
        message:
          "Cette adresse est déjà rattachée à un espace. Connectez-vous, ou utilisez « Mot de passe oublié ».",
      },
      { status: 409 },
    );
  }

  // ── Instance sans messagerie ─────────────────────────────────────────────
  //
  // Aucun code ne peut partir. Bloquer l'inscription rendrait le produit
  // inutilisable sur une instance mal configurée ; on le DIT à l'appelant, et
  // l'écran saute l'étape plutôt que de réclamer un code fantôme.
  if (!mailPret()) {
    return NextResponse.json({ ok: true, verificationActive: false });
  }

  const { code, expireLe } = await emettreCode(email);
  const envoye = await envoyerCodeVerification(email, code);

  if (!envoye) {
    await noterRefusInscription("adresse", "envoi_impossible", request);
    return NextResponse.json(
      {
        error: "envoi_impossible",
        message:
          "Le code n'a pas pu être envoyé. Réessayez dans un instant, ou contactez le support.",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true, verificationActive: true, expireLe });
}

const MOTIFS: Record<string, string> = {
  inconnu: "Aucun code n'est en attente pour cette adresse. Demandez-en un nouveau.",
  expire: "Ce code a expiré. Demandez-en un nouveau.",
  trop_essais:
    "Trop d'essais sur ce code. Demandez-en un nouveau pour repartir de zéro.",
  code_faux: "Code incorrect. Vérifiez les six chiffres reçus par e-mail.",
};

/** Le motif d'un code refusé, tel que l'écran d'exploitation le compte. */
const REFUS_DU_CODE: Record<string, string> = {
  inconnu: "code_inconnu",
  expire: "code_expire",
  trop_essais: "trop_d_essais",
  code_faux: "code_faux",
};

export async function PUT(request: NextRequest) {
  const limite = await enforceRateLimit("emailCode", callerIp(request));
  if (limite) {
    await noterRefusInscription("code", "trop_de_demandes", request);
    return limite;
  }

  const corps = (await request.json().catch(() => ({}))) as {
    email?: string;
    code?: string;
  };
  const email = corps.email?.trim().toLowerCase() ?? "";
  const code = corps.code ?? "";

  if (!EMAIL.test(email) || !code) {
    return NextResponse.json({ error: "Adresse ou code manquant." }, { status: 400 });
  }

  const resultat = await verifierCode(email, code);
  if (resultat.ok) {
    const reponse = NextResponse.json({ ok: true });
    // Le témoin qui attache la preuve à CE navigateur : l'inscription l'exige
    // (`lib/auth/porteur-preuve`). Sans clé de signature, rien n'est posé — et
    // rien n'est exigé.
    const porteur = porteurDePreuve(email, new Date());
    if (porteur) reponse.cookies.set(COOKIE_PREUVE, porteur, reglagesDuPorteur());
    return reponse;
  }

  await noterRefusInscription("code", REFUS_DU_CODE[resultat.motif] ?? "code_faux", request);
  return NextResponse.json(
    { error: MOTIFS[resultat.motif] ?? "Vérification impossible." },
    { status: 400 },
  );
}
