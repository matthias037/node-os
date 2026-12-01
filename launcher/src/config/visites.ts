/**
 * Les visites guidées : ce qu'on montre à quelqu'un qui arrive.
 *
 * ── Ce que Matthias a demandé (11 et 12/10/2026) ────────────────────────────
 *
 * 1. Le TOUR DE L'ACCUEIL, à la première connexion : où sont les logiciels,
 *    les outils d'IA, les crédits, le menu. On regarde, on clique « Suivant ».
 * 2. UNE VISITE PAR LOGICIEL, à sa première ouverture — pour CHAQUE personne,
 *    une seule fois, qu'on peut passer et refaire :
 *      • dans les quatre logiciels de gestion, un VRAI geste (créer une piste,
 *        un client, un salarié, un projet) : on apprend un logiciel en s'en
 *        servant, et ce qu'on crée est réel ;
 *      • dans les outils d'IA et la messagerie, un tour qui EXPLIQUE — ce sont
 *        les fonctions compliquées, et les lancer coûte des crédits ou envoie
 *        des messages : la visite ne fait jamais dépenser ni envoyer.
 *
 * 3. L'ASSISTANT DE CHAQUE LOGICIEL, AVEC UN EXCEL CONCRET (12/10/2026) : « il
 *    faudrait que la visite guidée montre comment utiliser l'agent IA de chaque
 *    logiciel avec un Excel concret ». Une SECONDE visite dans les quatre
 *    logiciels de gestion : ouvrir l'assistant, voir les premières lignes d'un
 *    vrai classeur d'exemple — qu'on peut télécharger —, lire quoi lui
 *    demander. Elle a son propre nom : ceux qui ont déjà suivi la première la
 *    reçoivent aussi, une fois.
 *
 * Tout expliquer écran par écran a été écarté : personne ne suit quarante
 * bulles, et les Formations sont là pour ça.
 *
 * ── Une étape montre UN élément, par son attribut `data-visite` ─────────────
 *
 * Jamais une classe ni un texte : ils changent à chaque retouche d'écran, et
 * une visite qui ne trouve plus sa cible se tait sans prévenir. Un test relie
 * les deux : toute cible nommée ici doit exister dans le code des écrans.
 *
 * ── Ce que disent les bulles ────────────────────────────────────────────────
 *
 * Peu de texte : un titre, une ou deux phrases. Une fonction compliquée a droit
 * à une `explication` de plus — ce qu'il faut savoir avant de s'en servir (ce
 * que ça coûte, ce qui part, ce que la loi demande). Tout y est tiré de l'écran
 * lui-même : une visite qui promet autre chose que le logiciel ment deux fois.
 *
 * ⚠️  Fichier lu par le navigateur ET par le serveur (la route n'accepte que
 *     les visites nommées ici) : aucune importation réservée au serveur.
 */

import { EXEMPLE_PISTES, EXEMPLE_TACHES, EXEMPLE_TARIF, type ExempleDeFichier } from "@/config/exemples-visite";

/**
 * Comment on passe à l'étape suivante.
 *
 *   • « suivant » : la personne lit, puis clique le bouton de la bulle. La cible
 *     est montrée mais on ne peut pas s'en servir — un clic distrait ne doit
 *     pas faire quitter la page au milieu de la visite ;
 *   • « clic » : c'est le clic sur la CIBLE elle-même qui fait avancer ;
 *   • « saisie » : la cible est un champ ; « Suivant » ne s'ouvre qu'une fois
 *     quelque chose écrit dedans ;
 *   • « remplir » : la cible est libre — un champ déjà rempli à corriger, une
 *     liste à choisir, des lignes à saisir — et « Suivant » est ouvert. Sans
 *     lui, un champ montré en « suivant » restait sous la vitre : la personne
 *     ne pouvait pas le remplir, et l'enregistrement était refusé ;
 *   • « depart » : la cible est le bouton qui ENREGISTRE. L'étape n'est finie
 *     que lorsque l'écran change — c'est-à-dire quand le logiciel a vraiment
 *     enregistré. Un clic refusé (un champ obligatoire oublié) ne fait pas dire
 *     « c'est fait » à la visite.
 */
