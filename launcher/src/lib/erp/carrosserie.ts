/**
 * La carrosserie : le dossier de réparation d'un véhicule (17/10/2026).
 *
 * « maintenant fait un erp qui est compatible pour les carrosserie met tout les
 * outils indispensable » (Matthias).
 *
 * Un carrossier ne vend pas des articles : il répare un VÉHICULE, pour un
 * client, souvent payé par un ASSUREUR après le passage d'un EXPERT. Le dossier
 * réunit tout cela :
 *
 *   VÉHICULE    immatriculation, VIN, marque, modèle, code peinture, kilométrage ;
 *   CHIFFRAGE   par chocs — pièces (remise, réemploi), heures de tôlerie T1 / T2 /
 *               T3, de peinture et de mécanique au taux de l'atelier, ingrédients
 *               peinture calculés d'après les heures de peinture ;
 *   ASSURANCE   assureur, sinistre, expert, franchise, montant accordé, cession
 *               de créance — et la part de chacun ;
 *   ÉTAPES      réception → expertise → réparation → prêt → restitué.
 *
 * ── Où ça vit : un PROJET chez ERPNext ──────────────────────────────────────
 *
 * Un dossier est un `Project` (client, dates, état, et demain ses tâches et ses
 * temps) qui porte trois champs maison (`config/erp-champs.ts`) : le dossier en
 * JSON, l'immatriculation et l'étape — ces deux-là en clair, pour chercher et
 * compter sans tout relire. Pas de table chez nous : le dossier voyage avec
 * l'ERP du client, dans sa sauvegarde, sous ses droits.
 *
 * ⚠️  Pourquoi pas le doctype `Vehicle` d'ERPNext : c'est la FLOTTE de
 *     l'entreprise (lié à un salarié, pas à un client), réservé au rôle
 *     « Fleet Manager », et il exige kilométrage, carburant et unité. Le
 *     véhicule d'un client vit donc dans ses dossiers ; son historique est la
 *     liste des dossiers de même immatriculation.
 *
 * ⚠️  Le devis et la facture restent des documents ERPNext ORDINAIRES : la TVA,
 *     la numérotation, l'envoi par e-mail, l'encaissement et Factur-X sont ceux
 *     de tout l'ERP. Ce module ne calcule la TVA que pour l'ANNONCER avant de
 *     créer le devis ; c'est ERPNext qui la compte.
 *
 * PUR : ni réseau ni navigateur.
 */

// ════════════════════════════════════════════════════════════════════════════
// LES ÉTAPES
// ════════════════════════════════════════════════════════════════════════════

/**
 * Deux natures de dossier (17/10/2026) :
 *
 *   RÉPARATION    un véhicule arrive abîmé et repart réparé (carrossier
 *                 automobile, et l'atelier de réparation d'un carrossier
 *                 industriel : poids lourds, machines agricoles) ;
 *   FABRICATION   une carrosserie se construit sur un CHÂSSIS — benne,
 *                 plateau, fourgon — puis se pèse, s'homologue et se livre
 *                 (carrosserie industrielle : l'exemple de Cornu, à Sées).
 */
export const NATURES_DE_DOSSIER = ["reparation", "fabrication"] as const;
export type NatureDeDossier = (typeof NATURES_DE_DOSSIER)[number];

export const ETAPES_REPARATION = ["reception", "expertise", "reparation", "pret", "restitue"] as const;
export const ETAPES_FABRICATION = ["commande", "attente-chassis", "fabrication", "controle", "livre"] as const;
/** Toutes les étapes, des deux natures. */
export const ETAPES = [...ETAPES_REPARATION, ...ETAPES_FABRICATION] as const;
export type Etape = (typeof ETAPES)[number];

export function etapesDe(nature: NatureDeDossier): readonly Etape[] {
  return nature === "fabrication" ? ETAPES_FABRICATION : ETAPES_REPARATION;
}

/** Les étapes d'un véhicule présent à l'atelier (un châssis attendu n'y est pas encore). */
export const SUR_PARC: readonly Etape[] = ["reception", "expertise", "reparation", "pret", "fabrication", "controle"];
/** Les étapes où le dossier est clos : le véhicule est reparti. */
export const TERMINEES: readonly Etape[] = ["restitue", "livre"];

export const INFOS_ETAPE: Record<Etape, { libelle: string; phrase: string; degrade: string; pastille: string }> = {
  reception: {
    libelle: "Réception",
    phrase: "Arrivé : photos, état des lieux, chiffrage.",
    degrade: "bg-gradient-to-br from-sky-500 to-blue-600",
    pastille: "bg-sky-500 text-white",
  },
  expertise: {
    libelle: "Expertise",
    phrase: "En attente de l'expert ou de l'accord de l'assureur.",
    degrade: "bg-gradient-to-br from-amber-400 to-orange-500",
    pastille: "bg-amber-500 text-white",
  },
  reparation: {
    libelle: "En réparation",
    phrase: "Tôlerie, préparation, peinture, remontage.",
    degrade: "bg-gradient-to-br from-violet-500 to-purple-600",
    pastille: "bg-violet-500 text-white",
  },
  pret: {
    libelle: "Prêt",
    phrase: "Réparé : à rendre au client.",
    degrade: "bg-gradient-to-br from-emerald-400 to-teal-600",
    pastille: "bg-emerald-500 text-white",
  },
  restitue: {
    libelle: "Restitué",
    phrase: "Rendu au client.",
    degrade: "bg-gradient-to-br from-slate-400 to-slate-600",
    pastille: "bg-slate-500 text-white",
  },
  commande: {
    libelle: "Commande",
    phrase: "Commandé : plan, nomenclature, châssis à recevoir.",
    degrade: "bg-gradient-to-br from-sky-500 to-blue-600",
    pastille: "bg-sky-500 text-white",
  },
  "attente-chassis": {
    libelle: "Attente châssis",
    phrase: "Le châssis n'est pas encore arrivé.",
    degrade: "bg-gradient-to-br from-amber-400 to-orange-500",
    pastille: "bg-amber-500 text-white",
  },
  fabrication: {
    libelle: "En fabrication",
    phrase: "Tôlerie, soudure, peinture, montage.",
    degrade: "bg-gradient-to-br from-violet-500 to-purple-600",
    pastille: "bg-violet-500 text-white",
  },
  controle: {
    libelle: "Contrôle",
    phrase: "Contrôle, pesée et homologation avant livraison.",
    degrade: "bg-gradient-to-br from-emerald-400 to-teal-600",
    pastille: "bg-emerald-500 text-white",
  },
  livre: {
    libelle: "Livré",
    phrase: "Remis au client.",
    degrade: "bg-gradient-to-br from-slate-400 to-slate-600",
    pastille: "bg-slate-500 text-white",
  },
};

