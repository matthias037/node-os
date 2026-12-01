import type { Course } from "./types";

/**
 * Se servir des Sessions IA — enregistrer, transcrire, donner suite.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans `components/sessions/` et
 *     `config/sessions.ts` : l'attestation « J'atteste avoir informé les
 *     participants… », « Enregistrer » et « Importer un fichier », « Qui pourra
 *     lire le compte-rendu », « Suites à donner », « Écouter ce passage »,
 *     « Exporter en PDF », « Envoyer par e-mail » ;
 *   • les TARIFS EXACTS : 2 crédits par minute commencée, 2 pour l'analyse
 *     (`CREDITS_PAR_MINUTE_AUDIO`, `CREDITS_ANALYSE`) — la version précédente
 *     ne donnait pas de chiffre ;
 *   • la CONFIDENTIALITÉ telle qu'elle est : « Toute l'entreprise » ou
 *     « Moi seul », l'accès de la direction, l'exception de l'entretien
 *     enregistré sur soi, « Confidentialité des séances » et son journal ;
 *   • des EXERCICES vérifiés dans les données : un enregistrement fait par la
 *     personne, puis une question à l'assistant des Sessions ;
 *   • des QUESTIONS ÉCLAIR, et un examen en SITUATIONS.
 */
export const SESSIONS_COURSE: Course = {
  id: "logiciel-sessions",
  title: "Enregistrer et exploiter vos réunions",
  outcome:
    "Enregistrer une réunion, un entretien ou un audit dans les règles, vérifier son compte-rendu à l'écoute, et ouvrir en un clic la tâche, la relance ou le message qu'elle appelle.",
  level: "Débutant",
  duration: "35 min",
  requiredFeature: "sessions",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "avant",
      title: "Avant d'enregistrer",
      summary: "Le type de séance, l'accord des participants, et qui pourra lire.",
      steps: [
        {
          id: "types",
          title: "Réunion, entretien, audit",
          objective: "Choisir le type de séance, parce qu'il décide du compte-rendu produit.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur « Nouvel enregistrement », trois boutons : « Réunion », « Entretien », « Audit ». Chacun a son compte-rendu, et le choix se fait avant d'enregistrer.",
            },
            {
              kind: "text",
              content:
                "Une réunion donne « L'essentiel », les « Sujets abordés », les « Décisions actées » et les « Actions à mener ». Un entretien : « Points forts », « Axes de progrès », « Objectifs et engagements ». Un audit : « Constats », « Non-conformités » cotées mineure, majeure ou critique, et un « Plan d'action correctif ».",
            },
            {
              kind: "question",
              question: "Vous enregistrez la visite d'un fournisseur pour contrôler ses procédures qualité. Quel type ?",
              options: ["Réunion", "Entretien", "Audit", "Peu importe, le compte-rendu est le même"],
              reponse: 2,
              explication:
                "Un audit relève des constats et des non-conformités cotées, avec un plan d'action. Analysé comme une réunion, il perdrait ses non-conformités.",
            },
          ],
        },
        {
          id: "consentement",
          title: "L'accord des participants",
          objective: "Prévenir les personnes présentes et cocher l'attestation, sans quoi rien ne démarre.",
          blocks: [
            {
              kind: "text",
              content:
                "Enregistrer une conversation à l'insu des participants est puni par la loi. L'écran le dit sous « Consentement des participants », et précise que l'audio part chez Mistral, en Europe, pour être transcrit puis analysé.",
            },
            {
              kind: "key",
              title: "Pas de case, pas d'enregistrement",
              content:
                "Tant que « J'atteste avoir informé les participants de cet enregistrement et de son analyse automatique » n'est pas cochée, « Enregistrer » reste inactif. Le serveur refuse aussi de créer la séance sans elle.",
            },
            {
              kind: "pitfall",
              title: "Cocher sans avoir prévenu",
              content:
                "La case est votre déclaration, pas une formalité. Dites-le à voix haute en début de séance : « Je l'enregistre pour le compte-rendu, ça vous va ? »",
            },
            {
              kind: "question",
              question: "« Importer un fichier » : un enregistrement fait hier sur votre téléphone. Faut-il encore cocher l'attestation ?",
              options: [
                "Non, l'enregistrement est déjà fait",
                "Oui : sans elle, l'import est désactivé lui aussi",
                "Seulement pour un entretien",
                "Seulement si plus de deux personnes parlent",
              ],
              reponse: 1,
              explication:
                "L'attestation vaut pour l'enregistrement ET son analyse automatique. Sans elle, ni « Enregistrer » ni « Importer un fichier » ne fonctionnent.",
            },
          ],
        },
        {
          id: "visibilite",
          title: "Qui pourra lire le compte-rendu",
          objective: "Choisir la visibilité d'une séance en sachant ce que voit la direction.",
          blocks: [
            {
              kind: "text",
              content:
                "« Qui pourra lire le compte-rendu » : « Toute l'entreprise » ou « Moi seul ». Le choix vaut aussi pour l'audio et la transcription. Par défaut, un entretien est en « Moi seul » ; il demande la « Personne concernée », qui pourra le lire et l'écouter.",
            },
            {
              kind: "key",
              title: "« Moi seul » n'exclut pas la direction",
              content:
                "La direction peut accéder à une séance privée : elle est responsable des données de l'entreprise. Seule exception : l'entretien qu'un salarié enregistre sur lui-même et garde privé — elle en voit l'existence, sans pouvoir l'écouter.",
            },
            {
              kind: "text",
              content:
                "Le Dirigeant règle la visibilité par type dans « Paramètres », « Confidentialité des séances » ; « Imposer ces réglages » empêche de la changer à l'enregistrement. Le « Journal des accès » y consigne ses lectures et écoutes des séances d'autrui, et toute suppression.",
            },
            {
              kind: "question",
              question: "Les boutons de visibilité sont grisés quand vous enregistrez. Pourquoi ?",
              options: [
                "Votre forfait ne le permet pas",
                "La séance est trop longue",
                "Le micro n'est pas autorisé",
                "La direction a imposé la visibilité de ce type de séance",
              ],
              reponse: 3,
              explication:
                "Avec « Imposer ces réglages », l'écran affiche « Ce réglage est fixé par la direction pour toutes les séances de ce type ».",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "enregistrer",
      title: "Enregistrer ou importer",
      summary: "Le micro de l'appareil ou un fichier existant, puis ce que la séance coûte.",
      steps: [
        {
          id: "capturer",
          title: "« Enregistrer » ou « Importer un fichier »",
          objective: "Capturer une séance, en direct ou depuis un fichier audio.",
          blocks: [
            {
              kind: "text",
              content:
                "« Enregistrer » utilise le micro de l'appareil : le navigateur demande l'autorisation, un compteur tourne, puis « Arrêter l'enregistrement ». « Importer un fichier » prend un audio déjà fait (MP3, M4A, WAV, OGG, FLAC, WebM), 25 Mo au plus.",
            },
            {
              kind: "text",
              content:
                "L'« Intitulé » est facultatif : sans titre, la séance prend la date du jour. Ensuite tout s'enchaîne seul — « Transcription de l'enregistrement », puis « Rédaction du compte-rendu » — et la séance passe de « Transcription… » à « Analyse… » puis « Terminée ».",
            },
            {
              kind: "pitfall",
              title: "« Accès au micro refusé »",
              content:
                "Le navigateur a bloqué le micro. Autorisez-le dans ses réglages, puis réessayez — ou enregistrez sur votre téléphone et importez le fichier.",
            },
            {
              kind: "exercice",
              id: "premier-enregistrement",
              titre: "Enregistrez une vraie séance courte",
              consigne:
                "Un vrai point d'une minute : le tour des actions de la semaine avec un collègue prévenu, ou dicté seul. Compter quatre crédits pour une minute (deux pour l'audio, deux pour l'analyse).",
              gestes: [
                "Ouvrez Sessions IA, « Nouvel enregistrement ».",
                "Cochez « J'atteste avoir informé les participants… ».",
                "Choisissez « Réunion » et « Qui pourra lire le compte-rendu ».",
                "Cliquez « Enregistrer », parlez, puis « Arrêter l'enregistrement » (ou « Importer un fichier »).",
                "Attendez « Terminée » sur la séance.",
              ],
              guide: "sessions",
              verification: { base: "sessions" },
            },
          ],
        },
        {
          id: "couts",
          title: "Ce que coûte une séance",
          objective: "Estimer les crédits d'une séance avant de l'enregistrer.",
          blocks: [
            {
              kind: "text",
              content:
                "La transcription coûte 2 crédits par minute commencée — 2 au moins —, débités une fois la transcription réussie. L'analyse coûte 2 crédits. Une réunion de 45 minutes : 90 crédits d'audio, plus 2 pour le compte-rendu.",
            },
            {
              kind: "key",
              title: "Coupez pendant les apartés",
              content:
                "Une pause-café enregistrée se paie à la minute et n'ajoute rien au compte-rendu. Arrêtez, puis lancez une nouvelle séance après.",
            },
            {
              kind: "text",
              content:
                "Sur une séance terminée, « Relancer l'analyse (2 crédits) » refait le compte-rendu sans repayer l'audio. Pour nommer les intervenants, pas besoin : « Participants » suffit, gratuitement.",
            },
            {
              kind: "question",
              question: "Combien coûte une réunion de 30 minutes et 10 secondes, compte-rendu compris ?",
              options: ["32 crédits", "62 crédits", "64 crédits", "60 crédits"],
              reponse: 2,
              explication:
                "31 minutes commencées × 2 crédits = 62, plus 2 pour l'analyse : 64. La minute entamée compte en entier.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "exploiter",
      title: "Exploiter le compte-rendu",
      summary: "Vérifier à l'écoute, nommer les intervenants, donner suite, diffuser.",
      steps: [
        {
          id: "lire",
          title: "Vérifier à la source",
          objective: "Contrôler une décision à l'écoute avant de la diffuser.",
          blocks: [
            {
              kind: "text",
              content:
                "La séance a deux onglets : « Compte-rendu » et « Transcription ». Une décision porte « Dit par » et l'« Extrait » cité ; l'instant à côté lance l'écoute à cet endroit (« Écouter ce passage »).",
            },
            {
              kind: "key",
              title: "Un extrait est cherché dans l'enregistrement",
              content:
                "S'il n'y est pas, l'écran l'écrit : « Les mots cités n'ont pas été retrouvés dans l'enregistrement : à vérifier à l'écoute. » Même chose pour un chiffre : « Chiffre à vérifier à l'écoute ».",
            },
            {
              kind: "text",
              content:
                "« Participants » : nommez les intervenants, puis « Enregistrer les noms ». Ils s'affichent aussitôt dans le compte-rendu et la transcription, sans relancer l'analyse.",
            },
            {
              kind: "question",
              question: "Une décision dit « Budget validé à 12 000 € », marquée « Chiffre à vérifier à l'écoute ». Vous devez l'envoyer au client.",
              options: [
                "Vous écoutez le passage avant d'envoyer",
                "Vous l'envoyez : l'IA a compris",
                "Vous relancez l'analyse jusqu'à ce que l'alerte disparaisse",
                "Vous supprimez la séance",
              ],
              reponse: 0,
              explication:
                "Le chiffre n'a pas été retrouvé tel quel dans la transcription : seule l'écoute tranche. Relancer l'analyse coûte 2 crédits et ne vérifie rien.",
            },
          ],
        },
        {
          id: "suites",
          title: "Donner suite",
          objective: "Ouvrir depuis le compte-rendu la tâche, la relance, le message ou le devis qu'une action appelle.",
          blocks: [
            {
              kind: "text",
              content:
                "« Suites à donner » liste ce que la séance a laissé à faire, avec sa destination : « Tâche du planning », « Relance du CRM », « Message à écrire », « Devis à préparer », et « Piste du CRM » pour un prospect évoqué.",
            },
            {
              kind: "key",
              title: "Rien n'est créé à votre place",
              content:
                "« Ouvrir le formulaire prérempli » (ou « Ouvrir le message prérempli ») ouvre le bon écran déjà rempli. Vous relisez, vous enregistrez : rien n'est créé ni envoyé automatiquement.",
            },
            {
              kind: "text",
              content:
                "Pour diffuser : « Envoyer par e-mail » ouvre le compte-rendu en brouillon dans la messagerie, « Exporter en PDF » l'imprime. Les « Points de vigilance » ne partent pas dans l'e-mail.",
            },
            {
              kind: "text",
              content:
                "Le bouton rond, en bas à droite, ouvre l'« Assistant Sessions ». Il lit les comptes-rendus et transcriptions que vous pouvez consulter ; sur une séance, il propose « Quelles actions sont à mener, et par qui ? ».",
            },
            {
              kind: "exercice",
              id: "questionner-la-seance",
              titre: "Interrogez l'assistant sur votre séance",
              consigne:
                "Sur la séance que vous venez d'enregistrer, demandez à l'assistant les actions à mener et par qui, puis comparez avec « Suites à donner ». Compter un ou deux crédits.",
              gestes: [
                "Ouvrez Sessions IA, « Toutes les sessions », puis votre séance.",
                "Cliquez le bouton rond, en bas à droite.",
                "Cliquez « Quelles actions sont à mener, et par qui ? », ou écrivez votre question.",
                "Comparez sa réponse avec « Suites à donner ».",
              ],
              ecran: { href: "/sessions/toutes", libelle: "Ouvrir toutes les sessions" },
              verification: { base: "assistant" },
            },
            {
              kind: "pitfall",
              title: "Donner suite à une action sans responsable",
              content:
                "« On verra pour le devis » n'est pas une action. Une tâche que personne ne porte reste au planning sans être faite : nommez qui, avant d'enregistrer.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous menez l'entretien annuel d'une salariée et voulez l'enregistrer. Quels réglages ?",
      options: [
        "« Réunion », « Toute l'entreprise »",
        "« Entretien », la « Personne concernée », et « Moi seul »",
        "« Audit », « Moi seul »",
        "« Entretien », « Toute l'entreprise »",
      ],
      answerIndex: 1,
      explanation:
        "Le type « Entretien » produit points forts, axes de progrès et objectifs. La personne concernée pourra lire le compte-rendu : il porte sur elle.",
    },
    {
      id: "q2",
      question: "La réunion commence, vous êtes pressé : « Enregistrer » ne réagit pas.",
      options: [
        "Le forfait est épuisé",
        "Il faut d'abord écrire un intitulé",
        "L'attestation « J'atteste avoir informé les participants… » n'est pas cochée",
        "Il faut d'abord choisir « Audit »",
      ],
      answerIndex: 2,
      explanation:
        "« Cochez l'attestation ci-dessus pour activer l'enregistrement. » L'intitulé est facultatif : sans lui, la séance prend la date du jour.",
    },
    {
      id: "q3",
      question: "Une réunion d'une heure tout juste : combien de crédits, compte-rendu compris ?",
      options: ["62", "120", "2", "122"],
      answerIndex: 3,
      explanation:
        "60 minutes × 2 crédits = 120 pour la transcription, plus 2 pour l'analyse. D'où l'intérêt de couper pendant les apartés.",
    },
    {
      id: "q4",
      question: "Un client demande une preuve de ce qui a été décidé en réunion. Que lui montrez-vous ?",
      options: [
        "Le passage cité, écouté depuis l'instant de la décision",
        "Le résumé « L'essentiel »",
        "Le PDF, qui vaut procès-verbal",
        "Une nouvelle analyse",
      ],
      answerIndex: 0,
      explanation:
        "L'extrait cité et son instant permettent de réécouter les mots prononcés. Le PDF le dit lui-même : il n'a pas valeur de procès-verbal.",
    },
    {
      id: "q5",
      question: "Le compte-rendu propose « Relancer Dupont pour le devis » vers « Relance du CRM ». Vous cliquez. Que se passe-t-il ?",
      options: [
        "La relance est créée aussitôt",
        "Un e-mail part chez Dupont",
        "Le Dirigeant reçoit une demande d'accord",
        "L'écran de relance s'ouvre prérempli : vous relisez et enregistrez",
      ],
      answerIndex: 3,
      explanation:
        "« Chaque suite ouvre le bon écran, déjà rempli de ce que la séance en a dit. Vous relisez et enregistrez vous-même. »",
    },
    {
      id: "q6",
      question: "Le compte-rendu parle de « speaker_1 » et « speaker_2 ». Vous voulez les vrais noms.",
      options: [
        "« Relancer l'analyse (2 crédits) »",
        "« Participants » : nommer, puis « Enregistrer les noms »",
        "Réenregistrer la réunion",
        "Modifier le PDF à la main",
      ],
      answerIndex: 1,
      explanation:
        "Les noms s'affichent aussitôt dans le compte-rendu et la transcription, sans relancer l'analyse — donc sans crédit.",
    },
    {
      id: "q7",
      question: "Salarié, vous enregistrez votre propre entretien et le gardez en « Moi seul ». La direction…",
      options: [
        "Peut l'écouter quand elle veut",
        "Le lit, mais sans l'audio",
        "En voit l'existence et peut le supprimer à votre demande, sans pouvoir l'écouter",
        "Ne sait pas qu'il existe",
      ],
      answerIndex: 2,
      explanation:
        "C'est l'exception à l'accès de la direction aux séances privées. Pour toute autre séance en « Moi seul », la direction peut y accéder, et ses lectures sont consignées au « Journal des accès ».",
    },
    {
      id: "q8",
      question: "Vous avez enregistré un salon client sur votre téléphone (40 Mo). L'import est refusé.",
      options: [
        "Le fichier dépasse 25 Mo : découpez-le",
        "Le format téléphone n'est jamais accepté",
        "Il faut l'envoyer par e-mail à l'assistant",
        "Il faut cocher « Audit »",
      ],
      answerIndex: 0,
      explanation:
        "« Importer un fichier » accepte 25 Mo au plus, dans les formats audio courants (MP3, M4A, WAV…). Au-delà, c'est une séance de plusieurs heures à découper.",
    },
  ],
};
