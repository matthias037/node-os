import type { Course } from "./types";

/**
 * Se servir d'Autopilot : l'atelier, et les automatisations.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`app/autopilot/page.tsx`,
 *     `app/autopilot/taches/page.tsx`, `lib/autopilot/actions/*`,
 *     `lib/autopilot/recurrence.ts`) : « Nouvelle automatisation », « Que
 *     doit-elle faire ? », « Quand ? », « Voir le message », « Programmer ». La
 *     version précédente parlait de « Nouvelle », de « Factures en retard », de
 *     « Rejouer chaque semaine », d'un plafond de crédits réglé à la création,
 *     et de TROIS actions — il y en a quatre, dont une gratuite ;
 *   • des EXERCICES vérifiés dans les données : un échange avec l'atelier, une
 *     automatisation programmée par la personne ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, et un examen en SITUATIONS.
 *
 * ⚠️  AUDIENCE PASSÉE À « manager ». Créer, modifier, mettre en pause ou
 *     arrêter une automatisation est réservé au Dirigeant (`requireManager`
 *     dans `api/autopilot/taches`, `peutCreer: session.isManager`) ; un salarié
 *     voit la liste, sans le bouton. Le cours, centré sur ces gestes, aurait
 *     donné aux salariés un exercice impossible à faire.
 */
