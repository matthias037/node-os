import { ClipboardCheck, ShieldCheck, Users, type LucideIcon } from "lucide-react";

/**
 * Registre des Sessions IA.
 *
 * ── Trois usages, trois rapports ────────────────────────────────────────────
 *
 * Une réunion, un entretien et un audit n'ont presque rien en commun une fois
 * l'audio transcrit. La réunion produit des décisions et des actions ;
 * l'entretien, une appréciation et des objectifs ; l'audit, des constats et des
 * non-conformités cotées.
 *
 * Un rapport unique « à trous » aurait produit trois documents à moitié vides.
 * Chaque type porte donc son propre schéma de sortie et sa propre consigne.
 */

export type TypeSession = "reunion" | "entretien" | "audit";

/**
 * Ce qu'une session coûte, en crédits.
 *
 * ── Ici, et non dans la route qui débite ────────────────────────────────────
 *
 * La page publique affiche ces deux nombres. Les laisser dans
 * `api/sessions/[id]/traiter` obligeait la vitrine à les RECOPIER — et une
 * grille tarifaire qui diverge du code fait payer autre chose que ce qui est
 * annoncé. Une seule définition, importée des deux côtés.
 *
 * ⚠️  Facturation à la minute ENTAMÉE, après succès de la transcription : une
 *     réunion de trois heures coûte réellement trente fois une réunion de six
 *     minutes, et un échec du fournisseur ne débite rien.
 */
export const CREDITS_PAR_MINUTE_AUDIO = 2;
/** L'analyse, au forfait : un appel de texte, dont le coût varie peu. */
export const CREDITS_ANALYSE = 2;

export interface ChampRapport {
  cle: string;
  libelle: string;
  /** `liste` : tableau de chaînes. `blocs` : tableau d'objets détaillés. */
  forme: "texte" | "liste" | "blocs";
  /** Colonnes d'un bloc, dans l'ordre d'affichage. */
  colonnes?: ColonneRapport[];
  /**
   * Vers quel écran ce bloc peut être poussé.
   *
   * Sert au pont vers les autres logiciels : seuls les blocs qui la déclarent
   * deviennent des propositions. Un constat d'audit ou un point fort
   * d'entretien n'a rien à faire dans un formulaire.
   *
   * ⚠️  La cible doit être un écran QUI EXISTE dans le registre des ressources,
   *     et `correspondance` ne doit citer que des champs de ce registre :
   *     `trierPrefill` écarte tout le reste, et l'utilisateur verrait un bouton
   *     qui promet cinq valeurs et en pose deux.
   */
  cible?: CibleAction;
  /**
   * Une AUTRE cible que `cible`, selon la valeur d'une colonne.
   *
   * ── Pourquoi (05/10/2026) ──────────────────────────────────────────────────
   *
   * « Fais en sorte qu'il puisse proposer autre chose que des tâches. » Tout ce
   * qu'une réunion laisse à faire partait au planning : rappeler un client, lui
   * écrire, lui chiffrer un devis devenaient trois tâches — alors que le produit
   * a un écran pour chacun. La colonne « type » du bloc dit où l'action se range,
   * et cette table dit quel écran lui correspond. Une valeur sans cible ici
   * retombe sur `cible`.
   */
  ciblesParValeur?: { colonne: string; cibles: Record<string, CibleAction> };
  /**
   * Ce que la citation PROUVE dans ce bloc.
   *
   * `citation` (par défaut) : les mots de quelqu'un. Introuvables dans
   * l'enregistrement, ils sont effacés et l'écran le dit.
   *
   * `repere` : un simple repère dans l'enregistrement — les premiers mots du
   * passage. La synthèse d'un sujet résume dix tours de parole : elle n'est la
   * citation de personne. Le repère sert seulement à retrouver le moment à
   * l'écoute ; introuvable, il disparaît sans alarme.
   */
  preuve?: "citation" | "repere";
  /**
   * Vrai pour un bloc qui ne part PAS dans le compte-rendu envoyé par e-mail :
   * ce qui est noté pour soi (les sociétés évoquées et leur besoin, les points
   * de vigilance) n'a pas à arriver chez les participants.
   */
  horsCourriel?: boolean;
}

