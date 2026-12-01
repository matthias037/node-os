import type { Course } from "./types";

/**
 * Automatiser sans perdre le contrôle — réservé au Dirigeant.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code : « Nouvelle automatisation »,
 *     « Que doit-elle faire ? », « Quand ? », « Voir le message », « Programmer »
 *     (`app/autopilot/taches/page.tsx`), les quatre actions et leur coût
 *     (`lib/autopilot/actions/*`), les tuiles « Les salons de l'équipe » et
 *     « Vos automatisations » des connecteurs (`components/ia/connecteurs.tsx`,
 *     `config/connecteurs.ts`) ;
 *   • un EXERCICE vérifié : programmer la veille « Recevoir ce qui demande mon
 *     attention », qui ne coûte aucun crédit ;
 *   • des QUESTIONS ÉCLAIR, et un examen en SITUATIONS.
 *
 * ── Pourquoi le Dirigeant seul ──────────────────────────────────────────────
 *
 * Créer une automatisation est refusé à qui n'est pas Dirigeant
 * (`requireManager` dans `api/autopilot/taches`, `peutCreer: session.isManager`),
 * comme brancher un salon ou un webhook (`api/connecteurs/canaux`). L'exercice
 * n'est donc faisable que par ce public : `audience: "manager"` est conservé.
 *
 * Retiré parce que faux : « un plafond de crédits à régler » (il existe, mais
 * l'écran ne le propose pas), « une reprise repart de maintenant » (introuvable),
 * « un aperçu sur toutes les actions » (seulement celles qui envoient depuis
 * votre boîte).
 */
