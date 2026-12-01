import type { Course } from "./types";

/**
 * L'IA dans votre métier — ce que les assistants de NØDE OS font, logiciel par
 * logiciel.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • des USAGES RÉELS, relevés dans le code : les demandes que proposent les
 *     visites des assistants (`config/visites.ts` : « Importe en pistes le
 *     tableau que je joins », « Votre tarif devient des articles », « Qui est
 *     absent cette semaine ? »), l'assistant de NØDE Mail et les Sessions IA
 *     tels que le journal des Nouveautés les décrit (`config/nouveautes.ts`) ;
 *   • deux EXERCICES vérifiés : une vraie tâche confiée à l'assistant d'un
 *     logiciel, un vrai texte rédigé dans votre ton par la Conversation IA ;
 *   • des QUESTIONS ÉCLAIR, et un examen en SITUATIONS.
 *
 * Retiré parce que faux ou introuvable : un « copilote des Projets » qui lirait
 * les feuilles de temps, « la citation exacte » cliquable des comptes rendus,
 * le « copilote » de la messagerie qui rédigerait une relance en 70 mots. Le
 * cours est ouvert à tout forfait qui a la Conversation IA : ce qui dépend d'un
 * logiciel est dit « si votre forfait le comprend ».
 */
export const IA_METIERS: Course = {
  id: "ia-metiers",
  title: "L'IA dans votre métier",
  outcome:
    "Confier aux assistants de NØDE OS les tâches de votre métier qu'ils font bien — prospecter, importer, répondre, résumer — et garder pour vous ce qui engage.",
  level: "Intermédiaire",
  duration: "40 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "ia",
  prerequisiteIds: ["ia-demander", "ia-verifier"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "vente",
      title: "Vendre",
      summary: "Faire des pistes d'un fichier, trouver des prospects, préparer un rendez-vous.",
      steps: [
        {
          id: "pistes",
          title: "Un fichier devient des pistes",
          objective: "Confier à l'assistant du CRM le travail de saisie et de recherche.",
          blocks: [
            {
              kind: "text",
              content:
                "L'assistant du CRM s'ouvre par le bouton rond, en bas à droite. Une liste de contacts dans Excel ? Joignez-la avec le trombone et écrivez « Importe en pistes le tableau que je joins » : il lit vos colonnes et prépare les fiches.",
            },
            {
              kind: "text",
              content:
                "Il sait aussi prospecter : « les entreprises du bâtiment à 10 km de Bayeux » interroge le registre officiel des entreprises, et écarte celles qui sont déjà dans votre CRM.",
            },
            {
              kind: "key",
              title: "Il prépare, vous validez",
              content:
                "Avant de créer quoi que ce soit, il montre ce qu'il va faire sur une carte « Votre accord est nécessaire ». Rien n'est créé avant votre « Faire ».",
            },
            {
              kind: "question",
              question: "Vous avez 300 contacts de salon dans un fichier Excel. Le plus rapide ?",
              options: [
                "Les saisir un par un dans CRM › Pistes",
                "Joindre le fichier à l'assistant du CRM et lui demander de l'importer en pistes",
                "Copier le tableau dans la Conversation IA",
                "Les envoyer au support",
              ],
              reponse: 1,
              explication:
                "L'assistant du CRM lit le fichier (4 Mo au plus) et prépare les pistes ; vous validez avant qu'elles soient créées. La Conversation IA, elle, ne crée pas de fiches.",
            },
          ],
        },
        {
          id: "preparer",
          title: "Préparer un rendez-vous, écrire à un prospect",
          objective: "Faire préparer un rendez-vous ou un premier message à partir de vos fiches.",
          blocks: [
            {
              kind: "text",
              content:
                "L'assistant lit les pistes, les affaires et leurs notes avec vos droits. Demandez-lui une fiche de préparation : ce qui est connu, ce qui manque, les questions à poser.",
            },
            {
              kind: "prompt",
              label: "Préparer un rendez-vous",
              content:
                "À partir de l'affaire Menuiseries Lefèvre et de ses notes, prépare une fiche d'une page : ce qu'on sait, ce qui manque, trois questions à poser. N'utilise que ce qui est dans la fiche.",
            },
            {
              kind: "text",
              content:
                "Si votre forfait comprend NØDE Mail, son assistant cherche sur le web les adresses e-mail manquantes de vos pistes, puis prépare un brouillon. L'envoi reste votre décision.",
            },
            {
              kind: "pitfall",
              title: "Lui demander de deviner",
              content:
                "Une fiche presque vide donne une préparation presque vide — ou inventée, si vous lui demandez de compléter. Ce qui n'est écrit nulle part ne doit pas entrer dans un message.",
            },
            {
              kind: "exercice",
              id: "tache-assistant",
              titre: "Confiez une vraie tâche de votre métier à l'assistant",
              consigne:
                "Dans le logiciel où vous travaillez, confiez à l'assistant une tâche réelle : préparer un rendez-vous, lister des relances, répondre à une question sur vos fiches. Compter deux à quatre crédits.",
              gestes: [
                "Ouvrez votre logiciel (CRM, gestion, RH…) et cliquez le bouton rond de l'assistant, en bas à droite.",
                "Écrivez la tâche comme à un collègue, avec le nom du client ou du dossier.",
                "Lisez sa réponse ; s'il propose un geste, lisez la carte « Votre accord est nécessaire ».",
                "« Faire » si c'est juste, « Ne pas faire » sinon — ou écrivez la correction.",
              ],
              guide: "assistant",
              verification: { base: "assistant" },
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "gestion",
      title: "Gérer",
      summary: "Le tarif, les tâches, l'équipe : ce que les assistants de la gestion font pour vous.",
      steps: [
        {
          id: "importer",
          title: "Votre tarif devient des articles",
          objective: "Faire entrer un tarif ou un planning existant sans ressaisie.",
          blocks: [
            {
              kind: "text",
              content:
                "Si votre forfait comprend la gestion, son assistant fait des articles de votre tarif Excel : joignez-le et écrivez « Crée les articles du tableau que je joins ». Clients et fournisseurs s'importent de même.",
            },
            {
              kind: "text",
              content:
                "Dans les projets, « Crée les tâches du tableau que je joins » fait une tâche de chaque ligne de votre planning. Le trombone accepte un tableau ou un document, 4 Mo au plus, quatre fichiers à la fois.",
            },
            {
              kind: "key",
              title: "Le logiciel chiffre, l'assistant rédige",
              content:
                "Un devis se calcule dans la gestion, à partir des articles et de leurs prix. L'assistant peut rédiger le message d'envoi ou la réponse à une objection ; le prix vient du devis, jamais de sa phrase.",
            },
            {
              kind: "question",
              question: "Un client demande une variante sans la pose. Comment obtenir son prix ?",
              options: [
                "Demander à l'assistant d'estimer la différence",
                "Demander à la Conversation IA un prix moyen",
                "Créer la variante dans le devis : le logiciel la chiffre",
                "Retirer 15 % au jugé",
              ],
              reponse: 2,
              explication:
                "Un prix écrit dans un message est un engagement. Il vient du devis, calculé par le logiciel à partir de vos articles.",
            },
          ],
        },
        {
          id: "rh",
          title: "Les questions de l'équipe",
          objective: "Interroger l'assistant RH sur les congés et les absences.",
          blocks: [
            {
              kind: "text",
              content:
                "L'assistant RH répond à « Qui est absent cette semaine ? » en lisant vos congés. Il répond aussi sur les absences et les notes de frais.",
            },
            {
              kind: "pitfall",
              title: "Lui faire importer des salariés",
              content:
                "Il ne le fait pas, et c'est voulu : une fiche de salarié engage une personne. Elle se crée à la main, dans RH.",
            },
            {
              kind: "question",
              question: "Vous préparez le planning de la semaine prochaine. Quelle demande poser à l'assistant RH ?",
              options: [
                "« Qui est absent la semaine prochaine ? »",
                "« Ajoute les salariés de ce tableau »",
                "« Valide les congés en attente »",
                "« Décide qui doit venir samedi »",
              ],
              reponse: 0,
              explication:
                "Il lit vos congés et répond. Créer des salariés depuis un tableur lui est refusé ; décider qui vient reste votre travail.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "ecrire",
      title: "Réunir, écrire, étudier",
      summary: "Les réunions résumées, les textes dans votre ton, et les outils qui vont plus loin.",
      steps: [
        {
          id: "reunions",
          title: "De la réunion au compte rendu",
          objective: "Enregistrer une réunion dans les règles et relire son compte rendu.",
          blocks: [
            {
              kind: "text",
              content:
                "Si votre forfait comprend les Sessions IA : « Nouvel enregistrement », le type (réunion, entretien, audit), puis cochez « J'atteste avoir informé les participants » — sans cette case, l'enregistrement ne démarre pas.",
            },
            {
              kind: "text",
              content:
                "Le compte rendu se lit sujet par sujet. Chaque point renvoie au passage de l'enregistrement qui le dit : écoutez-le avant de diffuser. Une suite devient une tâche, une relance, un message, un devis ou une piste.",
            },
            {
              kind: "pitfall",
              title: "Diffuser sans relire",
              content:
                "Un responsable mal attribué ou une échéance devinée deviennent des engagements dès que le compte rendu circule. Deux minutes de relecture évitent deux semaines de malentendu.",
            },
          ],
        },
        {
          id: "ton",
          title: "Écrire dans votre ton",
          objective: "Obtenir de la Conversation IA un texte qui ressemble à votre entreprise.",
          blocks: [
            {
              kind: "text",
              content:
                "Un modèle a un style par défaut : superlatifs, listes de trois, « n'hésitez pas ». On l'en sort par l'exemple — deux textes que vous avez écrits — et par des interdictions écrites.",
            },
            {
              kind: "prompt",
              label: "Un texte dans votre ton",
              content:
                "Voici deux textes que nous avons écrits : [textes]. Dans le même ton, rédige la présentation de notre nouvelle offre en 120 mots. Interdit : superlatifs, « solution », « n'hésitez pas », points d'exclamation.",
            },
            {
              kind: "exercice",
              id: "texte-votre-ton",
              titre: "Faites rédiger un vrai texte dans votre ton",
              consigne:
                "Dans la Conversation IA, collez deux textes que vous avez écrits, puis demandez un texte dont vous avez réellement besoin, dans le même ton. Relisez-le avec la grille. Compter un ou deux crédits.",
              gestes: [
                "Ouvrez la Conversation IA, puis « Nouvelle discussion ».",
                "Collez deux textes à vous : un e-mail, une page de votre site.",
                "Demandez le texte voulu, sa longueur, et ce qui est interdit.",
                "Relisez : faits, chiffres, engagements. Retirez les tics qui restent.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
          ],
        },
        {
          id: "plus-loin",
          title: "Plus loin, selon votre forfait",
          objective: "Savoir quel outil choisir pour une étude de marché ou des relances en série.",
          blocks: [
            {
              kind: "text",
              content:
                "NØDE MarketSeek fait une étude de marché à partir de pages réellement lues : chaque chiffre porte sa référence. NØDE Growth Engine envoie des séquences de relance depuis votre boîte, et s'arrête quand la personne répond.",
            },
            {
              kind: "text",
              content:
                "Tous deux sont compris à partir du forfait Pro Business. Le coût d'une étude en crédits est affiché avant de la lancer, et remboursé si elle échoue.",
            },
            {
              kind: "question",
              question: "Vingt devis sans réponse appellent la même relance. Quel outil ?",
              options: [
                "Vingt conversations avec la Conversation IA",
                "Un compte rendu de Sessions IA",
                "Une étude MarketSeek",
                "Une séquence Growth Engine, qui s'arrête dès qu'un client répond",
              ],
              reponse: 3,
              explication:
                "Une même relance pour vingt destinataires, c'est une séquence : écrite et relue une fois, elle s'arrête pour chacun dès qu'il répond.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous reprenez le fichier de prospects de votre prédécesseur, 800 lignes. Que faites-vous ?",
      options: [
        "Vous le joignez à l'assistant du CRM : « Importe en pistes le tableau que je joins », puis vous validez",
        "Vous le collez dans la Conversation IA pour qu'elle crée les pistes",
        "Vous saisissez les 50 premiers à la main",
        "Vous le confiez à Growth Engine",
      ],
      answerIndex: 0,
      explanation:
        "L'assistant du CRM lit vos colonnes et prépare les pistes ; rien n'est créé avant votre accord. La Conversation IA ne crée pas de fiches.",
    },
    {
      id: "q2",
      question: "Vous cherchez des prospects du bâtiment autour de votre agence. Que demander à l'assistant du CRM ?",
      options: [
        "« Invente-moi dix prospects plausibles »",
        "« Trouve les entreprises du bâtiment à 10 km de chez nous » : il interroge le registre officiel",
        "« Écris à toutes les entreprises de France »",
        "Rien : il ne sait pas chercher",
      ],
      answerIndex: 1,
      explanation:
        "Il interroge le registre officiel des entreprises par métier et par distance, et écarte celles déjà dans votre CRM.",
    },
    {
      id: "q3",
      question: "L'assistant prépare votre rendez-vous, mais la fiche du client ne contient presque rien. Sa préparation vaut…",
      options: [
        "Autant qu'une autre : il connaît le secteur",
        "Plus, s'il est au niveau « Expert »",
        "Ce que vaut la fiche : complétez-la, ou ne lui demandez pas de deviner",
        "Une recherche web complète",
      ],
      answerIndex: 2,
      explanation:
        "Il travaille à partir de vos fiches. Lui demander de compléter ce qui manque, c'est lui demander d'inventer.",
    },
    {
      id: "q4",
      question: "Un client demande « le même devis, sans la pose ». Où se fait le nouveau prix ?",
      options: [
        "Dans la réponse de l'assistant",
        "Dans la Conversation IA",
        "Dans Growth Engine",
        "Dans le devis, où le logiciel calcule à partir de vos articles",
      ],
      answerIndex: 3,
      explanation:
        "Le logiciel chiffre, l'assistant rédige. Un prix proposé à la phrase par un modèle est un engagement sans calcul.",
    },
    {
      id: "q5",
      question: "Vous voulez enregistrer la réunion de chantier de demain. Que faut-il avant de démarrer ?",
      options: [
        "Un micro externe",
        "Informer les participants et cocher l'attestation, sans quoi l'enregistrement ne démarre pas",
        "L'accord écrit de chaque participant par e-mail",
        "Rien de particulier",
      ],
      answerIndex: 1,
      explanation:
        "« J'atteste avoir informé les participants » est obligatoire. Enregistrer quelqu'un à son insu est puni par la loi.",
    },
    {
      id: "q6",
      question: "Le compte rendu d'une réunion attribue une action à Paul. Vous doutez. Que faites-vous ?",
      options: [
        "Vous écoutez le passage de l'enregistrement auquel ce point renvoie",
        "Vous le diffusez, Paul corrigera",
        "Vous le supprimez",
        "Vous demandez à la Conversation IA",
      ],
      answerIndex: 0,
      explanation:
        "Chaque point du compte rendu renvoie au passage qui le dit. C'est la vérification, et elle prend une minute.",
    },
    {
      id: "q7",
      question: "Les textes que la Conversation IA vous propose « sonnent IA ». Le meilleur remède ?",
      options: [
        "Demander un ton « moderne et dynamique »",
        "Passer à un niveau plus puissant",
        "Lui donner deux textes que vous avez écrits, et lui interdire les tics par écrit",
        "Demander dix versions",
      ],
      answerIndex: 2,
      explanation:
        "L'exemple donne le ton mieux qu'un adjectif, et les interdictions retirent les formules par défaut. La relecture fait le reste.",
    },
    {
      id: "q8",
      question: "Un collègue veut que l'assistant RH crée les fiches des cinq saisonniers à partir d'un tableau. Que lui dites-vous ?",
      options: [
        "C'est possible avec le trombone",
        "C'est possible au niveau « Expert »",
        "Il faut passer par la Conversation IA",
        "L'assistant ne crée pas de salariés depuis un tableur : la fiche se crée à la main, dans RH",
      ],
      answerIndex: 3,
      explanation:
        "Une fiche de salarié engage une personne : l'import le refuse. L'assistant RH répond, en revanche, sur les congés et les absences.",
    },
  ],
};
