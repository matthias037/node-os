/**
 * Le lien WhatsApp de l'éditeur, construit depuis son numéro.
 *
 * ── Pourquoi WhatsApp et non `tel:` ─────────────────────────────────────────
 *
 * Sur un ordinateur, `tel:` ne fait rien — ou ouvre un logiciel que personne
 * n'a configuré. Un lien `wa.me` ouvre une conversation, sur téléphone comme
 * sur ordinateur, avec le numéro déjà composé : c'est le geste le plus court
 * entre un prospect et une réponse. Le numéro reste affiché en clair à côté,
 * pour qui préfère appeler.
 *
 * ── Le format qu'exige WhatsApp ─────────────────────────────────────────────
 *
 * `https://wa.me/<indicatif><numéro>` : chiffres seulement, indicatif compris,
 * sans `+`, sans zéro initial, sans espace. Un numéro français saisi
 * « 06 38 … » devient « 336 38 … ».
 */

/** Message pré-rempli : le prospect n'a qu'à envoyer, et l'éditeur sait d'où il vient. */
const MESSAGE_PAR_DEFAUT = "Bonjour, je vous écris depuis node-os.fr.";

export function lienWhatsApp(
  telephone: string | null | undefined,
  message: string = MESSAGE_PAR_DEFAUT,
): string | null {
  const brut = (telephone ?? "").trim();
  if (!brut) return null;

  let chiffres = brut.replace(/[^\d+]/g, "");
  if (chiffres.startsWith("+")) chiffres = chiffres.slice(1);
  else if (chiffres.startsWith("00")) chiffres = chiffres.slice(2);
  // Un numéro national français : le zéro initial cède la place à l'indicatif.
  else if (chiffres.startsWith("0")) chiffres = `33${chiffres.slice(1)}`;

  // Trop court pour être un numéro : on ne fabrique pas un lien mort.
  if (chiffres.length < 8) return null;

  const url = new URL(`https://wa.me/${chiffres}`);
  if (message) url.searchParams.set("text", message);
  return url.toString();
}

/**
 * Le lien WhatsApp d'un contact — ou rien, si aucun de ses numéros ne peut y répondre.
 *
 * ── Pourquoi un fixe ne donne pas de bouton ─────────────────────────────────
 *
 * WhatsApp vit sur les téléphones portables. Proposer le bouton sur un « 01 … »
 * ouvrirait une page « ce numéro n'est pas sur WhatsApp » : un bouton qui mène
 * à un refus, ce que les écrans de NØDE OS s'interdisent. Un numéro français
 * n'est donc retenu que s'il commence par 06 ou 07 ; un numéro étranger l'est
 * toujours, faute de pouvoir en juger.
 *
 * Aucun message pré-rempli : c'est la personne qui écrit, et qui envoie.
 *
 * @param numeros Les numéros de la fiche, dans l'ordre de préférence (le portable d'abord).
 */
export function lienWhatsAppDuContact(numeros: ReadonlyArray<string | null | undefined>): string | null {
  for (const numero of numeros) {
    const lien = lienWhatsApp(numero, "");
    if (!lien) continue;
    const chiffres = new URL(lien).pathname.slice(1);
    if (chiffres.startsWith("33") && !/^33[67]\d{8}$/.test(chiffres)) continue;
    return lien;
  }
  return null;
}
