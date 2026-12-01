import type { FeatureId } from "@/config/plans";

/**
 * L'accompagnement : la mise en route d'une entreprise, une étape à la fois.
 *
 * Demande du propriétaire, le 19/10/2026 : « si une entreprise se crée, il y a
 * un accompagnement au début pour paramétrer tous les logiciels et aussi pour
 * aider à remplir le logiciel ; elle peut le mettre sur pause et y retourner à
 * tout moment ; un pop-up en bas à droite avec les étapes une par une ; il faut
 * vraiment que ça explique le plus de choses possible, avec des détails ».
 *
 * ── Ce fichier est une DONNÉE, lue des deux côtés ───────────────────────────
 *
 * Le serveur y lit QUELLES étapes valent pour la personne (son forfait, les
 * écrans de son métier) et comment CONSTATER qu'une étape est faite ; la fenêtre
 * y lit les textes. Aucune fonction dans les étapes : elles traversent la
 * frontière serveur → navigateur.
 *
 * ── Comment une étape s'écrit ───────────────────────────────────────────────
 *
 *   • `pourquoi` : ce que l'étape change pour l'entreprise — UNE phrase courte
 *     (« pas trop de texte », sa demande du 19/10/2026) ;
 *   • `gestes` : ce qu'il faut faire, un geste par ligne, AVEC LES MOTS DE
 *     L'ÉCRAN (le libellé du bouton, le nom du champ) — relevés dans le code,
 *     jamais devinés ;
 *   • `details` : ce qui évite une erreur ou fait gagner du temps ;
 *   • `ecran` : l'écran réel où le faire ; le geste lui-même, « Montrez-moi »,
 *     est un guide sur l'écran (`config/accompagnement-guides.ts`) ;
 *   • `gestes` et `details` se lisent sous « Plus de détails », repliés ;
 *   • `constat` : comment savoir, sans rien demander, que c'est fait. Sans
 *     constat, la personne coche « C'est fait » ; une étape `lecture` compte
 *     comme faite quand on la franchit.
 */

/** Constaté dans la base de NØDE OS ou dans les réglages — pas dans une liste de fiches. */
export type ConstatDeBase =
  | "entreprise"
  | "metier"
  | "facturation-electronique"
  | "equipe"
  | "messagerie"
  | "pointage"
  | "planning"
  | "assistant"
  | "preferences-ia"
  | "sessions"
  | "autopilot"
  | "marches"
  | "agenda"
  | "marketseek"
  | "growth";

export type Constat =
  /** Au moins une fiche de ce type existe dans le logiciel de l'entreprise. */
  | { frappe: string; filtres?: unknown[]; mot: readonly [singulier: string, pluriel: string] }
  | { base: ConstatDeBase };

export interface EtapeAccompagnement {
  /** Stable : il est enregistré. Ne jamais renommer. */
  id: string;
  titre: string;
  /** Ce que l'étape change pour l'entreprise. */
  pourquoi: string;
  /** Ce qu'il faut faire, un geste par ligne, avec les mots de l'écran. */
  gestes: string[];
  /** Ce qui évite une erreur ou fait gagner du temps. */
  details?: string[];
  /** L'écran où le faire. */
  ecran?: { href: string; libelle: string };
  /** Un fichier peut remplir l'étape : le paramétrage assisté (`/onboarding`) s'en charge. */
  importer?: boolean;
  constat?: Constat;
  /** Une étape qui se lit seulement : franchie, elle compte comme faite. */
  lecture?: boolean;
  /** Réservée aux forfaits qui comprennent ce logiciel (en plus de celle du chapitre). */
  feature?: FeatureId;
  /**
   * Seulement si l'espace remplit cette condition — ce que ni le forfait ni la
   * liste des écrans retirés ne disent (`CONDITIONS`, tranchées par la route).
   */
  seulementSi?: ConditionEtape;
  /** Faite, elle change le parcours lui-même (le métier retire des écrans) : on le relit en entier. */
  refaitLeParcours?: boolean;
}

/**
 * Ce que la route vérifie pour garder une étape `seulementSi` :
 *
 *   • « plateforme-agreee » : la plateforme de facturation électronique est
 *     branchée sur ce serveur ET ouverte à l'espace (`plateformeDisponible`) ;
 *   • « dossiers-vehicules » : le métier tient des dossiers véhicules
 *     (`aDesDossiers` — la carrosserie) ;
 *   • « marches-publics » : les marchés publics du CRM sont ouverts à l'espace
 *     (`MARCHES_PUBLICS_ESPACES`).
 */
export const CONDITIONS = ["plateforme-agreee", "dossiers-vehicules", "marches-publics"] as const;
export type ConditionEtape = (typeof CONDITIONS)[number];

export interface ChapitreAccompagnement {
  id: string;
  titre: string;
  /** Le chapitre entier ne vaut que si le forfait comprend ce logiciel. */
  feature?: FeatureId;
  etapes: EtapeAccompagnement[];
}

