/**
 * Les fichiers d'exemple des visites guidées : un tableur concret par logiciel,
 * à donner à l'assistant pour voir ce qu'il en fait.
 *
 * ── Ce que Matthias a demandé (12/10/2026) ──────────────────────────────────
 *
 * « Il faudrait que la visite guidée montre comment utiliser l'agent IA de
 * chaque logiciel avec un Excel concret. » Dire « joignez un fichier » ne
 * montre rien : la bulle affiche donc les premières lignes d'un VRAI classeur,
 * que l'on peut télécharger et donner à l'assistant.
 *
 * ── Tout y est inventé, et rien ne peut joindre quelqu'un ───────────────────
 *
 * ⚠️  Ces fichiers sont servis à tout le monde (`public/exemples/`) et finiront
 *     importés dans de vrais espaces. Donc :
 *       • des entreprises et des personnes INVENTÉES — un homonyme réel reste
 *         possible, d'où le reste ;
 *       • des adresses e-mail en `.example`, un domaine réservé (RFC 2606) :
 *         aucune ne peut exister, un message envoyé par erreur n'arrive nulle
 *         part ;
 *       • AUCUN numéro de téléphone. Les tranches que l'Arcep réserve à la
 *         fiction n'ont pas pu être confirmées à la source le 12/10/2026 : un
 *         numéro plausible serait peut-être celui de quelqu'un ;
 *       • aucune rue, aucun SIREN.
 *
 * ── Une seule écriture, trois lecteurs ──────────────────────────────────────
 *
 * Ce module décrit le contenu. `scripts/fabriquer-exemples.mts` en fait les
 * classeurs ; la visite en montre les premières lignes ; un essai relit les
 * classeurs avec le lecteur de l'assistant et vérifie que les trois disent la
 * même chose. Modifier un exemple, c'est le modifier ici puis relancer le
 * script.
 *
 * ⚠️  Fichier lu par le navigateur ET par le serveur : aucune importation
 *     réservée au serveur.
 */

export interface ExempleDeFichier {
  /** Le nom sous lequel il se télécharge — celui que l'assistant affichera. */
  nom: string;
  /** Le nom de la feuille du classeur. */
  feuille: string;
  /** Ce que le fichier représente, en trois mots — la bulle l'écrit à côté de son nom : « 8 prospects inventés ». */
  contenu: string;
  colonnes: readonly string[];
  /** Les lignes, dans l'ordre des colonnes. Une date s'écrit AAAA-MM-JJ. */
  lignes: readonly (readonly (string | number)[])[];
  /** Les colonnes qui portent des dates : le classeur les écrit comme de vraies dates. */
  dates?: readonly number[];
  /** Les colonnes qui portent des prix, en euros. */
  prix?: readonly number[];
  /** Les colonnes montrées dans la bulle : trois au plus, elle est étroite. */
  apercu: readonly number[];
}

/** Le dossier où les classeurs sont servis. */
export const DOSSIER_DES_EXEMPLES = "/exemples";

export function adresseDeLExemple(exemple: ExempleDeFichier): string {
  return `${DOSSIER_DES_EXEMPLES}/${exemple.nom}`;
}

/** CRM : une liste de prospects, comme on en garde dans un tableur. */
export const EXEMPLE_PISTES: ExempleDeFichier = {
  nom: "exemple-prospects.xlsx",
  feuille: "Prospects",
  contenu: "8 prospects inventés",
  colonnes: ["Entreprise", "Prénom", "Nom", "Fonction", "E-mail", "Ville"],
  lignes: [
    ["Menuiserie des Quatre Vents", "Camille", "Renard", "Gérante", "camille.renard@menuiserie-quatre-vents.example", "Bayeux"],
    ["Garage du Vieux Lavoir", "Hugo", "Marchand", "Chef d'atelier", "h.marchand@garage-vieux-lavoir.example", "Caen"],
    ["Boulangerie La Mie Dorée", "Inès", "Fontaine", "Gérante", "contact@la-mie-doree.example", "Isigny-sur-Mer"],
    ["Paysages de l'Aure", "Paul", "Lefèvre", "Dirigeant", "paul@paysages-aure.example", "Port-en-Bessin-Huppain"],
    ["Électricité Lumière Vive", "Léa", "Morel", "Assistante de direction", "lea.morel@lumiere-vive.example", "Saint-Lô"],
    ["Toitures du Bocage", "Marc", "Aubry", "Gérant", "m.aubry@toitures-bocage.example", "Vire Normandie"],
    ["Atelier Fer et Forge", "Claire", "Besnard", "Responsable des achats", "claire.besnard@fer-et-forge.example", "Courseulles-sur-Mer"],
    ["Plomberie de la Seulles", "Nathan", "Girard", "Gérant", "nathan@plomberie-seulles.example", "Tilly-sur-Seulles"],
  ],
  apercu: [0, 1, 5],
};

