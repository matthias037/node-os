/**
 * NØDE CAD, tel que la page /cad le présente.
 *
 * ── Ce que ce fichier s'interdit ────────────────────────────────────────────
 *
 * Aucune fonction que le logiciel n'a pas (`docs/brief-vitrine.md` §0). Ce qui
 * est en préparation est rangé dans `NE_FAIT_PAS_ENCORE`, et la page le dit.
 *
 * Les installateurs suivent ce qui est CONSTRUIT : nom, taille et empreinte se
 * reportent depuis la sortie de `ops/node-cad/publier.sh`, jamais à la main
 * d'après une construction précédente. Tant qu'une taille est `null`, la page
 * ne l'affiche pas.
 */

export interface InstallateurCad {
  fichier: string;
  tailleOctets: number | null;
  sha256: string | null;
  systemeMinimum: string;
  architectures: string;
}

/** L'accroche, sous le nom, dans le menu Logiciels et sur /logiciels. */
export const ACCROCHE_NODE_CAD = "La CAO 3D paramétrique, gratuite et open source";

export const NODE_CAD = {
  nom: "NØDE CAD",
  version: "0.40.0-rc.1",
  signee: false,
  depot: "https://github.com/matthias037/node-cad",
  licence: "Apache-2.0",
  licenceUrl: "https://www.apache.org/licenses/LICENSE-2.0",
  /** L'application web, servie par Caddy depuis le serveur (`Caddyfile.commun`). */
  application: "/cad/app/",
  /**
   * Aucun installateur proposé : NØDE CAD ne s'utilise que dans le navigateur tant que les
   * licences de publication des applications ne sont pas en place (décision de Matthias,
   * 25/10/2026). Le DMG 0.21.0-rc.3 reste sur le serveur, plus annoncé. Un installateur revient
   * ici avec la sortie de `ops/node-cad/publier.sh` (nom, taille, empreinte).
   */
  mac: null as InstallateurCad | null,
  windows: null as InstallateurCad | null,
} as const;

/** Servi par Caddy, et seulement à un compte NØDE CAD (`/api/cad/autorisation`). */
export function urlInstallateur(fichier: string): string {
  return `/cad/telechargements/${fichier}`;
}

/** Les quatre temps d'une pièce, de l'esquisse au fichier. */
export const ETAPES: Array<{ numero: string; titre: string; texte: string }> = [
  {
    numero: "01",
    titre: "Esquisser",
    texte: "Lignes, arcs, splines et texte, avec des contraintes et des cotes résolues par le solveur du logiciel.",
  },
  {
    numero: "02",
    titre: "Construire",
    texte: "Extrusion, révolution, balayage, lissage, congés, chanfreins, coques, perçages et filetages.",
  },
  {
    numero: "03",
    titre: "Assembler",
    texte: "Composants, liaisons, études de mouvement, contrôle des interférences et propriétés de masse.",
  },
  {
    numero: "04",
    titre: "Échanger",
    texte: "Import et export STEP, IGES, 3MF, STL, OBJ et glTF, pour l'atelier, l'impression 3D ou un client.",
  },
];

export const FAIT: string[] = [
  "Pièces paramétriques : changez une cote, tout l'historique se reconstruit",
  "Paramètres nommés et configurations, avec des expressions en unités",
  "Tôlerie : bords, ourlets, dépliés",
  "Assemblages avec liaisons et contrôle des interférences",
  "Export STEP pour l'usinage et la sous-traitance",
  "FAO 2,5 axes : surfaçage, contour, poche et perçage, simulation d'usinage avec contrôle des collisions, G-code Fanuc, Haas ou Grbl",
  "Mise en plan 2D : vues de face, de dessus, de côté et isométrique, cotes d'encombrement, de perçages et des esquisses, cartouche, export PDF, SVG et DXF",
  "S'ouvre dans le navigateur, sans installation ni compte",
  "Un serveur MCP dans son code source, pour piloter le logiciel avec votre propre agent",
];

