import { LayoutGrid, type LucideIcon } from "lucide-react";
import {
  IconeAgroalimentaire,
  IconeAssurance,
  IconeAtelier,
  IconeBatiment,
  IconeCarrosserie,
  IconeCarrosserieIndustrielle,
  IconeChaudronnerie,
  IconeConseil,
  IconeImmobilier,
  IconeNegoce,
  IconePlasturgie,
  IconeSerie,
  IconeUsinage,
} from "@/components/icones-metiers";

/**
 * Les métiers : ce que l'ERP propose selon ce que FAIT l'entreprise
 * (12/10/2026).
 *
 * ── Pourquoi ────────────────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « pouvoir choisir ce qu'il propose en fonction de
 * ce que fait l'entreprise — usinage, conseil, assurance… — pour pas qu'ils
 * aient tous le même et qu'il soit moyen pour tout le monde ».
 *
 * L'ERP montrait les mêmes dix-huit écrans à tout le monde : un cabinet de
 * conseil y voyait « Ordres de fabrication » et « Entrepôts », un atelier
 * d'usinage le même tableau de bord qu'un courtier. Un métier dit donc trois
 * choses : les ÉCRANS que l'ERP affiche, les CHIFFRES de son tableau de bord,
 * et les MOTS qui ne sont pas ceux du métier (un cabinet vend des
 * prestations, pas des articles). Deux métiers posent aussi une VALEUR DE
 * DÉPART : un atelier et un négociant créent des articles stockés.
 *
 * ── Ce qu'un métier ne fait PAS ─────────────────────────────────────────────
 *
 * ⚠️  Il ne retire aucune donnée et ne ferme aucun droit : il règle ce que
 *     l'interface PROPOSE. Un écran que le métier n'affiche pas reste joignable
 *     par un lien (la fiche d'un bon de livraison ouvert depuis une facture),
 *     et se réaffiche d'un geste dans « Votre métier ».
 *
 * ⚠️  Un métier est une PROPOSITION. Le Dirigeant coche et décoche ensuite
 *     chaque écran : c'est son choix qui vaut (`lib/metier/composition.ts`).
 *
 * ── Ajouter un écran à l'ERP ────────────────────────────────────────────────
 *
 * Un écran neuf doit être rangé ici, métier par métier : absent d'une liste,
 * il n'apparaîtra pas chez les entreprises de ce métier. Les essais refusent
 * un écran de l'ERP qu'aucun métier n'affiche, et une clé qui ne désigne rien.
 *
 * PUR, et lisible des deux côtés : ni réseau ni base.
 */

export const IDS_DES_METIERS = [
  "usinage",
  "chaudronnerie",
  "serie",
  "plasturgie",
  "agroalimentaire",
  "carrosserie-industrielle",
  "atelier",
  "carrosserie",
  "batiment",
  "negoce",
  "conseil",
  "assurance",
  "immobilier",
  "tout",
] as const;
export type MetierId = (typeof IDS_DES_METIERS)[number];

/**
 * Les métiers qui FABRIQUENT (16/10/2026) : ils ont la GPAO, et ses réglages
 * — temps de réglage, sous-traitance, lots — sur leurs fiches.
 *
 * « continue à optimiser pour qu'il soit adaptable aux différentes entreprises
 * industrielles » (Matthias) : un seul « Atelier & fabrication » était moyen
 * pour tous — un usineur, un chaudronnier qui travaille à l'affaire et une
 * conserverie n'ont ni les mêmes mots, ni les mêmes documents, ni le même
 * suivi. L'ancien « atelier » reste, pour qui ne se reconnaît dans aucun.
 */
export const METIERS_INDUSTRIELS = ["usinage", "chaudronnerie", "serie", "plasturgie", "agroalimentaire", "carrosserie-industrielle", "atelier"] as const;

/**
 * Les métiers qui suivent des VÉHICULES : ils ont l'écran des dossiers
 * (`/erp/carrosserie`). Le carrossier industriel y ouvre aussi des dossiers
 * de FABRICATION sur châssis (17/10/2026).
 */
export const METIERS_A_DOSSIERS = ["carrosserie", "carrosserie-industrielle"] as const;

export function aDesDossiers(id: unknown): boolean {
  return (METIERS_A_DOSSIERS as readonly unknown[]).includes(id);
}

