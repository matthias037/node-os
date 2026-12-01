import type { Course } from "./types";

/**
 * Discuter en équipe avec NØDE Discussions — ouvert à tous le 23/10/2026.
 *
 * Les MOTS DE L'ÉCRAN, relevés dans le code (`components/discussions/espace.tsx`,
 * `formulaire-discussion.tsx`) : « Nouvelle discussion », « Nom », « Projet
 * (facultatif) », « Personnes », « Je choisis », « Toute l'équipe », « Ouvrir
 * la discussion », « Régler la discussion », « Archiver la discussion ».
 *
 * ⚠️  Ce que l'outil NE fait PAS, à ne jamais enseigner : joindre un fichier,
 *     appeler, notifier hors de l'écran. Et le Dirigeant voit TOUT : une
 *     discussion à quelques personnes n'est pas privée pour lui.
 */
export const DISCUSSIONS_COURSE: Course = {
  id: "logiciel-discussions",
  title: "Discuter en équipe, projet par projet",
  outcome:
    "Ouvrir la discussion d'un chantier, la rattacher à son projet, choisir qui en fait partie, et l'archiver une fois le travail fini.",
  level: "Débutant",
  duration: "10 min",
  requiredFeature: "discussions",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    {
      id: "principe",
      title: "Le principe",
      summary: "Une discussion par chantier, avec les personnes qui y travaillent.",
      steps: [
        {
          id: "qui-voit",
          title: "Qui voit quoi",
          objective: "Savoir qui lit une discussion avant d'y écrire.",
          blocks: [
            {
              kind: "text",
              content:
                "Une discussion a un nom, un projet si vous le voulez, et des personnes. « Toute l'équipe » l'ouvre à tous ; « Je choisis » la réserve aux personnes cochées : les autres salariés ne la voient pas dans leur liste.",
            },
            {
              kind: "key",
              title: "Le Dirigeant voit toutes les discussions",
              content:
                "L'écran le rappelle sous la liste des personnes. Une discussion à quelques personnes n'est pas une conversation privée : écrivez-y ce qui concerne le travail.",
            },
            {
              kind: "question",
              question: "Vous ouvrez une discussion avec Karim seulement. Sophie, une collègue, la voit-elle ?",
              options: ["Oui, comme toutes les discussions", "Non, elle n'apparaît pas dans sa liste", "Oui, mais sans pouvoir y écrire"],
              reponse: 1,
              explication: "Seules les personnes cochées la voient — et le Dirigeant, qui voit toutes les discussions de l'entreprise.",
            },
          ],
        },
      ],
    },
    {
      id: "ouvrir",
      title: "Ouvrir une discussion",
      summary: "Un nom, un projet, les personnes.",
      steps: [
        {
          id: "nouvelle",
          title: "La discussion d'un chantier",
          objective: "Ouvrir une discussion rattachée à son projet, avec les bonnes personnes.",
          blocks: [
            {
              kind: "text",
              content:
                "Cliquez « Nouvelle discussion ». Donnez un nom qui se reconnaît (« Chantier Dupont — toiture »), choisissez le projet dans la liste si le chantier en a un, puis cochez les personnes. Vous êtes toujours dedans. « Ouvrir la discussion » : elle est prête.",
            },
            {
              kind: "pitfall",
              title: "Tout mettre dans « Toute l'équipe »",
              content:
                "Chacun reçoit alors ce qui ne le concerne pas, et ne lit plus rien. Une discussion par chantier, avec ceux qui y travaillent, se lit jusqu'au bout.",
            },
            {
              kind: "exercice",
              id: "ouvrir-discussion",
              titre: "Ouvrez la discussion d'un vrai chantier",
              consigne: "Ouvrez une discussion pour un chantier ou un projet en cours, avec au moins une autre personne qui y travaille.",
              gestes: [
                "Ouvrez Discussions, puis « Nouvelle discussion ».",
                "Écrivez le nom du chantier ; choisissez son projet s'il en a un.",
                "Dans « Personnes », gardez « Je choisis » et cochez un collègue.",
                "Cliquez « Ouvrir la discussion ».",
              ],
              ecran: { href: "/discussions", libelle: "Ouvrir Discussions" },
              verification: { base: "discussions" },
            },
          ],
        },
        {
          id: "regler",
          title: "Régler et archiver",
          objective: "Ajouter quelqu'un, et ranger une discussion terminée.",
          blocks: [
            {
              kind: "text",
              content:
                "Celui qui a ouvert la discussion la règle, avec le bouton de réglage en haut à droite : changer le nom, le projet, ajouter ou retirer une personne. Une personne retirée ne la voit plus.",
            },
            {
              kind: "text",
              content:
                "Le chantier est fini ? « Archiver la discussion » : elle sort de la liste. Ses messages ne sont pas effacés.",
            },
            {
              kind: "question",
              question: "Le chantier Dupont est terminé. Que faites-vous de sa discussion ?",
              options: ["Vous effacez chaque message", "Vous la laissez en haut de la liste", "Vous l'archivez : elle sort de la liste, ses messages restent"],
              reponse: 2,
              explication: "L'archive range la discussion sans perdre l'historique du chantier.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un nouveau compagnon rejoint le chantier Dupont. Comment lui ouvrir la discussion ?",
      options: [
        "Il la demande au support",
        "Celui qui a ouvert la discussion l'ajoute dans ses réglages",
        "Il la crée de nouveau, sous le même nom",
        "Rien : tout le monde voit toutes les discussions",
      ],
      answerIndex: 1,
      explanation: "Le réglage de la discussion permet d'ajouter ou de retirer une personne ; elle la voit aussitôt.",
    },
    {
      id: "q2",
      question: "Vous voulez parler d'une augmentation avec un collègue, en toute confidentialité. Discussions convient-il ?",
      options: [
        "Oui, en ne cochant que lui",
        "Oui, en l'archivant ensuite",
        "Non : le Dirigeant voit toutes les discussions de l'entreprise",
        "Oui, si le projet est vide",
      ],
      answerIndex: 2,
      explanation: "Une discussion à quelques personnes reste lisible par le Dirigeant. Ce n'est pas un canal privé.",
    },
    {
      id: "q3",
      question: "Vous ouvrez une discussion sans cocher personne d'autre que vous, en « Je choisis ». Qui la voit ?",
      options: ["Vous, et le Dirigeant", "Toute l'équipe", "Personne, pas même vous", "Seulement vous, pas le Dirigeant"],
      answerIndex: 0,
      explanation: "Vous êtes toujours dans votre discussion, et le Dirigeant voit tout. Les autres salariés ne la voient pas.",
    },
    {
      id: "q4",
      question: "Votre discussion n'apparaît plus dans la liste d'un collègue. Pourquoi, le plus souvent ?",
      options: [
        "Une panne de la messagerie",
        "Il a été retiré des personnes de la discussion",
        "Il a trop de discussions",
        "Les discussions s'effacent au bout d'un mois",
      ],
      answerIndex: 1,
      explanation: "Une personne retirée ne voit plus la discussion. Rien ne s'efface tout seul.",
    },
    {
      id: "q5",
      question: "Un client vous envoie un plan en PDF pour le chantier. Où le partager avec l'équipe ?",
      options: [
        "En pièce jointe dans la discussion",
        "En l'enregistrant dans la discussion par glisser-déposer",
        "Discussions ne prend pas de fichier : partagez-le par la messagerie ou le projet",
        "En le dictant à l'assistant de la discussion",
      ],
      answerIndex: 2,
      explanation: "Discussions ne joint pas encore de fichier. Le message reste le bon endroit pour dire où le trouver.",
    },
    {
      id: "q6",
      question: "Écrire dans une discussion consomme-t-il des crédits ?",
      options: ["Oui, un crédit par message", "Non, aucun", "Seulement au-delà de cent messages", "Seulement dans une discussion rattachée à un projet"],
      answerIndex: 1,
      explanation: "Aucun message n'est envoyé à une intelligence artificielle : Discussions ne consomme rien.",
    },
  ],
};
