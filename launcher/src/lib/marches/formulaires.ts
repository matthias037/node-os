/**
 * Les mots des formulaires officiels.
 *
 * Un avis national est fait de CASES : `justifications › DC1`, `variantes ›
 * non`, `presOffres › interdite` sont des éléments vides, dont la présence
 * parle. Un avis européen est fait de CODES : `esubmission : required`. Ni
 * l'un ni l'autre ne se lit sans le formulaire sous les yeux.
 *
 * ── D'où viennent ces libellés ──────────────────────────────────────────────
 *
 * De boamp.fr, relevés le 12/10/2026 en ouvrant « Voir l'annonce complète » sur
 * cinq avis réels (26-98419 et 26-98521 pour le formulaire adapté, 26-98510
 * pour le national, 26-98287 pour l'européen) et en rapprochant chaque phrase
 * affichée de la case ou du code correspondant dans `donnees`. Certains sont
 * raccourcis ; aucun n'est inventé. Une case qui n'a pas été vue sur une page
 * officielle n'a pas de libellé ici : elle est écrite avec ses propres mots
 * (« technique d'achat : autres »), ou tue.
 *
 * ⚠️  LA MÊME CASE NE VEUT PAS DIRE LA MÊME CHOSE D'UN FORMULAIRE À L'AUTRE.
 *     `variantes › non` : « Refus des variantes » dans un avis adapté, mais
 *     « L'acheteur exige la présentation de variantes : Non » dans un avis
 *     national — où les variantes ne sont donc PAS interdites. Lu sans cette
 *     distinction, le vrai modèle écrivait « variantes interdites » à tort.
 *
 * ⚠️  PUR.
 */

export type Formulaire = "EFORMS" | "FNSimple" | "MAPA" | "inconnu";

/** Le formulaire d'un avis, d'après la racine de son corps. */
export function formulaireDe(corps: unknown): Formulaire {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return "inconnu";
  const racines = Object.keys(corps).map((c) => c.toUpperCase());
  if (racines.includes("EFORMS")) return "EFORMS";
  if (racines.includes("FNSIMPLE")) return "FNSimple";
  if (racines.includes("MAPA")) return "MAPA";
  return "inconnu";
}

// ── Avis adapté : les justifications (section 6 du formulaire) ───────────────

export interface Justification {
  libelle: string;
  /** Avec la candidature, ou seulement si l'on est retenu (avant la signature). */
  quand: "candidature" | "attribution";
}

export const JUSTIFICATIONS: Record<string, Justification> = {
  DC1: { libelle: "Formulaire DC1 — lettre de candidature, habilitation du mandataire", quand: "candidature" },
  DC2: { libelle: "Formulaire DC2 — déclaration du candidat", quand: "candidature" },
  // La case s'appelle encore DC3 ; le formulaire officiel écrit ATTRI1.
  DC3: { libelle: "Formulaire ATTRI1 — acte d'engagement", quand: "candidature" },
  DC4: { libelle: "Formulaire DC4 — déclaration de sous-traitance", quand: "candidature" },
  redressementJudiciaire: { libelle: "Copie du jugement, si l'entreprise est en redressement judiciaire", quand: "candidature" },
  article2141: { libelle: "Déclaration sur l'honneur : aucun cas d'interdiction de soumissionner", quand: "candidature" },
  articlesL5212: { libelle: "Déclaration sur l'honneur : en règle sur l'emploi des travailleurs handicapés", quand: "candidature" },
  "articlesL1221-L3243": { libelle: "Déclaration sur l'honneur : travail effectué par des salariés employés régulièrement", quand: "candidature" },
  articleL3243: { libelle: "Candidat établi à l'étranger : déclaration sur les bulletins de paie", quand: "candidature" },
  chiffresAffaires: { libelle: "Déclaration de chiffre d'affaires, global et pour l'objet du marché, sur les trois derniers exercices", quand: "candidature" },
  risquesProfessionels: { libelle: "Déclaration de banque ou preuve d'une assurance pour les risques professionnels", quand: "candidature" },
  bilans: { libelle: "Bilans ou extraits de bilans des trois dernières années", quand: "candidature" },
  effectifs: { libelle: "Effectifs moyens annuels et personnel d'encadrement, sur trois ans", quand: "candidature" },
  listeFournituresServices: { libelle: "Liste des principales fournitures ou services des trois dernières années (montant, date, destinataire)", quand: "candidature" },
  listeTravaux: { libelle: "Liste des travaux des cinq dernières années, avec attestations de bonne exécution", quand: "candidature" },
  indicationTitresOperateur: { libelle: "Titres d'études et professionnels de l'entreprise", quand: "candidature" },
  indicationTitresCadres: { libelle: "Titres d'études et professionnels des cadres et des responsables du chantier ou de la prestation", quand: "candidature" },
  equipementTechnique: { libelle: "Outillage, matériel et équipement technique dont l'entreprise dispose", quand: "candidature" },
  equipementFournituresServices: { libelle: "Description de l'équipement technique et des mesures prises pour la qualité", quand: "candidature" },
  detailFournitures: { libelle: "Échantillons, descriptions ou photographies des fournitures", quand: "candidature" },
  defenseNationaliteCandidat: { libelle: "Marché de défense : nationalité du candidat", quand: "candidature" },
  defenseHabilitationSecret: { libelle: "Marché de défense : habilitation préalable", quand: "candidature" },
  documentsAutreOperateur: { libelle: "Les mêmes documents pour toute entreprise sur laquelle vous vous appuyez", quand: "candidature" },
  traductionFrancaiseCandidat: { libelle: "Traduction en français des documents qui ne le sont pas", quand: "candidature" },
  articlesD8222: { libelle: "Pièces des articles D. 8222-5, D. 8222-7 et D. 8222-8 du code du travail", quand: "attribution" },
  attestationObligationsFiscales: { libelle: "Attestations et certificats fiscaux et sociaux", quand: "attribution" },
  certificatPaysOrigine: { libelle: "Attributaire établi hors de France : certificat du pays d'origine", quand: "attribution" },
  traductionFrancaiseAttributaire: { libelle: "Traduction en français des documents qui ne le sont pas", quand: "attribution" },
};