export function estUneEtape(v: unknown): v is Etape {
  return typeof v === "string" && (ETAPES as readonly string[]).includes(v);
}

export function estUneNature(v: unknown): v is NatureDeDossier {
  return typeof v === "string" && (NATURES_DE_DOSSIER as readonly string[]).includes(v);
}

/** La nature d'une étape : chaque étape n'appartient qu'à une seule. */
export function natureDeLEtape(etape: Etape): NatureDeDossier {
  return (ETAPES_FABRICATION as readonly string[]).includes(etape) ? "fabrication" : "reparation";
}

/** L'étape qui suit dans SA nature — `null` à la fin. Sans assurance, l'expertise est sautée. */
export function etapeSuivante(etape: Etape, priseEnCharge: boolean): Etape | null {
  const liste = etapesDe(natureDeLEtape(etape));
  const i = liste.indexOf(etape);
  if (i === -1 || i === liste.length - 1) return null;
  const suivante = liste[i + 1];
  return suivante === "expertise" && !priseEnCharge ? "reparation" : suivante;
}

/** L'état du projet ERPNext qui va avec l'étape : un dossier rendu ou livré est terminé. */
export function etatDuProjet(etape: Etape): "Open" | "Completed" {
  return TERMINEES.includes(etape) ? "Completed" : "Open";
}

// ════════════════════════════════════════════════════════════════════════════
// LE DOSSIER
// ════════════════════════════════════════════════════════════════════════════

/** Ce qu'est le véhicule : il dit les compteurs et les mots de l'écran. */
export const GENRES = ["vl", "vul", "pl", "agricole", "engin"] as const;
export type Genre = (typeof GENRES)[number];
export const LIBELLES_GENRE: Record<Genre, string> = {
  vl: "Voiture",
  vul: "Utilitaire léger",
  pl: "Poids lourd",
  agricole: "Machine agricole",
  engin: "Engin, matériel",
};
/** Les genres dont on suit un compteur d'HEURES (heures moteur), en plus ou à la place des kilomètres. */
export const GENRES_A_HEURES: readonly Genre[] = ["agricole", "engin"];

export interface Vehicule {
  genre: Genre;
  immatriculation: string;
  /** N° de série du châssis (VIN, case E de la carte grise) — ou de la machine. */
  vin: string;
  marque: string;
  modele: string;
  couleur: string;
  codePeinture: string;
  energie: string;
  /** Première mise en circulation, `AAAA-MM-JJ` ou vide. */
  miseEnCirculation: string;
  kilometrage: number | null;
  /** Compteur d'heures moteur (machine agricole, engin). */
  heures: number | null;
  /** Poids total autorisé en charge, en kg (case F.2 de la carte grise). */
  ptac: number | null;
}

export interface Assurance {
  /** Un assureur paie tout ou partie : il y a expertise, franchise, cession. */
  priseEnCharge: boolean;
  assureur: string;
  contrat: string;
  sinistre: string;
  dateSinistre: string;
  expert: string;
  dateExpertise: string;
  /** La franchise du contrat, à la charge du client. */
  franchise: number | null;
  /** Le montant TTC retenu par l'expert ; `null` tant que l'accord n'est pas venu. */
  montantAccorde: number | null;
  accordLe: string;
  /** Le client cède sa créance sur l'assureur : l'assureur paie l'atelier directement. */
  cession: boolean;
}

export interface LignePiece {
  id: string;
  reference: string;
  libelle: string;
  quantite: number;
  /** Prix unitaire HT, avant remise. */
  prix: number;
  /** Remise en %, de 0 à 100. */
  remise: number;
  /** Pièce de réemploi (économie circulaire), proposée au client. */
  reemploi: boolean;
}

/** Les cinq natures d'heures d'un chiffrage de carrosserie. */
export const NATURES = ["t1", "t2", "t3", "peinture", "mecanique"] as const;
export type Nature = (typeof NATURES)[number];
export type Heures = Record<Nature, number>;

export interface Choc {
  id: string;
  zone: string;
  pieces: LignePiece[];
  heures: Heures;
}

export interface Restitution {
  le: string;
  kilometrage: number | null;
  heures: number | null;
  reserves: string;
}