export interface CibleAction {
  /** Chemin de l'écran de création — ou `/mail`, pour un message à écrire. */
  chemin: string;
  /**
   * Où cela mène, dit en deux mots sous l'action : « Tâche du planning »,
   * « Relance du CRM ». Jamais « Créer… » : le bouton ouvre, il ne crée pas.
   */
  libelle: string;
  /** Colonne du rapport → champ du formulaire. */
  correspondance: Record<string, string>;
  /** Colonne dont la valeur intitule la proposition. */
  intitule: string;
  /**
   * Le champ du formulaire qui reçoit la DESCRIPTION écrite par le code : le
   * responsable annoncé, l'échéance telle qu'elle a été dite, l'extrait, la
   * provenance. Absent : l'écran n'a pas de champ pour elle, et la poser la
   * ferait écarter avec « champ absent de cet écran ».
   */
  description?: string;
  /**
   * `message` : la cible est la messagerie, ouverte sur un brouillon. Il n'y a
   * alors pas de `correspondance` — l'objet et le texte sont composés à part.
   */
  genre?: "formulaire" | "message";
  /**
   * La colonne qui nomme une PERSONNE, et les deux champs qui la reçoivent.
   *
   * « Paul Leroy » se pose en prénom et nom ; « M. Leroy » en nom seul. Et quand
   * personne n'est nommé, le prénom — seul champ obligatoire d'une piste —
   * reçoit la colonne `aDefaut` (la société) : c'est la convention des pistes
   * créées par l'assistant du CRM (`agents/donnees-execution.ts`).
   */
  personne?: { colonne: string; prenom: string; nom: string; aDefaut?: string };
}

export interface ColonneRapport {
  cle: string;
  libelle: string;
  /**
   * Valeurs autorisées. Toute autre est rétrogradée plutôt qu'affichée.
   *
   * Sans ce contrôle, une gravité « moyenne » — qui n'existe pas dans le
   * référentiel — s'affichait telle quelle à côté de « critique », comme si
   * les deux étaient du même registre.
   */
  valeurs?: string[];
  /**
   * Ce que vaut la colonne quand le modèle rend autre chose — ou rien.
   *
   * Sans défaut, une valeur inconnue est rétrogradée en « non cotée » : c'est
   * juste pour une gravité, qui ne se devine pas. Pour le TYPE d'une action,
   * c'est faux : une action mal rangée reste une action, et sa place par défaut
   * est le planning.
   */
  defaut?: string;
  /** Ce que l'écran affiche pour chaque valeur : « tache » se lit « Tâche ». */
  libelles?: Record<string, string>;
  /** Colonne technique : transmise au modèle, jamais rendue en tableau. */
  masquee?: boolean;
}

/**
 * Colonnes ajoutées à TOUT bloc, quel que soit le type de session.
 *
 * ── Pourquoi elles comptent plus que le reste ───────────────────────────────
 *
 * Une décision nue — « on part sur le fournisseur B » — est une phrase qu'il
 * faut croire sur parole. Six mois plus tard, personne ne peut vérifier qui l'a
 * dite ni sur quels mots.
 *
 * `citation` change cela, et c'est le SEUL contrôle anti-invention possible
 * mécaniquement ici : on cherche les mots dans la transcription. Retrouvés, ils
 * prouvent qu'ils ont été prononcés — pas que la décision est juste, mais que
 * le compte-rendu ne l'a pas fabriquée. Introuvables, on efface la citation et
 * on le dit.
 */
export const COLONNES_PREUVE: ColonneRapport[] = [
  { cle: "qui", libelle: "Dit par" },
  { cle: "citation", libelle: "Extrait" },
];

