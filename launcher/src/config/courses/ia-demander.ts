import type { Course } from "./types";

/**
 * Bien demander — la formulation, pratiquée dans NØDE OS.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les faits du produit, relus dans le code : la Conversation IA ne lit
 *     AUCUNE donnée de l'entreprise (`lib/orchestrator/response-synthesizer.ts`)
 *     — la matière se colle ; l'assistant d'un logiciel, lui, lit les fiches
 *     avec les droits de la personne, et le trombone joint un .xlsx, .csv,
 *     .pdf ou .txt de 4 Mo au plus (`components/ia/copilote.tsx`) ;
 *   • les coûts exacts : un ou deux crédits le message dans la Conversation IA
 *     (« Max Effort » double, forfait Pro Business), un crédit l'étape pour un
 *     assistant, deux en « Expert » (`config/modeles-ia.ts`). La version
 *     précédente parlait d'un « effort maximal » sans dire qu'il était réservé ;
 *   • les exemples de demandes écrits au VOUVOIEMENT, comme tout le produit ;
 *   • deux EXERCICES, vérifiés dans les données : une demande cadrée envoyée à
 *     la Conversation IA, puis une demande à l'assistant d'un logiciel ;
 *   • des QUESTIONS ÉCLAIR, et un examen en SITUATIONS.
 *
 * Les règles de rédaction suivent le guide de Mistral (bloc `source`).
 */