/** Les métiers qui construisent sur châssis : le dossier « fabrication » leur est proposé. */
export function fabriqueSurChassis(id: unknown): boolean {
  return id === "carrosserie-industrielle";
}

/** Ce qu'une entreprise industrielle suit, selon son métier. */
export interface ProfilIndustriel {
  /** Ce que l'ERP dit de la façon de produire, sur le pilotage. */
  production: string;
  /** Les gammes distinguent le temps de réglage (une fois par ordre) du temps par pièce. */
  reglage: boolean;
  /** Des opérations partent chez un sous-traitant (traitement, peinture…). */
  sousTraitance: boolean;
  /** Le suivi proposé d'office aux articles créés : lots, numéros de série, ou rien. */
  suivi: "aucun" | "lot" | "serie";
  /** Des dates limites (DLC, DLUO) sur les lots. */
  peremption: boolean;
  /** Les documents qu'on joint le plus, proposés en premier (`lib/erp/documents.ts`). */
  documents: readonly string[];
  /** Les modèles de documents à créer, proposés en premier. */
  modeles: readonly string[];
}

/** Les chiffres qu'un tableau de bord sait calculer (`components/erp/tableau-bord.tsx`). */
export const IDS_DES_TUILES = [
  "a-encaisser",
  "en-retard",
  "facture-mois",
  "articles",
  "devis-en-attente",
  "commandes-a-livrer",
  "fabrications-en-cours",
  "vehicules-sur-parc",
  "attente-accord",
  "a-restituer",
] as const;
export type TuileId = (typeof IDS_DES_TUILES)[number];

/** Les mots d'un écran, quand ceux de l'ERP ne sont pas ceux du métier. */
export interface MotsDEcran {
  libelle: string;
  libelleSingulier: string;
  nouveauLibelle: string;
  description: string;
  vide: { titre: string; description: string };
  /** Le nom de la colonne qui désigne cet écran dans les lignes d'un devis ou d'une facture. */
  dansUneLigne: string;
  /** Les champs de son formulaire dont le libellé ou l'aide nomme l'ancien mot. */
  champs?: Readonly<Record<string, { libelle?: string; aide?: string }>>;
}

export interface Metier {
  id: MetierId;
  libelle: string;
  /** Qui s'y reconnaît, en quelques mots. */
  exemples: string;
  icone: LucideIcon;
  /** Le dégradé de sa tuile. Écrit en entier : Tailwind ne produit que les classes qu'il lit. */
  degrade: string;
  /**
   * Les écrans de l'ERP que ce métier affiche, par leur adresse (`slug`).
   * `null` : tous, y compris ceux qui seront ajoutés demain.
   */
  ecrans: readonly string[] | null;
  /** Les quatre chiffres de son tableau de bord, dans l'ordre. */
  tuiles: readonly [TuileId, TuileId, TuileId, TuileId];
  /** Les mots du métier, par adresse d'écran. */
  mots?: Readonly<Record<string, MotsDEcran>>;
  /**
   * Le nom d'un pôle du menu, quand celui de l'ERP ne dit plus ce qu'il
   * contient : un cabinet n'a pas de « Logistique & Stock », il a un catalogue
   * de prestations.
   */
  poles?: Readonly<Record<string, string>>;
  /**
   * Les valeurs de DÉPART d'un formulaire, par adresse d'écran puis par champ,
   * quand celles de l'ERP ne conviennent pas au métier. Elles valent aussi
   * pour un article créé à la volée depuis une ligne, et pour l'assistant —
   * qui écrit comme l'écran.
   *
   * ⚠️  Une valeur de départ, pas une règle : la case reste à l'écran, et la
   *     personne la décoche pour une prestation.
   */
  departs?: Readonly<Record<string, Readonly<Record<string, string | number>>>>;
  /** Pour un métier qui fabrique : ce qu'il suit, et ses documents. */
  industrie?: ProfilIndustriel;
  /**
   * Pour un métier qui ne fabrique pas : les documents qu'on joint le plus,
   * proposés en premier (`lib/erp/documents.ts`). Un métier industriel les dit
   * dans `industrie.documents`.
   */
  documents?: readonly string[];
}