export const CHAPITRES: ChapitreAccompagnement[] = [
  // ── Le départ ─────────────────────────────────────────────────────────────
  {
    id: "depart",
    titre: "Bienvenue",
    etapes: [
      {
        id: "bienvenue",
        titre: "Bienvenue : on met votre espace en route ensemble",
        pourquoi:
          "Une étape à la fois : on paramètre l'entreprise, puis on remplit chaque logiciel. « Montrez-moi » vous guide sur l'écran.",
        lecture: true,
        gestes: [
          "Chaque étape dit pourquoi elle compte, puis ce qu'il faut faire, bouton par bouton, avec les mots exacts de l'écran.",
          "Le bouton coloré de l'étape ouvre directement le bon écran. Cette fenêtre reste là pendant que vous travaillez.",
          "Une étape se coche toute seule dès que c'est fait : votre premier client créé, l'étape « clients » est cochée — par la fiche, par un fichier ou par l'assistant.",
          "Le bouton « – », en haut de cette fenêtre, la met en pause. « Reprendre l'accompagnement » la rouvre à la même étape, même un autre jour ou sur un autre appareil.",
        ],
        details: [
          "Le sommaire (l'icône de liste, en haut de cette fenêtre) montre toutes les étapes et leur état : allez directement à celle qui vous intéresse.",
          "Une étape qui ne vous concerne pas se passe : « Passer ». Elle reste au sommaire, vous pourrez y revenir.",
          "Ce que le logiciel ne peut pas vérifier seul se coche à la main : « C'est fait ».",
          "Fermé par « Je n'en ai plus besoin », l'accompagnement se rouvre depuis le menu de votre compte, en haut de l'accueil : « Accompagnement ».",
        ],
      },
    ],
  },

  // ── L'entreprise ──────────────────────────────────────────────────────────
  {
    id: "entreprise",
    titre: "Votre entreprise",
    feature: "erp",
    etapes: [
      {
        id: "entreprise",
        titre: "Renseignez l'identité de l'entreprise",
        pourquoi:
          "SIREN, TVA, coordonnées : ce qui figure sur chacun de vos devis et de vos factures.",
        gestes: [
          "Ouvrez les paramètres de l'entreprise (le bouton ci-dessous).",
          "« Identité de l'entreprise » : vérifiez la « Raison sociale » — exactement celle de votre extrait d'immatriculation —, la « Devise » et le « Pays ».",
          "« Immatriculation et exercice » : saisissez le « N° de TVA intracommunautaire » (FR suivi de 11 caractères) et la « Date de création ».",
          "« Ce que la réforme a besoin de savoir de vous » : le « SIREN » (9 chiffres), le « Régime de TVA » et « Vous vendez » (des prestations de services, des biens, ou les deux).",
          "« Coordonnées de facturation » : « Téléphone », « E-mail » et « Site web ». Puis cliquez « Enregistrer ».",
        ],
        details: [
          "Le SIREN et le numéro de TVA sont contrôlés pendant la saisie, l'un contre l'autre : « Enregistrer » reste grisé tant qu'un des deux est faux.",
          "En « Franchise en base (pas de TVA facturée) », vos devis et factures sont réglés d'office sur « Exonéré de TVA ».",
          "L'« Exercice comptable en cours » s'affiche sans se modifier : il se clôt et se rouvre tout seul chaque année.",
          "L'étape se coche dès que le SIREN et un moyen de vous joindre (téléphone ou e-mail) sont enregistrés.",
        ],
        ecran: { href: "/settings/entreprise", libelle: "Ouvrir les paramètres de l'entreprise" },
        constat: { base: "entreprise" },
      },
      {
        id: "metier",
        titre: "Choisissez votre métier",
        pourquoi:
          "L'ERP n'affiche alors que les écrans utiles à votre activité, avec les mots de votre métier.",
        gestes: [
          "Ouvrez « Votre métier » (le bouton ci-dessous).",
          "Cliquez la tuile de votre activité : Usinage & mécanique, Bâtiment & travaux, Négoce & commerce, Conseil & services… Celle marquée « Proposé pour vous » est déduite de votre code d'activité.",
          "L'encadré « Ce que votre ERP affiche » compte les écrans retenus : cochez ou décochez-en un par un si besoin.",
          "Cliquez « Enregistrer — N écrans ».",
        ],
        details: [
          "Rien n'est effacé : un écran retiré du menu garde ses données, et revient si vous changez d'avis.",
          "Le métier change aussi des noms : les « Articles » deviennent des « Prestations » en conseil, des « Ouvrages & fournitures » dans le bâtiment.",
          "Choisissez-le avant de créer vos articles : il décide s'ils sont stockés par défaut, et les étapes suivantes s'adaptent aux écrans retenus.",
          "« Autre activité » garde tout l'ERP.",
        ],
        ecran: { href: "/settings/metier", libelle: "Ouvrir Votre métier" },
        constat: { base: "metier" },
        refaitLeParcours: true,
      },
      {
        id: "facturation-electronique",
        titre: "Reliez la facturation électronique",
        pourquoi:
          "Recevoir des factures électroniques est obligatoire depuis le 1er septembre 2026 ; relié, votre espace s'en charge.",
        gestes: [
          "Ouvrez « Facturation électronique » (le bouton ci-dessous).",
          "Dans « Connexion », cliquez « Relier à SUPER PDP » : vous passez sur la page de la plateforme agréée.",
          "Indiquez-y l'adresse e-mail de votre compte SUPER PDP — sans compte, la plateforme vous en ouvre un — puis acceptez.",
          "De retour, l'écran affiche « Votre espace est relié à la plateforme agréée. », avec le nom de l'entreprise.",
          "Vérifiez l'encadré « Votre entreprise » : SIREN, « Régime de TVA » et « Vous vendez » doivent être renseignés.",
        ],
        details: [
          "Les factures de vos fournisseurs arrivent dans « Factures reçues » : « Créer la facture d'achat » les enregistre.",
          "Une facture de vente validée part par la plateforme avec « Envoyer par la plateforme agréée ». Le client doit avoir son SIREN sur sa fiche.",
          "Le guide « Facture électronique 2026-2027 » du site explique la réforme en détail.",
        ],
        ecran: { href: "/settings/facturation-electronique", libelle: "Ouvrir Facturation électronique" },
        constat: { base: "facturation-electronique" },
        // Pas branchée, ou pas encore ouverte à l'espace : son écran dit « rien
        // à faire de votre côté », et l'étape ne pourrait jamais se cocher.
        seulementSi: "plateforme-agreee",
      },
    ],
  },

  // ── L'équipe ──────────────────────────────────────────────────────────────
  {
    id: "equipe",
    titre: "Votre équipe",
    etapes: [
      {
        id: "equipe",
        titre: "Invitez vos collaborateurs",
        pourquoi:
          "Chacun son compte : il voit ce qui le concerne, et ses actions portent son nom.",
        gestes: [
          "Ouvrez « Paramètres », puis « Membres et rôles » (le bouton ci-dessous).",
          "Dans « Inviter un collaborateur », tapez son adresse e-mail.",
          "Choisissez « Collaborateur », ou « Dirigeant » pour un associé qui paramètre avec vous.",
          "Cliquez « Inviter » : il reçoit l'e-mail « Rejoignez … sur NØDE OS », avec un bouton « Rejoindre l'espace » pour créer son mot de passe.",
        ],
        details: [
          "Le lien d'invitation s'affiche aussi à l'écran (« Copier ») : il vaut 14 jours et ne sert qu'une fois.",
          "Un siège n'est facturé qu'à l'acceptation. Une invitation en attente compte déjà dans les places de votre forfait.",
          "« Invitations en attente » : « Renvoyer » ou « Annuler ».",
          "L'étape se coche dès qu'une invitation est partie.",
        ],
        ecran: { href: "/settings/equipe", libelle: "Ouvrir Membres et rôles" },
        constat: { base: "equipe" },
      },
      {
        id: "droits",
        titre: "Décidez qui voit quoi",
        pourquoi:
          "Un rôle par logiciel décide de ce que chacun peut lire ou modifier.",
        lecture: true,
        gestes: [
          "Dans « Équipe & accès par logiciel », chaque collaborateur a un rôle par logiciel ; « Aucun accès » lui ferme le logiciel.",
          "CRM : « Commercial » (ne voit que les pistes et affaires dont il est le commercial) ou « Responsable Commercial ».",
          "ERP : « Gestionnaire Stock & Achats », « Atelier & stock », « Comptable / Facturation » ou « Responsable Comptabilité ». RH : « Gestionnaire RH » ou « Responsable RH ». Projets : « Membre de Projet » ou « Chef de Projet ».",
          "La page « Accès aux écrans » (Paramètres, thème Équipe) retire des écrans précis à une personne : ils disparaissent de ses menus.",
        ],
        details: [
          "À l'arrivée, un Collaborateur reçoit les rôles de base (Commercial, Gestionnaire Stock & Achats, Gestionnaire RH, Membre de Projet) ; un Dirigeant, les rôles de responsable.",
          "Retirer un écran est un confort d'affichage ; ce sont les rôles qui protègent vraiment les données.",
          "Le rôle « Dirigeant » ouvre les réglages et la facturation : réservez-le aux associés.",
        ],
        ecran: { href: "/settings/equipe", libelle: "Ouvrir Membres et rôles" },
      },
    ],
  },

  // ── La messagerie ─────────────────────────────────────────────────────────
  {
    id: "messagerie",
    titre: "Vos e-mails",
    feature: "mail",
    etapes: [
      {
        id: "messagerie",
        titre: "Raccordez votre boîte mail",
        pourquoi:
          "Une boîte raccordée, et vos devis, factures et relances partent de votre adresse.",
        gestes: [
          "Ouvrez « Boîtes mail » (le bouton ci-dessous) et cliquez « Raccorder une boîte ».",
          "« Adresse e-mail » et « Nom affiché » (ce que vos collaborateurs verront dans la liste).",
          "« Votre hébergeur » : Gmail / Google Workspace, OVHcloud, Gandi, IONOS, Infomaniak, Hostinger — les serveurs se remplissent seuls. Sinon : « Autre — je saisis les serveurs ».",
          "« Identifiant de connexion » et « Mot de passe ».",
          "Cochez ce que la boîte doit faire : « Relever les messages reçus », « Envoyer depuis cette adresse »… puis cliquez « Raccorder ». La connexion est essayée avant d'être acceptée.",
        ],
        details: [
          "Gmail demande un « mot de passe d'application » (et non votre mot de passe habituel) : l'écran vous le rappelle.",
          "« Ramener les réponses sur le devis ou la facture concernée » range les réponses de vos clients au bon endroit.",
          "Ajoutez votre « Signature » à la boîte : elle part sous chaque e-mail.",
          "Pour une boîte partagée (contact@…), choisissez « Plusieurs personnes » dans « Qui relève cette boîte ».",
        ],
        ecran: { href: "/settings/messagerie", libelle: "Ouvrir Boîtes mail" },
        constat: { base: "messagerie" },
      },
    ],
  },

  // ── La gestion ────────────────────────────────────────────────────────────
  {
    id: "erp",
    titre: "La gestion (ERP)",
    feature: "erp",
    etapes: [
      {
        id: "clients",
        titre: "Créez vos clients",
        pourquoi:
          "Aucun devis ni aucune facture sans client : c'est la base de tout le reste.",
        gestes: [
          "Ouvrez Gestion › Clients, puis cliquez « Nouveau client ».",
          "« Nom du client » : la raison sociale, telle qu'elle figurera sur les factures.",
          "« Type » : Entreprise (déjà choisi) ou Particulier.",
          "Dépliez « Options » pour le SIREN, le N° de TVA intracommunautaire, le téléphone et l'e-mail.",
          "Cliquez « Enregistrer » : vous arrivez sur la fiche, d'où partent « Nouveau devis » et « Nouvelle facture ».",
        ],
        details: [
          "Le SIREN du client est son adresse dans l'annuaire de la facturation électronique : sans lui, une facture ne peut pas lui être envoyée par la plateforme. Inutile pour un particulier.",
          "Vos clients sont dans un tableur ? « Importer un fichier » : l'assistant lit le fichier et propose les fiches ; vous décochez ce qui ne va pas, puis « Créer N fiches ».",
          "Pas besoin de tout créer d'avance : dans un devis, taper un nom inconnu propose « Créer « … » ».",
          "Une affaire passée à « Gagnée » dans le CRM crée aussi le client ici.",
        ],
        ecran: { href: "/erp/clients", libelle: "Ouvrir Clients" },
        importer: true,
        constat: { frappe: "Customer", mot: ["client enregistré", "clients enregistrés"] },
      },
      {
        id: "articles",
        titre: "Créez vos articles et prestations",
        pourquoi:
          "Vos devis et factures se remplissent en choisissant un article, au lieu de tout retaper.",
        gestes: [
          "Ouvrez Gestion › Articles (« Prestations » ou « Ouvrages & fournitures » selon votre métier), puis cliquez « Nouvel article ».",
          "« Code article » : votre référence interne, qui l'identifie partout. « Désignation » : son nom en clair.",
          "« Famille » et « Unité de mesure » sont déjà remplies (« Toutes les familles », « Pièce ») : changez l'unité si vous comptez en kg, en mètres ou en heures.",
          "Dans « Options » : « Article stocké » (décochez pour une prestation), « Prix de vente indicatif » et « Coût unitaire ».",
          "Cliquez « Enregistrer ».",
        ],
        details: [
          "Le suivi par lot ou par numéro de série se choisit AVANT le premier mouvement de stock : il ne peut plus s'activer ensuite.",
          "« Délai d'achat », « Fournisseur habituel » et « Stock de sécurité » servent au calcul des besoins, qui prépare vos commandes fournisseur.",
          "Un catalogue en tableur ? « Importer un fichier » crée vos articles en une fois.",
          "Commencez par vos cinq ventes les plus fréquentes : elles couvrent l'essentiel de votre facturation.",
        ],
        ecran: { href: "/erp/articles", libelle: "Ouvrir Articles" },
        importer: true,
        constat: { frappe: "Item", mot: ["article enregistré", "articles enregistrés"] },
      },
      {
        id: "fournisseurs",
        titre: "Déclarez vos fournisseurs",
        pourquoi:
          "Pour vos factures d'achat, vos commandes fournisseur et leurs factures électroniques.",
        gestes: [
          "Ouvrez Gestion › Fournisseurs, puis cliquez « Nouveau fournisseur ».",
          "« Nom du fournisseur » et « Type » (Entreprise ou Particulier).",
          "Dans « Options » : son SIREN, son N° de TVA, son téléphone et son e-mail.",
          "Cliquez « Enregistrer » : de sa fiche partent « Nouvelle facture d'achat » et « Nouvelle commande ».",
        ],
        details: [
          "Son SIREN rapproche ses factures électroniques de sa fiche.",
          "Désignez-le « Fournisseur habituel » de vos articles : le calcul des besoins lui adressera ses commandes.",
          "Une liste en tableur ? « Importer un fichier ».",
        ],
        ecran: { href: "/erp/fournisseurs", libelle: "Ouvrir Fournisseurs" },
        importer: true,
        constat: { frappe: "Supplier", mot: ["fournisseur enregistré", "fournisseurs enregistrés"] },
      },
      {
        id: "carrosserie",
        titre: "Ouvrez votre premier dossier véhicule",
        seulementSi: "dossiers-vehicules",
        pourquoi:
          "Un véhicule, un dossier : de son arrivée au devis, puis à la facture, tout au même endroit.",
        gestes: [
          "Ouvrez « Dossiers véhicules » (le bouton ci-dessous), puis « Taux de l'atelier » : vos prix HT de l'heure en tôlerie, peinture et mécanique. Cliquez « Enregistrer les taux ».",
          "Cliquez « Nouveau dossier » : l'« Immatriculation », le « Client » (tapez son nom, ou créez-le), la marque, le modèle, le kilométrage.",
          "Cochez « Pris en charge par une assurance » si c'est le cas, puis cliquez « Ouvrir le dossier ».",
          "Dans le dossier : « Créer le devis » ; le véhicule réparé, « Facturer le dossier ».",
        ],
        details: [
          "Tant que vos taux ne sont pas enregistrés, les dossiers se chiffrent avec des taux de départ : réglez-les d'abord.",
          "Le devis et la facture sont ceux de toute la gestion : TVA, numéro, envoi par e-mail, encaissement.",
          "L'historique d'un véhicule, ce sont ses dossiers : cherchez sa plaque.",
        ],
        ecran: { href: "/erp/carrosserie", libelle: "Ouvrir les dossiers véhicules" },
        // Un dossier est un projet qui porte son étape (`nodeos_etape`).
        constat: { frappe: "Project", filtres: [["nodeos_etape", "is", "set"]], mot: ["dossier ouvert", "dossiers ouverts"] },
      },
      {
        id: "devis",
        titre: "Faites votre premier devis",
        pourquoi:
          "Accepté, un devis devient une commande ou une facture d'un clic.",
        gestes: [
          "Ouvrez Gestion › Devis, puis cliquez « Nouveau devis ».",
          "« Adressé à » : Client ou Prospect (un prospect devient client tout seul à sa première commande). Choisissez-le dans « Client ou prospect ».",
          "« Valable jusqu'au » : passé cette date, le devis bascule seul en « Expiré ». « TVA appliquée » est déjà sur « TVA 20 % ».",
          "« Lignes du devis » : pour chaque ligne, l'« Article », la « Qté », le « Prix unit. » et une « Remise % » s'il y a lieu ; « Ajouter une ligne » pour la suivante. Le « Total HT » se calcule.",
          "« Enregistrer » : le devis part en brouillon. Relisez-le, puis cliquez « Valider ».",
          "Validé, il s'envoie par « Envoyer le devis par e-mail » (PDF joint), et devient une vente par « Convertir en commande » ou « Convertir en facture ».",
        ],
        details: [
          "Un brouillon se modifie librement ; un devis validé ne change plus — c'est ce qui le rend opposable.",
          "« Exonéré de TVA » : pour un export, ou si vous êtes en franchise en base.",
          "Depuis une affaire du CRM, « Créer un devis » le prépare avec le client déjà rempli.",
          "Pour l'envoyer par e-mail, une boîte doit être raccordée (étape « Vos e-mails »).",
        ],
        ecran: { href: "/erp/devis", libelle: "Ouvrir Devis" },
        constat: { frappe: "Quotation", mot: ["devis créé", "devis créés"] },
      },
      {
        id: "commandes",
        titre: "Passez un devis accepté en commande",
        pourquoi:
          "La commande engage la livraison ou la fabrication, et se facture ensuite d'un clic.",
        gestes: [
          "Le plus simple : sur un devis validé, cliquez « Convertir en commande ».",
          "Sinon : Gestion › Commandes, « Nouvelle commande ». Choisissez le « Client ».",
          "« Date de livraison » : pré-remplie à aujourd'hui, mettez la date promise au client.",
          "« Lignes de la commande » : « Article », « Qté », « Prix unit. » et « Remise % ». Puis « Enregistrer » et « Valider ».",
          "Validée, elle se facture par « Créer la facture » — et, si vous livrez du stock, se livre par « Créer le bon de livraison ».",
        ],
        details: [
          "La date de livraison fait apparaître les retards : juste, elle vous les montre à temps.",
          "Le bon de livraison sort les articles du stock ; la facture reprend la commande, rien à ressaisir.",
        ],
        ecran: { href: "/erp/commandes", libelle: "Ouvrir Commandes" },
        constat: { frappe: "Sales Order", mot: ["commande enregistrée", "commandes enregistrées"] },
      },
      {
        id: "factures",
        titre: "Émettez votre première facture",
        pourquoi:
          "Partie d'un devis, la facture reprend tout : rien à ressaisir.",
        gestes: [
          "Le plus simple : ouvrez un devis validé et cliquez « Convertir en facture ».",
          "Sinon : Gestion › Factures de vente, « Nouvelle facture de vente ». Choisissez le « Client » : ses conditions de paiement et sa devise s'appliquent seules.",
          "« Échéance » : laissez vide pour appliquer les conditions de paiement du client.",
          "Vérifiez les lignes et le total, « Enregistrer », puis « Valider » : la facture prend son numéro définitif.",
          "« Envoyer la facture par e-mail » l'adresse au client, PDF joint.",
        ],
        details: [
          "Une facture validée ne se modifie plus et ne se supprime pas : une erreur se corrige par « Créer un avoir ».",
          "La liste montre l'état de chacune : « À encaisser », « En retard », « Payée ».",
        ],
        ecran: { href: "/erp/factures-vente", libelle: "Ouvrir Factures de vente" },
        constat: { frappe: "Sales Invoice", mot: ["facture créée", "factures créées"] },
      },
      {
        id: "paiements",
        titre: "Encaissez un paiement",
        pourquoi:
          "La facture passe « Payée » : personne ne relance un client qui a déjà réglé.",
        gestes: [
          "Le plus simple : sur une facture validée, cliquez « Encaisser ».",
          "Renseignez le « Montant reçu (€) », la « Date », le « Mode » et la « Référence » (n° de virement ou de chèque).",
          "Cliquez « Confirmer … » : le paiement est enregistré, validé et rapproché de la facture.",
          "Pour payer un fournisseur : sur sa facture d'achat validée, « Régler » (l'étape des factures d'achat).",
        ],
        details: [
          "Un paiement par virement, chèque ou carte demande sa référence et sa date : gardez le relevé sous la main.",
        ],
        ecran: { href: "/erp/factures-vente", libelle: "Ouvrir Factures de vente" },
        constat: { frappe: "Payment Entry", mot: ["paiement enregistré", "paiements enregistrés"] },
      },
      {
        id: "factures-achat",
        titre: "Enregistrez vos factures d'achat",
        pourquoi:
          "Vos dépenses au même endroit : la TVA déductible se récupère, et vous voyez ce qu'il reste à payer.",
        gestes: [
          "Ouvrez Gestion › Factures d'achat, puis cliquez « Nouvelle facture d'achat » — ou, sur la fiche du fournisseur, « Nouvelle facture d'achat » : il est déjà choisi.",
          "Choisissez le « Fournisseur » et recopiez le « N° de facture du fournisseur ».",
          "« Date » : celle de la facture reçue (pré-remplie à aujourd'hui). « TVA déductible » est déjà remplie : changez-la si la facture porte un autre taux.",
          "« Lignes de la facture » : « Article », « Qté », « Prix unit. ». Puis « Enregistrer » et « Valider ».",
          "Payée ? Sur la facture validée, « Régler » : « Montant réglé (€) », « Date », « Mode », « Référence », puis « Confirmer ».",
        ],
        details: [
          "Une facture électronique reçue s'enregistre sans rien taper : Facturation électronique, « Factures reçues », « Créer la facture d'achat ».",
          "Partie d'une commande fournisseur, elle se crée par « Saisir la facture » : tout est repris.",
          "La liste montre ce qui reste « À régler » et ce qui est « En retard ».",
        ],
        ecran: { href: "/erp/factures-achat", libelle: "Ouvrir Factures d'achat" },
        constat: { frappe: "Purchase Invoice", mot: ["facture d'achat enregistrée", "factures d'achat enregistrées"] },
      },
      {
        id: "commandes-fournisseur",
        titre: "Commandez à vos fournisseurs",
        pourquoi:
          "Ce qui est commandé se suit jusqu'à la réception et à la facture, sans rien ressaisir.",
        gestes: [
          "Ouvrez Gestion › Commandes fournisseur, puis cliquez « Nouvelle commande fournisseur » (ou « Nouvelle commande » sur la fiche du fournisseur).",
          "Choisissez le « Fournisseur ». « Réception prévue » est pré-remplie à aujourd'hui : mettez la date annoncée.",
          "« Lignes de la commande » : « Article », « Qté », « Prix unit. ». Puis « Enregistrer » et « Valider ».",
          "À l'arrivée, « Enregistrer la réception » ; à la facture, « Saisir la facture ».",
        ],
        details: [
          "La réception fait entrer les articles en stock. Sans stock à suivre, elle n'est pas proposée : « Saisir la facture » suffit.",
          "Si vous fabriquez, le « Calcul des besoins » prépare ces commandes d'après vos commandes clients : « Créer la commande ».",
        ],
        ecran: { href: "/erp/commandes-fournisseur", libelle: "Ouvrir Commandes fournisseur" },
        constat: { frappe: "Purchase Order", mot: ["commande fournisseur passée", "commandes fournisseur passées"] },
      },
    ],
  },

  // ── Le stock ──────────────────────────────────────────────────────────────
  //
  // Pour les métiers qui suivent un stock (négoce, industrie) : l'écran des
  // mouvements est retiré aux autres, et l'étape avec lui.
  {
    id: "stock",
    titre: "Le stock",
    feature: "erp",
    etapes: [
      {
        id: "stock-initial",
        titre: "Saisissez votre stock de départ",
        pourquoi:
          "Ce que vous avez en rayon aujourd'hui ; ventes, achats et fabrications le feront ensuite bouger tout seuls.",
        gestes: [
          "D'abord, dans les « Options » de chaque article stocké, son « Coût unitaire » : sans lui, l'entrée en stock est refusée.",
          "Ouvrez Gestion › Mouvements de stock, puis cliquez « Nouveau mouvement de stock ».",
          "« Type de mouvement » : « Réception — ce qui entre en stock », déjà choisi.",
          "« Articles déplacés » : pour chaque article, la « Qté » en stock et l'entrepôt où elle est rangée, dans « Vers ».",
          "Cliquez « Enregistrer », puis « Valider » : le stock est en place.",
        ],
        details: [
          "Vos entrepôts sont créés avec l'entreprise (magasin, produits finis, en-cours…). Un dépôt de plus : Gestion › Entrepôts, « Nouvel entrepôt ».",
          "Le suivi « par lot » ou « par numéro de série » se coche sur l'article AVANT ce premier mouvement : ensuite, ce n'est plus possible.",
          "Ensuite, un bon de livraison sort le stock, une réception le fait entrer : plus rien à saisir à la main.",
        ],
        ecran: { href: "/erp/mouvements-stock", libelle: "Ouvrir Mouvements de stock" },
        constat: {
          frappe: "Stock Entry",
          filtres: [["docstatus", "=", 1]],
          mot: ["mouvement de stock validé", "mouvements de stock validés"],
        },
      },
    ],
  },

  // ── La fabrication ────────────────────────────────────────────────────────
  //
  // Pour les métiers qui fabriquent : les écrans de production sont retirés
  // aux autres, et ces étapes avec eux. Dans l'ordre où elles se servent :
  // les postes, les opérations qui s'y font, la gamme qui les enchaîne, la
  // nomenclature qui dit les composants, et l'ordre qui lance le tout.
  {
    id: "fabrication",
    titre: "La fabrication",
    feature: "erp",
    etapes: [
      {
        id: "postes-travail",
        titre: "Déclarez vos postes de travail",
        pourquoi:
          "Vos machines et leurs heures d'ouverture : ce qui chiffre chaque opération et planifie l'atelier.",
        gestes: [
          "Ouvrez Gestion › Postes de travail, puis cliquez le bouton de création (« Nouveau poste de travail »).",
          "« Nom du poste » (« Tour CN », « Centre d'usinage »…) et « Main-d'œuvre, par heure ».",
          "« Horaires d'ouverture, chaque jour ouvré » : au moins une plage, « De (hh:mm) » et « À (hh:mm) » — 08:00 à 12:00, puis 13:30 à 17:00.",
          "Dans « Options » : l'énergie, les outils et l'amortissement par heure, et les « Fabrications en parallèle ». Puis « Enregistrer ».",
        ],
        details: [
          "Le « Coût horaire total » se calcule sur la fiche : c'est lui qui chiffre vos opérations.",
          "Un travail confié à l'extérieur : cochez « Poste sous-traité », avec le délai du sous-traitant.",
          "« Maintenance », dans le menu de l'atelier, planifie ensuite l'entretien de chaque machine.",
        ],
        ecran: { href: "/erp/postes-travail", libelle: "Ouvrir Postes de travail" },
        constat: { frappe: "Workstation", mot: ["poste déclaré", "postes déclarés"] },
      },
      {
        id: "operations",
        titre: "Nommez vos opérations",
        pourquoi:
          "Tournage, fraisage, contrôle : chaque geste d'atelier a son nom et son poste.",
        gestes: [
          "Ouvrez Gestion › Opérations, puis cliquez « Nouvelle opération ».",
          "« Nom de l'opération » (« Tournage », « Contrôle »…) et son « Poste habituel ».",
          "Cliquez « Enregistrer ». Une opération par geste d'atelier.",
        ],
        details: [
          "Dans une gamme, taper un nom d'opération inconnu propose de la créer : inutile de tout déclarer d'avance.",
        ],
        ecran: { href: "/erp/operations", libelle: "Ouvrir Opérations" },
        constat: { frappe: "Operation", mot: ["opération nommée", "opérations nommées"] },
      },
      {
        id: "gammes",
        titre: "Enchaînez-les en gammes",
        pourquoi:
          "La gamme dit dans quel ordre, sur quel poste et en combien de minutes une pièce se fabrique.",
        gestes: [
          "Ouvrez Gestion › Gammes, puis cliquez « Nouvelle gamme ».",
          "« Nom de la gamme » : la pièce, ou la famille de pièces.",
          "« Opérations, dans l'ordre » : sur chaque ligne, l'« Opération », le « Poste » et les « Minutes » par pièce ; « Réglage » pour un temps fixe, quelle que soit la quantité.",
          "Cliquez « Enregistrer ».",
        ],
        details: [
          "Une gamme sert à plusieurs nomenclatures : rattachez-la dans les « Options » de la nomenclature, champ « Gamme ».",
        ],
        ecran: { href: "/erp/gammes", libelle: "Ouvrir Gammes" },
        constat: { frappe: "Routing", mot: ["gamme décrite", "gammes décrites"] },
      },
      {
        id: "nomenclatures",
        titre: "Décrivez ce que vous fabriquez",
        pourquoi:
          "Les composants de chaque produit : achats, stock et coût de revient en découlent.",
        gestes: [
          "Ouvrez Gestion › Nomenclatures (« Recettes » en agroalimentaire), puis cliquez le bouton de création.",
          "« Article à fabriquer » : le produit fini, un article déjà créé. « Quantité produite » : 1, ou la taille d'un lot.",
          "« Composants » : chaque matière ou pièce, avec sa « Qté ». Dans « Options », la « Gamme ».",
          "Cliquez « Enregistrer », puis « Valider » : elle peut servir aux ordres de fabrication.",
        ],
        details: [
          "Le « Coût de revient » s'affiche sur la fiche : la matière, plus les opérations.",
          "Sur une nomenclature validée, « Lancer une fabrication » prépare l'ordre de fabrication.",
        ],
        ecran: { href: "/erp/nomenclatures", libelle: "Ouvrir Nomenclatures" },
        constat: { frappe: "BOM", mot: ["nomenclature décrite", "nomenclatures décrites"] },
      },
      {
        id: "ordres-fabrication",
        titre: "Lancez une fabrication",
        pourquoi:
          "L'ordre de fabrication crée les fiches de travail de l'atelier et fait entrer les pièces finies en stock.",
        gestes: [
          "Le plus simple : sur une nomenclature validée, cliquez « Lancer une fabrication ».",
          "Sinon : Gestion › Ordres de fabrication, « Nouvel ordre de fabrication » : « Article à fabriquer », « Nomenclature », « Quantité à produire » et « Début prévu ».",
          "« Entrepôt de la matière » et « Entrepôt des pièces finies » sont déjà remplis.",
          "Cliquez « Enregistrer », puis « Lancer la fabrication » : une fiche de travail par opération, l'atelier peut pointer.",
          "Fabriqué : « Déclarer la production », puis « Confirmer ».",
        ],
        details: [
          "Les fiches de travail se pointent à la borne ou sur leur fiche : « Pointer », puis « Terminer ».",
          "Le « Pilotage atelier » montre la charge de chaque poste et les retards ; le « Calcul des besoins » prépare les ordres d'après vos commandes.",
        ],
        ecran: { href: "/erp/ordres-fabrication", libelle: "Ouvrir Ordres de fabrication" },
        constat: { frappe: "Work Order", mot: ["ordre de fabrication créé", "ordres de fabrication créés"] },
      },
    ],
  },

  // ── Le CRM ────────────────────────────────────────────────────────────────
  {
    id: "crm",
    titre: "Le CRM",
    feature: "crm",
    etapes: [
      {
        id: "pistes",
        titre: "Créez vos premières pistes",
        pourquoi:
          "Un contact noté tout de suite ne se perd pas : un appel, une carte de visite, un salon.",
        gestes: [
          "Ouvrez CRM › Pistes, puis cliquez « Nouvelle piste ».",
          "Seul le « Prénom » est obligatoire. Ajoutez le « Nom », l'« Entreprise », l'« E-mail » et le « Téléphone ».",
          "« État » : Nouvelle, Contactée, À entretenir, Qualifiée… — il dit où vous en êtes avec elle.",
          "Dans « Options » : l'« Adresse », le « Code postal » et la « Ville » placent la piste sur la carte du CRM ; l'« Origine » dit d'où elle vient.",
          "Cliquez « Enregistrer ».",
        ],
        details: [
          "Renseignez toujours l'« Origine » (salon, recommandation, site web…) : c'est elle qui vous dira, plus tard, quels canaux rapportent.",
          "« Commercial » : celui qui la suit. Un collaborateur au rôle « Commercial » ne voit que les siennes.",
          "« Couleur » : un repère à vous — à rappeler, gros compte… Toute l'équipe le voit.",
          "Vos contacts sont dans un tableur ? Joignez-le à l'assistant du CRM et demandez « Importe en pistes le tableau que je joins ».",
        ],
        ecran: { href: "/crm/pistes", libelle: "Ouvrir Pistes" },
        constat: { frappe: "CRM Lead", mot: ["piste enregistrée", "pistes enregistrées"] },
      },
      {
        id: "affaires",
        titre: "Suivez une affaire",
        pourquoi:
          "Une vente, du premier rendez-vous à la signature : montant, échéance, avancement.",
        gestes: [
          "Le plus simple : ouvrez une piste qualifiée et cliquez « Convertir en affaire ». Renseignez le « Montant attendu (€) » et l'« Échéance », puis « Convertir ».",
          "L'entreprise rejoint votre carnet, la personne devient son interlocuteur, la piste passe « Qualifiée », et vous arrivez sur l'affaire.",
          "Sans piste : CRM › Affaires, « Nouvelle affaire ». Tapez le nom de l'« Entreprise » ; si elle n'est pas dans le carnet, la liste propose de la créer.",
          "Faites avancer l'« État » au fil de la vente : Qualification, Démonstration, Proposition, Négociation, Prête à conclure, puis Gagnée ou Perdue.",
        ],
        details: [
          "La vue « Tableau » range les affaires en colonnes, une par état : déplacez une carte pour la faire avancer.",
          "Sur l'affaire, « Créer un devis » le prépare dans la gestion, le client déjà rempli.",
          "« Prochaine étape » : notez le geste suivant — c'est ce que l'équipe lira en ouvrant l'affaire.",
        ],
        ecran: { href: "/crm/affaires", libelle: "Ouvrir Affaires" },
        constat: { frappe: "CRM Deal", mot: ["affaire suivie", "affaires suivies"] },
      },
      {
        id: "relances",
        titre: "Programmez vos relances",
        pourquoi:
          "Une affaire se perd surtout par oubli : la relance vous attend le jour venu.",
        gestes: [
          "Ouvrez CRM › Relances, puis cliquez « Nouvelle relance ».",
          "« À faire » : le geste, en une phrase (« Rappeler pour le devis »). « État » reste sur « À faire ».",
          "Choisissez l'« Échéance » et la « Priorité » ; dans « Options », « Assignée à » la confie à un collaborateur.",
          "Cliquez « Enregistrer ». Le jour venu, ouvrez-la et cliquez « Marquer faite ».",
        ],
        details: [
          "Plus rapide : sur la fiche d'une piste, le panneau « Relances » pose la « Prochaine relance » et son « Échéance », puis « Ajouter ».",
          "Une relance sans date n'apparaît nulle part et ne sera pas faite : donnez-lui toujours une échéance réelle.",
        ],
        ecran: { href: "/crm/relances", libelle: "Ouvrir Relances" },
        constat: { frappe: "CRM Task", mot: ["relance programmée", "relances programmées"] },
      },
      {
        id: "marches",
        titre: "Suivez les marchés publics de votre métier",
        seulementSi: "marches-publics",
        pourquoi:
          "Les appels d'offres ouverts, triés d'après votre métier : un clic, et le marché devient une affaire.",
        gestes: [
          "Ouvrez CRM › Marchés publics : l'onglet « Pour vous » montre les annonces qui vous correspondent.",
          "Le tri ne vous ressemble pas ? « Régler le tri » : « Vos métiers », « Votre département », puis « Enregistrer le tri ».",
          "Sur une annonce, « Suivre » : l'acheteur entre au carnet, et une affaire est créée avec la date limite de réponse.",
          "« Écarter » retire une annonce de la liste, pour toute l'équipe.",
        ],
        details: [
          "Le SIREN de l'entreprise (étape « Votre entreprise ») sert à deviner votre métier et votre zone.",
          "« Résumer » lit l'avis pour vous, contre quelques crédits.",
        ],
        ecran: { href: "/crm/marches", libelle: "Ouvrir Marchés publics" },
        constat: { base: "marches" },
      },
    ],
  },

  // ── Les ressources humaines ──────────────────────────────────────────────
  {
    id: "rh",
    titre: "Les ressources humaines",
    feature: "rh",
    etapes: [
      {
        id: "salaries",
        titre: "Créez les fiches de vos salariés",
        pourquoi:
          "La fiche salarié ouvre tout le reste : congés, pointage, planning, notes de frais.",
        gestes: [
          "Ouvrez RH › Salariés, puis cliquez « Nouveau salarié ».",
          "Obligatoires : « Prénom », « Genre », « Date de naissance », « Date d'entrée » et « Statut » (« En poste », déjà choisi).",
          "Corrigez les deux dates : elles sont pré-remplies avec la date du jour, et la fiche est refusée tant que la date de naissance n'est pas la vraie.",
          "Dans « Options » : le « Poste », le « Service » et l'« E-mail professionnel ».",
          "Cliquez « Enregistrer » : de sa fiche partent « Attribuer des congés », « Demande de congé » et « Note de frais ».",
        ],
        details: [
          "« Genre » propose les valeurs du logiciel RH, en anglais : c'est lui qui les fournit.",
          "Une liste du personnel en tableur ? « Importer un fichier » crée toutes les fiches. Ce que le fichier ne dit pas est posé provisoirement : l'écran de l'import vous dit quelles fiches compléter.",
          "Quand un salarié part : « Statut » sur « Parti », et sa « Date de sortie ».",
        ],
        ecran: { href: "/rh/salaries", libelle: "Ouvrir Salariés" },
        importer: true,
        constat: { frappe: "Employee", mot: ["salarié enregistré", "salariés enregistrés"] },
      },
      {
        id: "jours-feries",
        titre: "Vos jours fériés sont déjà là",
        lecture: true,
        pourquoi:
          "Le calendrier de l'année est déjà là : les jours fériés ne sont pas décomptés des congés.",
        gestes: [
          "Le calendrier « Jours fériés » de l'année a été créé avec votre espace : les jours fériés français et les week-ends, appliqués à toute l'entreprise.",
          "Ouvrez RH › Jours fériés pour le vérifier.",
          "Pour l'année suivante : « Nouveau calendrier », avec son « Nom du calendrier » (« Jours fériés 2027 ») et ses dates « Du » et « Au ».",
        ],
        ecran: { href: "/rh/jours-feries", libelle: "Ouvrir Jours fériés" },
      },
      {
        id: "conges",
        titre: "Ouvrez les soldes de congés",
        pourquoi:
          "Sans solde attribué, un salarié ne peut poser aucun congé.",
        gestes: [
          "Ouvrez RH › Soldes de congés, puis cliquez « Nouvelle attribution » (ou « Attribuer des congés » sur la fiche du salarié).",
          "Choisissez le « Salarié » et le « Type de congé ».",
          "« Du » et « Au » : la période de référence. « Jours attribués » : le solde ouvert sur cette période.",
          "« Enregistrer », puis « Valider » : le solde est ouvert.",
          "Les demandes se posent ensuite dans RH › Congés, « Nouvelle demande de congé » ; sur la demande, « Approuver » ou « Refuser ».",
        ],
        details: [
          "« Type de congé » affiche les noms du logiciel RH, en anglais (« Casual Leave »…) ; les listes, elles, les montrent en français.",
          "« Demi-journée » : une demande d'une demi-journée, sur le premier jour.",
          "Les jours fériés du calendrier ne sont pas décomptés du solde.",
        ],
        ecran: { href: "/rh/attributions-conges", libelle: "Ouvrir Soldes de congés" },
        constat: { frappe: "Leave Allocation", mot: ["solde attribué", "soldes attribués"] },
      },
      {
        id: "notes-frais",
        titre: "Remboursez une note de frais",
        pourquoi:
          "Un repas, un déplacement : la dépense du salarié est approuvée puis remboursée, sans papier perdu.",
        gestes: [
          "Sur la fiche du salarié, cliquez « Note de frais » (ou RH › Notes de frais, « Nouvelle note de frais »).",
          "« Dépenses » : pour chacune, sa « Nature », sa « Date », un « Détail » et le « Montant ».",
          "Cliquez « Enregistrer », puis, sur la note, « Approuver » (ou « Refuser »).",
          "Payée au salarié : « Rembourser … ».",
        ],
        details: [
          "La liste range les notes : « À statuer », « Approuvées », « Refusées ».",
          "Les comptes de chaque nature de dépense sont réglés d'office : rien à paramétrer.",
        ],
        ecran: { href: "/rh/notes-frais", libelle: "Ouvrir Notes de frais" },
        constat: { frappe: "Expense Claim", mot: ["note de frais", "notes de frais"] },
      },
      {
        id: "pointage",
        titre: "Installez la borne de pointage",
        pourquoi:
          "Vos salariés pointent à l'entrée avec un code ; les heures remontent toutes seules.",
        gestes: [
          "Ouvrez « Pointage » (le bouton ci-dessous). Dans « Bornes », nommez la borne (« Entrée principale ») et cliquez « Installer une borne ».",
          "Notez le jeton affiché : il ne sera plus jamais montré. Puis « J'ai noté, masquer ».",
          "Sur le PC ou la tablette de l'entrée, ouvrez l'adresse de votre espace suivie de /pointage, saisissez le jeton dans « Installer cette borne », puis « Installer ». Laissez la page ouverte en plein écran.",
          "Dans « Codes des salariés », cliquez « + » devant chaque nom (« Sans code ») pour lui créer son code, et remettez-le-lui de la main à la main.",
        ],
        details: [
          "« Réglages de la borne » : la « Longueur du code » (2 à 6 chiffres), et le « Pointage de production » pour l'atelier.",
          "Prévenez vos salariés et inscrivez le pointage à votre registre des traitements : l'écran rappelle ce que la loi demande.",
          "Une borne perdue se désactive d'un clic, sur la même page.",
        ],
        ecran: { href: "/settings/pointage", libelle: "Ouvrir Pointage" },
        constat: { base: "pointage" },
      },
    ],
  },

  // ── Les projets ───────────────────────────────────────────────────────────
  {
    id: "projets",
    titre: "Les projets",
    feature: "gantt",
    etapes: [
      {
        id: "projets",
        titre: "Créez votre premier projet",
        pourquoi:
          "Un chantier ou une mission : ses tâches, ses dates, son client.",
        gestes: [
          "Ouvrez Projets › Projets, puis cliquez « Nouveau projet ».",
          "« Nom du projet » et « État » (« En cours », déjà choisi) sont obligatoires.",
          "Renseignez le « Début prévu » et la « Fin prévue » ; dans « Options », le « Client ».",
          "Cliquez « Enregistrer » : de sa fiche partent « Nouvelle tâche » et « Saisir du temps ».",
        ],
        details: [
          "Un projet rattaché à un client relie le temps passé à ce qui sera facturé.",
          "Vos projets sont dans un tableur ? Joignez-le à l'assistant de Projets : il les crée, vous validez.",
        ],
        ecran: { href: "/gantt/projets", libelle: "Ouvrir Projets" },
        constat: { frappe: "Project", mot: ["projet créé", "projets créés"] },
      },
      {
        id: "taches",
        titre: "Découpez-le en tâches",
        pourquoi:
          "Qui fait quoi, et quand : les tâches datées apparaissent sur le Gantt.",
        gestes: [
          "Sur la fiche du projet, cliquez « Nouvelle tâche » (ou Projets › Tâches, « Nouvelle tâche »).",
          "« Intitulé » et « État » (« À faire ») sont obligatoires ; vérifiez le « Projet ».",
          "Posez le « Début prévu » et la « Fin prévue ».",
          "Cliquez « Enregistrer ». Au fil du travail : « Démarrer », puis « Terminer ».",
        ],
        details: [
          "« Tâche parente » découpe un gros lot en sous-tâches ; « Jalon » marque une échéance sans durée (une livraison, une réception).",
          "Vingt minutes par semaine : passez en revue les tâches en retard — terminée, replanifiée à une vraie date, ou abandonnée.",
        ],
        ecran: { href: "/gantt/taches", libelle: "Ouvrir Tâches" },
        constat: { frappe: "Task", mot: ["tâche créée", "tâches créées"] },
      },
      {
        id: "temps",
        titre: "Saisissez le temps passé",
        pourquoi:
          "Le temps passé sur chaque projet : ce qu'il coûte vraiment, et ce qui reste à facturer.",
        gestes: [
          "Sur la fiche du projet (ou d'une tâche), cliquez « Saisir du temps » : le projet est déjà rempli.",
          "« Temps passé » : une ligne par activité — l'« Activité », la « Tâche », le « Début » et les « Heures ».",
          "Choisissez le « Salarié » si la feuille est à son nom. Puis « Enregistrer » et « Valider ».",
        ],
        details: [
          "Les activités courantes sont déjà là : Planification, Recherche, Exécution, Communication…",
          "À l'atelier, la borne de pointage de production remplit les feuilles de temps toute seule.",
        ],
        ecran: { href: "/gantt/feuilles-temps", libelle: "Ouvrir Feuilles de temps" },
        constat: { frappe: "Timesheet", mot: ["feuille de temps", "feuilles de temps"] },
      },
      {
        id: "planning",
        titre: "Posez le planning de l'équipe",
        feature: "rh",
        pourquoi:
          "Qui travaille où, et quand : chacun retrouve sa semaine.",
        gestes: [
          "Ouvrez Projets › Planning d'équipe : une ligne par salarié en poste, une colonne par jour.",
          "Survolez une case et cliquez son « + » : le panneau « Nouveau créneau » s'ouvre.",
          "Choisissez le genre (Chantier, Atelier, Bureau, Déplacement…) et l'horaire : « De » et « À », ou un horaire type (« Journée 8 h – 17 h », « Matin 8 h – 12 h »…).",
          "« Pour » le rattache à une affaire, un projet ou un ordre de fabrication ; « Répéter » le pose sur d'autres jours. Puis « Poser le créneau ».",
          "Glissez un créneau pour le déplacer (Alt pour le dupliquer) ; « Copier une semaine » recopie la précédente.",
        ],
        details: [
          "Les alertes préviennent d'un chevauchement, d'un congé, d'un repos de moins de 11 heures ou d'une semaine de plus de 48 heures. Elles n'empêchent rien : c'est vous qui décidez.",
          "Il faut des fiches salariés en poste : sans elles, l'écran affiche « Aucun salarié actif ».",
        ],
        ecran: { href: "/gantt/equipe", libelle: "Ouvrir Planning d'équipe" },
        constat: { base: "planning" },
      },
    ],
  },

  // ── L'assistant ───────────────────────────────────────────────────────────
  {
    id: "assistant",
    titre: "L'assistant IA",
    feature: "conversation",
    etapes: [
      {
        id: "assistant",
        titre: "Confiez une tâche à l'assistant",
        pourquoi:
          "Il lit vos données et prépare le travail ; rien ne part sans votre accord.",
        gestes: [
          "Dans un logiciel (le CRM, par exemple), cliquez le bouton rond de l'assistant, en bas à droite — juste sous cette fenêtre.",
          "Cliquez une des questions proposées, ou écrivez la vôtre comme à un collègue : « Quelles pistes n'ont pas bougé depuis 15 jours ? »",
          "Quand il veut écrire ou envoyer, une carte « Votre accord est nécessaire » montre exactement quoi : « Faire » l'accepte, « Ne rien faire » l'arrête.",
          "Pendant qu'il travaille, le bouton d'envoi devient « Arrêter » : il s'arrête à tout moment.",
        ],
        details: [
          "Une étape de travail coûte un crédit (deux au niveau Expert) ; une étape qui n'a rien produit est rendue. Le total s'affiche sous sa réponse.",
          "Le trombone joint un fichier (tableur, PDF, 4 Mo au plus) : il en tire des fiches, que vous validez avant qu'elles soient créées.",
          "Une proposition à corriger ? Écrivez la correction pendant que la carte attend : il refait la proposition.",
          "Vérifiez ses premières réponses contre vos listes : c'est ainsi qu'on apprend à lui faire confiance.",
        ],
        constat: { base: "assistant" },
      },
      {
        id: "preferences-ia",
        titre: "Réglez l'assistant à votre façon",
        pourquoi:
          "Un assistant qui connaît votre métier répond juste du premier coup.",
        gestes: [
          "Ouvrez la Configuration IA (le bouton ci-dessous).",
          "Dans « Réglages de l'entreprise » : le « Ton et style par défaut » (vouvoiement professionnel, tutoiement, bref et factuel, chaleureux) et la « Langue par défaut ».",
          "Remplissez le « Contexte métier » : votre activité, vos clients, vos produits, votre vocabulaire.",
          "Posez des « Garde-fous » : ce qu'il ne doit jamais faire ou dire. Puis « Enregistrer ».",
        ],
        details: [
          "Chaque collaborateur règle aussi ses préférences dans « Mes réglages » ; par défaut, il suit celles de l'entreprise.",
        ],
        ecran: { href: "/ia/configuration", libelle: "Ouvrir la Configuration IA" },
        constat: { base: "preferences-ia" },
      },
    ],
  },

  // ── Plus loin ─────────────────────────────────────────────────────────────
  {
    id: "plus-loin",
    titre: "Pour aller plus loin",
    etapes: [
      {
        id: "agenda",
        titre: "Vos échéances dans votre agenda",
        pourquoi:
          "Relances, tâches, congés : ils s'affichent dans Google Agenda, Outlook ou Apple, et s'y mettent à jour seuls.",
        gestes: [
          "Ouvrez les connecteurs (le bouton ci-dessous), puis la tuile « Votre agenda ».",
          "Cochez ce que vous voulez y voir : « Mes rendez-vous », « Mon planning », « Mes relances », « Mes tâches de projet », « Mes congés »…",
          "Cliquez « Créer mon lien d'agenda ».",
          "Puis votre agenda : « Google Agenda », « Outlook » ou « Calendrier d'Apple » — ou copiez le lien pour un autre.",
        ],
        details: [
          "Le lien est à vous seul : chaque collaborateur crée le sien.",
          "Sur la même page, « Les salons de l'équipe » prévient votre Slack, Teams ou Google Chat d'une affaire gagnée ou d'un paiement reçu.",
        ],
        ecran: { href: "/ia/connecteurs", libelle: "Ouvrir les connecteurs" },
        constat: { base: "agenda" },
      },
      {
        id: "sessions",
        titre: "Enregistrez une réunion",
        feature: "sessions",
        pourquoi:
          "Une réunion enregistrée devient un compte rendu : décisions, actions, échéances.",
        gestes: [
          "Ouvrez « Nouvel enregistrement » (le bouton ci-dessous).",
          "Cochez d'abord l'attestation : « J'atteste avoir informé les participants de cet enregistrement et de son analyse automatique. »",
          "Choisissez le type (Réunion, Entretien, Audit) et « Qui pourra lire le compte-rendu » : toute l'entreprise, ou vous seul.",
          "Cliquez « Enregistrer », puis « Arrêter l'enregistrement » à la fin. « Importer un fichier » analyse un enregistrement déjà fait.",
        ],
        details: [
          "Compter 2 crédits par minute commencée (2 au moins), et 2 pour l'analyse.",
          "Sans l'attestation cochée, l'enregistrement ne démarre pas : c'est une obligation légale.",
        ],
        ecran: { href: "/sessions/nouvelle", libelle: "Nouvel enregistrement" },
        constat: { base: "sessions" },
      },
      {
        id: "autopilot",
        titre: "Automatisez une tâche qui revient",
        feature: "autopilot",
        pourquoi:
          "Ce qui revient chaque semaine se fait tout seul, à l'heure dite.",
        gestes: [
          "Ouvrez Autopilot › Tâches et cliquez « Nouvelle automatisation ».",
          "Donnez-lui un « Nom » (« Point d'équipe du lundi ») et choisissez « Que doit-elle faire ? » : envoyer un résumé par e-mail, recevoir ce qui demande votre attention, alerter sur les factures en retard…",
          "« Quand ? » : tous les jours, du lundi au vendredi, une fois par semaine ou par mois, et l'heure.",
          "« Voir le message » pour le relire, puis « Programmer ».",
        ],
        details: [
          "Une automatisation qui envoie des e-mails a besoin d'une boîte raccordée (étape « Vos e-mails »).",
          "Une tâche programmée ne fait jamais seule ce qui demande votre accord : elle s'arrête et vous le dit.",
        ],
        ecran: { href: "/autopilot/taches", libelle: "Ouvrir Autopilot › Tâches" },
        constat: { base: "autopilot" },
      },
      {
        id: "marketseek",
        titre: "Faites étudier votre marché",
        feature: "marketseek",
        pourquoi:
          "Une étude de marché sourcée, pour éclairer une décision : un produit, une zone, un prix.",
        gestes: [
          "Ouvrez MarketSeek, puis cliquez « Nouvelle étude ».",
          "« Sujet » : ce que vous voulez étudier. « Périmètre » : vide, c'est la France. « La décision à éclairer » : ce que l'étude doit vous aider à trancher.",
          "Cochez « Croiser avec les données de mon entreprise » pour qu'elle tienne compte de vos ventes.",
          "Cliquez « Lancer l'étude » : 60 crédits, remboursés si l'étude échoue.",
        ],
        ecran: { href: "/marketseek", libelle: "Ouvrir MarketSeek" },
        constat: { base: "marketseek" },
      },
      {
        id: "growth",
        titre: "Préparez une séquence de relance",
        feature: "growth",
        pourquoi:
          "Des e-mails qui partent seuls, au bon rythme, vers les pistes ou les devis qui dorment.",
        gestes: [
          "Ouvrez Growth Engine, puis cliquez « Nouvelle séquence ».",
          "« Nom », et « Ce que vous voulez obtenir ».",
          "« À qui » : « Pistes CRM », « Affaires CRM sans mouvement », « Devis sans réponse » ou « Clients sans commande ».",
          "« Les messages » : « Rédiger avec l'IA », puis relisez l'« Objet » et le « Texte ». « Les règles » : combien de messages par jour, au plus.",
          "« Enregistrer le brouillon » : rien ne part avant que vous cliquiez « Activer ».",
        ],
        details: [
          "Il faut une boîte raccordée (étape « Vos e-mails ») pour l'activer.",
          "Un crédit par message envoyé, deux par rédaction de l'IA.",
        ],
        ecran: { href: "/growth", libelle: "Ouvrir Growth Engine" },
        constat: { base: "growth" },
      },
      {
        id: "formations",
        titre: "Les formations, pour chaque logiciel",
        lecture: true,
        pourquoi:
          "Une formation par logiciel, à suivre à votre rythme — utile pour un nouveau collaborateur.",
        gestes: [
          "Ouvrez les formations (le bouton ci-dessous).",
          "Choisissez celle du logiciel qui vous intéresse : elle reprend là où vous l'aviez laissée.",
        ],
        ecran: { href: "/ia/cours", libelle: "Ouvrir les formations" },
      },
      {
        id: "fin",
        titre: "Votre espace est prêt",
        lecture: true,
        pourquoi:
          "Les bases sont posées. L'accompagnement se rouvre à tout moment depuis votre menu.",
        gestes: [
          "Cliquez « Terminer » pour fermer l'accompagnement.",
          "Pour le rouvrir : le menu de votre compte, en haut de l'accueil, « Accompagnement ».",
          "Une question ? Paramètres › Support.",
        ],
      },
    ],
  },
];