export const IA_DEMANDER: Course = {
  id: "ia-demander",
  title: "Bien demander",
  outcome:
    "Obtenir du premier coup un résultat exploitable, au bon endroit et au bon prix, plutôt qu'un texte à réécrire.",
  level: "Débutant",
  duration: "35 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "ia",
  prerequisiteIds: ["ia-comprendre"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "base",
      title: "La demande qui marche",
      summary: "Un rôle, un contexte, une tâche, une forme — et la matière, délimitée.",
      steps: [
        {
          id: "quatre",
          title: "Rôle, contexte, tâche, forme",
          objective: "Écrire une demande que le modèle ne peut pas mal comprendre.",
          blocks: [
            {
              kind: "text",
              content:
                "Le modèle continue votre texte : plus la demande ressemble au début d'un bon document, meilleure est la suite. Mistral recommande d'ouvrir par un rôle et une tâche, puis d'organiser le reste en sections. Quatre éléments suffisent presque toujours.",
            },
            {
              kind: "compare",
              badLabel: "Demande floue",
              bad: "« Faites-moi une relance pour le devis. »",
              goodLabel: "Demande cadrée",
              good: "« Vous êtes l'assistant commercial d'un menuisier. Contexte : devis de 2 223 € envoyé il y a douze jours, sans réponse. Tâche : une relance courtoise qui propose un appel de dix minutes. Forme : 80 mots au plus, vouvoiement, une seule question à la fin. »",
            },
            {
              kind: "prompt",
              label: "À copier et adapter",
              content:
                "Vous êtes [rôle]. Contexte : [ce que le modèle doit savoir]. Tâche : [ce que vous attendez]. Forme : [longueur, structure, ton]. À éviter : [ce qu'il ne doit pas faire].",
            },
            {
              kind: "exercice",
              id: "demande-cadree",
              titre: "Reformulez une demande floue, puis envoyez-la",
              consigne:
                "Prenez une vraie demande que vous feriez cette semaine. Réécrivez-la avec un rôle, un contexte, une tâche et une forme, puis envoyez-la à la Conversation IA. Compter un crédit ou deux.",
              gestes: [
                "Ouvrez la Conversation IA, puis « Nouvelle discussion ».",
                "Écrivez la demande en quatre parties : « Vous êtes… Contexte : … Tâche : … Forme : … ».",
                "Dans le choix du modèle, gardez « Automatique » ou prenez « Rapide ».",
                "Envoyez, puis notez ce qu'il a fallu corriger : c'est ce qui manquait à la demande.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
          ],
        },
        {
          id: "matiere",
          title: "Donner la matière, et la délimiter",
          objective: "Fournir au modèle ce dont il a besoin, au bon endroit.",
          blocks: [
            {
              kind: "text",
              content:
                "La Conversation IA ne lit aucune donnée de l'entreprise : collez le texte dans votre message. L'assistant d'un logiciel, lui, lit vos fiches avec vos droits ; son trombone joint un tableur ou un document (.xlsx, .csv, .pdf, .txt, 4 Mo au plus).",
            },
            {
              kind: "text",
              content:
                "Quand vous collez, séparez nettement la consigne du texte. Mistral conseille des balises ou des sections : le modèle sait où s'arrête l'ordre et où commence le document.",
            },
            {
              kind: "prompt",
              label: "Délimiter un texte collé",
              content:
                "Résumez le compte rendu ci-dessous en cinq décisions, chacune avec son responsable.\n\n<document>\n[texte collé ici]\n</document>",
            },
            {
              kind: "question",
              question: "Vous voulez des questions à poser au prochain rendez-vous d'une affaire du CRM. Le plus simple ?",
              options: [
                "Copier la fiche dans la Conversation IA",
                "Demander à la Conversation IA de lire le CRM",
                "Demander à l'assistant du CRM, qui lit l'affaire lui-même",
                "Activer « Web » dans la Conversation IA",
              ],
              reponse: 2,
              explication:
                "L'assistant du CRM lit l'affaire avec vos droits : rien à copier. La Conversation IA n'a pas accès au CRM, et le web ne connaît pas votre affaire.",
            },
          ],
        },
        {
          id: "sortie",
          title: "Dire la forme, en mesures",
          objective: "Recevoir un résultat qui s'utilise tel quel : tableau, liste, message.",
          blocks: [
            {
              kind: "text",
              content:
                "Sans consigne de forme, vous obtenez des paragraphes. Avec, vous obtenez un tableau à coller ou un message prêt à partir. Et la forme se dit en mesures : « court » ou « pro » ne veulent rien dire pour le modèle.",
            },
            {
              kind: "compare",
              badLabel: "Sans forme",
              bad: "« Analysez ces retours clients. »",
              goodLabel: "Avec forme",
              good: "« Classez ces retours dans un tableau à trois colonnes : thème, nombre de mentions, citation la plus parlante. Cinq thèmes au plus, du plus fréquent au moins fréquent. »",
            },
            {
              kind: "pitfall",
              title: "Demander une note sur 10",
              content:
                "Mistral déconseille les échelles numériques : le modèle ne mesure rien, il produit un nombre plausible. Demandez des mots — « faible, moyen, élevé » — et la raison de chaque classement.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "plus",
      title: "Aller plus loin",
      summary: "Montrer un exemple, écrire les étapes, et corriger plutôt que recommencer.",
      steps: [
        {
          id: "exemple",
          title: "Montrer un exemple",
          objective: "Obtenir le ton et le format exacts que vous voulez, sans les décrire.",
          blocks: [
            {
              kind: "text",
              content:
                "Décrire un ton est difficile ; le montrer est facile. Donnez un ou deux exemples de ce que vous attendez, puis demandez la même chose pour le cas suivant. Quelques exemples valent mieux qu'un long descriptif.",
            },
            {
              kind: "prompt",
              label: "Un exemple, puis la demande",
              content:
                "Voici comment nous écrivons nos relances :\n« Bonjour Madame Martin, votre devis du 14 août attend votre retour. Un point de dix minutes cette semaine vous conviendrait-il ? »\n\nÉcrivez, dans le même ton, une relance pour Monsieur Durand, devis du 2 septembre, 1 480 €.",
            },
          ],
        },
        {
          id: "etapes",
          title: "Écrire les étapes",
          objective: "Décomposer une demande complexe pour éviter les raccourcis du modèle.",
          blocks: [
            {
              kind: "text",
              content:
                "Pour une décision à plusieurs conditions, écrivez les règles dans la demande : « si…, alors… ; sinon… ». Le modèle suit un chemin explicite bien mieux qu'il ne le devine.",
            },
            {
              kind: "prompt",
              label: "Un arbre de décision",
              content:
                "Pour chaque piste ci-dessous, appliquez ces règles dans l'ordre :\n1. sans adresse e-mail : « à compléter » ;\n2. sinon, créée il y a plus de 90 jours : « à requalifier » ;\n3. sinon : « à relancer ».\nRendez un tableau : piste, règle appliquée, action.",
            },
            {
              kind: "key",
              title: "Une demande, une tâche",
              content:
                "Résumer ET traduire ET reformuler d'un coup donne un résultat moyen aux trois. Enchaînez : le résumé d'abord, sa traduction ensuite.",
            },
          ],
        },
        {
          id: "iterer",
          title: "Corriger plutôt que recommencer",
          objective: "Affiner un résultat presque bon sans perdre ce qui allait.",
          blocks: [
            {
              kind: "text",
              content:
                "La première réponse est un début. Dites précisément ce qui ne va pas, et le modèle réécrit en gardant le reste. Avec l'assistant, c'est vrai aussi d'une proposition : pendant que la carte attend votre accord, écrivez la correction — une nouvelle carte suit.",
            },
            {
              kind: "compare",
              badLabel: "Recommencer",
              bad: "« Non. Refaites une relance. »",
              goodLabel: "Corriger",
              good: "« Gardez la structure. Remplacez la deuxième phrase par une référence au chantier de Caen, et terminez par une seule question. »",
            },
            {
              kind: "question",
              question: "L'assistant propose trois e-mails, mais il manque le lien de votre site. Que faites-vous ?",
              options: [
                "« Ne rien faire », puis vous redemandez tout",
                "Vous écrivez « ajoutez le lien de notre site à chaque e-mail » pendant que la carte attend",
                "« Faire », puis vous renvoyez le lien à la main",
                "Vous fermez l'assistant",
              ],
              reponse: 1,
              explication:
                "Une correction écrite pendant la carte la remplace par une nouvelle, avec les envois refaits. L'ancienne ne peut plus être acceptée.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "outil",
      title: "Le bon outil, le bon niveau",
      summary: "Où poser la question, et ce qu'elle coûte selon le niveau choisi.",
      steps: [
        {
          id: "ou",
          title: "Conversation IA ou assistant ?",
          objective: "Choisir l'outil qui a accès à la matière dont la demande a besoin.",
          blocks: [
            {
              kind: "text",
              content:
                "La Conversation IA convient à ce qui ne dépend pas de vos fiches : reformuler, traduire, structurer un texte collé, chercher sur le web avec « Web ». L'assistant d'un logiciel convient à ce qui en dépend : vos pistes, vos devis, vos salariés.",
            },
            {
              kind: "exercice",
              id: "assistant-sur-vos-donnees",
              titre: "Posez une question cadrée à l'assistant d'un logiciel",
              consigne:
                "Dans le CRM, demandez à l'assistant une liste précise sur vos données, avec sa forme. Vérifiez sa réponse contre la liste de l'écran. Compter deux à quatre crédits.",
              gestes: [
                "Dans le CRM, cliquez le bouton rond de l'assistant, en bas à droite.",
                "Écrivez : « Quelles pistes n'ont eu aucun échange depuis trois semaines ? Un tableau : piste, entreprise, dernier échange. »",
                "Envoyez. S'il propose d'écrire ou d'envoyer, « Ne rien faire » suffit pour cet exercice.",
                "Comparez sa réponse avec CRM › Pistes.",
              ],
              guide: "assistant",
              verification: { base: "assistant" },
            },
          ],
        },
        {
          id: "niveau",
          title: "Le niveau, et son prix",
          objective: "Choisir le niveau qui convient à la demande, en connaissant le prix.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans la Conversation IA, un message coûte un crédit en « Rapide », deux en « Approfondi » ; « Automatique » choisit selon la longueur de la demande. « Max Effort », réservé au forfait Pro Business, double le prix du message.",
            },
            {
              kind: "text",
              content:
                "L'assistant d'un logiciel compte par étape de travail : un crédit, deux au niveau « Expert ». Une étape qui n'a rien produit est rendue, et le total s'affiche sous sa réponse.",
            },
            {
              kind: "pitfall",
              title: "Payer un niveau élevé pour une demande floue",
              content:
                "Une reformulation d'e-mail n'y gagne rien. Le niveau ne remplace pas une bonne demande : une question floue en « Approfondi » donne une longue réponse floue, deux fois plus chère.",
            },
            {
              kind: "source",
              label: "Mistral — guide de rédaction des demandes",
              url: "https://docs.mistral.ai/guides/prompting_capabilities/",
              note: "Rôle, structure, balises, exemples, forme de sortie — et ce qu'il faut éviter.",
            },
            {
              kind: "question",
              question: "Vous voulez reformuler un e-mail de trois lignes. Quel réglage ?",
              options: [
                "« Max Effort »",
                "« Approfondi »",
                "« Codestral »",
                "« Rapide », ou « Automatique » qui l'y enverra",
              ],
              reponse: 3,
              explication:
                "Une tâche courte n'a pas besoin du modèle le plus capable : un crédit suffit. Gardez « Approfondi » pour l'analyse ou la rédaction longue.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous demandez « une relance courte et pro » et recevez dix lignes guindées. Qu'auriez-vous dû écrire ?",
      options: [
        "« Très courte et très pro »",
        "« 80 mots au plus, vouvoiement, une seule question à la fin »",
        "La même chose en « Approfondi »",
        "« Sois naturel »",
      ],
      answerIndex: 1,
      explanation:
        "La forme se dit en mesures. « Court » et « pro » sont des termes subjectifs que Mistral recommande d'éviter.",
    },
    {
      id: "q2",
      question: "Vous collez un long compte rendu suivi de votre consigne, et le modèle résume aussi votre consigne. Que corriger ?",
      options: [
        "Séparer la consigne du texte, par des balises ou des sections",
        "Le coller en plusieurs messages",
        "Passer en « Approfondi »",
        "Le résumer vous-même d'abord",
      ],
      answerIndex: 0,
      explanation:
        "Délimiter la matière évite que le modèle confonde l'ordre et le document — une recommandation explicite de Mistral.",
    },
    {
      id: "q3",
      question: "Vous voulez la liste de vos clients sans commande depuis six mois. Où la demandez-vous ?",
      options: [
        "À la Conversation IA, avec « Web »",
        "À la Conversation IA, en « Approfondi »",
        "À l'assistant de la gestion, qui lit vos données avec vos droits",
        "Nulle part : l'IA ne lit pas les commandes",
      ],
      answerIndex: 2,
      explanation:
        "La Conversation IA n'a accès à aucune donnée de l'entreprise. L'assistant du logiciel concerné, lui, lit les fiches que vous pouvez voir.",
    },
    {
      id: "q4",
      question: "Vous voulez que les relances aient exactement le ton des vôtres. La méthode la plus sûre ?",
      options: [
        "Décrire le ton en détail",
        "Demander un ton « professionnel mais chaleureux »",
        "Passer en « Max Effort »",
        "Coller une relance que vous avez aimée, et demander la même chose",
      ],
      answerIndex: 3,
      explanation:
        "Un exemple vaut mieux qu'un long descriptif : le modèle reproduit ce qu'il voit.",
    },
    {
      id: "q5",
      question: "La réponse est presque bonne, mais trop longue. Que faites-vous ?",
      options: [
        "Vous dites ce qui ne va pas et demandez de garder le reste",
        "Vous recommencez une nouvelle discussion",
        "Vous passez en « Approfondi »",
        "Vous la redemandez telle quelle",
      ],
      answerIndex: 0,
      explanation:
        "Corriger garde ce qui allait. Recommencer repart de zéro et perd souvent ce qui était réussi.",
    },
    {
      id: "q6",
      question: "Vous demandez à l'IA de « noter sur 10 » l'intérêt de vingt prospects. Le problème ?",
      options: [
        "Ça coûte plus cher",
        "Le modèle ne mesure rien : il produit un nombre plausible",
        "NØDE OS ne l'affiche pas",
        "Il faut le forfait Pro Business",
      ],
      answerIndex: 1,
      explanation:
        "Mistral déconseille les échelles numériques. Demandez « faible, moyen, élevé » avec la raison de chaque classement : c'est plus honnête et vérifiable.",
    },
    {
      id: "q7",
      question: "Vous voulez qu'un tableur de 3 Mo de contacts devienne des pistes. Comment faire ?",
      options: [
        "Copier les lignes dans la Conversation IA",
        "Le découper en dix messages",
        "Le joindre avec le trombone de l'assistant du CRM, puis valider les fiches qu'il propose",
        "Ce n'est pas possible au-delà de 1 Mo",
      ],
      answerIndex: 2,
      explanation:
        "Le trombone de l'assistant accepte un .xlsx, .csv, .pdf ou .txt de 4 Mo au plus. Il propose les fiches ; vous validez avant qu'elles soient créées.",
    },
    {
      id: "q8",
      question: "Une demande à l'assistant a coûté 5 crédits, dont une étape « rendue ». Qu'est-ce que cela veut dire ?",
      options: [
        "Une erreur de facturation",
        "Que la demande a été faite deux fois",
        "Que vous êtes au niveau « Expert »",
        "Qu'une étape de travail n'a rien produit, et son crédit vous a été rendu",
      ],
      answerIndex: 3,
      explanation:
        "L'assistant compte par étape de travail et rend celles qui n'ont rien produit. Une demande cadrée en demande moins.",
    },
  ],
};
