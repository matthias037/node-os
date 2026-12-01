import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { boitesDEnvoi, etatDesFamilles } from "@/lib/mail/familles";
import { diagnosticMail, envoyerEmail, verifierTransport } from "@/lib/mail/mailer";

export const dynamic = "force-dynamic";

/**
 * GET  /api/admin/mail-test — état de la configuration, sans rien envoyer.
 * POST /api/admin/mail-test — envoie un message d'essai au super-administrateur,
 *                            depuis CHAQUE boîte d'envoi.
 *
 * ── Pourquoi cette route existe ─────────────────────────────────────────────
 *
 * Une boîte d'envoi se règle une fois, à froid, et la première invitation part
 * des semaines plus tard. Entre les deux, rien ne dit si le mot de passe est
 * bon, si le port est le bon, si l'expéditeur est accepté. Sans essai
 * délibéré, la première erreur se paie par une invitation perdue chez un
 * client — c'est-à-dire au pire endroit.
 *
 * ── Trois précautions ───────────────────────────────────────────────────────
 *
 *   • Le destinataire n'est PAS choisi par l'appelant : c'est l'adresse du
 *     super-administrateur connecté. Une route d'envoi dont le destinataire est
 *     un paramètre est un relais ouvert, et elle serait trouvée.
 *   • `requireSuperAdmin` refuse par un 404 : la route n'existe pas pour qui
 *     n'y a pas droit, et n'existe sur aucun sous-domaine d'entreprise.
 *   • Aucun secret n'est renvoyé. Le diagnostic nomme l'hôte et la boîte, jamais
 *     le mot de passe.
 */

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  // `verifierTransport` ouvre une vraie connexion et s'authentifie, sans
  // expédier : c'est ce qui distingue « mot de passe refusé » de « le message
  // part mais n'arrive pas ».
  const [config, connexion] = await Promise.all([
    Promise.resolve(diagnosticMail()),
    verifierTransport(),
  ]);

  // Les familles : d'où part chaque sorte de message automatique. Des
  // adresses d'envoi de la plateforme, jamais un secret.
  return NextResponse.json({ configuration: config, connexion, familles: etatDesFamilles(process.env) });
}

export async function POST() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  const config = diagnosticMail();
  if (!config.ok) {
    return NextResponse.json(
      { error: "mail_non_configure", message: config.detail },
      { status: 409 },
    );
  }

  // ── Un essai PAR BOÎTE ────────────────────────────────────────────────────
  //
  // ⚠️  Chaque famille de messages peut avoir sa boîte, et chacune a son mot
  //     de passe et sa réputation : un essai parti de la seule boîte par
  //     défaut ne dirait rien des reçus ni de la lettre d'information. Les
  //     envois se suivent, et un refus n'arrête pas les autres — on veut
  //     savoir LESQUELLES passent.
  const destinataire = guard.admin.email;
  const boites = boitesDEnvoi(process.env);
  const essais: { adresse: string; ok: boolean; detail?: string }[] = [];
  for (const boite of boites) {
    try {
      await envoyerEmail({
        famille: boite.famille,
        destinataire,
        objet: `NØDE OS — essai d'envoi (${boite.adresse})`,
        html:
          `<p>Cet essai confirme que la boîte <strong>${boite.adresse}</strong> de la plateforme fonctionne.</p>` +
          "<p>Les messages automatiques de sa famille partiront de cette adresse.</p>",
        texte:
          `Cet essai confirme que la boîte ${boite.adresse} de la plateforme fonctionne.\n\n` +
          "Les messages automatiques de sa famille partiront de cette adresse.",
      });
      essais.push({ adresse: boite.adresse, ok: true });
    } catch (err) {
      // Le message du serveur SMTP est RENDU tel quel : « 535 Authentication
      // failed » et « 550 sender rejected » appellent deux corrections
      // différentes, et les confondre coûte une heure.
      essais.push({ adresse: boite.adresse, ok: false, detail: err instanceof Error ? err.message : "Envoi refusé." });
    }
  }

  const refuses = essais.filter((e) => !e.ok);
  if (refuses.length > 0) {
    return NextResponse.json(
      {
        error: "envoi_refuse",
        message: refuses.map((e) => `${e.adresse} : ${e.detail}`).join(" — "),
        essais,
      },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, destinataire, essais });
}
