import type { Course } from "./types";

/**
 * Se servir de la Conversation IA — l'assistant généraliste (`/conversation`).
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans `components/conversation/` :
 *     « Nouvelle discussion », « Rechercher dans les discussions », le choix
 *     « Automatique / Approfondi / Rapide / Codestral », le bouton « Web »,
 *     « Max Effort » ;
 *   • des ERREURS RETIRÉES. La version précédente affirmait que l'assistant lit
 *     les « Documents d'entreprise » et les cite : faux, la Conversation IA n'a
 *     aucun outil ni aucun accès aux données de l'entreprise
 *     (`lib/orchestrator/response-synthesizer.ts`, « CE QUE TU SAIS DE TOI »).
 *     Retirés aussi : un niveau « maximal » réglable dans la configuration, et
 *     les connecteurs, qui ne relèvent pas de cet écran ;
 *   • des EXERCICES vérifiés dans les données (une conversation menée par la
 *     personne pendant l'exercice) ;
 *   • des QUESTIONS ÉCLAIR, et un examen en SITUATIONS.
 *
 * ── 20/10/2026 : les Documents d'entreprise existent ───────────────────────
 *
 * La Conversation IA reçoit désormais les extraits des Documents d'entreprise
 * qui répondent à la question — au forfait Pro Business, là où la fonction est
 * ouverte (`DOCUMENTS_ENTREPRISE_ESPACES`, espace par espace). Les phrases le
 * disent au conditionnel : écrites « elle lit vos documents » pour tous, elles
 * seraient fausses partout où ce n'est pas encore ouvert.
 */