export type Avance = "suivant" | "clic" | "saisie" | "remplir" | "depart";

export interface EtapeDeVisite {
  /**
   * La valeur du `data-visite` à montrer. Plusieurs : la première qui est
   * VISIBLE (la barre latérale n'existe pas sur un téléphone, la barre du bas
   * n'existe pas sur un ordinateur). Absente : la bulle se pose au milieu.
   */
  cible?: string | readonly string[];
  titre: string;
  texte: string;
  /**
   * Ce qu'il faut savoir de plus, pour une fonction compliquée : une ou deux
   * phrases, montrées sous le texte dans un encadré. À laisser vide partout où
   * l'écran se comprend seul.
   */
  explication?: string;
  /**
   * Un fichier d'exemple : la bulle en montre les premières lignes, et un lien
   * pour le télécharger. « Joignez un tableur » ne dit rien à qui n'a jamais
   * vu ce que l'assistant en attend ; trois lignes d'un vrai classeur, si.
   */
  exemple?: ExempleDeFichier;
  avance: Avance;
}

export interface Visite {
  /** Le nom gardé en base : lettres minuscules, chiffres, tirets. NE JAMAIS le changer — ce serait la reproposer à tous. */
  id: string;
  /** Dit dans la première bulle. */
  titre: string;
  /** Où elle se propose d'elle-même : ce chemin, ou tout chemin qui commence par lui. */
  chemin: string;
  /** Vrai : ce chemin EXACTEMENT (l'accueil), pas ses sous-pages. */
  exact?: boolean;
  /**
   * L'écran où la visite commence, ouvert quand la personne clique « Commencer ».
   *
   * Elle se propose à l'entrée du logiciel, où qu'on y arrive ; ses cibles, elles,
   * sont sur un écran précis. Y aller pour la personne évite une étape « ouvrez
   * le menu », qui n'est pas la même sur un téléphone et sur un ordinateur.
   */
  ouvre?: string;
  /** Ce qu'on annonce avant de commencer : une phrase, avec la durée. */
  invitation: string;
  /** Ce qu'on dit à la fin. */
  conclusion: string;
  /**
   * Ce qu'on dit quand ce qu'il fallait montrer n'est pas à l'écran. Sans lui :
   * « … s'il vous manque un droit, votre dirigeant peut vous l'ouvrir » — juste
   * pour un salarié, faux pour le Dirigeant que guide l'accompagnement.
   */
  introuvable?: string;
  etapes: readonly EtapeDeVisite[];
}

export const VISITE_ACCUEIL = "accueil";

/**
 * Le geste commun aux quatre logiciels de gestion : « Nouveau », le nom,
 * « Enregistrer ». Les repères sont ceux des listes et des formulaires partagés
 * (`components/erp/liste-view.tsx`, `formulaire-view.tsx`) — le même bouton
 * partout, donc la même visite partout.
 */
function geste(o: {
  id: string;
  titre: string;
  logiciel: string;
  liste: string;
  bouton: string;
  champ: string;
  quoiEcrire: string;
  invitation: string;
  conclusion: string;
  /** Faux : d'autres champs sont obligatoires — la visite s'arrête au nom et le dit. */
  enregistre?: boolean;
}): Visite {
  const etapes: EtapeDeVisite[] = [
    { cible: "liste-nouveau", titre: o.bouton, texte: "Tout commence par ce bouton.", avance: "clic" },
    { cible: `champ-${o.champ}`, titre: "Son nom", texte: o.quoiEcrire, avance: "saisie" },
  ];
  if (o.enregistre !== false) {
    etapes.push({ cible: "formulaire-enregistrer", titre: "Enregistrez", texte: "Le reste peut attendre : la fiche se complète quand vous voulez.", avance: "depart" });
  }
  return { id: o.id, titre: o.titre, chemin: `/${o.logiciel}`, ouvre: `/${o.logiciel}/${o.liste}`, invitation: o.invitation, conclusion: o.conclusion, etapes };
}

