import type { Course } from "./types";

/**
 * Comprendre l'IA générative — ce qui change la façon de s'en servir.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • des FAITS relevés dans le code. La version précédente envoyait déposer
 *     des fichiers dans « Documents d'entreprise » — la page dit elle-même que
 *     la fonction n'est ouverte à aucun forfait (`app/(shell)/ia/documents`) —
 *     et affirmait qu'aucun assistant ne modifie une fiche sans clic, alors
 *     qu'une piste ou une relance s'écrivent seules (`lib/atelier/registre.ts`) ;
 *   • ce que voit la Conversation IA, dit tel que le code le fait : vos
 *     messages, les 20 derniers de la discussion, des pages du web si « Web »
 *     est activé — et AUCUNE donnée de l'entreprise
 *     (`lib/orchestrator/response-synthesizer.ts`) ;
 *   • (20/10/2026) les fichiers joints avec « + », et les extraits des
 *     Documents d'entreprise LÀ OÙ ils sont ouverts : la phrase le dit au
 *     conditionnel, parce que la fonction s'ouvre espace par espace
 *     (`DOCUMENTS_ENTREPRISE_ESPACES`) ;
 *   • un EXERCICE dans la vraie Conversation IA, vérifié dans les données ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, et un examen en SITUATIONS.
 */
