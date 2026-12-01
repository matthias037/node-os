import type { Question } from "@/config/vitrine";
import { AUDIENCES, COUT_MESSAGE, COUT_REDACTION, ETAPES_MAX, PLAFOND_JOUR_DEFAUT } from "@/config/growth";
import { COUT_ETUDE } from "@/config/marketseek";
import { AUDIO_TAILLE_MAX, CREDITS_ANALYSE, CREDITS_PAR_MINUTE_AUDIO } from "@/config/sessions";

const MO_AUDIO = Math.round(AUDIO_TAILLE_MAX / (1024 * 1024));

/**
 * Le contenu de vente de chaque page `/logiciels/<id>`.
 *
 * Demande de l'éditeur (16/10/2026) : « j'aimerais bien que les pages qui
 * décrivent les logiciels soient plus jolies et détaillées sur ce que fait et
 * propose le logiciel en détail, soient vraiment vendeuses ».
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA RÈGLE DE LA VITRINE S'APPLIQUE ICI MOT POUR MOT (`docs/brief-vitrine.md`)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * On ne présente QUE ce qui est en production ET ouvert à tous les clients.
 * Une fonction ouverte au seul espace de l'éditeur (un
 * réglage `…_ESPACES`) n'a rien à faire ici : la page porte le SIRET de
 * l'éditeur (art. L121-2 du code de la consommation). Chaque fonction ci-dessous
 * a été relevée le 16/10/2026 dans le code ET dans le fil des nouveautés
 * (`config/nouveautes.ts`, qui applique la même règle) — le commentaire au-dessus
 * de chaque logiciel dit où.
 *
 * ⚠️  Écartées volontairement le 16/10/2026, parce que fermées aux clients :
 *     le tableau de bord d'un marché et l'explication des marchés par
 *     l'assistant, « Ajouter à l'agenda » dans NØDE Mail, la réception
 *     Microsoft 365 et les boîtes Outlook.com, le rangement des documents dans
 *     Drive / OneDrive / Dropbox, la lecture des dossiers par l'assistant,
 *     l'affichage des rendez-vous, WhatsApp pour l'équipe, l'import des
 *     contacts. NØDE Discussions est « bientôt » au catalogue : pas de page.
 *
 * ⚠️  Depuis le 25/11/2026, NØDE OS ne se vend plus en ligne : il s'installe
 *     chez le client, sur devis, après une démonstration gratuite. Aucun texte
 *     d'ici ne cite donc un forfait, un prix de NØDE OS, un abonnement, un
 *     essai ni une inscription — et aucun n'avance un délai ou un prix
 *     d'installation : c'est le devis qui les dit. Testé.
 *
 * Interdits, testés (`tests/pages-logiciels.test.mts`) : « agréé » ou
 * « certifié » pour NØDE OS, la paie (« bulletin »), les superlatifs, un nombre
 * de logiciels ou d'écrans écrit en toutes lettres (il se COMPTE).
 *
 * ── La forme ────────────────────────────────────────────────────────────────
 *
 * Peu de texte par bloc (une phrase, quelques mots de titre), des tuiles, des
 * écrans. Chaque écran montré est un extrait de `components/vitrine/ecrans.tsx`
 * — le dessin d'un écran réel, avec des données d'exemple — jamais la capture
 * d'un espace client. Un logiciel sans écran n'en emprunte pas un autre.
 */

/** Les extraits d'écran, par clé. La table qui les dessine est dans `components/vitrine/extraits.tsx`. */
export const CLES_EXTRAITS = [
  "affaires",
  "marches",
  "registre",
  "devis",
  "lignes",
  "tableau",
  "facture-electronique",
  "factures-recues",
  "atelier",
  "besoins",
  "salaries",
  "conges",
  "planning",
  "messagerie",
  "tri",
  "assistant",
  "compte-rendu",
  "automatisation",
  "etude",
  "sequence",
  "borne",
  "discussion",
] as const;

export type CleExtrait = (typeof CLES_EXTRAITS)[number];

/** Les icônes des tuiles, par clé. La table est dans `components/vitrine/icones.ts`. */
export const CLES_ICONES = [
  "tableau",
  "carte",
  "registre",
  "marche",
  "relance",
  "fiche",
  "mail",
  "import",
  "recherche",
  "assistant",
  "devis",
  "facture",
  "tva",
  "fec",
  "stock",
  "usine",
  "planning",
  "besoins",
  "lot",
  "qualite",
  "sous-traitance",
  "document",
  "metier",
  "salarie",
  "conge",
  "presence",
  "frais",
  "organisation",
  "projet",
  "temps",
  "jalon",
  "boite",
  "tri",
  "horloge",
  "piece-jointe",
  "signature",
  "cle",
  "web",
  "niveaux",
  "partage",
  "effacement",
  "micro",
  "consentement",
  "citation",
  "suite",
  "pdf",
  "alerte",
  "repetition",
  "envoi",
  "apercu",
  "source",
  "synthese",
  "audience",
  "arret",
  "desinscription",
  "badge",
  "machine",
  "nuit",
  "telephone",
  "groupe",
] as const;

export type CleIcone = (typeof CLES_ICONES)[number];

export interface Fonction {
  titre: string;
  /** Une phrase. */
  texte: string;
  icone: CleIcone;
}

/** Une fonction mise en avant, avec son écran à côté. */
export interface Vitrine {
  titre: string;
  texte: string;
  /** Trois points au plus, courts. */
  points: string[];
  ecran: CleExtrait;
  /**
   * Une VRAIE capture du logiciel (21/10/2026, demande de Matthias), prise sur
   * l'espace de démonstration — données fictives. Montrée à la place de
   * l'écran dessiné quand elle existe.
   */
  capture?: Capture;
}

export interface Capture {
  /** Sous `public/`, ex. `/images/logiciels/crm-carte.webp` (1512 × 781). */
  src: string;
  /** Ce que montre l'image, pour qui ne la voit pas. */
  alt: string;
}

export interface Moment {
  /** « 8 h 30 », « Le lundi »… */
  moment: string;
  titre: string;
  texte: string;
}

/** Ce qui relie ce logiciel à un autre — une phrase qu'on peut pointer dans le code. */
export interface Lien {
  vers: string;
  texte: string;
}

export interface PageLogiciel {
  /** La promesse, en une phrase : le sous-titre du héros. */
  promesse: string;
  /** Trois ou quatre pastilles sous la promesse : ce qu'il fait, en deux mots. */
  pastilles: string[];
  /** Le premier au centre du héros ; les deux suivants en éventail, sur un grand écran. */
  ecrans: CleExtrait[];
  /** Ce que ça règle : l'agacement, puis ce qui change. */
  problemes: Array<{ avant: string; apres: string }>;
  fonctions: Fonction[];
  vitrines: Vitrine[];
  journee: Moment[];
  liens: Lien[];
  questions: Question[];
  /** Ce qu'il ne fait pas : dit sur la page, replié. */
  limites: string[];
}

