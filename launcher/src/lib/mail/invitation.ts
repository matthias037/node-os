import "server-only";

import { envoyerEmail, mailPret, type MessageMail } from "@/lib/mail/mailer";
import { echapperHtml, enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";

/**
 * E-mail d'invitation à rejoindre un espace NØDE OS.
 *
 * La mise en forme vit dans `gabarit.ts` — en-tête, logo, pied légal. Ici, il
 * ne reste que ce qui distingue CE message des autres : ce qu'il annonce, et
 * pourquoi son destinataire le reçoit.
 *
 * ⚠️  Le lien porte le JETON. Il ne doit donc apparaître QUE dans le corps du
 *     message, jamais dans l'objet — qui voyage dans les journaux des serveurs
 *     relais et s'affiche sur les écrans verrouillés.
 */

function formaterEcheance(expiresAt: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(expiresAt);
}

export interface Invitation {
  destinataire: string;
  /** Raison sociale de l'entreprise qui invite. */
  entreprise: string;
  /** Nom de la personne qui invite. Facultatif : l'onboarding n'en a pas. */
  invitePar?: string | null;
  lien: string;
  expiresAt: Date;
}

function composer(invitation: Invitation): MessageMail {
  const entreprise = echapperHtml(invitation.entreprise);
  const par = invitation.invitePar ? echapperHtml(invitation.invitePar) : null;
  const echeance = formaterEcheance(invitation.expiresAt);

  const intro = par
    ? `<strong style="color:#1c1917;">${par}</strong> vous invite à rejoindre l’espace <strong style="color:#1c1917;">${entreprise}</strong> sur NØDE OS.`
    : `Vous êtes invité à rejoindre l’espace <strong style="color:#1c1917;">${entreprise}</strong> sur NØDE OS.`;

  const introTexte = par
    ? `${invitation.invitePar} vous invite à rejoindre l'espace ${invitation.entreprise} sur NØDE OS.`
    : `Vous êtes invité à rejoindre l'espace ${invitation.entreprise} sur NØDE OS.`;

  const contenu = {
    titre: `Rejoignez ${invitation.entreprise} sur NØDE OS`,
    paragraphes: [
      intro,
      "Créez votre mot de passe pour accéder à vos outils métier : la première connexion prend moins d’une minute.",
    ],
    bouton: { libelle: "Rejoindre l’espace", href: invitation.lien },
    notes: [
      `Cette invitation expire le ${echeance} et ne sert qu’une fois.`,
      `Si le bouton ne fonctionne pas, copiez cette adresse : <span style="word-break:break-all;">${echapperHtml(invitation.lien)}</span>`,
    ],
    raison:
      "Vous recevez ce message parce qu’une personne de cette entreprise vous a invité à rejoindre son espace NØDE OS. Si vous ne vous y attendiez pas, ignorez-le : sans action de votre part, le lien devient inutilisable à sa date d’expiration.",
  };

  return {
    destinataire: invitation.destinataire,
    objet: `Rejoignez ${invitation.entreprise} sur NØDE OS`,
    html: enveloppeHtml(contenu),
    texte: enveloppeTexte(contenu, [
      introTexte,
      "",
      "Créez votre mot de passe pour accéder à vos outils métier :",
      "",
      `Cette invitation expire le ${echeance} et ne sert qu'une fois.`,
    ]),
    avecLogo: true,
  };
}

/**
 * Envoie l'invitation, et dit si elle est partie.
 *
 * Ne lève JAMAIS. Une invitation existe déjà en base quand on arrive ici : la
 * faire échouer parce que le serveur d'e-mail est indisponible perdrait le
 * siège réservé et le jeton. L'appelant affiche le lien à copier quand le
 * retour est `false`.
 */
export async function envoyerInvitation(invitation: Invitation): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ ...composer(invitation), famille: "notifications" });
    return true;
  } catch (err) {
    // Le destinataire n'est PAS journalisé avec l'erreur : une adresse
    // professionnelle est une donnée personnelle, et les journaux de la
    // plateforme sont lisibles par l'exploitant de tous les tenants.
    console.error("[mail] invitation non expédiée.", err);
    return false;
  }
}
