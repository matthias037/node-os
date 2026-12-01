import "server-only";

import { expedier } from "@/lib/mail/envoi";
import { boiteDeLaTache } from "@/lib/autopilot/expediteur";
import { creerConversation, ajouterMessage, titrerSiNecessaire } from "@/lib/atelier/depot";
import { travailler } from "@/lib/atelier/boucle";
import {
  enregistrerAction,
  CreditsEpuisesError,
  EchecFactureError,
  type ActionHandler,
  type ContexteExecution,
  type ResultatAction,
  type ApercuMessage,
} from "@/lib/autopilot/registre";
import { basesDuForfait } from "@/lib/atelier/logiciels";
import { cheminsMasquesParConformite } from "@/config/ressources";
import { bilanVide, type BilanTravail } from "@/lib/atelier/fil";

/**
 * « Refais-le tous les lundis » — la consigne de l'atelier, rejouée seule.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CETTE ACTION RELIE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Autopilot avait deux moitiés qui s'ignoraient : un moteur qui sait déclencher
 * à l'heure, et un atelier qui sait travailler. Celle-ci les joint — et c'est
 * elle qui donne son sens au moteur.
 *
 * ── ⚠️  ON REJOUE LA CONSIGNE, JAMAIS LA CONVERSATION ──────────────────────
 *
 * La tentation était de rejouer le fil d'origine. C'est faux, et silencieusement
 * faux : ce fil contient les RÉSULTATS D'OUTILS de la semaine dernière — les
 * factures d'alors, les tâches d'alors. Le modèle les relirait comme du contexte
 * présent et pourrait rendre les chiffres de la semaine passée, sans que rien ne
 * le signale.
 *
 * Chaque exécution part donc d'une conversation NEUVE, avec la seule consigne.
 * Elle laisse sa propre trace, consultable dans l'atelier.
 *
 * ── ⚠️  QUI ENVOIE, ET DEPUIS QUELLE BOÎTE ────────────────────────────────
 *
 * Le résultat part de la boîte de LA PLATEFORME, comme le résumé planifié. Un
 * compte rendu d'automatisation est un message de NØDE OS à son client — pas un
 * message du client à un tiers. L'envoyer depuis la messagerie de l'entreprise
 * le ferait apparaître dans ses « messages envoyés », et échouerait dès qu'aucune
 * boîte n'est raccordée.
 *
 * ⚠️  À ne pas confondre avec l'outil `envoyer_email` de l'atelier, qui écrit AU
 *     NOM du salarié vers un tiers : celui-là est sensible, et refusé ici.
 *
 * ── Le coût ───────────────────────────────────────────────────────────────
 *
 * `coutCredits: 0` ne veut pas dire gratuit : la boucle facture elle-même, un
 * crédit par tour de modèle. Le moteur ne débite donc rien d'avance, et lit
 * `creditsConsommes` à la fin — c'est ce chiffre que le plafond quotidien de la
 * tâche additionnera.
 *
 * ⚠️  Ce chiffre vient du BILAN de la boucle — la somme de ses débits moins ses
 *     remboursements. Il était d'abord DEVINÉ en comptant les messages
 *     d'assistant du fil : un tour qui n'appelle que des outils n'en écrit
 *     aucun, donc un travail de six tours était inscrit pour un ou deux. Et un
 *     échec n'inscrivait rien du tout (relevé le 30/09/2026).
 */

