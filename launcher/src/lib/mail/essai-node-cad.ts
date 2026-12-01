import "server-only";

import { envoyerEmail, mailPret, type MessageMail } from "@/lib/mail/mailer";
import { enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";

/**
 * La demande d'essai de NØDE IA, envoyée à l'exploitant (`NODE_OS_ADMIN_EMAILS`).
 *
 * L'essai est accordé À LA MAIN (décision de Matthias, 24/10/2026) : ce message
 * dit qui le demande et la commande qui l'accorde. Rien n'est ouvert tant
 * qu'elle n'a pas été lancée.
 */
function composer(destinataire: string, demandeur: string): MessageMail {
  const commande = `ops/node-cad/accorder-essai.sh ${demandeur}`;
  const contenu = {
    titre: "Demande d'essai de NØDE IA",
    paragraphes: [
      `${demandeur} demande à essayer NØDE IA dans NØDE CAD.`,
      "Pour lui accorder l'essai (14 jours, plafond d'essai), lancez depuis le dépôt :",
    ],
    encadre: commande,
    notes: ["Sans réponse de votre part, rien n'est ouvert.", "La personne voit l'essai dans le logiciel dès qu'il est accordé."],
    raison: "Vous recevez ce message parce que votre adresse figure parmi les exploitants de NØDE OS.",
  };
  return {
    destinataire,
    objet: `NØDE IA — demande d'essai de ${demandeur}`,
    html: enveloppeHtml(contenu),
    texte: enveloppeTexte(contenu, [`${demandeur} demande un essai de NØDE IA.`, "", commande]),
    avecLogo: true,
  };
}

/** Prévient un exploitant. Ne lève jamais ; rend `false` si rien n'est parti. */
export async function envoyerDemandeEssai(destinataire: string, demandeur: string): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ ...composer(destinataire, demandeur), famille: "notifications" });
    return true;
  } catch (err) {
    console.error("[mail] demande d'essai NØDE IA non expédiée.", err);
    return false;
  }
}