// ── Les familles d'écrans, pour composer sans se répéter ──────────────────

/** Vendre, acheter, encaisser, tenir ses comptes : le socle de tout métier. */
const VENTE_ET_COMPTES = ["clients", "fournisseurs", "devis", "factures-vente", "factures-achat", "paiements", "ecritures", "plan-comptable"] as const;
/** Les bons de commande, côté client et côté fournisseur. */
const COMMANDES = ["commandes", "commandes-fournisseur"] as const;
const STOCK = ["mouvements-stock", "bons-livraison", "receptions", "entrepots"] as const;
/** Comment une pièce se fait (postes, opérations, gammes), de quoi (nomenclatures), et où elle en est. */
const FABRICATION = ["postes-travail", "operations", "gammes", "nomenclatures", "ordres-fabrication", "fiches-travail"] as const;

/**
 * Qui tient un stock crée des articles STOCKÉS.
 *
 * ⚠️  Ce n'est pas un confort. Mesuré sur ERPNext : un article ne change plus
 *     de nature après son premier mouvement, et seul un article stocké entre
 *     en stock à la fin d'une fabrication. L'ERP, lui, propose une prestation
 *     par défaut — ce qu'une entreprise de services facture. Un atelier qui
 *     laisse la case telle quelle crée des pièces qu'il ne pourra pas produire.
 */
const ARTICLES_STOCKES = { articles: { is_stock_item: 1 } } as const;

/** Sans stock ni livraison, ce qui reste du pôle « Logistique & Stock » est un catalogue. */
const SANS_STOCK = { logistique: "Catalogue" } as const;

const PRESTATIONS: MotsDEcran = {
  libelle: "Prestations",
  libelleSingulier: "prestation",
  nouveauLibelle: "Nouvelle prestation",
  description: "Ce que vous facturez : missions, forfaits, journées.",
  vide: {
    titre: "Aucune prestation",
    description: "Créez vos prestations : elles alimenteront vos devis et vos factures.",
  },
  dansUneLigne: "Prestation",
  champs: {
    item_code: { libelle: "Code", aide: "Votre référence interne. Elle identifie la prestation partout." },
    is_stock_item: { libelle: "Bien stocké", aide: "À cocher seulement pour un bien que vous gardez en stock." },
  },
};

/** Tout ce dont une entreprise qui fabrique se sert. */
const INDUSTRIE = [...VENTE_ET_COMPTES, ...COMMANDES, "articles", ...STOCK, ...FABRICATION] as const;
const TUILES_INDUSTRIE = ["a-encaisser", "en-retard", "fabrications-en-cours", "devis-en-attente"] as const;

const RECETTES: MotsDEcran = {
  libelle: "Recettes",
  libelleSingulier: "recette",
  nouveauLibelle: "Nouvelle recette",
  description: "Les ingrédients et les quantités de ce que vous produisez.",
  vide: {
    titre: "Aucune recette",
    description: "Décrivez vos recettes : ingrédients, quantités, rendement. Elles serviront à lancer vos productions et à calculer vos achats.",
  },
  dansUneLigne: "Recette",
  champs: {
    item: { libelle: "Produit fabriqué" },
    quantity: { libelle: "Quantité produite", aide: "La recette décrit les ingrédients pour CETTE quantité (un lot de 100 kg, une cuve de 500 L…)." },
  },
};

const MACHINES: MotsDEcran = {
  libelle: "Presses & machines",
  libelleSingulier: "machine",
  nouveauLibelle: "Nouvelle machine",
  description: "Vos presses, extrudeuses et postes, et ce que coûte une heure sur chacun.",
  vide: {
    titre: "Aucune machine",
    description: "Décrivez vos presses et vos postes avec leur coût à l'heure : c'est ce qui chiffre le temps de cycle d'une pièce.",
  },
  dansUneLigne: "Machine",
};

