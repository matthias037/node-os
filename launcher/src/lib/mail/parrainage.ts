import "server-only";

import { envoyerEmail, mailPret } from "@/lib/mail/mailer";
import { echapperHtml, enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";
import { adresseDeLEditeur } from "@/lib/mail/demo";
import { candidatureEnLignes, type Candidature } from "@/lib/parrainage/lecture";
import { COMMISSION_POURCENT, COMMISSION_PROJETS_POURCENT } from "@/config/parrainage";

/**
 * Les e-mails de l'affiliation (19/10/2026) : la candidature, à l'éditeur
 * (toutes les réponses), et l'accusé de réception au candidat.
 *
 * Le titre est échappé par le gabarit, les paragraphes et la raison ne le
 * sont pas : c'est ici qu'on échappe ce que le visiteur a saisi.
 *
 * Tous deux partent de la boîte des NOTIFICATIONS, et ne lèvent pas : la
 * candidature est déjà enregistrée.
 */

async function envoyer(destinataire: string, objet: string, html: string, texte: string): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ famille: "notifications", destinataire, objet, html, texte, avecLogo: true });
    return true;
  } catch (err) {
    console.error("[affiliation] e-mail non parti :", err instanceof Error ? err.message : err);
    return false;
  }
}

export async function prevenirDeLaCandidature(d: Candidature, lienAdmin: string): Promise<boolean> {
  const destinataire = adresseDeLEditeur();
  if (!destinataire) {
    console.error("[affiliation] MAIL_REPLY_TO absent : personne à prévenir de la candidature.");
    return false;
  }
  const lignes = candidatureEnLignes(d);
  const contenu = {
    titre: `Candidature d'affilié : ${d.entreprise}`,
    paragraphes: lignes.map(([q, r]) => `<strong style="color:#1c1917;">${echapperHtml(q)} :</strong> ${echapperHtml(r)}`),
    bouton: { libelle: "Voir les candidatures", href: lienAdmin },
    notes: ["Acceptez ou refusez-la depuis la page Affiliation de l'espace d'exploitation."],
    raison: "Vous recevez ce message parce qu'un visiteur de node-os.fr a demandé à devenir affilié.",
  };
  return envoyer(
    destinataire,
    `Candidature d'affilié : ${d.entreprise}`,
    enveloppeHtml(contenu),
    enveloppeTexte(contenu, lignes.map(([q, r]) => `${q} : ${r}`)),
  );
}

export async function confirmerAuCandidat(d: Candidature): Promise<boolean> {
  const contenu = {
    titre: "Votre candidature est bien arrivée",
    paragraphes: [
      `Bonjour ${echapperHtml(d.prenom)},`,
      `Merci pour votre intérêt pour le programme d'affiliation de NØDE OS : ${COMMISSION_POURCENT} % à vie de ce que paient les entreprises que vous nous présentez, et ${COMMISSION_PROJETS_POURCENT} % de leurs projets de mise en place ou de développement sur mesure.`,
      "Je lis chaque candidature moi-même et je vous rappelle sous quelques jours ouvrés, pour un échange de vingt minutes.",
    ],
    notes: ["Une question d'ici là ? Répondez simplement à ce message."],
    raison: "Vous recevez ce message parce que vous avez demandé à devenir affilié sur node-os.fr.",
  };
  return envoyer(
    d.email,
    "Votre candidature d'affilié NØDE OS",
    enveloppeHtml(contenu),
    enveloppeTexte(contenu, [
      `Bonjour ${d.prenom},`,
      "",
      "Votre candidature au programme d'affiliation de NØDE OS est bien arrivée.",
      "Je vous rappelle sous quelques jours ouvrés.",
    ]),
  );
}
