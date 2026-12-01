import "server-only";

import { boitesExpeditrices, boiteExpeditrice, type BoiteExpeditrice } from "@/lib/mail/depot";

/**
 * Depuis quelle boîte une automatisation écrit.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Les trois actions d'Autopilot qui envoient un message partaient toutes de
 * `support@node-tech.eu` — la boîte de la PLATEFORME. Cela se défendait pour un
 * résumé d'automatisation ; cela ne se défend plus dès qu'il s'agit d'une
 * relance de devis ou de facture.
 *
 * ⚠️  UN CLIENT QUI REÇOIT UNE RELANCE DEPUIS NOTRE DOMAINE, C'EST TROIS
 *     DÉFAUTS D'UN COUP :
 *
 *       • il répond à `support@node-tech.eu`, donc à personne — la réponse
 *         n'arrive jamais chez le commercial qui attend ;
 *       • le message n'apparaît pas dans les « Envoyés » de l'entreprise, qui
 *         n'a donc aucune trace de sa propre relance ;
 *       • un courrier commercial expédié depuis le domaine d'un éditeur de
 *         logiciel que le destinataire ne connaît pas part en indésirable —
 *         SPF et DKIM sont posés pour `node-tech.eu`, pas pour l'entreprise.
 *
 * Toutes les automatisations écrivent donc depuis la messagerie DU CLIENT.
 *
 * ── ⚠️  ET SI PLUSIEURS BOÎTES ? ON DEMANDE, ON NE DEVINE PAS ─────────────
 *
 * Une entreprise a souvent `contact@`, `compta@` et l'adresse personnelle du
 * dirigeant. Choisir « la première » ferait partir les relances de facture
 * depuis l'accueil, et les réponses arriveraient au mauvais endroit — sans
 * qu'aucune erreur ne le signale jamais.
 *
 * Quand le choix est ambigu, cette fonction ÉCHOUE en nommant les adresses
 * possibles. L'écran de création le demande à l'avance ; l'assistant, lui, lit
 * ce message et pose la question à la personne.
 */

export class ExpediteurIntrouvableError extends Error {
  /** Les adresses proposées, quand l'échec vient d'une ambiguïté. */
  readonly choix: { id: string; adresse: string; libelle: string }[];

  constructor(message: string, choix: { id: string; adresse: string; libelle: string }[] = []) {
    super(message);
    this.name = "ExpediteurIntrouvableError";
    this.choix = choix;
  }
}

/**
 * Résout la boîte d'envoi d'une automatisation.
 *
 * @param idBoite Choix enregistré dans les paramètres de la tâche, s'il existe.
 *
 * ⚠️  LES DROITS SONT RELUS ICI, à chaque exécution, avec l'identité du
 *     créateur de la tâche. Une boîte retirée à quelqu'un après la création
 *     doit cesser d'être utilisable — sans quoi une automatisation vieille de
 *     six mois continuerait d'écrire depuis une adresse à laquelle son auteur
 *     n'a plus accès.
 */
export async function boiteDeLaTache(
  tenantId: string,
  userId: string,
  idBoite?: string | null,
): Promise<BoiteExpeditrice> {
  const acces = { userId, isManager: false };
  const disponibles = (await boitesExpeditrices(tenantId, acces)).filter((b) => b.sortant);

  if (disponibles.length === 0) {
    throw new ExpediteurIntrouvableError(
      "Aucune messagerie n'est raccordée à votre entreprise : le message n'a pas été envoyé. " +
        "Raccordez une boîte dans Réglages → Messagerie, puis relancez l'automatisation.",
    );
  }

  const choix = disponibles.map((b) => ({ id: b.id, adresse: b.adresse, libelle: b.libelle }));

  if (idBoite) {
    const voulue = disponibles.find((b) => b.id === idBoite);
    if (!voulue) {
      // ⚠️  On ne retombe PAS sur une autre boîte. Le client a désigné une
      //     adresse ; en substituer une autre en silence ferait partir sa
      //     relance de comptabilité depuis l'accueil.
      throw new ExpediteurIntrouvableError(
        "La boîte d'envoi choisie n'est plus disponible. Modifiez l'automatisation " +
          "pour en désigner une autre.",
        choix,
      );
    }
    const boite = await boiteExpeditrice(tenantId, acces, voulue.id);
    if (!boite) {
      throw new ExpediteurIntrouvableError("La boîte d'envoi est devenue indisponible.", choix);
    }
    return boite;
  }

  if (disponibles.length > 1) {
    throw new ExpediteurIntrouvableError(
      "Plusieurs boîtes peuvent envoyer ce message : " +
        choix.map((c) => `${c.adresse} (${c.libelle})`).join(", ") +
        ". Modifiez l'automatisation pour choisir laquelle.",
      choix,
    );
  }

  const boite = await boiteExpeditrice(tenantId, acces, disponibles[0].id);
  if (!boite) {
    throw new ExpediteurIntrouvableError("La boîte d'envoi est devenue indisponible.", choix);
  }
  return boite;
}

/**
 * Les adresses proposées à la création d'une tâche.
 *
 * Rendue par `/api/autopilot/taches` pour que le formulaire affiche une liste
 * plutôt qu'un champ libre — on ne tape pas une adresse d'expéditeur, on la
 * choisit parmi celles auxquelles on a droit.
 */
export async function boitesProposables(
  tenantId: string,
  userId: string,
): Promise<{ id: string; adresse: string; libelle: string }[]> {
  const boites = await boitesExpeditrices(tenantId, { userId, isManager: false });
  return boites
    .filter((b) => b.sortant)
    .map((b) => ({ id: b.id, adresse: b.adresse, libelle: b.libelle }));
}
