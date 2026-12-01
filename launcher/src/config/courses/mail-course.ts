import type { Course } from "./types";

/**
 * Se servir de NØDE Mail — vos boîtes, dans le logiciel.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`components/settings/
 *     messagerie.tsx`, `config/messagerie.ts`, `components/mail/*`,
 *     `config/accompagnement.ts`) : « Raccorder une boîte », « Votre
 *     hébergeur », « Qui relève cette boîte », « Actualiser », « Envoyer plus
 *     tard »… La version précédente disait que Gmail se raccorde « par un
 *     bouton (OAuth) » : c'est faux, il faut un mot de passe d'application. Elle
 *     parlait aussi d'un « agent » qui n'envoie jamais rien, d'un « Envoyer par
 *     e-mail » et d'un recomptage des pièces jointes qu'on ne trouve pas à
 *     l'écran ;
 *   • des EXERCICES faits dans la vraie messagerie et vérifiés dans les données :
 *     une boîte raccordée par la personne, un échange avec l'assistant de la
 *     messagerie ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, et un examen en SITUATIONS.
 *
 * Un salarié peut raccorder SA boîte personnelle (`api/settings/messagerie`,
 * `requireSession`) : seule la boîte partagée, ou au nom d'un autre, est
 * réservée au Dirigeant. Le cours reste donc ouvert à tous.
 */