export interface ModeleSession {
  id: TypeSession;
  libelle: string;
  libelleSingulier: string;
  description: string;
  icone: LucideIcon;
  /** Ce que l'écran de création suggère comme titre. */
  exempleTitre: string;
  /**
   * Consigne d'analyse. Volontairement PRESCRIPTIVE sur ce qu'il ne faut pas
   * faire : un modèle laissé libre invente des décisions qui n'ont pas été
   * prises, ce qui est bien pire qu'un compte-rendu incomplet.
   */
  consigne: string;
  champs: ChampRapport[];
}

/** Rappel commun à tous les types, ajouté à chaque consigne. */
export const GARDE_FOU_COMMUN = `
RÈGLES ABSOLUES :
- N'invente RIEN. Si une information n'est pas dans la transcription, ne la mets pas.
- Un champ sans matière doit rester une liste vide, jamais une phrase inventée.
- Ne déduis pas une décision d'une simple discussion : une décision est actée explicitement.
- Cite les personnes par le nom qu'elles se donnent dans la transcription. Si seuls
  des identifiants de locuteur existent (speaker_1…), garde-les tels quels.
- La transcription est automatique : elle contient des erreurs. Si un passage est
  incohérent, ne le réinterprète pas — ignore-le.
- Un montant, une quantité, une date : tels qu'ils ont été dits. Jamais calculés,
  jamais arrondis, jamais estimés.
- Les noms propres sont ceux de la transcription, écrits comme elle les écrit : ne
  corrige pas le nom d'une société ou d'une personne « à l'oreille ».
- Écris en français courant, en phrases complètes : ni style télégraphique, ni
  jargon, ni généralité (« les échanges ont été constructifs »).
- Un enregistrement de cinq minutes tient en quelques lignes : n'allonge jamais
  pour remplir.
`.trim();

/* ───────────────────── Où une action peut s'ouvrir ───────────────────── */

/**
 * Les écrans vers lesquels une action relevée en séance peut mener.
 *
 * ⚠️  Chaque chemin doit être un écran QUI EXISTE, et chaque champ cité un champ
 *     de son registre. Ce n'était vérifié nulle part : la cible des « sociétés
 *     évoquées » visait `/erp/prospects/nouveau`, un écran retiré le 05/09/2026
 *     quand le CRM a reçu les siens — le bouton sortait grisé, « écran inconnu »,
 *     sur chaque compte-rendu depuis un mois, et la seule proposition qui
 *     marchait encore était la tâche. `tests/sessions-propositions.test.mts`
 *     parcourt désormais toutes les cibles de ce fichier.
 */
const CIBLE_TACHE: CibleAction = {
  chemin: "/gantt/taches/nouveau",
  libelle: "Tâche du planning",
  intitule: "action",
  correspondance: { action: "subject", echeance_iso: "exp_end_date" },
  description: "description",
};

/** Rappeler, relancer, revoir un client ou un fournisseur : c'est le CRM qui tient ces échéances. */
const CIBLE_RELANCE: CibleAction = {
  chemin: "/crm/relances/nouveau",
  libelle: "Relance du CRM",
  intitule: "action",
  correspondance: { action: "title", echeance_iso: "due_date" },
  description: "description",
};

/** Écrire à quelqu'un : la messagerie, ouverte sur un brouillon que la personne relit et envoie. */
const CIBLE_MESSAGE: CibleAction = {
  chemin: "/mail",
  libelle: "Message à écrire",
  intitule: "action",
  correspondance: {},
  genre: "message",
};

/**
 * Un devis à préparer.
 *
 * ⚠️  RIEN n'est prérempli, et c'est voulu : un devis s'adresse à une fiche
 *     client et porte des lignes d'articles — deux choses qu'un nom prononcé en
 *     réunion ne désigne pas. Le bouton ouvre l'écran, et dit qu'il l'ouvre.
 */
const CIBLE_DEVIS: CibleAction = {
  chemin: "/erp/devis/nouveau",
  libelle: "Devis à préparer",
  intitule: "action",
  correspondance: {},
};

/** Les types d'une action, dans l'ordre où l'écran les présente. */
export const TYPES_ACTION = ["tache", "relance", "message", "devis"] as const;
export type TypeAction = (typeof TYPES_ACTION)[number];

