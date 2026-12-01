import type { Course } from "./types";

/**
 * Prendre en main NØDE OS — le socle commun à tous les logiciels.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code : l'accueil « Applications »
 *     (`app/(shell)/apps/page.tsx`), « Tous mes logiciels » (`ui/retour-hub.tsx`),
 *     le menu du compte (`shell/user-menu.tsx`), « Mon profil »
 *     (`settings/profil.tsx`), « Apprendre en faisant »
 *     (`formations/apprendre-en-faisant.tsx`) et la fenêtre de l'accompagnement
 *     (`accompagnement/accompagnement.tsx`) ;
 *   • une ERREUR RETIRÉE : la version précédente disait que le logo, l'adresse
 *     et les mentions de bas de page se règlent dans « Réglages → Entreprise ».
 *     Faux : l'écran ne porte ni logo, ni adresse, ni IBAN (voir
 *     `ops/ACCOMPAGNEMENT.md`). Retirés aussi : « Retour à NØDE OS » (le lien
 *     s'appelle « Tous mes logiciels ») et les tarifs de crédits approximatifs ;
 *   • des EXERCICES vérifiés dans les données : une demande à un assistant, un
 *     réglage IA personnel enregistré ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, et un examen en SITUATIONS.
 */
export const PRISE_EN_MAIN_COURSE: Course = {
  id: "logiciel-prise-en-main",
  title: "Prendre en main NØDE OS",
  outcome:
    "Se repérer dès le premier jour : ouvrir un logiciel et en changer, solliciter l'assistant en connaissant son prix, régler son compte, et apprendre sur les vrais écrans.",
  level: "Débutant",
  duration: "30 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "accueil",
      title: "L'accueil et les logiciels",
      summary: "Où sont les logiciels, comment on passe de l'un à l'autre, et comment on revient.",
      steps: [
        {
          id: "applications",
          title: "L'écran « Applications »",
          objective: "Ouvrir un logiciel depuis l'accueil, et lire ce que dit une tuile verrouillée.",
          blocks: [
            {
              kind: "text",
              content:
                "L'accueil s'appelle « Applications ». Il range les tuiles en deux blocs : « Logiciels Métier & de Gestion » (CRM, ERP, RH, NØDE Mail, Gantt) et « Outils IA » (Conversation IA, Sessions IA…). Une tuile ouvre son logiciel.",
            },
            {
              kind: "text",
              content:
                "Plus bas, « Inclus dans un forfait supérieur » montre ce que votre forfait ne comprend pas : ces tuiles portent la mention « Forfait supérieur ». Une tuile « Bientôt » annonce un logiciel pas encore ouvert.",
            },
            {
              kind: "key",
              title: "Les logiciels partagent les mêmes données",
              content:
                "Le client du CRM est celui des devis de l'ERP ; le salarié des RH est celui du planning. On ne ressaisit rien d'un logiciel à l'autre.",
            },
            {
              kind: "question",
              question: "Un collègue vous parle de MarketSeek. Sur votre accueil, sa tuile porte « Forfait supérieur ». Cela veut dire…",
              options: [
                "Que le logiciel est en panne",
                "Qu'il est réservé au Dirigeant",
                "Qu'il existe, mais que votre forfait ne le comprend pas",
                "Qu'il arrive bientôt",
              ],
              reponse: 2,
              explication:
                "« Forfait supérieur » signale un logiciel hors de votre forfait. Un logiciel pas encore ouvert porte « Bientôt » ; aucune tuile ne dit « réservé au Dirigeant ».",
            },
          ],
        },
        {
          id: "changer",
          title: "Passer d'un logiciel à l'autre",
          objective: "Changer de logiciel et revenir à l'accueil, sur ordinateur comme sur téléphone.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans un logiciel, le haut de la barre latérale porte « Tous mes logiciels » : il ramène à l'accueil. Juste dessous, « Visite guidée » rejoue la visite de ce logiciel.",
            },
            {
              kind: "text",
              content:
                "Depuis l'accueil, la barre de gauche liste aussi vos logiciels sous « Applications épinglées » : un clic pour ouvrir le bon. Sur téléphone, la barre latérale disparaît : une barre de raccourcis en bas, et « Menu » ouvre le reste.",
            },
            {
              kind: "pitfall",
              title: "Chercher la barre latérale sur téléphone",
              content:
                "Sous la largeur d'une tablette, elle n'est plus affichée. Le bouton « Menu », en bas, l'ouvre en tiroir — avec « Tous mes logiciels » en tête.",
            },
            {
              kind: "question",
              question: "Vous êtes dans l'ERP et vous devez ouvrir le CRM. Le chemin le plus court ?",
              options: [
                "Se déconnecter et se reconnecter",
                "« Tous mes logiciels » en haut de la barre latérale, puis la tuile CRM",
                "Le bouton rond de l'assistant",
                "Le menu de votre compte, « Paramètres »",
              ],
              reponse: 1,
              explication:
                "« Tous mes logiciels » ramène à l'accueil, d'où chaque tuile ouvre son logiciel. L'assistant travaille dans le logiciel où vous êtes ; il ne vous y emmène pas.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "ia",
      title: "L'assistant et les crédits",
      summary: "Le bouton rond de chaque logiciel, ce qu'il fait sans vous et ce qu'il ne fait jamais, et ce qu'il coûte.",
      steps: [
        {
          id: "assistant",
          title: "Le bouton rond, en bas à droite",
          objective: "Confier une tâche à l'assistant d'un logiciel en gardant la main.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans le CRM, l'ERP, les RH, les Projets, les Sessions IA ou la messagerie, un bouton rond en bas à droite ouvre l'assistant. Il lit les données de ce logiciel avec VOS droits : ce que vous ne voyez pas, il ne le voit pas.",
            },
            {
              kind: "key",
              title: "Rien ne part sans votre accord",
              content:
                "Quand il veut écrire ou envoyer, une carte « Votre accord est nécessaire » montre exactement quoi. « Faire » l'accepte, « Ne rien faire » l'arrête ; pendant qu'il travaille, le bouton d'envoi devient « Arrêter ».",
            },
            {
              kind: "compare",
              badLabel: "Demande floue",
              bad: "« Aide-moi avec mes clients. »",
              goodLabel: "Demande cadrée",
              good: "« Quelles pistes n'ont pas bougé depuis 15 jours ? Donne-les avec leur dernier échange. »",
            },
            {
              kind: "exercice",
              id: "premiere-demande",
              titre: "Posez une vraie question à l'assistant",
              consigne:
                "Dans un logiciel que vous utilisez, demandez à l'assistant une chose utile pour votre journée, puis vérifiez sa réponse à l'écran. Compter un ou deux crédits.",
              gestes: [
                "Ouvrez un logiciel (le CRM, par exemple) et cliquez le bouton rond, en bas à droite.",
                "Cliquez une question proposée, ou écrivez la vôtre dans « Dites ce que vous voulez faire… ».",
                "Si une carte « Votre accord est nécessaire » apparaît, lisez-la : « Faire » ou « Ne rien faire ».",
                "Comparez la réponse avec la liste du logiciel.",
              ],
              guide: "assistant",
              verification: { base: "assistant" },
            },
          ],
        },
        {
          id: "credits",
          title: "Les crédits, et où les lire",
          objective: "Savoir ce que coûte un usage de l'IA, et lire le solde de l'entreprise.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur l'accueil, en haut de la barre latérale, le compteur donne le solde de crédits, « sur … inclus ce mois-ci ». Un clic ouvre le détail : « Solde restant », « Prochain renouvellement », et « Acheter des crédits IA ».",
            },
            {
              kind: "text",
              content:
                "L'assistant d'un logiciel coûte un crédit par étape de travail (deux au niveau « Expert ») ; une étape qui n'a rien produit est rendue. La Conversation IA coûte un crédit en « Rapide », deux en « Approfondi ». Une séance des Sessions IA se paie à la minute enregistrée.",
            },
            {
              kind: "key",
              title: "Le prix se lit avant",
              content:
                "Dans le panneau de l'assistant, le prix d'une étape est écrit sous la saisie ; sous chaque réponse de la Conversation IA, le nombre de crédits pris. Une demande cadrée en une fois coûte moins que cinq demandes floues.",
            },
            {
              kind: "question",
              question: "L'assistant a travaillé en trois étapes, dont une qui n'a rien produit, au niveau « Standard ». Combien de crédits ?",
              options: ["Deux", "Trois", "Six", "Neuf"],
              reponse: 0,
              explication:
                "Un crédit par étape au niveau « Standard » (deux en « Expert »), et l'étape qui n'a rien produit est rendue : deux crédits.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "compte",
      title: "Votre compte",
      summary: "Le menu en haut à droite, votre profil, et la façon dont l'IA vous répond.",
      steps: [
        {
          id: "menu",
          title: "Le menu de votre compte",
          objective: "Trouver dans le menu du compte ce qui vous concerne, vous seul.",
          blocks: [
            {
              kind: "text",
              content:
                "Le rond à vos initiales (ou à votre photo), en haut à droite de l'accueil, ouvre votre menu : « Paramètres », « Mon profil », « Visite guidée », « Installer l'application », puis « Se déconnecter ». Le Dirigeant y trouve aussi « Accompagnement ».",
            },
            {
              kind: "text",
              content:
                "« Paramètres » ouvre le sommaire des réglages, rangés par thème : vous, l'équipe, l'abonnement, l'entreprise, la messagerie, la confidentialité et l'aide. Chaque tuile mène à sa page. « Visite guidée » rejoue le tour de l'accueil, quand les visites sont ouvertes à votre espace.",
            },
            {
              kind: "pitfall",
              title: "Chercher le logo ou l'IBAN dans « Paramètres de l'entreprise »",
              content:
                "Cet écran du Dirigeant porte la raison sociale, le SIREN, le n° de TVA, le régime de TVA et les coordonnées (téléphone, e-mail, site web). Aucun écran ne saisit aujourd'hui le logo ni l'IBAN.",
            },
            {
              kind: "question",
              question: "Vous voulez revoir le tour de l'accueil que vous aviez passé trop vite. Où ?",
              options: [
                "Dans le Support client",
                "Il ne se revoit pas",
                "Dans « Configuration IA »",
                "Dans le menu de votre compte, « Visite guidée »",
              ],
              reponse: 3,
              explication:
                "Le menu du compte porte « Visite guidée » tant que les visites sont ouvertes à votre espace. Dans un logiciel, le bouton du même nom rejoue la visite de CE logiciel.",
            },
          ],
        },
        {
          id: "profil",
          title: "« Mon profil »",
          objective: "Mettre à jour votre nom, votre photo et votre mot de passe.",
          blocks: [
            {
              kind: "text",
              content:
                "« Mon profil » a trois parties. « Identité » : « Ajouter une photo » et le « Nom complet », prénom puis nom — tel qu'il apparaît sur vos messages et vos documents. « Mot de passe » : l'actuel, le nouveau (8 caractères au moins), la confirmation.",
            },
            {
              kind: "text",
              content:
                "« Session » dit que vous êtes connecté sur cet appareil. Se déconnecter n'efface rien : vos données restent dans l'espace de l'entreprise.",
            },
            {
              kind: "key",
              title: "Une phrase vaut mieux qu'un mot compliqué",
              content:
                "C'est le conseil de l'écran lui-même : une phrase que vous seul connaissez se retient et résiste mieux qu'un mot bardé de symboles.",
            },
          ],
        },
        {
          id: "mes-reglages",
          title: "Comment l'IA vous répond",
          objective: "Régler le ton et la langue des réponses pour vous seul.",
          blocks: [
            {
              kind: "text",
              content:
                "« Configuration IA », dans la barre de gauche, commence par « Mes réglages » : « Ton et style », « Langue des réponses », « Niveau de réflexion ». Ils ne valent que pour vous ; laissés sur « Suivre l'entreprise », ils reprennent le réglage commun.",
            },
            {
              kind: "text",
              content:
                "Le ton se choisit parmi « Vouvoiement professionnel », « Tutoiement », « Bref et factuel » et « Chaleureux ». Le réglage s'enregistre dès que vous le changez.",
            },
            {
              kind: "exercice",
              id: "mes-reglages-ia",
              titre: "Réglez le ton de vos réponses",
              consigne:
                "Dans « Mes réglages », choisissez le ton qui vous convient vraiment — « Bref et factuel » si vous voulez des réponses courtes. Aucun crédit.",
              gestes: [
                "Dans la barre de gauche, ouvrez « Configuration IA ».",
                "Sous « Mes réglages », ouvrez « Ton et style ».",
                "Choisissez un ton : il s'enregistre aussitôt.",
              ],
              ecran: { href: "/ia/configuration", libelle: "Ouvrir la Configuration IA" },
              verification: { base: "preferences-ia" },
            },
            {
              kind: "question",
              question: "Vous réglez « Tutoiement » dans « Mes réglages ». Pour vos collègues…",
              options: [
                "Rien ne change : « Mes réglages » ne valent que pour vous",
                "Tout le monde passe au tutoiement",
                "Le Dirigeant doit valider",
                "Le réglage de l'entreprise est effacé",
              ],
              reponse: 0,
              explication:
                "« Mes réglages » sont personnels. Le réglage commun se fait dans « Réglages de l'entreprise », que seul le Dirigeant modifie.",
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "apprendre",
      title: "Apprendre en faisant",
      summary: "Les visites guidées, l'accompagnement de la mise en route, et l'aide quand ça coince.",
      steps: [
        {
          id: "formations",
          title: "L'onglet « Formations »",
          objective: "Lancer une visite guidée sur un vrai écran, depuis les Formations.",
          blocks: [
            {
              kind: "text",
              content:
                "En tête des « Formations », « Apprendre en faisant » réunit les visites guidées : une carte par visite, et « Lancer la visite » avec son nombre de bulles. Le reste de l'écran se floute, une bulle montre le geste, vous le faites.",
            },
            {
              kind: "text",
              content:
                "Une visite se propose aussi d'elle-même à votre première ouverture d'un logiciel, une seule fois. Dans le CRM, l'ERP et les Projets, elle vous fait faire un vrai geste — la piste, le client ou le projet que vous créez est réel.",
            },
            {
              kind: "key",
              title: "La visite d'un outil d'IA ne dépense rien",
              content:
                "Dans les outils d'IA et la messagerie, la visite explique et montre : elle ne lance rien qui coûte des crédits, n'envoie aucun message.",
            },
            {
              kind: "question",
              question: "Vous avez passé la visite du CRM le premier jour. Vous voulez la refaire.",
              options: [
                "Impossible : une visite ne se propose qu'une fois",
                "Il faut demander au Dirigeant",
                "« Visite guidée » dans la barre du CRM, ou sa carte dans « Apprendre en faisant »",
                "Il faut vider le cache du navigateur",
              ],
              reponse: 2,
              explication:
                "Elle ne se PROPOSE qu'une fois, mais se rejoue à volonté : par le bouton « Visite guidée » du logiciel, ou par « Lancer la visite » dans les Formations.",
            },
          ],
        },
        {
          id: "accompagnement",
          title: "L'accompagnement de la mise en route (Dirigeant)",
          objective: "Avancer dans le paramétrage une étape à la fois, le mettre en pause et le reprendre.",
          blocks: [
            {
              kind: "text",
              content:
                "Pour le Dirigeant, quand il est ouvert à l'espace, une fenêtre en bas à droite accompagne la mise en route : l'entreprise, l'équipe, puis chaque logiciel du forfait. Elle affiche « Étape … sur … » ; « Montrez-moi » ouvre le bon écran et guide bulle par bulle, « Plus de détails » donne le pas-à-pas.",
            },
            {
              kind: "text",
              content:
                "Une étape se coche toute seule quand le logiciel constate qu'elle est faite. Sinon, « C'est fait » ou « Passer ». Le bouton « Toutes les étapes » ouvre le sommaire : un clic mène à n'importe quelle étape.",
            },
            {
              kind: "key",
              title: "La pause ne perd rien",
              content:
                "Le bouton « – » (« Mettre en pause ») replie la fenêtre en « Reprendre l'accompagnement », avec le nombre d'étapes faites. « Je n'en ai plus besoin », dans le sommaire, la ferme : elle se rouvre par « Accompagnement » dans le menu du compte, ou « Reprendre l'accompagnement » dans les Formations.",
            },
            {
              kind: "question",
              question: "Un client entre dans votre bureau : la fenêtre d'accompagnement vous gêne. Le bon geste ?",
              options: [
                "« Je n'en ai plus besoin » : elle est perdue",
                "« – » (pause) : elle se replie, et reprend à la même étape",
                "« Passer » sur toutes les étapes",
                "Fermer l'onglet du navigateur",
              ],
              reponse: 1,
              explication:
                "La pause la replie en « Reprendre l'accompagnement », à la même étape. « Je n'en ai plus besoin » ne perd rien non plus, mais la ferme : il faut ensuite la rouvrir par le menu.",
            },
          ],
        },
        {
          id: "aide",
          title: "Quand ça coince",
          objective: "Savoir où demander de l'aide, et quoi écrire.",
          blocks: [
            {
              kind: "text",
              content:
                "« Support client » est dans la barre de gauche, juste sous « Mon compte ». « Vos demandes » y garde le fil de ce que vous avez écrit.",
            },
            {
              kind: "compare",
              badLabel: "Demande inexploitable",
              bad: "« Ça ne marche pas. »",
              goodLabel: "Demande qui se règle vite",
              good: "« CRM › Pistes : je clique Enregistrer, rien ne se passe. J'attendais la fiche. Message affiché : … »",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous êtes dans les RH et devez préparer un devis dans l'ERP. Que faites-vous ?",
      options: [
        "« Tous mes logiciels », puis la tuile ERP",
        "Vous demandez à l'assistant des RH de faire le devis",
        "Vous ouvrez « Paramètres »",
        "Vous vous déconnectez",
      ],
      answerIndex: 0,
      explanation:
        "« Tous mes logiciels », en haut de la barre de chaque logiciel, ramène à l'accueil ; la tuile ouvre l'ERP. L'assistant travaille dans le logiciel où vous êtes.",
    },
    {
      id: "q2",
      question: "L'assistant vous montre une carte « Votre accord est nécessaire » pour envoyer trois e-mails. Vous avez un doute sur l'un d'eux.",
      options: [
        "Vous cliquez « Faire » : il corrigera après",
        "Vous fermez le navigateur",
        "« Ne rien faire » : rien ne part",
        "Vous attendez : il enverra seul au bout d'un moment",
      ],
      answerIndex: 2,
      explanation:
        "Rien ne part sans « Faire ». « Ne rien faire » arrête le travail sans crédit de plus ; vous pouvez aussi écrire la correction pendant que la carte attend.",
    },
    {
      id: "q3",
      question: "Un collègue s'étonne : « l'assistant m'a pris deux crédits par étape ». L'explication la plus probable ?",
      options: [
        "Une erreur de facturation",
        "Il a choisi le niveau « Expert »",
        "Il a posé sa question le soir",
        "Il a joint un fichier",
      ],
      answerIndex: 1,
      explanation:
        "Une étape coûte un crédit, deux au niveau « Expert ». Le prix est écrit sous la saisie, dans le panneau de l'assistant.",
    },
    {
      id: "q4",
      question: "Vous voulez que l'IA vous réponde en phrases courtes, sans changer les réponses de vos collègues. Où ?",
      options: [
        "« Réglages de l'entreprise »",
        "« Mon profil »",
        "Dans chaque question, en le redemandant",
        "« Configuration IA », « Mes réglages », « Ton et style » : « Bref et factuel »",
      ],
      answerIndex: 3,
      explanation:
        "« Mes réglages » ne valent que pour vous. « Réglages de l'entreprise » change le défaut de tous — et seul le Dirigeant y touche.",
    },
    {
      id: "q5",
      question: "Votre nom s'affiche mal sur les messages que vous envoyez depuis NØDE OS.",
      options: [
        "Vous le corrigez dans « Mon profil », « Nom complet »",
        "Vous ouvrez un ticket au support",
        "Le Dirigeant doit vous réinviter",
        "Vous le changez dans « Paramètres de l'entreprise »",
      ],
      answerIndex: 0,
      explanation:
        "« Nom complet », prénom puis nom : c'est ainsi qu'il apparaît sur vos messages et vos documents. Chacun le corrige lui-même.",
    },
    {
      id: "q6",
      question: "Dirigeant, vous cherchez où mettre l'IBAN de l'entreprise pour vos factures.",
      options: [
        "« Paramètres de l'entreprise », rubrique Banque",
        "« Mon profil »",
        "Aucun écran ne le saisit aujourd'hui",
        "« Configuration IA », « Contexte métier »",
      ],
      answerIndex: 2,
      explanation:
        "« Paramètres de l'entreprise » porte la raison sociale, le SIREN, la TVA et les coordonnées ; ni logo ni IBAN. Le mettre dans le « Contexte métier » de l'IA ne le ferait pas figurer sur une facture.",
    },
    {
      id: "q7",
      question: "Dirigeant, vous avez fermé l'accompagnement par « Je n'en ai plus besoin ». Un mois plus tard, vous voulez le reprendre.",
      options: [
        "Il faut recréer l'espace",
        "Menu du compte, « Accompagnement » : il reprend où vous l'aviez laissé",
        "Il repart de zéro, toutes étapes à refaire",
        "Seul le support peut le rouvrir",
      ],
      answerIndex: 1,
      explanation:
        "Il se rouvre par le menu du compte, ou « Reprendre l'accompagnement » dans les Formations. Les étapes faites le restent.",
    },
    {
      id: "q8",
      question: "Sur votre téléphone, dans le CRM, vous ne trouvez plus la barre latérale.",
      options: [
        "Le CRM ne marche pas sur téléphone",
        "Il faut installer l'application",
        "Il faut tourner le téléphone",
        "« Menu », dans la barre du bas, l'ouvre en tiroir",
      ],
      answerIndex: 3,
      explanation:
        "Sur petit écran, la barre latérale est repliée : une barre de raccourcis en bas, et « Menu » pour le reste, « Tous mes logiciels » compris.",
    },
  ],
};