/** Gestion : un tarif — le fichier que tout artisan a déjà. */
export const EXEMPLE_TARIF: ExempleDeFichier = {
  nom: "exemple-tarif.xlsx",
  feuille: "Tarif",
  contenu: "8 articles inventés",
  colonnes: ["Référence", "Désignation", "Prix HT"],
  lignes: [
    ["POSE-FEN", "Pose d'une fenêtre, hors fourniture", 180],
    ["FEN-PVC-120", "Fenêtre PVC 2 vantaux 120 × 125", 420],
    ["PORTE-INT", "Porte intérieure chêne, posée", 390],
    ["PLINTHE-ML", "Plinthe chêne, le mètre", 14.5],
    ["PARQUET-M2", "Parquet chêne massif posé, le m²", 96],
    ["ESCALIER-QT", "Escalier quart tournant hêtre", 2850],
    ["VOLET-BAT", "Volets battants bois, la paire", 310],
    ["MO-HEURE", "Main-d'œuvre atelier, l'heure", 52],
  ],
  prix: [2],
  apercu: [0, 1, 2],
};

/** Projets : les étapes d'un chantier, avec leurs dates. */
export const EXEMPLE_TACHES: ExempleDeFichier = {
  nom: "exemple-chantier.xlsx",
  feuille: "Chantier",
  contenu: "8 tâches inventées",
  colonnes: ["Tâche", "Début", "Fin"],
  lignes: [
    ["Prise de cotes chez le client", "2027-01-11", "2027-01-11"],
    ["Plans et validation du devis", "2027-01-12", "2027-01-15"],
    ["Commande du bois et de la quincaillerie", "2027-01-18", "2027-01-19"],
    ["Débit et usinage en atelier", "2027-01-25", "2027-01-29"],
    ["Assemblage des caissons", "2027-02-01", "2027-02-04"],
    ["Finition et vernis", "2027-02-05", "2027-02-09"],
    ["Pose chez le client", "2027-02-15", "2027-02-17"],
    ["Réception du chantier", "2027-02-18", "2027-02-18"],
  ],
  dates: [1, 2],
  apercu: [0, 1, 2],
};

export const EXEMPLES_DE_VISITE: readonly ExempleDeFichier[] = [EXEMPLE_PISTES, EXEMPLE_TARIF, EXEMPLE_TACHES];

/** Combien de lignes la bulle montre : assez pour reconnaître un tableur, pas plus. */
export const LIGNES_D_APERCU = 3;

const PRIX = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** Une cellule telle qu'un tableur français l'afficherait. */
function lisible(exemple: ExempleDeFichier, colonne: number, valeur: string | number): string {
  if (exemple.dates?.includes(colonne) && typeof valeur === "string") {
    const [annee, mois, jour] = valeur.split("-");
    return `${jour}/${mois}/${annee}`;
  }
  if (exemple.prix?.includes(colonne) && typeof valeur === "number") return PRIX.format(valeur);
  return String(valeur);
}

export interface ApercuDExemple {
  colonnes: string[];
  lignes: string[][];
  /** Les lignes du fichier que l'aperçu ne montre pas. */
  autres: number;
}

/** Ce que la bulle montre du fichier : ses premières lignes, sur quelques colonnes. */
export function apercuDe(exemple: ExempleDeFichier): ApercuDExemple {
  const montrees = exemple.lignes.slice(0, LIGNES_D_APERCU);
  return {
    colonnes: exemple.apercu.map((c) => exemple.colonnes[c]),
    lignes: montrees.map((ligne) => exemple.apercu.map((c) => lisible(exemple, c, ligne[c]))),
    autres: exemple.lignes.length - montrees.length,
  };
}