const ACTION: ActionHandler = {
  cle: "executer_consigne",
  libelle: "Refaire un travail de l'atelier",
  description:
    "Rejoue une consigne donnée à l'atelier — « fais le point sur les impayés », " +
    "« liste les devis sans réponse » — et vous envoie le résultat par e-mail.",
  featureRequise: "autopilot",
  // Voir l'en-tête : la boucle facture au tour.
  coutCredits: 0,
  parametres: [
    {
      cle: "consigne",
      libelle: "Ce qu'il doit faire",
      type: "texte_long",
      requis: true,
      aide: "La même phrase que dans l'atelier. Elle est rejouée telle quelle, sur les données du jour.",
    },
    {
      cle: "objet",
      libelle: "Objet du message",
      type: "texte",
      requis: false,
      aide: "Laissé vide, il reprend le début de la consigne.",
    },
    {
      cle: "destinataires",
      libelle: "À qui envoyer le résultat",
      type: "destinataires",
      requis: true,
      aide: "Dix adresses au maximum, séparées par des virgules.",
    },
    {
      cle: "boite",
      libelle: "Envoyer depuis",
      type: "boite_envoi",
      requis: false,
      aide: "La boîte de votre entreprise d'où partira le message. Obligatoire si vous en avez plusieurs.",
    },
  ],

  async executer(ctx: ContexteExecution): Promise<ResultatAction> {
    const consigne = String(ctx.parametres.consigne ?? "").trim();
    const destinataires = (ctx.parametres.destinataires as string[]) ?? [];

    if (!consigne) throw new Error("La consigne est vide : rien à faire.");
    if (destinataires.length === 0) {
      throw new Error("Aucun destinataire : le résultat n'aurait été lu par personne.");
    }

    // Une conversation neuve à chaque passage. Voir l'en-tête.
    const conversationId = await creerConversation(ctx.tenantId, ctx.createur.userId);
    await ajouterMessage(ctx.tenantId, conversationId, { role: "user", contenu: consigne });
    // ⚠️  Sans titre, chaque passage laisse une « Nouvelle conversation » de
    //     plus : au bout d'un mois, quatre traces indiscernables pour une tâche
    //     hebdomadaire. C'est la route de l'atelier qui titre d'habitude — ce
    //     chemin-là ne passe pas par elle.
    await titrerSiNecessaire(ctx.tenantId, conversationId, consigne);

    let reponse = "";
    const etapes: string[] = [];
    let bilan: BilanTravail = bilanVide();
    let echec: { message: string; code?: string } | null = null;
    let inacheve = false;

    for await (const e of travailler({
      tenantId: ctx.tenantId,
      tenantNom: ctx.tenantNom,
      userId: ctx.createur.userId,
      email: ctx.createur.email,
      nomComplet: ctx.createur.nomComplet,
      role: "",
      conversationId,
      // ⚠️  Personne ne regarde : un geste sensible sera refusé, pas mis en
      //     attente. Voir `ContexteAtelier.mode`.
      mode: "planifie",
      // Le travail s'arrête au plafond quotidien de la tâche, pas après.
      creditsMax: ctx.creditsRestantsJour,
      basesAutorisees: basesDuForfait(ctx.plan),
      // Programmer une tâche est un geste de Dirigeant : aucun écran ne lui est
      // retiré, sauf ceux que le produit masque à tous.
      dirigeant: true,
      ecransRetires: cheminsMasquesParConformite(),
    })) {
      if (e.type === "morceau") reponse += e.texte;
      else if (e.type === "outil_fait") etapes.push(e.resume);
      else if (e.type === "fin") {
        bilan = e.bilan;
        inacheve = e.raison === "plafond";
      } else if (e.type === "erreur") {
        echec = { message: e.message, code: e.code };
        if (e.bilan) bilan = e.bilan;
      }
    }

    const creditsConsommes = bilan.credits;

    if (echec?.code === "credits") throw new CreditsEpuisesError(creditsConsommes);
    if (echec) throw new EchecFactureError(echec.message, creditsConsommes);
    if (!reponse.trim()) {
      throw new EchecFactureError(
        "L'agent n'a rien produit. " + (etapes.length ? `Étapes : ${etapes.join(" · ")}` : ""),
        creditsConsommes,
      );
    }
    // Arrêté au plafond de tours : ce qui part par e-mail doit le dire, sinon
    // une réponse partielle se lit comme un compte rendu complet.
    if (inacheve) {
      reponse += "\n\n(Ce travail s'est arrêté avant la fin : il demandait plus d'étapes que le maximum autorisé.)";
    }

    // Depuis la messagerie du client — voir `lib/autopilot/expediteur.ts`.
    const boite = await boiteDeLaTache(
      ctx.tenantId,
      ctx.createur.userId,
      ctx.parametres.boite as string | undefined,
    );

    // ⚠️  Le travail est FAIT et FACTURÉ à ce stade. Si l'envoi échoue, les
    //     crédits consommés doivent tout de même être inscrits : c'est pour cela
    //     que l'erreur les emporte.
    try {
      await expedier(ctx.tenantId, boite, {
        destinataires: destinataires.join(", "),
        objet: ctx.parametres.objet
          ? String(ctx.parametres.objet)
          : `Suivi automatique — ${consigne.slice(0, 60)}`,
        message: `${consigne}\n\n${reponse}`,
      });
    } catch (err) {
      throw new EchecFactureError(
        `Le travail est fait, mais son envoi a échoué : ${err instanceof Error ? err.message : "cause inconnue"}`,
        creditsConsommes,
      );
    }

    ctx.journal(`${etapes.length} étape(s), réponse envoyée à ${destinataires.length} destinataire(s).`);
    return {
      resume: `« ${consigne.slice(0, 50)} » exécuté et envoyé à ${destinataires.join(", ")} depuis ${boite.adresse}.`,
      creditsConsommes,
    };
  },

  /**
   * ⚠️  L'APERÇU MONTRE LA FORME, PAS LA RÉPONSE. Le corps est produit par
   *     l'agent AU MOMENT DE L'EXÉCUTION, sur les données de ce jour-là. Le
   *     calculer ici ferait tourner l'agent — donc facturerait des crédits pour
   *     un aperçu, et surtout montrerait une réponse d'aujourd'hui qui ne sera
   *     pas celle de lundi prochain. Mentir sur ce point serait pire que ne
   *     rien montrer.
   */
  async apercu(ctx: ContexteExecution): Promise<ApercuMessage> {
    const boite = await boiteDeLaTache(
      ctx.tenantId,
      ctx.createur.userId,
      ctx.parametres.boite as string | undefined,
    );
    const consigne = String(ctx.parametres.consigne ?? "").trim();
    return {
      expediteur: boite.adresse,
      destinataires: (ctx.parametres.destinataires as string[]) ?? [],
      objet: ctx.parametres.objet
        ? String(ctx.parametres.objet)
        : `Suivi automatique — ${consigne.slice(0, 60)}`,
      corps: `${consigne}\n\n[La réponse de l'agent, telle qu'il la produira ce jour-là.]`,
      reserve:
        "Le corps du message est écrit par l'agent à chaque exécution, sur les " +
        "données du jour. Seuls l'expéditeur, les destinataires et l'objet sont " +
        "fixés à l'avance.",
    };
  },
};

/**
 * Le corps du message.
 *
 * ⚠️  Il porte la CONSIGNE d'origine et les ÉTAPES, pas seulement la réponse.
 *     Un chiffre reçu seul, chaque lundi, ne se vérifie pas : celui qui le lit
 *     doit pouvoir voir sur quoi il porte et d'où il vient. C'est aussi ce qui
 *     rend lisible une réponse partielle — « je n'ai pas pu envoyer ce devis
 *     sans vous » y prend son sens.
 */

enregistrerAction(ACTION);

export default ACTION;