export const LIBELLES_TYPE_ACTION: Record<TypeAction, string> = {
  tache: "Tâche",
  relance: "Relance",
  message: "Message",
  devis: "Devis",
};

export const MODELES_SESSION: Record<TypeSession, ModeleSession> = {
  reunion: {
    id: "reunion",
    libelle: "Réunions",
    libelleSingulier: "réunion",
    description:
      "Compte-rendu, décisions actées et suites à donner : tâches, relances, messages, devis.",
    icone: Users,
    exempleTitre: "Réunion de cadrage — projet Atelier",
    // ── La consigne, refaite le 05/10/2026 ─────────────────────────────────
    //
    // « Améliore les résumés de réunion. » L'ancienne demandait « un résumé de 3
    // à 6 phrases, factuel » et une liste de sujets réduits à leur titre : elle
    // obtenait « La réunion a porté sur… », c'est-à-dire la table des matières
    // d'un texte que personne n'avait écrit. Trois changements :
    //
    //   • chaque SUJET porte sa synthèse — c'est le corps d'un compte-rendu ;
    //   • le résumé commence par l'ISSUE, et il est rédigé EN DERNIER (l'ordre
    //     des clés du squelette le place après les listes : le modèle résume ce
    //     qu'il vient de relever, au lieu de l'annoncer avant de l'avoir lu) ;
    //   • les chiffres cités ont leur bloc, chacun avec ses mots exacts.
    consigne: `Tu rédiges le compte-rendu d'une réunion d'entreprise à partir de sa
transcription automatique. Écris-le pour quelqu'un qui N'Y ÉTAIT PAS : en le
lisant, il doit savoir ce qui a été décidé, ce qu'il a à faire, et ce qui reste
ouvert.

« sujets » — les sujets traités, dans l'ordre de la réunion. Pour chacun :
  « sujet » : un titre court, 3 à 8 mots ;
  « synthese » : 2 à 5 phrases — ce qui a été dit, les arguments et les chiffres
  avancés, qui défendait quoi quand cela compte, et sur quoi le sujet s'est
  CONCLU : une décision, une action, ou rien de tranché.
  Les salutations, les apartés et la logistique de la réunion ne sont pas des
  sujets.

« decisions » — les décisions ACTÉES uniquement (« on valide », « c'est acté »,
  « on part sur »). Une idée lancée, une préférence, un « il faudrait » n'en
  sont pas. « contexte » : pourquoi, en une phrase.

« actions » — ce que quelqu'un s'est engagé à faire, ou a été chargé de faire.
  « action » : commence par un verbe à l'infinitif et se comprend seule
  (« Envoyer le devis révisé à la menuiserie Leroy », jamais « le devis »).
  « responsable » et « echeance » : SEULEMENT s'ils ont été dits.
  « type » dit où l'action se range. Un seul mot, parmi :
    « relance » — rappeler, relancer, recontacter ou rencontrer un client, un
                  prospect ou un fournisseur ;
    « message » — écrire à quelqu'un, quand il a été DIT qu'on écrit : « je lui
                  écris », « on leur envoie un mail », « envoie-lui le plan ».
                  Passer une commande, prévenir, organiser n'en sont pas ;
    « devis »   — un devis que l'entreprise doit préparer, chiffrer ou envoyer
                  À UN CLIENT. Demander un devis à un fournisseur est une
                  « tache » ;
    « tache »   — tout le reste : le travail à faire en interne. Dans le doute,
                  « tache ».
  Pour une action de type « message », et pour elle seule :
    « objet_message » : l'objet de l'e-mail, 4 à 10 mots ;
    « brouillon » : le texte de l'e-mail, 3 à 6 phrases en texte brut, au
    vouvoiement, SANS « Bonjour » et SANS formule de politesse ni signature —
    elles sont ajoutées pour toi. Il ne contient que ce qui a été dit en
    réunion : aucun montant, aucune date, aucune promesse que la transcription
    ne porte pas, et aucun texte entre crochets.
  Laisse ces deux champs vides pour les autres types.

« chiffres » — les montants, quantités, dates et délais CITÉS qui comptent pour
  la suite. « valeur » : telle qu'elle a été dite (« 15 000 euros », « le 12
  mars », « trois semaines ») ; « objet » : ce qu'elle mesure, en quelques mots.

« suites_commerciales » — les CLIENTS et PROSPECTS évoqués : ceux à qui
  l'entreprise vend, ou pourrait vendre. Pour chacun : le nom de la société, la
  personne, ses coordonnées SI elles ont été données, le besoin exprimé et la
  prochaine étape convenue. Un fournisseur, un prestataire ou une administration
  n'en font pas partie. Ne mets RIEN ici si la réunion ne parle que de sujets
  internes.

  Pour « telephone » et « courriel » : recopie EXACTEMENT ce que dit la
  transcription, caractère pour caractère, y compris si la valeur apparaît sous
  la forme d'un marqueur __PII_…__ — recopie alors le marqueur tel quel. Ne
  reconstitue JAMAIS un numéro à partir de chiffres énoncés en toutes lettres,
  ni une adresse dictée mot à mot (« arobase », « point », « tiret ») : laisse
  vide. Une coordonnée est vérifiée mot pour mot avant d'être retenue.

« points_vigilance » — les risques, blocages, désaccords ou réserves qu'un
  participant a EXPRIMÉS. Rien que tu déduis toi-même.

« points_ouverts » — les questions restées sans réponse, qui appellent une
  nouvelle discussion.

« resume » — L'ESSENTIEL, que tu rédiges EN DERNIER, à partir de ce que tu viens
  de relever : 4 à 8 phrases. Commence par l'ISSUE — ce qui est décidé, ce qui
  est lancé, ce qui bloque — et jamais par « La réunion a porté sur ». Donne les
  noms, les montants et les dates tels qu'ils ont été dits. Termine par la suite
  prévue, si elle a été dite. Aucune appréciation sur les participants.`,
    champs: [
      { cle: "resume", libelle: "L'essentiel", forme: "texte" },
      {
        cle: "sujets",
        libelle: "Sujets abordés",
        forme: "blocs",
        // La synthèse d'un sujet n'est la citation de personne : le repère sert
        // à retrouver le passage à l'écoute, rien de plus.
        preuve: "repere",
        horsCourriel: true,
        colonnes: [
          { cle: "sujet", libelle: "Sujet" },
          { cle: "synthese", libelle: "Ce qui s'est dit" },
        ],
      },
      {
        cle: "decisions",
        libelle: "Décisions actées",
        forme: "blocs",
        colonnes: [
          { cle: "decision", libelle: "Décision" },
          { cle: "contexte", libelle: "Contexte" },
        ],
      },
      {
        cle: "actions",
        libelle: "Actions à mener",
        forme: "blocs",
        cible: CIBLE_TACHE,
        ciblesParValeur: {
          colonne: "type",
          cibles: { relance: CIBLE_RELANCE, message: CIBLE_MESSAGE, devis: CIBLE_DEVIS },
        },
        colonnes: [
          { cle: "action", libelle: "Action" },
          {
            cle: "type",
            libelle: "Type",
            valeurs: [...TYPES_ACTION],
            // Une action mal rangée reste une action : sa place par défaut est
            // le planning — c'est aussi celle de tous les comptes-rendus d'avant.
            defaut: "tache",
            libelles: LIBELLES_TYPE_ACTION,
          },
          { cle: "responsable", libelle: "Responsable" },
          { cle: "echeance", libelle: "Échéance" },
          // ⚠️  L'échéance DATÉE, distincte du verbatim.
          //
          //     « fin de semaine » reste ce qui s'affiche — c'est ce qui a été
          //     dit. Mais un écran de création exige AAAA-MM-JJ : sans cette
          //     seconde colonne, `trierPrefill` écarte toute échéance avec
          //     « date non reconnue », et une action arrive sans délai.
          //
          //     Masquée : elle sert au pont, pas au tableau, où elle ferait
          //     doublon avec le verbatim.
          { cle: "echeance_iso", libelle: "Échéance (date)", masquee: true },
          // Le message à écrire : composé par le modèle, CONTRÔLÉ par le code
          // (`lib/sessions/rapport.ts`) avant d'être proposé, relu et envoyé
          // par la personne. Jamais dans le tableau — il s'ouvre dans la
          // messagerie.
          { cle: "objet_message", libelle: "Objet du message", masquee: true },
          { cle: "brouillon", libelle: "Brouillon du message", masquee: true },
        ],
      },
      {
        cle: "chiffres",
        libelle: "Chiffres et dates à retenir",
        forme: "blocs",
        horsCourriel: true,
        colonnes: [
          { cle: "valeur", libelle: "Valeur" },
          { cle: "objet", libelle: "Ce qu'elle mesure" },
        ],
      },
      {
        cle: "suites_commerciales",
        // Les clients et les prospects, pas tout ce qui porte un nom de société :
        // au premier essai devant le vrai modèle (05/10/2026), le fournisseur de
        // bois sortait ici — et le compte-rendu proposait d'en faire une piste.
        libelle: "Clients et prospects évoqués",
        forme: "blocs",
        horsCourriel: true,
        cible: {
          // Une PISTE du CRM, pas une fiche de facturation : quelqu'un dont on
          // parle en réunion n'est pas encore un client qu'on facture.
          chemin: "/crm/pistes/nouveau",
          libelle: "Piste du CRM",
          intitule: "societe",
          correspondance: {
            societe: "organization",
            telephone: "mobile_no",
            courriel: "email",
          },
          personne: { colonne: "interlocuteur", prenom: "first_name", nom: "last_name", aDefaut: "societe" },
        },
        colonnes: [
          { cle: "societe", libelle: "Société" },
          { cle: "interlocuteur", libelle: "Interlocuteur" },
          // ⚠️  Coordonnées : VÉRIFIÉES mot pour mot dans la transcription
          //     avant d'être posées. Un numéro dicté à voix haute sort de
          //     Voxtral avec des erreurs, et un chiffre faux dans un numéro de
          //     téléphone est pire que pas de numéro : on appelle quelqu'un
          //     d'autre, ou la fiche est fausse sans que personne ne le voie.
          { cle: "telephone", libelle: "Téléphone" },
          { cle: "courriel", libelle: "E-mail" },
          { cle: "besoin", libelle: "Besoin exprimé" },
          { cle: "suite", libelle: "Prochaine étape" },
        ],
      },
      { cle: "points_vigilance", libelle: "Points de vigilance", forme: "liste", horsCourriel: true },
      { cle: "points_ouverts", libelle: "Points en suspens", forme: "liste" },
    ],
  },

  entretien: {
    id: "entretien",
    libelle: "Entretiens",
    libelleSingulier: "entretien",
    description:
      "Synthèse d'entretien annuel ou de recrutement : points forts, axes de progrès, objectifs.",
    icone: ClipboardCheck,
    exempleTitre: "Entretien annuel — Marie Lefèvre",
    consigne: `Tu produis la synthèse d'un entretien professionnel (annuel,
recrutement ou suivi) à partir de sa transcription automatique.

Attendu :
- un résumé neutre de l'échange ;
- les points forts exprimés ou démontrés ;
- les axes de progrès ÉVOQUÉS PENDANT L'ENTRETIEN ;
- les objectifs et engagements pris, de part et d'autre ;
- les besoins exprimés (formation, moyens, organisation).

⚠️ INTERDIT : toute appréciation portant sur l'âge, le sexe, l'origine, la
situation familiale, l'état de santé, les convictions religieuses, l'orientation
sexuelle, l'appartenance syndicale ou politique. Si ces sujets apparaissent dans
la transcription, ne les reprends pas — même cités par la personne elle-même.
Ces critères sont interdits par le Code du travail, et un compte-rendu qui les
consigne expose l'entreprise.`,
    champs: [
      { cle: "resume", libelle: "Résumé de l'entretien", forme: "texte" },
      { cle: "points_forts", libelle: "Points forts", forme: "liste" },
      { cle: "axes_progres", libelle: "Axes de progrès", forme: "liste" },
      {
        cle: "objectifs",
        libelle: "Objectifs et engagements",
        forme: "blocs",
        colonnes: [
          { cle: "objectif", libelle: "Objectif" },
          { cle: "echeance", libelle: "Échéance" },
        ],
      },
      { cle: "besoins", libelle: "Besoins exprimés", forme: "liste" },
    ],
  },

  audit: {
    id: "audit",
    libelle: "Audits",
    libelleSingulier: "audit",
    description:
      "Rapport d'audit : constats, non-conformités cotées et plan d'action correctif.",
    icone: ShieldCheck,
    exempleTitre: "Audit fournisseur — Métaux Normandie",
    consigne: `Tu produis le rapport d'un audit (fournisseur, qualité, sécurité,
interne) à partir de sa transcription automatique.

Attendu :
- le périmètre réellement couvert pendant l'audit ;
- les constats, en distinguant ce qui a été VU de ce qui a été DÉCLARÉ ;
- les non-conformités, chacune cotée « mineure », « majeure » ou « critique ».
  Cote « critique » uniquement si un risque immédiat pour la sécurité, la
  conformité légale ou la continuité est explicitement évoqué ;
- les points conformes, qui méritent d'être notés ;
- le plan d'action correctif tel qu'il a été discuté.`,
    champs: [
      { cle: "perimetre", libelle: "Périmètre audité", forme: "texte" },
      {
        cle: "constats",
        libelle: "Constats",
        forme: "blocs",
        colonnes: [
          { cle: "constat", libelle: "Constat" },
          { cle: "source", libelle: "Vu / Déclaré" },
        ],
      },
      {
        cle: "non_conformites",
        libelle: "Non-conformités",
        forme: "blocs",
        colonnes: [
          { cle: "ecart", libelle: "Écart constaté" },
          {
            cle: "gravite",
            libelle: "Gravité",
            valeurs: ["mineure", "majeure", "critique"],
          },
          { cle: "exigence", libelle: "Exigence concernée" },
        ],
      },
      { cle: "points_conformes", libelle: "Points conformes", forme: "liste" },
      {
        cle: "plan_action",
        libelle: "Plan d'action correctif",
        forme: "blocs",
        cible: CIBLE_TACHE,
        colonnes: [
          { cle: "action", libelle: "Action corrective" },
          { cle: "responsable", libelle: "Responsable" },
          { cle: "echeance", libelle: "Échéance" },
          { cle: "echeance_iso", libelle: "Échéance (date)", masquee: true },
        ],
      },
    ],
  },
};

