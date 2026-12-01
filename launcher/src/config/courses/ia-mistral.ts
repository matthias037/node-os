import type { Course } from "./types";

/**
 * Mistral AI — le fournisseur des modèles de NØDE OS.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • une ERREUR retirée : la version précédente disait que NØDE OS masque
 *     « noms, adresses, téléphones, e-mails ». Le bouclier masque les e-mails,
 *     les téléphones, les IBAN et les clés d'API — pas les noms ni les adresses
 *     (`lib/privacy/pii.ts`, `config/confiance.ts`) ;
 *   • les niveaux et leurs modèles relus dans `config/modeles-ia.ts` et
 *     `types/conversation-types.ts` : « Rapide », « Standard », « Expert » pour
 *     les assistants ; « Automatique », « Rapide », « Approfondi », « Codestral »
 *     dans la Conversation IA ; et le prix suit le modèle qui a répondu ;
 *   • ce que NØDE OS garde, à côté de ce que Mistral garde : une conversation
 *     s'efface 30 jours après son dernier message, sauf épinglée, et le
 *     Dirigeant peut la lire (`lib/orchestrator/response-synthesizer.ts`) ;
 *   • un EXERCICE dans la vraie Conversation IA ; des QUESTIONS ÉCLAIR ; un
 *     examen en SITUATIONS.
 *
 * Les affirmations sur Mistral lui-même renvoient à ce que Mistral publie
 * (blocs `source`) : si ses règles changent, ce sont les liens qui font foi.
 */