/**
 * Les écrans du logiciel qui n'ont PAS d'étape — et pourquoi.
 *
 * Sa demande du 19/10/2026 : que l'accompagnement « permette de renseigner tout
 * ce qui doit être fait dans le logiciel ». Chaque écran de saisie a donc son
 * étape, ou sa ligne ici : `tests/accompagnement-contenu.test.mts` refuse un
 * écran qui n'a ni l'une ni l'autre — un logiciel ajouté demain ne passera pas
 * inaperçu.
 */
export const ECRANS_SANS_ETAPE: Readonly<Record<string, string>> = {
  // La gestion
  "erp/paiements": "Un paiement se saisit depuis sa facture (« Encaisser », « Régler ») : les étapes des paiements et des factures d'achat.",
  "erp/ecritures": "Elles naissent des factures et des paiements ; une écriture à la main est l'affaire de l'expert-comptable.",
  "erp/plan-comptable": "Le plan comptable général est installé avec l'entreprise.",
  "erp/bons-livraison": "Créés depuis la commande (« Créer le bon de livraison ») : l'étape des commandes.",
  "erp/receptions": "Créées depuis la commande fournisseur (« Enregistrer la réception ») : son étape.",
  "erp/entrepots": "Créés avec l'entreprise ; l'étape du stock de départ dit comment en ajouter un.",
  "erp/fiches-travail": "Créées en lançant un ordre de fabrication, une par opération.",
  "erp/atelier": "Le pilotage lit les ordres et les postes : rien à y saisir d'avance.",
  "erp/atelier-3d": "Une vue de l'atelier : rien à y saisir.",
  "erp/besoins": "Le calcul lit les commandes et les nomenclatures : rien à y saisir d'avance.",
  "erp/rendement": "Le rendement se calcule des pointages de la borne (fiches de travail et arrêts) : rien à y saisir.",
  "erp/maintenance": "L'entretien se règle machine par machine, une fois les postes déclarés : l'étape des postes le dit.",
  "erp/tracabilite": "Une recherche par lot ou par numéro de série : rien à y saisir.",
  "erp/export-fec": "L'export des écritures pour l'expert-comptable, en fin d'exercice.",
  // Le CRM
  "crm/entreprises": "Créées en convertissant une piste en affaire, ou depuis l'affaire.",
  "crm/interlocuteurs": "Créés en convertissant une piste en affaire.",
  "crm/notes": "Elles se prennent sur la piste ou l'affaire, au fil des échanges.",
  "crm/appels": "En lecture seule : rien ne s'y saisit.",
  "crm/produits": "Les devis se font avec les articles de la gestion.",
  "crm/carte": "La carte place les pistes d'après leur adresse : rien à y saisir.",
  // Les RH
  "rh/conges": "Les demandes de congé : l'étape des soldes dit où les poser et les approuver.",
  "rh/services": "Se créent depuis la fiche du salarié, champ « Service ».",
  "rh/postes": "Se créent depuis la fiche du salarié, champ « Poste ».",
  "rh/presences": "Remplies par la borne de pointage.",
  "rh/bulletins-paie": "Pas conformes à la paie française : la paie reste chez l'expert-comptable.",
  // Les projets
  "gantt/types-activite": "Les activités courantes sont déjà là : Planification, Exécution…",
  // Les réglages
  "settings/billing": "Le forfait et les crédits : rien à paramétrer pour démarrer.",
  "settings/profil": "Le nom, la photo et le mot de passe de chacun : personnels.",
  "settings/sessions": "La confidentialité des enregistrements : la règle de départ convient.",
  "settings/support": "Une question : l'étape de fin y renvoie.",
  "settings/acces": "Retirer un écran à quelqu'un : facultatif, l'étape des droits y renvoie.",
  "settings/consommation": "La consommation des crédits par personne : à lire, rien à régler.",
  "settings/espace": "La suppression définitive de l'espace : rien à y faire pour démarrer.",
  "ia/credits": "La consommation des crédits : à lire, rien à régler.",
  "ia/documents": "Pro Business, là où c'est ouvert : le Dirigeant y dépose CGV, tarifs et procédures quand il le veut.",
  // Les espaces de travail
  mail: "La boîte se lit ici, une fois raccordée : l'étape « Vos e-mails ».",
  conversation: "L'assistant, le même que dans chaque logiciel : l'étape de l'assistant.",
  discussions: "Annoncé « Bientôt » au catalogue des logiciels.",
};