/**
 * NØDE IA dans NØDE CAD : la seule partie payante (décision de Matthias,
 * 24/10/2026). Un abonnement À PART de NØDE OS, payé par une adresse.
 *
 * ⚠️  `prixCentimes` est ce que la page AFFICHE ; ce que Stripe encaisse vient
 *     de `STRIPE_PRICE_NODE_CAD_IA`. `/api/cad/abonnement` compare les deux et
 *     ferme la caisse en cas d'écart, comme `/api/stripe/checkout`.
 *
 * Les plafonds tiennent le coût de Mistral sous le prix : au tarif de
 * `mistral-large-latest` (Large 3, relevé dans la console Mistral le 24/10/2026 : 0,43 € le
 * million de jetons lus, 1,28 € le million écrits ; Medium : 1,28 € et 6,38 €), un mois plein
 * coûte au plus 6 × 0,43 + 0,6 × 1,28 ≈ 3,35 €, pour 29 € encaissés. Une question d'assemblage
 * réussie lit 15 000 à 20 000 jetons (banc du 24/10/2026) : environ un centime.
 */
export const IA_NODE_CAD = {
  nom: "NØDE IA",
  prixMensuelHT: 29,
  prixCentimes: 2900,
  devise: "eur",
  /** Par mois d'abonnement. */
  plafondAbonnement: { jetonsEntree: 6_000_000, jetonsSortie: 600_000, pagesOcr: 300 },
  /** Par mois d'essai : de quoi juger, pas de quoi travailler gratuitement. */
  plafondEssai: { jetonsEntree: 600_000, jetonsSortie: 60_000, pagesOcr: 30 },
  /**
   * Les modèles que l'application peut demander ; le premier par défaut, et celui qui répond à
   * toute autre demande. Large seulement (décision de Matthias, 24/10/2026 : « pas le
   * Medium ») : Medium 3.5 coûte trois fois plus en lecture et cinq fois plus en écriture.
   */
  modeles: ["mistral-large-latest"],
  /**
   * NØDE IA regarde ce qu'elle a construit (formes libres, assemblages) : un rendu propre du
   * modèle en deux vues avant de conclure (`ia-aide.ts`, VISION). Environ 800 jetons par vue.
   * `NODE_CAD_IA_VISION=1` ou `0` le force (banc d'essai).
   *
   * Éteinte : banc du 25/10/2026, 6 tâches × 2 séries avec et sans, Mistral Large. Le rendu a
   * été regardé 8 fois sur 12 et n'a mené qu'à une correction (un siège de kayak) ; une pince
   * mal formée a été « validée » sur l'image ; 6 résultats sans interférence sur 12 contre 7
   * sans vision, pour 15 % de jetons en plus. Les contrôles chiffrés (check, measure,
   * inspect.machining) font le travail ; à réessayer avec un modèle qui voit mieux en 3D.
   */
  vision: false,
  /** Une réponse ne dépasse pas ce nombre de jetons écrits. */
  jetonsParReponse: 4_000,
  /**
   * Tours d'outils au plus pour une question : au-delà, NØDE IA s'arrête et demande s'il faut
   * continuer, sans appeler Mistral. Chaque tour renvoie toute la conversation ; un modèle qui
   * boucle sur une erreur (banc du 24/10/2026 : 24 tours, ~486 000 jetons pour un voilier) ne
   * doit pas vider un forfait en une question.
   */
  toursParQuestion: 12,
  /** Combien de jours d'essai `ops/node-cad/accorder-essai.sh` accorde sans autre précision. */
  joursEssai: 14,
} as const;

/** Ce que fait NØDE IA, sur la page /cad : rien qui ne soit construit. */
export const IA_FAIT: string[] = [
  "Lit vos photos de pièces et de plaques machine, et relève les cotes de vos plans : sur un plan scanné, vérifiez son relevé",
  "Lit vos tableaux Excel et vos programmes CN (Fanuc, Siemens, Heidenhain, GRBL…)",
  "Modifie la pièce ouverte quand vous lui parlez : cotes, paramètres, fonctions",
  "Mesure et vérifie ce qu'il fait, et répond en français, pour l'atelier",
  "Programme l'usinage quand vous le lui demandez : montage, outil, opération, simulation sans collision et G-code",
  "Fait la mise en plan de la pièce quand vous la lui demandez, avec son cartouche",
];

