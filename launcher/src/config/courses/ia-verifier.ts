import type { Course } from "./types";

/**
 * Relire, vérifier, décider — la pratique de la responsabilité.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • des EXERCICES vérifiés dans les données : questionner l'assistant d'un
 *     logiciel sur ses propres fiches, puis confronter sa réponse à la liste ;
 *     ouvrir une source citée par la Conversation IA ;
 *   • les MOTS DE L'ÉCRAN, relevés dans le code : la carte « Votre accord est
 *     nécessaire » et ses boutons (`components/ia/fil-agent.tsx`), « Arrêter »,
 *     « Web » et la section « Sources et Références Web » de la Conversation IA
 *     (`components/conversation/prompt-input.tsx`, `lib/orchestrator/engine.ts`) ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, un examen en SITUATIONS dont la
 *     bonne réponse change de place.
 *
 * Retiré parce qu'invérifiable dans le produit : la « citation exacte » cliquable
 * des comptes rendus (le journal dit « le passage de l'enregistrement »), et la
 * relecture Growth Engine « avec des données d'exemple ».
 */
export const IA_VERIFIER: Course = {
  id: "ia-verifier",
  title: "Relire, vérifier, décider",
  outcome:
    "Relire un texte produit par l'IA en deux minutes, confronter une réponse à vos propres listes, et garder la décision.",
  level: "Intermédiaire",
  duration: "35 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "ia",
  prerequisiteIds: ["ia-comprendre"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "grille",
      title: "La grille en quatre points",
      summary: "Faits, chiffres, sources, engagements : ce qu'on relit, et les signes d'une invention.",
      steps: [
        {
          id: "quatre",
          title: "Quatre points, deux minutes",
          objective: "Relire n'importe quel texte produit par l'IA avec la même grille.",
          blocks: [
            {
              kind: "text",
              content:
                "Relire ne veut pas dire tout relire. La syntaxe et la politesse d'un modèle sont presque toujours correctes ; les risques sont ailleurs, et toujours aux mêmes endroits.",
            },
            {
              kind: "checklist",
              title: "La grille",
              items: [
                "FAITS — chaque affirmation sur une personne, une entreprise, un produit vient-elle de vos données ou d'une source ?",
                "CHIFFRES — chaque nombre, date, montant a-t-il une origine que vous pouvez montrer ?",
                "SOURCES — chaque référence existe-t-elle, et dit-elle bien cela ?",
                "ENGAGEMENTS — le texte promet-il un délai, un prix, une remise que vous n'avez pas décidés ?",
              ],
            },
            {
              kind: "key",
              title: "Le dernier point coûte le plus cher",
              content:
                "Un chiffre faux se corrige ; une promesse envoyée se tient. En 2024, un tribunal canadien a obligé Air Canada à honorer le remboursement que son agent conversationnel avait promis à tort.",
            },
            {
              kind: "question",
              question: "Un brouillon de relance, préparé par l'assistant, se termine par « nous vous offrons la livraison ». Vous ne l'avez jamais proposée. Que faites-vous ?",
              options: [
                "Vous l'envoyez : un geste commercial fait plaisir",
                "Vous demandez à l'assistant s'il est sûr",
                "Vous retirez la phrase avant l'envoi",
                "Vous l'envoyez, puis vous corrigerez si le client la réclame",
              ],
              reponse: 2,
              explication:
                "C'est un engagement que personne n'a décidé. Une fois parti, il vous engage ; lui redemander ne prouve rien.",
            },
          ],
        },
        {
          id: "invente",
          title: "Reconnaître une invention",
          objective: "Repérer les signes d'une réponse fabriquée plutôt que fondée.",
          blocks: [
            {
              kind: "checklist",
              title: "Les signes qui doivent alerter",
              items: [
                "Un chiffre très précis (« 37,4 % ») sans origine",
                "Une source au titre parfait, introuvable quand on la cherche",
                "Un nom, une date ou un montant que vous n'aviez pas fournis",
                "Une réponse qui dit exactement ce que vous espériez, sans nuance",
              ],
            },
            {
              kind: "compare",
              badLabel: "Réponse à vérifier",
              bad: "« Le marché normand des fenêtres aluminium pèse 42 M€ en 2025, en croissance de 6,2 %. »",
              goodLabel: "Réponse utilisable",
              good: "« Le marché français des fenêtres a reculé en 2024 [3] ; aucune source consultée ne donne de chiffre pour la Normandie. »",
            },
            {
              kind: "text",
              content:
                "La seconde est moins flatteuse, et c'est la seule utilisable : elle dit ce qu'elle sait, d'où, et ce qu'elle ne sait pas. Exigez cette forme-là.",
            },
            {
              kind: "question",
              question: "Laquelle de ces réponses demande le plus de vérification ?",
              options: [
                "« Je n'ai pas trouvé ce chiffre dans les sources consultées. »",
                "« Vos ventes ont progressé de 12,7 % en Bretagne », alors que vous n'avez donné aucun chiffre",
                "« Voici les trois pistes que vous m'avez listées, reformulées. »",
                "« Je ne peux pas répondre sans la fiche du client. »",
              ],
              reponse: 1,
              explication:
                "Un chiffre précis qui ne vient d'aucune donnée fournie est le signe le plus net d'une invention. Les trois autres disent d'où elles parlent.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "vos-donnees",
      title: "Vérifier contre vos données",
      summary: "L'assistant lit vos fiches, mais il rédige : la liste fait foi.",
      steps: [
        {
          id: "confronter",
          title: "Confronter une réponse à la liste",
          objective: "Vérifier une réponse de l'assistant contre la liste du logiciel.",
          blocks: [
            {
              kind: "text",
              content:
                "Chaque logiciel a son assistant : le bouton rond, en bas à droite. Il lit les données de l'entreprise avec vos droits — il ne voit rien que vous ne voyez pas.",
            },
            {
              kind: "key",
              title: "Il lit vos données, il ne les remplace pas",
              content:
                "Sa réponse est une rédaction à partir de vos fiches : il peut résumer, oublier une ligne, arrondir. Pour un chiffre qui part chez un client ou en réunion, la liste fait foi.",
            },
            {
              kind: "text",
              content:
                "Chaque étape de travail coûte un crédit (deux au niveau « Expert ») ; une étape qui n'a rien produit est rendue. Le total s'affiche sous sa réponse.",
            },
            {
              kind: "exercice",
              id: "verifier-assistant",
              titre: "Vérifiez une réponse de l'assistant contre votre liste",
              consigne:
                "Posez à l'assistant d'un de vos logiciels une question dont la réponse est dans une de vos listes, puis comparez avec la liste. Compter un ou deux crédits.",
              gestes: [
                "Dans un logiciel (le CRM, par exemple), cliquez le bouton rond de l'assistant, en bas à droite.",
                "Écrivez une question qui se compte : « Combien ai-je de pistes à traiter, et lesquelles ? »",
                "Ouvrez la liste correspondante — ici CRM › Pistes, onglet « À traiter ».",
                "Comparez le nombre, les noms et les dates. Notez ce qui diffère, s'il y a lieu.",
              ],
              guide: "assistant",
              verification: { base: "assistant" },
            },
            {
              kind: "question",
              question: "L'assistant annonce « 14 relances en retard ». Vous devez le dire en réunion d'équipe. Que faites-vous ?",
              options: [
                "Vous ouvrez la liste des relances pour confirmer le chiffre",
                "Vous le citez : il a lu vos données",
                "Vous lui reposez la question pour voir s'il dit pareil",
                "Vous arrondissez à « une quinzaine »",
              ],
              reponse: 0,
              explication:
                "Il a lu vos données, mais il rédige. La liste se lit en dix secondes ; une deuxième réponse de l'assistant ne prouve rien de plus que la première.",
            },
          ],
        },
        {
          id: "calcule",
          title: "Le logiciel calcule, le modèle commente",
          objective: "Répartir le travail entre le logiciel, qui compte, et le modèle, qui met en mots.",
          blocks: [
            {
              kind: "text",
              content:
                "Un modèle de langage ne calcule pas : il produit un texte plausible. Les montants viennent des devis et factures, les états des fiches, les totaux des listes.",
            },
            {
              kind: "compare",
              badLabel: "Lui faire fabriquer un chiffre",
              bad: "« Calcule ma marge moyenne et prévois mon chiffre d'affaires de l'an prochain. »",
              goodLabel: "Lui faire lire un chiffre",
              good: "« Voici le tableau des ventes par mois tiré du logiciel. En cinq lignes : ce qui progresse, ce qui recule. N'ajoute aucun chiffre qui n'y figure pas. »",
            },
            {
              kind: "pitfall",
              title: "La « tendance » inventée",
              content:
                "« Vos ventes devraient croître de 8 % » : aucun tableau ne le dit, la phrase était seulement plausible. Une prévision se fait au tableur, avec des hypothèses écrites.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "sources",
      title: "Une source, ou rien",
      summary: "Ouvrir la source, c'est la seule vérification d'une affirmation venue du web.",
      steps: [
        {
          id: "ouvrir",
          title: "Ouvrir la source, pas seulement la lire",
          objective: "Vérifier une affirmation en ouvrant la page qu'elle cite.",
          blocks: [
            {
              kind: "text",
              content:
                "Une référence a une forme — un titre, un numéro, une adresse — et cette forme s'imite facilement. La seule vérification est d'ouvrir la page : si elle n'existe pas, ou ne dit pas cela, l'affirmation tombe.",
            },
            {
              kind: "text",
              content:
                "Dans la Conversation IA, le bouton « Web », dans la zone de saisie, active la recherche sur le web. La réponse se termine alors par ses « Sources et Références Web », avec leurs liens.",
            },
            {
              kind: "text",
              content:
                "Les études MarketSeek suivent la même règle : chaque chiffre porte la référence [n] d'une source consultée, et ce qui n'a pas été trouvé est dit « non trouvé dans les sources ».",
            },
            {
              kind: "exercice",
              id: "source-ouverte",
              titre: "Retrouvez une affirmation dans sa source",
              consigne:
                "Dans la Conversation IA, activez « Web » et posez une vraie question de votre métier. Ouvrez une source citée et retrouvez-y une affirmation de la réponse. Compter un ou deux crédits.",
              gestes: [
                "Ouvrez la Conversation IA.",
                "Cliquez « Web », dans la zone de saisie : il se colore quand la recherche est activée.",
                "Posez une question réelle de votre métier (une règle, un prix public, une entreprise).",
                "Dans « Sources et Références Web », ouvrez un lien.",
                "Retrouvez sur la page une phrase ou un chiffre de la réponse. Absent ? L'affirmation tombe.",
              ],
              guide: "conversation",
              ecran: { href: "/conversation", libelle: "Ouvrir la Conversation IA" },
              verification: { base: "conversation" },
            },
            {
              kind: "question",
              question: "Une réponse cite « l'arrêté du 12 mars 2024 relatif aux menuiseries ». Que faites-vous avant de le reprendre ?",
              options: [
                "Vous demandez au modèle de confirmer",
                "Vous le reprenez : la référence est précise",
                "Vous activez un niveau plus puissant et reposez la question",
                "Vous ouvrez le texte ; s'il n'existe pas ou ne dit pas cela, l'affirmation tombe",
              ],
              reponse: 3,
              explication:
                "Une référence plausible s'imite aussi bien qu'une vraie. Un modèle qui « confirme » ne vaut pas mieux que le premier ; seule la source fait foi.",
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "decider",
      title: "Garder la décision",
      summary: "Accorder, corriger, refuser, arrêter — et savoir quand l'IA n'a pas sa place.",
      steps: [
        {
          id: "accord",
          title: "Rien ne part sans votre accord",
          objective: "Accepter, corriger ou refuser ce que l'assistant propose de faire.",
          blocks: [
            {
              kind: "text",
              content:
                "Quand l'assistant veut écrire ou envoyer, une carte « Votre accord est nécessaire » montre exactement quoi. « Faire » l'accepte ; « Ne pas faire » (ou « Ne rien faire », s'il propose plusieurs gestes) l'arrête.",
            },
            {
              kind: "text",
              content:
                "Une proposition à corriger ? Écrivez la correction pendant que la carte attend : il refait la proposition. Pendant qu'il travaille, le bouton d'envoi devient « Arrêter ».",
            },
            {
              kind: "key",
              title: "Lire avant d'accorder",
              content:
                "« Faire » vaut signature. La grille en quatre points se passe sur la carte, avant le clic — pas après l'envoi.",
            },
            {
              kind: "question",
              question: "La carte propose cinq e-mails, mais l'un s'adresse au mauvais interlocuteur. Le plus simple ?",
              options: [
                "Tout accepter, puis s'excuser auprès du mauvais destinataire",
                "Écrire la correction pendant que la carte attend : il refait la proposition",
                "Tout refuser et tout rédiger à la main",
                "Fermer le panneau",
              ],
              reponse: 1,
              explication:
                "Une correction écrite pendant que la carte attend la remplace par une nouvelle. L'ancienne ne peut plus être acceptée.",
            },
          ],
        },
        {
          id: "quand",
          title: "Quand ne pas s'en servir",
          objective: "Reconnaître les situations où l'IA n'a pas sa place, même bien relue.",
          blocks: [
            {
              kind: "checklist",
              title: "Sans IA",
              items: [
                "Une décision qui engage une personne (sanction, refus d'un droit) : le RGPD donne le droit de ne pas la subir d'une machine seule",
                "Un avis juridique, fiscal ou médical qui sera suivi sans professionnel",
                "Un message à quelqu'un en situation difficile",
                "Tout ce dont vous ne pourriez pas expliquer l'origine si on vous le demandait",
              ],
            },
            {
              kind: "text",
              content:
                "L'IA prépare, elle ne tranche pas ces cas. Un document produit avec son aide peut le dire en une ligne : le lecteur sait ce qu'il lit, et que quelqu'un a relu.",
            },
            {
              kind: "source",
              label: "RGPD, article 22 — décisions individuelles automatisées",
              url: "https://eur-lex.europa.eu/eli/reg/2016/679/oj",
              note: "Le texte officiel, sur EUR-Lex.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous relisez une proposition commerciale rédigée avec l'IA, et vous n'avez que deux minutes. Que regardez-vous en premier ?",
      options: [
        "La ponctuation",
        "Les engagements : délais, prix, remises, garanties",
        "La longueur des phrases",
        "Le ton",
      ],
      answerIndex: 1,
      explanation:
        "Un chiffre faux se corrige, une promesse envoyée se tient. La forme d'un texte de modèle est presque toujours correcte ; ses promesses, pas forcément.",
    },
    {
      id: "q2",
      question: "L'assistant du CRM annonce « 23 pistes à traiter ». Votre responsable vous demande le chiffre exact. Vous…",
      options: [
        "Ouvrez CRM › Pistes, onglet « À traiter », et lisez le compte",
        "Répondez « 23 » : il a lu vos données",
        "Reposez la question à l'assistant",
        "Demandez à la Conversation IA",
      ],
      answerIndex: 0,
      explanation:
        "L'assistant lit vos fiches mais rédige sa réponse ; il peut oublier une ligne. La liste fait foi, et se lit en dix secondes.",
    },
    {
      id: "q3",
      question: "Une réponse de la Conversation IA, avec « Web » activé, cite une page qui ne contient pas le chiffre annoncé. Que conclure ?",
      options: [
        "Le chiffre est sans doute sur une autre page du site",
        "Il faut relancer en niveau supérieur",
        "Le chiffre tombe : sa source ne le dit pas",
        "Le chiffre est approximatif mais utilisable",
      ],
      answerIndex: 2,
      explanation:
        "Une référence ne vaut que si elle dit bien ce qu'on lui fait dire. Sinon, l'affirmation n'a pas d'origine.",
    },
    {
      id: "q4",
      question: "Vous voulez la marge moyenne de vos chantiers de l'année. À qui la demander ?",
      options: [
        "Au modèle, en collant vos factures",
        "Au modèle, au niveau « Expert »",
        "À la Conversation IA avec « Web »",
        "Au logiciel, qui calcule ; le modèle peut ensuite commenter le tableau",
      ],
      answerIndex: 3,
      explanation:
        "Le modèle ne calcule pas, il produit un texte plausible. Les valeurs viennent du logiciel ; le modèle les met en mots.",
    },
    {
      id: "q5",
      question: "La carte « Votre accord est nécessaire » propose trois e-mails ; l'un promet un délai que vous ne tiendrez pas. Que faites-vous ?",
      options: [
        "« Tout faire », puis un e-mail rectificatif",
        "Vous écrivez la correction pendant que la carte attend, et relisez la nouvelle carte",
        "Vous fermez l'onglet",
        "Vous laissez la carte : elle partira d'elle-même",
      ],
      answerIndex: 1,
      explanation:
        "Rien ne part sans votre accord. Une correction écrite pendant que la carte attend fait refaire la proposition ; vous relisez avant d'accorder.",
    },
    {
      id: "q6",
      question: "L'assistant travaille depuis un moment sur une demande que vous avez mal formulée. Le bon geste ?",
      options: [
        "Attendre la fin, puis tout refuser",
        "Recharger la page",
        "Cliquer « Arrêter » : l'étape en cours se termine, puis rien d'autre ne part",
        "Fermer le navigateur",
      ],
      answerIndex: 2,
      explanation:
        "Pendant le travail, le bouton d'envoi devient « Arrêter ». Ce qui a déjà été fait reste fait ; la suite ne part pas.",
    },
    {
      id: "q7",
      question: "Un responsable veut que l'IA décide seule quelles candidatures écarter. Que lui répondez-vous ?",
      options: [
        "C'est possible si on relit une fois par mois",
        "C'est possible au niveau « Expert »",
        "C'est possible si les candidats sont prévenus",
        "Non : une décision qui engage une personne ne peut pas reposer sur un traitement entièrement automatisé",
      ],
      answerIndex: 3,
      explanation:
        "Le RGPD (article 22) donne à chacun le droit de ne pas faire l'objet d'une décision fondée exclusivement sur un traitement automatisé. L'IA peut aider à préparer ; une personne décide.",
    },
    {
      id: "q8",
      question: "Une réponse vous donne « 37,4 % de vos clients sont en Île-de-France ». Vous n'avez fourni aucun chiffre. Que vaut ce chiffre ?",
      options: [
        "Rien tant qu'il n'a pas d'origine : il faut le retrouver dans vos données",
        "Il est fiable : il est précis",
        "Il est fiable à 5 % près",
        "Il vaut si la réponse est longue",
      ],
      answerIndex: 0,
      explanation:
        "La précision n'est pas une preuve : c'est même un signe d'invention quand aucune donnée n'a été fournie.",
    },
  ],
};