export const CONVERSATION_COURSE: Course = {
  id: "logiciel-conversation",
  title: "Utiliser la conversation IA",
  outcome:
    "Confier à la Conversation IA ce qu'elle fait bien — rédiger, résumer, chercher sur le web —, choisir le niveau en connaissant son prix, et garder les discussions utiles.",
  level: "Débutant",
  duration: "25 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "perimetre",
      title: "Ce qu'elle sait, ce qu'elle ignore",
      summary: "Un assistant généraliste, qui ne voit que ce que vous lui écrivez.",
      steps: [
        {
          id: "ce-quelle-voit",
          title: "Elle ne voit que la conversation",
          objective: "Savoir quand ouvrir la Conversation IA, et quand l'assistant d'un logiciel.",
          blocks: [
            {
              kind: "text",
              content:
                "La Conversation IA rédige, résume, reformule, traduit, explique. Elle ne reçoit que les messages de la discussion, les fichiers que vous joignez à une question avec « + » et, si vous activez le web, des extraits de pages trouvés pour vous.",
            },
            {
              kind: "key",
              title: "Aucun accès à vos données",
              content:
                "Elle ne lit ni ne modifie rien dans le CRM ou l'ERP, et ne lit d'un fichier que celui que vous joignez à votre question — ou, au forfait Pro Business là où ils sont ouverts, les extraits des Documents d'entreprise qui s'y rapportent, qu'elle cite. Pour une question sur vos pistes ou vos factures, c'est le bouton rond de l'assistant, dans le logiciel concerné.",
            },
            {
              kind: "text",
              content:
                "Avant l'envoi, les adresses e-mail, numéros de téléphone, IBAN et clés d'API repérés dans votre message sont remplacés par des jetons, puis rétablis dans la réponse.",
            },
            {
              kind: "question",
              question: "Vous voulez savoir quels clients n'ont pas payé leur facture. Où demandez-vous ?",
              options: [
                "Dans la Conversation IA, en « Approfondi »",
                "Dans la Conversation IA, avec « Web » activé",
                "À l'assistant de l'ERP, le bouton rond en bas à droite",
                "Nulle part : l'IA ne lit pas les factures",
              ],
              reponse: 2,
              explication:
                "La Conversation IA n'a aucun accès aux données de l'entreprise : elle inventerait ou dirait qu'elle ne sait pas. L'assistant de l'ERP lit vos factures, avec vos droits.",
            },
          ],
        },
        {
          id: "premier-echange",
          title: "Un premier échange utile",
          objective: "Donner à l'assistant le texte et la consigne qui produisent une réponse exploitable.",
          blocks: [
            {
              kind: "text",
              content:
                "Écrivez dans « Écrire un message à NØDE IA... » : Entrée envoie, Maj+Entrée va à la ligne. Le texte à travailler, collez-le dans le message lui-même.",
            },
            {
              kind: "compare",
              badLabel: "Demande floue",
              bad: "« Réponds à ce mail. »",
              goodLabel: "Demande cadrée",
              good: "« Voici l'e-mail d'un client : [texte]. Résume en trois puces ce qu'il demande, puis propose une réponse de 80 mots, polie et ferme sur le délai. »",
            },
            {
              kind: "text",
              content:
                "Corrigez dans la même discussion (« plus court », « sans la deuxième phrase ») plutôt que de tout reprendre. Les 20 derniers messages de la discussion sont transmis à l'assistant ; au-delà, l'écran le signale.",
            },
            {
              kind: "exercice",
              id: "premier-echange",
              titre: "Faites rédiger une vraie réponse",
              consigne:
                "Prenez un vrai e-mail reçu cette semaine. Collez-le, demandez un résumé en trois puces et une réponse courte, puis corrigez-la une fois dans le fil. Compter deux à quatre crédits.",
              gestes: [
                "Ouvrez la Conversation IA, puis « Nouvelle discussion ».",
                "Collez l'e-mail dans « Écrire un message à NØDE IA... » et écrivez votre consigne.",
                "Envoyez avec Entrée.",
                "Écrivez une correction (« plus court », « plus ferme ») dans la même discussion.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
          ],
        },
        {
          id: "joindre",
          title: "Joindre un fichier à une question",
          objective: "Faire lire un fichier à l'assistant, et savoir ce qu'il en lit vraiment.",
          blocks: [
            {
              kind: "text",
              content:
                "Le bouton « + » de la zone de saisie joint jusqu'à quatre fichiers de 4 Mo à votre question : PDF, Word (.docx), Excel (.xlsx), CSV, fichiers texte, et images PNG, JPEG ou WebP — d'une image, c'est le texte qui est lu, pas la photo décrite. Le texte du fichier rejoint votre question et passe par le même masquage des données personnelles ; un PDF ou une image passe d'abord par le service de lecture, tel quel. D'un long document, l'assistant lit le début — les six premières pages d'un PDF — et vous le dit. La question coûte le même prix qu'une question sans fichier. Un format qu'il ne lit pas est refusé avant tout débit, avec ce qu'il faut faire.",
            },
            {
              kind: "doIt",
              title: "Faites lire un devis",
              steps: [
                "Ouvrez la conversation IA et cliquez sur « + ».",
                "Choisissez un devis fournisseur en PDF.",
                "Demandez : « Quels sont le montant total, le délai de livraison et les conditions de paiement ? »",
              ],
              href: "/conversation",
              hrefLabel: "Ouvrir la conversation IA",
            },
            {
              kind: "pitfall",
              title: "Croire que l'assistant garde le fichier",
              content:
                "Le fichier est lu avec la question qu'il accompagne, pas avec les suivantes. Pour poser une autre question sur le même document plus loin dans la conversation, joignez-le à nouveau : l'assistant sait qu'il y en a eu un, mais ne l'a plus sous les yeux.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "regler",
      title: "Régler la réponse",
      summary: "Le niveau, l'effort, le web : ce que chacun change, et ce qu'il coûte.",
      steps: [
        {
          id: "niveau",
          title: "« Automatique », « Rapide », « Approfondi »",
          objective: "Choisir le niveau selon l'enjeu, en connaissant son prix.",
          blocks: [
            {
              kind: "text",
              content:
                "Sous la saisie, le premier bouton choisit le niveau. « Automatique », par défaut, envoie une demande courte au modèle rapide et une demande longue ou technique au modèle de raisonnement. Vous pouvez aussi imposer « Rapide » (1 crédit), « Approfondi » (2 crédits) ou « Codestral », spécialisé dans le code (2 crédits).",
            },
            {
              kind: "text",
              content:
                "Au-dessus de chaque réponse, l'écran dit le niveau qui a répondu et les crédits pris. Si la réponse n'a pas pu être produite, vos crédits ne sont pas débités.",
            },
            {
              kind: "key",
              title: "« Max Effort » double le prix",
              content:
                "Le bouton suivant fait défiler l'effort : « Low », « Medium », « Max Effort ». « Max Effort » double le prix du niveau, et il est réservé au forfait Pro Business : ailleurs, la demande est refusée sans débit.",
            },
            {
              kind: "pitfall",
              title: "Croire que le niveau remplace la consigne",
              content:
                "Une demande floue en « Approfondi » donne une longue réponse floue, au double du prix. Trois lignes de contexte font plus qu'un niveau de plus.",
            },
            {
              kind: "question",
              question: "En « Approfondi » avec « Max Effort », sur un forfait Pro Business, une question coûte…",
              options: ["Un crédit", "Deux crédits", "Trois crédits", "Quatre crédits"],
              reponse: 3,
              explication:
                "« Approfondi » coûte deux crédits, et « Max Effort » double le prix du niveau : quatre. Le montant s'affiche au-dessus de la réponse.",
            },
          ],
        },
        {
          id: "web",
          title: "La recherche web",
          objective: "Interroger le web, puis vérifier la réponse à sa source.",
          blocks: [
            {
              kind: "text",
              content:
                "Le bouton « Web » active la recherche (« Recherche Web activée ») : l'assistant reçoit des extraits de pages trouvés pour votre question, et doit finir par « Sources et Références », avec les liens. Sans lui, il ignore l'actualité.",
            },
            {
              kind: "text",
              content:
                "Les mots de la recherche partent vers des moteurs de recherche par un moteur que NØDE OS héberge, sans votre compte ni votre adresse IP.",
            },
            {
              kind: "key",
              title: "Une source s'ouvre",
              content:
                "Un chiffre, une date, un SIREN : ouvrez le lien d'où il vient et retrouvez-le sur la page. Ce qui n'a pas de source est l'avis du modèle, pas un fait.",
            },
            {
              kind: "exercice",
              id: "recherche-web",
              titre: "Renseignez-vous sur un vrai client ou fournisseur",
              consigne:
                "Activez « Web » et demandez ce qu'on sait publiquement d'une entreprise avec qui vous travaillez. Ouvrez une des sources et vérifiez-y un fait. Compter un ou deux crédits.",
              gestes: [
                "Dans la Conversation IA, cliquez « Nouvelle discussion ».",
                "Cliquez « Web » : il passe en « Recherche Web activée ».",
                "Demandez : « Que sait-on publiquement de [entreprise], à [ville] ? Donne tes sources. »",
                "Ouvrez un lien de « Sources et Références » et retrouvez-y un fait de la réponse.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
            {
              kind: "question",
              question: "La réponse cite un chiffre d'affaires sans aucun lien. Vous…",
              options: [
                "Le traitez comme une hypothèse à vérifier",
                "Le recopiez : la recherche était active",
                "Redemandez en « Approfondi » pour le confirmer",
                "Le croyez s'il est précis à l'euro près",
              ],
              reponse: 0,
              explication:
                "Sans source, c'est le modèle qui parle. Le redemander ne prouve rien ; une précision à l'euro près n'est pas une preuve.",
            },
          ],
        },
        {
          id: "a-votre-facon",
          title: "Le ton et la langue",
          objective: "Faire répondre l'assistant dans votre ton, sans le répéter à chaque message.",
          blocks: [
            {
              kind: "text",
              content:
                "La Conversation IA suit la « Configuration IA » : le « Ton et style » et la « Langue des réponses » de « Mes réglages », ainsi que le « Contexte métier » et les « Garde-fous » posés par le Dirigeant.",
            },
            {
              kind: "text",
              content:
                "Le micro de la saisie dicte votre message, sur Chrome et Edge. Sur Mac et iPhone, utilisez la dictée du clavier.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "garder",
      title: "Retrouver et garder",
      summary: "Une discussion par sujet, ce qui s'efface seul, et qui peut lire.",
      steps: [
        {
          id: "discussions",
          title: "Les discussions",
          objective: "Retrouver une discussion, garder celles qui comptent.",
          blocks: [
            {
              kind: "text",
              content:
                "Un sujet, une discussion : « Nouvelle discussion » repart d'une page blanche. Les précédentes sont listées sous « Récentes » ; « Rechercher dans les discussions » les filtre par titre ou mot clé.",
            },
            {
              kind: "key",
              title: "30 jours, sauf épinglée",
              content:
                "Une conversation s'efface seule 30 jours après son dernier message. Survolez-la dans la liste : l'épingle la garde et la remonte en tête, la corbeille la supprime.",
            },
            {
              kind: "text",
              content:
                "Vos conversations sont gardées dans l'espace de l'entreprise : vous les retrouvez sur un autre appareil. Les lisent vous, et le Dirigeant tant que le partage des conversations est actif — c'est le réglage par défaut.",
            },
            {
              kind: "pitfall",
              title: "Y confier ce que vous ne diriez pas au Dirigeant",
              content:
                "Ce n'est pas un carnet privé. Une conversation personnelle n'a rien à faire dans l'outil de l'entreprise.",
            },
            {
              kind: "question",
              question: "Vous avez mis au point une consigne de rédaction qui marche bien. Pour la retrouver dans trois mois ?",
              options: [
                "Rien à faire : tout est gardé",
                "L'épingler dans la liste des discussions",
                "La renvoyer une fois par mois",
                "Demander au Dirigeant de l'archiver",
              ],
              reponse: 1,
              explication:
                "Sans épingle, elle s'efface 30 jours après son dernier message. La renvoyer chaque mois repousse le délai, mais coûte des crédits à chaque fois.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous devez répondre à un appel d'offres et voulez reformuler votre présentation. Vous collez votre texte dans la Conversation IA. Que lit-elle ?",
      options: [
        "Votre texte, et vos fiches du CRM",
        "Votre texte, et tous les fichiers de l'entreprise",
        "La discussion — et, si votre espace a ouvert ses Documents d'entreprise, les extraits qui s'y rapportent",
        "Tout ce qui est dans votre espace",
      ],
      answerIndex: 2,
      explanation:
        "Elle reçoit la discussion, les fichiers que vous y joignez, des extraits du web si « Web » est actif — et, au forfait Pro Business là où ils sont ouverts, des extraits des Documents d'entreprise qui répondent à la question. Aucun accès au CRM ni à l'ERP.",
    },
    {
      id: "q2",
      question: "Vous voulez la liste de vos affaires en négociation, avec leur montant.",
      options: [
        "L'assistant du CRM, par le bouton rond",
        "La Conversation IA, en « Approfondi »",
        "La Conversation IA, avec « Web »",
        "La Conversation IA, en « Max Effort »",
      ],
      answerIndex: 0,
      explanation:
        "Seul l'assistant d'un logiciel lit ses données, avec vos droits. La Conversation IA ne connaît pas vos affaires, quel que soit le niveau.",
    },
    {
      id: "q3",
      question: "Vous reformulez dix phrases courtes d'une plaquette. Quel réglage, pour le moins de crédits ?",
      options: ["« Approfondi »", "« Rapide » (ou « Automatique »)", "« Codestral »", "« Max Effort »"],
      answerIndex: 1,
      explanation:
        "« Rapide » coûte un crédit ; « Automatique » choisit le modèle rapide pour une demande courte. « Approfondi » et « Codestral » coûtent deux, « Max Effort » double encore.",
    },
    {
      id: "q4",
      question: "Vous voulez joindre un PDF de 30 pages par le « + » et demander son résumé.",
      options: [
        "Il sera résumé en entier",
        "Il sera lu jusqu'à 4 Mo",
        "Il faut d'abord activer « Web »",
        "Son contenu n'est pas transmis : collez les passages utiles",
      ],
      answerIndex: 3,
      explanation:
        "Le « + » joint le fichier sans en transmettre le contenu à l'assistant. Collez le texte — ou, pour un fichier à transformer en fiches, l'assistant d'un logiciel et son trombone.",
    },
    {
      id: "q5",
      question: "Vous cherchez les horaires d'un salon professionnel qui a lieu la semaine prochaine.",
      options: [
        "Une question simple, sans rien activer",
        "« Approfondi » : il raisonne mieux",
        "« Web » activé, puis vous ouvrez la source",
        "L'assistant du CRM",
      ],
      answerIndex: 2,
      explanation:
        "Sans « Web », l'assistant ignore l'actualité. Avec, la réponse doit citer ses sources : ouvrez la page pour vérifier les horaires.",
    },
    {
      id: "q6",
      question: "Qui peut lire vos conversations avec la Conversation IA ?",
      options: [
        "Vous, et le Dirigeant tant que le partage est actif (réglage par défaut)",
        "Lui seul",
        "Toute l'équipe",
        "Personne : rien n'est gardé",
      ],
      answerIndex: 0,
      explanation:
        "Les conversations sont gardées dans l'espace de l'entreprise, et s'effacent 30 jours après le dernier message sauf si elles sont épinglées.",
    },
    {
      id: "q7",
      question: "Vous êtes au forfait Starter et choisissez « Max Effort ». Que se passe-t-il ?",
      options: [
        "La question part, au double du prix",
        "La question part en « Rapide »",
        "La question est refusée, sans débit : « Max Effort » est réservé au Pro Business",
        "Le Dirigeant reçoit une demande d'accord",
      ],
      answerIndex: 2,
      explanation:
        "« Le mode Max Effort est réservé au forfait Pro Business. Votre requête n'a pas été exécutée. » Rien n'est débité.",
    },
    {
      id: "q8",
      question: "Vous voulez que toutes vos réponses soient en vouvoiement, brèves, sans le redire à chaque fois.",
      options: [
        "Le préciser au début de chaque discussion",
        "Épingler une discussion modèle",
        "Choisir « Rapide »",
        "« Configuration IA », « Mes réglages », « Ton et style »",
      ],
      answerIndex: 3,
      explanation:
        "La Conversation IA suit vos réglages de « Configuration IA » : le ton et la langue s'appliquent à chaque message, sans le répéter.",
    },
    {
      id: "q6",
      question: "Vous avez joint un contrat à une question. Trois messages plus loin, vous demandez la durée du préavis. Que se passe-t-il ?",
      options: [
        "L'assistant relit le contrat",
        "Le contrat n'est plus lu : il faut le joindre à nouveau",
        "La question coûte un crédit de plus",
        "L'assistant cherche le contrat sur le web",
      ],
      answerIndex: 1,
      explanation:
        "Un fichier joint n'est lu qu'avec la question qu'il accompagne. L'assistant sait qu'il y en a eu un, mais n'en a plus le contenu : joignez-le à nouveau.",
    },
  ],
};
