import type { Course } from "./types";

/**
 * Se servir de Growth Engine — les séquences de relance.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`components/growth/*`,
 *     `config/growth.ts`, `config/accompagnement.ts`) : « Nouvelle séquence »,
 *     « Ce que vous voulez obtenir », « À qui », « Les messages », « Rédiger avec
 *     l'IA (2 crédits) », « Les règles », « Enregistrer le brouillon »,
 *     « Activer », « Me l'envoyer ». La version précédente prêtait aux arrêts et
 *     aux audiences des formulations qu'on ne trouve pas à l'écran ;
 *   • des EXERCICES vérifiés dans les données : une séquence préparée en
 *     brouillon (gratuit), un échange avec l'« Assistant marketing » ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, et un examen en SITUATIONS.
 *
 * Créer une séquence est ouvert à toute personne dont l'espace a Growth Engine
 * (`api/growth`, `requireFeature("growth")`) ; la gérer, à son créateur ou au
 * Dirigeant. Le cours reste donc ouvert à tous. Aucun exercice n'active une
 * séquence : l'activation envoie de vrais messages, à un crédit chacun.
 */
export const GROWTH_COURSE: Course = {
  id: "logiciel-growth",
  title: "Mettre en place une séquence de relance",
  outcome:
    "Choisir une audience dans vos données, écrire ou faire proposer les messages, poser les règles, tester sur vous, activer — et lire ce qui s'est passé.",
  level: "Intermédiaire",
  duration: "35 min",
  requiredFeature: "growth",
  audience: "everyone",
  track: "logiciel",
  prerequisiteIds: ["logiciel-mail"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "concevoir",
      title: "Préparer une séquence",
      summary: "À qui, quels messages, quelles règles — en brouillon, sans rien envoyer.",
      steps: [
        {
          id: "audience",
          title: "À qui écrire",
          objective: "Choisir une audience dans vos données, et savoir qui en sort.",
          blocks: [
            {
              kind: "text",
              content:
                "Une séquence, c'est une audience prise dans vos données, un à quatre messages espacés de quelques jours, envoyés depuis votre boîte, et des règles d'arrêt. Dans Growth Engine, « Nouvelle séquence » : un « Nom », puis « Ce que vous voulez obtenir » — le brief que lira l'IA.",
            },
            {
              kind: "text",
              content:
                "« À qui » propose quatre audiences, selon votre forfait : « Pistes CRM » (« États retenus », « Pistes créées depuis au plus »), « Affaires CRM sans mouvement », « Devis sans réponse » (« Devis envoyés depuis au moins ») et « Clients sans commande » (« Sans facture depuis au moins », en mois).",
            },
            {
              kind: "key",
              title: "Jamais une liste importée",
              content:
                "Les destinataires sont vos pistes, vos affaires, vos devis, vos clients : des relations existantes, relues à chaque passe. Chacun n'entre qu'une fois ; qui a demandé à ne plus recevoir de messages n'entre plus dans aucune séquence de l'entreprise.",
            },
            {
              kind: "text",
              content:
                "Chaque audience a ses arrêts, affichés sous elle. Un devis : le client répond, ou le devis est accepté, perdu, expiré ou annulé. Un client sans commande : il répond, ou une nouvelle facture est émise.",
            },
            {
              kind: "question",
              question: "Vous voulez relancer les devis envoyés il y a plus d'une semaine et toujours ouverts. Quelle audience ?",
              options: [
                "« Clients sans commande »",
                "« Pistes CRM »",
                "« Affaires CRM sans mouvement »",
                "« Devis sans réponse », envoyés depuis au moins 7 jours",
              ],
              reponse: 3,
              explication:
                "« Devis sans réponse » lit les devis validés encore ouverts. Le devis accepté, perdu, expiré ou annulé sort de lui-même de la séquence.",
            },
          ],
        },
        {
          id: "messages",
          title: "Écrire les messages",
          objective: "Rédiger ou faire proposer un à quatre messages, avec les champs de fusion.",
          blocks: [
            {
              kind: "text",
              content:
                "« Les messages » : un « Objet » et un « Texte » par message, chacun « envoyé N jour(s) après le précédent » ; « Ajouter un message » jusqu'à quatre. Les champs de fusion — {{prenom}}, {{devis_numero}}, {{devis_montant}}… — dépendent de l'audience.",
            },
            {
              kind: "text",
              content:
                "« Rédiger avec l'IA (2 crédits) » propose les textes depuis votre brief, dans le ton choisi : « Ton sobre », « Ton chaleureux » ou « Ton direct ». Vous relisez et corrigez. La signature de la boîte et le lien de désinscription sont ajoutés à l'envoi.",
            },
            {
              kind: "prompt",
              label: "Un premier message, à adapter",
              content:
                "Objet : votre devis {{devis_numero}}\n\nBonjour {{prenom}},\n\nnotre devis {{devis_numero}} ({{devis_montant}}) vous a été envoyé le {{devis_date}}. Avez-vous eu le temps de le regarder ? Un point de dix minutes cette semaine vous conviendrait-il ?",
            },
            {
              kind: "pitfall",
              title: "Une promesse dans un message automatique",
              content:
                "« -10 % si vous signez cette semaine » part chez vingt clients sans que vous l'ayez décidé pour chacun. Les messages proposent un échange ; les remises se décident au cas par cas, dans le devis.",
            },
          ],
        },
        {
          id: "regles",
          title: "Les règles, et enregistrer",
          objective: "Poser le rythme et l'arrêt, puis enregistrer un brouillon qui n'envoie rien.",
          blocks: [
            {
              kind: "text",
              content:
                "« Les règles », à l'heure de Paris : « Messages par jour, au plus » (jusqu'à 100), une plage « Entre » … « et » …, « Du lundi au vendredi seulement », « Arrêter dès qu'on répond ». « Depuis quelle boîte » : une boîte de l'entreprise ; s'il y en a plusieurs, vous choisissez.",
            },
            {
              kind: "key",
              title: "Le brouillon ne coûte rien et n'envoie rien",
              content:
                "« Enregistrer le brouillon » : rien ne part avant « Activer », depuis la fiche. Sans boîte raccordée, la séquence s'enregistre, mais ne s'active pas.",
            },
            {
              kind: "exercice",
              id: "sequence-brouillon",
              titre: "Préparez une vraie séquence, en brouillon",
              consigne:
                "Préparez la relance d'une vraie audience — vos devis sans réponse, par exemple — et enregistrez-la en brouillon, sans l'activer. Gratuit ; « Rédiger avec l'IA » coûte 2 crédits.",
              gestes: [
                "Ouvrez Growth Engine, puis cliquez « Nouvelle séquence ».",
                "« Nom », et « Ce que vous voulez obtenir ».",
                "« À qui » : choisissez l'audience et son délai.",
                "« Les messages » : écrivez-les, ou « Rédiger avec l'IA », puis relisez l'« Objet » et le « Texte ».",
                "« Les règles » : « Messages par jour, au plus ».",
                "Cliquez « Enregistrer le brouillon ». N'activez pas.",
              ],
              guide: "growth",
              verification: { base: "growth" },
            },
            {
              kind: "question",
              question: "Vous cliquez « Enregistrer le brouillon ». Combien de messages sont partis ?",
              options: [
                "Le premier message, à toute l'audience",
                "Aucun : rien ne part avant « Activer »",
                "Un message de test, à vous",
                "Les messages des destinataires les plus anciens",
              ],
              reponse: 1,
              explication:
                "Le brouillon n'envoie rien et ne coûte rien. Le test se fait sur la fiche, avec « Me l'envoyer » ; l'envoi réel, après « Activer ».",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "activer",
      title: "Activer et suivre",
      summary: "Tester sur soi, activer, lire les destinataires, corriger en pause.",
      steps: [
        {
          id: "tester",
          title: "Tester, puis activer",
          objective: "Voir le message réel avant que quiconque ne le reçoive.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur la fiche, choisissez le message, puis « Me l'envoyer » : il arrive sur votre adresse, depuis la boîte de la séquence, avec des données d'exemple. « L'audience, maintenant » dit qui entrerait, et combien sont déjà inscrits ou désinscrits.",
            },
            {
              kind: "text",
              content:
                "« Activer » : la première passe a lieu dans les dix minutes, aux heures choisies. Puis une passe toutes les dix minutes inscrit les nouveaux, relit réponses et documents, et envoie ce qui est dû. Vous pouvez fermer la page.",
            },
            {
              kind: "key",
              title: "Un crédit par message envoyé",
              content:
                "Un destinataire qui ne reçoit rien ne coûte rien. Crédits épuisés : la séquence se met en pause et le dit — rechargez, puis réactivez-la.",
            },
            {
              kind: "question",
              question: "Vous voulez voir le message 2 tel que vos clients le recevront, sans leur écrire. Que faites-vous ?",
              options: [
                "« Me l'envoyer », message 2 choisi, sur la fiche",
                "« Activer », puis « Mettre en pause » aussitôt",
                "« Rédiger avec l'IA » une seconde fois",
                "Vous l'ajoutez vous-même à l'audience",
              ],
              reponse: 0,
              explication:
                "Le test vous l'envoie, depuis la boîte de la séquence, signature et pied de désinscription compris. Rien ne part à l'audience.",
            },
          ],
        },
        {
          id: "suivre",
          title: "Lire, corriger, demander à l'assistant",
          objective: "Lire l'état de chaque destinataire, et corriger une séquence active.",
          blocks: [
            {
              kind: "text",
              content:
                "La fiche montre « Inscrits », « Messages envoyés », « Réponses », « Sortis », puis les « Destinataires » — « En cours », « A répondu », « Arrêté », « Désinscrit », « Échec d'envoi » — et le « Journal ».",
            },
            {
              kind: "key",
              title: "Modifier exige une pause",
              content:
                "« Modifier » n'apparaît pas sur une séquence active : « Mettre en pause », « Modifier », puis « Reprendre ». « Terminer » l'arrête pour de bon.",
            },
            {
              kind: "pitfall",
              title: "Laisser tourner sans lire",
              content:
                "Une réponse arrête la séquence pour cette personne, mais c'est vous qui devez y répondre — elle est dans votre boîte. Une séquence sans lecture hebdomadaire est une relance sans suite.",
            },
            {
              kind: "text",
              content:
                "L'« Assistant marketing », en bas à droite de Growth Engine, travaille sur vos données : pistes jamais contactées, entreprises à trouver, premiers messages à préparer. Rien ne part sans votre accord ; chaque étape de travail coûte un crédit.",
            },
            {
              kind: "exercice",
              id: "assistant-marketing",
              titre: "Faites repérer vos pistes jamais contactées",
              consigne:
                "Demandez à l'Assistant marketing quelles pistes n'ont jamais été contactées, et vérifiez sa liste dans le CRM. N'acceptez aucun envoi. Compter un ou deux crédits.",
              gestes: [
                "Dans Growth Engine, cliquez le bouton de l'assistant, en bas à droite.",
                "Écrivez : « Quelles pistes n'ont jamais été contactées ? »",
                "S'il propose un envoi, cliquez « Ne pas faire » : l'exercice s'arrête à la liste.",
                "Comparez sa réponse avec vos pistes dans le CRM.",
              ],
              ecran: { href: "/growth", libelle: "Ouvrir Growth Engine" },
              verification: { base: "assistant" },
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un partenaire vous propose un fichier de 2 000 adresses de prospects. Pouvez-vous en faire une séquence ?",
      options: [
        "Oui, en l'important dans « À qui »",
        "Oui, en collant les adresses dans le brief",
        "Oui, si vous cochez « Arrêter dès qu'on répond »",
        "Non : les quatre audiences sont lues dans vos données, jamais dans une liste importée",
      ],
      answerIndex: 3,
      explanation:
        "Growth Engine n'écrit qu'à des relations existantes : pistes, affaires, devis, clients. C'est ce qui rend l'envoi admissible en prospection professionnelle.",
    },
    {
      id: "q2",
      question: "Vous n'avez encore raccordé aucune boîte. Que pouvez-vous faire de votre séquence ?",
      options: [
        "Rien : le formulaire est bloqué",
        "L'enregistrer en brouillon ; elle ne s'activera qu'avec une boîte raccordée",
        "L'activer : elle part de l'adresse de NØDE OS",
        "L'activer : elle part de l'adresse du Dirigeant",
      ],
      answerIndex: 1,
      explanation:
        "Les messages partent toujours d'une boîte de l'entreprise, avec sa signature, et les réponses y arrivent. Sans boîte, pas d'activation.",
    },
    {
      id: "q3",
      question: "Vous préparez une séquence de trois messages avec « Rédiger avec l'IA », l'enregistrez, puis l'activez. 20 messages partent. Combien de crédits ?",
      options: [
        "22 : 2 pour la rédaction, 1 par message envoyé",
        "2",
        "60",
        "3 par destinataire inscrit",
      ],
      answerIndex: 0,
      explanation:
        "La rédaction coûte 2 crédits, l'enregistrement rien, et chaque message réellement envoyé 1 crédit.",
    },
    {
      id: "q4",
      question: "Un client répond au premier message. Votre séquence a « Arrêter dès qu'on répond ». Que se passe-t-il ?",
      options: [
        "Il reçoit quand même le message 2",
        "Il est désinscrit de toutes les séquences",
        "Il sort de la séquence ; à vous de lui répondre depuis votre boîte",
        "La séquence entière s'arrête",
      ],
      answerIndex: 2,
      explanation:
        "La réponse arrête la séquence pour cette personne seulement. La désinscription, elle, vient du lien en pied de message et vaut pour toutes les séquences.",
    },
    {
      id: "q5",
      question: "Vous voulez écrire à 300 clients dormants dès demain. Que permet « Messages par jour, au plus » ?",
      options: [
        "300, si vos crédits suffisent",
        "Jusqu'à 100 : au-delà, une boîte ordinaire finit en indésirable",
        "Sans limite la nuit",
        "300, en trois boîtes",
      ],
      answerIndex: 1,
      explanation:
        "Le plafond protège la réputation de votre domaine — devis et factures compris. Les 300 seront contactés sur plusieurs jours.",
    },
    {
      id: "q6",
      question: "Une faute de frappe dans le message 2 d'une séquence active. Que faites-vous ?",
      options: [
        "Vous corrigez directement dans la fiche",
        "Vous supprimez la séquence et la recréez",
        "Vous attendez la fin de la séquence",
        "« Mettre en pause », « Modifier », corriger, puis « Reprendre »",
      ],
      answerIndex: 3,
      explanation:
        "Une séquence active ne se modifie pas en vol. La supprimer ferait perdre où en est chaque destinataire.",
    },
    {
      id: "q7",
      question: "Avant d'activer, vous voulez savoir combien de personnes recevraient le premier message. Où regardez-vous ?",
      options: [
        "« L'audience, maintenant », sur la fiche de la séquence",
        "Dans le brief",
        "Dans le CRM, en comptant à la main",
        "Nulle part : on le découvre après l'activation",
      ],
      answerIndex: 0,
      explanation:
        "Elle dit qui entrerait à la prochaine passe, et combien sont déjà inscrits ou désinscrits. Rien n'est envoyé pour le savoir.",
    },
    {
      id: "q8",
      question: "Une cliente a cliqué sur le lien de désinscription le mois dernier. Vous créez une nouvelle séquence qui la vise. Que se passe-t-il ?",
      options: [
        "Elle y entre, c'est une autre séquence",
        "Elle y entre si vous confirmez",
        "Elle n'y entre pas : elle n'entre plus dans aucune séquence de l'entreprise",
        "Elle reçoit un message pour se réinscrire",
      ],
      answerIndex: 2,
      explanation:
        "La désinscription vaut pour toute l'entreprise, présente et future. C'est la contrepartie du droit d'écrire sans consentement préalable.",
    },
  ],
};