// ── Les cases d'un formulaire national ──────────────────────────────────────

const OUI_NON: Record<string, string> = { oui: "Oui", non: "Non" };

/** Une question du formulaire à laquelle l'acheteur répond par oui ou par non : le parent de la case → la question. */
const QUESTIONS: Record<Exclude<Formulaire, "EFORMS" | "inconnu">, Record<string, string>> = {
  FNSimple: {
    grpCommandes: "Groupement de commandes",
    docSecurite: "Intégralité des documents sur le profil d'acheteur",
    urlSecurite: "Utilisation de moyens de communication non communément disponibles",
    nbCandidatReduit: "Réduction du nombre de candidats",
    attributionSansNegociation: "Possibilité d'attribution sans négociation",
    // ⚠️  « Exige », pas « autorise » : « Non » ne dit pas que les variantes sont interdites.
    variantes: "L'acheteur exige la présentation de variantes",
    tranches: "La consultation comporte des tranches",
    reservationMarche: "La consultation prévoit une réservation de tout ou partie du marché",
    lotsMarche: "Marché alloti",
    // Le formulaire range la visite sous « informations complémentaires ».
    informComplementaire: "Visite obligatoire",
  },
  MAPA: {},
};

/** Une case qui se suffit : (parent, case) → la phrase du formulaire. */
const CASES: Record<Exclude<Formulaire, "EFORMS" | "inconnu">, Record<string, string>> = {
  FNSimple: {
    "procedure›procedureAdapteeO": "Type de procédure : Procédure adaptée ouverte",
    "procedure›procedureAdapteeR": "Type de procédure : Procédure adaptée restreinte",
    "techAchat›accordCadre": "Technique d'achat : Accord-cadre",
    "presOffres›exigee": "Présentation des offres par catalogue électronique : Exigée",
    "presOffres›autorisee": "Présentation des offres par catalogue électronique : Autorisée",
    "presOffres›interdite": "Présentation des offres par catalogue électronique : Interdite",
    "natureMarche›travaux": "Type de marché : Travaux",
    "natureMarche›services": "Type de marché : Services",
    "natureMarche›fournitures": "Type de marché : Fournitures",
  },
  MAPA: {
    "variantes›non": "Refus des variantes",
    "variantes›oui": "Des variantes seront prises en compte",
    "criteres›critereCDC":
      "Critères d'attribution : offre économiquement la plus avantageuse appréciée en fonction des critères énoncés dans le cahier des charges (règlement de la consultation, lettre d'invitation ou document descriptif)",
    "conditions›euro": "Unité monétaire utilisée : l'euro",
    "conditions›langueFR": "Candidatures et offres entièrement rédigées en langue française",
    "procedure›procedureAdaptee": "Type de procédure : procédure adaptée",
    "lots›unLot": "Possibilité de présenter une offre pour un lot",
    "lots›plusieursLot": "Possibilité de présenter une offre pour plusieurs lots",
    "lots›tousLots": "Possibilité de présenter une offre pour l'ensemble des lots",
    "natureMarche›travaux": "Type de marché : Travaux",
    "natureMarche›services": "Type de marché : Services",
    "natureMarche›fournitures": "Type de marché : Fournitures",
  },
};