/** Comment la carrosserie fabriquée est homologuée. */
export const HOMOLOGATIONS = ["", "type", "rti", "sans"] as const;
export type Homologation = (typeof HOMOLOGATIONS)[number];
export const LIBELLES_HOMOLOGATION: Record<Homologation, string> = {
  "": "À préciser",
  type: "Réception par type (modèle déjà homologué)",
  rti: "Réception à titre isolé (RTI)",
  sans: "Sans homologation (équipement amovible, matériel)",
};

/**
 * Le contrôle avant livraison d'une carrosserie fabriquée : ce qu'un chef
 * d'atelier vérifie avant de rendre les clés. Une liste fixe, cochée point
 * par point — la livraison ne se propose que quand tout est coché.
 */
export const CONTROLES_AVANT_LIVRAISON = [
  { id: "fixations", libelle: "Fixations au châssis et soudures" },
  { id: "hydraulique", libelle: "Hydraulique : fuites, vérins, fins de course" },
  { id: "securites", libelle: "Sécurités : béquilles, verrouillages, arrêts d'urgence" },
  { id: "eclairage", libelle: "Éclairage, signalisation, bandes réfléchissantes" },
  { id: "essai", libelle: "Essai de fonctionnement en charge" },
  { id: "finitions", libelle: "Peinture et finitions" },
  { id: "plaques", libelle: "Plaque de tare et plaque du carrossier posées" },
  { id: "documents", libelle: "Notice et déclaration CE prêtes" },
] as const;
export type Controle = (typeof CONTROLES_AVANT_LIVRAISON)[number]["id"];

export interface Fabrication {
  /** Ce qui est construit : « Benne TP 3 côtés acier 14 m³ ». */
  designation: string;
  /** Le numéro de série de la carrosserie (plaque du carrossier, déclaration CE). */
  numeroSerie: string;
  /** La commande client chez ERPNext (`Sales Order`). */
  commande: string;
  /** L'ordre de fabrication chez ERPNext (`Work Order`). */
  ordre: string;
  /** Qui fournit le châssis : le client (il le fait livrer) ou l'atelier (il l'achète). */
  chassisFourniPar: "client" | "atelier";
  chassisAttenduLe: string;
  chassisArriveLe: string;
  /** Tare pesée du véhicule carrossé, en kg. */
  tare: number | null;
  peseLe: string;
  homologation: Homologation;
  /** N° du procès-verbal de réception, ou de la réception par type. */
  referenceHomologation: string;
  homologueLe: string;
  controles: Partial<Record<Controle, boolean>>;
}

export interface DossierCarrosserie {
  nature: NatureDeDossier;
  etape: Etape;
  vehicule: Vehicule;
  assurance: Assurance;
  chocs: Choc[];
  /** Le jour où le dossier s'ouvre : arrivée du véhicule, ou commande de la carrosserie. */
  recuLe: string;
  /** Restitution (réparation) ou livraison (fabrication) promise au client. */
  restitutionPrevue: string;
  restitution: Restitution | null;
  fabrication: Fabrication;
  /** Le devis ERPNext créé depuis le chiffrage. */
  devis: string;
  /** La facture ERPNext créée depuis le devis (ou la commande). */
  facture: string;
  /** Le véhicule de prêt confié, en clair (« Clio AB-123-CD »). */
  vehiculeDePret: string;
  notes: string;
  historique: { etape: Etape; le: string }[];
}

/** Les zones d'un véhicule, dans l'ordre où un expert les parcourt — puis celles d'un utilitaire ou d'un engin. */
export const ZONES = [
  "Avant",
  "Avant gauche",
  "Avant droit",
  "Côté gauche",
  "Côté droit",
  "Arrière gauche",
  "Arrière droit",
  "Arrière",
  "Toit",
  "Vitrage",
  "Intérieur",
  "Mécanique",
  "Cabine",
  "Châssis",
  "Benne / caisse",
  "Hydraulique",
  "Attelage",
] as const;

export const ENERGIES = ["Essence", "Diesel", "Hybride", "Électrique", "GPL", "GNV", "Autre"] as const;

export const JOURNAL_MAX = 50;
export const CHOCS_MAX = 20;
export const PIECES_MAX = 60;

export function heuresVides(): Heures {
  return { t1: 0, t2: 0, t3: 0, peinture: 0, mecanique: 0 };
}

export function vehiculeVide(genre: Genre = "vl"): Vehicule {
  return { genre, immatriculation: "", vin: "", marque: "", modele: "", couleur: "", codePeinture: "", energie: "", miseEnCirculation: "", kilometrage: null, heures: null, ptac: null };
}

export function assuranceVide(): Assurance {
  return {
    priseEnCharge: false,
    assureur: "",
    contrat: "",
    sinistre: "",
    dateSinistre: "",
    expert: "",
    dateExpertise: "",
    franchise: null,
    montantAccorde: null,
    accordLe: "",
    cession: false,
  };
}

export function fabricationVide(): Fabrication {
  return {
    designation: "",
    numeroSerie: "",
    commande: "",
    ordre: "",
    chassisFourniPar: "client",
    chassisAttenduLe: "",
    chassisArriveLe: "",
    tare: null,
    peseLe: "",
    homologation: "",
    referenceHomologation: "",
    homologueLe: "",
    controles: {},
  };
}

export function dossierVide(recuLe: string, nature: NatureDeDossier = "reparation"): DossierCarrosserie {
  const etape = etapesDe(nature)[0];
  return {
    nature,
    etape,
    vehicule: vehiculeVide(nature === "fabrication" ? "pl" : "vl"),
    assurance: assuranceVide(),
    chocs: [],
    recuLe,
    restitutionPrevue: "",
    restitution: null,
    fabrication: fabricationVide(),
    devis: "",
    facture: "",
    vehiculeDePret: "",
    notes: "",
    historique: [{ etape, le: recuLe }],
  };
}

