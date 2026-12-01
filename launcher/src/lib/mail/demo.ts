import "server-only";

import { envoyerEmail, mailPret } from "@/lib/mail/mailer";
import { adresseDeReponse, adresseNue } from "@/lib/mail/familles";
import { echapperHtml, enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";
import { creneauEnClair, reponsesEnLignes, type DemandeDemo } from "@/lib/demo/demande";

/**
 * Les deux e-mails d'une demande de démo (16/10/2026).
 *
 *   • à l'éditeur : toutes les réponses et le lien vers la piste — de quoi
 *     rappeler sans rouvrir le CRM ;
 *   • au demandeur : la demande est arrivée, voici les créneaux qu'il a
 *     choisis, une confirmation suit.
 *
 * Ils partent de la boîte des NOTIFICATIONS ; une réponse du demandeur va à
 * l'adresse de réponse de la plateforme (`MAIL_REPLY_TO`), lue par l'éditeur.
 * L'e-mail à l'éditeur va à cette même adresse : c'est la seule du serveur
 * qu'on sait lue par quelqu'un.
 *
 * Aucun des deux ne lève : la demande est déjà enregistrée, un e-mail qui ne
 * part pas se constate dans `demandes_demo` (`prevenu_le`, `confirme_le`).
 */

/** Rend vrai si l'e-mail est parti. */
async function envoyer(destinataire: string, objet: string, html: string, texte: string): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ famille: "notifications", destinataire, objet, html, texte, avecLogo: true });
    return true;
  } catch (err) {
    console.error("[demo] e-mail non parti :", err instanceof Error ? err.message : err);
    return false;
  }
}

/** L'adresse de l'éditeur : celle où vont les réponses des clients. */
export function adresseDeLEditeur(env: NodeJS.ProcessEnv = process.env): string | null {
  const reponse = adresseDeReponse(env);
  return reponse ? adresseNue(reponse) : null;
}

export async function prevenirLEditeur(
  d: DemandeDemo,
  piste: { lien: string } | null,
  erreurCrm: string | null,
): Promise<boolean> {
  const destinataire = adresseDeLEditeur();
  if (!destinataire) {
    console.error("[demo] MAIL_REPLY_TO absent : personne à prévenir de la demande de démo.");
    return false;
  }
  const lignes = reponsesEnLignes(d);
  const contenu = {
    titre: `Demande de démo : ${echapperHtml(d.entreprise)}`,
    paragraphes: lignes.map(([q, r]) => `<strong style="color:#1c1917;">${echapperHtml(q)} :</strong> ${echapperHtml(r)}`),
    ...(piste ? { bouton: { libelle: "Ouvrir la piste", href: piste.lien } } : {}),
    notes: piste
      ? ["La piste est dans votre CRM, avec ces réponses en note et une relance « Confirmer la démo »."]
      : [`La piste n'a pas pu être créée dans votre CRM${erreurCrm ? ` (${echapperHtml(erreurCrm)})` : ""} : la demande est gardée, à reprendre à la main.`],
    raison: "Vous recevez ce message parce qu'un visiteur de node-os.fr a demandé une démonstration.",
  };
  return envoyer(
    destinataire,
    `Demande de démo : ${d.entreprise}`,
    enveloppeHtml(contenu),
    enveloppeTexte(contenu, lignes.map(([q, r]) => `${q} : ${r}`)),
  );
}

export async function confirmerAuDemandeur(d: DemandeDemo): Promise<boolean> {
  const creneaux = d.creneaux.map(creneauEnClair);
  const contenu = {
    titre: "Votre demande de démonstration est bien arrivée",
    paragraphes: [
      `Bonjour ${echapperHtml(d.prenom)},`,
      `Merci pour votre intérêt pour NØDE OS. Vous avez proposé ${creneaux.length > 1 ? "ces créneaux" : "ce créneau"} :`,
      ...creneaux.map((c) => `• ${echapperHtml(c)}`),
      "Je vous confirme l'horaire exact par téléphone ou par e-mail sous un jour ouvré. La démonstration dure une trentaine de minutes, en visio.",
    ],
    notes: ["Une question d'ici là ? Répondez simplement à ce message."],
    raison: "Vous recevez ce message parce que vous avez demandé une démonstration sur node-os.fr.",
  };
  return envoyer(
    d.email,
    "Votre demande de démonstration NØDE OS",
    enveloppeHtml(contenu),
    enveloppeTexte(contenu, [
      `Bonjour ${d.prenom},`,
      "",
      "Votre demande de démonstration est bien arrivée. Créneaux proposés :",
      ...creneaux.map((c) => `- ${c}`),
      "",
      "Je vous confirme l'horaire exact sous un jour ouvré.",
    ]),
  );
}