export const IA_COMPRENDRE: Course = {
  id: "ia-comprendre",
  title: "Comprendre l'IA générative",
  outcome:
    "Savoir ce qu'un modèle de langage fait vraiment, ce qu'il voit de votre entreprise, pourquoi il invente parfois — et quoi relire.",
  level: "Débutant",
  duration: "35 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "ia",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "modele",
      title: "Ce qu'est un modèle de langage",
      summary: "Une machine à continuer le texte, qui ne sait de vous que ce qu'on lui montre.",
      steps: [
        {
          id: "continuer",
          title: "Une machine à continuer le texte",
          objective: "Expliquer en une phrase ce que fait le modèle quand il « répond ».",
          blocks: [
            {
              kind: "text",
              content:
                "Un modèle de langage ne cherche pas la réponse dans une base de faits. Il a appris, sur une masse immense de textes, quel mot a le plus de chances de venir ensuite. Il écrit sa réponse ainsi, mot après mot.",
            },
            {
              kind: "key",
              title: "La phrase à retenir",
              content:
                "Le modèle produit le texte le plus plausible, pas le plus vrai. Le plus souvent les deux coïncident : c'est pour cela qu'il est utile. Parfois non : c'est pour cela qu'on relit.",
            },
            {
              kind: "pitfall",
              title: "Prendre l'assurance pour une preuve",
              content:
                "Il écrit un chiffre faux avec la même aisance qu'un chiffre juste. Le ton ne dit rien de la fiabilité.",
            },
            {
              kind: "question",
              question: "Le modèle vous donne, sur un ton très sûr, le nombre d'entreprises de votre secteur en Normandie. Qu'en concluez-vous ?",
              options: [
                "C'est fiable : il a lu énormément de textes",
                "C'est fiable s'il le répète deux fois",
                "Rien tant que vous n'avez pas de source : c'est un nombre plausible",
                "C'est faux, le modèle ne connaît aucun chiffre",
              ],
              reponse: 2,
              explication:
                "Il produit ce qui est plausible. Le chiffre peut être juste, ou fabriqué : seule une source le dit. Le répéter ne prouve rien, et « toujours faux » serait tout aussi inexact.",
            },
          ],
        },
        {
          id: "contexte",
          title: "Ce qu'il voit de vous, et rien d'autre",
          objective: "Savoir ce que le modèle reçoit, selon l'outil que vous utilisez.",
          blocks: [
            {
              kind: "text",
              content:
                "Le modèle n'a jamais vu vos devis ni vos clients. Il ne lit que ce qu'on lui transmet à chaque demande, dans une fenêtre de taille limitée. Ce qui n'y est pas n'existe pas pour lui.",
            },
            {
              kind: "compare",
              badLabel: "La Conversation IA",
              bad: "Vos messages — les 20 derniers de la discussion —, les fichiers que vous joignez avec « + » et, si vous activez « Web », des extraits de pages trouvées pour vous. Au forfait Pro Business, là où les Documents d'entreprise sont ouverts, des extraits de ceux qui répondent à la question. Aucun accès à vos fiches : elle ne lit ni le CRM, ni la gestion.",
              goodLabel: "L'assistant d'un logiciel",
              good: "Le bouton rond, en bas à droite du CRM, de la gestion ou des RH. Il lit les données de l'entreprise avec VOS droits : il ne voit rien de ce que vous ne voyez pas.",
            },
            {
              kind: "text",
              content:
                "Au-delà de 20 messages, l'écran l'annonce sous la saisie : « Les 20 derniers messages de cette discussion sont transmis à l'assistant ». Le début d'une longue discussion est donc oublié — redites ce qui compte, ou ouvrez une « Nouvelle discussion ».",
            },
            {
              kind: "question",
              question: "Vous demandez à la Conversation IA : « Quel est le montant de mes affaires en cours ? » Que se passe-t-il ?",
              options: [
                "Elle lit vos affaires et donne le total",
                "Elle ne peut pas le savoir : elle n'a pas accès à vos données, l'assistant du CRM oui",
                "Elle cherche la réponse sur le web",
                "Elle demande l'accord du Dirigeant",
              ],
              reponse: 1,
              explication:
                "La Conversation IA n'a aucun accès aux données de l'entreprise ; elle a pour consigne de le dire plutôt que d'inventer. L'assistant du CRM, lui, lit vos affaires avec vos droits.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "limites",
      title: "Ce qu'il sait faire, ce qu'il invente",
      summary: "Les tâches où il excelle, celles où il fabrique, et celles qu'un logiciel fait mieux.",
      steps: [
        {
          id: "excelle",
          title: "Là où il excelle",
          objective: "Reconnaître les tâches à lui confier sans hésiter.",
          blocks: [
            {
              kind: "text",
              content:
                "Tout ce qui transforme un texte en un autre : résumer, reformuler, traduire, extraire les noms et les dates d'un document, proposer trois angles pour une relance. Point commun : la matière est fournie, il n'a rien à inventer.",
            },
            {
              kind: "key",
              title: "Donnez-lui la matière",
              content:
                "Plus la réponse s'appuie sur un texte que vous avez fourni, moins elle a de place pour l'invention. « Résume ce compte rendu » est sûr ; « que s'est-il dit à la réunion ? » ne l'est pas.",
            },
            {
              kind: "exercice",
              id: "resume-verifie",
              titre: "Faites résumer un vrai texte, puis vérifiez-le",
              consigne:
                "Collez dans la Conversation IA un vrai texte de travail sans donnée sensible (un e-mail reçu, une note), demandez-en trois puces, puis vérifiez chaque chiffre et chaque nom. Compter un ou deux crédits.",
              gestes: [
                "Ouvrez la Conversation IA, puis « Nouvelle discussion ».",
                "Dans le choix du modèle, prenez « Rapide » : un crédit.",
                "Écrivez : « Résumez le texte ci-dessous en trois puces, sans rien ajouter. » puis collez le texte.",
                "Envoyez.",
                "Comparez chaque chiffre, date et nom de la réponse au texte d'origine.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
          ],
        },
        {
          id: "invente",
          title: "Là où il invente",
          objective: "Savoir quels éléments d'une réponse relire en premier.",
          blocks: [
            {
              kind: "text",
              content:
                "Quand la matière manque, il ne s'arrête pas : il continue de la façon la plus plausible. Un chiffre de marché, un article de loi, une citation peuvent être fabriqués, avec une forme parfaitement convaincante. C'est ce qu'on appelle une hallucination.",
            },
            {
              kind: "text",
              content:
                "En 2023, aux États-Unis, des avocats ont été sanctionnés pour un mémoire citant des décisions inventées par un assistant IA. En 2024, au Canada, une compagnie aérienne a dû honorer une remise promise à tort par son agent conversationnel : l'entreprise répond de ce que son IA affirme.",
            },
            {
              kind: "key",
              title: "Ce qu'il faut relire en priorité",
              content:
                "Les chiffres, les dates, les noms propres, les références (lois, normes, articles) et tout ce qui ressemble à une citation. Le ton et la structure posent rarement problème.",
            },
            {
              kind: "text",
              content:
                "NØDE OS encadre ce risque sans le supprimer : dans MarketSeek, chaque chiffre renvoie à la page d'où il vient ; dans un compte rendu de Sessions IA, chaque décision porte la citation exacte de la transcription, et une citation introuvable est dite introuvable.",
            },
          ],
        },
        {
          id: "nefaitpas",
          title: "Là où il n'est pas le bon outil",
          objective: "Ne plus lui demander ce qu'un logiciel calcule mieux.",
          blocks: [
            {
              kind: "text",
              content:
                "Additionner trente lignes, appliquer une TVA, compter des mots : ce ne sont pas des tâches de langage. Il s'en sort souvent, sans garantie, et l'erreur ne se voit pas. Mistral conseille de lui fournir les nombres plutôt que de les lui faire calculer.",
            },
            {
              kind: "compare",
              badLabel: "À ne pas demander au modèle",
              bad: "« Calculez le total HT de ces vingt lignes et appliquez 20 % de TVA. »",
              goodLabel: "À demander au logiciel",
              good: "Le devis de la gestion calcule totaux et TVA. Le modèle rédige ensuite le message qui l'accompagne.",
            },
            {
              kind: "source",
              label: "Mistral — guide de rédaction des demandes (« Prompting capabilities »)",
              url: "https://docs.mistral.ai/guides/prompting_capabilities/",
              note: "Ce que Mistral recommande, et ce qu'il recommande d'éviter (comptage de mots, échelles numériques).",
            },
            {
              kind: "question",
              question: "Vous devez envoyer un devis de vingt lignes à un client. Le bon partage du travail ?",
              options: [
                "Le modèle calcule les totaux, vous relisez le texte",
                "Le modèle fait tout, c'est plus rapide",
                "Vous calculez à la main, puis le modèle vérifie",
                "Le logiciel calcule le devis, le modèle rédige le message d'envoi",
              ],
              reponse: 3,
              explication:
                "Un calcul se confie au logiciel, qui ne se trompe pas d'addition. Le modèle excelle sur le texte : présenter le devis, adapter le ton.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "nodeos",
      title: "Comment NØDE OS l'emploie",
      summary: "Deux façons de travailler avec l'IA, ce qu'elles coûtent, et ce qui attend votre accord.",
      steps: [
        {
          id: "credits",
          title: "Ce que coûte une demande",
          objective: "Prévoir le coût d'une demande avant de l'envoyer.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans la Conversation IA, un message coûte un crédit en « Rapide », deux en « Approfondi ». « Automatique », le choix par défaut, envoie une question courte au modèle rapide et une demande longue ou technique au plus capable.",
            },
            {
              kind: "text",
              content:
                "L'assistant d'un logiciel, lui, compte par étape de travail : un crédit l'étape, deux au niveau « Expert ». Une étape qui n'a rien produit est rendue, et le total s'affiche sous sa réponse.",
            },
            {
              kind: "key",
              title: "Une demande cadrée coûte moins cher",
              content:
                "Une demande précise, en une fois, demande moins d'étapes que cinq demandes floues. La façon de demander se travaille dans le cours « Bien demander ».",
            },
          ],
        },
        {
          id: "accord",
          title: "Ce qui attend votre accord",
          objective: "Savoir ce qu'un assistant fait seul, et ce qui attend votre clic.",
          blocks: [
            {
              kind: "text",
              content:
                "L'assistant peut créer seul ce qui reste interne et se rattrape : une piste, une relance, une note. Ce qui sort de l'entreprise — un e-mail — ou porte un montant — un devis, une facture, un congé — attend votre accord.",
            },
            {
              kind: "key",
              title: "La carte d'accord",
              content:
                "« Votre accord est nécessaire » montre exactement ce qui va partir. « Faire » l'accepte, « Ne rien faire » l'arrête. Pendant qu'il travaille, le bouton d'envoi devient « Arrêter ».",
            },
            {
              kind: "pitfall",
              title: "Accepter sans lire",
              content:
                "La carte existe pour être lue : destinataire, montant, texte. Une fois accordé, l'envoi est parti — et arrêter n'annule pas ce qui est déjà fait.",
            },
            {
              kind: "question",
              question: "L'assistant du CRM vient de créer trois relances sans vous demander. Est-ce normal ?",
              options: [
                "Oui : une relance est interne et se rattrape, il peut la créer seul",
                "Non : rien ne s'écrit jamais sans votre accord",
                "Non : c'est une panne, prévenez le support",
                "Oui, mais seulement si vous êtes Dirigeant",
              ],
              reponse: 0,
              explication:
                "Ce qui reste dans l'entreprise et se défait (piste, relance, note) peut se faire seul. Un e-mail, un devis ou une facture, eux, attendent la carte « Votre accord est nécessaire ».",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un collègue s'étonne : la même question a donné deux réponses différentes à cinq minutes d'intervalle. Que lui dites-vous ?",
      options: [
        "C'est normal : chaque mot est choisi parmi les plus probables, avec une part de hasard",
        "Le modèle est en panne",
        "La première réponse était forcément fausse",
        "Il a changé de fournisseur entre-temps",
      ],
      answerIndex: 0,
      explanation:
        "La variabilité fait partie du procédé. Elle ne dit rien de la vérité de l'une ou l'autre réponse : seules les sources le disent.",
    },
    {
      id: "q2",
      question: "Vous préparez un rendez-vous et voulez l'historique d'un client. Quel outil ouvrez-vous ?",
      options: [
        "La Conversation IA, en lui donnant le nom du client",
        "La Conversation IA, avec « Web » activé",
        "L'assistant du CRM, qui lit ses fiches avec vos droits",
        "Aucun : l'IA ne lit jamais les fiches",
      ],
      answerIndex: 2,
      explanation:
        "La Conversation IA n'a aucun accès aux données de l'entreprise, et le web ne connaît pas votre client. L'assistant du logiciel lit les fiches — celles que vous pouvez voir.",
    },
    {
      id: "q3",
      question: "Une réponse du modèle cite « l'article L. 441-10 du Code de commerce » et un chiffre de 12 %. Que relisez-vous d'abord ?",
      options: ["Le ton", "La longueur", "L'orthographe", "L'article cité et le chiffre"],
      answerIndex: 3,
      explanation:
        "Les références et les chiffres sont ce que le modèle fabrique le plus volontiers, avec une forme convaincante. Le ton et la structure sont rarement le problème.",
    },
    {
      id: "q4",
      question: "Votre discussion dans la Conversation IA compte 40 messages, et le modèle semble avoir oublié une consigne du début. Pourquoi ?",
      options: [
        "Il ne reçoit que les 20 derniers messages de la discussion",
        "Il a décidé de l'ignorer",
        "Vos crédits sont épuisés",
        "La discussion a été effacée",
      ],
      answerIndex: 0,
      explanation:
        "Au-delà de 20 messages, le début ne lui est plus transmis — l'écran l'annonce sous la saisie. Redites la consigne, ou ouvrez une nouvelle discussion.",
    },
    {
      id: "q5",
      question: "L'assistant prépare un e-mail à cinq clients. Vous partez déjeuner sans répondre à la carte. Que se passe-t-il ?",
      options: [
        "Les e-mails partent au bout de quelques minutes",
        "Rien : la carte « Votre accord est nécessaire » attend « Faire »",
        "Un seul part, pour essayer",
        "Ils partent le soir",
      ],
      answerIndex: 1,
      explanation:
        "Ce qui sort de l'entreprise attend votre accord, sans délai. « Ne rien faire » l'arrête ; sans réponse, rien ne part.",
    },
    {
      id: "q6",
      question: "Vous voulez faire vérifier le total d'une facture de trente lignes. Le bon réflexe ?",
      options: [
        "Demander le total à la Conversation IA en « Approfondi »",
        "Demander deux fois et comparer",
        "Laisser le logiciel de gestion le calculer",
        "Demander une note de fiabilité sur 10",
      ],
      answerIndex: 2,
      explanation:
        "Un calcul n'est pas une tâche de langage : le modèle peut se tromper sans que cela se voie. Le logiciel calcule ; le modèle rédige.",
    },
    {
      id: "q7",
      question: "Vous posez une courte question dans la Conversation IA, réglée sur « Automatique ». Combien cela coûte-t-il ?",
      options: [
        "Trois crédits, quelle que soit la question",
        "Rien",
        "Deux crédits par mot",
        "Un crédit : une question courte part sur le modèle rapide",
      ],
      answerIndex: 3,
      explanation:
        "« Automatique » envoie une question courte au modèle rapide (un crédit) et une demande longue ou technique au plus capable (deux). Le coût s'affiche sous la réponse.",
    },
    {
      id: "q8",
      question: "Un prospect demande si votre assistant IA « invente des choses ». La réponse honnête ?",
      options: [
        "Jamais : il ne travaille que sur nos données",
        "Il peut produire un texte plausible mais faux ; c'est pourquoi on relit chiffres, noms et références",
        "Oui, tout le temps : on ne s'en sert pas",
        "Seulement quand il manque de crédits",
      ],
      answerIndex: 1,
      explanation:
        "Le modèle produit le plus plausible. Lui fournir la matière réduit le risque ; relire ce qui engage le couvre.",
    },
  ],
};