let compteur = 0;
/** Un identifiant de ligne, unique dans la page. */
export function nouvelId(): string {
  compteur += 1;
  return `${Date.now().toString(36)}${compteur.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function chocVide(zone = "Avant"): Choc {
  return { id: nouvelId(), zone, pieces: [], heures: heuresVides() };
}

export function pieceVide(): LignePiece {
  return { id: nouvelId(), reference: "", libelle: "", quantite: 1, prix: 0, remise: 0, reemploi: false };
}

// ── Lecture prudente : le JSON vient d'un champ que n'importe qui peut éditer chez Frappe ──

function texte(v: unknown, max = 200): string {
  return typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "";
}

function date(v: unknown): string {
  const t = texte(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
}

/** Un nombre positif ou nul, arrondi au centième ; `defaut` pour tout le reste. */
function positif(v: unknown, defaut: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : defaut;
}

function positifOuRien(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = positif(v, -1);
  return n < 0 ? null : n;
}

function objet(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function lireHeures(v: unknown): Heures {
  const o = objet(v);
  const h = heuresVides();
  for (const n of NATURES) h[n] = Math.min(positif(o[n], 0), 999);
  return h;
}

function lirePiece(v: unknown): LignePiece {
  const o = objet(v);
  return {
    id: texte(o.id, 40) || nouvelId(),
    reference: texte(o.reference, 60),
    libelle: texte(o.libelle, 140),
    quantite: Math.min(positif(o.quantite, 1), 9999),
    prix: positif(o.prix, 0),
    remise: Math.min(positif(o.remise, 0), 100),
    reemploi: o.reemploi === true,
  };
}

function lireFabrication(v: unknown): Fabrication {
  const o = objet(v);
  const c = objet(o.controles);
  const controles: Partial<Record<Controle, boolean>> = {};
  for (const { id } of CONTROLES_AVANT_LIVRAISON) if (c[id] === true) controles[id] = true;
  return {
    designation: texte(o.designation, 140),
    numeroSerie: texte(o.numeroSerie, 60),
    commande: texte(o.commande, 140),
    ordre: texte(o.ordre, 140),
    chassisFourniPar: o.chassisFourniPar === "atelier" ? "atelier" : "client",
    chassisAttenduLe: date(o.chassisAttenduLe),
    chassisArriveLe: date(o.chassisArriveLe),
    tare: positifOuRien(o.tare),
    peseLe: date(o.peseLe),
    homologation: (HOMOLOGATIONS as readonly unknown[]).includes(o.homologation) ? (o.homologation as Homologation) : "",
    referenceHomologation: texte(o.referenceHomologation, 80),
    homologueLe: date(o.homologueLe),
    controles,
  };
}

export function lireDossier(valeur: unknown, recuLeParDefaut = ""): DossierCarrosserie {
  let brut: unknown = valeur;
  if (typeof valeur === "string") {
    try {
      brut = JSON.parse(valeur);
    } catch {
      brut = null;
    }
  }
  const o = objet(brut);
  const v = objet(o.vehicule);
  const a = objet(o.assurance);
  const r = o.restitution && typeof o.restitution === "object" ? objet(o.restitution) : null;
  const recuLe = date(o.recuLe) || recuLeParDefaut;
  // Un dossier d'avant les natures est une réparation.
  const nature: NatureDeDossier = estUneNature(o.nature) ? o.nature : "reparation";
  const etapes = etapesDe(nature);
  // Une étape d'une autre nature ne s'accepte pas : le dossier reprend à la première de la sienne.
  const etape = estUneEtape(o.etape) && etapes.includes(o.etape) ? o.etape : etapes[0];
  const historique = Array.isArray(o.historique)
    ? o.historique
        .map(objet)
        .filter((h) => estUneEtape(h.etape))
        .map((h) => ({ etape: h.etape as Etape, le: date(h.le) }))
        .slice(-JOURNAL_MAX)
    : [];
  return {
    nature,
    etape,
    vehicule: {
      genre: (GENRES as readonly unknown[]).includes(v.genre) ? (v.genre as Genre) : "vl",
      immatriculation: normaliserImmatriculation(texte(v.immatriculation, 20)),
      vin: texte(v.vin, 17).toUpperCase(),
      marque: texte(v.marque, 60),
      modele: texte(v.modele, 80),
      couleur: texte(v.couleur, 60),
      codePeinture: texte(v.codePeinture, 30),
      energie: texte(v.energie, 30),
      miseEnCirculation: date(v.miseEnCirculation),
      kilometrage: positifOuRien(v.kilometrage),
      heures: positifOuRien(v.heures),
      ptac: positifOuRien(v.ptac),
    },
    assurance: {
      priseEnCharge: a.priseEnCharge === true,
      assureur: texte(a.assureur, 140),
      contrat: texte(a.contrat, 60),
      sinistre: texte(a.sinistre, 60),
      dateSinistre: date(a.dateSinistre),
      expert: texte(a.expert, 140),
      dateExpertise: date(a.dateExpertise),
      franchise: positifOuRien(a.franchise),
      montantAccorde: positifOuRien(a.montantAccorde),
      accordLe: date(a.accordLe),
      cession: a.cession === true,
    },
    chocs: Array.isArray(o.chocs)
      ? o.chocs.slice(0, CHOCS_MAX).map((c) => {
          const co = objet(c);
          return {
            id: texte(co.id, 40) || nouvelId(),
            zone: texte(co.zone, 40) || "Avant",
            pieces: Array.isArray(co.pieces) ? co.pieces.slice(0, PIECES_MAX).map(lirePiece) : [],
            heures: lireHeures(co.heures),
          };
        })
      : [],
    recuLe,
    restitutionPrevue: date(o.restitutionPrevue),
    restitution: r ? { le: date(r.le), kilometrage: positifOuRien(r.kilometrage), heures: positifOuRien(r.heures), reserves: texte(r.reserves, 2000) } : null,
    fabrication: lireFabrication(o.fabrication),
    devis: texte(o.devis, 140),
    facture: texte(o.facture, 140),
    vehiculeDePret: texte(o.vehiculeDePret, 140),
    notes: texte(o.notes, 4000),
    historique: historique.length > 0 ? historique : [{ etape, le: recuLe }],
  };
}

export function ecrireDossier(d: DossierCarrosserie): string {
  return JSON.stringify({ ...d, historique: d.historique.slice(-JOURNAL_MAX) });
}

/**
 * Le dossier passé à une autre étape, avec la date dans son journal. Rendu ou
 * livré : la date de restitution se pose ; un châssis qui passe en fabrication
 * est arrivé — sa date se pose aussi, si personne ne l'a notée.
 */
export function changerEtape(d: DossierCarrosserie, etape: Etape, le: string): DossierCarrosserie {
  if (d.etape === etape) return d;
  const r = d.restitution;
  return {
    ...d,
    etape,
    restitution: TERMINEES.includes(etape) ? { le: r?.le || le, kilometrage: r?.kilometrage ?? null, heures: r?.heures ?? null, reserves: r?.reserves ?? "" } : r,
    fabrication: etape === "fabrication" && !d.fabrication.chassisArriveLe ? { ...d.fabrication, chassisArriveLe: le } : d.fabrication,
    historique: [...d.historique, { etape, le }].slice(-JOURNAL_MAX),
  };
}

// ════════════════════════════════════════════════════════════════════════════
// LA FABRICATION SUR CHÂSSIS
// ════════════════════════════════════════════════════════════════════════════

/** La charge utile : PTAC moins la tare pesée — `null` tant qu'il manque l'un des deux. */
export function chargeUtile(ptac: number | null, tare: number | null): number | null {
  if (ptac === null || tare === null || ptac <= 0 || tare <= 0) return null;
  return Math.round(ptac - tare);
}

/** Les points du contrôle avant livraison qui restent à cocher. */
export function controlesRestants(f: Fabrication): string[] {
  return CONTROLES_AVANT_LIVRAISON.filter((c) => f.controles[c.id] !== true).map((c) => c.libelle);
}

/** Le châssis était promis pour une date passée, et n'est pas arrivé. */
export function chassisEnRetard(d: DossierCarrosserie, aujourdhui: string): boolean {
  return (
    d.nature === "fabrication" &&
    (d.etape === "commande" || d.etape === "attente-chassis") &&
    !d.fabrication.chassisArriveLe &&
    d.fabrication.chassisAttenduLe !== "" &&
    d.fabrication.chassisAttenduLe < aujourdhui
  );
}

/** Le n° de série proposé pour une carrosserie : préfixe, année, rang (« CI-2026-0007 »). */
export function numeroDeSerieSuivant(existants: readonly string[], annee: string, prefixe = "CI"): string {
  const motif = new RegExp(`^${prefixe}-${annee}-(\\d+)$`);
  const max = existants.reduce((m, n) => {
    const x = motif.exec(n.trim());
    return x ? Math.max(m, Number(x[1])) : m;
  }, 0);
  return `${prefixe}-${annee}-${String(max + 1).padStart(4, "0")}`;
}

// ════════════════════════════════════════════════════════════════════════════
// LE VÉHICULE
// ════════════════════════════════════════════════════════════════════════════

/**
 * L'immatriculation écrite comme sur la plaque : « ab123cd » → « AB-123-CD »
 * (système SIV, depuis 2009). Une ancienne plaque (FNI, « 1234 AB 75 ») ou une
 * plaque étrangère est seulement mise en majuscules : rien n'est refusé.
 */
export function normaliserImmatriculation(brute: string): string {
  const t = brute.toUpperCase().replace(/[^A-Z0-9 -]/g, "").trim();
  const compacte = t.replace(/[ -]/g, "");
  const siv = /^([A-Z]{2})(\d{3})([A-Z]{2})$/.exec(compacte);
  if (siv) return `${siv[1]}-${siv[2]}-${siv[3]}`;
  return t.replace(/\s+/g, " ");
}

/** « siv », « fni », ou `null` pour une forme inconnue (plaque étrangère, faute de frappe). */
export function formeDImmatriculation(immat: string): "siv" | "fni" | null {
  const compacte = immat.toUpperCase().replace(/[ -]/g, "");
  if (/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(compacte)) return "siv";
  if (/^\d{1,4}[A-Z]{1,3}(\d{2}|2A|2B|97\d)$/.test(compacte)) return "fni";
  return null;
}

/**
 * Un VIN (numéro de série, case E de la carte grise) : 17 caractères, sans I,
 * O ni Q — on les confond avec 1 et 0. Vide = non renseigné, accepté.
 */
export function vinValide(vin: string): boolean {
  return vin === "" || /^[A-HJ-NPR-Z0-9]{17}$/.test(vin.toUpperCase());
}

/** Ce qui désigne le véhicule en une ligne : « Peugeot 208 · AB-123-CD ». */
export function nomDuVehicule(v: Vehicule): string {
  const modele = [v.marque, v.modele].filter((x) => x.trim()).join(" ");
  return [modele, v.immatriculation].filter((x) => x.trim()).join(" · ") || "Véhicule";
}

// ════════════════════════════════════════════════════════════════════════════
// LES TAUX DE L'ATELIER
// ════════════════════════════════════════════════════════════════════════════

export interface Taux {
  /** Taux horaires HT par nature d'heures. */
  heures: Record<Nature, number>;
  /** Ingrédients peinture : € HT par heure de peinture. */
  ingredients: number;
  /** Le taux de TVA annoncé avant de créer le devis (ERPNext applique le sien). */
  tva: number;
  /** Faux tant que le Dirigeant ne les a pas enregistrés : l'écran le dit. */
  regles: boolean;
}

export const LIBELLES_NATURE: Record<Nature, { libelle: string; aide: string }> = {
  t1: { libelle: "Tôlerie T1", aide: "Dépose, repose, travaux simples." },
  t2: { libelle: "Tôlerie T2", aide: "Redressage, remplacement d'éléments soudés." },
  t3: { libelle: "Tôlerie T3", aide: "Structure, passage au marbre." },
  peinture: { libelle: "Peinture", aide: "Préparation et mise en peinture." },
  mecanique: { libelle: "Mécanique", aide: "Mécanique, électricité, géométrie." },
};

/**
 * Des taux DE DÉPART, à régler : ils servent à ne pas montrer un écran vide,
 * jamais à chiffrer en silence — tant que `regles` est faux, l'écran demande
 * au Dirigeant de les confirmer.
 */
export const TAUX_DE_DEPART: Taux = {
  heures: { t1: 55, t2: 60, t3: 65, peinture: 65, mecanique: 60 },
  ingredients: 30,
  tva: 20,
  regles: false,
};

export function lireTaux(valeur: unknown): Taux {
  let brut: unknown = valeur;
  if (typeof valeur === "string") {
    try {
      brut = JSON.parse(valeur);
    } catch {
      brut = null;
    }
  }
  const o = objet(brut);
  if (Object.keys(o).length === 0) return { ...TAUX_DE_DEPART, heures: { ...TAUX_DE_DEPART.heures } };
  const h = objet(o.heures);
  const heures = { ...TAUX_DE_DEPART.heures };
  for (const n of NATURES) heures[n] = Math.min(positif(h[n], TAUX_DE_DEPART.heures[n]), 9999);
  return {
    heures,
    ingredients: Math.min(positif(o.ingredients, TAUX_DE_DEPART.ingredients), 9999),
    tva: Math.min(positif(o.tva, TAUX_DE_DEPART.tva), 100),
    regles: o.regles === true,
  };
}

export function ecrireTaux(t: Taux): string {
  return JSON.stringify({ ...t, regles: true });
}

// ════════════════════════════════════════════════════════════════════════════
// LE CHIFFRAGE
// ════════════════════════════════════════════════════════════════════════════

/** Arrondi au centime, comme ERPNext arrondit chaque ligne. */
export function arrondi(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function montantPiece(p: LignePiece): number {
  return arrondi(p.quantite * arrondi(p.prix * (1 - p.remise / 100)));
}

export interface Chiffrage {
  pieces: number;
  /** Heures et montant par nature, tous chocs confondus. */
  mainDOeuvre: Record<Nature, { heures: number; montant: number }>;
  ingredients: { heures: number; montant: number };
  heures: number;
  totalHT: number;
  /** Annoncée seulement : ERPNext calcule la sienne sur le devis. */
  tva: number;
  totalTTC: number;
}

export function heuresDuChoc(c: Choc): number {
  return NATURES.reduce((s, n) => s + c.heures[n], 0);
}

export function chiffrer(chocs: readonly Choc[], taux: Taux): Chiffrage {
  const mainDOeuvre = Object.fromEntries(NATURES.map((n) => [n, { heures: 0, montant: 0 }])) as Chiffrage["mainDOeuvre"];
  let pieces = 0;
  for (const c of chocs) {
    for (const p of c.pieces) pieces = arrondi(pieces + montantPiece(p));
    for (const n of NATURES) {
      if (c.heures[n] <= 0) continue;
      mainDOeuvre[n].heures = arrondi(mainDOeuvre[n].heures + c.heures[n]);
      mainDOeuvre[n].montant = arrondi(mainDOeuvre[n].montant + arrondi(c.heures[n] * taux.heures[n]));
    }
  }
  const heuresPeinture = mainDOeuvre.peinture.heures;
  const ingredients = { heures: heuresPeinture, montant: arrondi(heuresPeinture * taux.ingredients) };
  const totalHT = arrondi(pieces + NATURES.reduce((s, n) => s + mainDOeuvre[n].montant, 0) + ingredients.montant);
  const tva = arrondi((totalHT * taux.tva) / 100);
  return {
    pieces,
    mainDOeuvre,
    ingredients,
    heures: arrondi(NATURES.reduce((s, n) => s + mainDOeuvre[n].heures, 0)),
    totalHT,
    tva,
    totalTTC: arrondi(totalHT + tva),
  };
}

/** Les articles que le devis utilise. Créés au premier chiffrage, s'ils manquent. */
export const ARTICLES_CARROSSERIE: Readonly<Record<Nature | "ingredients" | "piece", { code: string; nom: string }>> = {
  t1: { code: "MO-TOLERIE-T1", nom: "Main-d'œuvre tôlerie T1" },
  t2: { code: "MO-TOLERIE-T2", nom: "Main-d'œuvre tôlerie T2" },
  t3: { code: "MO-TOLERIE-T3", nom: "Main-d'œuvre tôlerie T3" },
  peinture: { code: "MO-PEINTURE", nom: "Main-d'œuvre peinture" },
  mecanique: { code: "MO-MECANIQUE", nom: "Main-d'œuvre mécanique" },
  ingredients: { code: "INGREDIENTS-PEINTURE", nom: "Ingrédients peinture" },
  piece: { code: "PIECE-CARROSSERIE", nom: "Pièce" },
};

/** Une ligne de devis ERPNext : le prix va dans `price_list_rate` (voir `lignesArticles`, `config/erp.ts`). */
export interface LigneDeDevis {
  item_code: string;
  item_name: string;
  description: string;
  qty: number;
  price_list_rate: number;
  rate: number;
  discount_percentage: number;
  uom: string;
}

function ligne(code: string, nom: string, description: string, qty: number, prix: number, remise = 0): LigneDeDevis {
  return {
    item_code: code,
    item_name: nom.slice(0, 140),
    description,
    qty,
    price_list_rate: prix,
    // ERPNext dérive `rate` de la remise ; posé aussi pour qu'une ligne sans remise ne parte pas à 0.
    rate: arrondi(prix * (1 - remise / 100)),
    discount_percentage: remise,
    uom: "Unit",
  };
}

/**
 * Les lignes du devis, choc par choc : ses pièces, puis ses heures par nature.
 * Les ingrédients peinture ferment le devis, en une ligne.
 *
 * ⚠️  Les lignes vides (quantité ou heures nulles, pièce sans libellé ni prix)
 *     ne partent pas : ERPNext les refuserait, ou les facturerait à 0.
 */
export function lignesDuDevis(chocs: readonly Choc[], taux: Taux): LigneDeDevis[] {
  const lignes: LigneDeDevis[] = [];
  for (const c of chocs) {
    for (const p of c.pieces) {
      if (p.quantite <= 0 || (!p.libelle.trim() && p.prix <= 0)) continue;
      const nom = p.libelle.trim() || p.reference.trim() || ARTICLES_CARROSSERIE.piece.nom;
      const precisions = [c.zone, p.reference.trim() ? `réf. ${p.reference.trim()}` : "", p.reemploi ? "pièce de réemploi" : ""].filter(Boolean).join(" · ");
      lignes.push(ligne(ARTICLES_CARROSSERIE.piece.code, nom, `${nom} — ${precisions}`, p.quantite, p.prix, p.remise));
    }
    for (const n of NATURES) {
      if (c.heures[n] <= 0) continue;
      const a = ARTICLES_CARROSSERIE[n];
      lignes.push(ligne(a.code, a.nom, `${a.nom} — ${c.zone}`, c.heures[n], taux.heures[n]));
    }
  }
  const peinture = chocs.reduce((s, c) => s + c.heures.peinture, 0);
  if (peinture > 0 && taux.ingredients > 0) {
    const a = ARTICLES_CARROSSERIE.ingredients;
    lignes.push(ligne(a.code, a.nom, `${a.nom} — ${arrondi(peinture)} h de peinture`, arrondi(peinture), taux.ingredients));
  }
  return lignes;
}

// ════════════════════════════════════════════════════════════════════════════
// QUI PAIE QUOI
// ════════════════════════════════════════════════════════════════════════════

export interface Repartition {
  assureur: number;
  client: number;
  /** La phrase qui explique la part du client. */
  explication: string;
}

/**
 * La part de l'assureur et celle du client, sur le montant TTC des réparations.
 *
 * L'assureur paie ce que l'expert a retenu (ou, avant l'accord, le devis),
 * moins la franchise ; le client paie la franchise et ce que l'expert n'a pas
 * retenu. Sans prise en charge, le client paie tout.
 *
 * ⚠️  Une ESTIMATION affichée pour préparer l'encaissement : le contrat du
 *     client (vétusté, TVA d'un professionnel qui la récupère) peut changer la
 *     part de chacun. Le rapport de l'expert fait foi.
 */
export function repartition(totalTTC: number, a: Assurance): Repartition {
  const ttc = arrondi(Math.max(0, totalTTC));
  if (!a.priseEnCharge) return { assureur: 0, client: ttc, explication: "Sans assurance : le client règle tout." };
  const retenu = a.montantAccorde === null ? ttc : Math.min(a.montantAccorde, ttc);
  const franchise = a.franchise ?? 0;
  const assureur = arrondi(Math.max(0, retenu - franchise));
  const client = arrondi(ttc - assureur);
  const morceaux: string[] = [];
  if (franchise > 0) morceaux.push("la franchise");
  if (a.montantAccorde !== null && a.montantAccorde < ttc) morceaux.push("ce que l'expert n'a pas retenu");
  const explication =
    client <= 0
      ? "L'assureur règle tout."
      : morceaux.length > 0
        ? `Le client règle ${morceaux.join(" et ")}.`
        : "Le client règle le reste.";
  return { assureur, client, explication: a.montantAccorde === null ? `${explication} En attente de l'accord de l'expert.` : explication };
}

// ════════════════════════════════════════════════════════════════════════════
// LE PARC
// ════════════════════════════════════════════════════════════════════════════

export function joursEntreDates(de: string, a: string): number | null {
  if (!date(de) || !date(a)) return null;
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
}

/** Les jours passés à l'atelier : jusqu'à aujourd'hui, ou jusqu'à la restitution. */
export function joursSurParc(d: DossierCarrosserie, aujourdhui: string): number | null {
  // Une fabrication compte depuis l'arrivée du châssis : avant, rien n'est à l'atelier.
  const debut = d.nature === "fabrication" ? d.fabrication.chassisArriveLe : d.recuLe;
  if (!debut) return null;
  const fin = TERMINEES.includes(d.etape) ? d.restitution?.le || aujourdhui : aujourdhui;
  const n = joursEntreDates(debut, fin);
  return n === null ? null : Math.max(0, n);
}

/** Promis pour une date passée, et pas encore rendu — ou châssis promis et pas arrivé. */
export function enRetard(d: DossierCarrosserie, aujourdhui: string): boolean {
  if (chassisEnRetard(d, aujourdhui)) return true;
  return !TERMINEES.includes(d.etape) && d.restitutionPrevue !== "" && d.restitutionPrevue < aujourdhui;
}

/** Ce qui reste à faire, en une phrase : la ligne qui se lit sur la carte du dossier. */
export function prochainGeste(d: DossierCarrosserie): string {
  const f = d.fabrication;
  switch (d.etape) {
    case "reception":
      if (d.chocs.length === 0) return "Chiffrer les dégâts";
      if (!d.devis) return "Créer le devis";
      return d.assurance.priseEnCharge ? "Faire venir l'expert" : "Faire signer l'ordre de réparation";
    case "expertise":
      if (!d.assurance.expert.trim()) return "Noter l'expert et sa date de passage";
      if (d.assurance.montantAccorde === null) return "Attendre l'accord de l'assureur";
      return "Accord reçu : lancer la réparation";
    case "reparation":
      return "Réparer, puis prendre les photos après";
    case "pret":
      return "Prévenir le client et préparer le PV";
    case "restitue":
      return d.facture ? "Dossier terminé" : "Facturer";
    case "commande":
      if (!f.commande) return "Rattacher la commande du client";
      return f.chassisAttenduLe ? "Préparer la fabrication en attendant le châssis" : "Noter la date d'arrivée du châssis";
    case "attente-chassis":
      return f.chassisAttenduLe ? `Châssis attendu le ${f.chassisAttenduLe.split("-").reverse().join("/")}` : "Noter la date d'arrivée du châssis";
    case "fabrication":
      return f.ordre ? "Fabriquer, puis passer au contrôle" : "Rattacher l'ordre de fabrication";
    case "controle": {
      if (controlesRestants(f).length > 0) return `Contrôle : ${controlesRestants(f).length} point(s) à cocher`;
      if (f.tare === null) return "Peser le véhicule carrossé";
      if (f.homologation === "") return "Préciser l'homologation";
      if (f.homologation === "rti" && !f.homologueLe) return "Obtenir la réception à titre isolé";
      return "Prêt : prévenir le client";
    }
    case "livre":
      return d.facture ? "Dossier terminé" : "Facturer";
  }
}

export interface ResumeDuParc {
  parEtape: Record<Etape, number>;
  surParc: number;
  enRetard: number;
}

export function resumeDuParc(dossiers: readonly DossierCarrosserie[], aujourdhui: string): ResumeDuParc {
  const parEtape = Object.fromEntries(ETAPES.map((e) => [e, 0])) as Record<Etape, number>;
  let retard = 0;
  for (const d of dossiers) {
    parEtape[d.etape] += 1;
    if (enRetard(d, aujourdhui)) retard += 1;
  }
  return { parEtape, surParc: SUR_PARC.reduce((s, e) => s + parEtape[e], 0), enRetard: retard };
}

/** Ce qui désigne le dossier en une ligne : la carrosserie fabriquée, ou le véhicule réparé. */
export function titreDuDossier(d: DossierCarrosserie): string {
  if (d.nature === "fabrication") {
    const chassis = [d.vehicule.marque, d.vehicule.modele].filter((x) => x.trim()).join(" ");
    return [d.fabrication.designation.trim() || "Carrosserie", chassis].filter(Boolean).join(" sur ");
  }
  return [d.vehicule.marque, d.vehicule.modele].filter((x) => x.trim()).join(" ") || LIBELLES_GENRE[d.vehicule.genre];
}

/** Le nom du projet ERPNext : unique chez Frappe, lisible dans le planning. */
export function nomDuDossier(d: DossierCarrosserie, client: string): string {
  const jour = date(d.recuLe) ? d.recuLe.split("-").reverse().join("/") : "";
  const quoi = d.nature === "fabrication" ? titreDuDossier(d) : d.vehicule.immatriculation || d.vehicule.vin || nomDuVehicule(d.vehicule);
  return [quoi, client.trim(), jour].filter(Boolean).join(" · ").slice(0, 140);
}

/** Cherche dans les dossiers : plaque ou VIN (sans tirets), client, marque, modèle, sinistre, carrosserie, n° de série. */
export function correspond(recherche: string, d: DossierCarrosserie, client: string): boolean {
  const q = recherche.trim().toLowerCase();
  if (!q) return true;
  const compacte = q.replace(/[ -]/g, "");
  const immat = d.vehicule.immatriculation.toLowerCase().replace(/[ -]/g, "");
  if (compacte && (immat.includes(compacte) || d.vehicule.vin.toLowerCase().includes(compacte))) return true;
  return [client, d.vehicule.marque, d.vehicule.modele, d.assurance.sinistre, d.fabrication.designation, d.fabrication.numeroSerie, d.fabrication.commande].some((x) =>
    x.toLowerCase().includes(q),
  );
}
