/**
 * Traduction des énumérations d'ERPNext.
 *
 * ── Pourquoi une table plutôt qu'une traduction automatique ─────────────────
 *
 * ERPNext stocke ses listes de choix en anglais, en base. Un plan comptable
 * français affichait donc « Income », « Fixed Asset », « Stock Received But Not
 * Billed » — ce dernier étant incompréhensible même pour un anglophone non
 * comptable.
 *
 * On ne peut pas traduire au petit bonheur : la MÊME colonne peut contenir un
 * terme technique à traduire (`Asset`) et une donnée saisie par le client (le
 * nom d'un entrepôt). D'où deux garde-fous :
 *
 *   1. seules les colonnes déclarées `type: "terme"` passent par ici ;
 *   2. une valeur absente de la table est rendue TELLE QUELLE, jamais devinée.
 *
 * ⚠️  Ces clés sont des valeurs de base, pas des libellés d'affichage. Les
 *     modifier ne change rien dans ERPNext — et les traduire dans ERPNext
 *     casserait ses propres contrôles. La traduction reste donc ici, à
 *     l'affichage.
 */
const LEXIQUE: Record<string, string> = {
  // ── RH (HRMS) — 16/09/2026 ───────────────────────────────────────────
  //
  // Les états des congés et des notes de frais, les statuts de présence, les
  // types livrés par HRMS (en anglais, non traduits par l'app).
  Approved: "Approuvée",
  Rejected: "Refusée",
  "On Leave": "En congé",
  Present: "Présent",
  Absent: "Absent",
  "Half Day": "Demi-journée",
  "Work From Home": "Télétravail",
  Left: "Parti",
  Active: "En poste",
  Inactive: "Inactif",
  Suspended: "Suspendu",
  Unpaid: "À rembourser",
  "Casual Leave": "Congés payés",
  "Sick Leave": "Maladie",
  "Privilege Leave": "Congés exceptionnels",
  "Compensatory Off": "Récupération",
  "Leave Without Pay": "Sans solde",
  Travel: "Déplacement",
  Food: "Repas",
  Calls: "Téléphone",
  Medical: "Santé",
  Others: "Autres frais",
  // ── Projets (ERPNext) ────────────────────────────────────────────────
  Working: "En cours",
  "Pending Review": "À relire",
  "On hold": "En attente",
  Template: "Modèle",
  Urgent: "Urgente",
  Planning: "Planification",
  Research: "Recherche",
  "Proposal Writing": "Rédaction d'offre",
  Execution: "Exécution",
  Communication: "Communication",
  "Partially Billed": "Partiellement facturée",
  Billed: "Facturée",
  Payslip: "Passée en paie",
  // ── CRM ────────────────────────────────────────────────────────────────
  //
  // ⚠️  `CRM Lead Status` et `CRM Deal Status` sont des DOCTYPES, pas des
  //     énumérations : le client peut en ajouter. Ces clés sont les sept états
  //     livrés d'origine ; un état ajouté ensuite s'affichera tel qu'il a été
  //     nommé, ce qui est le bon comportement — c'est le client qui l'a écrit.
  New: "Nouvelle",
  Contacted: "Contactée",
  Nurture: "À entretenir",
  Qualified: "Qualifiée",
  Unqualified: "Non qualifiée",
  Junk: "Sans suite",
  Converted: "Convertie",

  // Motifs de perte (`CRM Lost Reason`), livrés d'origine. Un motif ajouté par
  // le client s'affiche tel qu'il l'a nommé.
  Pricing: "Prix",
  Competition: "Concurrence",
  "Budget Constraints": "Budget",
  "Missing Features": "Fonctionnalités manquantes",
  "Long Sales Cycle": "Cycle de vente trop long",
  "No Decision-Maker": "Pas de décideur",
  "Unresponsive Prospect": "Prospect injoignable",
  "Poor Fit": "Besoin inadapté",
  Other: "Autre",

  Qualification: "Qualification",
  "Demo/Making": "Démonstration",
  "Proposal/Quotation": "Proposition",
  Negotiation: "Négociation",
  "Ready to Close": "Prête à conclure",
  Won: "Gagnée",

  // Relances. ⚠️  « Canceled » avec un seul L — c'est l'orthographe du doctype
  //     `CRM Task`, distincte du « Cancelled » d'ERPNext déjà présent plus bas.
  //     Les confondre laisserait l'état en anglais dans la liste.
  Backlog: "En réserve",
  Todo: "À faire",
  "In Progress": "En cours",
  Done: "Fait",
  Canceled: "Annulée",

  Low: "Basse",
  Medium: "Moyenne",
  High: "Haute",

  // Journal d'appels. ⚠️  « Canceled » est déjà traduit plus haut (un seul L,
  //     orthographe du CRM) : ne pas le redéclarer, la seconde clé écraserait
  //     la première en silence.
  Incoming: "Entrant",
  Outgoing: "Sortant",
  Initiated: "Lancé",
  Ringing: "Sonne",
  Failed: "Échoué",
  Busy: "Occupé",
  "No Answer": "Sans réponse",
  Queued: "En file",

  // Ce à quoi une note est rattachée : le doctype, rendu en mot du métier.
  "CRM Lead": "Piste",
  "CRM Deal": "Affaire",
  "CRM Organization": "Entreprise",
  Contact: "Interlocuteur",

  // Nature d'un compte (`root_type`) — le vocabulaire du plan comptable
  // général français.
  Asset: "Actif",
  Liability: "Passif",
  Equity: "Capitaux propres",
  Income: "Produits",
  Expense: "Charges",

  // Type de compte (`account_type`), restreint à ce qu'un plan comptable
  // standard fait réellement apparaître.
  Bank: "Banque",
  Cash: "Caisse",
  Receivable: "Créances clients",
  Payable: "Dettes fournisseurs",
  Stock: "Stock",
  "Fixed Asset": "Immobilisation",
  "Current Asset": "Actif circulant",
  "Current Liability": "Dette à court terme",
  "Cost of Goods Sold": "Coût des ventes",
  Depreciation: "Amortissement",
  "Tax": "Taxes",
  "Round Off": "Écart d'arrondi",
  "Stock Received But Not Billed": "Stock reçu, non facturé",
  "Stock Adjustment": "Régularisation de stock",
  "Expenses Included In Valuation": "Charges incorporées au stock",
  "Chargeable": "Refacturable",
  "Temporary": "Compte d'attente",
  "Equity/Liability": "Capitaux propres / passif",
  "Accumulated Depreciation": "Amortissements cumulés",

  // Type de tiers.
  Company: "Entreprise",
  Individual: "Particulier",
  Partnership: "Société de personnes",

  // Sens d'un paiement.
  Receive: "Encaissement",
  Pay: "Règlement",
  "Internal Transfer": "Virement interne",
  // Modes de paiement livrés par ERPNext.
  "Wire Transfer": "Virement",
  Cheque: "Chèque",
  "Credit Card": "Carte bancaire",
  "Bank Draft": "Traite bancaire",

  // ── Types de mouvement de stock (`stock_entry_type`) — 13/10/2026 ─────
  //
  // ⚠️  Le formulaire les demandait par une recherche dans ERPNext, donc en
  //     anglais : taper « Réception » ne trouvait rien, il fallait écrire
  //     « Material Receipt ». Les trois premiers se choisissent à la main
  //     (`config/erp.ts`) ; les autres naissent d'un geste — une fabrication
  //     déclarée écrit un mouvement « Manufacture » — et se LISENT seulement.
  "Material Receipt": "Réception",
  "Material Issue": "Sortie de matière",
  "Material Transfer": "Transfert entre entrepôts",
  "Material Transfer for Manufacture": "Transfert pour fabrication",
  "Material Consumption for Manufacture": "Consommation en fabrication",
  Manufacture: "Production",
  Repack: "Reconditionnement",
  Disassemble: "Démontage",
  "Send to Subcontractor": "Envoi au sous-traitant",

  // Nature d'une écriture (`voucher_type`).
  "Journal Entry": "Écriture manuelle",
  "Bank Entry": "Opération bancaire",
  "Cash Entry": "Opération de caisse",
  "Credit Card Entry": "Carte bancaire",
  "Debit Note": "Note de débit",
  "Credit Note": "Avoir",
  "Contra Entry": "Virement de trésorerie",
  "Excise Entry": "Écriture de droits",
  "Write Off Entry": "Écriture de perte",
  "Opening Entry": "À-nouveaux",
  "Depreciation Entry": "Dotation aux amortissements",
  "Exchange Rate Revaluation": "Réévaluation de change",
  "Inter Company Journal Entry": "Écriture inter-sociétés",
};