export const METIERS: readonly Metier[] = [
  {
    id: "usinage",
    libelle: "Usinage & mécanique",
    exemples: "Tournage, fraisage, décolletage, rectification, outillage",
    icone: IconeUsinage,
    degrade: "bg-gradient-to-br from-sky-500 to-indigo-600",
    ecrans: INDUSTRIE,
    tuiles: TUILES_INDUSTRIE,
    departs: ARTICLES_STOCKES,
    industrie: {
      production: "Pièces sur plan, en petites et moyennes séries, à la commande.",
      reglage: true,
      sousTraitance: true,
      suivi: "aucun",
      peremption: false,
      documents: ["plan", "programme", "certificat-matiere", "pv-controle", "photo"],
      modeles: ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot"],
    },
  },
  {
    id: "chaudronnerie",
    libelle: "Chaudronnerie & métallerie",
    exemples: "Charpente métallique, serrurerie, tôlerie, soudure, cuves",
    icone: IconeChaudronnerie,
    degrade: "bg-gradient-to-br from-orange-500 to-red-600",
    ecrans: INDUSTRIE,
    tuiles: TUILES_INDUSTRIE,
    departs: ARTICLES_STOCKES,
    industrie: {
      production: "Ouvrages à l'affaire, souvent uniques, sur plan du client.",
      reglage: true,
      sousTraitance: true,
      suivi: "aucun",
      peremption: false,
      documents: ["plan", "certificat-matiere", "qualification-soudure", "pv-controle", "photo"],
      modeles: ["fiche-suiveuse", "pv-controle", "certificat-conformite", "document-libre"],
    },
  },
  {
    id: "serie",
    libelle: "Assemblage & série",
    exemples: "Machines, équipements, électronique, montage, fabrication en série",
    icone: IconeSerie,
    degrade: "bg-gradient-to-br from-violet-500 to-indigo-600",
    ecrans: INDUSTRIE,
    tuiles: TUILES_INDUSTRIE,
    departs: ARTICLES_STOCKES,
    industrie: {
      production: "Produits assemblés à partir de sous-ensembles, suivis par numéro de série.",
      reglage: true,
      sousTraitance: true,
      suivi: "serie",
      peremption: false,
      documents: ["plan", "notice", "pv-controle", "photo"],
      modeles: ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot"],
    },
  },
  {
    id: "plasturgie",
    libelle: "Plasturgie & composites",
    exemples: "Injection, extrusion, thermoformage, moulage composite",
    icone: IconePlasturgie,
    degrade: "bg-gradient-to-br from-cyan-500 to-blue-600",
    ecrans: INDUSTRIE,
    tuiles: TUILES_INDUSTRIE,
    departs: ARTICLES_STOCKES,
    mots: { "postes-travail": MACHINES },
    industrie: {
      production: "Pièces moulées en série : changements de moule, temps de cycle, lots de matière.",
      reglage: true,
      sousTraitance: false,
      suivi: "lot",
      peremption: false,
      documents: ["plan", "fiche-technique", "pv-controle", "photo"],
      modeles: ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot"],
    },
  },
  {
    id: "agroalimentaire",
    libelle: "Agroalimentaire",
    exemples: "Conserverie, boulangerie industrielle, brasserie, laiterie, traiteur",
    icone: IconeAgroalimentaire,
    degrade: "bg-gradient-to-br from-lime-500 to-emerald-600",
    ecrans: INDUSTRIE,
    tuiles: TUILES_INDUSTRIE,
    // Tout se suit par lot, matières premières comprises : c'est ce que le
    // rappel d'un produit exige.
    departs: { articles: { is_stock_item: 1, has_batch_no: 1, create_new_batch: 1 } },
    mots: { nomenclatures: RECETTES },
    industrie: {
      production: "Production par lots, à partir de recettes, avec dates limites et traçabilité amont-aval.",
      reglage: false,
      sousTraitance: false,
      suivi: "lot",
      peremption: true,
      documents: ["fiche-technique", "analyse", "certificat-matiere", "pv-controle", "photo"],
      modeles: ["fiche-suiveuse", "pv-controle", "etiquette-lot", "document-libre"],
    },
  },
  {
    // « il faut aussi que ça soit compatible avec les carrosseries
    // industrielles, prends l'exemple de […] Cornu » (Matthias, 17/10/2026).
    // Cornu (Sées, 29.20Z) : carrosserie industrielle, transformation et
    // réparation de véhicules et de machines agricoles. Une benne, un plateau,
    // un fourgon se FABRIQUENT — à l'affaire, sur le châssis du client, avec
    // la GPAO de la chaudronnerie — puis se PÈSENT, s'homologuent et se livrent.
    // L'atelier répare aussi poids lourds et machines : les dossiers véhicules.
    id: "carrosserie-industrielle",
    libelle: "Carrosserie industrielle",
    exemples: "Bennes, plateaux, fourgons, porte-engins, remorques, matériel agricole",
    icone: IconeCarrosserieIndustrielle,
    degrade: "bg-gradient-to-br from-orange-500 to-slate-700",
    ecrans: INDUSTRIE,
    tuiles: ["a-encaisser", "en-retard", "fabrications-en-cours", "vehicules-sur-parc"],
    departs: ARTICLES_STOCKES,
    industrie: {
      production: "Carrosseries à l'affaire sur châssis : tôlerie, soudure, peinture, montage, puis pesée et homologation.",
      reglage: true,
      sousTraitance: true,
      suivi: "serie",
      peremption: false,
      documents: ["plan", "pv-pesee", "certificat-conformite", "declaration-ce", "photo-avant", "photo-apres", "notice"],
      modeles: ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot", "document-libre"],
    },
  },
  {
    id: "atelier",
    libelle: "Autre atelier",
    exemples: "Menuiserie, imprimerie, textile, réparation, autre fabrication",
    icone: IconeAtelier,
    degrade: "bg-gradient-to-br from-slate-500 to-sky-700",
    ecrans: INDUSTRIE,
    tuiles: TUILES_INDUSTRIE,
    departs: ARTICLES_STOCKES,
    industrie: {
      production: "Fabrication à la commande.",
      reglage: true,
      sousTraitance: true,
      suivi: "aucun",
      peremption: false,
      documents: ["plan", "pv-controle", "photo"],
      modeles: ["fiche-suiveuse", "pv-controle", "certificat-conformite", "etiquette-lot", "document-libre"],
    },
  },
  {
    // « fait un erp qui est compatible pour les carrosserie » (Matthias,
    // 17/10/2026). Le cœur est l'écran des dossiers de réparation
    // (`/erp/carrosserie`) : véhicule, chiffrage par chocs, assurance et
    // expert, photos, documents à signer. Le reste est l'ERP de tout le
    // monde — vendre, acheter les pièces, encaisser — sans fabrication.
    id: "carrosserie",
    libelle: "Carrosserie & réparation auto",
    exemples: "Carrosserie, peinture automobile, tôlerie, réparation après sinistre",
    icone: IconeCarrosserie,
    degrade: "bg-gradient-to-br from-red-500 to-rose-700",
    ecrans: [...VENTE_ET_COMPTES, "commandes-fournisseur", "articles"],
    tuiles: ["a-encaisser", "en-retard", "vehicules-sur-parc", "attente-accord"],
    poles: SANS_STOCK,
    documents: ["photo-avant", "photo-apres", "rapport-expertise", "carte-grise", "constat", "photo"],
    mots: {
      articles: {
        libelle: "Pièces & main-d'œuvre",
        libelleSingulier: "article",
        nouveauLibelle: "Nouvel article",
        description: "Vos pièces, vos taux de main-d'œuvre et vos ingrédients peinture.",
        vide: {
          titre: "Aucun article",
          description: "Les taux de main-d'œuvre se créent seuls au premier chiffrage d'un dossier. Ajoutez ici les pièces que vous revendez souvent.",
        },
        dansUneLigne: "Article",
        champs: {
          is_stock_item: { libelle: "Pièce stockée", aide: "À cocher seulement pour une pièce que vous gardez en stock." },
        },
      },
    },
  },
  {
    id: "batiment",
    libelle: "Bâtiment & travaux",
    exemples: "Maçonnerie, électricité, plomberie, peinture, couverture",
    icone: IconeBatiment,
    degrade: "bg-gradient-to-br from-amber-400 to-orange-500",
    ecrans: [...VENTE_ET_COMPTES, ...COMMANDES, "articles"],
    tuiles: ["a-encaisser", "en-retard", "devis-en-attente", "facture-mois"],
    poles: SANS_STOCK,
    mots: {
      articles: {
        libelle: "Ouvrages & fournitures",
        libelleSingulier: "ouvrage",
        nouveauLibelle: "Nouvel ouvrage",
        description: "Ce que vous chiffrez : ouvrages, fournitures, main-d'œuvre.",
        vide: {
          titre: "Aucun ouvrage",
          description: "Créez vos ouvrages et vos fournitures : ils alimenteront vos devis et vos factures.",
        },
        dansUneLigne: "Ouvrage",
        champs: {
          item_code: { libelle: "Code", aide: "Votre référence interne. Elle identifie l'ouvrage partout." },
          is_stock_item: { libelle: "Fourniture stockée", aide: "À cocher seulement pour une fourniture que vous gardez en stock." },
        },
      },
    },
  },
  {
    id: "negoce",
    libelle: "Négoce & commerce",
    exemples: "Achat-revente, distribution, boutique, grossiste",
    icone: IconeNegoce,
    degrade: "bg-gradient-to-br from-emerald-400 to-teal-600",
    ecrans: [...VENTE_ET_COMPTES, ...COMMANDES, "articles", ...STOCK],
    tuiles: ["a-encaisser", "en-retard", "commandes-a-livrer", "facture-mois"],
    departs: ARTICLES_STOCKES,
  },
  {
    id: "conseil",
    libelle: "Conseil & services",
    exemples: "Cabinet, agence, bureau d'études, informatique, formation",
    icone: IconeConseil,
    degrade: "bg-gradient-to-br from-violet-500 to-purple-600",
    ecrans: [...VENTE_ET_COMPTES, "articles"],
    tuiles: ["a-encaisser", "en-retard", "devis-en-attente", "facture-mois"],
    poles: SANS_STOCK,
    mots: { articles: PRESTATIONS },
  },
  {
    id: "assurance",
    libelle: "Assurance & courtage",
    exemples: "Agent général, courtier, conseil en gestion de patrimoine",
    icone: IconeAssurance,
    degrade: "bg-gradient-to-br from-rose-400 to-pink-600",
    ecrans: [...VENTE_ET_COMPTES, "articles"],
    tuiles: ["a-encaisser", "en-retard", "devis-en-attente", "facture-mois"],
    poles: SANS_STOCK,
    mots: { articles: PRESTATIONS },
  },
  // L'immobilier (23/10/2026, demande de Matthias : « tous les secteurs, genre
  // immobilier ») : une agence vend du conseil et des honoraires, comme un
  // cabinet de courtage — mêmes écrans, mêmes mots. Ni mandats ni gestion
  // locative : sa page le dit (`config/pages-metiers.ts`).
  {
    id: "immobilier",
    libelle: "Immobilier",
    exemples: "Agence immobilière, mandataire, chasseur de biens, diagnostiqueur",
    icone: IconeImmobilier,
    degrade: "bg-gradient-to-br from-teal-500 to-sky-600",
    ecrans: [...VENTE_ET_COMPTES, "articles"],
    tuiles: ["a-encaisser", "en-retard", "devis-en-attente", "facture-mois"],
    poles: SANS_STOCK,
    mots: { articles: PRESTATIONS },
  },
  {
    id: "tout",
    libelle: "Autre activité",
    exemples: "Tout l'ERP, sans rien retirer",
    icone: LayoutGrid,
    degrade: "bg-gradient-to-br from-slate-400 to-slate-600",
    ecrans: null,
    // Les quatre chiffres d'avant les métiers : rien ne change pour qui ne choisit pas.
    tuiles: ["a-encaisser", "en-retard", "facture-mois", "articles"],
  },
];

/** Le métier de celui qui n'a rien choisi : tout l'ERP, comme avant. */
export const METIER_PAR_DEFAUT: MetierId = "tout";

export function estUnMetier(valeur: unknown): valeur is MetierId {
  return typeof valeur === "string" && (IDS_DES_METIERS as readonly string[]).includes(valeur);
}

/** Le métier de ce nom — ou « tout » pour un nom que le catalogue ne connaît pas (ou plus). */
export function metierDe(id: unknown): Metier {
  return METIERS.find((m) => m.id === id) ?? METIERS.find((m) => m.id === METIER_PAR_DEFAUT)!;
}

/** Le profil industriel d'un métier — `null` pour un métier qui ne fabrique pas, ou sans métier choisi. */
export function profilIndustriel(id: unknown): ProfilIndustriel | null {
  if (id === null || id === undefined) return null;
  return metierDe(id).industrie ?? null;
}
