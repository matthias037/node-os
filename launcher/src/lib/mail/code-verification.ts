import "server-only";

import { envoyerEmail, mailPret, type MessageMail } from "@/lib/mail/mailer";
import { enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";

/**
 * E-mail portant le code de vérification d'adresse.
 *
 * ── Le code est dans l'OBJET, et c'est délibéré ─────────────────────────────
 *
 * Contrairement aux jetons de réinitialisation et d'invitation, que l'objet ne
 * doit jamais porter, ce code a vocation à être lu SANS ouvrir le message : la
 * notification suffit, et c'est ce qui évite un aller-retour entre deux
 * applications au milieu d'un formulaire.
 *
 * Le risque est mesuré et il est faible : le code ne vaut rien seul. Il ne
 * prouve l'adresse que combiné à une inscription en cours, expire en quinze
 * minutes, et meurt après cinq essais.
 */

function composer(destinataire: string, code: string): MessageMail {
  // Le code est engendré par nous, en chiffres uniquement : rien à échapper,
  // et l'échapper masquerait une éventuelle dérive du générateur.
  const contenu = {
    titre: "Votre code de vérification",
    paragraphes: [
      "Saisissez ce code dans la page d’inscription restée ouverte pour confirmer votre adresse :",
    ],
    encadre: code,
    notes: [
      "Il est valable quinze minutes.",
      "Ne le communiquez à personne : il donne accès à la création de votre espace.",
    ],
    raison:
      "Vous recevez ce message parce que cette adresse a été saisie lors de la création d’un espace NØDE OS. Si ce n’est pas vous, ignorez-le : aucun compte n’est créé tant que ce code n’a pas été saisi.",
  };

  return {
    destinataire,
    objet: `${code} — votre code de vérification NØDE OS`,
    html: enveloppeHtml(contenu),
    texte: enveloppeTexte(contenu, [
      "Saisissez ce code dans la page d'inscription restée ouverte pour confirmer votre adresse.",
      "",
      "Il est valable quinze minutes. Ne le communiquez à personne.",
    ]),
    avecLogo: true,
  };
}

/** Envoie le code. Ne lève jamais ; rend `false` si rien n'est parti. */
export async function envoyerCodeVerification(
  destinataire: string,
  code: string,
): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    await envoyerEmail({ ...composer(destinataire, code), famille: "notifications" });
    return true;
  } catch (err) {
    console.error("[mail] code de vérification non expédié.", err);
    return false;
  }
}