/**
 * Les termes qui ne veulent PAS dire la même chose d'un type de document à
 * l'autre (20/10/2026).
 *
 * La table du dessus est rangée par mot, et deux mots y manquaient exprès :
 * « Lost » est une affaire perdue mais un devis perdu (`lib/erp/etats.ts`),
 * « Open » une demande de congé à statuer mais un devis envoyé, une relance à
 * faire, un projet en cours. Les mettre à plat aurait traduit faux ailleurs ;
 * les laisser dehors affichait « Lost » dans la liste des affaires et « Open »
 * dans celle des congés (vu dans l'espace de démo, 20/10/2026) — et la garde
 * de `tests/termes-par-doctype.test.mts` a trouvé de même « Draft » dans les
 * notes de frais, « Open », « Completed » et « Overdue » dans les projets et
 * les tâches (accordés au genre de chacun).
 *
 * Consultée d'abord, quand le type est connu ; sinon la table générale répond.
 */
export const LEXIQUE_PAR_DOCTYPE: Record<string, Record<string, string>> = {
  "CRM Deal": {
    Lost: "Perdue",
  },
  "Leave Application": {
    // Le mot de l'onglet « À statuer » (`config/rh.ts`) : la file du Dirigeant.
    Open: "À statuer",
    Cancelled: "Annulée",
  },
  // Une note de frais en brouillon attend la décision du Dirigeant : le mot de
  // son onglet, dans la colonne d'approbation comme dans celle du remboursement.
  "Expense Claim": {
    Draft: "À statuer",
  },
  // Les feuilles de temps (23/10/2026) : leur colonne « État » affichait
  // « Draft » — la borne les laisse en brouillon (`lib/pointage/production.ts`).
  // Les mots des onglets « Brouillons » et « Validées » de `config/gantt.ts`.
  Timesheet: {
    Draft: "Brouillon",
    Submitted: "Validée",
    "Partially Billed": "Facturée en partie",
    Billed: "Facturée",
    Payslip: "Sur bulletin de paie",
    Completed: "Terminée",
    Cancelled: "Annulée",
  },
  // Les mots des onglets de `config/gantt.ts`.
  Project: {
    Open: "En cours",
    Completed: "Terminé",
    Cancelled: "Annulé",
  },
  Task: {
    Open: "À faire",
    Overdue: "En retard",
    Completed: "Terminée",
    Cancelled: "Annulée",
  },
};