export const MAIL_COURSE: Course = {
  id: "logiciel-mail",
  title: "Votre messagerie dans NØDE OS",
  outcome:
    "Raccorder votre boîte, lire et ranger le courrier, écrire et programmer un envoi, et retrouver chaque échange sur le devis ou la fiche du client.",
  level: "Débutant",
  duration: "35 min",
  requiredFeature: "mail",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "raccorder",
      title: "Raccorder une boîte",
      summary: "Votre vraie adresse, relevée et utilisée par NØDE OS — et qui la lit.",
      steps: [
        {
          id: "boite",
          title: "Raccorder votre boîte",
          objective: "Raccorder une adresse professionnelle, chez un hébergeur connu ou avec ses serveurs.",
          blocks: [
            {
              kind: "text",
              content:
                "NØDE Mail relève et envoie avec VOS adresses : vos correspondants voient votre adresse habituelle. Tout commence dans Paramètres › « Boîtes mail » (depuis la messagerie : « Régler mes boîtes »), bouton « Raccorder une boîte ».",
            },
            {
              kind: "text",
              content:
                "Saisissez l'« Adresse e-mail » et le « Nom affiché ». Dans « Votre hébergeur », Gmail / Google Workspace, OVHcloud, Gandi, IONOS (1&1), Infomaniak et Hostinger remplissent les serveurs ; sinon, « Autre — je saisis les serveurs ». Puis le « Mot de passe », et « Raccorder ».",
            },
            {
              kind: "key",
              title: "La connexion est essayée avant d'être acceptée",
              content:
                "« Raccorder » vérifie vos identifiants auprès de votre hébergeur. Si la boîte est acceptée, c'est que le serveur a répondu ; sinon, l'écran dit pourquoi — mot de passe refusé ou serveur injoignable.",
            },
            {
              kind: "pitfall",
              title: "Le mot de passe habituel de Gmail",
              content:
                "Google le refuse. Il faut un « mot de passe d'application », créé sur myaccount.google.com/apppasswords, avec la validation en deux étapes active. Chez Hostinger, c'est le mot de passe de la boîte, pas celui du compte.",
            },
            {
              kind: "text",
              content:
                "Deux cases disent ce que fait la boîte : « Relever les messages reçus » (toutes les dix minutes) et « Envoyer depuis cette adresse ». Le mot de passe est conservé chiffré : NØDE OS ne peut pas le relire, et « Corriger » vous redemande serveurs et mot de passe.",
            },
            {
              kind: "exercice",
              id: "raccorder-boite",
              titre: "Raccordez votre boîte professionnelle",
              consigne:
                "Raccordez votre propre adresse professionnelle — celle d'où partent vos messages. Pas une adresse d'essai : c'est elle que relèveront la messagerie et vos envois.",
              gestes: [
                "Ouvrez Paramètres › « Boîtes mail », puis cliquez « Raccorder une boîte ».",
                "« Adresse e-mail » et « Nom affiché ».",
                "« Votre hébergeur » : choisissez le vôtre, ou « Autre — je saisis les serveurs ».",
                "« Mot de passe » : pour Gmail, un mot de passe d'application.",
                "Laissez « Relever les messages reçus » et « Envoyer depuis cette adresse » cochées, puis cliquez « Raccorder ».",
              ],
              guide: "messagerie",
              verification: { base: "messagerie" },
            },
            {
              kind: "question",
              question: "Vous raccordez votre adresse Gmail : l'écran indique que Google refuse le mot de passe. Que faites-vous ?",
              options: [
                "Vous ressaisissez le même mot de passe, plus lentement",
                "Vous choisissez « Autre — je saisis les serveurs »",
                "Vous créez un mot de passe d'application chez Google et vous le saisissez",
                "Vous attendez le lendemain",
              ],
              reponse: 2,
              explication:
                "Google refuse le mot de passe du compte. Le mot de passe d'application, créé sur myaccount.google.com/apppasswords (validation en deux étapes active), est celui qu'il faut saisir.",
            },
          ],
        },
        {
          id: "qui-lit",
          title: "Qui lit, qui répond, quelle signature",
          objective: "Savoir qui voit une boîte, et régler sa signature.",
          blocks: [
            {
              kind: "text",
              content:
                "Une boîte personnelle n'est lue que par son titulaire : le Dirigeant lui-même ne la voit pas. Un salarié raccorde sa propre boîte personnelle ; seule la direction déclare une boîte partagée, comme contact@.",
            },
            {
              kind: "text",
              content:
                "Le Dirigeant le règle dans « Qui relève cette boîte » : « Une seule personne » (avec son « Titulaire ») ou « Plusieurs personnes ». Pour une boîte partagée, « Qui y a accès » donne la lecture, et « peut répondre » le droit d'écrire depuis cette adresse.",
            },
            {
              kind: "key",
              title: "Deux signatures, l'une sous l'autre",
              content:
                "Le bouton « Signature » d'une boîte ouvre « Votre signature nominative » — chacun règle la sienne, même sur une boîte partagée. Le Dirigeant y règle aussi la « Signature de l'entreprise », ajoutée dessous pour tous.",
            },
            {
              kind: "pitfall",
              title: "Passer une boîte personnelle en partagée",
              content:
                "L'écran ne le permet pas : les nouveaux membres liraient toute la correspondance déjà reçue. Une adresse commune se déclare partagée dès le départ.",
            },
            {
              kind: "question",
              question: "Un nouveau commercial doit lire contact@ et y répondre. Qui peut le lui ouvrir ?",
              options: [
                "Lui-même, en raccordant contact@",
                "Le Dirigeant : « Plusieurs personnes », puis le cocher dans « Qui y a accès » avec « peut répondre »",
                "N'importe quel collègue qui a le mot de passe",
                "Personne : une boîte n'a qu'un lecteur",
              ],
              reponse: 1,
              explication:
                "Un salarié ne déclare que sa boîte personnelle. Une boîte partagée est réglée par la direction, qui choisit qui lit et qui peut répondre.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "quotidien",
      title: "Le courrier au quotidien",
      summary: "Lire, ranger, écrire, joindre, programmer.",
      steps: [
        {
          id: "lire-ranger",
          title: "Lire et ranger",
          objective: "Trouver un message tout de suite, et ranger un expéditeur une fois pour toutes.",
          blocks: [
            {
              kind: "text",
              content:
                "NØDE Mail tient en trois colonnes : vos boîtes, la liste, le message. À gauche : « Boîte de réception », « Messages suivis » (vos étoiles), « Messages envoyés », « Corbeille », « Indésirables ».",
            },
            {
              kind: "text",
              content:
                "La réception se range en onglets : Principale, Notifications, Promotions, Réseaux — et « Tous », qui montre tout, sans tri. Ce sont des règles, pas une IA, et les vôtres passent avant celles du logiciel.",
            },
            {
              kind: "key",
              title: "Ranger une fois, pour tous ses messages",
              content:
                "Cochez des messages, « Ranger dans », choisissez l'onglet : l'expéditeur est retenu, ses autres messages suivent. « Mes règles de tri » montre ces règles ; supprimer une règle rend ses messages au tri automatique.",
            },
            {
              kind: "text",
              content:
                "La relève a lieu toutes les dix minutes, et à l'ouverture de l'écran. « Actualiser » relève vos boîtes tout de suite. Une pastille compte les messages arrivés depuis votre dernier passage — pas les non lus.",
            },
            {
              kind: "question",
              question: "Un client vient de vous dire qu'il a répondu ; vous ne voyez rien en Principale. Le premier geste ?",
              options: [
                "« Actualiser », puis regarder l'onglet « Tous »",
                "Raccorder la boîte une seconde fois",
                "Attendre une heure",
                "Demander au client de renvoyer",
              ],
              reponse: 0,
              explication:
                "« Actualiser » relève sans attendre les dix minutes. « Tous » montre la réception sans tri : un message rangé ailleurs y apparaît.",
            },
          ],
        },
        {
          id: "ecrire",
          title: "Écrire, joindre, programmer",
          objective: "Envoyer un message avec ses pièces jointes, maintenant ou à l'heure choisie.",
          blocks: [
            {
              kind: "text",
              content:
                "« Nouveau message » : « Depuis » (la boîte d'envoi), « Destinataires », « Copie », « Objet », « Votre message ». Sur un message reçu : « Répondre », « Répondre à tous » ou « Transférer » — qui propose « Joindre les pièces du message d'origine ».",
            },
            {
              kind: "text",
              content:
                "« Joindre un fichier » accepte 10 Mo par fichier, 15 Mo au total : au-delà, la plupart des messageries refuseraient le message, et l'écran le dit avant l'envoi.",
            },
            {
              kind: "key",
              title: "Envoyer plus tard",
              content:
                "Cochez « Envoyer plus tard », choisissez la « Date et heure d'envoi », puis « Programmer ». Le message part à l'heure dite sans que vous reveniez.",
            },
            {
              kind: "pitfall",
              title: "Compter corriger un envoi programmé depuis NØDE Mail",
              content:
                "Jusqu'au départ, il reste modifiable depuis votre serveur de messagerie, pas depuis cet écran. Relisez avant de cliquer « Programmer ».",
            },
            {
              kind: "question",
              question: "Vous voulez joindre trois plans de 6 Mo chacun. Que se passe-t-il ?",
              options: [
                "Tout part, compressé",
                "Le message part sans les pièces",
                "Le serveur coupe l'envoi sans rien dire",
                "Le troisième est refusé à l'écran : le total dépasserait 15 Mo",
              ],
              reponse: 3,
              explication:
                "Chaque fichier passe (moins de 10 Mo), mais le total est plafonné à 15 Mo. Envoyez le troisième plan dans un second message.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "relie",
      title: "Le courrier relié à vos clients",
      summary: "Devis, factures, fiches du CRM, et l'assistant de la messagerie.",
      steps: [
        {
          id: "documents",
          title: "Devis, factures et fiches clients",
          objective: "Envoyer un document depuis votre adresse, et retrouver les échanges sur la bonne fiche.",
          blocks: [
            {
              kind: "text",
              content:
                "Si votre forfait comprend la gestion, « Envoyer le devis par e-mail » et « Envoyer la facture par e-mail » les adressent au client, PDF joint, depuis votre boîte. Sans boîte raccordée, ils ne peuvent pas partir par e-mail.",
            },
            {
              kind: "text",
              content:
                "Côté réponses, le Dirigeant coche « Ramener les réponses sur le devis ou la facture concernée » sur UNE boîte : la réponse du client s'affiche sur le document. Une seule boîte peut le faire ; la cocher ailleurs la retire de la précédente.",
            },
            {
              kind: "text",
              content:
                "Dans le CRM, les messages échangés avec l'adresse d'une piste, d'une affaire ou d'un contact s'affichent sur sa fiche, sans rien rattacher à la main. Chacun n'y voit que les messages des boîtes auxquelles il a accès.",
            },
            {
              kind: "key",
              title: "Un inconnu vous écrit : proposé, jamais créé",
              content:
                "Sous le message : « … n'a pas encore de fiche dans votre CRM », et « Ouvrir le formulaire prérempli ». Le clic ouvre un formulaire ; c'est vous qui enregistrez. Rien n'est créé d'office.",
            },
            {
              kind: "question",
              question: "Un expéditeur inconnu demande un devis. NØDE Mail affiche « n'a pas encore de fiche dans votre CRM ». Où en est sa fiche ?",
              options: [
                "Elle est déjà créée en piste",
                "Elle sera créée cette nuit",
                "Elle n'existe pas : « Ouvrir le formulaire prérempli », vérifier, enregistrer",
                "Elle est créée dès que vous répondez",
              ],
              reponse: 2,
              explication:
                "Rien n'est créé sans vous : la création automatique avait produit des dizaines de fiches parasites. Le formulaire est prérempli, l'enregistrement est votre geste.",
            },
          ],
        },
        {
          id: "assistant",
          title: "L'assistant de la messagerie",
          objective: "Faire préparer une réponse, et garder la main sur l'envoi.",
          blocks: [
            {
              kind: "text",
              content:
                "Le bouton de l'assistant, en bas à droite de NØDE Mail, ouvre l'« Assistant Messagerie ». Il lit les messages des boîtes que vous relevez, jamais plus. Un message ouvert, il propose « Résume ce message », « Prépare une réponse à ce message », « Crée une tâche à partir de ce message ».",
            },
            {
              kind: "key",
              title: "Rien ne part sans votre accord",
              content:
                "Il prépare un brouillon que vous relisez et envoyez vous-même. S'il propose d'envoyer, la carte « Votre accord est nécessaire » attend « Faire » ; « Ne pas faire » l'arrête. Chaque étape de travail coûte un crédit, le total s'affiche sous sa réponse.",
            },
            {
              kind: "compare",
              badLabel: "Demande floue",
              bad: "« Réponds à ce client. »",
              goodLabel: "Demande cadrée",
              good: "« Prépare une réponse de 80 mots : nous confirmons jeudi, nous apportons les échantillons, une seule question sur l'accès au chantier. Ne promets ni prix ni délai. »",
            },
            {
              kind: "exercice",
              id: "assistant-messagerie",
              titre: "Faites préparer la réponse à un vrai message",
              consigne:
                "Ouvrez un vrai message reçu qui attend une réponse et demandez à l'assistant de la préparer. Relisez-la ; n'envoyez que si elle est juste. Compter un ou deux crédits.",
              gestes: [
                "Dans NØDE Mail, ouvrez le message.",
                "Cliquez le bouton de l'assistant, en bas à droite.",
                "Choisissez « Prépare une réponse à ce message », ou écrivez votre demande cadrée.",
                "Relisez le brouillon : aucune promesse de prix, de remise ou de délai que vous n'avez pas décidée.",
              ],
              ecran: { href: "/mail", libelle: "Ouvrir NØDE Mail" },
              verification: { base: "assistant" },
            },
            {
              kind: "pitfall",
              title: "Envoyer le brouillon tel quel",
              content:
                "Il rédige à partir du message et de vos données ; le ton, les engagements et le destinataire restent à vérifier. Une réponse partie se rattrape mal.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous raccordez la boîte d'un domaine hébergé chez OVHcloud. Quel est le geste le plus sûr pour les serveurs ?",
      options: [
        "Les deviner d'après le nom du domaine",
        "Choisir « OVHcloud » dans « Votre hébergeur » : les serveurs se remplissent",
        "Les laisser vides",
        "Demander à l'assistant de les remplir",
      ],
      answerIndex: 1,
      explanation:
        "Les hébergeurs proposés remplissent leurs serveurs. Pour un autre hébergeur, « Autre — je saisis les serveurs » : ses serveurs sont dans son espace client.",
    },
    {
      id: "q2",
      question: "Vous êtes Dirigeant. Un salarié vous demande de lire sa boîte personnelle pendant ses congés. Que permet NØDE OS ?",
      options: [
        "Vous la lisez depuis « Boîtes mail »",
        "Vous la lisez depuis « Tous »",
        "L'assistant vous la résume",
        "Rien : une boîte personnelle n'est lue que par son titulaire",
      ],
      answerIndex: 3,
      explanation:
        "Le Dirigeant ne voit pas les boîtes personnelles. Pour un courrier à plusieurs, c'est une boîte partagée qu'il faut, déclarée comme telle dès le départ.",
    },
    {
      id: "q3",
      question: "Les lettres d'information d'un fournisseur arrivent chaque semaine en Principale. Que faites-vous ?",
      options: [
        "Vous cochez l'une d'elles, « Ranger dans » Promotions : ses autres messages suivent",
        "Vous les supprimez une par une",
        "Vous demandez à l'assistant de les trier chaque lundi",
        "Rien, le tri ne se règle pas",
      ],
      answerIndex: 0,
      explanation:
        "« Ranger dans » retient l'expéditeur : ses messages suivants iront au bon onglet. La règle se voit, et se supprime, dans « Mes règles de tri ».",
    },
    {
      id: "q4",
      question: "Vous finissez une proposition vendredi à 19 h et voulez qu'elle arrive lundi à 8 h. Que faites-vous ?",
      options: [
        "Vous la gardez en brouillon et mettez un réveil",
        "Vous l'envoyez tout de suite",
        "« Envoyer plus tard », lundi 8 h, puis « Programmer »",
        "Vous la confiez à une automatisation",
      ],
      answerIndex: 2,
      explanation:
        "Le message part à l'heure dite sans que vous reveniez. Jusque-là, il ne se modifie que depuis votre serveur de messagerie : relisez avant.",
    },
    {
      id: "q5",
      question: "Votre mot de passe de messagerie a changé. Dans « Boîtes mail », votre boîte affiche « Mot de passe refusé par votre hébergeur ». Que faites-vous ?",
      options: [
        "« Corriger » : ressaisir les serveurs et le nouveau mot de passe",
        "Rien : elle continue de relever",
        "« Retirer » la boîte et attendre",
        "Demander au Dirigeant de la raccorder à votre place",
      ],
      answerIndex: 0,
      explanation:
        "Tant que le mot de passe est refusé, la boîte ne reçoit plus rien. Un salarié corrige lui-même sa boîte ; les serveurs sont redemandés car ils ne peuvent pas être relus.",
    },
    {
      id: "q6",
      question: "Vous voulez retrouver tous les e-mails échangés avec une piste avant de l'appeler. Où regardez-vous ?",
      options: [
        "Dans un dossier à créer à la main",
        "Dans les « Messages suivis » seulement",
        "Nulle part : il faut rattacher chaque message",
        "Sur la fiche de la piste, dans le CRM : les messages échangés avec son adresse y apparaissent",
      ],
      answerIndex: 3,
      explanation:
        "La fiche retrouve d'elle-même les messages échangés avec son adresse, parmi les boîtes auxquelles vous avez accès.",
    },
    {
      id: "q7",
      question: "Un prospect inconnu écrit pour un devis. Le message affiche « Ouvrir le formulaire prérempli ». Que se passe-t-il si vous ne cliquez pas ?",
      options: [
        "La piste est créée le soir",
        "Rien : aucune fiche n'est créée sans vous",
        "L'assistant la crée à votre place",
        "Le message passe en Notifications",
      ],
      answerIndex: 1,
      explanation:
        "L'action est proposée, jamais faite : c'est vous qui ouvrez le formulaire et enregistrez la piste.",
    },
    {
      id: "q8",
      question: "L'assistant de la messagerie propose d'envoyer la réponse qu'il a préparée. Vous ne cliquez sur rien. Que se passe-t-il ?",
      options: [
        "Il l'envoie au bout d'une minute",
        "Il l'envoie à la prochaine relève",
        "Rien : la carte « Votre accord est nécessaire » attend « Faire »",
        "Il l'enregistre comme envoyée",
      ],
      answerIndex: 2,
      explanation:
        "Rien ne part sans votre accord. « Ne pas faire » refuse ; le plus sûr reste de relire le brouillon et de l'envoyer vous-même.",
    },
  ],
};