/** Toutes les étapes, dans l'ordre du parcours. */
export const ETAPES: EtapeAccompagnement[] = CHAPITRES.flatMap((c) => c.etapes);

export function etapeParId(id: string): EtapeAccompagnement | undefined {
  return ETAPES.find((e) => e.id === id);
}

export function chapitreDe(id: string): ChapitreAccompagnement | undefined {
  return CHAPITRES.find((c) => c.etapes.some((e) => e.id === id));
}

/** `/erp/clients?x=1` → `erp/clients` : la forme des écrans retirés (`ecransRetiresPour`). */
export function ecranDe(href: string): string {
  return href.split(/[?#]/)[0].split("/").filter(Boolean).slice(0, 2).join("/");
}

/**
 * Les étapes du parcours de cette personne : celles de son forfait, dont
 * l'écran ne lui est pas retiré (un métier qui ne fabrique pas ne voit pas les
 * écrans de production, ni leurs étapes), et dont la condition est remplie.
 */
export function etapesDuParcours(
  permis: (f: FeatureId) => boolean,
  ecransRetires: readonly string[] = [],
  /** Les conditions que cet espace remplit (`CONDITIONS`) : sans elles, pas d'étape `seulementSi`. */
  conditions: ReadonlySet<ConditionEtape> = new Set(),
): EtapeAccompagnement[] {
  const retires = new Set(ecransRetires);
  return CHAPITRES.flatMap((c) =>
    c.feature && !permis(c.feature)
      ? []
      : c.etapes.filter(
          (e) =>
            (!e.feature || permis(e.feature)) &&
            (!e.seulementSi || conditions.has(e.seulementSi)) &&
            !(e.ecran && retires.has(ecranDe(e.ecran.href))),
        ),
  );
}
