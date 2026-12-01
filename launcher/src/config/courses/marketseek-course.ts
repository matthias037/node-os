import type { Course } from "./types";

/**
 * Se servir de MarketSeek — demander, puis lire une étude de marché.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`components/marketseek/*`,
 *     `config/marketseek.ts`, `config/accompagnement.ts`) : « Sujet »,
 *     « Périmètre », « La décision à éclairer », « Croiser avec les données de
 *     mon entreprise », « Lancer l'étude », « Sources consultées », « Exporter en
 *     PDF », « Relancer (60 crédits) » ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, et un examen en SITUATIONS.
 *
 * ⚠️  AUCUN EXERCICE, et c'est voulu. Le seul geste vérifiable de MarketSeek
 *     est de lancer une étude : 60 crédits, bien au-delà de ce qu'un exercice
 *     peut coûter. MarketSeek n'a pas d'assistant (`app/marketseek/layout.tsx`),
 *     et lire une étude ne laisse aucune trace en base. Le cours apprend à bien
 *     la demander et à la lire ; la personne lance quand elle a une vraie
 *     décision à éclairer.
 */
export const MARKETSEEK_COURSE: Course = {
  id: "logiciel-marketseek",
  title: "Demander et lire une étude de marché",
  outcome:
    "Formuler une étude qui éclaire une vraie décision, savoir ce qu'elle coûte, et la lire comme un relecteur : sources, fiabilité, manques.",
  level: "Débutant",
  duration: "25 min",
  requiredFeature: "marketseek",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "demander",
      title: "Bien la demander",
      summary: "Trois champs, un prix connu d'avance, et l'onglet qu'on peut fermer.",
      steps: [
        {
          id: "formuler",
          title: "Sujet, périmètre, décision",
          objective: "Remplir les trois champs de façon que l'étude réponde à votre question.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans MarketSeek, « Nouvelle étude ». Le « Sujet » : un produit, un service ou un secteur, précis. Le « Périmètre » : une zone, un pays, une région — vide, c'est la France. « La décision à éclairer » : ce que vous voulez trancher ; les recommandations y répondront directement.",
            },
            {
              kind: "compare",
              badLabel: "Sujet vague",
              bad: "« Menuiserie », sans décision : vous recevrez des généralités.",
              goodLabel: "Sujet utile",
              good: "« Fenêtres aluminium sur mesure pour les particuliers », périmètre « Normandie et Bretagne », décision « faut-il ouvrir une deuxième agence à Caen l'an prochain ? »",
            },
            {
              kind: "text",
              content:
                "Si votre forfait comprend la gestion ou le CRM, « Croiser avec les données de mon entreprise » est coché : douze mois de facturation, vos principaux clients et articles, votre pipeline — agrégés, lus avec vos droits, jamais ligne par ligne. La synthèse dira alors où vous vous situez.",
            },
            {
              kind: "question",
              question: "Laquelle de ces demandes donnera l'étude la plus utile ?",
              options: [
                "Sujet « Le bâtiment »",
                "Sujet « Mes concurrents », sans périmètre",
                "Sujet « Pose de pompes à chaleur chez les particuliers », périmètre « Gironde », décision « recruter un second poseur cette année ? »",
                "Sujet vide, décision « grandir »",
              ],
              reponse: 2,
              explication:
                "Un sujet précis, une zone et une décision : l'étude cherche ce qui sert à trancher, et ses recommandations répondent à votre question.",
            },
          ],
        },
        {
          id: "lancer",
          title: "Ce qu'elle coûte, ce qu'elle fait",
          objective: "Savoir quand le prix est débité, et ce qui se passe après le clic.",
          blocks: [
            {
              kind: "key",
              title: "60 crédits, remboursés si l'étude échoue",
              content:
                "Le prix est affiché à côté de « Lancer l'étude », avec votre solde. Il est débité au lancement, et remboursé si l'étude échoue. Tant que vous ne cliquez pas, rien ne part.",
            },
            {
              kind: "text",
              content:
                "L'étude avance en huit étapes : un plan de recherche, six sections documentées sur des pages réellement consultées, une synthèse. Vous pouvez fermer la page : elle continue, et sera prête dans l'heure.",
            },
            {
              kind: "text",
              content:
                "Une étape qui échoue est retentée. Après trois tentatives sur la même étape, l'étude s'arrête et les crédits sont remboursés ; « Relancer (60 crédits) » la reprend, et débite de nouveau.",
            },
            {
              kind: "pitfall",
              title: "Supprimer une étude en cours",
              content:
                "Elle s'arrête, et les crédits débités ne sont pas remboursés. Une étude lancée trop vite se laisse finir ; la prochaine sera mieux formulée.",
            },
            {
              kind: "question",
              question: "Votre étude affiche « L'étude s'est arrêtée » : trois tentatives ont échoué. Où en sont vos crédits ?",
              options: [
                "Perdus",
                "Remboursés ; « Relancer » débite de nouveau 60 crédits",
                "Gardés jusqu'à la fin du mois",
                "Convertis en avoir",
              ],
              reponse: 1,
              explication:
                "Un échec définitif rembourse. La relance est une nouvelle étude, au même prix, affiché sur le bouton.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "lire",
      title: "La lire comme un relecteur",
      summary: "Chaque chiffre porte sa source ; ce qui n'est pas trouvé est dit non trouvé.",
      steps: [
        {
          id: "sections",
          title: "Les six sections et leurs sources",
          objective: "Lire une section avec sa fiabilité, ses références et ses manques.",
          blocks: [
            {
              kind: "text",
              content:
                "Six sections, toujours les mêmes : « Le marché », « Les clients », « La concurrence », « Prix et modèles économiques », « Canaux et distribution », « Réglementation et contraintes ». Chacune porte une pastille : « Sources solides », « Sources partielles » ou « Sources faibles ».",
            },
            {
              kind: "key",
              title: "La référence rend vérifiable, pas vrai",
              content:
                "Chaque chiffre porte une référence [n] vers « Sources consultées », en fin d'étude. Une source « lue » a été parcourue en entier ; « extrait » n'a fourni que son résumé de recherche. Ouvrez-la et retrouvez le chiffre.",
            },
            {
              kind: "text",
              content:
                "« Non établi par les sources : » dit franchement ce que les pages consultées n'ont pas permis d'établir. C'est là qu'une étude honnête se reconnaît : elle ne comble pas les trous.",
            },
            {
              kind: "question",
              question: "Un chiffre « [3] » va servir dans votre dossier pour la banque. Que faites-vous ?",
              options: [
                "Vous ouvrez la source [3] dans « Sources consultées » et vous y retrouvez le chiffre",
                "Vous le reprenez tel quel : il a une référence",
                "Vous l'arrondissez à la dizaine",
                "Vous relancez une étude pour confirmer",
              ],
              reponse: 0,
              explication:
                "La référence dit d'où vient le chiffre ; le vérifier reste votre geste. Préférez une source « lue » à un « extrait ».",
            },
          ],
        },
        {
          id: "synthese",
          title: "Synthèse, position, recommandations",
          objective: "Tirer la décision de la synthèse sans lui faire dire plus qu'elle ne dit.",
          blocks: [
            {
              kind: "text",
              content:
                "La « Synthèse » dit ce qu'il faut retenir. Suivent « Forces », « Faiblesses », « Opportunités », « Menaces », puis des « Recommandations » classées par priorité et rattachées à la décision à éclairer, et les « Limites de l'étude ».",
            },
            {
              kind: "text",
              content:
                "« Votre position » s'appuie sur vos propres données : elle n'apparaît que si l'étude les a croisées. « Exporter en PDF » fournit le rapport pour une relecture à plusieurs. Les études de l'entreprise se retrouvent dans « Toutes les études ».",
            },
            {
              kind: "pitfall",
              title: "Lire la synthèse seule",
              content:
                "Elle est écrite à partir des sections. Une recommandation vous parle ? Remontez à la section, puis à la source. Ce que les limites listent, il faut le chercher ailleurs ou l'assumer comme inconnu.",
            },
            {
              kind: "checklist",
              title: "Avant d'engager une décision sur une étude",
              items: [
                "Les chiffres qui comptent ont été retrouvés à leur source",
                "Les lignes « Non établi par les sources » ont été lues",
                "Les « Limites de l'étude » sont connues",
                "Les sections aux « Sources faibles » ne portent pas la décision seules",
              ],
            },
            {
              kind: "question",
              question: "La section « Réglementation et contraintes » porte « Sources faibles ». Que faites-vous ?",
              options: [
                "Vous ignorez la section",
                "Vous relancez l'étude",
                "Vous considérez qu'il n'y a pas de contrainte",
                "Vous vérifiez ce point ailleurs avant de décider",
              ],
              reponse: 3,
              explication:
                "Une pastille faible dit que les pages trouvées ne suffisent pas. L'absence de preuve n'est pas l'absence de contrainte : vérifiez auprès de la source officielle.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous hésitez à ouvrir une agence à Caen. Comment formulez-vous l'étude ?",
      options: [
        "Sujet « Le bâtiment en Normandie »",
        "Sujet précis (votre produit), périmètre « Normandie », décision « ouvrir une deuxième agence à Caen l'an prochain ? »",
        "Sujet « Caen », sans décision",
        "Vous laissez le périmètre et la décision vides",
      ],
      answerIndex: 1,
      explanation:
        "Les recommandations répondent à « La décision à éclairer ». Sans elle, l'étude décrit un marché sans vous aider à trancher.",
    },
    {
      id: "q2",
      question: "Votre solde est de 45 crédits. Vous voulez lancer une étude. Que se passe-t-il ?",
      options: [
        "L'étude part, et le solde devient négatif",
        "L'étude part en version réduite",
        "Le bouton reste inactif : il faut recharger avant de lancer",
        "L'étude part, payée à la fin",
      ],
      answerIndex: 2,
      explanation:
        "Une étude coûte 60 crédits, débités au lancement. L'écran affiche votre solde et demande de recharger avant.",
    },
    {
      id: "q3",
      question: "Vous lancez une étude à 11 h 50 et devez partir. Que faites-vous ?",
      options: [
        "Vous fermez la page : l'étude continue et sera prête dans l'heure",
        "Vous laissez l'ordinateur allumé, onglet ouvert",
        "Vous la supprimez et la relancerez plus tard",
        "Vous attendez la fin pour ne pas perdre les crédits",
      ],
      answerIndex: 0,
      explanation:
        "L'étude avance en arrière-plan, page ouverte ou non. La supprimer en cours, au contraire, ne rembourse pas.",
    },
    {
      id: "q4",
      question: "Un chiffre de la section « Le marché » va dans une présentation à vos associés. Quel est le bon réflexe ?",
      options: [
        "Le citer : l'étude l'a vérifié",
        "Demander une seconde étude",
        "L'arrondir pour le rendre prudent",
        "Ouvrir sa référence [n] dans « Sources consultées » et y retrouver le chiffre",
      ],
      answerIndex: 3,
      explanation:
        "La référence rend le chiffre vérifiable ; c'est vous qui vérifiez. Une source « lue » vaut mieux qu'un « extrait ».",
    },
    {
      id: "q5",
      question: "Une section indique « Non établi par les sources : la part des ventes en ligne ». Comment le lisez-vous ?",
      options: [
        "Les pages consultées ne l'ont pas établi : c'est dit plutôt qu'inventé",
        "L'étude a échoué",
        "La part est nulle",
        "Il faut relancer l'étude",
      ],
      answerIndex: 0,
      explanation:
        "Une étude honnête dit ce qu'elle ne sait pas. À vous de chercher ailleurs ou d'assumer l'inconnu.",
    },
    {
      id: "q6",
      question: "Vous voulez que l'étude dise où vous vous situez face au marché. Que faut-il ?",
      options: [
        "Écrire votre chiffre d'affaires dans le sujet",
        "Demander « Votre position » après coup",
        "Laisser cochée « Croiser avec les données de mon entreprise » au lancement",
        "Rien : elle le fait toujours",
      ],
      answerIndex: 2,
      explanation:
        "« Votre position » s'appuie sur vos données, lues au lancement avec vos droits et agrégées. La case est proposée si votre forfait comprend la gestion ou le CRM.",
    },
    {
      id: "q7",
      question: "Une étude s'arrête après trois tentatives sur la même étape. Que devient le prix payé ?",
      options: [
        "Il est perdu",
        "Il est remboursé ; une relance redébite 60 crédits",
        "Il est reporté sur l'étude suivante",
        "Il est remboursé à moitié",
      ],
      answerIndex: 1,
      explanation:
        "Le prix est débité au lancement et remboursé si l'étude échoue. « Relancer (60 crédits) » est une nouvelle étude.",
    },
  ],
};
