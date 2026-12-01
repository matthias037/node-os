import "server-only";

import { envoyerEmail, type MessageMail } from "@/lib/mail/mailer";
import { echapperHtml, enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";

/**
 * La lettre d'information.
 *
 * ── Ce qui la distingue des autres e-mails du produit ───────────────────────
 *
 * Tous les autres sont TRANSACTIONNELS : ils répondent à un geste précis de leur
 * destinataire — une invitation acceptée, un mot de passe oublié, un paiement.
 * Celui-ci est de la PROSPECTION, et le droit ne les traite pas pareil.
 *
 * Trois conséquences, toutes visibles dans le code ci-dessous :
 *
 *   1. UN LIEN DE DÉSINSCRIPTION dans chaque message, en clair, sans compte ni
 *      mot de passe. Ce n'est pas une politesse : le retrait du consentement
 *      doit être aussi simple que son recueil.
 *
 *   2. UN EN-TÊTE `List-Unsubscribe`, que Gmail et Outlook transforment en
 *      bouton « Se désabonner » à côté de l'expéditeur. Sans lui, la seule
 *      façon de ne plus recevoir est le bouton « Spam » — qui abîme la
 *      délivrabilité de TOUS nos messages, y compris les réinitialisations de
 *      mot de passe de nos clients.
 *
 *   3. LE TEXTE SAISI PAR L'EXPLOITANT EST ÉCHAPPÉ. C'est nous qui écrivons,
 *      donc la tentation est de faire confiance. Mais un `<` mal placé dans un
 *      paragraphe casserait silencieusement la mise en page du message chez tous
 *      les destinataires, et personne ne le verrait avant l'envoi.
 */

export interface Lettre {
  /** Objet du message. */
  objet: string;
  /** Titre affiché en tête, sous le logo. */
  titre: string;
  /** Paragraphes en TEXTE BRUT. Échappés ici, jamais avant. */
  paragraphes: string[];
  /** Bouton d'action, facultatif. */
  bouton?: { libelle: string; href: string };
}

/**
 * Adresse de désinscription — celle de la ROUTE, pas de la page.
 *
 * ⚠️  C'est la même adresse qui sert au lien humain et à l'en-tête
 *     `List-Unsubscribe`, et elle doit donc accepter un POST : Gmail y envoie
 *     un « one-click » sans ouvrir de navigateur. Pointer vers la page ferait
 *     répondre 405 à ce POST, et le bouton natif échouerait en silence — ne
 *     laissant au destinataire que « Signaler comme spam ».
 *
 *     La route redirige un GET vers la page humaine, qui demande confirmation.
 */
function lienDesinscription(jeton: string): string {
  const base = (process.env.NODE_OS_PUBLIC_URL ?? "").replace(/\/+$/, "");
  return `${base}/api/newsletter/desinscription?jeton=${encodeURIComponent(jeton)}`;
}

/**
 * Compose le message pour UN destinataire.
 *
 * Le lien de désinscription est propre à chacun : c'est le jeton qui identifie
 * l'inscription à retirer. Un lien commun obligerait à ressaisir son adresse,
 * donc à retaper ce qu'on veut justement ne plus donner.
 */
export function composerLettre(lettre: Lettre, jeton: string): Omit<MessageMail, "destinataire"> {
  const lien = lienDesinscription(jeton);

  const contenu = {
    titre: lettre.titre,
    paragraphes: lettre.paragraphes.map((p) => echapperHtml(p)),
    bouton: lettre.bouton,
    raison:
      `Vous recevez cette lettre parce que vous vous êtes inscrit à nos actualités. ` +
      `Pour ne plus la recevoir : <a href="${echapperHtml(lien)}" style="color:#57534e;">se désinscrire en un clic</a>.`,
  };

  return {
    objet: lettre.objet,
    html: enveloppeHtml(contenu),
    texte: enveloppeTexte(contenu, [
      ...lettre.paragraphes,
      "",
      `Se désinscrire : ${lien}`,
    ]),
    avecLogo: true,
    // ⚠️  `List-Unsubscribe-Post` accompagne obligatoirement l'en-tête : sans
    //     lui, Gmail n'affiche pas le bouton natif. Les deux vont ensemble, et
    //     c'est la paire que les fournisseurs exigent depuis 2024 pour tout
    //     envoi en volume.
    enTetes: {
      "List-Unsubscribe": `<${lien}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/** Expédie à un destinataire. Lève : l'appelant consigne l'échec par abonné. */
export async function envoyerLettre(
  lettre: Lettre,
  destinataire: string,
  jeton: string,
): Promise<void> {
  await envoyerEmail({ ...composerLettre(lettre, jeton), destinataire, famille: "nouveautes" });
}