/**
 * Traduit un terme d'ERPNext, ou le rend inchangé s'il est inconnu.
 *
 * `doctype` : le type du document, quand l'appelant le connaît — un même mot
 * change de sens d'un type à l'autre (`LEXIQUE_PAR_DOCTYPE`).
 */
export function traduireTerme(valeur: string, doctype?: string): string {
  return (doctype ? LEXIQUE_PAR_DOCTYPE[doctype]?.[valeur] : undefined) ?? LEXIQUE[valeur] ?? valeur;
}

// ── Les noms livrés par ERPNext (17/10/2026) ──────────────────────────────────
//
// Une unité, une famille d'articles, un entrepôt sont des DOCUMENTS, nommés en
// anglais à l'installation : « Unit », « Meter », « All Item Groups »,
// « Finished Goods - NT ». Le client lisait « Unit » sur ses articles, et
// cherchait « mètre » sans rien trouver (relevé en jouant l'atelier de bout en
// bout). On traduit ces seuls noms livrés, par type de document — jamais un nom
// créé par le client, qui n'est pas dans la table et reste tel quel.
//
// ⚠️  Ce n'est qu'un AFFICHAGE : ERPNext reçoit toujours « Meter ». La
//     recherche passe par `nomsLivresCorrespondant`, qui retrouve « Meter »
//     depuis « mètre ».
const NOMS_LIVRES: Record<string, Record<string, string>> = {
  UOM: {
    Unit: "Pièce",
    Nos: "Pièce (n°)",
    Pair: "Paire",
    Set: "Jeu",
    Box: "Boîte",
    Meter: "Mètre",
    Centimeter: "Centimètre",
    Millimeter: "Millimètre",
    Kilometer: "Kilomètre",
    "Square Meter": "Mètre carré",
    "Square Centimeter": "Centimètre carré",
    "Cubic Meter": "Mètre cube",
    "Cubic Centimeter": "Centimètre cube",
    Kg: "Kilogramme",
    Gram: "Gramme",
    Milligram: "Milligramme",
    Tonne: "Tonne",
    Litre: "Litre",
    Millilitre: "Millilitre",
    Centilitre: "Centilitre",
    Hour: "Heure",
    Minute: "Minute",
    Second: "Seconde",
    Day: "Jour",
    Week: "Semaine",
    Percent: "Pourcentage",
    "Kilowatt-Hour": "Kilowattheure",
  },
  "Item Group": {
    "All Item Groups": "Toutes les familles",
    Products: "Produits",
    "Raw Material": "Matières premières",
    Services: "Services",
    "Sub Assemblies": "Sous-ensembles",
    Consumable: "Consommables",
  },
  Warehouse: {
    "All Warehouses": "Tous les entrepôts",
    "Finished Goods": "Produits finis",
    Stores: "Magasins",
    "Work In Progress": "En-cours de fabrication",
    "Goods In Transit": "Marchandises en transit",
  },
  "Customer Group": {
    "All Customer Groups": "Tous les groupes",
    Commercial: "Entreprises",
    Individual: "Particuliers",
    Government: "Administrations",
    "Non Profit": "Associations",
  },
  Territory: { "All Territories": "Tous les territoires" },
  // Les cinq types d'activité qu'ERPNext crée sur chaque site : vus en anglais
  // dans Projets le 18/10/2026 (« Research », « Proposal Writing »…).
  "Activity Type": {
    Planning: "Planification",
    Research: "Recherche",
    "Proposal Writing": "Rédaction d'offre",
    Execution: "Exécution",
    Communication: "Communication",
  },
};

