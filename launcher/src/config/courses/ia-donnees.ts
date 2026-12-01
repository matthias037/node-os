import type { Course } from "./types";

/**
 * Données, confidentialité et RGPD — ce qui part, ce qui ne part jamais.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • deux ERREURS retirées sur le bouclier (`lib/privacy/pii.ts`) : il ne
 *     masque PAS les noms ni les adresses postales — la version précédente le
 *     promettait —, et il masque bien les IBAN — elle disait le contraire. Ce
 *     qui est masqué : e-mails, téléphones, IBAN, clés d'API ;
 *   • ce qui était tu : le Dirigeant peut lire les conversations, le partage
 *     étant actif par défaut (`lib/orchestrator/response-synthesizer.ts`), et
 *     une conversation s'efface 30 jours après son dernier message, sauf
 *     épinglée (`config/nouveautes.ts`) ;
 *   • la Configuration IA telle qu'elle est : « Contexte métier » et
 *     « Garde-fous » sont réservés au Dirigeant, les autres les lisent en
 *     « Lecture seule » ; chacun règle « Mes réglages »
 *     (`components/ia/ai-preferences-form.tsx`, `app/api/ia/preferences`).
 *     L'exercice se fait donc dans « Mes réglages », faisable par tous ;
 *   • deux EXERCICES vérifiés dans les données ; des QUESTIONS ÉCLAIR ; un
 *     examen en SITUATIONS.
 */