export const IA_AUTOMATISER: Course = {
  id: "ia-automatiser",
  title: "Automatiser sans perdre le contrôle",
  outcome:
    "Choisir ce qui se délègue à une automatisation, la programmer avec Autopilot ou les connecteurs, et lire ce qu'elle a fait.",
  level: "Avancé",
  duration: "40 min",
  requiredFeature: "autopilot",
  audience: "manager",
  track: "ia",
  prerequisiteIds: ["ia-verifier"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "deleguer",
      title: "Ce qui se délègue",
      summary: "Deux questions avant d'automatiser, et ce qui ne s'automatise jamais.",
      steps: [
        {
          id: "matrice",
          title: "Deux questions avant de déléguer",
          objective: "Classer une tâche : seule, programmée et relue, ou jamais.",
          blocks: [
            {
              kind: "text",
              content:
                "Première question : l'action se défait-elle ? Lire, chercher, faire un constat se défont sans trace ; un e-mail envoyé, une facture validée, non. Seconde question : l'effet reste-t-il dans l'entreprise, ou touche-t-il un client, un fournisseur, un salarié ?",
            },
            {
              kind: "key",
              title: "La règle",
              content:
                "Réversible et interne : l'automatisation peut agir seule. Irréversible : une personne relit avant. Ce qui engage un montant, un droit ou une personne : jamais sans quelqu'un.",
            },
            {
              kind: "checklist",
              title: "Ce qu'on n'automatise pas",
              items: [
                "Valider un devis, une facture, un paiement",
                "Une décision sur une personne : congé, sanction, recrutement",
                "Un message à un client que personne n'a relu",
                "Une donnée de salarié envoyée dans un salon de discussion",
              ],
            },
            {
              kind: "question",
              question: "Laquelle de ces tâches peut tourner seule, chaque matin ?",
              options: [
                "Valider les factures du jour",
                "Relancer les clients en retard de paiement, sans relecture",
                "Vous écrire la liste des factures en retard",
                "Accepter les demandes de congé",
              ],
              reponse: 2,
              explication:
                "Un constat envoyé à vous-même ne touche personne dehors et ne change aucune donnée. Les trois autres engagent un montant, un client ou un droit.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "autopilot",
      title: "Programmer avec Autopilot",
      summary: "Les quatre automatisations, leur coût, et la première à programmer.",
      steps: [
        {
          id: "catalogue",
          title: "Ce qu'Autopilot sait faire à heure fixe",
          objective: "Choisir l'automatisation qui convient, en connaissant son coût.",
          blocks: [
            {
              kind: "text",
              content:
                "« Recevoir ce qui demande mon attention » vous écrit les factures en retard, devis sans réponse, pistes jamais contactées, relances, congés et tâches en retard. Les constats sont calculés sans IA ; elle ne coûte aucun crédit et n'envoie rien quand il n'y a rien.",
            },
            {
              kind: "text",
              content:
                "« Alerter sur les factures en retard » lit vos factures de vente, sans IA : un crédit par passage. « Envoyer un résumé par e-mail » envoie votre message à heure fixe : un crédit. « Refaire un travail de l'atelier » rejoue une consigne : un crédit par étape de travail.",
            },
            {
              kind: "key",
              title: "Elles partent de votre messagerie",
              content:
                "Le message part d'une boîte de l'entreprise raccordée dans Réglages → Messagerie. Sans boîte raccordée, l'écran le dit dès le formulaire.",
            },
          ],
        },
        {
          id: "programmer",
          title: "Programmer une automatisation",
          objective: "Créer une automatisation, lire son message, et la programmer.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans Autopilot › Automatisations, « Nouvelle automatisation » : un « Nom », « Que doit-elle faire ? », ses réglages, puis « Quand ? » — « Tous les jours », « Du lundi au vendredi », « Une fois par semaine » ou « Une fois par mois », et l'heure.",
            },
            {
              kind: "text",
              content:
                "« Voir le message » compose le message sur les données d'aujourd'hui, avant tout envoi. Lisez-le, puis « Programmer ».",
            },
            {
              kind: "exercice",
              id: "veille-programmee",
              titre: "Programmez votre veille du matin",
              consigne:
                "Programmez « Recevoir ce qui demande mon attention » vers votre adresse, du lundi au vendredi. Elle ne coûte aucun crédit, et n'écrit que s'il y a quelque chose à signaler.",
              gestes: [
                "Ouvrez Autopilot › Automatisations, puis « Nouvelle automatisation ».",
                "« Nom » : « Ma veille du matin ».",
                "« Que doit-elle faire ? » : « Recevoir ce qui demande mon attention ».",
                "« Qui prévenir » : votre adresse.",
                "« Quand ? » : « Du lundi au vendredi », 08:00.",
                "« Voir le message », lisez-le, puis « Programmer ».",
              ],
              guide: "autopilot",
              verification: { base: "autopilot" },
            },
          ],
        },
        {
          id: "atelier",
          title: "Une demande réussie, refaite chaque semaine",
          objective: "Transformer un travail de l'atelier en automatisation, en sachant ce qu'elle ne fera pas.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans l'atelier d'Autopilot, sous une demande aboutie, « Le refaire automatiquement, chaque semaine » la programme. Chaque passage repart de votre consigne, sur les données du jour — jamais sur celles d'origine.",
            },
            {
              kind: "key",
              title: "Elle ne fait jamais seule ce qui demande votre accord",
              content:
                "Personne ne regarde quand elle tourne : un geste qui aurait demandé « Faire » est refusé, pas mis en attente. Elle lit, elle constate, et envoie son résultat aux adresses que vous avez choisies — rien de plus.",
            },
            {
              kind: "question",
              question: "Vous programmez « prépare les relances des devis sans réponse » chaque lundi. Que se passe-t-il le lundi ?",
              options: [
                "Les relances partent aux clients",
                "Le travail est fait sur les données du jour, et le résultat vous est envoyé ; aucun envoi aux clients n'est fait",
                "Le travail est fait sur les devis du jour où vous l'avez programmé",
                "Rien : il attend votre clic",
              ],
              reponse: 1,
              explication:
                "La consigne est rejouée sur les données du jour. Un envoi à un client demande votre accord : sans personne pour le donner, il est refusé.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "gardefous",
      title: "Les garde-fous, et le journal",
      summary: "Avec quels droits elle agit, ce qui l'arrête, et où lire ce qu'elle a fait.",
      steps: [
        {
          id: "droits",
          title: "Jamais plus de droits que son créateur",
          objective: "Savoir avec quels droits une automatisation agit, et ce qui l'arrête.",
          blocks: [
            {
              kind: "text",
              content:
                "Une automatisation agit avec les droits de la personne qui l'a créée — jamais plus. Elle s'arrête d'elle-même si le compte de cette personne est désactivé ; l'historique dit alors pourquoi.",
            },
            {
              kind: "pitfall",
              title: "Modifier l'automatisation d'un collègue",
              content:
                "Une fois enregistrée, elle s'exécute avec vos droits et sous votre nom. Le formulaire le dit : ce n'est pas une simple correction de texte.",
            },
            {
              kind: "text",
              content:
                "Chaque automatisation a un plafond quotidien de crédits : atteint, le passage est « Ignorée » et la suite repart le lendemain. Crédits épuisés : elle se met en pause — rechargez, puis « Réactiver ».",
            },
          ],
        },
        {
          id: "journal",
          title: "Lire ce qui a été fait",
          objective: "Lire l'historique d'une automatisation et agir sur elle.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur chaque carte, « Historique » liste les passages : « Réussie », « Échouée », « Ignorée », avec le motif. « Mettre en pause » la suspend ; « Arrêter définitivement » ne se défait pas, mais l'historique reste consultable.",
            },
            {
              kind: "key",
              title: "Cinq minutes par semaine",
              content:
                "Ouvrez l'historique de chaque automatisation et lisez les « Échouée » et les « Ignorée ». Une automatisation que personne ne lit peut échouer des semaines sans qu'on le voie.",
            },
            {
              kind: "question",
              question: "Votre alerte du matin n'arrive plus depuis lundi. Où regardez-vous d'abord ?",
              options: [
                "Dans « Historique », sur la carte de l'automatisation : le motif y est écrit",
                "Vous la recréez",
                "Vous l'arrêtez définitivement",
                "Vous écrivez au support",
              ],
              reponse: 0,
              explication:
                "Chaque passage y est noté avec son motif : plafond atteint, crédits épuisés, compte désactivé. Recréer sans lire, c'est retrouver la même panne.",
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "connecteurs",
      title: "Brancher vos autres outils",
      summary: "Un message dans le salon de l'équipe, ou les données vers Zapier, Make ou n8n.",
      steps: [
        {
          id: "salons-webhooks",
          title: "Salons et webhooks",
          objective: "Prévenir l'équipe ou un autre logiciel quand un événement survient.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans Intelligence artificielle › Connecteurs, « Les salons de l'équipe » envoie un message dans Slack, Discord, Google Chat ou Microsoft Teams ; « Vos automatisations » envoie les données à Zapier, Make, n8n ou votre propre outil.",
            },
            {
              kind: "text",
              content:
                "Vous collez l'adresse du webhook, cochez les événements de « Prévenir quand » — « Nouvelle piste », « Affaire gagnée », « Facture émise », « Paiement reçu »… — puis « Envoyer l'essai et enregistrer ». Pour Teams, vous confirmez vous-même que l'essai est arrivé.",
            },
            {
              kind: "key",
              title: "Rien qui touche aux salariés",
              content:
                "Aucun événement RH n'est proposé, et c'est voulu : un salon est lu par toute l'équipe et hébergé ailleurs. Les événements sont commerciaux.",
            },
            {
              kind: "question",
              question: "Vous voulez que chaque paiement reçu s'ajoute à un tableur partagé. Que branchez-vous ?",
              options: [
                "Un salon Slack",
                "« Vos automatisations » : un webhook vers Zapier, Make ou n8n, avec « Paiement reçu »",
                "« Recevoir ce qui demande mon attention »",
                "Rien : il faut le copier à la main",
              ],
              reponse: 1,
              explication:
                "Le webhook envoie les données de l'événement à votre outil, qui alimente le tableur. Un salon, lui, affiche un message à lire.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous voulez chaque matin la liste de ce qui est en retard — factures, relances, tâches — sans dépenser de crédits. Que programmez-vous ?",
      options: [
        "« Refaire un travail de l'atelier » avec une consigne",
        "« Envoyer un résumé par e-mail »",
        "Un webhook vers Zapier",
        "« Recevoir ce qui demande mon attention »",
      ],
      answerIndex: 3,
      explanation:
        "Ses constats sont calculés sans IA, elle ne coûte aucun crédit, et elle n'écrit rien quand il n'y a rien à signaler.",
    },
    {
      id: "q2",
      question: "Un associé propose d'automatiser l'envoi des relances d'impayés aux clients, sans relecture. Que répondez-vous ?",
      options: [
        "Oui, avec un plafond de crédits élevé",
        "Oui, la nuit, pour ne pas déranger",
        "Non : un message à un client qui n'a pas été relu engage l'entreprise ; programmez plutôt l'alerte qui vous les liste",
        "Oui, puisque l'atelier sait le faire",
      ],
      answerIndex: 2,
      explanation:
        "Un envoi à un client est irréversible et touche quelqu'un dehors. L'automatisation vous prévient ; une personne relit et envoie.",
    },
    {
      id: "q3",
      question: "Avant de cliquer « Programmer », que permet « Voir le message » ?",
      options: [
        "Lire le message composé sur les données d'aujourd'hui, avant tout envoi",
        "Envoyer un essai aux clients",
        "Choisir un modèle d'IA",
        "Rien : il s'affiche après le premier envoi",
      ],
      answerIndex: 0,
      explanation:
        "L'aperçu lit les vraies données du jour. Une automatisation qui écrit ne se programme pas à l'aveugle.",
    },
    {
      id: "q4",
      question: "Une commerciale quitte l'entreprise ; son compte est désactivé. Que deviennent les automatisations qu'elle avait créées ?",
      options: [
        "Elles continuent avec les droits du Dirigeant",
        "Elles s'arrêtent : elles agissaient avec ses droits, et l'historique dit pourquoi",
        "Elles sont supprimées avec leur historique",
        "Elles passent sur un compte de service",
      ],
      answerIndex: 1,
      explanation:
        "Une automatisation n'a jamais plus de droits que son créateur. Pour la reprendre, modifiez-la : elle s'exécutera alors avec vos droits.",
    },
    {
      id: "q5",
      question: "Vous avez programmé depuis l'atelier « liste les devis sans réponse » chaque lundi. La consigne implique d'envoyer un e-mail à un client. Que se passe-t-il ?",
      options: [
        "L'e-mail part",
        "L'e-mail attend votre clic jusqu'au lundi suivant",
        "L'automatisation est supprimée",
        "Le geste est refusé : personne n'est là pour donner l'accord",
      ],
      answerIndex: 3,
      explanation:
        "Une automatisation ne fait jamais seule ce qui demande un accord. Elle lit, constate et vous écrit.",
    },
    {
      id: "q6",
      question: "L'historique d'une automatisation affiche « Ignorée » : « Crédits insuffisants ». Que faites-vous ?",
      options: [
        "Vous l'arrêtez définitivement",
        "Vous la recréez à l'identique",
        "Vous rechargez les crédits, puis « Réactiver » : elle a été mise en pause",
        "Rien : elle reprendra seule",
      ],
      answerIndex: 2,
      explanation:
        "Faute de crédits, l'automatisation se met en pause plutôt que d'échouer chaque jour. Elle attend d'être réactivée.",
    },
    {
      id: "q7",
      question: "L'équipe veut être prévenue dans Teams à chaque affaire gagnée. Vous avez collé l'adresse et envoyé l'essai. Que reste-t-il ?",
      options: [
        "Confirmer que le message d'essai est bien arrivé dans le canal",
        "Rien : Teams a répondu « accepté »",
        "Programmer une automatisation Autopilot",
        "Ajouter « Demande de congé » aux événements",
      ],
      answerIndex: 0,
      explanation:
        "Microsoft accepte l'envoi sans dire s'il l'a publié : c'est vous qui confirmez l'arrivée. Et aucun événement RH n'est proposé.",
    },
    {
      id: "q8",
      question: "Quelle habitude protège le mieux une entreprise qui automatise ?",
      options: [
        "Programmer tout en « Tous les jours » pour ne rien rater",
        "Lire chaque semaine l'historique de chaque automatisation, en commençant par les « Échouée » et « Ignorée »",
        "Confier toutes les automatisations au même compte",
        "Ne jamais utiliser « Voir le message »",
      ],
      answerIndex: 1,
      explanation:
        "Les garde-fous bornent ; la lecture des historiques détecte ce qui a cessé de fonctionner avant que l'absence ne coûte.",
    },
  ],
};