export const PAGES_LOGICIELS: Record<string, PageLogiciel> = {
  // ── CRM ─────────────────────────────────────────────────────────────────
  // Relevé : `config/crm.ts` (états, colonnes, importance des relances),
  // `components/crm/fiche.tsx`, `components/crm/carte-pistes.tsx`,
  // `components/crm/registre-de-la-fiche.tsx`, `components/crm/marches/`,
  // `lib/atelier/outils/` (tableaux, activite, registre-autour, web).
  // Marchés publics et « Compléter » : `MARCHES_PUBLICS_ESPACES`, ouverts à
  // tous le 12/10/2026 (nouveautés). ⚠️  PAS le tableau de bord d'un marché ni
  // l'explication des marchés par l'assistant (`MARCHES_TABLEAU_ESPACES`).
  // ⚠️  PAS « Créer un devis » depuis une affaire : le pont CRM → ERP n'est pas
  // allumé sur tous les sites (note du 13/10/2026).
  crm: {
    promesse:
      "Vos pistes, vos affaires et vos relances au même endroit, sur des tableaux qu'on fait glisser — et un assistant qui trouve de nouveaux clients avec vous.",
    pastilles: ["Affaires en colonnes", "Carte des pistes", "Marchés publics", "Registre de l'État"],
    ecrans: ["affaires", "marches", "registre"],
    problemes: [
      {
        avant: "Les prospects sont dans un tableur, les relances dans un carnet, les échanges dans la boîte de quelqu'un.",
        apres: "Une fiche par piste, avec ses relances, ses notes et ses e-mails retrouvés d'eux-mêmes.",
      },
      {
        avant: "Vous ne savez pas combien pèsent les affaires en cours, ni lesquelles traînent.",
        apres: "Le tableau des affaires montre le montant de chaque colonne, d'un coup d'œil.",
      },
      {
        avant: "Trouver de nouveaux clients près de chez vous prend des soirées entières.",
        apres: "L'assistant cherche au registre de l'État et au BOAMP, et écarte ceux que vous connaissez déjà.",
      },
    ],
    fonctions: [
      { titre: "Affaires en tableau", texte: "Sept colonnes, de la qualification à la signature ; une affaire se glisse de l'une à l'autre.", icone: "tableau" },
      { titre: "Pistes qualifiées", texte: "Six états, une origine, un secteur ; une piste devient une affaire d'un bouton.", icone: "fiche" },
      { titre: "Relances colorées", texte: "Rouge, orange ou bleu selon l'importance, triées par affaire ou par piste.", icone: "relance" },
      { titre: "La carte de vos pistes", texte: "Sur le plan de l'IGN, par état ou par couleur, avec zoom continu.", icone: "carte" },
      { titre: "« Compléter » depuis le registre", texte: "Activité, effectif, dirigeants, adresse du siège : lus au registre officiel, sans IA.", icone: "registre" },
      { titre: "Marchés publics", texte: "Les appels d'offres du BOAMP triés d'après votre métier ; suivre un marché en fait une affaire.", icone: "marche" },
      { titre: "Les e-mails sur la fiche", texte: "Les messages échangés avec l'adresse d'une piste s'y retrouvent, au droit de chacun.", icone: "mail" },
      { titre: "Une liste Excel en pistes", texte: "Déposez-la dans l'assistant : il associe les colonnes, écarte les doublons, attend votre accord.", icone: "import" },
      { titre: "Prospecter autour d'un lieu", texte: "« Le bâtiment à 10 km de Bayeux » : le registre de l'État, moins ceux déjà dans votre CRM.", icone: "recherche" },
    ],
    vitrines: [
      {
        titre: "Le tableau qui dit où en sont vos ventes",
        texte: "Chaque affaire porte son montant, son échéance et sa prochaine étape. Le haut de chaque colonne en fait le total.",
        points: [
          "Qualification, Démonstration, Proposition, Négociation, Prête à conclure, Gagnée, Perdue",
          "Une affaire perdue garde son motif : on sait pourquoi",
          "Liste ou tableau, au bureau comme au doigt",
        ],
        ecran: "affaires",
        capture: { src: "/images/logiciels/crm-affaires.webp", alt: "Le tableau des affaires du CRM : colonnes Qualification, Démonstration, Proposition, Négociation, avec montant et échéance de chaque affaire" },
      },
      {
        titre: "Les marchés publics de votre métier, sans les chercher",
        texte: "Les annonces du BOAMP arrivent triées d'après votre métier. Un clic les suit, un autre les écarte.",
        points: [
          "Suivre un marché crée l'affaire, avec les huit étapes de la réponse",
          "L'acheteur, ses marchés passés, et qui gagne le plus souvent dans votre métier",
          "Une pastille signale les nouveaux marchés et les avis rectifiés",
        ],
        ecran: "marches",
        capture: { src: "/images/logiciels/crm-marches.webp", alt: "Les marchés publics triés pour un métier de métallerie et serrurerie : 71 marchés ouverts, 14 qui ferment cette semaine, avec leur date limite" },
      },
      {
        titre: "Vos clients sur la carte, votre tournée en tête",
        texte: "Chaque piste se place d'elle-même, à son adresse, sur le plan de l'IGN. Vous voyez où sont vos prospects chauds avant de prendre la route.",
        points: [
          "Par état ou par couleur : on repère d'un coup d'œil qui relancer",
          "Les pistes proches se regroupent, le zoom les sépare",
          "Une adresse saisie suffit : rien à placer à la main",
        ],
        ecran: "affaires",
        capture: { src: "/images/logiciels/crm-carte.webp", alt: "La carte des pistes du CRM en Normandie, colorées par état : nouvelle, contactée, à entretenir, qualifiée" },
      },
      {
        titre: "Une fiche remplie d'un clic, depuis le registre de l'État",
        texte: "« Compléter » cherche l'entreprise au registre officiel et dit, avant d'écrire, ce qu'il va ajouter.",
        points: [
          "Seuls les champs vides se remplissent : rien de ce que vous avez saisi n'est écrasé",
          "Aucun crédit, aucune IA",
        ],
        ecran: "registre",
      },
    ],
    journee: [
      { moment: "8 h 30", titre: "Les relances du jour", texte: "En rouge, ce qui presse ; chaque relance dit à quelle affaire elle se rattache." },
      { moment: "9 h", titre: "Un nouveau marché", texte: "La pastille du menu signale un appel d'offres de votre métier. Vous le suivez." },
      { moment: "11 h", titre: "Une piste qualifiée", texte: "Après l'appel, la piste devient une affaire, avec son montant et son échéance." },
      { moment: "14 h", titre: "De nouveaux prospects", texte: "« Les menuiseries à 20 km » : l'assistant propose celles que vous ne connaissez pas." },
      { moment: "17 h", titre: "Le point des ventes", texte: "Le tableau des affaires, colonne par colonne, avec leurs totaux." },
    ],
    liens: [
      { vers: "erp", texte: "Entreprises et interlocuteurs sont le même carnet que vos devis et vos factures ; la fiche montre les commandes du client et leur fabrication." },
      { vers: "mail", texte: "Les e-mails échangés avec une piste apparaissent sur sa fiche ; un expéditeur inconnu vous est proposé comme piste." },
      { vers: "sessions", texte: "Un futur client évoqué en réunion devient une piste, depuis le compte rendu." },
      { vers: "growth", texte: "Vos pistes et vos affaires immobiles deviennent l'audience d'une séquence de relance." },
    ],
    questions: [
      {
        q: "Un commercial voit-il les pistes de ses collègues ?",
        r: "Non. Un commercial voit les pistes dont il est le commercial — celles qu'il crée lui sont attribuées d'office. Le Dirigeant voit tout, et l'écran de l'équipe dit ce que chaque rôle laisse voir.",
      },
      {
        q: "D'où viennent les marchés publics ?",
        r: "Du BOAMP, où sont publiées les annonces officielles des marchés publics. Le CRM les trie d'après votre métier ; suivre un marché crée une affaire avec les étapes de la réponse. L'assistant peut résumer un avis, mais seul l'avis officiel fait foi, et aucune réponse n'est déposée à votre place.",
      },
      {
        q: "Puis-je reprendre mon fichier de prospects ?",
        r: "Oui. Déposez votre tableur dans l'assistant du CRM : il associe ses colonnes aux champs d'une piste, signale les fiches déjà présentes, et ne crée rien sans votre accord.",
      },
      {
        q: "Comment mettre le CRM en place dans mon entreprise ?",
        r: "NØDE OS s'installe chez vous, sur un serveur ou un ordinateur dédié dans vos locaux : vos données y restent. Tout commence par une démonstration gratuite, sur vos propres cas ; le prix s'établit ensuite sur devis.",
      },
    ],
    limites: [
      "La veille des marchés se lit dans le logiciel : elle n'envoie pas d'e-mail.",
      "Au-delà de 5 000 fiches, une liste s'arrête et le dit à l'écran.",
      "Le bouton WhatsApp d'une fiche ouvre une conversation : c'est un lien, pas un envoi.",
    ],
  },

  // ── ERP ─────────────────────────────────────────────────────────────────
  // Relevé : `config/erp.ts` (registre), `config/metiers.ts`, la GPAO
  // (`components/erp/gpao/`, `lib/erp/gpao.ts`, `lib/erp/documents.ts`), en
  // production le 16/10/2026 (migration 084), sans aucun réglage `…_ESPACES`.
  // Facture électronique : `FACTURE_ELECTRONIQUE` (« plateforme agréée » se dit
  // de SUPER PDP, jamais de NØDE OS).
  erp: {
    promesse:
      "Du devis à l'encaissement, du stock à l'atelier : tout se suit sur une seule base, avec la facture électronique et l'export comptable au format de l'administration.",
    pastilles: ["Devis et factures", "Facture électronique", "Stock et achats", "Pilotage de l'atelier"],
    ecrans: ["lignes", "atelier", "facture-electronique"],
    problemes: [
      {
        avant: "Le devis est dans Word, la facture dans un autre outil, et le client se retape à chaque fois.",
        apres: "Un devis accepté devient une facture sans rien retaper, et part depuis votre adresse, PDF joint.",
      },
      {
        avant: "La facture électronique devient obligatoire et vous ne savez pas par où commencer.",
        apres: "Une facture validée part d'un clic par une plateforme agréée ; ses étapes s'inscrivent sur la fiche.",
      },
      {
        avant: "À l'atelier, on découvre le retard le jour de la livraison.",
        apres: "Le pilotage montre ce qui ne tiendra pas sa date, et la charge de chaque poste, semaine par semaine.",
      },
    ],
    fonctions: [
      { titre: "Devis, commandes, factures", texte: "Remises par ligne, totaux calculés, devis converti en facture d'un clic.", icone: "devis" },
      { titre: "Facture électronique", texte: "Envoi et réception des factures entre entreprises, par SUPER PDP.", icone: "facture" },
      { titre: "TVA française", texte: "20, 10, 5,5 et 2,1 %, ou exonéré : le taux par défaut suit votre régime.", icone: "tva" },
      { titre: "Export FEC", texte: "Le fichier des écritures, au format de l'article A.47 A-1, pour votre expert-comptable.", icone: "fec" },
      { titre: "Stock et achats", texte: "Articles, entrepôts, bons de livraison, réceptions, commandes et factures fournisseurs.", icone: "stock" },
      { titre: "Pilotage de l'atelier", texte: "Les ordres de fabrication dans le temps, à glisser ; les retards et les postes surchargés.", icone: "planning" },
      { titre: "Calcul des besoins", texte: "Ce qu'il faut fabriquer et acheter pour livrer à temps, commande fournisseur en brouillon.", icone: "besoins" },
      { titre: "Traçabilité par lot", texte: "D'où vient un lot ou un numéro de série, et chez quel client il est parti.", icone: "lot" },
      { titre: "Coûts prévu et réel", texte: "Matière et opérations, par ordre de fabrication, et l'écart sur les pièces produites.", icone: "usine" },
      { titre: "Contrôle qualité", texte: "Conforme ou non conforme, pièce par pièce, sur la fiche de travail.", icone: "qualite" },
      { titre: "Sous-traitance", texte: "Une opération part chez un sous-traitant : sa commande, son délai, son retour.", icone: "sous-traitance" },
      { titre: "Documents de fabrication", texte: "Plans et certificats joints ; fiche suiveuse, PV de contrôle, étiquette de lot créés en PDF.", icone: "document" },
    ],
    vitrines: [
      {
        titre: "Un devis juste, qui devient une facture",
        texte: "Quatre colonnes à remplir, les totaux se calculent. Accepté, il devient une facture sans rien retaper.",
        points: [
          "La TVA proposée suit le régime de l'entreprise",
          "Envoyé depuis votre propre adresse, PDF joint",
          "La facture s'encaisse depuis sa fiche",
        ],
        ecran: "lignes",
        capture: { src: "/images/logiciels/erp-facture.webp", alt: "Une facture de vente dans l'ERP : client, échéance, lignes, TVA et total, avec les boutons Encaisser et Envoyer par e-mail" },
      },
      {
        titre: "L'atelier piloté, de la commande à la livraison",
        texte: "Chaque ordre de fabrication a sa barre, colorée par son retard. On la glisse, la charge des postes suit.",
        points: [
          "Retards et ordres à risque repérés avant la date promise",
          "Charge de chaque poste, semaine par semaine",
          "Le calcul des besoins propose ce qu'il faut lancer et commander",
        ],
        ecran: "atelier",
        capture: { src: "/images/logiciels/erp-pilotage-atelier.webp", alt: "Le pilotage de l'atelier : un planning par ordre de fabrication, coloré par machine, avec les retards et la machine goulot" },
      },
      {
        titre: "Votre atelier en 3D, et dix jours d'avance",
        texte: "Vos machines à l'échelle, ce qu'elles fabriquent en ce moment, et une simulation des dix jours qui viennent avec vos vrais ordres. Ajoutez une heure par jour ou une machine : vous voyez tout de suite ce que ça change.",
        points: [
          "La machine la plus chargée est nommée, avec son taux d'occupation",
          "« Et si… » : pannes, heures en plus, machine en plus, sans rien casser",
          "Le flux des pièces d'un poste à l'autre, tracé sur le sol",
        ],
        ecran: "atelier",
        capture: { src: "/images/logiciels/erp-atelier-3d.webp", alt: "L'atelier en 3D : tour CN, fraiseuse 5 axes, perceuse, poste de soudure et contrôle, avec les ordres en cours et le bouton Simuler" },
      },
      {
        titre: "Ce qui doit rentrer, en un coup d'œil",
        texte: "Le tableau de bord ouvre sur l'argent : ce qui reste à encaisser, ce qui est en retard, ce qui a été facturé ce mois-ci. Les comptes se tiennent en même temps que vous facturez.",
        points: [
          "Factures échues repérées avec leur montant",
          "Écritures, plan comptable et export FEC conforme",
          "Paiements clients et fournisseurs rapprochés des factures",
        ],
        ecran: "lignes",
        capture: { src: "/images/logiciels/erp-tableau-de-bord.webp", alt: "Le tableau de bord de l'ERP : 71 509,80 € à encaisser, 62 172 € en retard, 4 101 € facturés ce mois-ci, et les dernières factures" },
      },
    ],
    journee: [
      { moment: "8 h", titre: "Le tableau de bord", texte: "Les quatre chiffres de votre métier : à encaisser, en retard, en fabrication, en attente." },
      { moment: "9 h", titre: "Les besoins de la semaine", texte: "Ce qu'il faut lancer et acheter ; les commandes fournisseurs partent en brouillon." },
      { moment: "10 h 30", titre: "Un devis envoyé", texte: "Depuis votre adresse, PDF joint ; accepté, il devient une facture." },
      { moment: "14 h", titre: "L'atelier pointe", texte: "Les opérateurs pointent à la borne ; les fiches de travail et les coûts réels avancent." },
      { moment: "17 h", titre: "Les factures parties", texte: "Par la plateforme, avec leurs étapes ; celles des fournisseurs attendent dans vos achats." },
    ],
    liens: [
      { vers: "crm", texte: "Les clients du CRM sont ceux de vos factures ; la fiche d'une affaire montre ses commandes et leur fabrication." },
      { vers: "pointage", texte: "Le temps pointé à la borne s'inscrit sur la fiche de travail, et le coût réel de l'ordre suit." },
      { vers: "mail", texte: "Devis et factures partent de votre propre boîte, et la réponse du client reste rattachée au document." },
      { vers: "autopilot", texte: "L'alerte sur les factures en retard lit vos vraies factures, chaque semaine." },
    ],
    questions: [
      {
        q: "NØDE OS est-il prêt pour la facture électronique ?",
        r: "Oui pour l'envoi et la réception des factures entre entreprises : NØDE OS est relié à SUPER PDP, une plateforme agréée par l'administration. NØDE OS n'est pas lui-même une plateforme agréée ; votre entreprise y ouvre son compte en reliant son espace.",
      },
      {
        q: "L'ERP convient-il à mon métier ?",
        r: "Le Dirigeant choisit le métier de l'entreprise — usinage, chaudronnerie, plasturgie, agroalimentaire, bâtiment, négoce, conseil, assurance… — et le menu, le tableau de bord et les mots suivent. Un métier ne ferme rien : chaque écran se coche ou se décoche.",
      },
      {
        q: "Puis-je piloter un atelier de production ?",
        r: "Oui : postes de travail, gammes et nomenclatures, ordres de fabrication et fiches de travail, puis le pilotage (planning, charge des postes, retards), le calcul des besoins, la traçabilité par lot ou numéro de série, les coûts prévu et réel, le contrôle qualité, la sous-traitance et les documents de fabrication. Les opérateurs pointent leur temps à la borne.",
      },
      {
        q: "Mon expert-comptable peut-il récupérer les écritures ?",
        r: "Oui : l'export FEC, au format de l'article A.47 A-1 du livre des procédures fiscales, se fait depuis l'ERP. Le SIREN de la société doit être renseigné ; l'écran le dit avant l'export.",
      },
    ],
    limites: [
      "Pas de grand livre, de balance ni de bilan à l'écran : votre expert-comptable les produit depuis l'export FEC.",
      "La facture électronique ne couvre pas encore la déclaration des ventes aux particuliers et à l'étranger, ni les devises autres que l'euro.",
      "Le planning de l'atelier compte la capacité de chaque poste sans plafond : c'est vous qui déplacez un ordre quand un poste dépasse 100 %.",
    ],
  },

  // ── Ressources humaines ──────────────────────────────────────────────────
  // Relevé : `config/rh.ts`, `components/rh/fiche.tsx` (approuver / refuser).
  // ⚠️  JAMAIS la paie (le registre a un écran de bulletins non conformes).
  rh: {
    promesse:
      "Les fiches de vos salariés, leurs congés, leurs présences et leurs notes de frais, reliés au reste de la gestion au lieu d'être dispersés dans des tableurs.",
    pastilles: ["Fiches salariés", "Congés et soldes", "Présences", "Notes de frais"],
    ecrans: ["conges", "salaries", "borne"],
    problemes: [
      {
        avant: "Les demandes de congé arrivent par SMS, et le solde se recalcule à la main.",
        apres: "Chaque demande a sa fiche ; vous l'approuvez ou la refusez d'un bouton.",
      },
      {
        avant: "Les heures de présence se recopient depuis une feuille papier.",
        apres: "La borne de pointage remplit les présences chaque nuit.",
      },
      {
        avant: "Les notes de frais s'empilent dans un tiroir.",
        apres: "Chaque dépense a sa nature et son montant, et la note s'approuve.",
      },
    ],
    fonctions: [
      { titre: "Fiches salariés", texte: "Nom, poste, service, date d'entrée et statut, dans un registre unique.", icone: "salarie" },
      { titre: "Services et postes", texte: "L'organisation de l'entreprise, telle que vous la décrivez.", icone: "organisation" },
      { titre: "Congés à statuer", texte: "Les demandes arrivent dans « À statuer » ; approuver ou refuser tient en un geste.", icone: "conge" },
      { titre: "Soldes et jours fériés", texte: "Les droits acquis par chacun, et le calendrier qui s'applique à vous.", icone: "horloge" },
      { titre: "Présences de la borne", texte: "Arrivées et départs pointés deviennent des journées de présence, chaque nuit.", icone: "presence" },
      { titre: "Notes de frais", texte: "Dépenses par nature, avec leur date et leur montant, approuvées par le Dirigeant.", icone: "frais" },
    ],
    vitrines: [
      {
        titre: "Les congés, sans SMS ni tableur",
        texte: "Une demande se crée en quelques champs, arrive dans « À statuer », et s'approuve d'un bouton.",
        points: [
          "Toutes, à statuer, approuvées, refusées : quatre onglets",
          "Demi-journée et motif, si besoin",
          "Les congés apparaissent dans votre agenda, par abonnement",
        ],
        ecran: "conges",
        capture: { src: "/images/logiciels/rh-tableau-de-bord.webp", alt: "Le tableau de bord RH : salariés en poste, absents du jour, congés à valider et dernières demandes de congé" },
      },
      {
        titre: "Un registre du personnel à jour",
        texte: "Chaque salarié a sa fiche, son poste et son service ; ses absences et ses frais y sont rattachés.",
        points: ["Reprise depuis un tableur par l'assistant, à votre validation", "Le même salarié pour le planning et l'atelier"],
        ecran: "salaries",
      },
    ],
    journee: [
      { moment: "8 h", titre: "Les présences d'hier", texte: "Remplies cette nuit depuis la borne : rien à recopier." },
      { moment: "9 h", titre: "Une demande de congé", texte: "Elle arrive dans « À statuer » ; vous l'approuvez." },
      { moment: "11 h", titre: "Une note de frais", texte: "Le déplacement de la semaine, ligne par ligne ; approuvée à son tour." },
      { moment: "16 h", titre: "Un nouveau salarié", texte: "Sa fiche, son poste, son service — et son code pour la borne." },
    ],
    liens: [
      { vers: "pointage", texte: "Les arrivées et départs pointés à la borne deviennent des présences, chaque nuit." },
      { vers: "projets", texte: "Le salarié en congé est celui qui manque au planning ; son temps passé se lit dans les feuilles de temps." },
      { vers: "sessions", texte: "Un entretien enregistré garde ses objectifs et ses engagements, avec la phrase qui les fonde." },
    ],
    questions: [
      {
        q: "NØDE OS fait-il la paie ?",
        r: "Non. Le logiciel gère les salariés, leurs absences, leurs présences et leurs frais, mais n'édite pas de paie conforme : gardez votre expert-comptable ou votre outil de paie.",
      },
      {
        q: "Qui peut approuver un congé ?",
        r: "Le Dirigeant, et les personnes à qui il en donne le droit. Les boutons « Approuver » et « Refuser » n'apparaissent que pour elles.",
      },
      {
        q: "Puis-je reprendre la liste de mes salariés ?",
        r: "Oui : le paramétrage assisté lit un tableur et propose les fiches à créer. Rien n'est importé sans votre validation.",
      },
    ],
    limites: [
      "Pas de paie conforme ni de déclaration sociale (DSN).",
      "Pas de contrats ni de documents du personnel dans le registre.",
    ],
  },

  // ── Projets & planning ───────────────────────────────────────────────────
  // Relevé : `config/gantt.ts`, `components/gantt/diagramme.tsx` (vues
  // « Semaine », « Mois » et « Gantt des projets », 4 / 8 / 16 semaines — vues renommées le 18/10/2026).
  // ⚠️  Le diagramme AFFICHE : les tâches ne se déplacent pas à la souris, et
  //     il n'y a ni dépendances ni charge par personne (brief § 0).
  projets: {
    promesse:
      "Vos projets, leurs tâches et le temps passé, dans un diagramme qui montre les retards avant qu'il soit trop tard.",
    pastilles: ["Diagramme de Gantt", "Tâches et jalons", "Feuilles de temps", "Tableau des tâches"],
    ecrans: ["planning", "compte-rendu", "borne"],
    problemes: [
      {
        avant: "Le planning vit sur un tableau blanc que personne ne voit depuis le chantier.",
        apres: "Un diagramme partagé, projet par projet, sur quatre, huit ou seize semaines.",
      },
      {
        avant: "Une décision de réunion se perd avant de devenir une tâche.",
        apres: "Depuis le compte rendu, une action devient une tâche du planning.",
      },
      {
        avant: "On ne sait pas combien d'heures un projet a réellement coûté.",
        apres: "Les feuilles de temps — y compris les heures pointées à la borne — le disent.",
      },
    ],
    fonctions: [
      { titre: "Projets", texte: "Avancement, priorité, client, dates de début et de fin.", icone: "projet" },
      { titre: "Tâches et jalons", texte: "Tâches parentes, jalons, priorités jusqu'à « Urgente ».", icone: "jalon" },
      { titre: "Tableau des tâches", texte: "À faire, en cours, à relire, terminées — et une colonne pour ce qui est en retard.", icone: "tableau" },
      { titre: "Semaine, mois et Gantt", texte: "Votre semaine heure par heure, le mois, et le Gantt des projets sur quatre à seize semaines.", icone: "planning" },
      { titre: "Feuilles de temps", texte: "Le temps passé par activité, par projet et par tâche.", icone: "temps" },
      { titre: "Assistant Projets", texte: "Il retrouve une tâche, prépare une saisie, ouvre le bon écran.", icone: "assistant" },
    ],
    vitrines: [
      {
        titre: "Le planning, lisible d'un coup d'œil",
        texte: "Chaque tâche a sa barre ; la part accomplie la remplit. Ce qui glisse se voit tout de suite.",
        points: ["Semaine, mois ou Gantt des projets", "Un projet à la fois, ou tous", "Week-ends ombrés"],
        ecran: "planning",
        capture: { src: "/images/logiciels/gantt-projets.webp", alt: "Le Gantt des projets : chaque tâche en barre sur huit semaines, le jour marqué en rouge" },
      },
      {
        titre: "De la réunion à la tâche",
        texte: "Les actions décidées en réunion arrivent avec leur responsable et leur échéance ; une tâche se crée depuis le compte rendu.",
        points: ["La phrase qui a fondé l'action reste citée", "Une action peut aussi devenir une relance ou un devis"],
        ecran: "compte-rendu",
      },
    ],
    journee: [
      { moment: "Le lundi", titre: "Le planning de la semaine", texte: "Le diagramme, projet par projet ; ce qui est en retard ressort." },
      { moment: "10 h", titre: "La réunion de chantier", texte: "Enregistrée ; les actions deviennent des tâches." },
      { moment: "Dans la journée", titre: "Les tâches avancent", texte: "Glissées de colonne en colonne sur le tableau." },
      { moment: "Le vendredi", titre: "Le temps passé", texte: "Les feuilles de temps, y compris les heures pointées à l'atelier." },
    ],
    liens: [
      { vers: "sessions", texte: "Une action décidée en réunion devient une tâche du planning, depuis le compte rendu." },
      { vers: "pointage", texte: "Le temps pointé à la borne s'inscrit dans les feuilles de temps du projet." },
      { vers: "rh", texte: "Les mêmes salariés, avec leurs congés." },
    ],
    questions: [
      {
        q: "Les tâches se déplacent-elles à la souris dans le diagramme ?",
        r: "Non : le diagramme affiche le planning. Les dates d'une tâche se changent sur sa fiche, et le tableau des tâches, lui, se manipule en glissant les cartes.",
      },
      {
        q: "Mes tâches peuvent-elles apparaître dans mon agenda ?",
        r: "Oui, par abonnement : Google Agenda, Outlook ou Apple affichent vos tâches et vos relances, dans un seul sens et au rythme où votre agenda relit le lien.",
      },
      {
        q: "Puis-je suivre un chantier comme un projet ?",
        r: "Oui : un chantier se suit comme un projet, avec ses tâches, ses jalons et son temps passé.",
      },
    ],
    limites: [
      "Pas de dépendances entre tâches, ni de charge par personne.",
      "Le diagramme affiche : les dates se changent sur la fiche de la tâche.",
    ],
  },

  // ── NØDE Mail ────────────────────────────────────────────────────────────
  // Relevé : `config/messagerie.ts` (hébergeurs), `lib/mail/tri-regles.ts`,
  // `components/mail/`, `components/settings/messagerie.tsx`.
  // ⚠️  PAS « Ajouter à l'agenda » (`MAIL_PROPOSITIONS_ESPACES`), PAS
  //     Microsoft 365 ni Outlook.com (fermés aux clients).
  mail: {
    promesse:
      "Les boîtes de l'entreprise dans NØDE OS : chaque échange reste attaché au devis, à la facture ou à la piste qu'il concerne.",
    pastilles: ["Plusieurs boîtes", "Tri automatique", "Envoi programmé", "Assistant"],
    ecrans: ["tri", "messagerie", "affaires"],
    problemes: [
      {
        avant: "Le devis est parti d'une boîte personnelle, et personne d'autre ne retrouve la réponse.",
        apres: "Devis et factures partent de l'adresse de l'entreprise ; la réponse reste rattachée au document.",
      },
      {
        avant: "La boîte de réception déborde de notifications et de publicités.",
        apres: "Quatre onglets la rangent d'eux-mêmes, par des règles que vous voyez.",
      },
      {
        avant: "On attend un message qui est déjà arrivé.",
        apres: "« Actualiser » relève la boîte tout de suite, et une pastille compte les nouveaux.",
      },
    ],
    fonctions: [
      { titre: "Vos boîtes, raccordées", texte: "Gmail ou Google Workspace, OVHcloud, Gandi, IONOS, Infomaniak, Hostinger ou vos serveurs.", icone: "boite" },
      { titre: "Tri en quatre onglets", texte: "Principale, Notifications, Promotions, Réseaux — par règles, sans IA.", icone: "tri" },
      { titre: "Envoi programmé", texte: "Écrit maintenant, envoyé plus tard, à l'heure choisie.", icone: "horloge" },
      { titre: "Rattaché aux dossiers", texte: "Un message renvoie au devis, à la facture ou à la piste qu'il concerne.", icone: "piece-jointe" },
      { titre: "Signatures", texte: "Celle de l'entreprise, et une signature nominative par personne.", icone: "signature" },
      { titre: "Boîtes partagées", texte: "Le Dirigeant décide qui relève une boîte, et qui peut y répondre.", icone: "cle" },
      { titre: "Suivi d'ouverture", texte: "Savoir quand un message est ouvert, si le Dirigeant l'active.", icone: "apercu" },
      { titre: "Assistant Messagerie", texte: "Il résume un message, prépare une réponse, cherche une adresse manquante — et n'envoie rien.", icone: "assistant" },
      { titre: "Nouveaux messages signalés", texte: "Une pastille, un avis, et une notification si vous l'activez.", icone: "alerte" },
    ],
    vitrines: [
      {
        titre: "Une boîte de réception qui se range seule",
        texte: "Les personnes qui vous écrivent d'un côté ; confirmations, lettres d'information et réseaux sociaux de l'autre.",
        points: ["Chaque règle de tri se voit et se retire", "Aucun message n'est confié à une IA pour le tri"],
        ecran: "tri",
      },
      {
        titre: "Chaque échange à sa place",
        texte: "Un message qui répond à un devis y reste rattaché. Toute l'équipe le retrouve, sans fouiller une boîte personnelle.",
        points: [
          "Pièces jointes dans les deux sens",
          "Un expéditeur inconnu vous est proposé comme piste, jamais créé d'office",
        ],
        ecran: "messagerie",
      },
    ],
    journee: [
      { moment: "8 h", titre: "La boîte rangée", texte: "Les clients dans « Principale » ; le reste attend dans les autres onglets." },
      { moment: "9 h", titre: "Une réponse à un devis", texte: "Rattachée au devis : l'assistant la résume et prépare votre réponse." },
      { moment: "12 h", titre: "Des adresses manquantes", texte: "L'assistant les cherche pour vos pistes, et prépare un brouillon." },
      { moment: "18 h", titre: "Un envoi programmé", texte: "Écrit le soir, il partira demain à 8 h." },
    ],
    liens: [
      { vers: "erp", texte: "Devis et factures partent de votre boîte, PDF joint ; la réponse reste rattachée au document." },
      { vers: "crm", texte: "Les messages échangés avec une piste apparaissent sur sa fiche." },
      { vers: "growth", texte: "Les séquences de relance partent de votre propre boîte, avec sa signature." },
      { vers: "autopilot", texte: "Les automatisations envoient leurs messages depuis une boîte de l'entreprise." },
    ],
    questions: [
      {
        q: "Quelles messageries puis-je raccorder ?",
        r: "Gmail ou Google Workspace, OVHcloud, Gandi, IONOS, Infomaniak, Hostinger, ou n'importe quel serveur IMAP et SMTP. Microsoft 365 n'est pas encore raccordable.",
      },
      {
        q: "Le Dirigeant lit-il les boîtes personnelles ?",
        r: "Non. Il décide qui relève chaque boîte partagée et qui peut y répondre ; une boîte personnelle reste à son titulaire.",
      },
      {
        q: "L'assistant peut-il envoyer à ma place ?",
        r: "Non. Il lit, résume et prépare un brouillon ; l'envoi reste votre décision.",
      },
    ],
    limites: [
      "Microsoft 365 et les boîtes Outlook.com ne sont pas encore raccordables.",
      "La pastille compte les messages arrivés depuis votre dernier passage, pas les non lus.",
    ],
  },

  // ── Conversation IA ──────────────────────────────────────────────────────
  // Relevé : `components/conversation/prompt-input.tsx` (Automatique, Rapide,
  // Approfondi, Codestral ; recherche web ; dictée), `node-workspace.tsx`
  // (épingler, effacement à 30 jours), `config/modeles-ia.ts`.
  // ⚠️  La conversation ne lit PAS les documents ni les données de
  //     l'entreprise (note « Conversation IA ») : ce sont les assistants de
  //     chaque logiciel qui le font. Ne jamais l'écrire d'elle.
  conversation: {
    promesse:
      "Écrire, résumer, traduire, préparer une réponse : un modèle de Mistral AI, des données personnelles masquées avant l'envoi, et chaque question comptée en crédits.",
    pastilles: ["Mistral AI", "Recherche web", "Dictée", "Effacée à 30 jours"],
    ecrans: ["assistant"],
    problemes: [
      {
        avant: "Chacun utilise son propre outil d'IA, avec son compte personnel.",
        apres: "Un assistant pour toute l'équipe, dans votre espace, compté en crédits.",
      },
      {
        avant: "On ne sait pas où partent les données qu'on colle dans un chat.",
        apres: "Les données personnelles sont masquées avant l'envoi, et rien ne sert à entraîner un modèle.",
      },
      {
        avant: "Les conversations s'accumulent sans fin.",
        apres: "Chacune s'efface 30 jours après son dernier message, sauf si vous l'épinglez.",
      },
    ],
    fonctions: [
      { titre: "Automatique", texte: "Une question courte part sur le modèle rapide, une demande de raisonnement sur l'approfondi.", icone: "niveaux" },
      { titre: "Recherche web sur demande", texte: "Le web ne s'en mêle que si vous l'activez.", icone: "web" },
      { titre: "Dictée", texte: "Parlez au lieu de taper.", icone: "micro" },
      { titre: "Épingler", texte: "Gardez les conversations utiles ; les autres s'effacent à 30 jours.", icone: "effacement" },
      { titre: "Données masquées", texte: "E-mails, téléphones et IBAN sont masqués avant l'envoi au modèle.", icone: "cle" },
      { titre: "Vos conversations vous suivent", texte: "Gardées dans votre espace, retrouvées d'un appareil à l'autre.", icone: "partage" },
    ],
    vitrines: [
      {
        titre: "Une question, un niveau, un coût connu",
        texte: "« Automatique » choisit le modèle selon la demande. Vous pouvez aussi choisir vous-même.",
        points: [
          "Rapide : 1 crédit ; Approfondi : 2 crédits",
          "Effort maximal, pour les demandes les plus exigeantes",
          "Un modèle de Mistral AI, traité dans l'Union européenne",
        ],
        ecran: "assistant",
        capture: { src: "/images/logiciels/ia-conversation.webp", alt: "L'assistant NØDE IA rédige un e-mail de relance courtois pour une facture échue" },
      },
    ],
    journee: [
      { moment: "9 h", titre: "Un courrier délicat", texte: "Une réponse ferme et polie à un client qui conteste un délai." },
      { moment: "11 h", titre: "Une question d'actualité", texte: "Avec la recherche web, sources à l'appui." },
      { moment: "15 h", titre: "Une idée dictée", texte: "Dans la voiture, entre deux rendez-vous." },
      { moment: "17 h", titre: "Une conversation épinglée", texte: "Celle qu'on veut garder au-delà de 30 jours." },
    ],
    liens: [
      { vers: "crm", texte: "Dans le CRM, son assistant lit vos pistes et vos affaires, avec vos droits." },
      { vers: "erp", texte: "Dans l'ERP, son assistant retrouve devis, factures et articles." },
      { vers: "autopilot", texte: "L'atelier va plus loin : il agit dans vos logiciels, et refait un travail chaque semaine." },
    ],
    questions: [
      {
        q: "La conversation lit-elle mes devis et mes clients ?",
        r: "Non. La conversation est un assistant généraliste. Ce sont les assistants de chaque logiciel — CRM, ERP, RH, Projets, Messagerie — qui lisent vos données, avec vos droits et jamais plus.",
      },
      {
        q: "Mes données servent-elles à entraîner un modèle ?",
        r: "Non. Les demandes sont transmises à Mistral AI pour produire la réponse et ne servent à entraîner aucun modèle. Les données personnelles qu'elles contiennent sont masquées avant l'envoi.",
      },
      {
        q: "Combien coûte une question ?",
        r: "Un crédit au niveau Rapide, deux au niveau Approfondi. Le coût de chaque réponse s'affiche dessous.",
      },
    ],
    limites: [
      // ⚠️  « Elle ne lit ni vos documents » jusqu'au 20/10/2026 : faux là où
      //     les Documents d'entreprise sont ouverts (lot 3). Ils ne sont pas
      //     nommés ici tant qu'ils ne sont pas ouverts à tous
      //     (`tests/pages-logiciels.test.mts`) : la phrase ne dit plus que ce
      //     qui est vrai partout.
      "Elle ne lit pas les données de vos logiciels : ce sont leurs assistants qui le font.",
      "Le web n'est consulté que si vous activez la recherche.",
    ],
  },

  // ── Sessions IA ──────────────────────────────────────────────────────────
  // Relevé : `config/sessions.ts` (types, sections, suites, coûts, formats),
  // `components/sessions/` (consentement bloquant, « Écouter ce passage »,
  // « Exporter en PDF », « Importer un fichier »).
  sessions: {
    promesse:
      "Enregistrez une réunion, un entretien ou un audit : le compte rendu arrive avec la phrase exacte qui fonde chaque décision, et les suites s'ouvrent dans le bon logiciel.",
    pastilles: ["Réunions", "Entretiens", "Audits", "Suites à donner"],
    ecrans: ["compte-rendu", "planning", "affaires"],
    problemes: [
      {
        avant: "Personne n'a pris de notes, et chacun se souvient d'une décision différente.",
        apres: "Chaque décision porte la citation exacte et son auteur, retrouvées dans la transcription.",
      },
      {
        avant: "Les actions décidées en réunion se perdent dans un e-mail de compte rendu.",
        apres: "Chaque action s'ouvre en tâche, relance, message, devis ou piste, d'un clic.",
      },
      {
        avant: "Un entretien annuel finit dans un dossier papier.",
        apres: "Objectifs et engagements, avec leurs phrases, dans un compte rendu exportable en PDF.",
      },
    ],
    fonctions: [
      { titre: "Enregistrer ou importer", texte: `Depuis le navigateur, ou un fichier audio de ${MO_AUDIO} Mo au plus.`, icone: "micro" },
      { titre: "Consentement exigé", texte: "Sans la case des participants cochée, l'enregistrement ne démarre pas.", icone: "consentement" },
      { titre: "La phrase exacte", texte: "Chaque décision et chaque action porte la citation qui la fonde.", icone: "citation" },
      { titre: "Écouter le passage", texte: "Chaque point renvoie au moment de l'enregistrement où il a été dit.", icone: "horloge" },
      { titre: "Suites à donner", texte: "Tâche du planning, relance, message, devis ou piste, ouverts dans le bon écran.", icone: "suite" },
      { titre: "Trois grilles", texte: "Réunion, entretien, audit — chacune avec ses sections.", icone: "synthese" },
      { titre: "Privé ou partagé", texte: "« Toute l'entreprise » ou « Moi seul », et un journal des accès.", icone: "cle" },
      { titre: "Export PDF", texte: "Le compte rendu se partage hors de NØDE OS.", icone: "pdf" },
    ],
    vitrines: [
      {
        titre: "Un compte rendu qu'on peut vérifier",
        texte: "Les décisions actées et les actions à mener, chacune avec la phrase qui l'a fondée et son auteur.",
        points: [
          "Synthèse par sujet, chiffres et dates à retenir, points en suspens",
          "Ce qui n'est pas retrouvé dans la transcription est dit introuvable",
          "Chaque point s'écoute à son passage",
        ],
        ecran: "compte-rendu",
      },
    ],
    journee: [
      { moment: "9 h", titre: "La réunion commence", texte: "Les participants sont prévenus, la case est cochée, l'enregistrement démarre." },
      { moment: "10 h", titre: "Le compte rendu arrive", texte: "Décisions, actions, chiffres à retenir — avec leurs citations." },
      { moment: "10 h 15", titre: "Les suites partent", texte: "Une tâche au planning, une relance au CRM, un devis à préparer." },
      { moment: "16 h", titre: "Un entretien annuel", texte: "Objectifs et engagements, exportés en PDF." },
    ],
    liens: [
      { vers: "projets", texte: "Une action devient une tâche du planning." },
      { vers: "crm", texte: "Un futur client évoqué devient une piste ; un suivi devient une relance." },
      { vers: "erp", texte: "Un devis à préparer s'ouvre dans l'ERP." },
      { vers: "mail", texte: "Un message à écrire s'ouvre dans la messagerie." },
    ],
    questions: [
      {
        q: "Faut-il l'accord des participants ?",
        r: "Oui. L'écran exige que les participants aient été informés : sans cette case, l'enregistrement ne démarre pas.",
      },
      {
        q: "Puis-je importer un enregistrement fait ailleurs ?",
        r: `Oui : un fichier audio (webm, ogg, mp3, mp4, m4a, wav ou flac) de ${MO_AUDIO} Mo au plus. La transcription compte ${CREDITS_PAR_MINUTE_AUDIO} crédits par minute, et l'analyse ${CREDITS_ANALYSE} crédits.`,
      },
      {
        q: "Qui peut lire un compte rendu ?",
        r: "Selon le choix fait à la création : toute l'entreprise, ou vous seul. Le Dirigeant dispose d'un journal des accès.",
      },
    ],
    limites: [
      `Un fichier importé ne dépasse pas ${MO_AUDIO} Mo : une réunion de plusieurs heures se découpe.`,
      "Le compte rendu est produit par une IA : relisez-le avant de le diffuser.",
    ],
  },

  // ── NØDE Autopilot ───────────────────────────────────────────────────────
  // Relevé : `app/autopilot/` (atelier, « Le refaire automatiquement, chaque
  // semaine » réservé au Dirigeant), `lib/autopilot/` (actions, fréquences),
  // `app/autopilot/taches/page.tsx`.
  autopilot: {
    promesse:
      "Un collègue à qui l'on parle : il agit dans vos logiciels avec vos droits, et refait chaque semaine ce qui a marché une fois.",
    pastilles: ["L'atelier", "Automatisations", "Factures en retard", "Résumés par e-mail"],
    ecrans: ["automatisation", "assistant", "tableau"],
    problemes: [
      {
        avant: "Le lundi matin commence par chercher les factures impayées.",
        apres: "L'alerte les calcule sur vos vraies factures, et n'envoie rien quand il n'y a rien.",
      },
      {
        avant: "Le même point d'équipe se refait à la main chaque semaine.",
        apres: "Une demande réussie à l'atelier se refait seule, sur les données du jour.",
      },
      {
        avant: "On n'ose pas confier une tâche à une IA qui agit seule.",
        apres: "Le réversible part seul ; le sensible attend votre clic.",
      },
    ],
    fonctions: [
      { titre: "L'atelier", texte: "On lui parle, il travaille dans vos logiciels et montre ce qu'il fait.", icone: "assistant" },
      { titre: "Factures en retard", texte: "Lues directement dans vos factures, sans IA, pour toujours le même résultat.", icone: "alerte" },
      { titre: "Résumé par e-mail", texte: "Aux personnes de votre choix, à l'heure que vous fixez.", icone: "envoi" },
      { titre: "« Refais-le chaque semaine »", texte: "Une consigne réussie, rejouée sur les données du jour.", icone: "repetition" },
      { titre: "Ce qui demande votre attention", texte: "Recevoir, à heure fixe, ce qui attend une décision.", icone: "apercu" },
      { titre: "Tous les jours ou une fois par mois", texte: "Chaque jour, en semaine, chaque semaine ou chaque mois.", icone: "horloge" },
      { titre: "Aperçu avant tout envoi", texte: "Vous lisez le message, choisissez la boîte d'envoi, corrigez à tout moment.", icone: "boite" },
      { titre: "Vos droits, jamais plus", texte: "Une automatisation s'exécute avec les droits de celui qui l'a créée.", icone: "cle" },
    ],
    vitrines: [
      {
        titre: "Programmée une fois, vérifiée à chaque passage",
        texte: "Chaque automatisation dit sa fréquence, sa prochaine exécution, qui l'a programmée, et le résultat de la dernière.",
        points: [
          "Mettre en pause, réactiver, arrêter définitivement",
          "Un historique : réussie, échouée, ignorée",
          "Un plafond de crédits par jour",
        ],
        ecran: "automatisation",
      },
      {
        titre: "Il vous dit ce qui attend, avant que vous le demandiez",
        texte: "En ouvrant Autopilot, vous voyez ce qui demande votre attention : factures en retard, devis sans réponse, congés à valider. Un bouton prépare les relances ; rien ne part sans votre accord.",
        points: [
          "Ces constats sont calculés dans vos données : ils ne coûtent aucun crédit",
          "Il agit avec vos droits : ce que vous ne voyez pas, il ne le voit pas",
          "Chaque étape de travail est montrée, et coûte un crédit",
        ],
        ecran: "automatisation",
        capture: { src: "/images/logiciels/ia-autopilot.webp", alt: "Autopilot : 13 factures en retard de paiement, 5 devis sans réponse, 1 devis qui expire, 1 congé en attente, chacun avec son bouton" },
      },
    ],
    journee: [
      { moment: "Lundi 8 h", titre: "Les impayés", texte: "Deux factures en retard, signalées avec leur montant." },
      { moment: "9 h", titre: "Une demande à l'atelier", texte: "« Fais le point sur les devis sans réponse » : il lit, il propose." },
      { moment: "9 h 10", titre: "Refaire chaque semaine", texte: "Un clic, une heure, une adresse." },
      { moment: "Vendredi 17 h", titre: "Le point d'équipe", texte: "Le résumé de la semaine, envoyé aux personnes choisies." },
    ],
    liens: [
      { vers: "erp", texte: "L'alerte des factures en retard lit vos vraies factures." },
      { vers: "crm", texte: "L'atelier crée des pistes, en convertit, écrit à vos contacts après votre accord." },
      { vers: "mail", texte: "Ses messages partent d'une boîte de votre entreprise." },
      { vers: "sessions", texte: "Il lit un compte rendu de réunion pour en tirer la suite." },
    ],
    questions: [
      {
        q: "Une automatisation peut-elle agir sans moi ?",
        r: "Elle s'exécute à l'heure fixée, avec les droits de la personne qui l'a créée — jamais plus — et depuis une boîte de votre entreprise. Vous lisez le message avant de la programmer, et vous pouvez la mettre en pause ou l'arrêter.",
      },
      {
        q: "Qui peut programmer une automatisation ?",
        r: "Le bouton « Le refaire automatiquement, chaque semaine » est réservé au Dirigeant.",
      },
      {
        q: "Combien coûte une exécution ?",
        r: "Un crédit par exécution de l'alerte, avec un plafond par jour ; un travail de l'atelier coûte ses tours d'assistant.",
      },
    ],
    limites: [
      "Une automatisation ne se répète pas plus souvent que toutes les quinze minutes.",
    ],
  },

  // ── NØDE MarketSeek ──────────────────────────────────────────────────────
  // Relevé : `config/marketseek.ts` (étapes, coût remboursé), `components/marketseek/`.
  marketseek: {
    promesse:
      "Une étude de marché sourcée, chiffre par chiffre, prête dans l'heure — et confrontée à ce que disent vos propres ventes.",
    pastilles: ["Six sections", "Sources vérifiées", "Synthèse", "Export PDF"],
    ecrans: ["etude", "affaires", "tableau"],
    problemes: [
      {
        avant: "Une étude de marché coûte des semaines, ou un cabinet.",
        apres: "Un plan, six sections et une synthèse, en une heure, pour un nombre de crédits annoncé.",
      },
      {
        avant: "Les chiffres trouvés en ligne n'ont pas de source.",
        apres: "Chaque chiffre porte sa référence, vérifiée contre les pages réellement lues.",
      },
      {
        avant: "L'étude dit ce que fait le marché, pas ce que vous y faites.",
        apres: "Elle confronte ses conclusions à vos données de vente.",
      },
    ],
    fonctions: [
      { titre: "Un plan de recherche", texte: "La première étape, avant de chercher.", icone: "synthese" },
      { titre: "Six sections", texte: "Marché, clients, concurrence, prix, canaux, réglementation.", icone: "document" },
      { titre: "Sources vérifiées", texte: "Une référence n'est gardée que si la page a été lue.", icone: "source" },
      { titre: "Ce qui manque est dit", texte: "« Non établi par les sources » : rien n'est comblé.", icone: "apercu" },
      { titre: "Votre position", texte: "Forces, faiblesses et recommandations, d'après vos données ERP et CRM.", icone: "recherche" },
      { titre: "Elle continue sans vous", texte: "Fermez l'onglet : elle avance étape par étape, et se reprend si l'une échoue.", icone: "repetition" },
    ],
    vitrines: [
      {
        titre: "Des chiffres qui portent leur source",
        texte: "Chaque section cite les pages d'où viennent ses chiffres, et dit ce que les sources n'établissent pas.",
        points: ["Un niveau de solidité par section", "Les sources consultées en pied d'étude", "Export en PDF"],
        ecran: "etude",
      },
    ],
    journee: [
      { moment: "9 h", titre: "La question", texte: "Un produit, une zone, la décision à prendre." },
      { moment: "9 h 05", titre: "Le plan", texte: "L'étude annonce ce qu'elle va chercher." },
      { moment: "10 h", titre: "Les sections", texte: "Marché, clients, concurrence… chacune sourcée." },
      { moment: "10 h 15", titre: "La décision", texte: "Synthèse et recommandations, en PDF pour vos associés." },
    ],
    liens: [
      { vers: "erp", texte: "L'étude lit vos ventes pour situer votre position." },
      { vers: "crm", texte: "Vos clients et vos affaires entrent dans la comparaison." },
    ],
    questions: [
      {
        q: "Combien coûte une étude ?",
        r: `${COUT_ETUDE} crédits, annoncés avant de cliquer, et remboursés si l'étude échoue.`,
      },
      {
        q: "D'où viennent les chiffres ?",
        r: "De pages web réellement lues pendant l'étude. Chaque chiffre porte sa référence, et ce que les sources n'établissent pas est dit tel quel.",
      },
    ],
    limites: [
      "Elle lit le web public : pas les bases payantes ni les études privées.",
    ],
  },

  // ── NØDE Growth Engine ───────────────────────────────────────────────────
  // Relevé : `config/growth.ts` (audiences, plafonds, coûts), `components/growth/`.
  growth: {
    promesse:
      `Relancez les devis sans réponse et les affaires immobiles depuis votre propre boîte, en un à ${ETAPES_MAX} messages espacés — et la séquence s'arrête dès qu'on vous répond.`,
    pastilles: ["Devis sans réponse", "Depuis votre boîte", "Arrêt à la réponse", "Désinscription"],
    ecrans: ["sequence", "devis", "affaires"],
    problemes: [
      {
        avant: "Les devis sans réponse ne sont jamais relancés : on n'a pas le temps.",
        apres: "Une séquence les relance, aux heures ouvrées, depuis votre adresse.",
      },
      {
        avant: "Un outil d'e-mailing écrit au client qui vient justement de signer.",
        apres: "Un devis accepté, une réponse ou une affaire qui bouge arrêtent l'envoi.",
      },
      {
        avant: "Les listes achetées abîment votre réputation.",
        apres: "L'audience vient de vos dossiers, jamais d'une adresse achetée.",
      },
    ],
    fonctions: [
      { titre: "Vos audiences", texte: `${AUDIENCES.map((a) => a.titre).join(", ")}.`, icone: "audience" },
      { titre: `Un à ${ETAPES_MAX} messages`, texte: "Espacés de quelques jours, aux heures ouvrées.", icone: "envoi" },
      { titre: "Rédigés avec l'IA", texte: `Ou par vous, avec des champs de fusion ; relus avant l'activation (${COUT_REDACTION} crédits la rédaction).`, icone: "assistant" },
      { titre: "Testés sur votre adresse", texte: "Vous recevez le message avant vos contacts.", icone: "apercu" },
      { titre: "Arrêt automatique", texte: "À la réponse, au devis accepté, à l'affaire qui bouge.", icone: "arret" },
      { titre: "Désinscription", texte: "Un lien « ne plus recevoir » dans chaque message.", icone: "desinscription" },
      { titre: "Depuis votre boîte", texte: "Avec sa signature : vos contacts reconnaissent l'expéditeur.", icone: "boite" },
      { titre: "Assistant Marketing", texte: "Il prépare la séquence avec vous, et ne lance rien sans votre accord.", icone: "repetition" },
    ],
    vitrines: [
      {
        titre: "Une séquence qui sait s'arrêter",
        texte: "Chaque destinataire a son étape et son état. Ceux qui répondent sortent de la séquence.",
        points: [`${PLAFOND_JOUR_DEFAUT} envois par jour au plus, réglable`, "Mise en pause expliquée plutôt qu'échec muet", `${COUT_MESSAGE} crédit par message`],
        ecran: "sequence",
      },
    ],
    journee: [
      { moment: "Lundi", titre: "L'audience", texte: "Les devis sans réponse depuis trois semaines." },
      { moment: "Lundi", titre: "Les messages", texte: "Trois messages, relus, testés sur votre adresse." },
      { moment: "Mardi 9 h", titre: "Premiers envois", texte: "Depuis votre boîte, aux heures ouvrées." },
      { moment: "Jeudi", titre: "Une réponse", texte: "Le client répond : il sort de la séquence, vous reprenez la main." },
    ],
    liens: [
      { vers: "erp", texte: "Les devis sans réponse et les clients sans commande viennent de l'ERP." },
      { vers: "crm", texte: "Les pistes et les affaires sans mouvement viennent du CRM." },
      { vers: "mail", texte: "Les messages partent de votre boîte raccordée." },
    ],
    questions: [
      {
        q: "Puis-je écrire à une liste achetée ?",
        r: "Non. Growth Engine n'écrit qu'aux relations que vous avez déjà — pistes, affaires, devis, clients — depuis votre propre messagerie.",
      },
      {
        q: "Combien de messages par jour ?",
        r: "Un plafond quotidien, réglable, et des envois aux heures ouvrées en semaine.",
      },
    ],
    limites: [
      "Pas de prospection à froid vers des particuliers, pas de réseaux sociaux.",
    ],
  },

  // ── Pointage & atelier ───────────────────────────────────────────────────
  // Relevé : `app/pointage/page.tsx`, `lib/pointage/` (fiches de travail le
  // 16/10/2026, temps masqué), `api/settings/pointage`.
  pointage: {
    promesse:
      "Une borne à l'entrée ou à l'atelier : chacun pointe sa présence ou sa production avec un code, et les heures arrivent d'elles-mêmes dans les RH et sur les fiches de travail.",
    pastilles: ["Présence", "Production", "Temps masqué", "Badge"],
    ecrans: ["borne", "atelier", "conges"],
    problemes: [
      {
        avant: "Les heures se notent sur papier, puis se recopient.",
        apres: "Chacun pointe à la borne ; les présences se calculent chaque nuit.",
      },
      {
        avant: "On ne sait pas combien de temps une pièce a réellement pris.",
        apres: "Le temps pointé s'inscrit sur la fiche de travail, et le coût réel suit.",
      },
      {
        avant: "Une machine qui tourne seule n'est comptée nulle part.",
        apres: "Le temps masqué se compte sur l'affaire, pas sur la personne.",
      },
    ],
    fonctions: [
      { titre: "Un code, ou un badge", texte: "De deux à six chiffres ; un lecteur de badge se comporte comme un clavier.", icone: "badge" },
      { titre: "Présence", texte: "Arrivée et départ, convertis chaque nuit en journée de présence.", icone: "presence" },
      { titre: "Production", texte: "Le numéro de la fiche suiveuse, puis les pièces bonnes et rebutées.", icone: "usine" },
      { titre: "Temps masqué", texte: "La machine tourne seule : un début, une fin, comptés sur l'affaire.", icone: "machine" },
      { titre: "Relié aux fiches de travail", texte: "Le temps s'ouvre sur la fiche de travail de l'ERP ; deux opérateurs peuvent y pointer.", icone: "fiche" },
      { titre: "Un appareil autorisé", texte: "La borne ne sait que pointer : aucun écran, aucune lecture.", icone: "cle" },
    ],
    vitrines: [
      {
        titre: "Trois gestes, rien d'autre",
        texte: "« Que voulez-vous pointer ? » — présence, production ou temps masqué. Pas de clavier, pas de session.",
        points: ["N'importe quel écran tactile ou PC fait l'affaire", "Aucun crédit consommé", "Aucune biométrie"],
        ecran: "borne",
      },
    ],
    journee: [
      { moment: "7 h 30", titre: "L'arrivée", texte: "Un code, ou un badge : la présence est notée." },
      { moment: "8 h", titre: "Une production", texte: "Le numéro de la fiche suiveuse ouvre le temps sur la fiche de travail." },
      { moment: "12 h", titre: "La machine tourne seule", texte: "Le temps masqué démarre, compté sur l'affaire." },
      { moment: "17 h", titre: "Les pièces faites", texte: "Bonnes et rebutées ; l'ordre de fabrication avance." },
      { moment: "La nuit", titre: "Les présences", texte: "Calculées, puis rangées dans les RH." },
    ],
    liens: [
      { vers: "rh", texte: "Les arrivées et départs deviennent des présences, chaque nuit." },
      { vers: "erp", texte: "Le temps de production s'inscrit sur la fiche de travail ; l'ordre et son coût réel avancent." },
      { vers: "projets", texte: "Le temps passé arrive dans les feuilles de temps." },
    ],
    questions: [
      {
        q: "Faut-il un matériel particulier ?",
        r: "Non. La borne s'ouvre sur n'importe quel écran tactile ou PC de l'entrée. Un lecteur de badge se branche comme un clavier.",
      },
      {
        q: "Le pointage biométrique est-il possible ?",
        r: "Non : le règlement type de la CNIL ne le permet pas dans ce cadre. Chaque salarié a un code, ou un badge.",
      },
      {
        q: "La borne consomme-t-elle des crédits ?",
        r: "Aucun : pointer ne fait appel à aucune intelligence artificielle.",
      },
    ],
    limites: [
      "La borne ne clôt pas une fiche de travail : c'est l'atelier qui la termine dans l'ERP.",
      "Le pointage de production s'active dans les paramètres.",
    ],
  },

  // ── NØDE Discussions ─────────────────────────────────────────────────────
  // Relevé : `components/discussions/espace.tsx` et `formulaire-discussion.tsx`,
  // `lib/discussions/participants.ts` (les personnes = exceptions de salon),
  // `lib/discussions/projets.ts` (projets Frappe ouverts). Ouvert à tous le
  // 23/10/2026. Pas de fichier joint, pas d'appel, pas de notification hors de
  // l'écran : ne jamais l'écrire.
  discussions: {
    promesse:
      "Une discussion par chantier ou par projet, avec les personnes qui y travaillent : les messages arrivent en direct, et les autres ne la voient pas.",
    pastilles: ["Par projet", "Personnes choisies", "En direct", "Sans crédit"],
    ecrans: ["discussion", "planning", "affaires"],
    problemes: [
      {
        avant: "Les échanges d'un chantier se perdent dans des groupes de messagerie personnels.",
        apres: "Chaque chantier a sa discussion, dans l'outil de l'entreprise.",
      },
      {
        avant: "Tout le monde reçoit tout, même ce qui ne le concerne pas.",
        apres: "Vous choisissez qui fait partie de la discussion ; les autres ne la voient pas.",
      },
      {
        avant: "Quand un salarié part, l'historique part avec son téléphone.",
        apres: "Les messages restent à l'entreprise ; une discussion terminée s'archive.",
      },
    ],
    fonctions: [
      { titre: "Un nom, un projet", texte: "Rattachez la discussion à un projet ouvert, ou laissez-la libre.", icone: "projet" },
      { titre: "Les personnes choisies", texte: "Cochez qui en fait partie, ou ouvrez-la à toute l'équipe.", icone: "groupe" },
      { titre: "En direct", texte: "Les messages arrivent sans recharger la page.", icone: "envoi" },
      { titre: "Sur téléphone", texte: "La même discussion, au bureau comme sur le chantier.", icone: "telephone" },
      { titre: "Chacun peut ouvrir la sienne", texte: "Un salarié lance la discussion de son chantier sans demander.", icone: "cle" },
      { titre: "Archivée, jamais effacée", texte: "Une discussion terminée sort de la liste ; ses messages restent.", icone: "document" },
    ],
    vitrines: [
      {
        titre: "Une discussion par chantier",
        texte: "Le nom, le projet, les personnes : trois choix, et la discussion est prête.",
        points: ["Le projet se choisit dans une liste", "Ceux qui n'en font pas partie ne la voient pas", "Aucun crédit consommé"],
        ecran: "discussion",
      },
    ],
    journee: [
      { moment: "7 h 30", titre: "Le point du matin", texte: "Le chef d'équipe écrit dans la discussion du chantier." },
      { moment: "10 h", titre: "Une question au bureau", texte: "La réponse arrive en direct, sur le téléphone." },
      { moment: "14 h", titre: "Un nouveau chantier", texte: "Une discussion de plus, rattachée à son projet." },
      { moment: "Fin du chantier", titre: "On archive", texte: "La discussion sort de la liste ; ses messages restent." },
    ],
    liens: [
      { vers: "projets", texte: "Une discussion se rattache à un projet ouvert." },
      { vers: "rh", texte: "Les personnes à choisir sont celles de l'équipe de l'espace." },
    ],
    questions: [
      {
        q: "Qui voit une discussion ?",
        r: "Les personnes que vous avez choisies, ou toute l'équipe si vous l'avez ouverte à tous. Le Dirigeant voit toutes les discussions de l'entreprise.",
      },
      {
        q: "Un salarié peut-il ouvrir une discussion ?",
        r: "Oui. Il choisit les personnes, et lui seul (avec le Dirigeant) peut ensuite la renommer ou changer qui en fait partie.",
      },
      {
        q: "Discussions consomme-t-il des crédits ?",
        r: "Non : aucun message n'est envoyé à une intelligence artificielle.",
      },
    ],
    limites: [
      "Pas encore de fichier joint ni d'appel vocal.",
      "Pas de notification sur le téléphone : un point signale les nouveaux messages dans l'écran.",
    ],
  },
};

export function pageDe(id: string): PageLogiciel | null {
  return PAGES_LOGICIELS[id] ?? null;
}