export const AUTOPILOT_COURSE: Course = {
  id: "logiciel-autopilot",
  title: "Programmer vos automatisations",
  outcome:
    "Faire travailler l'atelier sur vos données, programmer une automatisation après avoir lu son message, et la suivre : historique, pause, modification.",
  level: "Intermédiaire",
  duration: "35 min",
  requiredFeature: "autopilot",
  audience: "manager",
  track: "logiciel",
  prerequisiteIds: ["logiciel-mail"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "comprendre",
      title: "Le collègue et ses tâches",
      summary: "L'atelier, à qui l'on parle ; les automatisations, qui tournent seules.",
      steps: [
        {
          id: "atelier",
          title: "L'atelier : lui dire quoi faire",
          objective: "Confier un travail à l'atelier et lire ce qu'il a fait.",
          blocks: [
            {
              kind: "text",
              content:
                "Autopilot s'ouvre sur l'atelier : « Dites-lui ce que vous voulez faire. » Une phrase suffit, comme à un collègue. Il lit vos vraies données, enchaîne le travail et montre chaque étape.",
            },
            {
              kind: "key",
              title: "Avec vos droits, et sous votre contrôle",
              content:
                "Ce que vous ne voyez pas, il ne le voit pas. Un envoi, un devis ou une facture vous sont toujours soumis avant d'être faits : « Faire », ou « Ne pas faire ». « Arrêter le travail en cours » l'interrompt à tout moment.",
            },
            {
              kind: "text",
              content:
                "Chaque étape de travail coûte un crédit ; le total s'affiche sous sa réponse. Une conversation s'efface seule 30 jours après son dernier message.",
            },
            {
              kind: "exercice",
              id: "consigne-atelier",
              titre: "Confiez un vrai travail à l'atelier",
              consigne:
                "Demandez à l'atelier un point utile sur vos données — par exemple les factures impayées depuis plus de 30 jours — puis vérifiez un chiffre dans le logiciel. Compter quelques crédits.",
              gestes: [
                "Ouvrez Autopilot : l'atelier est l'écran d'accueil.",
                "Écrivez : « Quelles factures sont impayées depuis plus de 30 jours ? » (ou votre propre question).",
                "Suivez les étapes qu'il affiche, puis lisez le total de crédits sous sa réponse.",
                "Vérifiez une ligne de sa réponse dans l'écran concerné.",
              ],
              ecran: { href: "/autopilot", libelle: "Ouvrir l'atelier" },
              verification: { base: "assistant" },
            },
            {
              kind: "question",
              question: "En plein travail, vous voyez que l'atelier part sur la mauvaise période. Que faites-vous ?",
              options: [
                "Vous fermez l'onglet",
                "Vous attendez la fin, puis vous recommencez",
                "« Arrêter le travail en cours », puis vous précisez la période",
                "Vous rechargez la page",
              ],
              reponse: 2,
              explication:
                "L'arrêt interrompt le travail à l'étape en cours : vous ne payez pas les étapes suivantes, et votre correction repart du bon pied.",
            },
          ],
        },
        {
          id: "catalogue",
          title: "Ce qui tourne tout seul",
          objective: "Choisir l'automatisation qui répond au besoin, et savoir ce qu'elle coûte.",
          blocks: [
            {
              kind: "text",
              content:
                "« Ce qui tourne tout seul » mène à Autopilot › Tâches. Quatre actions, selon votre forfait : « Envoyer un résumé par e-mail », « Refaire un travail de l'atelier », « Alerter sur les factures en retard » (avec la gestion), « Recevoir ce qui demande mon attention ».",
            },
            {
              kind: "compare",
              badLabel: "Ce qu'on croit",
              bad: "Toutes les automatisations coûtent pareil, et écrivent même quand il n'y a rien à dire.",
              goodLabel: "Ce qui est",
              good: "Le résumé et l'alerte des factures : 1 crédit par exécution. Refaire un travail : 1 crédit par étape. « Recevoir ce qui demande mon attention » : aucun crédit. L'alerte et ce dernier n'envoient rien quand il n'y a rien.",
            },
            {
              kind: "key",
              title: "Un geste de Dirigeant",
              content:
                "Créer, modifier, mettre en pause ou arrêter une automatisation est réservé au Dirigeant. Vos collaborateurs voient la liste de ce qui s'exécute dans l'entreprise, sans pouvoir la changer.",
            },
            {
              kind: "question",
              question: "Vous voulez chaque matin la liste des devis sans réponse, des relances et des tâches en retard, sans dépenser de crédits. Quelle action ?",
              options: [
                "« Recevoir ce qui demande mon attention »",
                "« Refaire un travail de l'atelier »",
                "« Envoyer un résumé par e-mail »",
                "Aucune : il faut le demander à l'atelier chaque matin",
              ],
              reponse: 0,
              explication:
                "Elle regarde factures, devis, pistes, relances, congés et tâches en retard, sans IA ni crédit, et n'écrit que s'il y a quelque chose.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "programmer",
      title: "Programmer",
      summary: "Un nom, une action, un message relu, un horaire.",
      steps: [
        {
          id: "creer",
          title: "Programmer une automatisation",
          objective: "Créer une automatisation en ayant lu le message qu'elle enverra.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans Autopilot › Tâches, « Nouvelle automatisation ». Un « Nom », puis « Que doit-elle faire ? ». Les champs suivent l'action : « Qui prévenir », « Mot d'introduction », « Envoyer depuis »…",
            },
            {
              kind: "text",
              content:
                "« Quand ? » : « Tous les jours », « Du lundi au vendredi », « Une fois par semaine » ou « Une fois par mois » (jusqu'au 28), et l'heure — celle de votre fuseau. Puis « Programmer ».",
            },
            {
              kind: "key",
              title: "« Voir le message » avant de programmer",
              content:
                "Il compose le message tel qu'il partirait aujourd'hui, sur vos vraies données, sans rien envoyer : expéditeur, destinataires, objet, texte. Un client ne doit jamais découvrir une relance automatique en la recevant.",
            },
            {
              kind: "pitfall",
              title: "Plusieurs boîtes, aucune choisie",
              content:
                "« Envoyer depuis » propose les boîtes de l'entreprise. S'il y en a plusieurs, choisissez-la : l'écran refuse d'enregistrer sans. S'il n'y en a aucune, raccordez-en une d'abord.",
            },
            {
              kind: "exercice",
              id: "premiere-automatisation",
              titre: "Programmez votre point du matin",
              consigne:
                "Programmez « Recevoir ce qui demande mon attention » vers votre propre adresse, du lundi au vendredi à 8 h. Elle ne coûte aucun crédit, et n'écrit que s'il y a quelque chose à signaler.",
              gestes: [
                "Ouvrez Autopilot › Tâches, puis cliquez « Nouvelle automatisation ».",
                "« Nom » : « Mon point du matin ».",
                "« Que doit-elle faire ? » : « Recevoir ce qui demande mon attention ».",
                "« Qui prévenir » : votre adresse ; « Envoyer depuis » : votre boîte.",
                "« Voir le message » pour le relire.",
                "« Quand ? » : « Du lundi au vendredi », 08:00. Cliquez « Programmer ».",
              ],
              guide: "autopilot",
              verification: { base: "autopilot" },
            },
          ],
        },
        {
          id: "refaire",
          title: "Refaire un travail de l'atelier",
          objective: "Transformer une consigne réussie en tâche qui revient.",
          blocks: [
            {
              kind: "text",
              content:
                "Sous une conversation aboutie de l'atelier, « Le refaire automatiquement, chaque semaine » ouvre « Le refaire automatiquement » : « Une fois par semaine », « Tous les jours » ou « Du lundi au vendredi », l'heure, les destinataires (votre adresse préremplie) et la boîte d'envoi.",
            },
            {
              kind: "key",
              title: "La consigne, jamais la conversation",
              content:
                "Chaque passage repart de votre consigne, sur les données du jour. Rejouer la conversation rendrait les chiffres de la semaine passée. Le résultat arrive par e-mail, et chaque passage laisse sa trace dans l'atelier.",
            },
            {
              kind: "text",
              content:
                "Une tâche programmée travaille sans personne pour valider : un geste qui demanderait votre accord — un envoi à un client, par exemple — est refusé, pas mis en attente. Elle s'arrête et vous le dit.",
            },
            {
              kind: "prompt",
              label: "Une consigne qui se rejoue bien",
              content:
                "Liste les devis validés depuis plus de 15 jours sans réponse, avec le client, le montant et la date. Classe-les du plus gros au plus petit.",
            },
            {
              kind: "question",
              question: "Votre consigne programmée contient « et envoie la relance à chaque client ». Que se passe-t-il au passage du lundi ?",
              options: [
                "Les relances partent",
                "Elles attendent votre accord jusqu'au soir",
                "Elles sont mises en brouillon dans votre boîte",
                "L'envoi est refusé : personne ne valide, la tâche s'arrête et le dit",
              ],
              reponse: 3,
              explication:
                "Sans personne devant l'écran, un geste sensible est refusé. Programmez la préparation ; l'envoi reste votre geste, dans l'atelier ou la messagerie.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "suivre",
      title: "Suivre et corriger",
      summary: "L'historique, la pause, la modification, l'arrêt.",
      steps: [
        {
          id: "historique",
          title: "Lire l'historique",
          objective: "Savoir si une automatisation fonctionne, et pourquoi elle n'a pas tourné.",
          blocks: [
            {
              kind: "text",
              content:
                "Chaque ligne dit la prochaine exécution (ou « En pause »), l'état de la dernière — « Réussie », « Échouée », « En cours », « Ignorée » —, son coût et son plafond par jour. « Historique » détaille chaque exécution : « Prévue le », la durée, les crédits.",
            },
            {
              kind: "key",
              title: "« Ignorée » a toujours un motif",
              content:
                "Plafond quotidien atteint : l'exécution est passée, la suivante repartira demain. Crédits insuffisants : l'automatisation est mise en pause — rechargez, puis réactivez-la.",
            },
            {
              kind: "question",
              question: "L'historique affiche « Ignorée — Plafond quotidien atteint ». Que s'est-il passé ?",
              options: [
                "L'automatisation est arrêtée définitivement",
                "L'exécution est passée ; la suivante repartira demain",
                "Les crédits ont été débités sans résultat",
                "Le serveur était en panne",
              ],
              reponse: 1,
              explication:
                "Le plafond protège votre solde : au-delà, l'exécution du jour est sautée, sans débit. Rien n'est à recréer.",
            },
          ],
        },
        {
          id: "modifier",
          title: "Mettre en pause, modifier, arrêter",
          objective: "Changer une automatisation sans surprise.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur chaque ligne : « Modifier », « Mettre en pause » (ou « Réactiver »), « Arrêter définitivement ». À la reprise, la prochaine exécution est recalculée depuis maintenant : les occurrences manquées pendant la pause ne partent pas d'un coup.",
            },
            {
              kind: "text",
              content:
                "« Modifier » change le nom, les champs et l'horaire, pour la prochaine exécution ; les messages déjà envoyés ne sont pas affectés. L'action, elle, ne change pas. Une automatisation ne se répète pas plus souvent que toutes les 15 minutes.",
            },
            {
              kind: "pitfall",
              title: "Corriger l'automatisation d'un associé",
              content:
                "Une fois enregistrée, elle s'exécutera avec VOS droits et sous VOTRE nom — l'écran le rappelle. Prévenez la personne qui l'avait créée.",
            },
            {
              kind: "key",
              title: "Arrêter, c'est pour de bon",
              content:
                "Une automatisation arrêtée garde son historique, mais ne peut plus être réactivée. Pour une absence, une saison creuse : « Mettre en pause ».",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un commercial vous demande pourquoi il ne voit pas « Nouvelle automatisation ». Que lui répondez-vous ?",
      options: [
        "Son forfait est différent du vôtre",
        "Créer une automatisation est réservé au Dirigeant ; il voit la liste de ce qui tourne",
        "Il doit d'abord raccorder une boîte",
        "Il doit vider le cache de son navigateur",
      ],
      answerIndex: 1,
      explanation:
        "Créer, modifier, mettre en pause et arrêter sont des gestes de Dirigeant. Le salarié, lui, peut travailler avec l'atelier.",
    },
    {
      id: "q2",
      question: "Vous allez programmer une alerte qui écrira à votre comptable chaque lundi. Que faites-vous avant « Programmer » ?",
      options: [
        "Rien : vous lirez le premier envoi lundi",
        "Vous l'envoyez d'abord à un client pour tester",
        "« Voir le message » : il est composé sur les données du jour, sans rien envoyer",
        "Vous demandez à l'atelier de deviner le texte",
      ],
      answerIndex: 2,
      explanation:
        "L'aperçu montre le message tel qu'il partirait aujourd'hui — expéditeur, destinataires, objet, texte. C'est là qu'on corrige, pas après le premier envoi.",
    },
    {
      id: "q3",
      question: "Une consigne d'atelier vous donne chaque fois un bon point sur les affaires. Vous la voulez chaque lundi matin. Que faites-vous ?",
      options: [
        "« Le refaire automatiquement, chaque semaine », sous la conversation",
        "Vous recopiez la réponse dans un « Envoyer un résumé par e-mail »",
        "Vous rouvrez la même conversation chaque lundi",
        "Vous créez une relance dans le CRM",
      ],
      answerIndex: 0,
      explanation:
        "La consigne est rejouée chaque semaine sur les données du jour, et le résultat arrive par e-mail. Un résumé recopié resterait figé sur les chiffres d'aujourd'hui.",
    },
    {
      id: "q4",
      question: "Vous fermez trois semaines en août et mettez vos automatisations en pause. Au retour, vous cliquez « Réactiver ». Que se passe-t-il ?",
      options: [
        "Les trois semaines d'envois partent d'un coup",
        "Il faut recréer chaque automatisation",
        "Elles repartent à la date de la pause",
        "Elles repartent à leur prochaine échéance, sans rattraper ce qui a été manqué",
      ],
      answerIndex: 3,
      explanation:
        "La reprise recalcule la prochaine exécution depuis maintenant. Rien ne s'accumule pendant la pause.",
    },
    {
      id: "q5",
      question: "Votre solde de crédits est épuisé un mercredi. Que devient l'automatisation qui « Refait un travail de l'atelier » ?",
      options: [
        "Elle tourne à découvert",
        "Elle est mise en pause, avec le motif ; vous rechargez puis la réactivez",
        "Elle est supprimée",
        "Elle échoue chaque nuit jusqu'à la recharge",
      ],
      answerIndex: 1,
      explanation:
        "Plutôt qu'échouer chaque nuit, elle se met en pause et le dit dans l'historique. Elle ne repart qu'une fois réactivée.",
    },
    {
      id: "q6",
      question: "Vous corrigez l'objet d'une automatisation créée par votre associée, puis vous enregistrez. Qu'est-ce qui change ?",
      options: [
        "Seulement l'objet",
        "Elle passe en pause",
        "Elle s'exécutera désormais avec vos droits et sous votre nom",
        "Les messages déjà envoyés sont corrigés",
      ],
      answerIndex: 2,
      explanation:
        "Modifier reprend l'automatisation à son compte — l'écran le rappelle. La modification vaut pour la prochaine exécution ; ce qui est parti reste parti.",
    },
    {
      id: "q7",
      question: "Une automatisation ne sert plus cet hiver, mais resservira au printemps. Que faites-vous ?",
      options: [
        "« Mettre en pause », puis « Réactiver » au printemps",
        "« Arrêter définitivement »",
        "Vous la laissez tourner",
        "Vous lui donnez une date au 31 décembre",
      ],
      answerIndex: 0,
      explanation:
        "Une automatisation arrêtée garde son historique mais ne se réactive plus. La pause est faite pour cela.",
    },
    {
      id: "q8",
      question: "Vous voulez qu'une automatisation vérifie les impayés toutes les cinq minutes. Que dit NØDE OS ?",
      options: [
        "C'est accepté, au prix de 1 crédit par exécution",
        "C'est accepté la nuit seulement",
        "C'est accepté si le plafond est relevé",
        "C'est refusé : pas plus souvent que toutes les 15 minutes — et l'écran propose au plus « Tous les jours »",
      ],
      answerIndex: 3,
      explanation:
        "En dessous de quinze minutes, ce n'est plus une automatisation, c'est du bruit. Une alerte quotidienne suffit à ne laisser filer aucun impayé.",
    },
  ],
};
