/**
 * Les champs de fusion : `{{prenom}}` devient « Claire ».
 *
 * Volontairement minuscule — pas de conditions, pas de boucles, pas de
 * formatage. Un message commercial de quelques lignes n'en a pas besoin, et un
 * langage de gabarit serait une surface d'erreur de plus pour le client.
 * Un champ inconnu ou vide disparaît : « Bonjour , » vaut mieux qu'un
 * « {{prenom}} » nu dans la boîte d'un prospect.
 *
 * Sans `server-only` ni import : testé tel quel, et utilisé par l'aperçu à
 * l'écran.
 */

const MOTIF = /\{\{\s*([a-zA-Z_]+)\s*\}\}/g;

export function rendre(texte: string, donnees: Record<string, string>): string {
  return texte
    .replace(MOTIF, (_, cle: string) => donnees[cle.toLowerCase()] ?? "")
    // Un prénom vide laisse « Bonjour , » : on retire l'espace avant la virgule.
    .replace(/ ,/g, ",")
    .replace(/[ \t]{2,}/g, " ");
}

/** Les champs qu'un texte utilise, sans doublon. */
export function champsUtilises(texte: string): string[] {
  const vus = new Set<string>();
  for (const m of texte.matchAll(MOTIF)) vus.add(m[1].toLowerCase());
  return [...vus];
}

/** Les champs utilisés qui n'existent pas pour cette audience. */
export function champsInconnus(texte: string, connus: string[]): string[] {
  return champsUtilises(texte).filter((c) => !connus.includes(c));
}

/**
 * Le pied que porte chaque message envoyé.
 *
 * ⚠️  OBLIGATOIRE, et composé ICI plutôt que laissé au client : en prospection
 *     professionnelle sans consentement préalable, le message doit dire qui
 *     écrit et permettre de s'opposer. Un client qui pourrait le retirer le
 *     retirerait un jour, et c'est son domaine qui finirait en indésirable.
 */
export function piedDeMessage(params: { entreprise: string; adresse: string; lien: string }): string {
  return [
    "",
    "—",
    `Vous recevez ce message de la part de ${params.entreprise} (${params.adresse}), avec qui vous êtes en relation professionnelle.`,
    `Pour ne plus recevoir de messages de notre part : ${params.lien}`,
  ].join("\n");
}

/** Des données d'exemple, pour l'aperçu et le message de test. */
export function donneesExemple(champs: string[]): Record<string, string> {
  const base: Record<string, string> = {
    prenom: "Claire",
    nom: "Martin",
    entreprise: "Atelier du Pont",
    email: "claire.martin@exemple.fr",
    client: "Atelier du Pont",
    devis_numero: "SAL-QTN-2026-00014",
    devis_montant: "2 223,00 €",
    devis_date: "14 août 2026",
    derniere_commande: "3 mars 2026",
    affaire_etat: "Proposition",
  };
  const sortie: Record<string, string> = {};
  for (const c of champs) sortie[c] = base[c] ?? "";
  return sortie;
}
