/**
 * Ce que l'utilisateur lit quand une connexion par fournisseur échoue.
 *
 * ── Le défaut que ce module referme ─────────────────────────────────────────
 *
 * Le retour de Google redirige vers `/login?erreur=<motif>` — et **rien
 * n'affichait ce paramètre**. La personne cliquait sur « Continuer avec
 * Google », choisissait son compte, revenait sur la page de connexion
 * inchangée, et concluait que le bouton ne faisait rien. Constaté par le
 * client le 7 septembre 2026, sur une chaîne technique pourtant intacte.
 *
 * ── ⚠️  CE QU'UN MESSAGE NE DOIT PAS RÉVÉLER ───────────────────────────────
 *
 * « Cette adresse n'a pas d'espace » permettrait d'éprouver des adresses une
 * par une pour savoir qui est client. Le message de `compte_inconnu` dit donc
 * quoi FAIRE — créer un espace, ou se connecter autrement — sans confirmer
 * l'existence ou l'absence d'un compte.
 *
 * Les autres motifs ne portent aucune information sur autrui : ils peuvent être
 * explicites, et ils doivent l'être — un message vague sur une panne technique
 * envoie la personne au support pour rien.
 */

const MESSAGES: Record<string, string> = {
  // ⚠️  LA CAUSE LA PLUS FRÉQUENTE EST UN COMPTE VOISIN, pas une absence
  //     d'espace : deux adresses Google se ressemblent, on choisit la mauvaise
  //     dans le sélecteur de comptes. Le message d'origine parlait de créer un
  //     espace à quelqu'un qui en avait déjà un — il l'envoyait dans le mur.
  //
  //     Nommer l'adresse choisie serait plus clair encore, mais elle vient du
  //     fournisseur et non de nous : l'afficher sur une page publique
  //     permettrait de faire dire à l'écran « telle adresse n'a pas d'espace ».
  //     On dit donc QUOI VÉRIFIER, sans rien confirmer.
  compte_inconnu:
    "Aucun espace NØDE OS n'est rattaché à l'adresse de ce compte. Vérifiez que vous avez choisi le bon compte — celui dont l'adresse e-mail est exactement celle de votre espace. Sinon, connectez-vous avec votre adresse et votre mot de passe, ou créez votre espace ci-dessous.",
  session_impossible:
    "Votre compte a bien été reconnu, mais votre espace n'a pas pu être ouvert. Réessayez dans un instant ; si cela persiste, écrivez-nous — c'est de notre côté.",
  google_email_non_verifie:
    "Google n'a pas confirmé que cette adresse vous appartient. Vérifiez-la depuis votre compte Google, puis réessayez.",
  google_etat_invalide:
    "La connexion a expiré avant d'aboutir. Cliquez à nouveau sur le bouton : cela prend moins d'une minute.",
  google_reponse_invalide:
    "La réponse du fournisseur était incomplète. Réessayez ; si cela persiste, connectez-vous avec votre mot de passe.",
  google_echange_impossible:
    "Nous n'avons pas pu terminer l'échange avec Google. Réessayez dans un instant.",
  google_indisponible:
    "La connexion par compte Google n'est pas disponible pour le moment. Utilisez votre adresse e-mail et votre mot de passe.",
  microsoft_email_non_verifie:
    "Microsoft n'a pas confirmé que cette adresse vous appartient. Utilisez un compte professionnel, ou connectez-vous avec votre mot de passe.",
  microsoft_compte_personnel:
    "Les comptes Microsoft personnels ne sont pas acceptés : utilisez le compte professionnel de votre entreprise.",
  microsoft_etat_invalide:
    "La connexion a expiré avant d'aboutir. Cliquez à nouveau sur le bouton.",
  microsoft_echange_impossible:
    "Nous n'avons pas pu terminer l'échange avec Microsoft. Réessayez dans un instant.",
  microsoft_indisponible:
    "La connexion par compte Microsoft n'est pas disponible pour le moment. Utilisez votre adresse e-mail et votre mot de passe.",
  sso_expire:
    "Ce lien de connexion a déjà servi ou a expiré. Recommencez depuis la page de connexion.",
};

/**
 * Le message correspondant à un motif, ou `null`.
 *
 * `null` plutôt qu'un texte par défaut : un motif inconnu vient d'une URL
 * bricolée à la main. Afficher « une erreur est survenue » pour n'importe quel
 * paramètre laisserait écrire n'importe quoi dans la barre d'adresse et le voir
 * apparaître comme un message du produit.
 */
export function messageSso(motif: string | undefined | null): string | null {
  if (!motif) return null;
  return MESSAGES[motif] ?? null;
}
