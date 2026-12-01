import "server-only";

import { expedier } from "@/lib/mail/envoi";
import { boiteDeLaTache } from "@/lib/autopilot/expediteur";
import {
  enregistrerAction,
  type ActionHandler,
  type ContexteExecution,
  type ResultatAction,
  type ApercuMessage,
} from "@/lib/autopilot/registre";

/**
 * « Envoyer un résumé » — le premier handler, et le banc d'essai du mécanisme.
 *
 * ── Pourquoi celui-ci d'abord ──────────────────────────────────────────────
 *
 * Il valide toute la chaîne — planification, identité, idempotence, crédits,
 * journal — sans dépendre d'aucune intégration métier. Et il expose franchement
 * le cas difficile : un e-mail parti ne se rattrape pas.
 *
 * ── Quelle boîte, et pourquoi ──────────────────────────────────────────────
 *
 * Le produit a DEUX chaînes d'envoi : celle de la plateforme (`mailer.ts`,
 * `support@node-tech.eu`) et la messagerie du client (`envoi.ts`, sa propre
 * boîte, via Frappe).
 *
 * ⚠️  C'EST LA SECONDE, ET CE CHOIX A ÉTÉ RENVERSÉ LE 05/09/2026. On envoyait
 *     depuis la plateforme, au motif qu'un résumé d'automatisation est un
 *     message de NØDE OS à son client. L'argument tenait pour un résumé, et pas
 *     du tout pour ce que les clients en font réellement : des rappels et des
 *     relances qui partent chez LEURS clients. Un message reçu depuis
 *     `support@node-tech.eu` se répond à personne, n'apparaît pas dans les
 *     « Envoyés » de l'entreprise, et part en indésirable.
 *
 *     Conséquence assumée : sans boîte raccordée, l'action échoue en le disant,
 *     plutôt que de partir d'une adresse qui n'est pas celle du client.
 *
 * ── Ce qu'il ne fait pas ───────────────────────────────────────────────────
 *
 * ⚠️  Il n'écrit rien dans Frappe. Il reçoit pourtant les en-têtes du créateur :
 *     ils sont là pour le prochain handler — celui qui lira des factures — et
 *     pour que la forme du contexte ne change pas quand il arrivera.
 */

const ACTION: ActionHandler = {
  cle: "envoyer_resume",
  libelle: "Envoyer un résumé par e-mail",
  description:
    "Envoie un message aux personnes de votre choix, à l'heure que vous fixez. " +
    "Utile pour un rappel récurrent ou un point d'équipe.",
  // ⚠️  `autopilot` et non `mail`, malgré l'emprunt de la messagerie du client.
  //     Exiger `mail` retirerait l'action du catalogue d'un client qui a
  //     Autopilot sans boîte raccordée — il ne verrait même pas ce qui lui
  //     manque. Elle reste donc proposée, et dit à l'exécution ce qu'il faut
  //     raccorder.
  featureRequise: "autopilot",
  coutCredits: 1,
  parametres: [
    {
      cle: "destinataires",
      libelle: "Destinataires",
      type: "destinataires",
      requis: true,
      aide: "Dix adresses au maximum, séparées par des virgules.",
    },
    { cle: "objet", libelle: "Objet du message", type: "texte", requis: true },
    { cle: "message", libelle: "Message", type: "texte_long", requis: true },
    {
      cle: "boite",
      libelle: "Envoyer depuis",
      type: "boite_envoi",
      requis: false,
      aide: "La boîte de votre entreprise d'où partira le message. Obligatoire si vous en avez plusieurs.",
    },
  ],

  async executer(ctx: ContexteExecution): Promise<ResultatAction> {
    const destinataires = (ctx.parametres.destinataires as string[]) ?? [];
    const objet = String(ctx.parametres.objet ?? "").trim();
    const message = String(ctx.parametres.message ?? "").trim();

    if (destinataires.length === 0) {
      throw new Error("Aucun destinataire : rien n'a été envoyé.");
    }

    // ⚠️  UN SEUL APPEL, avec tous les destinataires en copie — pas une boucle.
    //     Une boucle qui meurt au troisième message sur cinq laisse une
    //     exécution partiellement faite, que l'idempotence par occurrence ne
    //     sait pas rattraper : la reprise ne renverra rien du tout, et deux
    //     personnes n'auront jamais reçu. Un envoi unique est soit fait, soit
    //     pas fait.
    const boite = await boiteDeLaTache(
      ctx.tenantId,
      ctx.createur.userId,
      ctx.parametres.boite as string | undefined,
    );

    await expedier(ctx.tenantId, boite, {
      destinataires: destinataires.join(", "),
      objet,
      message,
    });

    ctx.journal(
      `Message envoyé à ${destinataires.length} destinataire(s) depuis ${boite.adresse}.`,
    );
    return {
      resume: `« ${objet.slice(0, 60)} » envoyé à ${destinataires.join(", ")} depuis ${boite.adresse}.`,
    };
  },

  // Tout est saisi par la personne : l'aperçu est exact, au caractère près.
  async apercu(ctx: ContexteExecution): Promise<ApercuMessage> {
    const boite = await boiteDeLaTache(
      ctx.tenantId,
      ctx.createur.userId,
      ctx.parametres.boite as string | undefined,
    );
    return {
      expediteur: boite.adresse,
      destinataires: (ctx.parametres.destinataires as string[]) ?? [],
      objet: String(ctx.parametres.objet ?? ""),
      corps: String(ctx.parametres.message ?? ""),
    };
  },
};

/**
 * Le corps du message.
 *
 * ⚠️  Il DIT qu'il est automatique et QUI l'a programmé. Un message qui arrive
 *     seul à 8 h du matin, sans expéditeur identifiable, se signale comme
 *     indésirable — et personne dans l'entreprise ne saurait à qui demander de
 *     l'arrêter.
 */

enregistrerAction(ACTION);

export default ACTION;
