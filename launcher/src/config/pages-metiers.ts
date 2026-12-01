/**
 * Les pages publiques par métier : `/metiers/<slug>` (20/10/2026).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demande de l'éditeur, 20/10/2026 : « une page pour chaque spécialisation,
 * avec leurs outils adaptés ». Un carrossier ne cherche pas « ERP » : il
 * cherche « logiciel carrosserie ». Ces niches se gagnent ; « CRM » ne se
 * gagne pas contre des éditeurs installés depuis dix ans.
 *
 * 23/10/2026 : « fais une page bien précise et détaillée avec les vrais écrans
 * pour chaque métier, pour le SEO ». Chaque page a désormais son introduction,
 * son parcours en ÉCRANS (`etapes`), six questions au moins, ses logiciels et
 * ses métiers voisins. Un moteur classe une page sur ce qu'elle dit d'un bout à
 * l'autre : trois paragraphes ne pouvaient pas gagner « logiciel carrosserie ».
 *
 * 25/11/2026 : NØDE OS ne se vend plus en ligne. Il s'installe CHEZ le client
 * (un serveur ou un ordinateur dédié dans ses locaux), après une démonstration
 * gratuite (`/demo`), sur devis. Ces pages expliquent le logiciel ; elles ne
 * citent ni forfait, ni prix de NØDE OS, ni inscription, ni délai, ni
 * disponibilité garantie — les essais le refusent. `Q_INSTALLATION` le dit à
 * chaque page, dans les mêmes mots.
 *
 * ── D'où vient ce que la page affirme ───────────────────────────────────────
 *
 * Une page par métier de l'ERP (`config/metiers.ts`), et rien d'autre : ce qui
 * est PROPRE au métier (les chiffres du tableau de bord, les documents, le
 * suivi par lot ou par série, les dates limites) est LU dans ce catalogue par
 * la page, pas recopié ici. Le texte ci-dessous ne dit que ce que les écrans
 * font — les essais (`tests/pages-metiers.test.mts`) refusent un métier
 * inconnu, un outil inconnu, « agréé », « certifié » et la paie.
 *
 * ── Les écrans ──────────────────────────────────────────────────────────────
 *
 * Chaque étape montre un écran (`components/vitrine/ecrans-metier.tsx`) :
 *   • une VRAIE capture de l'espace de démonstration quand elle existe et
 *     convient au métier (`capture`) ;
 *   • sinon l'écran redessiné avec les libellés RÉELS du logiciel — relevés
 *     dans `config/erp.ts`, `lib/erp/etats.ts`, `lib/erp/carrosserie.ts`,
 *     `lib/metier/chiffres.ts` — et les MOTS du métier (« Ouvrages &
 *     fournitures », « Prestations »…), lus dans `config/metiers.ts`. Les
 *     données sont fictives et le disent : un écran de client montrerait les
 *     données d'une entreprise.
 *
 * ⚠️  Chaque page dit aussi ce que le logiciel ne fait pas pour ce métier
 *     (`limites`) : une page qui ne dirait que le bon côté transmettrait la
 *     promesse à l'IA qui la cite.
 */

import type { MetierId } from "@/config/metiers";
import type { Capture, CleExtrait } from "@/config/pages-logiciels";
import type { Etape, Nature } from "@/lib/erp/carrosserie";

type IdMetier = Exclude<MetierId, "tout">;

/** Un chiffre du tableau de bord : ce qui s'affiche, et combien de documents il compte. */
export interface ChiffreExemple {
  valeur: string;
  combien: number;
}

export interface FactureExemple {
  numero: string;
  client: string;
  etat: "Payée" | "À encaisser" | "En retard" | "Brouillon";
  montant: string;
}

/**
 * L'écran d'une étape. Les libellés, colonnes et boutons viennent du logiciel ;
 * les valeurs ci-dessous sont les données d'exemple.
 */
export type EcranDeMetier =
  /** Le tableau de bord : les quatre chiffres DU MÉTIER (dans l'ordre de `tuiles`), puis les dernières factures. */
  | { genre: "tableau-de-bord"; chiffres: readonly [ChiffreExemple, ChiffreExemple, ChiffreExemple, ChiffreExemple]; factures: FactureExemple[] }
  /** Le catalogue, sous le nom que lui donne le métier. */
  | { genre: "catalogue"; lignes: { code: string; designation: string; famille: string; unite: string }[] }
  /** Un devis : la colonne de ligne prend le mot du métier (« Ouvrage », « Prestation »). */
  | { genre: "devis"; numero: string; client: string; lignes: { designation: string; qte: number; prix: number; remise?: number }[]; tva: number }
  /** « Prix par quantité » : le calcul même de l'ERP (`lib/erp/leviers-usinage`). */
  | { genre: "chiffrage"; article: string; reglage: number; matiere: number; usinage: number }
  | { genre: "gamme"; nom: string; operations: { operation: string; poste: string; minutes: number; lot: number; reglage: boolean }[] }
  | { genre: "recette"; produit: string; quantite: string; composants: { composant: string; qte: string }[] }
  | { genre: "postes"; lignes: { poste: string; cout: string; parallele: number }[] }
  | { genre: "ordres"; lignes: { numero: string; article: string; qte: number; debut: string; etat: "Non démarré" | "En cours" | "Terminé"; produit: number }[] }
  | { genre: "commandes"; lignes: { numero: string; client: string; livraison: string; etat: "À livrer et facturer" | "À facturer" | "Terminé"; montant: string }[] }
  | {
      genre: "tracabilite";
      numero: string;
      article: string;
      entrees: { quoi: string; date: string; qte: string }[];
      sorties: { quoi: string; date: string; qte: string }[];
      enStock: string;
    }
  | { genre: "documents"; fichiers: { nom: string; categorie: string }[] }
  | { genre: "affaires"; colonnes: { etat: "Qualification" | "Proposition" | "Négociation" | "Gagnée"; cartes: { entreprise: string; etape: string; montant: string }[] }[] }
  /** Les dossiers véhicules, colonne par étape (`lib/erp/carrosserie`). */
  | { genre: "dossiers"; nature: "reparation" | "fabrication"; cartes: { etape: Etape; titre: string; detail: string; client: string }[] }
  /** Le chiffrage d'un choc : main-d'œuvre aux taux de départ de l'atelier, ingrédients peinture, pièces. */
  | {
      genre: "chiffrage-carrosserie";
      zone: string;
      mainOeuvre: { nature: Nature; heures: number }[];
      pieces: { reference: string; libelle: string; prix: number; reemploi?: boolean }[];
    }
  | { genre: "assurance"; champs: { libelle: string; valeur: string }[] }
  | { genre: "controle"; coches: number; pesee: { ptac: string; tare: string; date: string }; homologation: { reference: string; date: string } }
  | { genre: "capture"; capture: Capture }
  | { genre: "extrait"; cle: CleExtrait };

export interface EtapeMetier {
  titre: string;
  texte: string;
  /** Trois points au plus. */
  points?: string[];
  ecran: EcranDeMetier;
}

export interface PageMetier {
  metier: IdMetier;
  slug: string;
  /** Balise `title` : le mot cherché d'abord. */
  titre: string;
  h1: string;
  /** 160 caractères au plus (testé). */
  description: string;
  chapeau: string;
  /** Date du contenu, pour le plan du site. */
  maj: string;
  /** Deux paragraphes : ce que le métier demande, puis ce que NØDE OS y fait. */
  intro: [string, string];
  /** Trois usages concrets, avec les mots des écrans. */
  usages: { titre: string; texte: string }[];
  /** Le métier en écrans, dans l'ordre du travail (quatre ou cinq étapes). */
  etapes: EtapeMetier[];
  /** Les logiciels de NØDE OS qui servent ce métier (identifiants de `LOGICIELS`). */
  logiciels: string[];
  /** Trois métiers voisins, pour les liens de bas de page. */
  voisins: IdMetier[];
  /** Les outils gratuits utiles à ce métier (`config/outils`), dans l'ordre. */
  outils: string[];
  limites: string[];
  questions: { q: string; r: string }[];
}

const GPAO = {
  titre: "La fabrication pilotée",
  texte:
    "Ordres de fabrication, charge des postes semaine par semaine, retards repérés avant la date promise, et un calcul des besoins qui propose quoi lancer et quoi acheter.",
};
const BORNE = {
  titre: "La borne d'atelier",
  texte:
    "À l'entrée de l'atelier, chacun pointe sa présence et ses opérations : pièces bonnes, pièces rebutées, temps passé. Le temps remonte sur l'ordre et sur l'affaire.",
};
const DEVIS_FACTURE = {
  titre: "Du devis à la facture électronique",
  texte:
    "Le devis accepté devient une facture sans rien retaper, et la facture part en électronique par une plateforme agréée, avec son suivi jusqu'à l'encaissement.",
};

const LIMITES_INDUSTRIE = [
  "Pas de pilotage direct des machines ni de lecture de programmes CN : les temps et les quantités se déclarent à la borne.",
  "Pas de paie : les présences et les temps se transmettent à votre expert-comptable.",
];

const Q_FACTURE = {
  q: "La facture électronique est-elle prise en charge ?",
  r: "Oui, en émission et en réception entre entreprises : NØDE OS est une solution compatible, reliée à la plateforme agréée SUPER PDP. Il n'est pas lui-même une plateforme agréée.",
};
const Q_REPRISE = {
  q: "Peut-on reprendre nos clients et nos articles depuis Excel ?",
  r: "Oui : le paramétrage assisté lit un tableur, un PDF ou un export SQL et propose les fiches — clients, articles, salariés. Rien n'est importé sans votre validation.",
};
const Q_ECRANS = {
  q: "Peut-on masquer les écrans dont on ne se sert pas ?",
  r: "Oui : le métier propose les écrans, puis le Dirigeant coche et décoche chacun dans « Votre métier ». Un écran masqué se réaffiche d'un geste, sans rien perdre.",
};
const Q_DONNEES = {
  q: "Où sont nos données ?",
  r: "Chez vous : NØDE OS s'installe sur un serveur ou un ordinateur dédié dans vos locaux, et votre base y reste. Les assistants IA, eux, passent par Mistral AI, un modèle français.",
};
/** La nouvelle offre (25/11/2026), à chaque page : installé chez le client, démonstration gratuite, prix sur devis. Aucun chiffre. */
const Q_INSTALLATION = {
  q: "Comment s'installe NØDE OS, et combien coûte-t-il ?",
  r: "NØDE OS s'installe chez vous, sur un serveur ou un ordinateur dédié dans vos locaux : vos données y restent. Tout commence par une démonstration gratuite ; le prix est ensuite établi sur devis, selon le nombre de postes et les logiciels retenus.",
};

// ── Les écrans partagés ─────────────────────────────────────────────────────

const PILOTAGE: EcranDeMetier = {
  genre: "capture",
  capture: {
    src: "/images/logiciels/erp-pilotage-atelier.webp",
    alt: "Le pilotage de l'atelier : un planning par ordre de fabrication, coloré par machine, avec les retards et la machine goulot",
  },
};
const ATELIER_3D: EcranDeMetier = {
  genre: "capture",
  capture: {
    src: "/images/logiciels/erp-atelier-3d.webp",
    alt: "L'atelier en 3D : tour CN, fraiseuse 5 axes, perceuse, poste de soudure et contrôle, avec les ordres en cours et le bouton Simuler",
  },
};
const GANTT: EcranDeMetier = {
  genre: "capture",
  capture: { src: "/images/logiciels/gantt-projets.webp", alt: "Le Gantt des projets : chaque tâche en barre sur huit semaines, le jour marqué en rouge" },
};
const CARTE: EcranDeMetier = {
  genre: "capture",
  capture: { src: "/images/logiciels/crm-carte.webp", alt: "La carte des pistes du CRM en Normandie, colorées par état : nouvelle, contactée, à entretenir, qualifiée" },
};
const MARCHES: EcranDeMetier = {
  genre: "capture",
  capture: {
    src: "/images/logiciels/crm-marches.webp",
    alt: "Les marchés publics triés pour un métier de métallerie et serrurerie : 71 marchés ouverts, 14 qui ferment cette semaine, avec leur date limite",
  },
};
const AUTOPILOT: EcranDeMetier = {
  genre: "capture",
  capture: {
    src: "/images/logiciels/ia-autopilot.webp",
    alt: "Autopilot : 13 factures en retard de paiement, 5 devis sans réponse, 1 devis qui expire, 1 congé en attente, chacun avec son bouton",
  },
};