/** Les cases qui ne disent rien à qui répond : un conteneur vide, l'identifiant de l'acheteur. */
const CASES_MUETTES = new Set(["initial›infosSup", "initial›adressesComplt", "initial›marcheUnique", "initial›renseignements", "delais›validite", "valeurEstimee›fourchette", "techAchat›autres", "coord›poste"]);

/**
 * La phrase d'une case cochée. `""` : cette case ne dit rien, on la tait.
 * `null` : on ne la connaît pas — à l'appelant de l'écrire avec ses mots.
 */
export function phraseDeCase(formulaire: Formulaire, parent: string, cle: string): string | null {
  if (formulaire !== "FNSimple" && formulaire !== "MAPA") return null;
  if (CASES_MUETTES.has(`${parent}›${cle}`)) return "";
  const connue = CASES[formulaire][`${parent}›${cle}`];
  if (connue) return connue;
  if (parent === "justifications" && JUSTIFICATIONS[cle]) {
    const j = JUSTIFICATIONS[cle];
    return `${j.quand === "attribution" ? "À produire si vous êtes retenu" : "À produire avec la candidature"} : ${j.libelle}`;
  }
  const question = QUESTIONS[formulaire][parent];
  if (question && OUI_NON[cle]) return `${question} : ${OUI_NON[cle]}`;
  return null;
}

/**
 * Les « Non » qui apprennent quelque chose à qui répond : l'acheteur négociera,
 * ou tous les documents ne sont pas sur son profil. Les autres disent une
 * ABSENCE — et le vrai modèle en tire des phrases. Relevé le 12/10/2026 : de
 * « Groupement de commandes : Non » (qui parle de l'acheteur), il a écrit « sans
 * groupement obligatoire ». Ces « Non »-là ne partent plus au modèle ; le
 * dossier, lui, garde ceux qu'il a choisis (`dossier.ts`).
 */
const NON_UTILES: Record<Exclude<Formulaire, "EFORMS" | "inconnu">, ReadonlySet<string>> = {
  FNSimple: new Set(["attributionSansNegociation", "docSecurite"]),
  MAPA: new Set(),
};

/** Ce « Non » vaut-il d'être dit au modèle ? */
export const nonUtile = (formulaire: Formulaire, parent: string): boolean => (formulaire === "FNSimple" || formulaire === "MAPA") && NON_UTILES[formulaire].has(parent);

/** La question d'un formulaire national dont ce champ est la réponse (« variantes » → « L'acheteur exige… »), ou `null`. */
export const questionDe = (formulaire: Formulaire, parent: string): string | null =>
  formulaire === "FNSimple" || formulaire === "MAPA" ? (QUESTIONS[formulaire][parent] ?? null) : null;

// ── Les champs à valeur d'un formulaire national ────────────────────────────

/** La clé d'un champ → l'intitulé du formulaire. Ce qui n'y est pas garde son étiquette d'origine. */
const INTITULES: Record<Exclude<Formulaire, "EFORMS" | "inconnu">, Record<string, string>> = {
  FNSimple: {
    nomOfficiel: "Nom complet de l'acheteur",
    urlProfilAch: "Lien vers le profil d'acheteur",
    urlDocConsul: "Lien vers les documents de la consultation",
    identifiantInterne: "Identifiant interne de la consultation",
    capaciteExercice: "Aptitude à exercer l'activité professionnelle — conditions et moyens de preuve",
    capaciteEcoFin: "Capacité économique et financière — conditions et moyens de preuve",
    capaciteTech: "Capacités techniques et professionnelles — conditions et moyens de preuve",
    dateReceptionOffres: "Date et heure limite de réception des plis",
    categorieAcheteur: "Catégories d'acheteurs intervenant (si accord-cadre)",
    criteresAttrib: "Critères d'attribution",
    intitule: "Intitulé du marché",
    lieuExecution: "Lieu principal d'exécution du marché",
    dureeMois: "Durée du marché (en mois)",
    visiteDetail: "Détail sur la visite",
    autresInformComplementaire: "Autres informations complémentaires",
    valeurBasse: "Valeur estimée (H.T.), basse",
    valeurHaute: "Valeur estimée (H.T.), haute",
    lieuExecutionLivraison: "Lieu d'exécution du lot",
  },
  MAPA: {
    acheteurPublic: "Nom de l'organisme acheteur",
    urlProfilAcheteur: "Adresse internet du profil d'acheteur",
    objet: "Objet du marché",
    principales: "Caractéristiques principales",
    quantites: "Quantités",
    nbMois: "Durée en mois",
    nbJours: "Durée en jours",
    dateDebutTravaux: "Date prévisionnelle de début des travaux",
    formeJuridique: "Forme juridique que devra revêtir le groupement",
    receptionOffres: "Date limite de réception des offres",
    receptCandidatures: "Date limite de réception des candidatures",
    idMarche: "Numéro de référence attribué au marché par l'acheteur",
    rensgComplt: "Renseignements complémentaires",
    conditionsRemise: "Conditions de remise des offres ou des candidatures",
    lieuExecutionLivraison: "Lieu d'exécution",
  },
};