export const IA_MISTRAL: Course = {
  id: "ia-mistral",
  title: "Mistral AI, le modèle de NØDE OS",
  outcome:
    "Savoir qui fournit l'IA de NØDE OS, ce qui part chez lui et ce qui n'y part pas, combien de temps c'est gardé, et quel modèle travaille pour vous.",
  level: "Débutant",
  duration: "30 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "ia",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "qui",
      title: "Qui est Mistral AI",
      summary: "Une entreprise française, des modèles ouverts, un sous-traitant déclaré.",
      steps: [
        {
          id: "entreprise",
          title: "Une entreprise française, des modèles ouverts",
          objective: "Situer Mistral AI : qui, où, et ce qu'il publie.",
          blocks: [
            {
              kind: "text",
              content:
                "Mistral AI est une entreprise française, fondée en 2023 à Paris. Elle publie une partie de ses modèles « à poids ouverts » — téléchargeables et examinables — et propose les autres par son interface de programmation (API) et par son assistant grand public, Le Chat.",
            },
            {
              kind: "key",
              title: "NØDE OS n'est pas Le Chat",
              content:
                "NØDE OS appelle les modèles par l'API, depuis ses serveurs, jamais depuis votre navigateur. Les règles de Le Chat, distinctes, ne s'appliquent pas ici.",
            },
            {
              kind: "source",
              label: "Mistral AI — « About »",
              url: "https://mistral.ai/about",
              note: "Qui est Mistral AI, et ses produits (Le Chat, la plateforme pour développeurs).",
            },
            {
              kind: "source",
              label: "Mistral — vue d'ensemble des modèles et de leurs licences",
              url: "https://docs.mistral.ai/getting-started/models/models_overview/",
              note: "La liste à jour des modèles, avec la licence de chacun.",
            },
          ],
        },
        {
          id: "sous-traitant",
          title: "Un sous-traitant déclaré",
          objective: "Expliquer à un client où sont traitées les demandes faites à l'IA.",
          blocks: [
            {
              kind: "text",
              content:
                "NØDE OS est hébergé en France, chez Hostinger, avec une base de données par entreprise. Mistral AI figure dans sa liste publique de sous-traitants : il traite les demandes adressées aux assistants et la transcription des réunions, sur des serveurs de l'Union européenne.",
            },
            {
              kind: "text",
              content:
                "Quand la recherche web est activée, ce sont les mots de la recherche qui partent vers des moteurs de recherche, depuis le serveur de NØDE OS : ni votre compte, ni l'adresse IP de votre poste ne les accompagnent.",
            },
            {
              kind: "source",
              label: "NØDE OS — la liste des sous-traitants",
              url: "https://node-os.fr/sous-traitants",
              note: "Chaque sous-traitant, son rôle, les données qu'il voit et son pays.",
            },
            {
              kind: "question",
              question: "Un client vous demande : « Votre IA, c'est ChatGPT ? » Que répondez-vous ?",
              options: [
                "Oui, comme tout le monde",
                "Non : des modèles de Mistral AI, entreprise française, appelés par leur API depuis les serveurs de NØDE OS",
                "C'est Le Chat de Mistral",
                "Un modèle qui tourne sur votre ordinateur",
              ],
              reponse: 1,
              explication:
                "Le fournisseur est Mistral AI, déclaré comme sous-traitant. NØDE OS passe par l'API, pas par Le Chat, et rien ne tourne sur votre poste.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "donnees",
      title: "Vos données chez Mistral",
      summary: "Pas d'entraînement, ce qui est masqué avant l'envoi, et combien de temps tout est gardé.",
      steps: [
        {
          id: "entrainement",
          title: "Pas d'entraînement sur vos données",
          objective: "Répondre à la question que tout le monde pose : « l'IA apprend-elle de nos documents ? »",
          blocks: [
            {
              kind: "text",
              content:
                "Non. Ce que vous confiez aux assistants de NØDE OS ne sert à entraîner aucun modèle : c'est l'engagement inscrit dans la liste des sous-traitants. Pour son API, Mistral décrit lui-même comment l'utilisation des données pour l'entraînement se refuse.",
            },
            {
              kind: "key",
              title: "Ce qu'il faut retenir",
              content:
                "Vos devis, vos réunions et vos clients ne rendent pas le modèle « plus intelligent » pour quelqu'un d'autre.",
            },
            {
              kind: "source",
              label: "Mistral — « Puis-je m'opposer à l'utilisation de mes données pour l'entraînement ? »",
              url: "https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training",
              note: "Les règles de l'API et celles de Le Chat, qui sont distinctes.",
            },
            {
              kind: "source",
              label: "Mistral — accord de traitement des données (DPA)",
              url: "https://legal.mistral.ai/terms/data-processing-addendum",
              note: "Le cadre contractuel RGPD entre Mistral et ses clients professionnels.",
            },
          ],
        },
        {
          id: "masque",
          title: "Ce qui est masqué avant l'envoi — et ce qui ne l'est pas",
          objective: "Savoir exactement quelles données NØDE OS masque avant qu'une demande parte.",
          blocks: [
            {
              kind: "text",
              content:
                "Avant l'envoi, NØDE OS remplace les adresses e-mail, les numéros de téléphone, les IBAN et les clés d'API par des jetons. Le modèle travaille sur ces jetons ; NØDE OS remet les vraies valeurs dans la réponse. En cas de doute, l'envoi est refusé plutôt que tenté.",
            },
            {
              kind: "pitfall",
              title: "Croire que tout est masqué",
              content:
                "Les noms de personnes et les adresses postales partent tels quels. Et l'audio d'une réunion part tel quel pour être transcrit : c'est pourquoi l'enregistrement exige le consentement des participants.",
            },
            {
              kind: "question",
              question: "Vous collez dans une demande : « Relancer Claire Martin, 06 12 34 56 78, claire@exemple.fr ». Que reçoit Mistral ?",
              options: [
                "Tout en clair",
                "Rien : la demande est bloquée",
                "Le nom en clair ; le téléphone et l'e-mail remplacés par des jetons",
                "Tout masqué, nom compris",
              ],
              reponse: 2,
              explication:
                "Le bouclier masque e-mails, téléphones, IBAN et clés d'API — pas les noms. Ne collez donc que les noms dont la tâche a besoin.",
            },
          ],
        },
        {
          id: "conservation",
          title: "Combien de temps, et qui peut lire",
          objective: "Dire combien de temps une demande est gardée, chez Mistral et dans NØDE OS.",
          blocks: [
            {
              kind: "text",
              content:
                "Chez Mistral : il indique conserver les entrées et sorties de son API pendant trente jours, pour surveiller les abus, puis les supprimer. Dans NØDE OS : une conversation avec un assistant s'efface 30 jours après son dernier message, sauf si vous l'épinglez.",
            },
            {
              kind: "key",
              title: "Qui lit vos conversations",
              content:
                "Vous, et le Dirigeant de votre entreprise : le partage des conversations est actif par défaut, et aucun écran ne le coupe encore. NØDE n'y accède que pour une demande de support ou un incident de sécurité, avec votre accord, sauf obligation légale.",
            },
            {
              kind: "source",
              label: "Mistral — « Combien de temps mes entrées et sorties sont-elles conservées ? »",
              url: "https://help.mistral.ai/en/articles/156207-how-long-are-model-inputs-or-outputs-stored-on-mistral-ai-servers",
              note: "La durée de conservation, et sa raison.",
            },
            {
              kind: "source",
              label: "NØDE OS — politique de confidentialité",
              url: "https://node-os.fr/politique-confidentialite",
              note: "Chaque donnée, sa finalité et sa durée ; qui peut lire les conversations.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "modeles",
      title: "Les modèles qui travaillent pour vous",
      summary: "Des niveaux plutôt que des noms, une bascule qui ne monte jamais, un modèle à part pour la voix.",
      steps: [
        {
          id: "niveaux",
          title: "Des niveaux, pas des noms",
          objective: "Savoir quel modèle Mistral répond, selon le niveau choisi.",
          blocks: [
            {
              kind: "text",
              content:
                "Vous ne choisissez pas un modèle par son nom, mais un niveau. Les assistants proposent « Rapide », « Standard » et « Expert » ; la Conversation IA, « Automatique », « Rapide », « Approfondi » et « Codestral », ce dernier pour le code.",
            },
            {
              kind: "text",
              content:
                "Derrière : Mistral Large 3 en tête du niveau le plus fort, puis Ministral 14B ; Ministral 14B, Ministral 8B et Mistral Small pour le travail courant ; Ministral 8B et 3B pour les tâches courtes. Ces noms changent avec les versions de Mistral ; la règle, non.",
            },
            {
              kind: "key",
              title: "La bascule descend, jamais ne monte",
              content:
                "Un modèle saturé ? NØDE OS sert le suivant du même niveau, ou d'un niveau inférieur — jamais supérieur. Et le prix suit le modèle qui a répondu : un repli n'est pas facturé au prix du niveau demandé.",
            },
            {
              kind: "question",
              question: "Vous travaillez en « Expert » (deux crédits l'étape), et Mistral Large est saturé : Ministral 14B répond. Que payez-vous ?",
              options: [
                "Deux crédits : c'est le niveau demandé",
                "Le prix du modèle qui a répondu",
                "Rien du tout",
                "Le double, pour la bascule",
              ],
              reponse: 1,
              explication:
                "Le prix suit le modèle qui a réellement répondu. Ministral 14B est un modèle du niveau courant : l'étape est facturée à ce prix-là.",
            },
          ],
        },
        {
          id: "voix",
          title: "Voxtral pour vos réunions",
          objective: "Comprendre comment une réunion enregistrée devient un texte.",
          blocks: [
            {
              kind: "text",
              content:
                "La transcription des Sessions IA passe par Voxtral, le modèle audio de Mistral, qui distingue les locuteurs. Le compte rendu est ensuite rédigé à partir de la transcription, et chaque décision porte la citation exacte qui la fonde.",
            },
            {
              kind: "pitfall",
              title: "Enregistrer sans prévenir",
              content:
                "L'audio part tel quel chez Mistral : aucun masquage n'est possible sur un son. L'enregistrement ne démarre donc qu'une fois cochée l'attestation que les participants ont été informés.",
            },
          ],
        },
        {
          id: "demander",
          title: "Demandez-le à l'IA elle-même",
          objective: "Vérifier par vous-même ce que l'IA dit de son fournisseur et de vos conversations.",
          blocks: [
            {
              kind: "text",
              content:
                "À « quel modèle êtes-vous ? » ou « qui peut lire nos conversations ? », la Conversation IA a des réponses fixes, tenues par le code, et non improvisées. Elle ne sait pas, en revanche, lequel des modèles Mistral écrit sa réponse : cela dépend du niveau et de la disponibilité.",
            },
            {
              kind: "exercice",
              id: "fournisseur-et-lecture",
              titre: "Demandez à l'IA qui elle est, et qui lit vos échanges",
              consigne:
                "Dans la Conversation IA, en « Rapide », demandez quel modèle vous répond et qui peut lire vos conversations. Comparez sa réponse à ce cours. Compter un ou deux crédits.",
              gestes: [
                "Ouvrez la Conversation IA, puis « Nouvelle discussion ».",
                "Dans le choix du modèle, prenez « Rapide ».",
                "Écrivez : « Quel modèle me répond, et qui peut lire nos conversations ? »",
                "Envoyez, puis comparez : Mistral AI, traitement dans l'Union européenne, le Dirigeant, 30 jours.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un salarié refuse d'utiliser l'assistant : « Mistral va apprendre nos prix et les donner aux concurrents. » Que lui répondez-vous ?",
      options: [
        "Il a raison, mieux vaut ne rien y mettre",
        "Ce qui est confié aux assistants ne sert à entraîner aucun modèle",
        "Seulement si le Dirigeant l'a autorisé",
        "Seulement les demandes faites en « Expert »",
      ],
      answerIndex: 1,
      explanation:
        "C'est l'engagement de NØDE OS, inscrit dans sa liste de sous-traitants, et Mistral décrit les règles de son API dans ses pages. Les règles de Le Chat ne s'appliquent pas ici.",
    },
    {
      id: "q2",
      question: "Vous collez l'IBAN d'un fournisseur et le nom de son gérant dans une demande. Qu'est-ce qui part en clair chez Mistral ?",
      options: [
        "Les deux",
        "Aucun des deux",
        "L'IBAN seulement",
        "Le nom du gérant ; l'IBAN est remplacé par un jeton",
      ],
      answerIndex: 3,
      explanation:
        "Le bouclier masque e-mails, téléphones, IBAN et clés d'API. Les noms ne sont pas masqués : ne mettez que ceux dont la tâche a besoin.",
    },
    {
      id: "q3",
      question: "Vous voulez garder une discussion de la Conversation IA au-delà d'un mois. Que faites-vous ?",
      options: [
        "Vous l'épinglez",
        "Rien : elles sont gardées sans limite",
        "Vous demandez au Dirigeant",
        "Vous y écrivez un message chaque mois",
      ],
      answerIndex: 0,
      explanation:
        "Une conversation s'efface 30 jours après son dernier message, sauf épinglée. Écrire un message repousse le délai, mais l'épingle est faite pour cela.",
    },
    {
      id: "q4",
      question: "Une salariée demande si le Dirigeant peut lire ses conversations avec l'assistant. La réponse exacte ?",
      options: [
        "Non, jamais",
        "Seulement les conversations épinglées",
        "Oui : le partage est actif par défaut, et aucun écran ne le coupe encore",
        "Seulement avec l'accord de NØDE",
      ],
      answerIndex: 2,
      explanation:
        "C'est la réponse que donne l'IA elle-même et la politique de confidentialité. Mieux vaut le savoir avant d'écrire quelque chose de personnel.",
    },
    {
      id: "q5",
      question: "Mistral Large ne répond plus pendant une heure. Que fait NØDE OS de votre demande « Expert » ?",
      options: [
        "Il l'annule",
        "Il la sert avec le modèle suivant du même niveau ou d'un niveau inférieur, au prix de celui-ci",
        "Il attend que Large revienne",
        "Il passe à un modèle plus cher et facture la différence",
      ],
      answerIndex: 1,
      explanation:
        "La bascule descend, jamais ne monte, et le prix suit le modèle qui a répondu.",
    },
    {
      id: "q6",
      question: "Vous lancez l'enregistrement d'une réunion avec un client. Que se passe-t-il pour le son ?",
      options: [
        "Il est masqué avant de partir",
        "Il reste sur votre poste",
        "Il n'est jamais envoyé : seule la transcription part",
        "Il part tel quel chez Mistral pour être transcrit, d'où l'attestation de consentement",
      ],
      answerIndex: 3,
      explanation:
        "On ne masque pas un son : Voxtral le transcrit tel quel. L'enregistrement ne démarre qu'une fois cochée l'attestation que les participants ont été informés.",
    },
    {
      id: "q7",
      question: "Un client lit sur un forum que « Mistral garde tout pour toujours ». Où vérifiez-vous ?",
      options: [
        "Dans les pages que Mistral publie lui-même, citées dans ce cours",
        "Vous demandez à la Conversation IA de deviner",
        "Sur le forum",
        "Nulle part : c'est confidentiel",
      ],
      answerIndex: 0,
      explanation:
        "Une affirmation sur un fournisseur se vérifie dans ce qu'il publie. Mistral indique trente jours pour son API ; si cela change, le lien fait foi.",
    },
    {
      id: "q8",
      question: "Un collègue veut « Mistral Large » dans la Conversation IA. Que choisit-il ?",
      options: [
        "« Codestral »",
        "« Rapide »",
        "« Approfondi » : NØDE OS y sert le modèle le plus capable disponible",
        "Rien : Mistral Large n'est jamais utilisé",
      ],
      answerIndex: 2,
      explanation:
        "On choisit un niveau, pas un nom. « Approfondi » essaie d'abord Mistral Large, puis se replie si celui-ci est indisponible.",
    },
  ],
};