const ETAPE_FACTURE_ELECTRONIQUE: EtapeMetier = {
  titre: "La facture électronique de 2027, déjà en place",
  texte:
    "Les factures partent en électronique par la plateforme agréée SUPER PDP, et celles de vos fournisseurs arrivent en brouillon, lignes et TVA reprises. Chaque facture suit son état jusqu'à l'encaissement.",
  points: ["Envoyée depuis le devis, sans ressaisie", "Factures reçues relues avant validation", "Export FEC pour l'expert-comptable"],
  ecran: { genre: "extrait", cle: "facture-electronique" },
};

const ETAPE_BORNE: EtapeMetier = {
  titre: "À la borne, le temps réel de chaque ordre",
  texte:
    "À l'entrée de l'atelier, chacun pointe sa présence et ses opérations, sans clavier ni session : pièces bonnes, pièces rebutées, temps passé. Le temps remonte sur l'ordre de fabrication, puis sur l'affaire.",
  points: ["Présence et production au même endroit", "Le temps constaté face au temps prévu", "Sans clavier ni session"],
  ecran: { genre: "extrait", cle: "borne" },
};

export const PAGES_METIERS: PageMetier[] = [
  // ══ Usinage & mécanique ══════════════════════════════════════════════════
  {
    metier: "usinage",
    slug: "logiciel-gestion-usinage",
    titre: "Logiciel de gestion pour l'usinage et la mécanique — GPAO, devis, facture 2027",
    h1: "Le logiciel de gestion des ateliers d'usinage",
    description:
      "Devis de pièces, ordres de fabrication, temps de réglage et de cycle, sous-traitance, borne d'atelier et facture électronique 2027, sur une seule base.",
    chapeau:
      "Chiffrer une pièce sur plan, lancer l'ordre, suivre le temps à la borne et facturer : tout au même endroit, avec les mots de l'atelier.",
    maj: "2026-11-25",
    intro: [
      "Dans un atelier d'usinage, le prix d'une pièce se joue sur deux temps : le réglage, payé une fois par série, et le cycle, payé à chaque pièce. Un logiciel de gestion qui les mélange chiffre dix pièces au même prix unitaire que deux cent cinquante, et l'atelier le découvre à la facture du sous-traitant ou à la fin du mois.",
      "NØDE OS réunit le chiffrage sur plan, les devis, les ordres de fabrication, la borne d'atelier et la facture électronique dans une seule base. Les gammes distinguent le réglage du temps par pièce, un poste peut être sous-traité avec son délai, et le temps pointé à la borne remonte sur l'ordre puis sur l'affaire.",
    ],
    usages: [
      GPAO,
      { titre: "Réglage et cycle, séparés", texte: "Les gammes distinguent le temps de réglage, compté une fois par ordre, du temps par pièce. Une opération peut partir chez un sous-traitant." },
      BORNE,
    ],
    etapes: [
      {
        titre: "Chiffrer la pièce avant de répondre",
        texte:
          "La gamme dit les opérations et leurs postes, la nomenclature dit la matière. L'ERP en tire le prix pour 1, 10, 25, 50, 100 et 250 pièces, avec votre marge : le réglage, payé une fois, se répartit sur la série. Chaque ligne ouvre un devis prérempli.",
        points: ["Coût horaire de chaque poste", "Matière au coût du moment", "Un devis en un clic, par quantité"],
        ecran: { genre: "chiffrage", article: "Axe Ø40 — plan 2215-B", reglage: 96, matiere: 6.4, usinage: 14.2 },
      },
      {
        titre: "La gamme : le réglage compté une fois",
        texte:
          "Chaque opération a son poste et ses minutes. Cochée « Réglage », elle compte une fois par ordre et non par pièce. Le traitement thermique ou l'anodisation se déclarent sur un poste sous-traité, avec le délai du fournisseur : ils ne chargent pas l'atelier.",
        points: ["Opérations dans l'ordre", "Réglage distinct du cycle", "Postes sous-traités avec leur délai"],
        ecran: {
          genre: "gamme",
          nom: "Axe Ø40",
          operations: [
            { operation: "Débit barre", poste: "Scie", minutes: 1.5, lot: 1, reglage: false },
            { operation: "Réglage du tour", poste: "Tour CN", minutes: 45, lot: 1, reglage: true },
            { operation: "Tournage", poste: "Tour CN", minutes: 6, lot: 1, reglage: false },
            { operation: "Réglage de la fraiseuse", poste: "Fraiseuse 3 axes", minutes: 35, lot: 1, reglage: true },
            { operation: "Fraisage du méplat", poste: "Fraiseuse 3 axes", minutes: 4, lot: 1, reglage: false },
            { operation: "Contrôle", poste: "Contrôle", minutes: 2, lot: 1, reglage: false },
          ],
        },
      },
      {
        titre: "L'atelier piloté semaine par semaine",
        texte:
          "Le pilotage montre chaque ordre sur le planning, coloré par machine. Les retards se voient avant la date promise, et la machine goulot ressort d'elle-même. Le calcul des besoins propose quoi lancer et quoi acheter.",
        points: ["Charge des postes par semaine", "Retards repérés à l'avance", "Calcul des besoins matière"],
        ecran: PILOTAGE,
      },
      ETAPE_BORNE,
      {
        titre: "Le tableau de bord du lundi matin",
        texte:
          "Quatre chiffres pour l'usinage : ce qui reste à encaisser, ce qui est en retard, les fabrications en cours et les devis sans réponse. En dessous, les dernières factures, brouillons compris.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "38 420 €", combien: 9 },
            { valeur: "6 180 €", combien: 2 },
            { valeur: "7", combien: 7 },
            { valeur: "12 640 €", combien: 5 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00087", client: "Mécanique Lebrun", etat: "Payée", montant: "2 340,00 €" },
            { numero: "ACC-SINV-2026-00086", client: "Ets Morel", etat: "En retard", montant: "1 860,00 €" },
            { numero: "ACC-SINV-2026-00085", client: "Société Garnier", etat: "À encaisser", montant: "4 215,60 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "pointage", "crm", "projets"],
    voisins: ["chaudronnerie", "serie", "atelier"],
    outils: ["verifier-facture"],
    limites: LIMITES_INDUSTRIE,
    questions: [
      { q: "Peut-on chiffrer une pièce avant de la fabriquer ?", r: "Oui : le chiffrage part de la gamme (temps de réglage, temps par pièce, coût horaire des postes) et de la matière, puis devient un devis." },
      {
        q: "Le temps de réglage est-il compté une fois par série ?",
        r: "Oui : dans la gamme, une opération cochée « Réglage » compte ses minutes une fois par ordre, pas par pièce. Le chiffrage en tient compte : le réglage par pièce baisse quand la quantité monte.",
      },
      {
        q: "Peut-on sous-traiter une opération, comme un traitement thermique ?",
        r: "Oui : un poste se déclare « sous-traité », avec le délai du fournisseur. L'opération ne charge pas l'atelier, et sa fiche de travail propose de commander au sous-traitant.",
      },
      {
        q: "Comment le temps réellement passé remonte-t-il ?",
        r: "À la borne d'atelier : chacun pointe ses opérations, avec les pièces bonnes et rebutées. Le temps constaté se compare ensuite au temps prévu par la gamme.",
      },
      { q: "Le logiciel lit-il les programmes de nos machines ?", r: "Non : il ne pilote pas les machines et ne lit pas les programmes CN. Les programmes se joignent à l'ordre comme documents." },
      Q_REPRISE,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Chaudronnerie & métallerie ═══════════════════════════════════════════
  {
    metier: "chaudronnerie",
    slug: "logiciel-gestion-chaudronnerie-metallerie",
    titre: "Logiciel de gestion chaudronnerie, métallerie et serrurerie — affaires, GPAO, devis",
    h1: "Le logiciel de gestion de la chaudronnerie et de la métallerie",
    description:
      "Ouvrages à l'affaire sur plan, ordres de fabrication, sous-traitance, certificats matière et PV de contrôle, devis et facture électronique 2027.",
    chapeau:
      "Des ouvrages souvent uniques, sur plan du client : l'affaire se chiffre, se fabrique et se facture sans changer d'outil.",
    maj: "2026-11-25",
    intro: [
      "En chaudronnerie, en métallerie et en serrurerie, chaque affaire est souvent unique : un garde-corps, une charpente, une cuve, un portail, sur le plan du client. Ce qu'il faut suivre, c'est l'affaire — ses heures d'atelier, sa matière, ses certificats et ses PV — bien plus que des séries.",
      "NØDE OS suit l'ouvrage du devis à la facture. L'ordre de fabrication peut porter un seul ouvrage, rattaché à la commande du client ; les plans, certificats matière, qualifications de soudure et PV de contrôle s'y joignent, et le certificat de conformité se crée depuis un modèle. Les marchés publics de votre métier arrivent dans le CRM.",
    ],
    usages: [
      GPAO,
      { titre: "Les documents de l'affaire", texte: "Plans, certificats matière, qualifications de soudure et PV de contrôle se joignent à l'ordre ; le certificat de conformité se crée depuis un modèle." },
      DEVIS_FACTURE,
    ],
    etapes: [
      {
        titre: "Le devis de l'ouvrage",
        texte:
          "Un devis par affaire, avec ses ouvrages, sa pose et ses remises par ligne. Envoyé par e-mail depuis l'ERP, il devient une facture sans rien retaper le jour où le client l'accepte.",
        points: ["Remise par ligne", "Envoi par e-mail depuis l'ERP", "Devis accepté → facture"],
        ecran: {
          genre: "devis",
          numero: "SAL-QTN-2026-00031",
          client: "Copropriété Le Clos",
          lignes: [
            { designation: "Garde-corps acier galvanisé thermolaqué (ml)", qte: 24, prix: 185 },
            { designation: "Portail coulissant 4 m", qte: 1, prix: 3650, remise: 5 },
            { designation: "Pose sur site (journée équipe)", qte: 2, prix: 720 },
          ],
          tva: 20,
        },
      },
      {
        titre: "La gamme de l'affaire",
        texte:
          "Débit, pliage, soudure, finitions, contrôle : chaque opération a son poste et ses minutes, et le réglage de la plieuse ne compte qu'une fois. La galvanisation ou le thermolaquage partent chez un sous-traitant, sans charger l'atelier.",
        points: ["Un ordre peut porter un seul ouvrage", "Galvanisation et laquage sous-traités", "Temps prévu face au temps pointé"],
        ecran: {
          genre: "gamme",
          nom: "Garde-corps acier",
          operations: [
            { operation: "Débit des tubes", poste: "Scie à ruban", minutes: 3, lot: 1, reglage: false },
            { operation: "Réglage de la plieuse", poste: "Presse plieuse", minutes: 25, lot: 1, reglage: true },
            { operation: "Pliage des platines", poste: "Presse plieuse", minutes: 2, lot: 1, reglage: false },
            { operation: "Soudure", poste: "Poste MIG", minutes: 18, lot: 1, reglage: false },
            { operation: "Meulage et finitions", poste: "Établi", minutes: 6, lot: 1, reglage: false },
            { operation: "Contrôle", poste: "Contrôle", minutes: 3, lot: 1, reglage: false },
          ],
        },
      },
      {
        titre: "Les documents, joints à l'ordre",
        texte:
          "Plans, certificats matière, qualifications de soudure et PV de contrôle se rangent sur l'ordre, chacun avec sa catégorie. Le certificat de conformité et la fiche suiveuse se créent depuis un modèle, en PDF.",
        points: ["Certificats matière 3.1 rangés par affaire", "PV de contrôle avec les cotes relevées", "Certificat de conformité en PDF"],
        ecran: {
          genre: "documents",
          fichiers: [
            { nom: "Plan d'ensemble — garde-corps.pdf", categorie: "Plan" },
            { nom: "Certificat 3.1 — tubes S235.pdf", categorie: "Certificat matière" },
            { nom: "Qualification soudeur — MIG 135.pdf", categorie: "Qualification soudure" },
            { nom: "PV de contrôle dimensionnel.pdf", categorie: "PV de contrôle" },
            { nom: "Avant expédition.jpg", categorie: "Photo" },
          ],
        },
      },
      {
        titre: "Les marchés publics de la métallerie",
        texte:
          "Le CRM lit les annonces du BOAMP et garde celles de votre métier, triées par date limite. Un marché intéressant devient une affaire, et sa réponse se suit pas à pas.",
        points: ["Marchés triés pour votre métier", "Ceux qui ferment cette semaine", "Un marché devient une affaire"],
        ecran: MARCHES,
      },
      {
        titre: "Le tableau de bord de l'atelier",
        texte:
          "Ce qui reste à encaisser, ce qui est en retard, les fabrications en cours et les devis sans réponse : les quatre chiffres d'une chaudronnerie, et les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "54 300 €", combien: 11 },
            { valeur: "8 920 €", combien: 3 },
            { valeur: "5", combien: 5 },
            { valeur: "31 750 €", combien: 6 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00142", client: "Copropriété Le Clos", etat: "À encaisser", montant: "13 893,60 €" },
            { numero: "ACC-SINV-2026-00141", client: "Transports Martin", etat: "Payée", montant: "6 420,00 €" },
            { numero: "ACC-SINV-2026-00140", client: "SCI Les Ormes", etat: "En retard", montant: "2 976,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "crm", "pointage", "projets"],
    voisins: ["usinage", "carrosserie-industrielle", "batiment"],
    outils: ["verifier-facture", "modele-devis-batiment", "tva-travaux"],
    limites: LIMITES_INDUSTRIE,
    questions: [
      { q: "Le logiciel suit-il une affaire unique, sans série ?", r: "Oui : un ordre de fabrication peut porter un seul ouvrage, rattaché à la commande du client, avec ses documents et son temps passé." },
      {
        q: "Peut-on ranger les certificats matière et les qualifications de soudure ?",
        r: "Oui : ils se joignent à l'ordre avec leur catégorie (certificat matière, qualification soudure, PV de contrôle…), et se retrouvent par affaire.",
      },
      {
        q: "La galvanisation ou le thermolaquage peuvent-ils être sous-traités ?",
        r: "Oui : l'opération se fait sur un poste sous-traité, avec le délai du fournisseur. Elle ne charge pas l'atelier, et sa fiche de travail propose de commander au sous-traitant.",
      },
      {
        q: "Le logiciel trouve-t-il les marchés publics ?",
        r: "Il lit les annonces du BOAMP et retient celles de votre métier, triées par date limite. La réponse elle-même reste à préparer par vos soins.",
      },
      { q: "Peut-on produire un certificat de conformité ?", r: "Oui : il se crée en PDF depuis un modèle, sur l'ordre de fabrication, avec la fiche suiveuse et le PV de contrôle." },
      Q_REPRISE,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Assemblage & série ═══════════════════════════════════════════════════
  {
    metier: "serie",
    slug: "logiciel-gestion-production-assemblage",
    titre: "Logiciel de gestion de production pour l'assemblage et la série — numéros de série, GPAO",
    h1: "Le logiciel de gestion de production pour l'assemblage",
    description:
      "Nomenclatures à plusieurs niveaux, sous-ensembles, suivi par numéro de série, calcul des besoins, borne d'atelier et facture électronique 2027.",
    chapeau:
      "Des produits montés à partir de sous-ensembles, suivis par numéro de série, de la commande à la livraison.",
    maj: "2026-11-25",
    intro: [
      "Quand un produit se monte à partir de sous-ensembles, la difficulté n'est pas de fabriquer une pièce : c'est d'avoir tous les composants à temps, au bon niveau de nomenclature, et de savoir ensuite de quoi est fait chaque appareil livré. Un tableur suit le premier niveau ; il perd le fil au deuxième.",
      "NØDE OS décrit vos produits en nomenclatures à plusieurs niveaux et calcule, à partir des commandes et du stock, ce qu'il faut fabriquer et acheter. Chaque produit fini porte son numéro de série, et la traçabilité retrouve d'où il vient et où il est allé.",
    ],
    usages: [
      GPAO,
      { titre: "La traçabilité par numéro de série", texte: "Chaque produit fini porte son numéro, et l'on retrouve de quels lots et sous-ensembles il est fait." },
      BORNE,
    ],
    etapes: [
      {
        titre: "Le calcul des besoins, niveau par niveau",
        texte:
          "Il part des commandes clients, du stock et des nomenclatures, et propose ce qu'il faut fabriquer et ce qu'il faut acheter, sous-ensemble par sous-ensemble. Les propositions deviennent des ordres de fabrication et des commandes fournisseurs.",
        points: ["Nomenclatures à plusieurs niveaux", "Stock et commandes pris en compte", "Propositions d'achat et de fabrication"],
        ecran: { genre: "extrait", cle: "besoins" },
      },
      {
        titre: "Les ordres de fabrication",
        texte:
          "Chaque ordre dit l'article, la quantité, la date de début prévue et ce qui est déjà produit. On le lance d'un bouton ; quand la borne termine la fabrication, les pièces entrent en stock.",
        points: ["« Lancer la fabrication » d'un bouton", "Produit au fil de la borne", "Pièces en stock à la fin"],
        ecran: {
          genre: "ordres",
          lignes: [
            { numero: "MFG-WO-2026-00041", article: "Groupe hydraulique GH-200", qte: 12, debut: "27/10/2026", etat: "En cours", produit: 5 },
            { numero: "MFG-WO-2026-00042", article: "Pompe P-45 (sous-ensemble)", qte: 24, debut: "28/10/2026", etat: "Non démarré", produit: 0 },
            { numero: "MFG-WO-2026-00039", article: "Coffret de commande CC-3", qte: 30, debut: "20/10/2026", etat: "Terminé", produit: 30 },
          ],
        },
      },
      {
        titre: "Chaque appareil, son numéro de série",
        texte:
          "Un numéro de série tapé dans la traçabilité montre d'où vient le produit — sa fabrication, ses composants — et où il est allé : le client qui l'a reçu. Le même écran remonte un lot de composants jusqu'aux appareils qui l'ont consommé.",
        points: ["D'où il vient, où il est allé", "Du composant vers les appareils", "Pour un rappel ou une garantie"],
        ecran: {
          genre: "tracabilite",
          numero: "SN-4471",
          article: "Groupe hydraulique GH-200",
          entrees: [{ quoi: "Fabriqué — MFG-WO-2026-00038", date: "02/10/2026", qte: "1" }],
          sorties: [{ quoi: "Livré à Ets Morel", date: "09/10/2026", qte: "1" }],
          enStock: "0",
        },
      },
      {
        titre: "L'atelier piloté semaine par semaine",
        texte:
          "Le pilotage place chaque ordre sur le planning, coloré par poste. Les retards se voient avant la date promise au client, et le poste goulot ressort de lui-même.",
        ecran: PILOTAGE,
      },
      {
        titre: "Le tableau de bord",
        texte:
          "Ce qui reste à encaisser, les retards de paiement, les fabrications en cours et les devis sans réponse, puis les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "71 200 €", combien: 14 },
            { valeur: "9 450 €", combien: 2 },
            { valeur: "9", combien: 9 },
            { valeur: "22 300 €", combien: 4 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00211", client: "Ets Morel", etat: "Payée", montant: "18 960,00 €" },
            { numero: "ACC-SINV-2026-00210", client: "Hydraulique Vasseur", etat: "À encaisser", montant: "7 380,00 €" },
            { numero: "ACC-SINV-2026-00209", client: "Société Garnier", etat: "En retard", montant: "4 620,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "pointage", "crm", "projets"],
    voisins: ["usinage", "plasturgie", "atelier"],
    outils: ["verifier-facture"],
    limites: LIMITES_INDUSTRIE,
    questions: [
      { q: "Le calcul des besoins gère-t-il plusieurs niveaux de nomenclature ?", r: "Oui : il part des commandes clients, du stock et des nomenclatures, niveau par niveau, et propose ce qu'il faut fabriquer et acheter." },
      {
        q: "Peut-on suivre chaque produit par numéro de série ?",
        r: "Oui : les articles du métier « Assemblage & série » sont proposés avec un suivi par numéro de série. La traçabilité montre d'où vient chaque appareil et à qui il a été livré.",
      },
      {
        q: "Retrouve-t-on les appareils qui contiennent un lot de composants ?",
        r: "Oui : la traçabilité part d'un lot ou d'un numéro et suit ses sorties, fabrications comprises, jusqu'aux produits finis et aux clients.",
      },
      { q: "Les sous-ensembles peuvent-ils être sous-traités ?", r: "Oui : une opération se fait sur un poste sous-traité, avec le délai du fournisseur, sans charger l'atelier." },
      Q_REPRISE,
      Q_ECRANS,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Plasturgie & composites ══════════════════════════════════════════════
  {
    metier: "plasturgie",
    slug: "logiciel-gestion-plasturgie",
    titre: "Logiciel de gestion pour la plasturgie et les composites — presses, lots, GPAO",
    h1: "Le logiciel de gestion de la plasturgie",
    description:
      "Presses et machines avec leur coût horaire, changements de moule, temps de cycle, lots de matière, borne d'atelier et facture électronique 2027.",
    chapeau:
      "Des pièces moulées en série : le temps de cycle se chiffre, les lots de matière se suivent, les presses se chargent semaine par semaine.",
    maj: "2026-11-25",
    intro: [
      "En injection, en extrusion ou en moulage composite, une pièce coûte surtout du temps de presse : un changement de moule, puis un temps de cycle par coup, souvent pour plusieurs empreintes à la fois. Et chaque pièce livrée doit pouvoir dire de quel lot de matière elle vient.",
      "Dans NØDE OS, l'écran des postes s'appelle « Presses & machines » : chaque presse a son coût à l'heure. La gamme compte le changement de moule une fois par ordre et le cycle par lot d'empreintes, et les articles se suivent par lot, de la réception de la matière à la livraison.",
    ],
    usages: [
      { titre: "Presses et machines", texte: "Chaque presse a son coût à l'heure : c'est ce qui chiffre le temps de cycle d'une pièce, changement de moule compris." },
      { titre: "Les lots de matière", texte: "Les articles se suivent par lot : on retrouve la matière d'une pièce livrée." },
      GPAO,
    ],
    etapes: [
      {
        titre: "Vos presses, avec leur coût à l'heure",
        texte:
          "Main-d'œuvre, énergie, outils et consommables, amortissement : le coût horaire de chaque presse se compose, et c'est lui qui chiffre le temps de cycle. Une presse peut mener plusieurs fabrications en parallèle.",
        points: ["Coût horaire détaillé", "Fabrications en parallèle", "Postes sous-traités possibles"],
        ecran: {
          genre: "postes",
          lignes: [
            { poste: "Presse 80 t", cout: "48,00 €", parallele: 1 },
            { poste: "Presse 180 t", cout: "62,00 €", parallele: 1 },
            { poste: "Presse 350 t", cout: "85,00 €", parallele: 1 },
            { poste: "Poste de reprise", cout: "34,00 €", parallele: 2 },
          ],
        },
      },
      {
        titre: "Changement de moule, puis cycle",
        texte:
          "Le changement de moule, coché « Réglage », compte une fois par ordre. L'injection compte ses minutes par lot : avec un moule à quatre empreintes, un cycle donne quatre pièces. Le prix par pièce baisse avec la série, comme dans la réalité.",
        points: ["Changement de moule compté une fois", "Le lot pour les empreintes", "Reprise et contrôle à la suite"],
        ecran: {
          genre: "gamme",
          nom: "Boîtier ABS — moule 4 empreintes",
          operations: [
            { operation: "Changement de moule", poste: "Presse 180 t", minutes: 50, lot: 1, reglage: true },
            { operation: "Injection", poste: "Presse 180 t", minutes: 0.6, lot: 4, reglage: false },
            { operation: "Ébavurage", poste: "Poste de reprise", minutes: 0.3, lot: 1, reglage: false },
            { operation: "Contrôle", poste: "Contrôle", minutes: 0.2, lot: 1, reglage: false },
          ],
        },
      },
      {
        titre: "Chaque lot de matière, suivi",
        texte:
          "Un numéro de lot de granulés montre sa réception, les fabrications qui l'ont consommé et ce qui reste en stock. Dans l'autre sens, une pièce livrée retrouve le lot de matière dont elle vient.",
        points: ["Réception fournisseur", "Consommé en fabrication", "Ce qui reste en stock"],
        ecran: {
          genre: "tracabilite",
          numero: "LOT-00128",
          article: "ABS granulés noir — sac 25 kg",
          entrees: [{ quoi: "Réception fournisseur — MAT-PRE-2026-00064", date: "06/10/2026", qte: "500 kg" }],
          sorties: [
            { quoi: "Consommé en fabrication — MFG-WO-2026-00077", date: "13/10/2026", qte: "210 kg" },
            { quoi: "Consommé en fabrication — MFG-WO-2026-00081", date: "20/10/2026", qte: "115 kg" },
          ],
          enStock: "175 kg",
        },
      },
      {
        titre: "Les presses chargées semaine par semaine",
        texte:
          "Le pilotage place chaque ordre sur sa presse. La charge de la semaine se voit d'un coup d'œil, les retards avant la date promise, et la presse goulot ressort d'elle-même.",
        ecran: PILOTAGE,
      },
      {
        titre: "Le tableau de bord",
        texte: "Ce qui reste à encaisser, les retards de paiement, les fabrications en cours et les devis sans réponse.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "46 900 €", combien: 12 },
            { valeur: "3 280 €", combien: 1 },
            { valeur: "11", combien: 11 },
            { valeur: "18 400 €", combien: 3 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00178", client: "Équipements Durand", etat: "À encaisser", montant: "9 216,00 €" },
            { numero: "ACC-SINV-2026-00177", client: "Société Garnier", etat: "Payée", montant: "5 640,00 €" },
            { numero: "ACC-SINV-2026-00176", client: "Ets Morel", etat: "En retard", montant: "3 280,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "pointage", "crm", "projets"],
    voisins: ["serie", "usinage", "agroalimentaire"],
    outils: ["verifier-facture"],
    limites: LIMITES_INDUSTRIE,
    questions: [
      { q: "Peut-on suivre les lots de matière première ?", r: "Oui : les articles du métier « Plasturgie » sont proposés avec un suivi par lot, et l'étiquette de lot se crée depuis un modèle." },
      {
        q: "Le changement de moule est-il compté à part ?",
        r: "Oui : dans la gamme, l'opération cochée « Réglage » compte une fois par ordre. Le prix par pièce l'étale sur la quantité fabriquée.",
      },
      {
        q: "Comment chiffrer un moule à plusieurs empreintes ?",
        r: "Avec le lot de l'opération : un cycle d'injection de 0,6 minute pour un lot de 4 donne le temps de quatre pièces.",
      },
      { q: "Le logiciel lit-il les données des presses ?", r: "Non : il ne communique pas avec les presses. Les quantités et les temps se déclarent à la borne d'atelier." },
      Q_REPRISE,
      Q_ECRANS,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Agroalimentaire ══════════════════════════════════════════════════════
  {
    metier: "agroalimentaire",
    slug: "logiciel-gestion-agroalimentaire",
    titre: "Logiciel de gestion agroalimentaire — recettes, lots, DLC, traçabilité, facture 2027",
    h1: "Le logiciel de gestion des entreprises agroalimentaires",
    description:
      "Recettes, production par lots, dates limites, traçabilité amont-aval pour un rappel de produit, étiquettes de lot et facture électronique 2027.",
    chapeau:
      "Produire par lots à partir de recettes, avec les dates limites et la traçabilité qu'exige un rappel de produit.",
    maj: "2026-11-25",
    intro: [
      "Une conserverie, une brasserie, une laiterie ou un traiteur produisent par lots, à partir de recettes. Le jour où un fournisseur rappelle un ingrédient, il faut savoir en quelques minutes quels produits finis l'ont consommé, et chez quels clients ils sont partis.",
      "Dans NØDE OS, les nomenclatures s'appellent des recettes : ingrédients et quantités pour une production donnée. Tous les articles se suivent par lot, matières premières comprises, avec leurs dates limites, et la traçabilité fonctionne dans les deux sens.",
    ],
    usages: [
      { titre: "Des recettes, pas des nomenclatures", texte: "Ingrédients, quantités et rendement : la recette lance la production et calcule les achats." },
      { titre: "Tout par lot, avec dates limites", texte: "Matières premières comprises : d'un produit fini, on remonte aux lots d'ingrédients, et inversement." },
      GPAO,
    ],
    etapes: [
      {
        titre: "La recette, pour une quantité produite",
        texte:
          "La recette décrit les ingrédients pour une quantité donnée — un lot de 100 kg, une cuve de 500 litres. Elle lance la production et sert au calcul des achats.",
        points: ["Ingrédients et quantités", "Pour un lot ou une cuve", "Base du calcul des achats"],
        ecran: {
          genre: "recette",
          produit: "Rillettes de canard — bocal 180 g",
          quantite: "500",
          composants: [
            { composant: "Canard — cuisses", qte: "62 kg" },
            { composant: "Graisse de canard", qte: "14 kg" },
            { composant: "Sel, poivre, épices", qte: "1,8 kg" },
            { composant: "Bocal verre 180 g + capsule", qte: "500" },
          ],
        },
      },
      {
        titre: "La production, ordre par ordre",
        texte:
          "Chaque ordre de fabrication produit un lot. Le produit fini entre en stock sous son propre numéro de lot, et les lots portent leurs dates limites.",
        points: ["Un ordre, un lot", "Dates limites (DLC, DLUO) sur les lots", "Étiquette de lot depuis un modèle"],
        ecran: {
          genre: "ordres",
          lignes: [
            { numero: "MFG-WO-2026-00052", article: "Rillettes de canard — bocal 180 g", qte: 500, debut: "21/10/2026", etat: "Terminé", produit: 500 },
            { numero: "MFG-WO-2026-00053", article: "Terrine de campagne — bocal 200 g", qte: 400, debut: "23/10/2026", etat: "En cours", produit: 160 },
            { numero: "MFG-WO-2026-00054", article: "Confit de canard — boîte 4 cuisses", qte: 240, debut: "27/10/2026", etat: "Non démarré", produit: 0 },
          ],
        },
      },
      {
        titre: "Un rappel de lot en quelques minutes",
        texte:
          "Un lot d'ingrédient tapé dans la traçabilité montre sa réception, les fabrications qui l'ont consommé et les lots de produits finis qui en sont sortis. Du produit fini, on remonte de la même façon aux lots d'ingrédients.",
        points: ["De l'ingrédient au produit fini", "Du produit fini à l'ingrédient", "Ce qui reste en stock"],
        ecran: {
          genre: "tracabilite",
          numero: "LOT-00377",
          article: "Canard — cuisses",
          entrees: [{ quoi: "Réception fournisseur — MAT-PRE-2026-00098", date: "17/10/2026", qte: "120 kg" }],
          sorties: [
            { quoi: "Consommé en fabrication — MFG-WO-2026-00052", date: "21/10/2026", qte: "62 kg" },
            { quoi: "Consommé en fabrication — MFG-WO-2026-00054", date: "27/10/2026", qte: "48 kg" },
          ],
          enStock: "10 kg",
        },
      },
      ETAPE_BORNE,
      {
        titre: "Le tableau de bord",
        texte: "Ce qui reste à encaisser, les retards de paiement, les fabrications en cours et les devis sans réponse, puis les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "27 640 €", combien: 18 },
            { valeur: "2 110 €", combien: 3 },
            { valeur: "4", combien: 4 },
            { valeur: "6 200 €", combien: 2 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00312", client: "Épicerie fine du Port", etat: "Payée", montant: "1 284,00 €" },
            { numero: "ACC-SINV-2026-00311", client: "Restaurant Le Marché", etat: "À encaisser", montant: "642,50 €" },
            { numero: "ACC-SINV-2026-00310", client: "Cave Durand", etat: "En retard", montant: "918,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "pointage", "crm", "mail"],
    voisins: ["plasturgie", "negoce", "atelier"],
    outils: ["verifier-facture"],
    limites: [
      "Pas de plan HACCP ni de relevés de températures : le logiciel trace les lots, pas les contrôles sanitaires.",
      "Pas d'étiquetage nutritionnel ni de gestion des allergènes.",
      "Pas de paie : les présences et les temps se transmettent à votre expert-comptable.",
    ],
    questions: [
      { q: "Peut-on retrouver tous les produits issus d'un lot d'ingrédient ?", r: "Oui : la traçabilité fonctionne dans les deux sens, du lot d'ingrédient vers les produits finis, et du produit fini vers ses ingrédients." },
      { q: "Les dates limites sont-elles suivies ?", r: "Oui : les lots portent leurs dates limites (DLC, DLUO). Les articles du métier sont proposés avec un suivi par lot, matières premières comprises." },
      {
        q: "Une recette peut-elle servir au calcul des achats ?",
        r: "Oui : le calcul des besoins part des commandes, du stock et des recettes, et propose ce qu'il faut produire et acheter.",
      },
      { q: "Peut-on imprimer des étiquettes de lot ?", r: "Oui : l'étiquette de lot se crée en PDF depuis un modèle, sur l'ordre de fabrication." },
      { q: "Le logiciel gère-t-il le plan HACCP ?", r: "Non : il trace les lots et leurs mouvements, pas les contrôles sanitaires ni les relevés de températures." },
      Q_REPRISE,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Carrosserie industrielle ═════════════════════════════════════════════
  {
    metier: "carrosserie-industrielle",
    slug: "logiciel-carrosserie-industrielle",
    titre: "Logiciel carrosserie industrielle — fabrication sur châssis, pesée, homologation",
    h1: "Le logiciel de gestion de la carrosserie industrielle",
    description:
      "Bennes, plateaux, fourgons : fabrication à l'affaire sur châssis, contrôle avant livraison, PV de pesée, déclaration CE, et réparation des véhicules.",
    chapeau:
      "Une carrosserie se fabrique sur le châssis du client, se pèse, s'homologue et se livre. L'atelier répare aussi poids lourds et machines agricoles.",
    maj: "2026-11-25",
    intro: [
      "Un carrossier constructeur fabrique à l'affaire, sur un châssis qu'il ne possède pas : il attend son arrivée, monte la benne, le plateau ou le fourgon, contrôle, pèse, fait homologuer, puis livre. Entre deux fabrications, le même atelier répare des poids lourds et des machines agricoles.",
      "NØDE OS suit les deux. Le dossier de fabrication va de la commande à la livraison — arrivée du châssis, ordre de fabrication, contrôle avant livraison en huit points, pesée, homologation — et produit le PV de pesée, la déclaration CE et le PV de livraison. Le dossier de réparation suit le véhicule jusqu'à sa restitution.",
    ],
    usages: [
      { titre: "La fabrication sur châssis", texte: "Arrivée du châssis, commande et ordre de fabrication, contrôle avant livraison en huit points, pesée et charge utile, homologation." },
      { titre: "Les documents en PDF", texte: "PV de pesée, déclaration CE et PV de livraison se produisent depuis le dossier." },
      { titre: "La réparation", texte: "Poids lourds et machines agricoles se suivent en dossier, avec leur compteur d'heures, jusqu'à la facture." },
    ],
    etapes: [
      {
        titre: "Les fabrications, étape par étape",
        texte:
          "Chaque carrosserie est un dossier qui avance de colonne en colonne : commande, attente du châssis, fabrication, contrôle, livraison. On voit d'un coup d'œil quel châssis manque et quelle benne part cette semaine.",
        points: ["Arrivée du châssis attendue et datée", "Commande et ordre de fabrication liés", "Le dossier suit la carrosserie jusqu'au client"],
        ecran: {
          genre: "dossiers",
          nature: "fabrication",
          cartes: [
            { etape: "commande", titre: "Plateau porte-engins 7,2 m", detail: "Porteur 26 t", client: "Location Martin" },
            { etape: "attente-chassis", titre: "Benne TP 3 côtés acier 14 m³", detail: "Porteur 19 t", client: "TP Durand" },
            { etape: "fabrication", titre: "Fourgon isotherme 20 m³", detail: "Porteur 12 t", client: "Transports Lefort" },
            { etape: "controle", titre: "Benne agricole 18 m³", detail: "Semi-remorque", client: "EARL du Val" },
            { etape: "livre", titre: "Plateau ridelles 6,2 m", detail: "Porteur 19 t", client: "Négoce Morel" },
          ],
        },
      },
      {
        titre: "Contrôle, pesée, homologation",
        texte:
          "Avant la livraison, huit points de contrôle se cochent : fixations et soudures, hydraulique, sécurités, éclairage, essai en charge, finitions, plaques, documents. La pesée donne la tare et la charge utile ; l'homologation garde la référence de son PV.",
        points: ["Contrôle avant livraison en huit points", "Tare et charge utile", "PV de pesée et déclaration CE en PDF"],
        ecran: {
          genre: "controle",
          coches: 6,
          pesee: { ptac: "19 000 kg", tare: "11 840 kg", date: "21/10/2026" },
          homologation: { reference: "RTI-2026-1184", date: "22/10/2026" },
        },
      },
      {
        titre: "La tôlerie et la soudure, pilotées",
        texte:
          "La fabrication passe par la GPAO de la chaudronnerie : gammes, postes, sous-traitance de la peinture ou de la galvanisation, et le planning de l'atelier, semaine par semaine.",
        ecran: PILOTAGE,
      },
      {
        titre: "La réparation des poids lourds et des machines",
        texte:
          "Un poids lourd ou une machine agricole entre en dossier de réparation, avec son compteur d'heures, ses photos à l'arrivée et son chiffrage. Il suit les étapes jusqu'à la restitution, puis la facture.",
        points: ["Compteur d'heures pour les machines", "Photos à l'arrivée au téléphone", "Chiffrage puis devis"],
        ecran: {
          genre: "dossiers",
          nature: "reparation",
          cartes: [
            { etape: "reception", titre: "FG-482-KL", detail: "Poids lourd · tracteur routier", client: "Transports Lefort" },
            { etape: "expertise", titre: "Sans plaque", detail: "Machine agricole · 4 210 h", client: "EARL du Val" },
            { etape: "reparation", titre: "DB-905-QR", detail: "Poids lourd · porteur benne", client: "TP Durand" },
            { etape: "pret", titre: "EK-118-TS", detail: "Utilitaire léger", client: "Négoce Morel" },
          ],
        },
      },
      {
        titre: "Le tableau de bord du carrossier",
        texte:
          "Quatre chiffres pour ce métier : à encaisser, en retard, les fabrications en cours et les véhicules sur parc. En dessous, les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "96 400 €", combien: 8 },
            { valeur: "14 200 €", combien: 2 },
            { valeur: "4", combien: 4 },
            { valeur: "6", combien: 6 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00094", client: "Négoce Morel", etat: "À encaisser", montant: "38 760,00 €" },
            { numero: "ACC-SINV-2026-00093", client: "Transports Lefort", etat: "Payée", montant: "2 418,00 €" },
            { numero: "ACC-SINV-2026-00092", client: "TP Durand", etat: "En retard", montant: "14 200,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "pointage", "crm", "projets"],
    voisins: ["chaudronnerie", "carrosserie", "usinage"],
    outils: ["verifier-facture"],
    limites: [
      "Rien n'est échangé avec l'administration pour l'homologation : les documents se remettent par vos soins.",
      "Les documents à signer sont des modèles types : faites-les relire avant le premier usage.",
      "Pas de paie : les présences et les temps se transmettent à votre expert-comptable.",
    ],
    questions: [
      { q: "Le logiciel gère-t-il la pesée et la charge utile ?", r: "Oui : le dossier de fabrication enregistre la pesée et calcule la charge utile, puis produit le PV de pesée." },
      {
        q: "Peut-on suivre l'arrivée du châssis du client ?",
        r: "Oui : le dossier de fabrication porte la date attendue et la date d'arrivée du châssis, avec ses caractéristiques (numéro de série, PTAC). Une colonne « Attente châssis » les rassemble.",
      },
      {
        q: "Quels documents le logiciel produit-il ?",
        r: "Le PV de pesée, la déclaration CE de conformité et le PV de livraison, en PDF depuis le dossier. Ce sont des modèles types à faire relire avant le premier usage.",
      },
      {
        q: "L'atelier peut-il aussi suivre des réparations ?",
        r: "Oui : poids lourds, utilitaires et machines agricoles entrent en dossier de réparation, avec leur kilométrage ou leur compteur d'heures, jusqu'à la restitution.",
      },
      { q: "Le logiciel transmet-il l'homologation à l'administration ?", r: "Non : il garde la référence du PV et sa date, mais rien n'est échangé avec l'administration." },
      Q_REPRISE,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Autre atelier ════════════════════════════════════════════════════════
  {
    metier: "atelier",
    slug: "logiciel-gestion-atelier",
    titre: "Logiciel de gestion d'atelier — fabrication à la commande, borne, devis, facture 2027",
    h1: "Le logiciel de gestion des ateliers",
    description:
      "Menuiserie, imprimerie, textile, réparation : ordres de fabrication, borne d'atelier, stock, devis et facture électronique 2027, sur une seule base.",
    chapeau:
      "Pour l'atelier qui fabrique à la commande sans se reconnaître dans un métier précis : la fabrication, le stock et la vente au même endroit.",
    maj: "2026-11-25",
    intro: [
      "Une menuiserie, une imprimerie, un atelier textile ou de réparation fabriquent à la commande : un devis, une commande, un passage en atelier, une livraison, une facture. Trop souvent, chaque étape vit dans un outil différent, et l'heure passée en atelier ne revient jamais au devis.",
      "NØDE OS met les quatre au même endroit : l'ordre de fabrication suit la pièce en atelier, la borne compte le temps réellement passé, et le devis accepté devient une facture qui part en électronique. Les écrans dont l'atelier ne se sert pas se masquent d'un geste.",
    ],
    usages: [GPAO, BORNE, DEVIS_FACTURE],
    etapes: [
      {
        titre: "Le devis, ligne par ligne",
        texte:
          "Chaque ligne reprend un article du catalogue, avec sa quantité, son prix et sa remise. Le devis part par e-mail depuis l'ERP ; accepté, il devient une facture sans rien retaper.",
        points: ["Remise par ligne", "Envoi par e-mail depuis l'ERP", "Devis accepté → facture"],
        ecran: {
          genre: "devis",
          numero: "SAL-QTN-2026-00058",
          client: "Cabinet Vasseur",
          lignes: [
            { designation: "Placard sur mesure 2,40 m", qte: 2, prix: 1320 },
            { designation: "Bibliothèque chêne 6 niches", qte: 1, prix: 2150, remise: 5 },
            { designation: "Pose (journée)", qte: 1.5, prix: 560 },
          ],
          tva: 20,
        },
      },
      {
        titre: "La gamme : comment la pièce se fait",
        texte:
          "Débit, usinage sur commande numérique, placage des chants, montage : chaque opération a son poste et ses minutes, le réglage de la machine ne compte qu'une fois. C'est la base du prix et du planning.",
        ecran: {
          genre: "gamme",
          nom: "Placard sur mesure",
          operations: [
            { operation: "Débit des panneaux", poste: "Scie à panneaux", minutes: 25, lot: 1, reglage: false },
            { operation: "Réglage du centre d'usinage", poste: "Centre d'usinage CN", minutes: 20, lot: 1, reglage: true },
            { operation: "Usinage", poste: "Centre d'usinage CN", minutes: 18, lot: 1, reglage: false },
            { operation: "Placage des chants", poste: "Plaqueuse de chants", minutes: 12, lot: 1, reglage: false },
            { operation: "Montage", poste: "Établi", minutes: 45, lot: 1, reglage: false },
          ],
        },
      },
      ETAPE_BORNE,
      {
        titre: "L'atelier dessiné, et sa production rejouée",
        texte:
          "L'atelier se dessine en 3D, machine par machine, avec les ordres en cours. Une simulation rejoue dix jours de production pour voir où ça coince.",
        ecran: ATELIER_3D,
      },
      {
        titre: "Le tableau de bord",
        texte: "Ce qui reste à encaisser, les retards de paiement, les fabrications en cours et les devis sans réponse, puis les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "21 380 €", combien: 7 },
            { valeur: "2 640 €", combien: 1 },
            { valeur: "6", combien: 6 },
            { valeur: "9 870 €", combien: 4 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00133", client: "Cabinet Vasseur", etat: "À encaisser", montant: "6 924,00 €" },
            { numero: "ACC-SINV-2026-00132", client: "Restaurant Le Marché", etat: "Payée", montant: "3 180,00 €" },
            { numero: "ACC-SINV-2026-00131", client: "SCI Les Ormes", etat: "En retard", montant: "2 640,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "pointage", "crm", "projets"],
    voisins: ["usinage", "batiment", "serie"],
    outils: ["verifier-facture", "modele-devis-batiment"],
    limites: LIMITES_INDUSTRIE,
    questions: [
      { q: "Peut-on n'utiliser que la partie devis et facture ?", r: "Oui : le Dirigeant choisit les écrans affichés. Ceux de la fabrication se masquent et se réaffichent d'un geste." },
      {
        q: "Le temps passé en atelier revient-il sur le devis ?",
        r: "Il revient sur l'ordre de fabrication et sur l'affaire : la borne compte le temps de chaque opération, que l'on compare au temps prévu par la gamme.",
      },
      { q: "Peut-on gérer un stock de matières et de fournitures ?", r: "Oui : articles stockés, entrepôts, mouvements, réceptions et bons de livraison font partie des écrans de l'atelier." },
      {
        q: "Le logiciel convient-il à une menuiserie ou une imprimerie ?",
        r: "Oui, c'est le métier « Autre atelier » : la fabrication à la commande, le stock et la vente, sans les réglages propres à l'usinage ou à l'agroalimentaire.",
      },
      Q_REPRISE,
      Q_DONNEES,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Carrosserie & réparation auto ════════════════════════════════════════
  {
    metier: "carrosserie",
    slug: "logiciel-gestion-carrosserie-automobile",
    titre: "Logiciel de gestion carrosserie automobile — chiffrage par chocs, assurance, expert",
    h1: "Le logiciel de gestion des carrosseries automobiles",
    description:
      "Un dossier par véhicule : chiffrage par chocs, assureur, expert et franchise, photos au téléphone, documents à signer, devis, facture électronique 2027.",
    chapeau:
      "De l'arrivée du véhicule à la facture : un dossier, étape par étape, avec la part de l'assureur et celle du client.",
    maj: "2026-11-25",
    intro: [
      "Dans une carrosserie, un véhicule passe par cinq mains : l'accueil, l'expert, l'atelier, la peinture, la restitution. Entre-temps, il faut chiffrer chaque choc, attendre l'accord de l'assureur, séparer la franchise de ce que paie la compagnie, et garder les photos qui prouvent l'état du véhicule à l'arrivée.",
      "NØDE OS ouvre un dossier par véhicule. Le chiffrage se fait choc par choc — tôlerie T1, T2, T3, peinture, ingrédients, pièces neuves ou de réemploi — aux taux de votre atelier. Le dossier garde l'assureur, l'expert et la franchise, les photos prises au téléphone et les documents à signer, puis devient devis et facture.",
    ],
    usages: [
      { titre: "Le chiffrage par chocs", texte: "Pièces, tôlerie, peinture et ingrédients, choc par choc : le devis se construit tout seul." },
      { titre: "Assureur, expert, franchise", texte: "La part de l'assureur et celle du client se calculent, cession de créance comprise." },
      { titre: "Photos et documents", texte: "Photos avant et après prises au téléphone, ordre de réparation et documents à signer en PDF." },
    ],
    etapes: [
      {
        titre: "Les véhicules à l'atelier, étape par étape",
        texte:
          "Chaque véhicule est un dossier qui avance de colonne en colonne : réception, expertise, réparation, prêt, restitué. Le tableau dit qui attend l'expert, ce qui est en cabine de peinture et ce qui peut être rendu.",
        points: ["Un dossier par véhicule", "Kilométrage et code peinture", "Les autres dossiers du même véhicule"],
        ecran: {
          genre: "dossiers",
          nature: "reparation",
          cartes: [
            { etape: "reception", titre: "GH-512-KT", detail: "Peugeot 208 grise", client: "M. Lemoine" },
            { etape: "expertise", titre: "CL-207-MV", detail: "Renault Clio blanche", client: "Mme Hébert" },
            { etape: "expertise", titre: "BV-660-AZ", detail: "Citroën Berlingo", client: "Plomberie Garnier" },
            { etape: "reparation", titre: "EP-834-NX", detail: "Toyota Yaris rouge", client: "M. Caron" },
            { etape: "pret", titre: "DK-391-HJ", detail: "Dacia Sandero bleue", client: "Mme Lefort" },
          ],
        },
      },
      {
        titre: "Le chiffrage, choc par choc",
        texte:
          "Pour chaque zone touchée, la main-d'œuvre se compte en heures aux taux de l'atelier — tôlerie T1, T2, T3, peinture, mécanique —, les ingrédients peinture à l'heure de peinture, et les pièces avec leur référence. Une pièce de réemploi se signale comme telle.",
        points: ["Taux de l'atelier, réglés par le Dirigeant", "Ingrédients peinture à l'heure", "Pièces neuves ou de réemploi"],
        ecran: {
          genre: "chiffrage-carrosserie",
          zone: "Avant gauche",
          mainOeuvre: [
            { nature: "t2", heures: 2.5 },
            { nature: "peinture", heures: 3 },
          ],
          pieces: [
            { reference: "7841.Q6", libelle: "Aile avant gauche", prix: 168 },
            { reference: "6208.R3", libelle: "Optique avant gauche", prix: 95, reemploi: true },
          ],
        },
      },
      {
        titre: "L'assureur, l'expert, la franchise",
        texte:
          "Le dossier garde la compagnie, le numéro de sinistre, l'expert et la date de son passage. Le montant accordé et la franchise séparent ce que paie l'assureur de ce que paie le client, cession de créance comprise.",
        points: ["Montant accordé et franchise", "Cession de créance", "Date de l'accord reçue"],
        ecran: {
          genre: "assurance",
          champs: [
            { libelle: "Assureur", valeur: "Mutuelle régionale" },
            { libelle: "N° de sinistre", valeur: "S-2026-48213" },
            { libelle: "Expert / cabinet", valeur: "Cabinet d'expertise de l'Ouest" },
            { libelle: "Passage de l'expert", valeur: "14/10/2026" },
            { libelle: "Franchise", valeur: "300,00 €" },
            { libelle: "Montant accordé (TTC)", valeur: "1 542,60 €" },
            { libelle: "Accord reçu le", valeur: "15/10/2026" },
            { libelle: "Cession de créance", valeur: "Oui" },
          ],
        },
      },
      {
        titre: "Photos et documents à signer",
        texte:
          "Les photos à l'arrivée et après réparation se prennent au téléphone et se rangent dans le dossier. Le rapport d'expertise, la carte grise et le constat s'y joignent ; l'ordre de réparation, la cession de créance et le PV de restitution se créent en PDF.",
        points: ["Photos prises au téléphone", "Rapport d'expertise et carte grise joints", "Ordre de réparation et PV de restitution"],
        ecran: {
          genre: "documents",
          fichiers: [
            { nom: "Arrivée — avant gauche.jpg", categorie: "Photo avant réparation" },
            { nom: "Rapport S-2026-48213.pdf", categorie: "Rapport d'expertise" },
            { nom: "Carte grise CL-207-MV.pdf", categorie: "Carte grise" },
            { nom: "Ordre de réparation signé.pdf", categorie: "Ordre de réparation" },
            { nom: "Cession de créance signée.pdf", categorie: "Cession de créance" },
          ],
        },
      },
      {
        titre: "Le tableau de bord de la carrosserie",
        texte:
          "Quatre chiffres pour ce métier : à encaisser, en retard, les véhicules sur parc et ceux qui attendent l'expert ou l'assureur. En dessous, les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "18 960 €", combien: 11 },
            { valeur: "2 340 €", combien: 2 },
            { valeur: "8", combien: 8 },
            { valeur: "3", combien: 3 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00256", client: "Mme Lefort", etat: "À encaisser", montant: "1 842,60 €" },
            { numero: "ACC-SINV-2026-00255", client: "Plomberie Garnier", etat: "Payée", montant: "2 316,00 €" },
            { numero: "ACC-SINV-2026-00254", client: "M. Caron", etat: "En retard", montant: "1 120,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "crm", "mail", "pointage"],
    voisins: ["carrosserie-industrielle", "negoce", "atelier"],
    outils: ["verifier-facture"],
    limites: [
      "Les temps ne viennent pas des barèmes des constructeurs : vous les saisissez.",
      "Rien n'est échangé avec les assureurs ni avec les plateformes d'expertise : les documents s'envoient par vos soins.",
      "Les documents à signer sont des modèles types : faites-les relire avant le premier usage.",
    ],
    questions: [
      { q: "Le logiciel gère-t-il la part de l'assurance et la franchise ?", r: "Oui : le dossier sépare ce que paie l'assureur et ce que paie le client, franchise et cession de créance comprises." },
      {
        q: "Comment se fait le chiffrage d'un choc ?",
        r: "Zone par zone : heures de tôlerie T1, T2 ou T3, de peinture et de mécanique aux taux de l'atelier, ingrédients peinture à l'heure de peinture, et pièces avec leur référence et leur prix.",
      },
      {
        q: "Peut-on régler nos propres taux horaires ?",
        r: "Oui : le Dirigeant règle les taux de l'atelier — tôlerie T1, T2, T3, peinture, mécanique — et le prix des ingrédients peinture par heure.",
      },
      { q: "Les photos se prennent-elles au téléphone ?", r: "Oui : elles se prennent depuis le dossier, au téléphone, à l'arrivée et après réparation, et restent rangées avec le véhicule." },
      {
        q: "Le logiciel se connecte-t-il aux plateformes d'expertise ?",
        r: "Non : rien n'est échangé avec les assureurs ni les experts. Leurs informations se saisissent dans le dossier, et les documents s'envoient par vos soins.",
      },
      { q: "Peut-on suivre un véhicule de prêt ?", r: "Oui : le dossier note le véhicule de prêt confié au client, à côté de la restitution prévue." },
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Bâtiment & travaux ═══════════════════════════════════════════════════
  {
    metier: "batiment",
    slug: "logiciel-devis-facture-batiment",
    titre: "Logiciel devis et facture pour le bâtiment — TVA 5,5/10/20 %, chantiers, facture 2027",
    h1: "Le logiciel de devis et de facturation du bâtiment",
    description:
      "Devis aux taux de 5,5, 10 et 20 %, ouvrages et fournitures, chantiers suivis comme des projets, pointage des équipes et facture électronique 2027.",
    chapeau:
      "Chiffrer vite, suivre chaque chantier, savoir qui était où — et être prêt pour la facture électronique de septembre 2027.",
    maj: "2026-11-25",
    intro: [
      "Un artisan ou une PME du bâtiment chiffre le soir, sur des ouvrages qui reviennent d'un chantier à l'autre : une dépose, une chape, une pose de carrelage, une heure de compagnon. La TVA change avec la nature des travaux, et septembre 2027 impose de recevoir des factures électroniques.",
      "Dans NØDE OS, le catalogue s'appelle « Ouvrages & fournitures » : chaque ouvrage se crée une fois, puis se réutilise de devis en devis, avec sa remise et son taux de TVA. Le chantier se suit comme un projet, le temps des équipes se pointe, et la facture part en électronique.",
    ],
    usages: [
      { titre: "Devis aux bons taux", texte: "Ouvrages et fournitures, remises par ligne, TVA à 20, 10 et 5,5 % sur un même devis." },
      { titre: "Le chantier comme un projet", texte: "Tâches, jalons, avancement, planning de l'équipe ; le temps pointé remonte sur le chantier." },
      DEVIS_FACTURE,
    ],
    etapes: [
      {
        titre: "Vos ouvrages, créés une fois",
        texte:
          "Ouvrages, fournitures et main-d'œuvre se rangent dans le catalogue avec leur code, leur famille et leur unité. Ils alimentent ensuite chaque devis : on ne retape plus la même chape d'un chantier à l'autre.",
        points: ["Code, famille, unité", "Fournitures stockées ou non", "Réutilisés dans chaque devis"],
        ecran: {
          genre: "catalogue",
          lignes: [
            { code: "DEP-CARR", designation: "Dépose de carrelage existant", famille: "Démolition", unite: "m²" },
            { code: "CHAPE-5", designation: "Chape de ragréage 5 cm", famille: "Maçonnerie", unite: "m²" },
            { code: "POSE-6060", designation: "Pose carrelage 60 × 60", famille: "Carrelage", unite: "m²" },
            { code: "GRES-6060", designation: "Grès cérame 60 × 60 — fourniture", famille: "Fournitures", unite: "m²" },
            { code: "MO-COMP", designation: "Heure de compagnon", famille: "Main-d'œuvre", unite: "h" },
          ],
        },
      },
      {
        titre: "Le devis de rénovation, au bon taux",
        texte:
          "Chaque ligne reprend un ouvrage, sa quantité, son prix et sa remise ; le devis applique le taux de TVA des travaux et donne la TVA par taux. Envoyé par e-mail depuis l'ERP, il devient facture le jour où le client l'accepte.",
        points: ["TVA 20, 10 ou 5,5 %", "Remise par ligne", "Devis accepté → facture"],
        ecran: {
          genre: "devis",
          numero: "SAL-QTN-2026-00124",
          client: "M. et Mme Caron",
          lignes: [
            { designation: "Dépose de carrelage existant", qte: 18, prix: 22 },
            { designation: "Chape de ragréage 5 cm", qte: 18, prix: 19 },
            { designation: "Pose carrelage 60 × 60", qte: 18, prix: 48 },
            { designation: "Grès cérame 60 × 60 — fourniture", qte: 20, prix: 34, remise: 5 },
          ],
          tva: 10,
        },
      },
      {
        titre: "Le chantier suivi comme un projet",
        texte:
          "Chaque chantier a ses tâches, ses jalons et son avancement sur un Gantt. Le planning de l'équipe dit qui travaille où, et le temps pointé remonte sur le chantier.",
        points: ["Tâches et jalons", "Planning de l'équipe", "Temps pointé par chantier"],
        ecran: GANTT,
      },
      {
        titre: "Les marchés publics du bâtiment",
        texte:
          "Le CRM lit les annonces du BOAMP et garde celles de votre métier, triées par date limite. Un marché intéressant devient une affaire, dont la réponse se suit pas à pas.",
        ecran: { genre: "extrait", cle: "marches" },
      },
      ETAPE_FACTURE_ELECTRONIQUE,
      {
        titre: "Le tableau de bord du lundi",
        texte:
          "Ce qui reste à encaisser, ce qui est en retard, les devis qui attendent une réponse et ce qui a été facturé ce mois-ci : de quoi savoir qui relancer avant de partir sur le chantier.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "32 180 €", combien: 8 },
            { valeur: "4 860 €", combien: 2 },
            { valeur: "41 600 €", combien: 9 },
            { valeur: "18 240 €", combien: 6 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00198", client: "M. et Mme Caron", etat: "À encaisser", montant: "2 641,60 €" },
            { numero: "ACC-SINV-2026-00197", client: "SCI Les Ormes", etat: "Payée", montant: "7 920,00 €" },
            { numero: "ACC-SINV-2026-00196", client: "Mme Hébert", etat: "En retard", montant: "1 680,00 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "projets", "pointage", "crm"],
    voisins: ["chaudronnerie", "atelier", "negoce"],
    outils: ["tva-travaux", "modele-devis-batiment", "verifier-facture"],
    limites: [
      "Pas de métré ni de bibliothèque de prix du marché : vos ouvrages se créent une fois, puis se réutilisent.",
      "Pas de situations de travaux à l'avancement pour l'instant.",
      "Pas de paie : les présences se transmettent à votre expert-comptable.",
    ],
    questions: [
      { q: "Peut-on mettre plusieurs taux de TVA sur un même devis ?", r: "Oui : chaque ligne a son taux (20, 10 ou 5,5 %), et le devis donne la TVA par taux." },
      {
        q: "Faut-il recréer ses ouvrages à chaque devis ?",
        r: "Non : ouvrages, fournitures et main-d'œuvre se créent une fois dans « Ouvrages & fournitures », puis se reprennent dans chaque devis.",
      },
      {
        q: "Le logiciel fait-il les situations de travaux ?",
        r: "Pas pour l'instant : il n'y a pas de facturation à l'avancement. Le devis devient une facture, et un chantier se suit comme un projet.",
      },
      { q: "Peut-on savoir qui a travaillé sur quel chantier ?", r: "Oui : le temps pointé par chacun remonte sur le chantier, et le planning de l'équipe dit qui était où." },
      {
        q: "Que change la facture électronique pour un artisan ?",
        r: "La réception est obligatoire pour toutes les entreprises depuis le 1er septembre 2026. L'émission le devient pour les PME et les micro-entreprises le 1er septembre 2027. NØDE OS fait les deux.",
      },
      Q_REPRISE,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Négoce & commerce ════════════════════════════════════════════════════
  {
    metier: "negoce",
    slug: "logiciel-gestion-negoce",
    titre: "Logiciel de gestion commerciale pour le négoce — stock, livraisons, facture 2027",
    h1: "Le logiciel de gestion du négoce et de la distribution",
    description:
      "Acheter, stocker, livrer, facturer : articles, entrepôts, bons de livraison, réceptions fournisseurs, relances et facture électronique 2027.",
    chapeau:
      "Acheter, stocker, livrer et facturer au même endroit — et relancer les clients qui ne commandent plus.",
    maj: "2026-11-25",
    intro: [
      "Un négociant, un grossiste ou un distributeur gagne sa marge entre deux factures : celle du fournisseur et celle du client. Entre les deux, il faut savoir ce qu'il y a en stock et où, ce qui reste à livrer, ce qui a été reçu, et relancer les clients qui ne commandent plus.",
      "NØDE OS réunit les commandes clients et fournisseurs, le stock par entrepôt, les bons de livraison et les réceptions, puis la facture électronique. Les factures des fournisseurs arrivent en brouillon, lignes et TVA reprises, et le CRM rappelle les clients à relancer.",
    ],
    usages: [
      { titre: "Stock et entrepôts", texte: "Articles stockés, entrepôts (véhicules et dépôts compris), mouvements, réceptions et bons de livraison." },
      { titre: "Les achats", texte: "Commandes et factures fournisseurs ; les factures reçues en électronique arrivent en brouillon, à relire." },
      DEVIS_FACTURE,
    ],
    etapes: [
      {
        titre: "Vos articles, stockés par entrepôt",
        texte:
          "Les articles du négoce sont proposés « stockés » dès leur création : chaque réception les fait entrer, chaque livraison les fait sortir. Un entrepôt peut être un dépôt ou un véhicule.",
        points: ["Articles proposés stockés", "Plusieurs entrepôts", "Mouvements tracés"],
        ecran: {
          genre: "catalogue",
          lignes: [
            { code: "CAB-3G25-50", designation: "Câble souple 3G2,5 — couronne 50 m", famille: "Électricité", unite: "Couronne" },
            { code: "TUB-PER-16", designation: "Tube PER 16 mm — 100 m", famille: "Plomberie", unite: "Rouleau" },
            { code: "GAN-NIT-L", designation: "Gants nitrile taille L — boîte de 100", famille: "Équipement", unite: "Boîte" },
            { code: "VIS-INOX-5", designation: "Vis inox 5 × 50 — boîte de 200", famille: "Quincaillerie", unite: "Boîte" },
          ],
        },
      },
      {
        titre: "Les commandes à livrer",
        texte:
          "Chaque commande client porte sa date de livraison et son état : à livrer et facturer, à facturer, terminée. Le bon de livraison et la facture se créent depuis la commande, d'un bouton.",
        points: ["Date de livraison promise", "« Créer le bon de livraison »", "« Créer la facture »"],
        ecran: {
          genre: "commandes",
          lignes: [
            { numero: "SAL-ORD-2026-00318", client: "Électricité Lebrun", livraison: "24/10/2026", etat: "À livrer et facturer", montant: "2 846,40 €" },
            { numero: "SAL-ORD-2026-00317", client: "Plomberie Garnier", livraison: "23/10/2026", etat: "À facturer", montant: "1 392,00 €" },
            { numero: "SAL-ORD-2026-00316", client: "SCI Les Ormes", livraison: "21/10/2026", etat: "Terminé", montant: "684,00 €" },
          ],
        },
      },
      {
        titre: "Les factures des fournisseurs, reçues en électronique",
        texte:
          "Les factures électroniques de vos fournisseurs arrivent en brouillon : fournisseur reconnu par son SIREN, lignes et TVA reprises. Une personne relit et valide.",
        points: ["Fournisseur reconnu par son SIREN", "Lignes et TVA reprises", "Relue avant validation"],
        ecran: { genre: "extrait", cle: "factures-recues" },
      },
      {
        titre: "Les retards de paiement, relancés",
        texte:
          "Autopilot rassemble ce qui attend une action : factures en retard, devis sans réponse, devis qui expirent. Chaque ligne a son bouton.",
        ecran: AUTOPILOT,
      },
      {
        titre: "Le tableau de bord du négoce",
        texte:
          "Ce qui reste à encaisser, ce qui est en retard, les commandes à livrer et ce qui a été facturé ce mois-ci, puis les dernières factures.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "64 820 €", combien: 23 },
            { valeur: "7 340 €", combien: 4 },
            { valeur: "12", combien: 12 },
            { valeur: "48 960 €", combien: 41 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00487", client: "Électricité Lebrun", etat: "À encaisser", montant: "2 846,40 €" },
            { numero: "ACC-SINV-2026-00486", client: "Plomberie Garnier", etat: "Payée", montant: "1 392,00 €" },
            { numero: "ACC-SINV-2026-00485", client: "Menuiserie Lefort", etat: "En retard", montant: "1 108,80 €" },
          ],
        },
      },
    ],
    logiciels: ["erp", "crm", "autopilot", "mail"],
    voisins: ["agroalimentaire", "batiment", "conseil"],
    outils: ["verifier-facture"],
    limites: [
      "Pas de caisse ni de boutique en ligne.",
      "La déclaration des ventes aux particuliers (e-reporting de 2027) n'est pas encore couverte.",
    ],
    questions: [
      { q: "Les factures fournisseurs électroniques entrent-elles seules ?", r: "Elles arrivent en brouillon, fournisseur reconnu par son SIREN, lignes et TVA reprises : une personne relit et valide." },
      { q: "Peut-on gérer plusieurs entrepôts ?", r: "Oui : dépôts et véhicules peuvent être des entrepôts, avec les mouvements, réceptions et bons de livraison de chacun." },
      {
        q: "Une commande devient-elle bon de livraison puis facture ?",
        r: "Oui : depuis la commande, « Créer le bon de livraison » puis « Créer la facture », sans rien retaper.",
      },
      { q: "Le logiciel a-t-il une caisse ?", r: "Non : il n'y a ni caisse enregistreuse ni boutique en ligne. Il gère la vente entre entreprises, du devis à la facture." },
      {
        q: "Comment relancer les clients qui ne paient pas ?",
        r: "Autopilot liste les factures en retard, chacune avec son bouton de relance ; une automatisation peut aussi relancer les factures échues.",
      },
      Q_REPRISE,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Conseil & services ═══════════════════════════════════════════════════
  {
    metier: "conseil",
    slug: "logiciel-facturation-conseil-services",
    titre: "Logiciel de facturation pour le conseil et les services — devis, temps, facture 2027",
    h1: "Le logiciel de gestion des cabinets et des sociétés de services",
    description:
      "Prestations, devis et factures, affaires suivies dans le CRM, feuilles de temps, comptes rendus de réunion et facture électronique 2027.",
    chapeau:
      "Vendre du temps, le suivre, et garder la trace de ce qui a été décidé — sans stock ni fabrication dans les menus.",
    maj: "2026-11-25",
    intro: [
      "Un cabinet de conseil, une agence, un bureau d'études ou une société informatique vend du temps : des journées, des forfaits, des missions. Ce qu'il faut, c'est un catalogue de prestations, des devis rapides, le temps passé par projet, et la trace de ce qui a été décidé en réunion — pas des écrans de stock.",
      "Avec le métier « Conseil & services », l'ERP parle de prestations et n'affiche ni stock ni fabrication. Les affaires se suivent dans le CRM, les projets et le temps passé dans les Projets, et une réunion enregistrée devient un compte rendu, décisions citées et actions changées en tâches.",
    ],
    usages: [
      { titre: "Prestations, pas articles", texte: "Missions, forfaits, journées : l'ERP parle de prestations, et n'affiche ni stock ni fabrication." },
      { titre: "Le temps passé", texte: "Feuilles de temps par personne et par type d'activité, rattachées aux projets." },
      { titre: "Les réunions", texte: "Une réunion enregistrée devient un compte rendu : décisions citées, actions changées en tâches." },
    ],
    etapes: [
      {
        titre: "Vos prestations",
        texte:
          "Missions, forfaits, journées et heures de support se rangent dans « Prestations », avec leur unité. Elles alimentent les devis et les factures ; aucun écran de stock ne vient encombrer les menus.",
        points: ["Forfait, jour, heure", "Aucun écran de stock", "Réutilisées dans chaque devis"],
        ecran: {
          genre: "catalogue",
          lignes: [
            { code: "AUDIT-ORG", designation: "Audit organisationnel", famille: "Missions", unite: "Forfait" },
            { code: "JOUR-CONSEIL", designation: "Journée de conseil", famille: "Conseil", unite: "Jour" },
            { code: "FORM-INTRA", designation: "Formation intra-entreprise", famille: "Formation", unite: "Jour" },
            { code: "SUPPORT-H", designation: "Assistance à distance", famille: "Support", unite: "Heure" },
          ],
        },
      },
      {
        titre: "Le devis de la mission",
        texte:
          "Chaque ligne reprend une prestation, sa quantité, son prix et sa remise. Envoyé par e-mail depuis l'ERP, le devis accepté devient facture sans rien retaper.",
        ecran: {
          genre: "devis",
          numero: "SAL-QTN-2026-00072",
          client: "Société Garnier",
          lignes: [
            { designation: "Audit organisationnel", qte: 1, prix: 3200 },
            { designation: "Journée de conseil", qte: 4, prix: 850, remise: 10 },
            { designation: "Formation intra-entreprise", qte: 1, prix: 1400 },
          ],
          tva: 20,
        },
      },
      {
        titre: "Les projets et le temps passé",
        texte:
          "Chaque mission devient un projet : tâches, jalons, avancement sur un Gantt. Les feuilles de temps se remplissent par personne et par type d'activité, rattachées au projet.",
        points: ["Gantt des missions", "Feuilles de temps par activité", "Avancement par projet"],
        ecran: GANTT,
      },
      {
        titre: "La réunion devient un compte rendu",
        texte:
          "Une réunion enregistrée, avec le consentement de chacun, devient un compte rendu : décisions citées, actions changées en tâches du projet.",
        points: ["Consentement demandé avant l'enregistrement", "Décisions citées", "Actions changées en tâches"],
        ecran: { genre: "extrait", cle: "compte-rendu" },
      },
      {
        titre: "Le tableau de bord",
        texte:
          "Ce qui reste à encaisser, ce qui est en retard, les devis en attente et ce qui a été facturé ce mois-ci.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "24 380 €", combien: 6 },
            { valeur: "3 150 €", combien: 1 },
            { valeur: "15 600 €", combien: 4 },
            { valeur: "11 940 €", combien: 5 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00064", client: "Société Garnier", etat: "À encaisser", montant: "8 784,00 €" },
            { numero: "ACC-SINV-2026-00063", client: "Cabinet Vasseur", etat: "Payée", montant: "2 040,00 €" },
            { numero: "ACC-SINV-2026-00062", client: "Ets Morel", etat: "En retard", montant: "3 150,00 €" },
          ],
        },
      },
    ],
    logiciels: ["crm", "erp", "projets", "sessions"],
    voisins: ["assurance", "immobilier", "negoce"],
    outils: ["verifier-facture"],
    limites: [
      "Pas de facturation automatique au temps passé : la facture se prépare depuis le devis ou la prestation.",
      "Pas de paie.",
    ],
    questions: [
      { q: "Le stock et la fabrication encombrent-ils les menus ?", r: "Non : le métier « Conseil & services » ne les affiche pas. Ils se réaffichent d'un geste si besoin." },
      {
        q: "Peut-on suivre le temps passé par projet ?",
        r: "Oui : les feuilles de temps se remplissent par personne et par type d'activité, rattachées aux projets.",
      },
      {
        q: "La facture se calcule-t-elle sur le temps passé ?",
        r: "Pas automatiquement : la facture se prépare depuis le devis ou les prestations. Les feuilles de temps servent au suivi du projet.",
      },
      {
        q: "Les réunions peuvent-elles être enregistrées ?",
        r: "Oui, avec le consentement de chacun : la réunion devient un compte rendu, décisions citées et actions changées en tâches.",
      },
      Q_ECRANS,
      Q_DONNEES,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Assurance & courtage ═════════════════════════════════════════════════
  {
    metier: "assurance",
    slug: "logiciel-gestion-cabinet-courtage",
    titre: "Logiciel de gestion pour cabinet de courtage et agence d'assurance — CRM, facture 2027",
    h1: "Le logiciel de gestion des cabinets de courtage et des agences",
    description:
      "CRM des clients et des affaires, relances, messagerie, devis et factures d'honoraires et facture électronique 2027, avec un ERP allégé.",
    chapeau:
      "Suivre ses clients et ses affaires, facturer ses honoraires, sans les écrans d'atelier ni de stock.",
    maj: "2026-11-25",
    intro: [
      "Un agent général, un courtier ou un conseiller en gestion de patrimoine vit de sa relation client : des rendez-vous, des relances à date, des échanges e-mail, et des affaires qui se signent sur plusieurs semaines. Les contrats eux-mêmes restent dans les outils des compagnies ; ce qui manque, c'est le suivi commercial et la facturation du cabinet.",
      "NØDE OS met le CRM au centre : pistes, affaires par étape, relances à échéance, e-mails rattachés à la fiche du client. L'ERP est allégé — prestations, devis, factures d'honoraires, encaissements — et la facture électronique de 2027 est comprise.",
    ],
    usages: [
      { titre: "Le CRM au centre", texte: "Pistes, affaires par étape, relances à échéance, échanges e-mail rattachés à la fiche du client." },
      { titre: "Un ERP allégé", texte: "Prestations, devis, factures et encaissements : rien d'autre dans les menus." },
      DEVIS_FACTURE,
    ],
    etapes: [
      {
        titre: "Les affaires, colonne par colonne",
        texte:
          "Chaque affaire avance de la qualification à la signature, avec son montant attendu et sa prochaine étape. Le tableau dit ce qui peut se conclure ce mois-ci et ce qui attend une proposition.",
        points: ["Montant attendu et échéance", "Prochaine étape sur chaque carte", "Glisser d'une colonne à l'autre"],
        ecran: {
          genre: "affaires",
          colonnes: [
            { etat: "Qualification", cartes: [{ entreprise: "Transports Lefort", etape: "Recenser la flotte", montant: "4 800 €" }] },
            {
              etat: "Proposition",
              cartes: [
                { entreprise: "Boulangerie Morel", etape: "Comparer trois offres", montant: "2 100 €" },
                { entreprise: "SCI Les Ormes", etape: "Envoyer la proposition", montant: "1 650 €" },
              ],
            },
            { etat: "Négociation", cartes: [{ entreprise: "Cabinet Vasseur", etape: "Rendez-vous de signature", montant: "3 400 €" }] },
            { etat: "Gagnée", cartes: [{ entreprise: "Électricité Lebrun", etape: "Mise en place", montant: "2 900 €" }] },
          ],
        },
      },
      {
        titre: "Les échanges, sur la fiche du client",
        texte:
          "Les e-mails échangés avec un client apparaissent sur sa fiche, depuis les boîtes de l'équipe raccordées à NØDE Mail. La relance se pose à date, sur la fiche.",
        points: ["Boîtes de l'équipe dans NØDE Mail", "E-mails rattachés à la fiche", "Relances à échéance"],
        ecran: { genre: "extrait", cle: "messagerie" },
      },
      {
        titre: "Les honoraires du cabinet",
        texte:
          "Le catalogue parle de prestations : audit des contrats, mise en place, conseil annuel. Le devis accepté devient une facture d'honoraires, envoyée par e-mail et suivie jusqu'à l'encaissement.",
        ecran: {
          genre: "devis",
          numero: "SAL-QTN-2026-00044",
          client: "Transports Lefort",
          lignes: [
            { designation: "Audit des contrats de l'entreprise", qte: 1, prix: 950 },
            { designation: "Accompagnement annuel", qte: 1, prix: 1800, remise: 10 },
          ],
          tva: 20,
        },
      },
      {
        titre: "Les relances, sans rien oublier",
        texte:
          "Autopilot rassemble ce qui attend une action : factures en retard, devis sans réponse, devis qui expirent. Chaque ligne a son bouton.",
        ecran: AUTOPILOT,
      },
      {
        titre: "Le tableau de bord du cabinet",
        texte: "Ce qui reste à encaisser, ce qui est en retard, les devis en attente et ce qui a été facturé ce mois-ci.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "9 860 €", combien: 7 },
            { valeur: "1 140 €", combien: 1 },
            { valeur: "8 250 €", combien: 4 },
            { valeur: "6 380 €", combien: 5 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00051", client: "Électricité Lebrun", etat: "Payée", montant: "3 480,00 €" },
            { numero: "ACC-SINV-2026-00050", client: "Transports Lefort", etat: "À encaisser", montant: "3 084,00 €" },
            { numero: "ACC-SINV-2026-00049", client: "Boulangerie Morel", etat: "En retard", montant: "1 140,00 €" },
          ],
        },
      },
    ],
    logiciels: ["crm", "mail", "autopilot", "erp"],
    voisins: ["immobilier", "conseil", "negoce"],
    outils: ["verifier-facture"],
    limites: [
      "Pas de gestion des contrats ni des commissions des compagnies : le logiciel n'est pas un outil métier d'assurance.",
      "Aucune connexion aux extranets des assureurs.",
    ],
    questions: [
      { q: "Le logiciel gère-t-il les contrats d'assurance ?", r: "Non. Il couvre le CRM, la messagerie, les devis et la facturation du cabinet ; les contrats restent dans vos outils de compagnie." },
      {
        q: "Peut-on suivre les relances clients à date ?",
        r: "Oui : une relance se pose à échéance sur la fiche, et la liste des relances se trie par projet et par importance.",
      },
      { q: "Les e-mails se rattachent-ils au client ?", r: "Oui : les échanges avec une adresse apparaissent sur la fiche du client dans le CRM, depuis les boîtes raccordées à NØDE Mail." },
      { q: "Peut-on facturer des honoraires ?", r: "Oui : les honoraires se rangent comme prestations, se mettent sur un devis, puis sur une facture." },
      { q: "Le logiciel se connecte-t-il aux extranets des compagnies ?", r: "Non : aucune connexion n'existe avec les extranets des assureurs." },
      Q_DONNEES,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },

  // ══ Immobilier ═══════════════════════════════════════════════════════════
  {
    metier: "immobilier",
    slug: "logiciel-gestion-agence-immobiliere",
    titre: "Logiciel de gestion pour agence immobilière — CRM, relances, honoraires, facture 2027",
    h1: "Le logiciel de gestion des agences immobilières",
    description:
      "CRM des vendeurs et des acquéreurs, relances, messagerie, devis et factures d'honoraires et facture électronique 2027, avec un ERP allégé.",
    chapeau:
      "Suivre vendeurs et acquéreurs, ne laisser filer aucune relance, facturer ses honoraires — sans écrans d'atelier ni de stock.",
    maj: "2026-11-25",
    intro: [
      "Une agence immobilière, un mandataire ou un chasseur de biens travaille sur la durée : un vendeur rencontré au printemps signe à l'automne, un acquéreur rappelle trois fois avant de visiter. Ce qui se perd, ce sont les relances, les échanges et les contacts du quartier.",
      "NØDE OS met le CRM au centre : vendeurs et acquéreurs en pistes, affaires par étape, relances à échéance, e-mails rattachés à chaque fiche, et la carte de vos contacts. Les avis de valeur et les honoraires se facturent depuis un ERP allégé, facture électronique 2027 comprise.",
    ],
    usages: [
      { titre: "Vendeurs et acquéreurs au même endroit", texte: "Pistes, affaires par étape, relances à échéance, échanges e-mail rattachés à la fiche de chaque contact." },
      { titre: "Un ERP allégé", texte: "Prestations, devis, factures d'honoraires et encaissements : ni stock ni fabrication dans les menus." },
      DEVIS_FACTURE,
    ],
    etapes: [
      {
        titre: "Vos contacts sur la carte",
        texte:
          "Chaque piste a son adresse et sa couleur selon son état — nouvelle, contactée, à entretenir, qualifiée. La carte montre où sont vos vendeurs et vos acquéreurs, à leur adresse.",
        points: ["Pistes placées par adresse", "Couleur selon l'état", "Le secteur d'un coup d'œil"],
        ecran: CARTE,
      },
      {
        titre: "Les affaires, du rendez-vous à la signature",
        texte:
          "Chaque affaire avance de la qualification à la signature, avec son montant attendu et sa prochaine étape : estimation, visite, offre, compromis.",
        ecran: {
          genre: "affaires",
          colonnes: [
            { etat: "Qualification", cartes: [{ entreprise: "M. Lemoine", etape: "Estimation de la maison", montant: "8 500 €" }] },
            {
              etat: "Proposition",
              cartes: [
                { entreprise: "Mme Hébert", etape: "Deuxième visite", montant: "6 200 €" },
                { entreprise: "SCI Les Ormes", etape: "Avis de valeur à remettre", montant: "450 €" },
              ],
            },
            { etat: "Négociation", cartes: [{ entreprise: "M. et Mme Caron", etape: "Offre à transmettre", montant: "9 800 €" }] },
            { etat: "Gagnée", cartes: [{ entreprise: "Mme Lefort", etape: "Compromis signé", montant: "7 400 €" }] },
          ],
        },
      },
      {
        titre: "Les échanges, sur la fiche du contact",
        texte:
          "Les e-mails échangés avec un vendeur ou un acquéreur apparaissent sur sa fiche, et la relance se pose à date.",
        ecran: { genre: "extrait", cle: "messagerie" },
      },
      {
        titre: "Les honoraires, facturés",
        texte:
          "Avis de valeur, honoraires de transaction, accompagnement : le catalogue parle de prestations. Le devis accepté devient une facture, suivie jusqu'à l'encaissement.",
        ecran: {
          genre: "devis",
          numero: "SAL-QTN-2026-00019",
          client: "M. et Mme Caron",
          lignes: [
            { designation: "Avis de valeur", qte: 1, prix: 150 },
            { designation: "Honoraires de transaction — maison", qte: 1, prix: 8166.67 },
          ],
          tva: 20,
        },
      },
      {
        titre: "Le tableau de bord de l'agence",
        texte: "Ce qui reste à encaisser, ce qui est en retard, les devis en attente et ce qui a été facturé ce mois-ci.",
        ecran: {
          genre: "tableau-de-bord",
          chiffres: [
            { valeur: "21 450 €", combien: 4 },
            { valeur: "450 €", combien: 1 },
            { valeur: "16 600 €", combien: 3 },
            { valeur: "17 980 €", combien: 3 },
          ],
          factures: [
            { numero: "ACC-SINV-2026-00027", client: "Mme Lefort", etat: "Payée", montant: "8 880,00 €" },
            { numero: "ACC-SINV-2026-00026", client: "M. et Mme Caron", etat: "À encaisser", montant: "9 980,00 €" },
            { numero: "ACC-SINV-2026-00025", client: "SCI Les Ormes", etat: "En retard", montant: "450,00 €" },
          ],
        },
      },
    ],
    logiciels: ["crm", "mail", "autopilot", "erp"],
    voisins: ["assurance", "conseil", "batiment"],
    outils: ["verifier-facture"],
    limites: [
      "Pas de gestion des mandats ni de registre des mandats : le logiciel n'est pas un outil de transaction immobilière.",
      "Pas de gestion locative ni de copropriété : ni baux, ni quittances, ni comptes des mandants.",
      "Aucune diffusion des annonces vers les portails immobiliers.",
    ],
    questions: [
      { q: "Le logiciel diffuse-t-il mes annonces ?", r: "Non. Il couvre le CRM, la messagerie, les devis et la facturation de l'agence ; les annonces restent dans votre logiciel de transaction." },
      {
        q: "Peut-on suivre les vendeurs et les acquéreurs ?",
        r: "Oui : chacun est une piste, avec ses échanges, ses relances à date et ses affaires. La carte les place à leur adresse.",
      },
      { q: "Le logiciel tient-il le registre des mandats ?", r: "Non : il n'y a ni mandats ni registre. Ils restent dans votre logiciel de transaction." },
      { q: "Peut-on facturer un avis de valeur ou des honoraires ?", r: "Oui : ils se rangent comme prestations, se mettent sur un devis, puis sur une facture." },
      { q: "Gère-t-il la location et la copropriété ?", r: "Non : ni baux, ni quittances, ni comptes des mandants." },
      Q_DONNEES,
      Q_INSTALLATION,
      Q_FACTURE,
    ],
  },
];

/**
 * Le menu « Métiers » de l'en-tête (23/10/2026), par familles : demande de
 * Matthias, « fais un sous-menu pour avoir les secteurs ». Deux colonnes de
 * hauteur voisine (sept et six). Chaque page y entre une fois — les essais le
 * vérifient —, dans l'ordre du catalogue.
 */
export const FAMILLES_DU_MENU: ReadonlyArray<{ libelle: string; metiers: readonly PageMetier["metier"][] }> = [
  {
    libelle: "Industrie et fabrication",
    metiers: ["usinage", "chaudronnerie", "serie", "plasturgie", "agroalimentaire", "carrosserie-industrielle", "atelier"],
  },
  {
    libelle: "Chantiers, commerce et services",
    metiers: ["batiment", "carrosserie", "negoce", "conseil", "assurance", "immobilier"],
  },
];

export function pageMetierParSlug(slug: string): PageMetier | undefined {
  return PAGES_METIERS.find((p) => p.slug === slug);
}

export function pageDuMetier(metier: IdMetier): PageMetier | undefined {
  return PAGES_METIERS.find((p) => p.metier === metier);
}
