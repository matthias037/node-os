/**
 * Depuis quelle boîte part un message — décidé AVANT de le montrer.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE N'EST PLUS DÉCIDÉ À L'ENVOI SEULEMENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'adresse d'envoi était rapprochée des boîtes de la personne au moment
 * d'expédier — c'est-à-dire APRÈS qu'elle avait lu la carte et donné son accord.
 * Trois défauts en sortaient, tous vus au banc du 04/10/2026 :
 *
 *   • un modèle INVENTE l'expéditeur (« contact@atelier-durand.fr »,
 *     « marie.durand@… », quatre passages sur quatre pour l'un d'eux). La carte
 *     affichait « Depuis » une adresse qui n'existe pas, la personne accordait,
 *     et l'envoi échouait : un accord donné pour rien, puis une seconde carte ;
 *   • avec PLUSIEURS boîtes et aucune de nommée, même parcours : on accordait
 *     d'abord, on apprenait ensuite qu'il fallait choisir ;
 *   • avec UNE seule boîte, la carte ne disait pas d'où le message partait.
 *
 * La boîte est donc résolue avant la carte (`Outil.preparer`), et la carte
 * montre toujours l'adresse RÉELLE d'envoi. L'envoi refait le même choix — c'est
 * lui qui fait foi, la préparation n'est qu'une politesse faite à la personne.
 *
 * ⚠️  PUR : la liste des boîtes en entrée, le choix en sortie. Qui a droit à
 *     quelle boîte se décide ailleurs (`lib/mail/depot`), avec les droits de la
 *     personne.
 */

export interface BoiteDEnvoi {
  adresse: string;
  libelle: string;
}

export type ChoixDeBoite<B extends BoiteDEnvoi> =
  | { boite: B }
  /** Ce qui empêche d'envoyer, dit au modèle. `definitif` : insister ne sert à rien. */
  | { refus: string; definitif?: boolean };

/**
 * La boîte d'où partira le message, ou ce qui empêche de le dire.
 *
 * @param demande  Ce que le modèle a écrit dans « expediteur » — peut être vide.
 * @param o.connue Dit si une adresse a été écrite par la personne ou lue quelque
 *                 part. Absent : contrôle strict, celui de l'envoi.
 *
 * ── Une adresse INVENTÉE, et une seule boîte possible ───────────────────────
 *
 * ⚠️  C'est le seul cas où la valeur du modèle est écartée sans lui être
 *     rendue. La personne n'a qu'une boîte : il n'y a rien à choisir, et
 *     l'adresse inventée ne désignait personne. Lui renvoyer l'erreur coûterait
 *     un tour — donc un crédit et quelques secondes — pour arriver au même
 *     message, parti de la même boîte.
 *
 *     Ce n'est PAS « prendre la plus proche » : si la personne a NOMMÉ cette
 *     adresse (« envoie depuis compta@… »), ou si elle a plusieurs boîtes, rien
 *     n'est deviné — le refus dit lesquelles sont possibles.
 */
export function choisirLaBoite<B extends BoiteDEnvoi>(
  demande: unknown,
  boites: readonly B[],
  o: { connue?: (adresse: string) => boolean } = {},
): ChoixDeBoite<B> {
  if (boites.length === 0) {
    return {
      refus:
        "Aucune boîte d'envoi n'est raccordée à votre compte : le message n'a pas été envoyé. " +
        "Raccordez une messagerie dans Réglages pour que l'atelier puisse écrire en votre nom.",
      definitif: true,
    };
  }

  const voulue = String(demande ?? "").trim();
  const liste = boites.map((b) => `${b.adresse} (${b.libelle})`).join(", ");

  if (voulue) {
    const trouvee = boites.find((b) => b.adresse.toLowerCase() === voulue.toLowerCase());
    if (trouvee) return { boite: trouvee };

    const inventee = o.connue !== undefined && !o.connue(voulue);
    if (inventee && boites.length === 1) return { boite: boites[0] };

    return {
      refus:
        `« ${voulue} » n'est pas une adresse depuis laquelle vous pouvez écrire. Adresses possibles : ${liste}.` +
        (boites.length > 1 ? " Demandez à l'utilisateur laquelle utiliser : ne choisissez pas pour lui." : ""),
    };
  }

  if (boites.length === 1) return { boite: boites[0] };

  // ⚠️  On ne prend PAS « sa propre boîte d'abord » : c'est précisément la
  //     supposition qui envoyait des relances de facture depuis une adresse
  //     personnelle.
  return {
    refus:
      `Plusieurs adresses peuvent envoyer ce message : ${liste}. Demandez à l'utilisateur laquelle utiliser, ` +
      "puis reprenez en renseignant « expediteur ».",
  };
}
