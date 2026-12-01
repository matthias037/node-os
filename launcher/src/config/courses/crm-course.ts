import type { Course } from "./types";

/**
 * Se servir du CRM.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`config/crm.ts`,
 *     `config/accompagnement.ts`) : « Nouvelle piste », les états « Nouvelle »,
 *     « Contactée », « Qualifiée »…, « Entreprises » et « Interlocuteurs ». La
 *     version précédente parlait de « Créer », de « Lead, Répondu,
 *     Opportunité », d'« Organisations » — des mots qu'on ne trouvait nulle part
 *     à l'écran ;
 *   • des EXERCICES faits dans le vrai CRM et vérifiés dans les données (une
 *     piste créée par la personne, pendant l'exercice) — « Montrez-moi » y
 *     guide, bulle par bulle ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes : se rappeler fait retenir ;
 *   • un examen en SITUATIONS, pas en définitions.
 *
 * Les exercices portent sur de VRAIES fiches : un vrai prospect, une vraie
 * relance. Rien de fictif ne reste dans le CRM de l'entreprise.
 */
export const CRM_COURSE: Course = {
  id: "logiciel-crm",
  title: "Piloter vos ventes avec le CRM",
  outcome:
    "Suivre chaque prospect du premier contact à la signature : la noter, la relancer à la bonne date, la faire avancer — sans rien perdre en route.",
  level: "Débutant",
  duration: "45 min",
  requiredFeature: "crm",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "reperes",
      title: "Les repères",
      summary: "Ce que le CRM distingue, et ce que veut dire chaque état.",
      steps: [
        {
          id: "objets",
          title: "Piste, affaire, entreprise, interlocuteur",
          objective: "Savoir où ranger une information qui arrive.",
          blocks: [
            {
              kind: "text",
              content:
                "Le menu du CRM range tout en trois groupes. « Prospection » : les Pistes et les Affaires. « Carnet d'adresses » : les Entreprises et les Interlocuteurs. « Suivi » : les Relances, les Notes et le Journal d'appels.",
            },
            {
              kind: "key",
              title: "La règle en une phrase",
              content:
                "Une PISTE est une personne dont vous ne savez pas encore si elle achètera. Une AFFAIRE est une vente identifiée, avec un montant et une échéance. L'ENTREPRISE est la société ; l'INTERLOCUTEUR, la personne qui y travaille.",
            },
            {
              kind: "text",
              content:
                "Une piste qui se confirme devient une affaire par « Convertir en affaire » : l'entreprise entre au carnet, la personne devient son interlocuteur. Rien ne se ressaisit — c'est ce que vous perdez en tenant vos ventes dans un tableur.",
            },
            {
              kind: "question",
              question: "Un inconnu laisse sa carte au salon : « intéressant, on en reparle ». Vous créez…",
              options: ["Une affaire, avec un montant estimé", "Une piste", "Une entreprise, puis une affaire", "Rien tant qu'il n'a pas rappelé"],
              reponse: 1,
              explication:
                "Ni besoin ni budget confirmés : c'est une piste. Une affaire créée trop tôt gonfle le chiffre « en cours » et fausse les prévisions de toute l'entreprise.",
            },
          ],
        },
        {
          id: "etats",
          title: "Ce que dit l'état d'une piste",
          objective: "Faire avancer une piste en sachant ce que chaque état veut dire.",
          blocks: [
            {
              kind: "text",
              content:
                "Une piste porte un « État » : Nouvelle, Contactée, À entretenir, Qualifiée, Non qualifiée ou Sans suite. Les onglets de la liste en découlent : « À traiter » (Nouvelle, Contactée, À entretenir), « Qualifiées », « Sans suite ».",
            },
            {
              kind: "compare",
              badLabel: "Usage flou",
              bad: "« Qualifiée » dès qu'un prospect répond poliment. La liste des qualifiées gonfle, la conversion s'effondre, personne ne comprend pourquoi.",
              goodLabel: "Usage rigoureux",
              good: "« Qualifiée » quand un besoin ET la personne qui décide sont identifiés. « À entretenir » quand c'est trop tôt mais pas perdu.",
            },
            {
              kind: "key",
              title: "Fermer, c'est de l'hygiène",
              content:
                "Passer une piste en « Sans suite » ou « Non qualifiée » demande un motif : l'écran le réclame avant d'enregistrer. Ces motifs, cumulés, vous diront pourquoi vous perdez — prix, délai, concurrent.",
            },
            {
              kind: "question",
              question: "Une piste n'a pas bougé depuis quatre mois. Que faites-vous ?",
              options: [
                "Vous la laissez ouverte, on ne sait jamais",
                "Vous la passez en « Sans suite » avec son motif, ou vous la rappelez aujourd'hui",
                "Vous la supprimez",
                "Vous la passez en « Qualifiée » pour la remonter",
              ],
              reponse: 1,
              explication:
                "Le choix est binaire. Une piste dormante fausse « À traiter » plus qu'une piste fermée ; la supprimer effacerait son historique et le motif qui vous aurait appris quelque chose.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "quotidien",
      title: "Le quotidien",
      summary: "Noter un prospect, programmer la relance, garder le fil.",
      steps: [
        {
          id: "creer-piste",
          title: "Noter un prospect en moins d'une minute",
          objective: "Créer une piste avec ce qui compte, et seulement ça.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans CRM › Pistes, « Nouvelle piste ». Seul le « Prénom » est obligatoire ; ajoutez le « Nom », l'« Entreprise », l'« E-mail » et le « Téléphone ». Sous « Options » : l'« Origine », l'adresse, la « Couleur ».",
            },
            {
              kind: "key",
              title: "L'Origine, le champ qui paie plus tard",
              content:
                "Salon, recommandation, site web : c'est le seul champ qui vous dira, dans six mois, quels canaux rapportent — et lesquels arrêter. Renseignez-le à chaque fois.",
            },
            {
              kind: "text",
              content:
                "Qui crée une piste en devient le « Commercial ». Un collaborateur au rôle « Commercial » ne voit que les siennes. L'adresse (« Code postal » et « Ville ») place la piste sur la carte du CRM ; la « Couleur » est un repère pour toute l'équipe (à rappeler, gros compte…).",
            },
            {
              kind: "exercice",
              id: "premiere-piste",
              titre: "Créez la piste d'un vrai prospect",
              consigne:
                "Un prospect réel — une carte de visite, un appel de la semaine. Créez sa piste avec son entreprise, un moyen de le joindre et son origine.",
              gestes: [
                "Ouvrez CRM › Pistes, puis cliquez « Nouvelle piste ».",
                "« Prénom », « Nom », « Entreprise », et l'« E-mail » ou le « Téléphone ».",
                "Dépliez « Options » : choisissez l'« Origine ».",
                "Cliquez « Enregistrer ».",
              ],
              guide: "pistes",
              verification: { fiche: "CRM Lead", mot: ["piste créée", "pistes créées"] },
            },
            {
              kind: "pitfall",
              title: "Remplir tous les champs « pour bien faire »",
              content:
                "Cinq minutes par piste, deux fois, puis vous arrêtez de saisir. Un CRM tenu à jour avec l'essentiel vaut mieux qu'un CRM parfait et abandonné.",
            },
          ],
        },
        {
          id: "relancer",
          title: "Programmer la relance au bon jour",
          objective: "Ne plus perdre une vente par oubli.",
          blocks: [
            {
              kind: "text",
              content:
                "Une affaire se perd d'abord par oubli. Une relance a un « À faire » (le geste, en une phrase), une « Échéance » et une « Priorité ». Le jour venu, elle vous attend dans CRM › Relances, onglet « À faire » ; faite, « Marquer faite ».",
            },
            {
              kind: "text",
              content:
                "Le plus rapide : sur la fiche d'une piste, le panneau « Relances » — « Prochaine relance », son « Échéance », puis « Ajouter ». La relance est rattachée à la piste, sans rien ressaisir.",
            },
            {
              kind: "pitfall",
              title: "Une relance sans date",
              content: "Elle n'apparaît dans aucune liste du jour, et ne sera jamais faite. « Dès que possible » n'est pas une échéance.",
            },
            {
              kind: "exercice",
              id: "relance-datee",
              titre: "Programmez une relance datée",
              consigne:
                "Pour un prospect que vous devez rappeler, programmez la relance avec une vraie échéance — le jour où vous la ferez vraiment.",
              gestes: [
                "Ouvrez CRM › Relances, puis cliquez « Nouvelle relance » (ou, sur la fiche de la piste, le panneau « Relances »).",
                "« À faire » : le geste, en une phrase (« Rappeler pour le devis »).",
                "Choisissez l'« Échéance » et la « Priorité ».",
                "Cliquez « Enregistrer ».",
              ],
              guide: "relances",
              verification: { fiche: "CRM Task", filtres: [["due_date", "is", "set"]], mot: ["relance datée", "relances datées"] },
            },
          ],
        },
        {
          id: "fil",
          title: "Garder le fil d'un dossier",
          objective: "Retrouver, six mois plus tard, ce qui a été dit et décidé.",
          blocks: [
            {
              kind: "text",
              content:
                "Chaque piste et chaque affaire a son fil : les notes, les relances, et les e-mails échangés avec la personne, qui s'y rangent seuls quand votre boîte est raccordée. C'est ce fil qui fait du CRM une mémoire, pas un annuaire.",
            },
            {
              kind: "compare",
              badLabel: "Note inutile",
              bad: "« Appel client, à rappeler. »",
              goodLabel: "Note exploitable",
              good: "« Budget confirmé ~15 k€. Décision par la gérante, pas par mon interlocuteur. Relancer après leur comité du 12. »",
            },
            {
              kind: "key",
              title: "La règle des deux minutes",
              content:
                "Après un appel, trois lignes tout de suite : ce qui a été dit, ce qui est décidé, la prochaine échéance. Ce qui n'est pas noté dans les deux minutes ne le sera jamais.",
            },
            {
              kind: "exercice",
              id: "note-utile",
              titre: "Notez votre dernier échange",
              consigne:
                "Sur la fiche d'un prospect, notez votre dernier échange avec lui en trois lignes : dit, décidé, prochaine échéance.",
              gestes: [
                "Ouvrez CRM › Pistes, puis la fiche du prospect.",
                "Dans le panneau « Notes », donnez un titre (« Appel du 16/10 ») et écrivez les trois lignes.",
                "Enregistrez la note.",
              ],
              ecran: { href: "/crm/pistes", libelle: "Ouvrir les pistes" },
              verification: { fiche: "FCRM Note", mot: ["note écrite", "notes écrites"] },
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "vente",
      title: "De la piste à la signature",
      summary: "Convertir, faire avancer, conclure — ou perdre en sachant pourquoi.",
      steps: [
        {
          id: "convertir",
          title: "Convertir une piste en affaire",
          objective: "Passer une piste confirmée en affaire, sans ressaisie ni doublon.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur une piste qualifiée, « Convertir en affaire » : renseignez le « Montant attendu (€) » et l'« Échéance », puis « Convertir ». L'entreprise rejoint le carnet, la personne devient son interlocuteur, la piste passe « Qualifiée », et vous arrivez sur l'affaire.",
            },
            {
              kind: "pitfall",
              title: "Créer l'entreprise à la main d'abord",
              content:
                "Deux fiches pour la même société, et son historique coupé en deux. Laissez la conversion créer ce qui manque.",
            },
            {
              kind: "key",
              title: "Le montant engage les prévisions",
              content:
                "Il alimente ce que l'entreprise croit pouvoir signer. Un montant optimiste n'avance pas la vente : il fausse le pilotage de tous.",
            },
            {
              kind: "exercice",
              id: "premiere-affaire",
              titre: "Ouvrez une affaire sur une vente réelle",
              consigne:
                "Une vente en cours, avec un besoin et un budget identifiés : convertissez sa piste en affaire — ou créez l'affaire — avec un montant et une échéance réalistes.",
              gestes: [
                "Sur la fiche d'une piste qualifiée, cliquez « Convertir en affaire » ; ou ouvrez CRM › Affaires, « Nouvelle affaire ».",
                "« Montant attendu (€) » : ce que vous pensez réellement signer.",
                "« Échéance » : la date de décision attendue.",
                "Cliquez « Convertir » (ou « Enregistrer »).",
              ],
              guide: "affaires",
              verification: { fiche: "CRM Deal", mot: ["affaire ouverte", "affaires ouvertes"] },
            },
          ],
        },
        {
          id: "avancer",
          title: "Faire avancer une affaire",
          objective: "Savoir où en est chaque vente, d'un coup d'œil.",
          blocks: [
            {
              kind: "text",
              content:
                "Une affaire avance d'état en état : Qualification, Démonstration, Proposition, Négociation, Prête à conclure, puis Gagnée ou Perdue. La vue « Tableau » range les affaires en colonnes, une par état : glissez une carte pour la faire avancer.",
            },
            {
              kind: "text",
              content:
                "Sur l'affaire, « Prochaine étape » dit le geste suivant — c'est ce que lira le collègue qui l'ouvre. Si votre forfait comprend la gestion, « Créer un devis » le prépare avec le client déjà rempli ; une affaire « Gagnée » crée aussi le client dans la gestion.",
            },
            {
              kind: "question",
              question: "Vous passez une affaire en « Perdue ». Que demande l'écran ?",
              options: ["Rien de plus", "Un motif — pourquoi elle est perdue", "La suppression de l'affaire", "L'accord du Dirigeant"],
              reponse: 1,
              explication:
                "Le motif est demandé avant d'enregistrer. Une perte expliquée est une leçon ; une perte muette se répétera.",
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "assistant",
      title: "L'assistant du CRM",
      summary: "Ce qu'il fait sur vos vraies données, ce qu'il coûte, et comment le garder sous contrôle.",
      steps: [
        {
          id: "travailler-avec",
          title: "Lui confier une tâche",
          objective: "Obtenir de l'assistant un travail utile, en gardant la main.",
          blocks: [
            {
              kind: "text",
              content:
                "Le bouton rond, en bas à droite de chaque écran du CRM, ouvre l'assistant. Il lit vos pistes, vos affaires et vos relances — avec vos droits : il ne voit rien de ce que vous ne voyez pas.",
            },
            {
              kind: "key",
              title: "Rien ne part sans votre accord",
              content:
                "Quand il veut écrire ou envoyer, une carte « Votre accord est nécessaire » montre exactement quoi : « Faire » l'accepte, « Ne rien faire » l'arrête. Pendant qu'il travaille, « Arrêter » l'interrompt à tout moment.",
            },
            {
              kind: "text",
              content:
                "Chaque étape de travail coûte un crédit (deux au niveau « Expert ») ; une étape qui n'a rien produit est rendue. Une liste de contacts en tableur ? Joignez-la avec le trombone et demandez « Importe en pistes le tableau que je joins » : il propose les fiches, vous validez.",
            },
            {
              kind: "compare",
              badLabel: "Demande floue",
              bad: "« Aide-moi avec mes pistes. »",
              goodLabel: "Demande cadrée",
              good: "« Quelles pistes à traiter n'ont eu aucun échange depuis trois semaines ? Classe-les par montant probable, et propose la relance de chacune en deux lignes. »",
            },
            {
              kind: "exercice",
              id: "question-assistant",
              titre: "Faites travailler l'assistant sur vos pistes",
              consigne:
                "Demandez à l'assistant du CRM quelles pistes n'ont pas bougé depuis trois semaines, puis vérifiez sa réponse contre votre liste. Compter un ou deux crédits.",
              gestes: [
                "Dans le CRM, cliquez le bouton rond de l'assistant, en bas à droite.",
                "Écrivez : « Quelles pistes à traiter n'ont eu aucun échange depuis trois semaines ? »",
                "Comparez sa réponse avec CRM › Pistes, onglet « À traiter », triée par « Dernier échange ».",
              ],
              guide: "assistant",
              verification: { base: "assistant" },
            },
            {
              kind: "pitfall",
              title: "Citer un chiffre de l'assistant sans le vérifier",
              content:
                "Il travaille sur vos données, mais il rédige : il peut résumer ou arrondir. Pour un chiffre qui part chez un client ou en comité, la fiche fait foi.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un prospect rencontré au salon se dit « intéressé », sans plus. Que créez-vous ?",
      options: ["Une affaire avec un montant estimé", "Une piste, avec son Origine « Salon »", "Une entreprise et un interlocuteur", "Une relance seulement"],
      answerIndex: 1,
      explanation:
        "Sans besoin ni budget confirmés, c'est une piste. Son Origine dira plus tard si les salons rapportent. L'entreprise et l'interlocuteur viendront à la conversion.",
    },
    {
      id: "q2",
      question: "Quand passer une piste en « Qualifiée » ?",
      options: [
        "Dès qu'elle répond",
        "Quand elle a reçu un devis",
        "Quand un besoin et la personne qui décide sont identifiés",
        "Jamais : c'est l'assistant qui le fait",
      ],
      answerIndex: 2,
      explanation:
        "« Qualifiée » trop tôt gonfle la liste et fait chuter le taux de conversion. Trop tôt mais pas perdu : « À entretenir ».",
    },
    {
      id: "q3",
      question: "Vous devez rappeler un prospect « dans quinze jours ». Le bon réflexe ?",
      options: [
        "Une relance avec une Échéance dans quinze jours",
        "Une note « à rappeler » sur sa fiche",
        "Le passer en « À entretenir »",
        "Un rappel dans votre téléphone",
      ],
      answerIndex: 0,
      explanation:
        "Seule une relance datée vous attendra le jour venu, dans l'onglet « À faire ». Une note ne rappelle rien ; un rappel personnel ne se voit pas de l'équipe.",
    },
    {
      id: "q4",
      question: "Une piste se confirme. Comment créer l'affaire sans doublon ?",
      options: [
        "Créer l'entreprise, puis l'affaire, puis l'interlocuteur",
        "Dupliquer la piste",
        "Demander au Dirigeant",
        "« Convertir en affaire » sur la piste",
      ],
      answerIndex: 3,
      explanation:
        "La conversion crée l'entreprise et l'interlocuteur s'ils manquent, et garde l'historique. Créer l'entreprise à la main d'abord la dédouble.",
    },
    {
      id: "q5",
      question: "Vous passez une affaire en « Perdue ». Pourquoi l'écran demande-t-il un motif ?",
      options: [
        "Pour prévenir le client",
        "Pour pouvoir la supprimer",
        "C'est une exigence légale",
        "Pour savoir, cumulé, pourquoi vous perdez : prix, délai, concurrent",
      ],
      answerIndex: 3,
      explanation: "Une perte expliquée est une leçon. Les motifs cumulés montrent ce qu'il faut changer — et ce qui n'est pas de votre ressort.",
    },
    {
      id: "q6",
      question: "L'assistant propose d'envoyer un e-mail à cinq prospects. Que se passe-t-il si vous ne faites rien ?",
      options: [
        "Rien : il attend « Faire » sur la carte « Votre accord est nécessaire »",
        "Il les envoie au bout d'une minute",
        "Il en envoie un pour essayer",
        "Il les envoie la nuit",
      ],
      answerIndex: 0,
      explanation: "Rien ne part sans votre accord. « Ne rien faire » l'arrête ; « Arrêter » interrompt un travail en cours.",
    },
    {
      id: "q7",
      question: "Combien coûte le travail de l'assistant ?",
      options: [
        "Rien",
        "Trois crédits par message, quoi qu'il fasse",
        "Un crédit par étape de travail (deux en « Expert ») ; une étape qui n'a rien produit est rendue",
        "Un abonnement à part",
      ],
      answerIndex: 2,
      explanation: "Le total s'affiche sous sa réponse. Une demande cadrée en une fois coûte moins cher que cinq demandes floues.",
    },
    {
      id: "q8",
      question: "L'assistant vous donne le montant total des affaires « Négociation ». Vous devez le citer en comité.",
      options: ["Vous le citez tel quel", "Vous le vérifiez dans CRM › Affaires", "Vous lui redemandez", "Vous l'arrondissez"],
      answerIndex: 1,
      explanation: "Il rédige à partir de vos données : il peut résumer ou arrondir. La liste fait foi ; lui redemander ne prouve rien.",
    },
  ],
};