export const IA_DONNEES: Course = {
  id: "ia-donnees",
  title: "Données, confidentialité et RGPD",
  outcome:
    "Savoir ce que NØDE OS masque pour vous et ce qu'il ne masque pas, ce qui ne doit jamais partir, qui lit vos échanges, et ce que la loi attend de votre entreprise.",
  level: "Intermédiaire",
  duration: "30 min",
  requiredFeature: "conversation",
  audience: "everyone",
  track: "ia",
  prerequisiteIds: ["ia-mistral"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "chemin",
      title: "Le chemin d'une donnée",
      summary: "De votre écran au modèle et retour : ce qui est masqué, ce qui ne l'est pas, ce qui reste.",
      steps: [
        {
          id: "bouclier",
          title: "Le bouclier, et ses limites",
          objective: "Dire précisément ce que NØDE OS masque avant l'envoi au modèle.",
          blocks: [
            {
              kind: "text",
              content:
                "Avant de quitter les serveurs de NØDE OS, chaque demande passe par un bouclier. Les adresses e-mail, les numéros de téléphone, les IBAN et les clés d'API y sont remplacés par des jetons ; la réponse revient, et NØDE OS remet les vraies valeurs à l'écran.",
            },
            {
              kind: "text",
              content:
                "S'il repère une de ces données qui aurait échappé au masquage, la demande est refusée plutôt qu'envoyée. C'est ce qui explique, rarement, un message du type « une donnée personnelle n'a pas pu être protégée ».",
            },
            {
              kind: "pitfall",
              title: "Croire que le bouclier voit tout",
              content:
                "Les noms de personnes et les adresses postales partent tels quels. Un numéro de sécurité sociale, un diagnostic écrit en phrases ou un mot de passe ne sont pas reconnus non plus. Ce qui suit est donc à vous.",
            },
            {
              kind: "question",
              question: "Vous collez la fiche d'un client : nom, adresse postale, e-mail, téléphone. Qu'est-ce qui part en clair ?",
              options: [
                "Rien : tout est masqué",
                "Tout : le bouclier ne s'applique qu'aux fichiers joints",
                "L'e-mail et le téléphone",
                "Le nom et l'adresse postale",
              ],
              reponse: 3,
              explication:
                "Le bouclier masque e-mails, téléphones, IBAN et clés d'API. Le nom et l'adresse postale partent tels quels : ne les mettez que si la tâche en a besoin.",
            },
          ],
        },
        {
          id: "jamais",
          title: "Ce qui ne part jamais",
          objective: "Nommer les données à ne coller nulle part, bouclier ou pas.",
          blocks: [
            {
              kind: "checklist",
              title: "À ne jamais coller dans une demande",
              items: [
                "Mots de passe et codes d'accès — les vôtres ou ceux d'un client",
                "Numéros de carte bancaire",
                "Numéros de sécurité sociale, pièces d'identité",
                "Données de santé : arrêts, diagnostics, handicaps — même sans le nom",
                "Opinions, appartenance syndicale, religion, orientation : les données « sensibles » du RGPD",
                "Ce qu'un contrat vous interdit de partager",
              ],
            },
            {
              kind: "compare",
              badLabel: "À ne pas faire",
              bad: "« Rédigez un courrier à M. Durand, en arrêt pour dépression depuis mars, pour organiser son retour. »",
              goodLabel: "À faire",
              good: "« Rédigez un courrier de préparation de retour après une absence longue : ton bienveillant, proposition d'un entretien de reprise, sans mention du motif. »",
            },
          ],
        },
        {
          id: "ou",
          title: "Où sont vos données, qui les lit, combien de temps",
          objective: "Répondre à un salarié, un client ou un auditeur qui demande où vont les données.",
          blocks: [
            {
              kind: "text",
              content:
                "NØDE OS est hébergé en France, avec une base de données isolée par entreprise. Pour chaque demande, Mistral AI reçoit ce qui est nécessaire, e-mails, téléphones, IBAN et clés d'API masqués, et le conserve trente jours selon ce qu'il publie. Rien de tout cela ne sert à entraîner un modèle.",
            },
            {
              kind: "key",
              title: "Vos conversations ne sont pas un journal intime",
              content:
                "Le Dirigeant de l'entreprise peut lire les conversations : le partage est actif par défaut, et aucun écran ne le coupe encore. Une conversation s'efface 30 jours après son dernier message, sauf si vous l'épinglez.",
            },
            {
              kind: "source",
              label: "NØDE OS — politique de confidentialité",
              url: "https://node-os.fr/politique-confidentialite",
              note: "Chaque donnée, sa finalité, sa durée, et qui peut lire les conversations.",
            },
            {
              kind: "source",
              label: "Mistral — conservation des entrées et sorties",
              url: "https://help.mistral.ai/en/articles/156207-how-long-are-model-inputs-or-outputs-stored-on-mistral-ai-servers",
            },
            {
              kind: "question",
              question: "Un salarié veut demander à l'assistant de l'aider à rédiger une plainte contre son manager. Que lui conseillez-vous de savoir ?",
              options: [
                "Que la conversation est effacée dès qu'il ferme l'écran",
                "Que le Dirigeant peut lire les conversations : le partage est actif par défaut",
                "Que personne ne peut la lire, pas même NØDE",
                "Que seul Mistral la lira",
              ],
              reponse: 1,
              explication:
                "La conversation reste 30 jours après le dernier message, et le Dirigeant peut la lire. Ce qui doit rester personnel ne s'écrit pas dans l'outil de l'entreprise.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "loi",
      title: "Ce que la loi attend",
      summary: "Le RGPD que vous appliquez déjà, et l'obligation de « maîtrise de l'IA ».",
      steps: [
        {
          id: "rgpd",
          title: "Le RGPD ne change pas parce qu'il y a un modèle",
          objective: "Rattacher l'usage de l'IA aux règles que l'entreprise applique déjà.",
          blocks: [
            {
              kind: "text",
              content:
                "Le fournisseur du modèle est un sous-traitant de plus, déclaré comme tel. Les principes restent : ne traiter que le nécessaire, pour un but connu. Rédiger une relance depuis une fiche client est légitime ; coller toute votre liste de clients « pour voir » ne l'est pas.",
            },
            {
              kind: "key",
              title: "La question à se poser avant chaque demande",
              content:
                "« Aurais-je le droit de donner ce texte à un stagiaire pour ce travail ? » Si oui, vous pouvez le donner au modèle. Si vous hésitez, retirez ce qui vous fait hésiter.",
            },
            {
              kind: "text",
              content:
                "Les droits des personnes valent aussi pour les messages automatiques : Growth Engine porte un lien « ne plus recevoir » dans chaque message, et n'écrit qu'aux relations que vous avez déjà.",
            },
          ],
        },
        {
          id: "aiact",
          title: "L'obligation de maîtrise de l'IA",
          objective: "Savoir ce que le règlement européen demande à une entreprise qui met l'IA entre les mains de ses salariés.",
          blocks: [
            {
              kind: "text",
              content:
                "Le règlement européen sur l'intelligence artificielle (2024/1689, « AI Act ») demande, depuis le 2 février 2025, que les entreprises qui utilisent l'IA assurent à leur personnel un niveau suffisant de maîtrise de l'IA, selon son rôle. C'est son article 4.",
            },
            {
              kind: "key",
              title: "Ce parcours en est la mesure",
              content:
                "Les formations « Intelligence artificielle » de NØDE OS répondent à cette obligation : le dirigeant voit qui a suivi quoi, et les examens en gardent la trace.",
            },
            {
              kind: "source",
              label: "Règlement (UE) 2024/1689 — article 4, « Maîtrise de l'IA »",
              url: "https://eur-lex.europa.eu/eli/reg/2024/1689/oj",
              note: "Le texte officiel, dans toutes les langues de l'Union.",
            },
            {
              kind: "question",
              question: "Votre expert-comptable demande comment l'entreprise répond à l'article 4 du règlement sur l'IA. Que montrez-vous ?",
              options: [
                "Une déclaration à la CNIL",
                "Le contrat avec Mistral AI",
                "Rien : l'article ne concerne que les fournisseurs de modèles",
                "Les formations IA suivies et validées par l'équipe",
              ],
              reponse: 3,
              explication:
                "L'article 4 vise aussi les entreprises qui utilisent l'IA : leur personnel doit en avoir une maîtrise suffisante. Les formations validées, avec leurs examens, en sont la trace.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "reglages",
      title: "Les réglages et les réflexes qui protègent",
      summary: "Ce que la direction pose dans la Configuration IA, ce que chacun règle, et trois réflexes.",
      steps: [
        {
          id: "configuration",
          title: "Garde-fous, contexte, et vos réglages",
          objective: "Savoir qui règle quoi dans la Configuration IA, et y enregistrer vos réglages.",
          blocks: [
            {
              kind: "text",
              content:
                "La Configuration IA vaut pour tous les assistants et la Conversation IA. Dans « Réglages de l'entreprise », le Dirigeant écrit le « Contexte métier » et les « Garde-fous » : ce que l'IA ne doit jamais faire. Ces règles priment sur toute demande d'un utilisateur.",
            },
            {
              kind: "text",
              content:
                "Les autres lisent ces réglages en « Lecture seule » : un garde-fou que chacun pourrait réécrire ne protégerait rien. Chacun règle en revanche « Mes réglages » : « Ton et style », « Langue des réponses », « Niveau de réflexion ».",
            },
            {
              kind: "prompt",
              label: "Des garde-fous utiles (Dirigeant)",
              content:
                "Ne jamais s'engager sur un prix ou un délai sans validation. Ne jamais mentionner nos fournisseurs. Toute réponse à un client doit être relue avant envoi.",
            },
            {
              kind: "exercice",
              id: "reglages-ia",
              titre: "Lisez les garde-fous, puis enregistrez vos réglages",
              consigne:
                "Ouvrez la Configuration IA : lisez les « Garde-fous » de l'entreprise — Dirigeant, écrivez-en un si la case est vide —, puis choisissez votre ton et votre langue dans « Mes réglages ».",
              gestes: [
                "Ouvrez la Configuration IA.",
                "Lisez « Contexte métier » et « Garde-fous », dans « Réglages de l'entreprise ».",
                "Dirigeant : écrivez au moins un garde-fou, puis « Enregistrer ».",
                "Dans « Mes réglages », choisissez « Ton et style » et « Langue des réponses ».",
                "Attendez « Réglage enregistré. ».",
              ],
              ecran: { href: "/ia/configuration", libelle: "Ouvrir la Configuration IA" },
              verification: { base: "preferences-ia" },
            },
            {
              kind: "question",
              question: "Un commercial voudrait retirer le garde-fou « ne jamais s'engager sur un délai ». Que peut-il faire ?",
              options: [
                "Le réécrire dans « Garde-fous »",
                "L'écrire autrement dans « Mes réglages »",
                "Le demander au Dirigeant : les garde-fous sont réservés à l'entreprise",
                "Demander à l'assistant de l'ignorer",
              ],
              reponse: 2,
              explication:
                "Les « Garde-fous » ne s'écrivent que dans les réglages de l'entreprise, par le Dirigeant, et priment sur toute demande. « Mes réglages » ne porte que le ton, la langue et le niveau.",
            },
          ],
        },
        {
          id: "reflexes",
          title: "Retirer, vérifier, régler",
          objective: "Appliquer trois gestes simples avant, pendant et après une demande.",
          blocks: [
            {
              kind: "checklist",
              title: "Les trois réflexes",
              items: [
                "RETIRER avant : ce qui n'est pas nécessaire à la tâche — le nom d'un patient, le motif d'une absence",
                "VÉRIFIER pendant : un nom ou un chiffre que vous n'avez pas fourni, ni lu dans une fiche, est une invention",
                "RÉGLER après : l'accès se règle écran par écran, personne par personne — on ne transmet pas ce qu'on ne voit pas",
              ],
            },
            {
              kind: "pitfall",
              title: "« Je masque moi-même » avec des initiales",
              content:
                "Des initiales ne suffisent pas quand le reste — un poste unique, une ville, une date — permet de deviner la personne. Retirez ce qui n'est pas nécessaire plutôt que de déguiser ce qui l'est.",
            },
            {
              kind: "exercice",
              id: "demande-allegee",
              titre: "Allégez une vraie demande, puis envoyez-la",
              consigne:
                "Prenez une vraie demande qui citait une personne. Retirez tout ce dont la tâche n'a pas besoin — nom, motif, coordonnées — puis envoyez-la à la Conversation IA. Compter un crédit ou deux.",
              gestes: [
                "Écrivez la demande, puis rayez mentalement chaque nom, motif et coordonnée.",
                "Pour chacun : « la tâche en a-t-elle besoin ? » Sinon, retirez-le.",
                "Ouvrez la Conversation IA, « Nouvelle discussion », et collez la demande allégée.",
                "Envoyez, et vérifiez que la réponse n'invente aucun nom.",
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
      question: "Vous devez faire rédiger une relance de facture. L'IBAN de l'entreprise est dans votre brouillon. Que se passe-t-il si vous l'envoyez tel quel ?",
      options: [
        "L'IBAN est remplacé par un jeton avant l'envoi, puis rétabli dans la réponse",
        "L'IBAN part en clair chez Mistral",
        "La demande est toujours refusée",
        "L'IBAN est effacé du brouillon",
      ],
      answerIndex: 0,
      explanation:
        "Le bouclier masque les IBAN, comme les e-mails, les téléphones et les clés d'API. Il ne masque pas les noms ni les adresses postales.",
    },
    {
      id: "q2",
      question: "Une collègue RH veut faire résumer un dossier d'arrêt maladie « en retirant le nom ». Qu'en dites-vous ?",
      options: [
        "C'est suffisant : sans le nom, c'est anonyme",
        "Le bouclier masquera le diagnostic",
        "Une donnée de santé n'a pas à partir, même sans le nom",
        "Il suffit de passer en « Rapide »",
      ],
      answerIndex: 2,
      explanation:
        "Les données de santé sont des données sensibles : elles n'ont aucune raison de quitter l'entreprise, et le bouclier ne les reconnaît pas.",
    },
    {
      id: "q3",
      question: "Un client demande si ses coordonnées, saisies dans votre CRM, servent à entraîner l'IA. La réponse ?",
      options: [
        "Oui, c'est ainsi que l'IA s'améliore",
        "Non : rien de ce qui est confié aux assistants ne sert à entraîner un modèle",
        "Seulement son nom",
        "Seulement s'il a signé un devis",
      ],
      answerIndex: 1,
      explanation:
        "C'est l'engagement de NØDE OS, inscrit dans sa liste de sous-traitants, et Mistral décrit les règles de son API dans ses propres pages.",
    },
    {
      id: "q4",
      question: "Vous n'êtes pas Dirigeant, et la case « Garde-fous » est grisée. Pourquoi ?",
      options: [
        "Une panne de l'écran",
        "Votre forfait ne le permet pas",
        "Il faut d'abord remplir « Contexte métier »",
        "Les garde-fous sont un contrôle de la direction : les autres les lisent en « Lecture seule »",
      ],
      answerIndex: 3,
      explanation:
        "Contexte métier et garde-fous sont réservés au Dirigeant. Chacun règle son ton, sa langue et son niveau dans « Mes réglages ».",
    },
    {
      id: "q5",
      question: "La réponse de l'assistant cite « Mme Leroy, responsable achats », que vous n'avez jamais mentionnée et qui n'est dans aucune fiche. Que faites-vous ?",
      options: [
        "Vous la retirez : c'est une invention",
        "Vous la gardez : il l'a trouvée dans vos données",
        "Vous l'ajoutez au CRM",
        "Vous signalez une fuite de données",
      ],
      answerIndex: 0,
      explanation:
        "Le modèle ne connaît que ce qu'on lui transmet. Un nom ni fourni ni lu dans une fiche est fabriqué : à retirer.",
    },
    {
      id: "q6",
      question: "Avant de coller un texte dans une demande, quelle question vous posez-vous ?",
      options: [
        "« Le modèle va-t-il comprendre ? »",
        "« Le bouclier va-t-il tout masquer ? »",
        "« Aurais-je le droit de donner ce texte à un stagiaire pour ce travail ? »",
        "« Est-ce que ça coûte des crédits ? »",
      ],
      answerIndex: 2,
      explanation:
        "Le modèle est un sous-traitant de plus : si le partage serait légitime avec un stagiaire, il l'est avec lui. Sinon, retirez ce qui fait hésiter.",
    },
    {
      id: "q7",
      question: "Vous voulez garder trois mois une conversation qui contient une procédure utile. Que faites-vous ?",
      options: [
        "Rien : elle est gardée sans limite",
        "Vous l'épinglez",
        "Vous demandez au Dirigeant de la sauvegarder",
        "Vous la copiez dans « Garde-fous »",
      ],
      answerIndex: 1,
      explanation:
        "Une conversation s'efface 30 jours après son dernier message, sauf épinglée. Une procédure durable mérite d'ailleurs un vrai document.",
    },
    {
      id: "q8",
      question: "Un associé estime que l'obligation de former l'équipe à l'IA « n'entre en vigueur que dans deux ans ». Que lui répondez-vous ?",
      options: [
        "Il a raison : rien ne presse",
        "Elle ne vise que les entreprises de plus de 250 salariés",
        "Elle ne vise que les fournisseurs de modèles",
        "Elle s'applique depuis le 2 février 2025, à toute entreprise qui utilise l'IA",
      ],
      answerIndex: 3,
      explanation:
        "Les pratiques interdites et la maîtrise de l'IA s'appliquent depuis le 2 février 2025 ; les systèmes à haut risque de l'annexe III, depuis le 2 août 2026.",
    },
  ],
};