export const NE_FAIT_PAS_ENCORE: string[] = [
  "Dans la mise en plan : coupes, vues de détail, nomenclature et cotes posées à la main, en préparation",
  "La FAO 3 axes en surfaces gauches, le 4 et le 5 axes : en préparation",
  "La création complète d'une pièce à partir d'un plan, par l'IA, en préparation",
  "La simulation par éléments finis",
  "L'ouverture des fichiers natifs SolidWorks ou CATIA : passez par le STEP",
  "Les versions à installer, pour Mac et Windows : la version web en attendant",
];

export const QUESTIONS: Array<{ question: string; reponse: string }> = [
  {
    question: "NØDE CAD est-il vraiment gratuit ?",
    reponse:
      "Oui. Le logiciel est gratuit et son code est publié sous licence Apache 2.0 : vous pouvez l'utiliser pour un usage personnel ou professionnel, sans abonnement ni limite de pièces. Vous pouvez y brancher gratuitement votre propre IA.",
  },
  {
    question: "Faut-il un compte ou une installation ?",
    reponse:
      "Ni l'un ni l'autre pour la CAO : NØDE CAD s'ouvre directement dans un navigateur récent qui prend en charge WebGPU ou WebGL 2, sur Mac, Windows ou Linux. Aucun compte n'est demandé.",
  },
  {
    question: "Quels formats de fichiers NØDE CAD lit-il et écrit-il ?",
    reponse:
      "STEP et IGES pour échanger avec les autres logiciels de CAO et les ateliers, 3MF et STL pour l'impression 3D, OBJ et glTF pour la visualisation, et son propre format de conception.",
  },
  {
    question: "Peut-il remplacer SolidWorks ou Fusion ?",
    reponse:
      "Pour des pièces et des assemblages simples à moyens, souvent. Il n'a pas encore de simulation par éléments finis, et sa mise en plan ne fait pas encore les coupes ni la nomenclature : comparez avec la liste de ce qu'il ne fait pas encore avant de basculer un bureau d'études.",
  },
  {
    question: "Comment une IA modélise-t-elle avec moi ?",
    reponse:
      "Vous branchez votre propre IA : dans NØDE CAD ouvert dans le navigateur, Aide, puis Connecter des assistants IA, donne une adresse MCP secrète à coller dans Claude ou dans toute IA compatible MCP. L'IA construit, mesure et modifie la pièce dans votre onglet, avec les mêmes commandes que vos clics. C'est gratuit chez nous : l'IA reste la vôtre, avec votre propre compte.",
  },
  {
    question: "Quel est le lien avec NØDE OS ?",
    reponse:
      "NØDE CAD est publié par l'éditeur de NØDE OS, le logiciel de gestion des PME. Les deux sont indépendants : NØDE CAD ne demande pas d'espace NØDE OS et n'y envoie aucune donnée.",
  },
];

/**
 * La tuile de NØDE CAD parmi les outils gratuits (`/outils`) et sur les pages
 * des métiers qui dessinent des pièces. Elle mène à /cad, pas à l'application :
 * la page dit ce que le logiciel fait et ne fait pas avant qu'on l'ouvre.
 */
export const TUILE_NODE_CAD = {
  href: "/cad",
  badge: "Conception 3D",
  h1: "Dessiner une pièce en 3D, gratuitement",
  chapeau:
    "NØDE CAD, logiciel de CAO open source : esquisses cotées, pièces, assemblages et export STEP, directement dans le navigateur.",
} as const;

/** Les pages métier (`config/pages-metiers`) où l'on dessine des pièces mécaniques. */
export const PAGES_METIERS_AVEC_NODE_CAD: string[] = [
  "logiciel-gestion-usinage",
  "logiciel-gestion-chaudronnerie-metallerie",
  "logiciel-gestion-production-assemblage",
  "logiciel-gestion-plasturgie",
  "logiciel-carrosserie-industrielle",
  "logiciel-gestion-atelier",
];
