import "server-only";

import { envoyerEmail, mailPret, type MessageMail } from "@/lib/mail/mailer";
import { echapperHtml, enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";

/**
 * E-mail de réinitialisation de mot de passe.
 *
 * ── Ce que ce message dit de plus qu'une invitation ─────────────────────────
 *
 * Il s'adresse à quelqu'un qui n'a peut-être RIEN demandé. La raison affichée
 * en pied n'est donc pas une formule : elle lui apprend qu'une demande a été
 * faite en son nom, et le rassure sur le fait que ne rien faire suffit.
 */

export interface Reinitialisation {
  destinataire: string;
  prenom: string;
  entreprise: string;
  lien: string;
  expireLe: Date;
}

function composer(r: Reinitialisation): MessageMail {
  const heure = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(r.expireLe);
  const entreprise = echapperHtml(r.entreprise);
  const prenom = echapperHtml(r.prenom.split(" ")[0] ?? "");

  const contenu = {
    titre: "Réinitialiser votre mot de passe",
    paragraphes: [
      prenom ? `Bonjour ${prenom},` : "Bonjour,",
      `Une réinitialisation de mot de passe a été demandée pour votre accès à <strong style="color:#1c1917;">${entreprise}</strong>. Choisissez-en un nouveau :`,
    ],
    bouton: { libelle: "Choisir un nouveau mot de passe", href: r.lien },
    notes: [
      `Ce lien expire à ${heure} et ne sert qu’une fois.`,
      `Si le bouton ne fonctionne pas, copiez cette adresse : <span style="word-break:break-all;">${echapperHtml(r.lien)}</span>`,
    ],
    raison:
      "Vous recevez ce message parce qu’une réinitialisation a été demandée pour votre compte NØDE OS. Si ce n’est pas vous, ignorez-le : votre mot de passe actuel reste valable, et ce lien cessera de fonctionner tout seul.",
  };

  return {
    destinataire: r.destinataire,
    objet: "Réinitialiser votre mot de passe NØDE OS",
    html: enveloppeHtml(contenu),
    texte: enveloppeTexte(contenu, [
      prenom ? `Bonjour ${r.prenom.split(" ")[0]},` : "Bonjour,",
      "",
      `Une réinitialisation de mot de passe a été demandée pour votre accès à ${r.entreprise}.`,
      "",
      `Ce lien expire à ${heure} et ne sert qu'une fois.`,
    ]),
    avecLogo: true,
  };
}

/**
 * Envoie le message. Ne lève jamais.
 *
 * ⚠️  Le retour ne doit PAS remonter jusqu'au client. Répondre « e-mail non
 *     envoyé » à qui saisit une adresse inconnue en ferait un oracle
 *     d'existence de compte, exactement ce que la réponse indifférenciée de
 *     `/api/auth/password/forgot` cherche à éviter.
 */
export async function envoyerReinitialisation(r: Reinitialisation): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ ...composer(r), famille: "notifications" });
    return true;
  } catch (err) {
    // Sans le destinataire : les journaux de la plateforme sont lisibles par
    // l'exploitant de tous les tenants, et une adresse est une donnée
    // personnelle.
    console.error("[mail] réinitialisation non expédiée.", err);
    return false;
  }
}