export const TYPES_SESSION = Object.values(MODELES_SESSION);

export function modeleSession(type: string): ModeleSession | undefined {
  return MODELES_SESSION[type as TypeSession];
}

/** Libellés des statuts, tels que le client les lit. */
export const STATUTS_SESSION: Record<
  string,
  { libelle: string; ton: "neutre" | "encours" | "ok" | "alerte" }
> = {
  brouillon: { libelle: "En attente d'audio", ton: "neutre" },
  transcription: { libelle: "Transcription…", ton: "encours" },
  analyse: { libelle: "Analyse…", ton: "encours" },
  terminee: { libelle: "Terminée", ton: "ok" },
  echec: { libelle: "Échec", ton: "alerte" },
};

/**
 * Formats acceptés à l'envoi.
 *
 * Liste FERMÉE, et vérifiée côté serveur : le type MIME vient du navigateur,
 * donc de l'utilisateur. Voxtral refuse ce qu'il ne sait pas lire, mais un
 * fichier arbitraire écrit sur notre volume avant ce refus serait déjà de trop.
 */
export const AUDIO_MIMES = [
  "audio/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/flac",
] as const;

/** 25 Mo — au-delà, c'est une réunion de plusieurs heures à découper. */
export const AUDIO_TAILLE_MAX = 25 * 1024 * 1024;
