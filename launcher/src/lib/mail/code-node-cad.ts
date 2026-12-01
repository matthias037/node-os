import "server-only";

import { envoyerEmail, mailPret, type MessageMail } from "@/lib/mail/mailer";
import { enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";

/**
 * E-mail portant le code d'un compte NØDE CAD (`/api/cad/code`).
 *
 * Le même code que l'inscription (`lib/auth/verification-email` : six chiffres,
 * quinze minutes, cinq essais), dans l'objet pour la même raison
 * (`lib/mail/code-verification`). Un autre texte, et c'est nécessaire : celui de
 * l'inscription parle de créer un espace, ce qui n'arrive pas ici.
 */
function composer(destinataire: string, code: string, depuis: "page" | "application"): MessageMail {
  const application = depuis === "application";
  const contenu = {
    titre: "Votre code NØDE CAD",
    paragraphes: [
      application
        ? "Saisissez ce code dans NØDE CAD pour connecter le logiciel à votre compte et utiliser NØDE IA :"
        : "Saisissez ce code sur la page de NØDE CAD restée ouverte pour accéder au téléchargement :",
    ],
    encadre: code,
    notes: ["Il est valable quinze minutes.", "Ne le communiquez à personne."],
    raison: application
      ? "Vous recevez ce message parce que cette adresse a été saisie dans NØDE CAD pour se connecter à NØDE IA. Si ce n’est pas vous, ignorez-le : rien n’est ouvert tant que ce code n’a pas été saisi."
      : "Vous recevez ce message parce que cette adresse a été saisie pour télécharger NØDE CAD sur node-os.fr. Si ce n’est pas vous, ignorez-le : rien n’est ouvert tant que ce code n’a pas été saisi.",
  };

  return {
    destinataire,
    objet: `${code} — votre code NØDE CAD`,
    html: enveloppeHtml(contenu),
    texte: enveloppeTexte(contenu, [
      application ? "Saisissez ce code dans NØDE CAD." : "Saisissez ce code sur la page de NØDE CAD restée ouverte.",
      "",
      "Il est valable quinze minutes. Ne le communiquez à personne.",
    ]),
    avecLogo: true,
  };
}

/** Envoie le code NØDE CAD. Ne lève jamais ; rend `false` si rien n'est parti. */
export async function envoyerCodeNodeCad(
  destinataire: string,
  code: string,
  depuis: "page" | "application" = "page",
): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ ...composer(destinataire, code, depuis), famille: "notifications" });
    return true;
  } catch (err) {
    console.error("[mail] code NØDE CAD non expédié.", err);
    return false;
  }
}