/**
 * La visite de l'assistant d'un logiciel de gestion : l'ouvrir, lui donner un
 * fichier, lui dire quoi en faire.
 *
 * ── Elle montre, elle ne fait rien faire ────────────────────────────────────
 *
 * Le seul clic demandé OUVRE le panneau. Rien n'est joint, rien n'est envoyé :
 * une demande à l'assistant coûte des crédits, et une visite ne fait jamais
 * dépenser. Le fichier d'exemple se télécharge depuis la bulle ; c'est la
 * personne qui décide, ensuite, de le donner à l'assistant.
 *
 * ── Les repères sont ceux du panneau partagé (`components/ia/copilote.tsx`) ──
 *
 * Le même panneau dans tous les logiciels, donc la même visite partout. Elle
 * n'a pas d'écran de départ : le bouton de l'assistant est sur chacun.
 *
 * ⚠️  Ce qu'elle affirme est vérifié dans le code, pas supposé : les formats
 *     et les plafonds sont ceux du panneau, « rien n'est créé avant votre
 *     accord » est la règle de l'outil d'import (`lib/atelier/outils/tableaux.ts`),
 *     et seuls les types qu'il sait importer sont proposés — pas les salariés.
 */
function assistant(o: {
  id: string;
  titre: string;
  logiciel: string;
  invitation: string;
  conclusion: string;
  /** Ce qu'on glisse : « Votre liste de prospects, telle qu'elle est. » */
  quoiJoindre: string;
  /** La demande à écrire, entre guillemets dans la bulle. */
  demande: string;
  exemple: ExempleDeFichier;
}): Visite {
  return {
    id: o.id,
    titre: o.titre,
    chemin: `/${o.logiciel}`,
    invitation: o.invitation,
    conclusion: o.conclusion,
    etapes: [
      { cible: "copilote-bouton", titre: "Votre assistant", texte: "Il vous suit sur chaque écran. Cliquez : il s'ouvre, et rien ne part.", avance: "clic" },
      {
        cible: "copilote-joindre",
        titre: "Donnez-lui un fichier",
        texte: `${o.quoiJoindre} Glissez le fichier dans ce panneau, ou cliquez le trombone.`,
        explication: "Un tableau Excel ou CSV, un document PDF ou texte : 4 Mo au plus, quatre fichiers à la fois.",
        exemple: o.exemple,
        avance: "suivant",
      },
      {
        cible: "copilote-saisie",
        titre: "Dites-lui quoi en faire",
        texte: `Écrivez « ${o.demande} » : il lit vos colonnes et prépare les fiches.`,
        explication: "Il vous montre ce qu'il va créer et attend votre accord : rien n'est créé avant.",
        avance: "suivant",
      },
      {
        cible: "copilote-cout",
        titre: "Ce que ça coûte",
        texte: "Le prix d'une étape de travail est écrit ici. Une étape qui n'a rien produit est rendue.",
        avance: "suivant",
      },
    ],
  };
}