/**
 * Les champs dont le sens dépend de leur PARENT. `nbJours` sous `duree` est la
 * durée du marché ; sous `validite`, le délai pendant lequel l'offre engage
 * l'entreprise. Relevé le 12/10/2026 sur un avis réel : « Durée en mois : 9 »
 * puis « Durée en jours : 150 » — la seconde ligne était la validité de l'offre,
 * et se lisait comme une durée de chantier.
 */
const INTITULES_SOUS: Record<Exclude<Formulaire, "EFORMS" | "inconnu">, Record<string, string>> = {
  FNSimple: {},
  MAPA: {
    "validite›nbJours": "Délai de validité des offres (en jours)",
    "validite›nbMois": "Délai de validité des offres (en mois)",
  },
};

/** L'intitulé officiel d'un champ national, ou `null` quand on garde son étiquette d'origine. `parent` : le champ qui le contient. */
export const intituleDe = (formulaire: Formulaire, cle: string, parent = ""): string | null =>
  formulaire === "FNSimple" || formulaire === "MAPA" ? (INTITULES_SOUS[formulaire][`${parent}›${cle}`] ?? INTITULES[formulaire][cle] ?? null) : null;

// ── Avis européen : les codes, comme boamp.fr les écrit ─────────────────────

/**
 * (nom de la liste, code) → la phrase de boamp.fr. Seuls les codes VUS sur une
 * page officielle y figurent ; un autre code est rendu tel quel, avec le nom de
 * sa liste (`texte-annonce.ts`).
 */
const CODES: Record<string, Record<string, string>> = {
  esubmission: { required: "Présentation par voie électronique : requise", allowed: "Présentation par voie électronique : autorisée" },
  "ecatalog-submission": { "not-allowed": "Catalogue électronique : non autorisé" },
  einvoicing: { required: "Facturation en ligne : requise" },
  "reserved-execution": { no: "Exécution dans le cadre de programmes d'emplois protégés : non" },
  "reserved-procurement": { none: "Participation réservée : non" },
  "eu-funded": { "no-eu-funds": "Marché non financé par des fonds de l'Union européenne" },
  "framework-agreement": { "fa-mix": "Accord-cadre, en partie sans remise en concurrence et en partie avec remise en concurrence" },
  "dps-usage": { none: "Pas de système d'acquisition dynamique" },
  "procurement-procedure-type": { open: "Type de procédure : ouverte" },
  "contract-nature": { services: "Nature du marché : services", works: "Nature du marché : travaux", supplies: "Nature du marché : fournitures" },
};

/** Les codes d'une liste « permission » : le sens dépend de l'étiquette qui les porte. */
const PERMISSIONS: Record<string, Record<string, string>> = {
  VariantConstraintCode: { "not-allowed": "Variantes : non autorisées", allowed: "Variantes : autorisées" },
};

/** La phrase d'un code européen, ou `null` s'il n'a pas été vu sur une page officielle. */
export function phraseDeCode(etiquette: string, liste: string, code: string): string | null {
  if (liste === "permission") return PERMISSIONS[etiquette]?.[code] ?? null;
  return CODES[liste]?.[code] ?? null;
}

/** Les indicateurs « oui / non » d'un avis européen : l'étiquette → la question de boamp.fr. */
const INDICATEURS: Record<string, string> = {
  SMESuitableIndicator: "Le marché convient aussi aux petites et moyennes entreprises (PME)",
  GovernmentAgreementConstraintIndicator: "Le marché relève de l'accord sur les marchés publics (AMP)",
  ElectronicOrderUsageIndicator: "La commande en ligne sera utilisée",
  ElectronicPaymentUsageIndicator: "Le paiement en ligne sera utilisé",
};

/** La phrase d'un indicateur européen (« … : oui »), ou `null`. */
export function phraseDIndicateur(etiquette: string, valeur: string): string | null {
  const question = INDICATEURS[etiquette];
  if (!question || (valeur !== "true" && valeur !== "false")) return null;
  return `${question} : ${valeur === "true" ? "oui" : "non"}`;
}

/** Les étiquettes européennes à valeur, dites comme boamp.fr les dit. */
export const INTITULES_EUROPEENS: Record<string, string> = {
  MaximumLotsSubmittedNumeric: "Nombre maximal de lots pour lesquels un soumissionnaire peut présenter une offre",
  MaximumLotsAwardedNumeric: "Nombre maximal de lots pouvant être attribués à un soumissionnaire",
  MaximumNumberNumeric: "Nombre maximal de renouvellements",
  EndpointID: "Adresse de présentation des offres",
};