/** Suffixe de société d'ERPNext (« - NT »), comme `libelleSansSuffixe`. */
const SUFFIXE_SOCIETE = /(\s-\s[A-Z0-9]{2,5})$/;

/** Le nom français d'un document livré par ERPNext, ou la valeur telle quelle. */
export function nomLivre(doctype: string | undefined, valeur: string): string {
  const table = doctype ? NOMS_LIVRES[doctype] : undefined;
  if (!table) return valeur;
  const suffixe = valeur.match(SUFFIXE_SOCIETE)?.[1] ?? "";
  const base = suffixe ? valeur.slice(0, -suffixe.length) : valeur;
  const traduit = table[base];
  return traduit ? traduit + suffixe : valeur;
}

/** Sans accents ni casse : « metre » trouve « Mètre ». */
function plie(texte: string): string {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/**
 * Les noms ANGLAIS dont le libellé français contient la saisie — pour que
 * « mètre » cherche aussi « Meter » chez Frappe. Quatre au plus : au-delà, la
 * saisie est trop vague pour valoir des requêtes de plus.
 */
export function nomsLivresCorrespondant(doctype: string, saisie: string): string[] {
  const table = NOMS_LIVRES[doctype];
  const cherche = plie(saisie);
  if (!table || cherche.length < 2) return [];
  return Object.entries(table)
    .filter(([anglais, francais]) => plie(francais).includes(cherche) && !plie(anglais).includes(cherche))
    .map(([anglais]) => anglais)
    .slice(0, 4);
}

/**
 * « 8:00:00 » → « 08:00 ». Frappe rend ainsi un champ Heure (les horaires d'un
 * poste) ; tout autre texte est rendu tel quel.
 */
export function heureLisible(valeur: string): string {
  const m = /^(\d{1,2}):(\d{2}):\d{2}(?:\.\d+)?$/.exec(valeur.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : valeur;
}

const SYMBOLES: Record<string, string> = {
  Meter: "m",
  Centimeter: "cm",
  Millimeter: "mm",
  Kilometer: "km",
  "Square Meter": "m²",
  "Cubic Meter": "m³",
  Kg: "kg",
  Gram: "g",
  Tonne: "t",
  Litre: "L",
  Millilitre: "mL",
  Hour: "h",
  Minute: "min",
};

/**
 * Une quantité avec son unité : « 6 m », « 2,5 kg ». À la pièce (« Unit »,
 * « Nos ») ou sans unité connue, « × 6 », comme avant.
 */
export function quantiteAvecUnite(quantite: string, unite: string | undefined): string {
  if (!unite || unite === "Unit" || unite === "Nos") return `× ${quantite}`;
  return `${quantite} ${SYMBOLES[unite] ?? nomLivre("UOM", unite).toLowerCase()}`;
}