export const VISITES: readonly Visite[] = [
  {
    id: VISITE_ACCUEIL,
    titre: "Le tour de votre espace",
    chemin: "/apps",
    exact: true,
    invitation: "Une minute pour savoir où tout se trouve. Vous pourrez la revoir depuis votre menu, en haut à droite.",
    conclusion: "Ouvrez un logiciel : à la première visite, je vous y guide. Un bouton « Visite guidée » permet de la revoir.",
    etapes: [
      {
        cible: "accueil-logiciels",
        titre: "Vos logiciels",
        texte: "Clients, devis, factures, salariés, projets : chaque tuile ouvre un logiciel. Ils partagent les mêmes données.",
        avance: "suivant",
      },
      {
        cible: "accueil-ia",
        titre: "Vos outils d'IA",
        texte: "Ils lisent vos données et travaillent avec vous : poser une question, enregistrer une réunion, préparer une relance.",
        avance: "suivant",
      },
      {
        cible: ["accueil-navigation", "accueil-barre"],
        titre: "Toujours sous la main",
        texte: "Cette barre vous suit sur chaque écran : un clic pour changer de logiciel ou revenir ici.",
        avance: "suivant",
      },
      {
        cible: "accueil-credits",
        titre: "Vos crédits d'IA",
        texte: "Chaque demande à un assistant en consomme. Ils se rechargent chaque mois avec votre forfait.",
        avance: "suivant",
      },
      {
        cible: "accueil-menu",
        titre: "Votre menu",
        texte: "Votre profil, vos réglages, et cette visite quand vous voulez la revoir.",
        avance: "suivant",
      },
    ],
  },

  // ── Les quatre logiciels de gestion : un vrai geste ────────────────────────
  geste({
    id: "crm-premiere-piste",
    titre: "Créer une piste",
    logiciel: "crm",
    liste: "pistes",
    bouton: "Une nouvelle piste",
    champ: "first_name",
    quoiEcrire: "Le prénom de la personne qui vous a contacté. C'est le seul champ obligatoire.",
    invitation: "Trente secondes : vous notez un vrai contact, et vous saurez vous servir du CRM.",
    conclusion: "Votre piste est notée. Le jour où elle devient sérieuse, un bouton en fait une affaire.",
  }),
  geste({
    id: "erp-premier-client",
    titre: "Créer un client",
    logiciel: "erp",
    liste: "clients",
    bouton: "Un nouveau client",
    champ: "customer_name",
    quoiEcrire: "Le nom de l'entreprise, ou de la personne. Le reste peut attendre.",
    invitation: "Trente secondes : vous créez un vrai client, et vous saurez créer tout le reste.",
    conclusion: "Votre client existe. Vos devis et vos factures partiront de sa fiche.",
  }),
  geste({
    id: "rh-premier-salarie",
    titre: "Ajouter un salarié",
    logiciel: "rh",
    liste: "salaries",
    bouton: "Un nouveau salarié",
    champ: "first_name",
    quoiEcrire: "Son prénom, pour commencer.",
    invitation: "Une minute : vous ajoutez un salarié, et il pourra poser ses congés et ses notes de frais.",
    conclusion: "Encore trois champs marqués d'une étoile — genre, date de naissance, date d'entrée — puis Enregistrer.",
    enregistre: false,
  }),
  geste({
    id: "gantt-premier-projet",
    titre: "Créer un projet",
    logiciel: "gantt",
    liste: "projets",
    bouton: "Un nouveau projet",
    champ: "project_name",
    quoiEcrire: "Le nom du chantier ou du projet. Les dates et les tâches viendront ensuite.",
    invitation: "Trente secondes : vous créez un projet, et vous pourrez y poser vos tâches.",
    conclusion: "Votre projet est créé. Ajoutez-lui des tâches : elles se rangent d'elles-mêmes sur le planning.",
  }),

  // ── L'assistant de chaque logiciel de gestion, avec un fichier concret ─────
  //
  // Rangées APRÈS les gestes : dans un logiciel, c'est la première visite non
  // vue qui se propose — le geste d'abord, l'assistant à la visite suivante.
  assistant({
    id: "crm-assistant",
    titre: "Un Excel devient des pistes",
    logiciel: "crm",
    invitation: "Une minute : comment votre assistant fait des pistes d'un fichier Excel. On regarde, rien n'est envoyé.",
    conclusion: "Essayez avec l'exemple, puis avec votre fichier : jusqu'à 2 000 lignes d'un coup.",
    quoiJoindre: "Votre liste de prospects, telle qu'elle est.",
    demande: "Importe en pistes le tableau que je joins",
    exemple: EXEMPLE_PISTES,
  }),
  assistant({
    id: "erp-assistant",
    titre: "Votre tarif devient des articles",
    logiciel: "erp",
    invitation: "Une minute : comment votre assistant fait des articles de votre tarif Excel. On regarde, rien n'est envoyé.",
    conclusion: "Essayez avec l'exemple, puis avec votre tarif. Clients et fournisseurs s'importent de même.",
    quoiJoindre: "Votre tarif, tel qu'il est dans Excel.",
    demande: "Crée les articles du tableau que je joins",
    exemple: EXEMPLE_TARIF,
  }),
  assistant({
    id: "gantt-assistant",
    titre: "Un tableau devient des tâches",
    logiciel: "gantt",
    invitation: "Une minute : comment votre assistant fait des tâches d'un tableau Excel. On regarde, rien n'est envoyé.",
    conclusion: "Essayez avec l'exemple, puis avec votre planning : chaque ligne devient une tâche.",
    quoiJoindre: "Les étapes d'un chantier, avec leurs dates.",
    demande: "Crée les tâches du tableau que je joins",
    exemple: EXEMPLE_TACHES,
  }),
  // ⚠️  Le RH n'a pas de fichier d'exemple : l'assistant n'ajoute pas de
  //     salariés depuis un tableur (un salarié engage une personne — l'outil
  //     d'import le refuse). Sa visite montre donc une QUESTION, pas un import.
  {
    id: "rh-assistant",
    titre: "L'assistant RH",
    chemin: "/rh",
    invitation: "Trente secondes : ce que vous pouvez demander à l'assistant RH. On regarde, rien n'est envoyé.",
    conclusion: "Posez-lui vos questions sur les congés, les absences et les notes de frais.",
    etapes: [
      { cible: "copilote-bouton", titre: "Votre assistant", texte: "Il vous suit sur chaque écran. Cliquez : il s'ouvre, et rien ne part.", avance: "clic" },
      {
        cible: "copilote-saisie",
        titre: "Posez-lui une question",
        texte: "Écrivez « Qui est absent cette semaine ? » : il lit vos congés, et répond.",
        explication: "Il lit vos vraies données et agit avec vos droits. Il vous montre chaque étape de son travail.",
        avance: "suivant",
      },
      {
        cible: "copilote-cout",
        titre: "Ce que ça coûte",
        texte: "Le prix d'une étape de travail est écrit ici. Une étape qui n'a rien produit est rendue.",
        avance: "suivant",
      },
    ],
  },

  // ── La messagerie et les outils d'IA : un tour qui explique ────────────────
  //
  // Aucune de ces visites ne fait lancer quoi que ce soit : une étude et une
  // rédaction coûtent des crédits, une séquence envoie des messages, un
  // enregistrement engage les participants. On montre, on explique, et la
  // personne lance quand elle veut.
  {
    id: "mail-courrier",
    titre: "Votre messagerie",
    chemin: "/mail",
    ouvre: "/mail",
    invitation: "Une minute : comment le courrier de l'entreprise se range ici, et d'où partent vos messages.",
    conclusion: "Lire, répondre, classer, chercher : tout le courrier de l'entreprise au même endroit.",
    etapes: [
      {
        cible: "mail-onglets",
        titre: "Le courrier se trie seul",
        texte: "Principale, Notifications, Promotions, Réseaux : chaque message est rangé à son arrivée.",
        explication: "Ce sont des règles, pas une IA, et les vôtres passent avant celles du logiciel. « Tous » montre tout : rien n'est jamais caché.",
        avance: "suivant",
      },
      {
        cible: "mail-nouveau",
        titre: "Écrire",
        texte: "Le message part de votre vraie boîte : vos correspondants voient votre adresse habituelle.",
        avance: "suivant",
      },
      {
        cible: "mail-reglages",
        titre: "Vos boîtes",
        texte: "Reliez ici chaque adresse de l'entreprise : tout arrive au même endroit.",
        explication: "Une boîte personnelle n'est lue que par son titulaire. Le dirigeant lui-même ne la voit pas.",
        avance: "suivant",
      },
    ],
  },
  {
    id: "conversation-assistant",
    titre: "Votre assistant",
    chemin: "/conversation",
    ouvre: "/conversation",
    invitation: "Trente secondes : où poser une question, et où retrouver vos discussions.",
    conclusion: "Écrivez comme vous parlez : une question, un texte à rédiger, une entreprise à rechercher.",
    etapes: [
      {
        cible: "conversation-saisie",
        titre: "Posez votre question",
        texte: "Une question, un message à rédiger, une entreprise à rechercher : écrivez-le ici, simplement.",
        avance: "suivant",
      },
      {
        cible: "conversation-nouvelle",
        titre: "Un sujet, une discussion",
        texte: "Changez de sujet avec une nouvelle discussion. Les précédentes restent ici : vous pouvez les reprendre.",
        avance: "suivant",
      },
    ],
  },
  {
    id: "sessions-enregistrer",
    titre: "Enregistrer une réunion",
    chemin: "/sessions",
    ouvre: "/sessions",
    invitation: "Une minute : comment une réunion devient un compte-rendu, et ce qu'il faut faire avant d'enregistrer.",
    conclusion: "Votre prochaine réunion peut se résumer seule. Chaque session garde l'audio, la transcription et le compte-rendu.",
    etapes: [
      {
        cible: "sessions-usages",
        titre: "Trois usages",
        texte: "Réunions, entretiens, audits : le compte-rendu produit dépend du type que vous choisissez.",
        avance: "suivant",
      },
      {
        cible: "sessions-nouveau",
        titre: "Un nouvel enregistrement",
        texte: "Cliquez : on regarde l'écran ensemble. Rien ne s'enregistre encore.",
        avance: "clic",
      },
      {
        cible: "sessions-consentement",
        titre: "D'abord, prévenir",
        texte: "Prévenez les personnes présentes, puis cochez la case : sans elle, l'enregistrement ne démarre pas.",
        explication: "Enregistrer quelqu'un à son insu est puni par la loi. L'audio est envoyé à notre prestataire d'IA (Mistral, en Europe) pour être transcrit, puis analysé.",
        avance: "suivant",
      },
      {
        cible: "sessions-capture",
        titre: "Enregistrer, ou importer",
        texte: "Le micro de cet appareil, ou un fichier audio que vous avez déjà.",
        explication: "Ensuite tout se fait seul : la transcription, puis le compte-rendu. Vous les retrouvez dans la session.",
        avance: "suivant",
      },
    ],
  },
  {
    id: "autopilot-collegue",
    titre: "Autopilot, votre collègue",
    chemin: "/autopilot",
    ouvre: "/autopilot",
    invitation: "Une minute : ce que vous pouvez lui demander, et ce qu'il ne fera jamais sans vous.",
    conclusion: "Commencez par une demande simple, et regardez-le travailler étape par étape.",
    etapes: [
      {
        cible: "autopilot-consigne",
        titre: "Dites-lui quoi faire",
        texte: "Une phrase suffit, comme à un collègue : « prépare les relances des devis sans réponse ».",
        explication: "Il lit vos vraies données et agit avec VOS droits : ce que vous ne voyez pas, il ne le voit pas.",
        avance: "suivant",
      },
      {
        cible: "autopilot-accueil",
        titre: "Rien ne part sans vous",
        texte: "Un envoi, un devis, une facture : il vous les soumet toujours avant de les faire.",
        explication: "Chaque étape de travail coûte un crédit. Le total s'affiche sous sa réponse.",
        avance: "suivant",
      },
      {
        cible: "autopilot-automatique",
        titre: "Ce qui tourne tout seul",
        texte: "Une demande réussie peut se refaire automatiquement, à heure fixe.",
        explication: "Vous retrouvez ici chaque automatisation, pour la mettre en pause ou l'arrêter.",
        avance: "suivant",
      },
    ],
  },
  {
    id: "marketseek-etude",
    titre: "Une étude de marché",
    chemin: "/marketseek",
    ouvre: "/marketseek",
    invitation: "Une minute : ce qu'une étude contient, ce qu'elle coûte, et comment bien la demander.",
    conclusion: "Une étude est prête dans l'heure. Vous la retrouvez ensuite dans « Toutes les études ».",
    etapes: [
      {
        cible: "marketseek-principe",
        titre: "Une étude en trois temps",
        texte: "Vous décrivez un marché, elle le documente sur le web, vous décidez.",
        explication: "Chaque chiffre porte sa source : vous pouvez l'ouvrir et vérifier. Si vous croisez vos données, l'étude vous situe face au marché.",
        avance: "suivant",
      },
      {
        cible: "marketseek-cout",
        titre: "Un prix connu d'avance",
        texte: "Le coût en crédits est affiché avant de cliquer, et remboursé si l'étude échoue.",
        avance: "suivant",
      },
      {
        cible: "marketseek-nouvelle",
        titre: "Une nouvelle étude",
        texte: "Cliquez : on regarde le formulaire ensemble. Rien n'est lancé ni débité.",
        avance: "clic",
      },
      {
        cible: "marketseek-sujet",
        titre: "Soyez précis",
        texte: "Un produit ou un service, une zone, et la décision que vous avez à prendre.",
        explication: "« Fenêtres aluminium sur mesure en Normandie » donne une étude utile. « Menuiserie » donne des généralités.",
        avance: "suivant",
      },
      {
        cible: "marketseek-lancer",
        titre: "Vous lancez quand vous voulez",
        texte: "Le coût est rappelé à côté du bouton. Tant que vous ne cliquez pas, rien ne part.",
        avance: "suivant",
      },
    ],
  },
  {
    id: "growth-sequence",
    titre: "Une séquence de relance",
    chemin: "/growth",
    ouvre: "/growth",
    invitation: "Une minute : à qui partent les relances, d'où, et ce qui les arrête.",
    conclusion: "Une séquence reste un brouillon tant que vous ne l'activez pas : rien ne part avant.",
    etapes: [
      {
        cible: "growth-principe",
        titre: "Des relances automatiques",
        texte: "Une audience prise dans vos données, quelques messages, envoyés de votre boîte.",
        explication: "Les destinataires sont vos pistes, vos devis, vos clients — jamais une liste achetée. Dès qu'on vous répond, la personne sort de la séquence.",
        avance: "suivant",
      },
      {
        cible: "growth-nouvelle",
        titre: "Une nouvelle séquence",
        texte: "Cliquez : on regarde comment elle se règle. Rien n'est envoyé.",
        avance: "clic",
      },
      {
        cible: "growth-audience",
        titre: "À qui",
        texte: "Choisissez l'audience : elle est relue dans vos données à chaque passage.",
        explication: "Chacun n'entre qu'une fois dans une séquence. Les délais — devis envoyé depuis…, sans mouvement depuis… — règlent qui est concerné.",
        avance: "suivant",
      },
      {
        cible: "growth-messages",
        titre: "Les messages",
        texte: "Écrivez-les, ou faites-les proposer par l'IA. Vous relisez tout avant d'activer.",
        explication: "La rédaction par l'IA coûte des crédits, affichés sur son bouton. L'envoi se paie au message réellement parti.",
        avance: "suivant",
      },
      {
        cible: "growth-regles",
        titre: "Le rythme et les arrêts",
        texte: "Un plafond par jour, des heures d'envoi, et l'arrêt dès qu'on vous répond.",
        explication: "Une boîte ordinaire qui envoie trop finit en indésirable : le plafond vous en protège. Chaque message porte un lien de désinscription.",
        avance: "suivant",
      },
    ],
  },
  {
    id: "discussions-equipe",
    titre: "Discuter en équipe",
    chemin: "/discussions",
    ouvre: "/discussions",
    invitation: "Une minute : comment ouvrir une discussion, et qui la voit.",
    conclusion: "Une discussion à quelques personnes reste invisible aux autres salariés.",
    etapes: [
      {
        cible: "discussions-liste",
        titre: "Vos discussions",
        texte: "Une par chantier ou par projet. Un point signale les nouveaux messages.",
        avance: "suivant",
      },
      {
        cible: "discussions-nouvelle",
        titre: "Une nouvelle discussion",
        texte: "Un nom, un projet si vous voulez, et les personnes : rien d'autre.",
        avance: "suivant",
      },
    ],
  },
];

const PAR_ID = new Map(VISITES.map((v) => [v.id, v]));

export function visiteParId(id: string): Visite | undefined {
  return PAR_ID.get(id);
}

/** Les cibles qu'une étape accepte, dans l'ordre où elle les essaie. */
export function ciblesDe(etape: EtapeDeVisite): readonly string[] {
  if (etape.cible === undefined) return [];
  return typeof etape.cible === "string" ? [etape.cible] : etape.cible;
}

/** Les visites du logiciel où l'on se trouve, dans l'ordre où elles se proposent — celles que « Visite guidée » rejoue. Jamais celle de l'accueil. */
export function visitesDuLogiciel(chemin: string): readonly Visite[] {
  return VISITES.filter((v) => !v.exact && (chemin === v.chemin || chemin.startsWith(`${v.chemin}/`)));
}

/** La première d'entre elles : le geste, ou le tour, par lequel on découvre le logiciel. */
export function visiteDuLogiciel(chemin: string): Visite | undefined {
  return visitesDuLogiciel(chemin)[0];
}
