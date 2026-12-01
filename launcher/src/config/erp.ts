import { controlerSiren } from "@/lib/facturation-electronique/identifiants";
import type { CouleurPiste } from "@/config/crm-champs";
import { METIERS_INDUSTRIELS } from "@/config/metiers";

import {
  Boxes,
  ClipboardList,
  Cog,
  Drill,
  FileText,
  Landmark,
  Layers,
  Package,
  PackageCheck,
  Receipt,
  Route,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Wallet,
  Warehouse as WarehouseIcon,
  Wrench,
  BookOpen,
  Building2,
  Handshake,
  type LucideIcon,
} from "lucide-react";

// ── Qui voit quels réglages d'article (GPAO, 16/10/2026) ───────────────────
/** Ceux qui fabriquent : temps de réglage, perte, sous-traitance. */
const FABRIQUENT = [...METIERS_INDUSTRIELS, "tout"] as const;
/** Ceux qui tiennent un stock : lots, séries, stock de sécurité. */
const STOCKENT = [...METIERS_INDUSTRIELS, "negoce", "tout"] as const;
/** Ceux qui achètent pour revendre ou poser : délai, minimum de commande. */
const ACHETENT = [...METIERS_INDUSTRIELS, "negoce", "batiment", "carrosserie", "tout"] as const;
/** Ceux dont les lots périment. */
const PERISSABLES = ["agroalimentaire", "negoce", "tout"] as const;

/**
 * Registre des écrans ERP.
 *
 * ── Pourquoi un registre plutôt que treize pages écrites à la main ──────────
 *
 * Les treize ressources partagent exactement la même mécanique : lister,
 * ouvrir, créer, soumettre. Écrites séparément, elles auraient divergé dès la
 * deuxième — un tri ici, pas là ; un état vide soigné sur les factures et
 * « No data » sur les entrepôts. C'est précisément ce qui rend le Desk de
 * Frappe inégal.
 *
 * Une page générique par forme (`liste`, `nouveau`, `[id]`) lit ce fichier.
 * Ajouter une ressource = ajouter une entrée, pas trois fichiers.
 *
 * ── Le principe d'épuration, appliqué aux vrais chiffres ────────────────────
 *
 * Introspection du site du 06/08/2026 : Sales Invoice expose 210 champs,
 * Purchase Invoice 193, Delivery Note 157, Purchase Receipt 147, Item 107,
 * Payment Entry 93, Stock Entry 82, BOM 78, Work Order 70, Job Card 67,
 * Journal Entry 58, Warehouse 32, Account 20.
 *
 * Mais la plupart des champs marqués obligatoires par ERPNext sont remplis par
 * LUI : `naming_series`, `currency`, `conversion_rate`, `selling_price_list`,
 * `debit_to`, `credit_to`, `company`, `posting_date`… sont posés côté serveur
 * par `set_missing_values()` à partir de la fiche client, du fournisseur et des
 * valeurs par défaut de la société.
 *
 * On ne demande donc QUE ce qu'ERPNext ne peut pas deviner — 2 à 5 champs par
 * document — et on laisse le serveur faire le reste. C'est ce qui sépare nos
 * écrans d'un formulaire ERPNext replié.
 *
 * ⚠️  Ne jamais ajouter ici un champ qu'ERPNext remplit déjà : on introduirait
 *     une valeur concurrente de la sienne, et le premier écart entre les deux
 *     produirait un document faux sans message d'erreur.
 */

export const POLES = {
  // ⚠️  Le pôle « Relation client » a été RETIRÉ, avec la ressource `prospects`
  //     (`CRM Lead`) qu'il portait. Il n'existait que parce que Caddy servait
  //     `/crm` depuis Frappe : les écrans du CRM n'avaient nulle part où vivre,
  //     et une piste avait donc atterri dans l'ERP — sous un pôle absent de
  //     toutes les barres latérales, donc joignable par son URL seulement.
  //
  //     Le CRM a désormais ses propres écrans (`config/crm.ts`).
  //     `/erp/prospects` redirige vers `/crm/pistes` (voir `next.config.ts`).
  comptabilite: { libelle: "Comptabilité & Finance", icone: Landmark },
  logistique: { libelle: "Logistique & Stock", icone: Boxes },
  production: { libelle: "Production", icone: Wrench },
} as const;

export type PoleId = keyof typeof POLES;

/** Types de champ que nos formulaires savent rendre. */
export type TypeChamp =
  | "texte"
  | "zone"
  | "nombre"
  | "montant"
  | "date"
  | "liste"
  | "lien"
  | "case";

/**
 * Création d'un document CIBLE depuis le champ de liaison qui le cherche.
 *
 * ── Le blocage qu'elle lève ─────────────────────────────────────────────────
 *
 * Le 16/09/2026, créer une affaire exigeait une entreprise du carnet — et le
 * carnet était vide : les entreprises n'existaient que comme texte dans les
 * pistes. Le formulaire renvoyait le client « créer d'abord l'entreprise dans
 * Entreprises », un aller-retour que Pipedrive, HubSpot ou Attio ne demandent
 * jamais. Ici : ce qui n'est pas trouvé se crée, dans la liste, d'un clic.
 *
 * ⚠️  Le document créé ne porte QUE le champ nommé : `organization_name` pour
 *     une entreprise, `first_name` pour une personne. Le reste se complète sur
 *     sa fiche. Un formulaire imbriqué dans une liste déroulante ne serait ni
 *     lisible ni tactile.
 */
export interface CreationRapideErp {
  /** Champ du doctype cible qui reçoit le texte saisi. */
  champNom: string;
  /**
   * Ce que le texte saisi devient, quand un seul champ ne suffit pas —
   * « Jean Dupont » se coupe en prénom et nom. À défaut, `{ [champNom]: texte }`.
   */
  construire?: (texte: string) => Record<string, unknown>;
  /**
   * Valeurs à proposer en plus de celles du doctype cible.
   *
   * Les entreprises citées dans les PISTES ne sont pas encore des entreprises du
   * carnet : les proposer ici (« Depuis vos pistes ») évite de les retaper, et
   * c'est précisément ce que le propriétaire ne trouvait pas.
   */
  suggererDepuis?: { doctype: string; champ: string; libelle: string };
}

/**
 * Motif exigé par Frappe pour passer un document dans un état de PERTE.
 *
 * `CRM Lead` comme `CRM Deal` refusent « Perdue », « Sans suite » et « Non
 * qualifiée » sans `lost_reason` — et « Autre » sans note. Le tableau et la
 * fiche demandent donc le motif AVANT d'écrire, au lieu de laisser Frappe
 * refuser en anglais après coup.
 */
export interface MotifDePerteErp {
  /** Les états qui exigent un motif. */
  etats: string[];
  /** Doctype des motifs (`CRM Lost Reason`). */
  doctype: string;
  champ: string;
  champNotes: string;
}

export interface ChampErp {
  nom: string;
  libelle: string;
  type: TypeChamp;
  /** Doctype cible, pour `type: "lien"`. */
  lien?: string;
  /** Création à la volée depuis la liste de choix — voir `CreationRapideErp`. */
  creationRapide?: CreationRapideErp;
  /**
   * Ce que la valeur devient dans la requête, quand elle ne part pas telle
   * quelle.
   *
   * Un interlocuteur n'a pas de champ « e-mail » modifiable : `email_id` est
   * RECOPIÉ par Frappe depuis une table `email_ids`, et une valeur posée
   * directement est effacée à la validation. Le formulaire affiche donc un
   * champ simple, et c'est cette fonction qui le range dans la table.
   *
   * ⚠️  En MODIFICATION, la valeur n'est envoyée que si elle a changé : une
   *     table remplacée à chaque enregistrement effacerait ce que le champ ne
   *     montre pas (une seconde adresse, un ancien numéro).
   */
  serialiser?: (valeur: unknown) => Record<string, unknown>;
  /**
   * Champ dont la VALEUR donne le doctype cible.
   *
   * Sert au tiers d'un paiement : selon que `party_type` vaut `Customer` ou
   * `Supplier`, `party` doit chercher parmi les clients ou les fournisseurs.
   * Sans cela, un règlement fournisseur proposerait la liste des clients.
   */
  lienDepuis?: string;
  /** Choix, pour `type: "liste"`. */
  choix?: { valeur: string; libelle: string }[];
  aide?: string;
  requis?: boolean;
  /**
   * Les seuls métiers (`config/metiers.ts`) qui voient ce champ. Absent : tous.
   *
   * Un réglage d'atelier — suivi par lot, délai d'achat, stock de sécurité —
   * n'a rien à faire sur la fiche d'une PRESTATION de cabinet (16/10/2026).
   * Sans métier choisi, l'ERP montre tout, ce champ compris.
   */
  pourMetiers?: readonly string[];
  /**
   * Contrôle de la valeur SAISIE, avant tout aller-retour. Rend le message à
   * afficher sous le champ, ou `null`.
   *
   * N'est appelé que sur une valeur non vide : l'obligation, c'est `requis`.
   * Reçoit les autres valeurs du formulaire, parce que certains contrôles sont
   * croisés — un SIREN doit être celui que porte le numéro de TVA de la fiche.
   */
  controler?: (valeur: unknown, valeurs: Record<string, unknown>) => string | null;
  defaut?: string | number;
  /** Filtres appliqués à la recherche d'un lien (ex. n'offrir que les clients actifs). */
  filtresLien?: Record<string, unknown>;
  /**
   * Valeur initiale résolue auprès d'ERPNext, à la CRÉATION seulement.
   *
   * ── Pourquoi `defaut` ne suffit pas ────────────────────────────────────────
   *
   * `defaut` est une constante du registre. Or le modèle de TVA par défaut
   * s'appelle « TVA 20 % - NT » chez un tenant et « TVA 20 % - CL » chez le
   * suivant : ERPNext suffixe le nom par l'abréviation de la société. Aucune
   * constante ne peut convenir aux deux.
   *
   * ⚠️  Ce n'est pas un confort de saisie. ERPNext n'applique le modèle par
   *     défaut que dans son propre Desk, en JavaScript ; un document créé par
   *     l'API REST sans `taxes_and_charges` part à 0 % de TVA sans le dire.
   */
  defautServeur?: { doctype: string; filtres: Record<string, unknown> };
  /**
   * Ce champ désigne un MODÈLE de taxes dont les lignes doivent être recopiées
   * dans le document.
   *
   * ⚠️  Sans cette recopie, la TVA est silencieusement nulle. Vérifié le
   *     31/08/2026 : un devis créé par l'API REST avec `taxes_and_charges`
   *     renseigné mais sans table `taxes` sort à 1 620 € HT = 1 620 € TTC. Le
   *     lien seul ne déclenche rien — c'est le JavaScript du Desk d'ERPNext qui
   *     recopie les lignes, et l'API ne passe pas par lui.
   */
  lignesTaxe?: boolean;
  /**
   * Retire le suffixe de société du libellé affiché.
   *
   * ERPNext nomme certains documents `{titre} - {abréviation}` : le modèle
   * « TVA 20 % » s'appelle en base « TVA 20 % - NT ». Ce suffixe distingue les
   * sociétés d'une même base — utile à ERPNext, illisible pour le client, qui
   * n'a qu'une société et ne sait pas ce que « NT » désigne.
   *
   * ⚠️  Affichage SEULEMENT. La valeur envoyée à ERPNext reste le nom complet ;
   *     l'amputer produirait un lien introuvable.
   */
  sansSuffixeSociete?: boolean;
}

/**
 * Libellé d'un lien, débarrassé du suffixe de société.
 *
 * L'expression ne retire qu'un suffixe conforme à ce que produit `deriveAbbr` :
 * 2 à 5 caractères en majuscules ou chiffres, précédés d'un tiret entouré
 * d'espaces. Un titre qui finirait par « - Zone A » ou « - 2026 » n'est donc pas
 * touché.
 */
export function libelleSansSuffixe(valeur: string): string {
  return valeur.replace(/\s-\s[A-Z0-9]{2,5}$/, "");
}

/** Une colonne du tableau de lignes d'un document. */
export interface ColonneLigne {
  nom: string;
  libelle: string;
  /** `case` : une case à cocher, envoyée 1 ou 0 (le temps de réglage d'une gamme). */
  type: "texte" | "nombre" | "montant" | "lien" | "case";
  lien?: string;
  /** Création à la volée de la cible du lien — un article depuis sa ligne. */
  creationRapide?: CreationRapideErp;
  /** Une phrase sous la colonne, pour ce que le libellé ne dit pas. */
  aide?: string;
  /** Comme `ChampErp.pourMetiers` : la colonne n'apparaît qu'à ces métiers. */
  pourMetiers?: readonly string[];
  /** Largeur en classes Tailwind, appliquée à la colonne du tableau. */
  largeur?: string;
  defaut?: string | number;
  /**
   * Cette colonne doit être remplie sur CHAQUE ligne gardée — et, pour un
   * nombre, valoir plus que zéro.
   *
   * ── Pourquoi ce n'est pas laissé à ERPNext ───────────────────────────────
   *
   * Mesuré le 12/10/2026 : une gamme dont une opération n'a pas de poste de
   * travail s'ENREGISTRE sans un mot. C'est la nomenclature qui s'en sert, bien
   * plus tard, qui est refusée — en anglais, et en nommant une ligne que la
   * personne n'a pas sous les yeux (« Row 2: Workstation or Workstation Type is
   * mandatory »). Le formulaire le dit donc tout de suite, à la bonne ligne.
   */
  requis?: boolean;
}

export interface LignesErp {
  /** Champ table enfant sur le document parent (`items`, `accounts`…). */
  champ: string;
  libelle: string;
  colonnes: ColonneLigne[];
  /**
   * Colonnes multipliées pour afficher un total de ligne. `null` = pas de total.
   *
   * `remise` est une colonne de POURCENTAGE, retranchée du produit. Le total
   * ainsi obtenu n'engage rien : celui qui fait foi est renvoyé par ERPNext
   * après enregistrement, TVA et arrondis compris.
   */
  total?: { quantite: string; prix: string; remise?: string } | null;
}

/** Colonne d'une liste. */
export interface ColonneErp {
  nom: string;
  libelle: string;
  /**
   * `terme` = énumération d'ERPNext, traduite à l'affichage par le lexique.
   * À ne poser QUE sur une colonne dont les valeurs sont un jeu fermé : sur une
   * donnée saisie par le client, la traduction serait un faux ami.
   */
  type: "texte" | "date" | "montant" | "nombre" | "etat" | "booleen" | "terme";
  /**
   * Doctype des valeurs d'une colonne `texte` qui nomme un document : les noms
   * livrés par ERPNext s'y lisent en français (« Unit » → « Pièce »), les
   * autres tels quels — voir `nomLivre`.
   */
  lien?: string;
  /** Masquée sous 1024px. */
  secondaire?: boolean;
  alignement?: "left" | "right";
}

/**
 * Réserve réglementaire portée par une ressource.
 *
 * ── Pourquoi cette notion existe ────────────────────────────────────────────
 *
 * Certains écrans exposent des doctypes d'ERPNext qui FONCTIONNENT sans être
 * conformes au droit français. Le bulletin de paie en est l'exemple type :
 * ERPNext calcule un net à payer, l'imprime, et le client croit tenir un
 * bulletin — alors qu'il ne porte ni les rubriques du bulletin clarifié, ni les
 * cotisations URSSAF, et qu'aucune DSN n'en découle.
 *
 * Le silence n'est pas neutre ici : un écran qui produit un document
 * d'apparence officielle laisse croire à une conformité qui n'existe pas, et
 * c'est le CLIENT qui en répond devant l'administration. On le dit donc, sur
 * chaque écran de la ressource, dans les termes de son métier.
 *
 * ── Le drapeau, et pourquoi il ne masque pas par défaut ─────────────────────
 *
 * `NODE_OS_MODULES_NON_CONFORMES=masquer` retire complètement ces ressources.
 * Le défaut est d'AVERTIR, parce que retirer d'autorité un écran qu'un client
 * utilise déjà lui ferait perdre ses données de vue sans explication. La
 * décision de vendre ou non ces modules revient à l'éditeur, pas à ce fichier.
 */
export interface ConformiteErp {
  /**
   * `avertissement` = le document produit n'a pas la valeur qu'il paraît avoir.
   * `information`   = limite connue, sans risque de méprise réglementaire.
   */
  niveau: "avertissement" | "information";
  titre: string;
  message: string;
  /** Texte de référence, cité tel quel. */
  reference?: string;
}

/**
 * Ces ressources sont-elles masquées ?
 *
 * Lu à chaque appel plutôt que figé au chargement du module : la valeur vient
 * de l'environnement du SERVEUR, et une constante figée à la construction de
 * l'image afficherait la configuration du jour du build.
 */
export function masquerNonConformes(): boolean {
  return (process.env.NODE_OS_MODULES_NON_CONFORMES ?? "").trim() === "masquer";
}

/**
 * Envoi d'un document au tiers, PDF joint.
 *
 * `objet` et `message` acceptent deux marqueurs, remplacés à l'ouverture de la
 * fenêtre : `{numero}` (le nom du document) et `{tiers}` (le client). On ne va
 * pas plus loin dans le gabarit — un langage de substitution complet demande
 * d'être documenté, et le client corrige de toute façon le texte avant
 * d'envoyer.
 */
export interface EnvoiEmailErp {
  /** Libellé du bouton. */
  libelle: string;
  /** Champ du document portant le tiers destinataire. */
  champTiers: string;
  /** Doctype de ce tiers, pour retrouver son adresse. */
  doctypeTiers: string;
  objet: string;
  message: string;
  /**
   * N'autoriser l'envoi que sur un document VALIDÉ.
   *
   * Un brouillon peut encore changer : l'envoyer met chez le client un PDF qui
   * ne correspondra plus à rien. Pour un devis, valider VEUT DIRE « envoyé »
   * — ERPNext passe justement le statut à `Open` à ce moment-là.
   */
  exigeValide?: boolean;
}

/**
 * Onglets de filtrage par état.
 *
 * ── Pourquoi le filtre part au serveur, alors que la recherche reste locale ──
 *
 * La liste est lue en entier depuis le 12/10/2026 (`lib/erp/pages.ts`), mais
 * elle garde un plafond — 5 000 documents. Un filtre appliqué APRÈS ce plafond
 * ne montrerait que les documents perdus parmi les 5 000 premiers. Et un
 * onglet qui ne rapatrie que son sous-ensemble se charge plus vite que la
 * liste entière. On envoie donc le filtre à ERPNext.
 *
 * Les valeurs sont REGROUPÉES : ERPNext distingue `Ordered` de
 * `Partially Ordered`, distinction qui n'intéresse pas le dirigeant. Un onglet
 * sans `valeurs` ne filtre rien — c'est « Tous ».
 */
export interface FiltreEtatErp {
  /** Champ interrogé côté ERPNext. `status` dans tous les cas connus. */
  champ: string;
  /**
   * Le PREMIER onglet est celui sur lequel la liste s'ouvre. C'est « Tous »
   * presque partout ; les relances du CRM et les fiches de travail s'ouvrent
   * sur « À faire » : ce sont des listes de travail.
   *
   * `vide` : ce que la liste dit quand CET onglet ne rend rien — à poser sur un
   * onglet d'ouverture qui filtre, où « Aucun résultat » ne dirait pas à un
   * atelier qui arrive pourquoi l'écran est vide.
   */
  onglets: {
    cle: string;
    libelle: string;
    valeurs?: string[];
    vide?: { titre: string; description: string };
  }[];
}

/** L'onglet qui montre TOUT — celui qui ne filtre rien —, où qu'il soit rangé. */
export function ongletSansFiltre(filtre: FiltreEtatErp | undefined): FiltreEtatErp["onglets"][number] | undefined {
  return filtre?.onglets.find((o) => (o.valeurs?.length ?? 0) === 0);
}

/**
 * Conversion d'un document vers un autre — devis → facture, commande → livraison.
 *
 * ⚠️  `methode` est un chemin de fonction whitelistée d'ERPNext, écrit EN DUR
 *     dans ce registre. Il ne doit jamais provenir d'une saisie : une méthode
 *     nommée par la requête laisserait appeler n'importe quelle fonction
 *     exposée de Frappe.
 */
export interface ConversionErp {
  /** Chemin complet de la fonction ERPNext (`module.doctype.doctype.make_x`). */
  methode: string;
  /** Libellé du bouton, à l'infinitif — « Convertir en facture ». */
  libelle: string;
  /** Slug de la ressource CIBLE, pour rediriger vers le document créé. */
  cible: string;
  /**
   * Valeurs posées sur le brouillon AVANT son enregistrement.
   *
   * Une commande exige une date de livraison qu'un devis ne porte pas :
   * `make_sales_order` rend un brouillon qu'ERPNext refuse ensuite d'enregistrer
   * (« Please enter Delivery Date »). Le complément la fournit.
   */
  complement?: (source: Record<string, unknown>) => Record<string, unknown>;
  /**
   * Le document source doit-il être validé pour que la conversion soit offerte ?
   *
   * Vrai dans presque tous les cas : ERPNext refuse de convertir un brouillon,
   * et proposer le geste avant produirait une erreur technique là où le client
   * attendait un résultat.
   */
  exigeValide?: boolean;
}

/**
 * Vue tableau (kanban) d'une ressource.
 *
 * ⚠️  `colonnes` décrit le PROCESSUS, pas la liste exhaustive des états. Les
 *     états sont des doctypes chez Frappe : le client peut en ajouter, et un
 *     document dont l'état n'est pas listé apparaît dans une colonne « Autres
 *     états ». Il ne disparaît jamais du tableau — une affaire qui s'évapore est
 *     le pire défaut possible sur un écran qui sert à ne rien oublier.
 */
export interface KanbanErp {
  /** Champ qui décide de la colonne (ex. « status »). */
  champ: string;
  /** Colonnes, dans l'ordre du processus. */
  colonnes: { valeur: string; libelle: string }[];
  /** Champ affiché en tête de carte. */
  titre: string;
  /** Ligne secondaire de la carte. */
  sousTitre?: string;
  /** Champ de montant, cumulé en tête de colonne. */
  montant?: string;
  /** Champ de date affiché en pied de carte. */
  echeance?: string;
}

/**
 * Un niveau d'importance (16/10/2026) : la couleur que l'œil reconnaît avant de
 * lire le mot, et le rang qui trie du plus urgent au moins urgent.
 */
export interface NiveauImportance {
  /** La valeur en base (« High »). */
  valeur: string;
  libelle: string;
  /** Une couleur du nuancier des pistes (`config/crm-champs.ts`). */
  couleur: CouleurPiste;
  /** 3 = le plus important. Trier sur le mot rangerait « Basse » avant « Haute ». */
  rang: number;
}

/** Le champ qui dit l'importance d'un document, et ses niveaux. */
export interface ImportanceErp {
  champ: string;
  niveaux: readonly NiveauImportance[];
}

/**
 * Le projet d'un document : la fiche à laquelle il est rattaché (16/10/2026).
 *
 * Une relance pointe son affaire ou sa piste par deux champs — le TYPE de la
 * fiche et son NOM (« CRM-DEAL-2026-00001 »). Ce nom ne dit rien à personne :
 * la liste va lire, pour chaque type, le champ qui la nomme vraiment.
 */
export interface ProjetErp {
  /** Le champ qui porte le type de la fiche rattachée (`reference_doctype`). */
  champType: string;
  /** Le champ qui porte son nom (`reference_docname`). */
  champNom: string;
  /** Pour chaque type de fiche, les champs qui la nomment, par préférence. */
  titres: Readonly<Record<string, readonly string[]>>;
}

/** Un geste que la fiche générique et les listes savent faire sur un document. */
export type GesteErp = "valider" | "annuler" | "modifier" | "supprimer";

export interface RessourceErp {
  /**
   * Application propriétaire de la ressource — et préfixe de ses URL.
   *
   * Le RH réutilise les MÊMES écrans génériques que l'ERP : mêmes listes, mêmes
   * formulaires, mêmes fiches. Seule l'adresse change (`/erp/...` ou `/rh/...`).
   * Sans ce champ, les composants recomposaient un chemin en dur commençant par
   * `/erp` — et un clic depuis le RH renvoyait dans l'ERP.
   */
  base: "erp" | "rh" | "gantt" | "crm";
  slug: string;
  doctype: string;
  libelle: string;
  /** Au singulier, pour « Nouvelle facture », « Nouvel article »… */
  libelleSingulier: string;
  /** Article défini pour composer un titre correct en français. */
  nouveauLibelle: string;
  description: string;
  /** Pôle d'appartenance. `string` et non `PoleId` : le RH a les siens. */
  pole: string;
  icone: LucideIcon;
  colonnes: ColonneErp[];
  /** Champs du formulaire de création. Vide = ressource en lecture seule. */
  champs: ChampErp[];
  champsOptionnels?: ChampErp[];
  lignes?: LignesErp;
  /** Le doctype possède un cycle brouillon → validé → annulé. */
  soumettable: boolean;
  /** Conversions proposées depuis la fiche. */
  conversions?: ConversionErp[];
  /** Onglets de filtrage par état, au-dessus de la liste. */
  filtreEtat?: FiltreEtatErp;
  /** Vue tableau, quand la ressource porte un état qui progresse. */
  kanban?: KanbanErp;
  /** Envoi du document au tiers, PDF joint. */
  envoiEmail?: EnvoiEmailErp;
  /** Réserve réglementaire, affichée sur tous les écrans de la ressource. */
  conformite?: ConformiteErp;
  /**
   * Champ booléen de désactivation, quand le doctype en a un.
   *
   * ── Pourquoi ce n'est pas un détail ─────────────────────────────────────
   *
   * Vingt comptes du plan comptable sont référencés comme comptes par défaut
   * de la société — caisse, clients, fournisseurs, écarts d'arrondi, écarts de
   * règlement. ERPNext refuse de les supprimer, et il a raison : les effacer
   * romprait la comptabilité.
   *
   * Le geste que le client cherche alors n'est pas « supprimer » mais « retirer
   * de ma vue ». C'est exactement ce que fait `disabled` : le document sort des
   * listes de choix sans que rien de l'historique ne bouge.
   */
  champDesactivation?: string;
  /**
   * Champ qui NOMME la fiche à l'écran.
   *
   * « CRM-LEAD-2026-00005 » est l'identifiant d'une piste ; son nom, c'est
   * « FABREX ». Une fiche titrée par son identifiant se lit comme un dossier
   * administratif, et c'est ce que le client vient de quitter.
   */
  champTitre?: string;
  /** Motif exigé pour un état de perte — voir `MotifDePerteErp`. */
  motifDePerte?: MotifDePerteErp;
  /**
   * Les champs que NØDE OS AJOUTE au doctype, et qu'un site peut ne pas porter.
   *
   * Demander à Frappe un champ absent fait échouer toute la liste : ceux-ci ne
   * sont demandés qu'une fois le site vérifié (`lib/erp/champs-maison.ts`), et
   * la liste s'en passe si Frappe les refuse quand même. Une colonne ou un
   * champ de formulaire nommé ici disparaît alors de l'écran, sans erreur.
   */
  champsMaison?: readonly string[];
  /** Pas de panneau « Documents » sur ses fiches (plan comptable, écritures…). */
  sansDocuments?: boolean;
  /**
   * Champ qui porte une couleur choisie par l'équipe (`config/crm-champs.ts`) :
   * une pastille devant le nom, en liste et au tableau, et un filtre.
   */
  champCouleur?: string;
  /**
   * L'importance du document : un point de couleur devant son nom, en liste,
   * au tableau et sur la fiche qui le porte ; la colonne se trie par rang.
   */
  importance?: ImportanceErp;
  /**
   * La fiche à laquelle le document est rattaché : une colonne « Projet » qui
   * la nomme, se trie, et un filtre par projet au-dessus de la liste.
   */
  projet?: ProjetErp;
  /** Champ de tri par défaut. */
  triDefaut: string;
  /**
   * Sens du tri. `desc` par défaut — sur des documents, le plus récent d'abord.
   *
   * Le plan comptable fait exception : un comptable lit son plan dans l'ordre
   * des classes, de 1 vers 7. Trié à l'envers, il commençait sur « 7876 -
   * Reprises sur dépréciations exceptionnelles », ce qui n'a aucun sens.
   */
  sensDefaut?: "asc" | "desc";
  /**
   * Des valeurs CALCULÉES par ERPNext, montrées sur la fiche à la suite des
   * champs — jamais saisies, jamais envoyées.
   *
   * Le coût horaire d'un poste est la somme de ses quatre composantes ; le
   * coût de revient d'une nomenclature, celle de sa matière et de ses
   * opérations. Les déclarer comme des champs les ferait apparaître dans le
   * formulaire, où une saisie serait ignorée sans le dire.
   */
  champsCalcules?: ChampErp[];
  /**
   * Le mot du MÉTIER pour valider ce document, quand « Valider » ne dit pas ce
   * qui se passe.
   *
   * Valider un ordre de fabrication, c'est le LANCER : ses fiches de travail
   * sont créées, l'atelier peut pointer. « Valider » laissait croire à une
   * simple relecture.
   */
  motValider?: {
    /** Sur la fiche — « Lancer la fabrication ». */
    libelle: string;
    /** Pendant l'appel — « Lancement… ». */
    enCours: string;
    /** Dans le geste groupé d'une liste, en un mot — « Lancer ». */
    groupe: string;
    /** Le bilan du geste groupé, au masculin singulier — « lancé ». */
    participe: string;
  };
  /**
   * Les gestes que la fiche générique ET les listes ne proposent PAS ici.
   *
   * ── Pourquoi retirer un geste que Frappe autorise ───────────────────────
   *
   * Mesuré le 13/10/2026 sur un vrai ERPNext : chacun de ces gestes, fait
   * « à la générique », laisse une fabrication dans une impasse ou fausse ses
   * comptes — sans erreur.
   *
   *   • VALIDER une fiche de travail à 4 pièces sur 10 est accepté : les 6
   *     autres sont comptées perdues. La fiche le dit avant ; un bouton
   *     « Valider », ou un geste groupé, ne dit rien.
   *   • ANNULER ou SUPPRIMER une fiche de travail laisse son opération sans
   *     fiche : les suivantes sont refusées, l'ordre ne se déclare plus.
   *   • MODIFIER un ordre en brouillon change sa quantité ou sa nomenclature
   *     sans recalculer ses opérations : il garde les temps de l'ancienne
   *     quantité, ou les opérations de l'ancienne pièce.
   *
   * Le geste n'est pas interdit pour autant : la fiche de la ressource en
   * propose la version qui dit ce qu'elle fait (`components/erp/fiche-atelier`).
   */
  gestesRetires?: readonly GesteErp[];
  vide: { titre: string; description: string };
  /**
   * Le message d'une liste vide pour qui ne voit que SES documents.
   *
   * Le CRM ne montre à un Commercial que les pistes dont il est le commercial
   * (`lib/crm/commercial.ts`). « Aucune piste : créez la première » lui
   * laissait croire que l'entreprise n'en avait aucune — elle en avait 455.
   */
  videRestreint?: { titre: string; description: string };
}

// ── Champs récurrents ───────────────────────────────────────────────────────
//
// `posting_date` est fourni par ERPNext (« aujourd'hui »), mais on l'expose :
// une facture antidatée est un besoin courant en PME, et le champ est trivial.

const dateComptable: ChampErp = {
  nom: "posting_date",
  libelle: "Date",
  type: "date",
  requis: true,
  aide: "Date à laquelle l'écriture est comptabilisée.",
};

const echeance: ChampErp = {
  nom: "due_date",
  libelle: "Échéance",
  type: "date",
  aide: "Laissez vide pour appliquer les conditions de paiement du tiers.",
};

/**
 * Régime de TVA du document.
 *
 * ── Pourquoi ce champ est visible, et pas seulement un défaut ───────────────
 *
 * Une société française n'applique pas un taux unique : 20 % en général, 10 %
 * sur certains travaux et la restauration, 5,5 % sur l'alimentaire et le livre,
 * 2,1 % sur la presse et les médicaments remboursables — et pas de TVA du tout
 * en franchise en base, à l'export ou en prestation intracommunautaire. Le
 * choix se fait document par document ; le figer serait faux la moitié du
 * temps.
 *
 * Le défaut vient du serveur : le nom du modèle porte l'abréviation de la
 * société (« TVA 20 % - NT »), donc aucune constante du registre ne convient.
 */
const champTva: ChampErp = {
  nom: "taxes_and_charges",
  libelle: "TVA appliquée",
  type: "lien",
  lien: "Sales Taxes and Charges Template",
  lignesTaxe: true,
  sansSuffixeSociete: true,
  defautServeur: {
    doctype: "Sales Taxes and Charges Template",
    filtres: { is_default: 1, disabled: 0 },
  },
  aide: "Choisissez « Exonéré de TVA » pour un export ou une franchise en base.",
};
/**
 * TVA DÉDUCTIBLE, sur les documents d'ACHAT.
 *
 * Même nom de champ, autre doctype (`Purchase Taxes and Charges Template`),
 * autres comptes (4456xx). Les modèles sont provisionnés par
 * `ensurePurchaseTaxTemplates` (frappe-writer.ts) depuis le 16/09/2026 : avant,
 * une facture d'achat s'enregistrait TTC en charges et la TVA payée n'était
 * jamais récupérée.
 */
const champTvaAchat: ChampErp = {
  nom: "taxes_and_charges",
  libelle: "TVA déductible",
  type: "lien",
  lien: "Purchase Taxes and Charges Template",
  lignesTaxe: true,
  sansSuffixeSociete: true,
  defautServeur: {
    doctype: "Purchase Taxes and Charges Template",
    filtres: { is_default: 1, disabled: 0 },
  },
  aide: "La TVA portée par la facture du fournisseur, à récupérer.",
};

/** Un client, un fournisseur ou un article créé depuis le champ qui le cherche. */
const creerClient: CreationRapideErp = {
  champNom: "customer_name",
  construire: (texte) => ({ customer_name: texte, customer_type: "Company" }),
};
const creerFournisseur: CreationRapideErp = {
  champNom: "supplier_name",
  construire: (texte) => ({ supplier_name: texte, supplier_type: "Company" }),
};
// ⚠️  Une PRESTATION par défaut (`is_stock_item: 0`) : c'est ce qu'une PME de
//     services facture, et un article de stock créé par mégarde depuis une
//     ligne de devis ne pourrait plus changer de nature après sa première
//     facture. Le contraire — une prestation qu'on passe en stock — reste
//     possible depuis sa fiche.
const creerArticle: CreationRapideErp = {
  champNom: "item_code",
  construire: (texte) => ({
    item_code: texte,
    item_name: texte,
    item_group: "All Item Groups",
    stock_uom: "Unit",
    is_stock_item: 0,
  }),
};

// Une opération se NOMME à la création (`autoname: Prompt`) : son nom est le
// texte saisi. Un poste de travail se nomme par son champ, et sa capacité a une
// valeur par défaut chez ERPNext — mesuré le 12/10/2026, le nom suffit.
const creerOperation: CreationRapideErp = {
  champNom: "name",
  construire: (texte) => ({ name: texte }),
};
const creerPosteDeTravail: CreationRapideErp = {
  champNom: "workstation_name",
  construire: (texte) => ({ workstation_name: texte }),
};

/** Ce qui est facturé, et ce qui reste à encaisser : les onglets d'une facture. */
function ongletsFacture(encaisser: string): FiltreEtatErp {
  return {
    champ: "status",
    onglets: [
      { cle: "tous", libelle: "Toutes" },
      { cle: "brouillons", libelle: "Brouillons", valeurs: ["Draft"] },
      {
        cle: "ouvertes",
        libelle: encaisser,
        valeurs: ["Unpaid", "Partly Paid", "Unpaid and Discounted", "Partly Paid and Discounted"],
      },
      { cle: "retard", libelle: "En retard", valeurs: ["Overdue", "Overdue and Discounted"] },
      { cle: "payees", libelle: "Payées", valeurs: ["Paid"] },
      { cle: "avoirs", libelle: "Avoirs", valeurs: ["Return", "Credit Note Issued", "Debit Note Issued"] },
      { cle: "annulees", libelle: "Annulées", valeurs: ["Cancelled"] },
    ],
  };
}

/** Une commande, côté vente comme côté achat, suit livraison et facturation. */
function ongletsCommande(recevoir: string): FiltreEtatErp {
  return {
    champ: "status",
    onglets: [
      { cle: "tous", libelle: "Toutes" },
      { cle: "brouillons", libelle: "Brouillons", valeurs: ["Draft"] },
      {
        cle: "a-livrer",
        libelle: recevoir,
        valeurs: ["To Deliver and Bill", "To Deliver", "To Receive and Bill", "To Receive"],
      },
      { cle: "a-facturer", libelle: "À facturer", valeurs: ["To Bill"] },
      { cle: "terminees", libelle: "Terminées", valeurs: ["Completed", "Closed", "Delivered"] },
      { cle: "annulees", libelle: "Annulées", valeurs: ["Cancelled", "On Hold"] },
    ],
  };
}

function dansUneSemaine(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

/**
 * Lignes article : la forme partagée par facture, livraison et réception.
 *
 * `avecRemise` n'est posé que sur les documents COMMERCIAUX — devis et
 * factures. Un bon de livraison constate ce qui est sorti du stock ; une remise
 * n'y a pas de sens, et la colonne y serait un champ de plus à ignorer.
 */
function lignesArticles(
  libelle: string,
  avecEntrepot = false,
  avecRemise = false,
): LignesErp {
  // ⚠️  Le champ du prix CHANGE selon qu'il y a une remise, et ce n'est pas un
  //     détail de présentation.
  //
  //     ERPNext calcule `rate = price_list_rate × (1 − remise)`. Un prix saisi
  //     dans `rate` avec une remise à 10 % est donc écrasé : le document
  //     AFFICHE « −10 % » et facture le plein tarif. Vérifié le 31/08/2026 —
  //     4 × 650 € remisés de 10 % ressortaient à 2 600 €, pas 2 340 €.
  //
  //     Avec remise, le prix saisi va donc dans `price_list_rate` et ERPNext
  //     dérive `rate` lui-même. Le prix saisi est conservé tel quel, même s'il
  //     diffère du tarif catalogue de l'article (vérifié à 900 € contre 650 €).
  const colonnes: ColonneLigne[] = [
    { nom: "item_code", libelle: "Article", type: "lien", lien: "Item", creationRapide: creerArticle },
    { nom: "qty", libelle: "Qté", type: "nombre", largeur: "w-24", defaut: 1 },
    {
      nom: avecRemise ? "price_list_rate" : "rate",
      libelle: "Prix unit.",
      type: "montant",
      largeur: "w-32",
    },
  ];
  if (avecRemise) {
    colonnes.push({
      nom: "discount_percentage",
      libelle: "Remise %",
      type: "nombre",
      largeur: "w-24",
      defaut: 0,
    });
  }
  if (avecEntrepot) {
    colonnes.push({
      nom: "warehouse",
      libelle: "Entrepôt",
      type: "lien",
      lien: "Warehouse",
      largeur: "w-44",
    });
  }
  return {
    champ: "items",
    libelle,
    colonnes,
    total: {
      quantite: "qty",
      prix: avecRemise ? "price_list_rate" : "rate",
      remise: avecRemise ? "discount_percentage" : undefined,
    },
  };
}

export const RESSOURCES_ERP: RessourceErp[] = [
  // ── Comptabilité & Finance ────────────────────────────────────────────────
  //
  // Clients et fournisseurs viennent EN PREMIER, avant les documents qui les
  // référencent. Sans eux, aucune facture n'est saisissable : le champ « Client »
  // d'une facture de vente ne propose que des fiches existantes.
  //
  // ⚠️  Ce n'est pas un doublon du CRM. Le CRM suit des pistes et des affaires ;
  //     ici on tient la fiche de FACTURATION — raison sociale, TVA
  //     intracommunautaire, coordonnées. Les deux visent des moments différents
  //     de la relation, et seul le second est nécessaire pour émettre une
  //     facture.
  {
    base: "erp",
    slug: "clients",
    doctype: "Customer",
    champDesactivation: "disabled",
    libelle: "Clients",
    libelleSingulier: "client",
    nouveauLibelle: "Nouveau client",
    description: "Les tiers que vous facturez.",
    pole: "comptabilite",
    icone: Building2,
    soumettable: false,
    champTitre: "customer_name",
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "Client", type: "texte" },
      { nom: "customer_type", libelle: "Type", type: "terme", secondaire: true },
      { nom: "customer_group", libelle: "Groupe", type: "texte", secondaire: true },
      { nom: "territory", libelle: "Zone", type: "texte", secondaire: true },
      { nom: "disabled", libelle: "Désactivé", type: "booleen" },
    ],
    champs: [
      {
        nom: "customer_name",
        libelle: "Nom du client",
        type: "texte",
        requis: true,
        aide: "Raison sociale, telle qu'elle figurera sur les factures.",
      },
      {
        nom: "customer_type",
        libelle: "Type",
        type: "liste",
        requis: true,
        defaut: "Company",
        choix: [
          { valeur: "Company", libelle: "Entreprise" },
          { valeur: "Individual", libelle: "Particulier" },
        ],
      },
    ],
    champsOptionnels: [
      {
        nom: "siren",
        libelle: "SIREN",
        type: "texte",
        aide: "Neuf chiffres. C'est l'adresse de ce tiers dans l'annuaire de la facturation électronique : sans lui, une facture ne peut pas lui être envoyée par la plateforme. Inutile pour un particulier.",
        controler: (valeur, valeurs) =>
          controlerSiren(String(valeur ?? ""), String(valeurs.tax_id ?? "")).erreur,
        serialiser: (valeur) => ({ siren: controlerSiren(String(valeur ?? "")).normalise }),
      },
      { nom: "tax_id", libelle: "N° de TVA intracommunautaire", type: "texte" },
      { nom: "mobile_no", libelle: "Téléphone", type: "texte" },
      { nom: "email_id", libelle: "E-mail", type: "texte" },
    ],
    vide: {
      titre: "Aucun client",
      description:
        "Créez vos clients ici : ce sont les tiers que vous facturez. Le suivi commercial, lui, se fait dans le CRM.",
    },
  },
  {
    base: "erp",
    slug: "fournisseurs",
    doctype: "Supplier",
    champDesactivation: "disabled",
    libelle: "Fournisseurs",
    libelleSingulier: "fournisseur",
    nouveauLibelle: "Nouveau fournisseur",
    description: "Les tiers dont vous recevez des factures.",
    pole: "comptabilite",
    icone: Handshake,
    soumettable: false,
    champTitre: "supplier_name",
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "Fournisseur", type: "texte" },
      { nom: "supplier_type", libelle: "Type", type: "terme", secondaire: true },
      { nom: "supplier_group", libelle: "Groupe", type: "texte", secondaire: true },
      { nom: "disabled", libelle: "Désactivé", type: "booleen" },
    ],
    champs: [
      { nom: "supplier_name", libelle: "Nom du fournisseur", type: "texte", requis: true },
      {
        nom: "supplier_type",
        libelle: "Type",
        type: "liste",
        requis: true,
        defaut: "Company",
        choix: [
          { valeur: "Company", libelle: "Entreprise" },
          { valeur: "Individual", libelle: "Particulier" },
        ],
      },
    ],
    champsOptionnels: [
      {
        nom: "siren",
        libelle: "SIREN",
        type: "texte",
        aide: "Neuf chiffres. C'est l'adresse de ce tiers dans l'annuaire de la facturation électronique : sans lui, une facture ne peut pas lui être envoyée par la plateforme. Inutile pour un particulier.",
        controler: (valeur, valeurs) =>
          controlerSiren(String(valeur ?? ""), String(valeurs.tax_id ?? "")).erreur,
        serialiser: (valeur) => ({ siren: controlerSiren(String(valeur ?? "")).normalise }),
      },
      { nom: "tax_id", libelle: "N° de TVA intracommunautaire", type: "texte" },
      { nom: "mobile_no", libelle: "Téléphone", type: "texte" },
      { nom: "email_id", libelle: "E-mail", type: "texte" },
    ],
    vide: {
      titre: "Aucun fournisseur",
      description:
        "Déclarez vos fournisseurs pour pouvoir enregistrer leurs factures et vos réceptions.",
    },
  },
  // ── Le devis ouvre le cycle de vente ──────────────────────────────────────
  //
  // Il précède les factures dans la barre latérale parce qu'il les précède dans
  // la vie de l'entreprise : une société de services envoie un devis, le
  // relance, le révise, et ce n'est qu'accepté qu'il devient une facture.
  //
  // ⚠️  Les champs envoyés sont RÉDUITS À QUATRE. Vérifié contre un ERPNext réel
  //     (site node-tech.localhost, 31/08/2026) : `order_type` se remplit à
  //     « Sales », `company` vient de la User Permission par défaut de
  //     l'utilisateur, la devise et la liste de prix de la société. Les envoyer
  //     nous-mêmes primerait sur le calcul d'ERPNext — c'est l'invariant central
  //     du kit.
  {
    base: "erp",
    slug: "devis",
    doctype: "Quotation",
    libelle: "Devis",
    libelleSingulier: "devis",
    nouveauLibelle: "Nouveau devis",
    description:
      "Vos propositions commerciales, leur validité et leur suite donnée.",
    pole: "comptabilite",
    icone: FileText,
    soumettable: true,
    triDefaut: "transaction_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "party_name", libelle: "Client", type: "texte" },
      { nom: "transaction_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "valid_till", libelle: "Valable jusqu'au", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      {
        // `quotation_to` désigne le TYPE de destinataire ; il commande la cible
        // du champ suivant, qui est un lien dynamique.
        nom: "quotation_to",
        libelle: "Adressé à",
        type: "liste",
        requis: true,
        defaut: "Customer",
        choix: [
          { valeur: "Customer", libelle: "Client" },
          { valeur: "Lead", libelle: "Prospect" },
        ],
        aide: "Un prospect devient client automatiquement à la première commande.",
      },
      {
        nom: "party_name",
        libelle: "Client ou prospect",
        type: "lien",
        lien: "Customer",
        lienDepuis: "quotation_to",
        requis: true,
        // Ne vaut que pour la cible « Client » : le formulaire ne le transmet
        // pas quand le champ cherche un prospect.
        creationRapide: creerClient,
      },
      {
        nom: "transaction_date",
        libelle: "Date du devis",
        type: "date",
        requis: true,
      },
      {
        nom: "valid_till",
        libelle: "Valable jusqu'au",
        type: "date",
        aide: "Passé cette date, le devis bascule seul en « Expiré ».",
      },
      champTva,
    ],
    lignes: lignesArticles("Lignes du devis", false, true),
    // Deux suites possibles à un devis accepté. La facture directe reste la
    // première : une société de services facture ce qu'elle a devisé. La
    // commande sert à qui livre — elle réserve le stock, se livre en plusieurs
    // fois, et se facture ensuite ; elle a son écran depuis le 16/09/2026.
    conversions: [
      {
        methode: "erpnext.selling.doctype.quotation.quotation.make_sales_invoice",
        libelle: "Convertir en facture",
        cible: "factures-vente",
        exigeValide: true,
      },
      {
        methode: "erpnext.selling.doctype.quotation.quotation.make_sales_order",
        libelle: "Convertir en commande",
        cible: "commandes",
        exigeValide: true,
        // ERPNext refuse une commande sans date de livraison. À défaut d'en
        // connaître une, une semaine — elle se corrige sur la commande.
        complement: () => ({ delivery_date: dansUneSemaine() }),
      },
    ],
    // Six onglets, pas huit : `Replied` est rangé avec `Open` (dans les deux
    // cas la balle est dans le camp du client), et `Partially Ordered` avec
    // `Ordered`. Les clés ERPNext sont celles relevées sur une instance en
    // service — en inventer une viderait silencieusement l'onglet.
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Tous" },
        { cle: "brouillons", libelle: "Brouillons", valeurs: ["Draft"] },
        { cle: "envoyes", libelle: "En attente", valeurs: ["Open", "Replied"] },
        { cle: "acceptes", libelle: "Acceptés", valeurs: ["Ordered", "Partially Ordered"] },
        { cle: "perdus", libelle: "Perdus", valeurs: ["Lost", "Expired"] },
        { cle: "annules", libelle: "Annulés", valeurs: ["Cancelled"] },
      ],
    },
    envoiEmail: {
      libelle: "Envoyer le devis par e-mail",
      champTiers: "party_name",
      doctypeTiers: "Customer",
      objet: "Votre devis {numero}",
      message:
        "Bonjour,\n\nVous trouverez ci-joint le devis {numero}.\n\nJe reste à votre disposition pour toute question.\n\nBien cordialement,",
      exigeValide: true,
    },
    vide: {
      titre: "Aucun devis",
      description:
        "Créez votre premier devis : vous pourrez le convertir en facture d'un clic une fois accepté.",
    },
  },
  {
    base: "erp",
    slug: "commandes",
    doctype: "Sales Order",
    libelle: "Commandes",
    libelleSingulier: "commande",
    nouveauLibelle: "Nouvelle commande",
    description: "Ce que vos clients ont commandé : à livrer, puis à facturer.",
    pole: "comptabilite",
    icone: ShoppingCart,
    soumettable: true,
    triDefaut: "transaction_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "customer", libelle: "Client", type: "texte" },
      { nom: "transaction_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "delivery_date", libelle: "Livraison", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      { nom: "customer", libelle: "Client", type: "lien", lien: "Customer", requis: true, creationRapide: creerClient },
      { nom: "transaction_date", libelle: "Date de commande", type: "date", requis: true },
      {
        nom: "delivery_date",
        libelle: "Date de livraison",
        type: "date",
        requis: true,
        aide: "ERPNext l'exige : c'est elle qui fait apparaître les retards.",
      },
      champTva,
    ],
    lignes: lignesArticles("Lignes de la commande", false, true),
    conversions: [
      {
        methode: "erpnext.selling.doctype.sales_order.sales_order.make_delivery_note",
        libelle: "Créer le bon de livraison",
        cible: "bons-livraison",
        exigeValide: true,
      },
      {
        methode: "erpnext.selling.doctype.sales_order.sales_order.make_sales_invoice",
        libelle: "Créer la facture",
        cible: "factures-vente",
        exigeValide: true,
      },
    ],
    filtreEtat: ongletsCommande("À livrer"),
    vide: {
      titre: "Aucune commande",
      description:
        "Une commande naît d'un devis accepté, ou se saisit ici. Elle se livre, puis se facture — chaque étape d'un clic.",
    },
  },
  {
    base: "erp",
    slug: "factures-vente",
    doctype: "Sales Invoice",
    libelle: "Factures de vente",
    libelleSingulier: "facture de vente",
    nouveauLibelle: "Nouvelle facture de vente",
    description: "Vos factures clients, leur état d'encaissement et leurs échéances.",
    pole: "comptabilite",
    icone: Receipt,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "customer", libelle: "Client", type: "texte" },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "due_date", libelle: "Échéance", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      {
        nom: "customer",
        libelle: "Client",
        type: "lien",
        lien: "Customer",
        requis: true,
        aide: "Ses conditions de paiement et sa devise s'appliqueront automatiquement.",
        creationRapide: creerClient,
      },
      dateComptable,
      echeance,
      champTva,
    ],
    lignes: lignesArticles("Lignes de la facture", false, true),
    filtreEtat: ongletsFacture("À encaisser"),
    envoiEmail: {
      libelle: "Envoyer la facture par e-mail",
      champTiers: "customer",
      doctypeTiers: "Customer",
      objet: "Votre facture {numero}",
      message:
        "Bonjour,\n\nVous trouverez ci-joint la facture {numero}.\n\nBien cordialement,",
      exigeValide: true,
    },
    vide: {
      titre: "Aucune facture de vente",
      description:
        "Créez votre première facture : elle apparaîtra ici avec son état d'encaissement et son échéance.",
    },
  },
  {
    base: "erp",
    slug: "factures-achat",
    doctype: "Purchase Invoice",
    libelle: "Factures d'achat",
    libelleSingulier: "facture d'achat",
    nouveauLibelle: "Nouvelle facture d'achat",
    description: "Les factures de vos fournisseurs et ce qu'il vous reste à régler.",
    pole: "comptabilite",
    icone: FileText,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "supplier", libelle: "Fournisseur", type: "texte" },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "due_date", libelle: "Échéance", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      {
        nom: "supplier",
        libelle: "Fournisseur",
        type: "lien",
        lien: "Supplier",
        requis: true,
        creationRapide: creerFournisseur,
      },
      dateComptable,
      echeance,
      {
        nom: "bill_no",
        libelle: "N° de facture du fournisseur",
        type: "texte",
        aide: "La référence portée sur le document reçu.",
      },
      champTvaAchat,
    ],
    lignes: lignesArticles("Lignes de la facture"),
    filtreEtat: ongletsFacture("À régler"),
    vide: {
      titre: "Aucune facture d'achat",
      description:
        "Enregistrez les factures de vos fournisseurs pour suivre vos dettes et préparer vos règlements.",
    },
  },
  {
    base: "erp",
    slug: "commandes-fournisseur",
    doctype: "Purchase Order",
    libelle: "Commandes fournisseur",
    libelleSingulier: "commande fournisseur",
    nouveauLibelle: "Nouvelle commande fournisseur",
    description: "Ce que vous avez commandé à vos fournisseurs : à recevoir, puis à régler.",
    pole: "comptabilite",
    icone: ShoppingBag,
    soumettable: true,
    triDefaut: "transaction_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "supplier", libelle: "Fournisseur", type: "texte" },
      { nom: "transaction_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "schedule_date", libelle: "Réception prévue", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      { nom: "supplier", libelle: "Fournisseur", type: "lien", lien: "Supplier", requis: true, creationRapide: creerFournisseur },
      { nom: "transaction_date", libelle: "Date de commande", type: "date", requis: true },
      { nom: "schedule_date", libelle: "Réception prévue", type: "date", requis: true },
      champTvaAchat,
    ],
    lignes: lignesArticles("Lignes de la commande"),
    conversions: [
      {
        methode: "erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt",
        libelle: "Enregistrer la réception",
        cible: "receptions",
        exigeValide: true,
      },
      {
        methode: "erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_invoice",
        libelle: "Saisir la facture",
        cible: "factures-achat",
        exigeValide: true,
      },
    ],
    filtreEtat: ongletsCommande("À recevoir"),
    vide: {
      titre: "Aucune commande fournisseur",
      description:
        "Commandez ici ce que vous achetez : la réception puis la facture s'en déduisent d'un clic, sans ressaisie.",
    },
  },
  {
    base: "erp",
    slug: "paiements",
    doctype: "Payment Entry",
    libelle: "Paiements",
    libelleSingulier: "paiement",
    nouveauLibelle: "Nouveau paiement",
    description: "Encaissements clients et règlements fournisseurs.",
    pole: "comptabilite",
    icone: Wallet,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "party_name", libelle: "Tiers", type: "texte" },
      { nom: "payment_type", libelle: "Sens", type: "terme", secondaire: true },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "paid_amount", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      {
        nom: "payment_type",
        libelle: "Sens du paiement",
        type: "liste",
        requis: true,
        defaut: "Receive",
        choix: [
          { valeur: "Receive", libelle: "Encaissement (un client vous paie)" },
          { valeur: "Pay", libelle: "Règlement (vous payez un fournisseur)" },
        ],
      },
      {
        nom: "party_type",
        libelle: "Type de tiers",
        type: "liste",
        requis: true,
        defaut: "Customer",
        choix: [
          { valeur: "Customer", libelle: "Client" },
          { valeur: "Supplier", libelle: "Fournisseur" },
        ],
      },
      {
        nom: "party",
        libelle: "Tiers",
        type: "lien",
        lien: "Customer",
        lienDepuis: "party_type",
        requis: true,
        aide: "Le client ou le fournisseur concerné.",
      },
      dateComptable,
      {
        nom: "paid_amount",
        libelle: "Montant",
        type: "montant",
        requis: true,
      },
    ],
    // ⚠️  Un paiement par virement, chèque ou carte EXIGE une référence et sa
    //     date à la validation (« Reference No and Reference Date is mandatory
    //     for Bank transaction ») : sans ces champs, un paiement saisi ici ne
    //     pouvait jamais se valider, et le refus arrivait en anglais.
    champsOptionnels: [
      { nom: "mode_of_payment", libelle: "Mode de paiement", type: "lien", lien: "Mode of Payment" },
      { nom: "reference_no", libelle: "Référence", type: "texte", aide: "N° de virement, de chèque ou de transaction." },
      { nom: "reference_date", libelle: "Date de la référence", type: "date" },
    ],
    filtreEtat: {
      champ: "docstatus",
      onglets: [
        { cle: "tous", libelle: "Tous" },
        { cle: "brouillons", libelle: "Brouillons", valeurs: ["0"] },
        { cle: "valides", libelle: "Validés", valeurs: ["1"] },
        { cle: "annules", libelle: "Annulés", valeurs: ["2"] },
      ],
    },
    vide: {
      titre: "Aucun paiement enregistré",
      description:
        "Enregistrez un encaissement ou un règlement pour lettrer vos factures et suivre votre trésorerie.",
    },
  },
  {
    base: "erp",
    slug: "ecritures",
    doctype: "Journal Entry",
    libelle: "Écritures comptables",
    libelleSingulier: "écriture",
    nouveauLibelle: "Nouvelle écriture comptable",
    description: "Les écritures saisies à la main, hors factures et paiements.",
    pole: "comptabilite",
    icone: BookOpen,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "voucher_type", libelle: "Type", type: "terme", secondaire: true },
      { nom: "posting_date", libelle: "Date", type: "date" },
      { nom: "user_remark", libelle: "Libellé", type: "texte", secondaire: true },
      { nom: "docstatus", libelle: "État", type: "etat" },
      { nom: "total_debit", libelle: "Débit", type: "montant", alignement: "right" },
    ],
    champs: [
      dateComptable,
      {
        nom: "user_remark",
        libelle: "Libellé de l'écriture",
        type: "zone",
        aide: "Ce que cette écriture constate. Il figurera au grand livre.",
      },
    ],
    lignes: {
      champ: "accounts",
      libelle: "Lignes d'écriture",
      colonnes: [
        { nom: "account", libelle: "Compte", type: "lien", lien: "Account" },
        { nom: "debit_in_account_currency", libelle: "Débit", type: "montant", largeur: "w-32" },
        { nom: "credit_in_account_currency", libelle: "Crédit", type: "montant", largeur: "w-32" },
      ],
      // Une écriture ne se « totalise » pas ligne à ligne : elle s'équilibre.
      // Le contrôle débit = crédit est fait par le formulaire, pas ici.
      total: null,
    },
    vide: {
      titre: "Aucune écriture manuelle",
      description:
        "Les factures et paiements génèrent leurs écritures automatiquement. N'en saisissez ici que les cas particuliers.",
    },
  },
  {
    base: "erp",
    slug: "plan-comptable",
    doctype: "Account",
    libelle: "Plan comptable",
    libelleSingulier: "compte",
    nouveauLibelle: "Nouveau compte",
    description: "L'arborescence de vos comptes généraux.",
    pole: "comptabilite",
    icone: Layers,
    sansDocuments: true,
    soumettable: false,
    // Le PCG compte 845 comptes. La liste les lit tous, comme toute liste
    // depuis le 12/10/2026 (`lib/erp/pages.ts`), et les affiche par pages.
    //
    // Tri sur `name` et NON sur `account_number` : dans le plan français, les
    // comptes de REGROUPEMENT n'ont pas de numéro dans ce champ — il est dans
    // leur nom (« 411-Clients »). Trier sur le numéro remontait donc tous les
    // groupes en tête, dans un ordre arbitraire. Le nom, lui, commence par le
    // numéro pour tout le monde : l'ordre lexicographique suit les classes 1 à 7.
    triDefaut: "name",
    sensDefaut: "asc",
    colonnes: [
      { nom: "name", libelle: "Compte", type: "texte" },
      { nom: "account_number", libelle: "N°", type: "texte", secondaire: true },
      { nom: "root_type", libelle: "Nature", type: "terme", secondaire: true },
      { nom: "account_type", libelle: "Type", type: "terme", secondaire: true },
      { nom: "is_group", libelle: "Regroupement", type: "booleen" },
    ],
    champDesactivation: "disabled",
    champsOptionnels: [
      {
        nom: "disabled",
        libelle: "Compte désactivé",
        type: "case",
        aide: "Un compte désactivé disparaît des listes de choix, sans toucher aux écritures passées. C'est la bonne façon de retirer un compte qu'on ne peut pas supprimer.",
      },
    ],
    champs: [
      { nom: "account_name", libelle: "Nom du compte", type: "texte", requis: true },
      {
        nom: "account_number",
        libelle: "Numéro",
        type: "texte",
        aide: "Le numéro du plan comptable général (ex. 706000).",
      },
      {
        nom: "parent_account",
        libelle: "Compte parent",
        type: "lien",
        lien: "Account",
        requis: true,
        filtresLien: { is_group: 1 },
        aide: "Le regroupement auquel rattacher ce compte.",
      },
    ],
    vide: {
      titre: "Plan comptable vide",
      description:
        "Votre plan comptable devrait être créé avec la société. Contactez le support si cette liste reste vide.",
    },
  },

  // ── Logistique & Stock ────────────────────────────────────────────────────
  {
    base: "erp",
    slug: "articles",
    doctype: "Item",
    champDesactivation: "disabled",
    libelle: "Articles",
    libelleSingulier: "article",
    nouveauLibelle: "Nouvel article",
    description: "Ce que vous vendez, achetez ou stockez.",
    pole: "logistique",
    icone: Package,
    soumettable: false,
    champTitre: "item_name",
    triDefaut: "modified",
    champsMaison: ["nodeos_fournisseur"],
    colonnes: [
      { nom: "item_code", libelle: "Code", type: "texte" },
      { nom: "item_name", libelle: "Désignation", type: "texte" },
      { nom: "item_group", libelle: "Famille", type: "texte", lien: "Item Group", secondaire: true },
      { nom: "stock_uom", libelle: "Unité", type: "texte", lien: "UOM", secondaire: true },
      { nom: "disabled", libelle: "Désactivé", type: "booleen" },
    ],
    champs: [
      {
        nom: "item_code",
        libelle: "Code article",
        type: "texte",
        requis: true,
        aide: "Votre référence interne. Elle identifie l'article partout.",
      },
      { nom: "item_name", libelle: "Désignation", type: "texte", requis: true },
      {
        nom: "item_group",
        libelle: "Famille",
        type: "lien",
        lien: "Item Group",
        requis: true,
        defaut: "All Item Groups",
      },
      {
        nom: "stock_uom",
        libelle: "Unité de mesure",
        type: "lien",
        lien: "UOM",
        requis: true,
        defaut: "Unit",
        aide: "Unité de référence des stocks : pièce, kg, heure…",
      },
    ],
    champsOptionnels: [
      { nom: "description", libelle: "Description", type: "zone" },
      {
        nom: "is_stock_item",
        libelle: "Article stocké",
        type: "case",
        aide: "Décochez pour une prestation ou un service, qui n'a pas de stock.",
      },
      { nom: "standard_rate", libelle: "Prix de vente indicatif", type: "montant" },
      // Ce que l'article COÛTE. C'est lui que la nomenclature lit pour chiffrer
      // la matière d'une pièce tant que l'article n'a pas de stock valorisé —
      // mesuré le 12/10/2026 : sans lui, le coût matière d'une nomenclature
      // vaut zéro, et le coût de revient n'est que du temps machine.
      {
        nom: "valuation_rate",
        libelle: "Coût unitaire",
        type: "montant",
        aide: "Ce que l'article vous coûte. Il entre dans le coût de revient de ce que vous fabriquez avec.",
      },
      // ── La GPAO (16/10/2026) : ce que le calcul des besoins et la
      //    traçabilité lisent. Rien de ceci ne sert à un cabinet. ──────────
      {
        nom: "lead_time_days",
        libelle: "Délai d'achat (jours ouvrés)",
        type: "nombre",
        pourMetiers: ACHETENT,
        aide: "Combien de jours entre la commande au fournisseur et la réception. Le calcul des besoins commande d'autant plus tôt.",
      },
      // Champ maison : voir `CHAMP_FOURNISSEUR`.
      {
        nom: "nodeos_fournisseur",
        libelle: "Fournisseur habituel",
        type: "lien",
        lien: "Supplier",
        creationRapide: creerFournisseur,
        pourMetiers: ACHETENT,
        aide: "Le calcul des besoins regroupe ses achats par fournisseur : une commande par fournisseur, prête à relire.",
      },
      {
        nom: "min_order_qty",
        libelle: "Minimum de commande",
        type: "nombre",
        pourMetiers: ACHETENT,
        aide: "Le calcul des besoins arrondit ses achats à ce minimum.",
      },
      {
        nom: "safety_stock",
        libelle: "Stock de sécurité",
        type: "nombre",
        pourMetiers: STOCKENT,
        aide: "Ce qu'il doit toujours rester : le calcul des besoins le garde de côté.",
      },
      {
        nom: "has_batch_no",
        libelle: "Suivi par lot",
        type: "case",
        pourMetiers: STOCKENT,
        aide: "Chaque entrée en stock porte un numéro de lot, qu'on retrouve dans Traçabilité. À choisir avant le premier mouvement : ERPNext ne le permet plus ensuite.",
      },
      {
        nom: "create_new_batch",
        libelle: "Numéroter les lots automatiquement",
        type: "case",
        pourMetiers: STOCKENT,
        aide: "Un lot est créé à chaque fabrication ou réception, avec le modèle ci-dessous.",
      },
      {
        nom: "batch_number_series",
        libelle: "Modèle de numéro de lot",
        type: "texte",
        pourMetiers: STOCKENT,
        aide: "Par exemple LOT-.##### donne LOT-00001, LOT-00002…",
      },
      {
        nom: "has_serial_no",
        libelle: "Suivi par numéro de série",
        type: "case",
        pourMetiers: STOCKENT,
        aide: "Chaque pièce porte son propre numéro. À choisir avant le premier mouvement.",
      },
      {
        nom: "serial_no_series",
        libelle: "Modèle de numéro de série",
        type: "texte",
        pourMetiers: STOCKENT,
        aide: "Par exemple SN-.##### ; vide, les numéros se saisissent à la main.",
      },
      {
        nom: "has_expiry_date",
        libelle: "Date limite sur les lots",
        type: "case",
        pourMetiers: PERISSABLES,
        aide: "Chaque lot porte sa date limite (DLC, DLUO), calculée à sa fabrication ou sa réception.",
      },
      {
        nom: "shelf_life_in_days",
        libelle: "Durée de conservation (jours)",
        type: "nombre",
        pourMetiers: PERISSABLES,
        aide: "La date limite d'un lot = sa date de fabrication + ce nombre de jours.",
      },
    ],
    vide: {
      titre: "Aucun article",
      description:
        "Créez vos articles et prestations : ils alimenteront vos devis, factures et mouvements de stock.",
    },
  },
  {
    base: "erp",
    slug: "mouvements-stock",
    doctype: "Stock Entry",
    libelle: "Mouvements de stock",
    libelleSingulier: "mouvement de stock",
    nouveauLibelle: "Nouveau mouvement de stock",
    description: "Entrées, sorties et transferts entre entrepôts.",
    pole: "logistique",
    icone: Truck,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "stock_entry_type", libelle: "Type", type: "terme" },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "docstatus", libelle: "État", type: "etat" },
      { nom: "total_amount", libelle: "Valeur", type: "montant", alignement: "right" },
    ],
    champs: [
      {
        // ⚠️  Une LISTE, plus une recherche dans ERPNext (13/10/2026). Les types y
        //     sont stockés en anglais : « Réception » ne trouvait rien, il
        //     fallait savoir écrire « Material Receipt ». Les trois mouvements
        //     qu'on saisit à la main suffisent ; les autres naissent d'un geste
        //     (une fabrication déclarée) et s'affichent par `lib/erp/lexique.ts`.
        nom: "stock_entry_type",
        libelle: "Type de mouvement",
        type: "liste",
        requis: true,
        defaut: "Material Receipt",
        choix: [
          { valeur: "Material Receipt", libelle: "Réception — ce qui entre en stock" },
          { valeur: "Material Issue", libelle: "Sortie de matière — ce qui en sort, hors vente" },
          { valeur: "Material Transfer", libelle: "Transfert — d'un entrepôt à un autre" },
        ],
        aide: "Une réception se range dans « Vers », une sortie se prend dans « Depuis », un transfert donne les deux.",
      },
      dateComptable,
    ],
    lignes: {
      champ: "items",
      libelle: "Articles déplacés",
      colonnes: [
        { nom: "item_code", libelle: "Article", type: "lien", lien: "Item" },
        { nom: "qty", libelle: "Qté", type: "nombre", largeur: "w-24", defaut: 1 },
        { nom: "s_warehouse", libelle: "Depuis", type: "lien", lien: "Warehouse", largeur: "w-40" },
        { nom: "t_warehouse", libelle: "Vers", type: "lien", lien: "Warehouse", largeur: "w-40" },
      ],
      total: null,
    },
    vide: {
      titre: "Aucun mouvement de stock",
      description:
        "Enregistrez une entrée, une sortie ou un transfert pour que vos quantités reflètent la réalité.",
    },
  },
  {
    base: "erp",
    slug: "bons-livraison",
    doctype: "Delivery Note",
    libelle: "Bons de livraison",
    libelleSingulier: "bon de livraison",
    nouveauLibelle: "Nouveau bon de livraison",
    description: "Ce qui est parti chez vos clients, et ce qui reste à facturer.",
    pole: "logistique",
    icone: Truck,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "customer", libelle: "Client", type: "texte" },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      { nom: "customer", libelle: "Client", type: "lien", lien: "Customer", requis: true, creationRapide: creerClient },
      dateComptable,
    ],
    lignes: lignesArticles("Articles livrés", true),
    conversions: [
      {
        methode: "erpnext.stock.doctype.delivery_note.delivery_note.make_sales_invoice",
        libelle: "Créer la facture",
        cible: "factures-vente",
        exigeValide: true,
      },
    ],
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Tous" },
        { cle: "brouillons", libelle: "Brouillons", valeurs: ["Draft"] },
        { cle: "a-facturer", libelle: "À facturer", valeurs: ["To Bill"] },
        { cle: "termines", libelle: "Facturés", valeurs: ["Completed", "Closed"] },
        { cle: "annules", libelle: "Annulés", valeurs: ["Cancelled"] },
      ],
    },
    vide: {
      titre: "Aucun bon de livraison",
      description:
        "Le bon de livraison sort la marchandise du stock et prépare la facture correspondante.",
    },
  },
  {
    base: "erp",
    slug: "receptions",
    doctype: "Purchase Receipt",
    libelle: "Réceptions",
    libelleSingulier: "réception",
    nouveauLibelle: "Nouvelle réception",
    description: "Ce que vous avez reçu de vos fournisseurs.",
    pole: "logistique",
    icone: PackageCheck,
    soumettable: true,
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "supplier", libelle: "Fournisseur", type: "texte" },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "grand_total", libelle: "Montant", type: "montant", alignement: "right" },
    ],
    champs: [
      { nom: "supplier", libelle: "Fournisseur", type: "lien", lien: "Supplier", requis: true, creationRapide: creerFournisseur },
      dateComptable,
    ],
    lignes: lignesArticles("Articles reçus", true),
    conversions: [
      {
        methode: "erpnext.stock.doctype.purchase_receipt.purchase_receipt.make_purchase_invoice",
        libelle: "Saisir la facture",
        cible: "factures-achat",
        exigeValide: true,
      },
    ],
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Toutes" },
        { cle: "brouillons", libelle: "Brouillons", valeurs: ["Draft"] },
        { cle: "a-facturer", libelle: "À facturer", valeurs: ["To Bill"] },
        { cle: "terminees", libelle: "Facturées", valeurs: ["Completed", "Closed"] },
        { cle: "annulees", libelle: "Annulées", valeurs: ["Cancelled"] },
      ],
    },
    vide: {
      titre: "Aucune réception",
      description:
        "La réception entre la marchandise en stock et permet de contrôler la facture du fournisseur.",
    },
  },
  {
    base: "erp",
    slug: "entrepots",
    doctype: "Warehouse",
    libelle: "Entrepôts",
    libelleSingulier: "entrepôt",
    nouveauLibelle: "Nouvel entrepôt",
    description: "Les lieux où vous stockez, y compris les véhicules et dépôts.",
    pole: "logistique",
    icone: WarehouseIcon,
    soumettable: false,
    triDefaut: "name",
    colonnes: [
      { nom: "name", libelle: "Entrepôt", type: "texte" },
      { nom: "warehouse_name", libelle: "Nom", type: "texte", secondaire: true },
      { nom: "company", libelle: "Société", type: "texte", secondaire: true },
      { nom: "is_group", libelle: "Regroupement", type: "booleen" },
    ],
    champs: [
      { nom: "warehouse_name", libelle: "Nom de l'entrepôt", type: "texte", requis: true },
      {
        nom: "parent_warehouse",
        libelle: "Entrepôt parent",
        type: "lien",
        lien: "Warehouse",
        filtresLien: { is_group: 1 },
        aide: "Laissez vide pour un entrepôt de premier niveau.",
      },
    ],
    vide: {
      titre: "Aucun entrepôt",
      description: "Déclarez au moins un entrepôt pour pouvoir suivre vos quantités.",
    },
  },

  // ── Production ────────────────────────────────────────────────────────────
  //
  // ⚠️  POSTES, OPÉRATIONS, GAMMES (12/10/2026). Les fiches de travail
  //     demandaient une opération et un poste qu'AUCUN écran ne permettait de
  //     créer : la partie atelier était inutilisable. Ces trois écrans sont ce
  //     qui manquait pour décrire comment une pièce se fait, et ce qu'elle
  //     coûte. Les trois doctypes sont ouverts au rôle `Manufacturing User`
  //     (lire, créer, modifier, supprimer) — relevé sur un vrai site.
  {
    base: "erp",
    slug: "postes-travail",
    doctype: "Workstation",
    libelle: "Postes de travail",
    libelleSingulier: "poste de travail",
    nouveauLibelle: "Nouveau poste de travail",
    description: "Vos machines et vos postes, et ce que coûte une heure sur chacun.",
    pole: "production",
    icone: Cog,
    soumettable: false,
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "Poste", type: "texte" },
      { nom: "hour_rate", libelle: "Coût horaire", type: "montant", alignement: "right" },
      { nom: "production_capacity", libelle: "En parallèle", type: "nombre", alignement: "right", secondaire: true },
    ],
    champs: [
      {
        nom: "workstation_name",
        libelle: "Nom du poste",
        type: "texte",
        requis: true,
        aide: "Tour CN, centre d'usinage, poste de contrôle…",
      },
      {
        nom: "hour_rate_labour",
        libelle: "Main-d'œuvre, par heure",
        type: "montant",
        aide: "Ce que coûte une heure d'opérateur sur ce poste.",
      },
    ],
    champsOptionnels: [
      { nom: "hour_rate_electricity", libelle: "Énergie, par heure", type: "montant" },
      { nom: "hour_rate_consumable", libelle: "Outils et consommables, par heure", type: "montant" },
      { nom: "hour_rate_rent", libelle: "Amortissement ou loyer, par heure", type: "montant" },
      {
        nom: "production_capacity",
        libelle: "Fabrications en parallèle",
        type: "nombre",
        defaut: 1,
        aide: "Combien d'ordres ce poste mène de front.",
      },
      { nom: "description", libelle: "Description", type: "zone" },
      // ── La sous-traitance (GPAO, 16/10/2026) — champs maison ─────────────
      {
        nom: "nodeos_sous_traitance",
        libelle: "Poste sous-traité",
        type: "case",
        pourMetiers: FABRIQUENT,
        aide: "Coché : l'opération part chez un fournisseur (traitement, peinture…). Elle ne charge pas l'atelier ; sa fiche de travail propose de commander au sous-traitant. Laissez ses coûts horaires à zéro : c'est sa facture qui porte le prix.",
      },
      {
        nom: "nodeos_delai_jours",
        libelle: "Délai du sous-traitant (jours ouvrés)",
        type: "nombre",
        pourMetiers: FABRIQUENT,
        aide: "Le temps entre le départ des pièces et leur retour. 5 jours comptés s'il est vide.",
      },
    ],
    champsMaison: ["nodeos_sous_traitance", "nodeos_delai_jours"],
    // La somme des quatre coûts ci-dessus, calculée par ERPNext à l'enregistrement.
    champsCalcules: [
      { nom: "hour_rate", libelle: "Coût horaire total", type: "montant" },
      { nom: "total_working_hours", libelle: "Heures ouvertes par jour", type: "nombre" },
    ],
    // ── Les horaires (GPAO, 16/10/2026) ──────────────────────────────────────
    //
    // La capacité du poste, que le pilotage compare à la charge. ERPNext fait
    // la somme (`total_working_hours`) à l'enregistrement ; sans horaires, le
    // pilotage compte 7 h par jour et le DIT.
    lignes: {
      champ: "working_hours",
      libelle: "Horaires d'ouverture, chaque jour ouvré",
      colonnes: [
        { nom: "start_time", libelle: "De (hh:mm)", type: "texte", largeur: "w-32", requis: true },
        { nom: "end_time", libelle: "À (hh:mm)", type: "texte", largeur: "w-32", requis: true },
      ],
      total: null,
    },
    vide: {
      titre: "Aucun poste de travail",
      description:
        "Décrivez vos machines et vos postes, avec leur coût à l'heure : c'est ce qui chiffre le temps passé sur une pièce.",
    },
  },
  {
    base: "erp",
    slug: "operations",
    doctype: "Operation",
    libelle: "Opérations",
    libelleSingulier: "opération",
    nouveauLibelle: "Nouvelle opération",
    description: "Les gestes de votre atelier : tournage, fraisage, contrôle…",
    pole: "production",
    icone: Drill,
    soumettable: false,
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "Opération", type: "texte" },
      { nom: "workstation", libelle: "Poste habituel", type: "texte" },
    ],
    champs: [
      // ⚠️  `name`, et non un champ du doctype : une opération se nomme à la
      //     création (`autoname: Prompt`). Sans lui, ERPNext refuse — « Please
      //     set the document name ». Le formulaire ne le propose plus en
      //     modification : un nom ne se change pas par ce chemin.
      {
        nom: "name",
        libelle: "Nom de l'opération",
        type: "texte",
        requis: true,
        aide: "Tournage, fraisage, rectification, contrôle…",
      },
      {
        nom: "workstation",
        libelle: "Poste habituel",
        type: "lien",
        lien: "Workstation",
        creationRapide: creerPosteDeTravail,
        aide: "Le poste où elle se fait le plus souvent.",
      },
    ],
    champsOptionnels: [
      { nom: "description", libelle: "Description", type: "zone" },
      // ── Déclarer en plusieurs fois (17/10/2026) ──────────────────────────
      //
      // Mesuré : une opération « par lots » crée une fiche de travail par lot
      // (taille sur la ligne de GAMME, colonne « Lot ») ; chaque lot terminé
      // sur toutes les opérations se déclare aussitôt, sans perte comptée.
      // ⚠️  Coché avec un lot de 1 (la valeur d'ERPNext), c'est UNE FICHE PAR
      //     PIÈCE : l'aide le dit.
      {
        nom: "create_job_card_based_on_batch_size",
        libelle: "Fiches de travail par lots",
        type: "case",
        pourMetiers: FABRIQUENT,
        aide: "Coché : une fiche par lot de pièces, et chaque lot fini se déclare sans attendre la fin de l'ordre. Réglez la taille du lot dans la colonne « Lot » de vos gammes — laissée à 1, c'est une fiche par pièce.",
      },
    ],
    vide: {
      titre: "Aucune opération",
      description: "Nommez les gestes de votre atelier : ils composeront vos gammes.",
    },
  },
  {
    base: "erp",
    slug: "gammes",
    doctype: "Routing",
    champDesactivation: "disabled",
    libelle: "Gammes",
    libelleSingulier: "gamme",
    nouveauLibelle: "Nouvelle gamme",
    description: "La suite des opérations qui font une pièce, avec le temps de chacune.",
    pole: "production",
    icone: Route,
    soumettable: false,
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "Gamme", type: "texte" },
      { nom: "disabled", libelle: "Désactivée", type: "booleen" },
    ],
    champs: [
      {
        nom: "routing_name",
        libelle: "Nom de la gamme",
        type: "texte",
        requis: true,
        aide: "Le nom de la pièce ou de la famille : « Axe Ø20 », « Bride standard »…",
      },
    ],
    lignes: {
      champ: "operations",
      libelle: "Opérations, dans l'ordre",
      colonnes: [
        { nom: "operation", libelle: "Opération", type: "lien", lien: "Operation", creationRapide: creerOperation },
        // Obligatoires tous les deux : voir `ColonneLigne.requis`. Le coût de
        // l'opération est le temps × le coût horaire du poste, calculé par
        // ERPNext.
        { nom: "workstation", libelle: "Poste", type: "lien", lien: "Workstation", creationRapide: creerPosteDeTravail, requis: true },
        {
          nom: "time_in_mins",
          libelle: "Minutes",
          type: "nombre",
          largeur: "w-28",
          requis: true,
          aide: "Le temps d'une pièce — ou d'un lot entier si la colonne « Lot » est remplie.",
        },
        // ── Le réglage (GPAO, 16/10/2026) ────────────────────────────────────
        //
        // Mesuré sur ERPNext 15.118 : une opération à `fixed_time` compte
        // ses minutes UNE fois par ordre (60 min de réglage pour 10 pièces =
        // 60), les autres par pièce (5 min × 10 = 50). Sans elle, une série de
        // 5 et une de 500 avaient le même coût unitaire.
        {
          nom: "batch_size",
          libelle: "Lot",
          type: "nombre",
          largeur: "w-24",
          defaut: 1,
          // ⚠️  ERPNext divise les minutes par le lot (`calculate_time`) : lu
          //     dans son code le 17/10/2026, après qu'une gamme « 12 min, lot 5 »
          //     eut donné 48 min pour 20 pièces, et non 240.
          aide: "Les pièces faites ensemble dans les minutes indiquées : « 12 min, lot 5 » = 5 pièces en 12 min. Si l'opération est « par lots », chaque fiche de travail porte un lot.",
          pourMetiers: FABRIQUENT,
        },
        {
          nom: "fixed_time",
          libelle: "Réglage",
          type: "case",
          largeur: "w-24",
          aide: "Coché : ces minutes comptent une fois par ordre (mise en route, réglage), pas par pièce.",
          pourMetiers: FABRIQUENT,
        },
      ],
      total: null,
    },
    vide: {
      titre: "Aucune gamme",
      description:
        "Décrivez comment une pièce se fait, opération par opération : reliée à une nomenclature, la gamme chiffre son temps machine.",
    },
  },
  {
    base: "erp",
    slug: "nomenclatures",
    doctype: "BOM",
    libelle: "Nomenclatures",
    libelleSingulier: "nomenclature",
    nouveauLibelle: "Nouvelle nomenclature",
    description: "La composition de ce que vous fabriquez.",
    pole: "production",
    icone: ClipboardList,
    soumettable: true,
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "item", libelle: "Article produit", type: "texte" },
      { nom: "quantity", libelle: "Pour", type: "nombre", secondaire: true, alignement: "right" },
      { nom: "is_active", libelle: "Active", type: "booleen" },
      { nom: "total_cost", libelle: "Coût", type: "montant", alignement: "right" },
    ],
    champs: [
      {
        nom: "item",
        libelle: "Article à fabriquer",
        type: "lien",
        lien: "Item",
        requis: true,
      },
      {
        nom: "quantity",
        libelle: "Quantité produite",
        type: "nombre",
        requis: true,
        defaut: 1,
        aide: "La nomenclature décrit les composants nécessaires pour CETTE quantité.",
      },
    ],
    champsOptionnels: [
      // ── La gamme : le temps machine entre dans le coût ─────────────────────
      //
      // Mesuré le 12/10/2026 sur un vrai ERPNext : une nomenclature qui porte
      // une gamme ET `with_operations` reçoit du SERVEUR les opérations de la
      // gamme, et son coût devient matière + opérations. Sans `with_operations`,
      // la gamme est enregistrée et rien n'est recopié — d'où les deux champs.
      //
      // ⚠️  `operations: []` part avec : ERPNext ne recopie la gamme que dans
      //     une table VIDE. Sans cela, changer de gamme sur un brouillon
      //     garderait les opérations de l'ancienne, sans le dire.
      {
        nom: "routing",
        libelle: "Gamme",
        type: "lien",
        lien: "Routing",
        filtresLien: { disabled: 0 },
        aide: "La suite d'opérations qui fait cette pièce. Son temps machine entre dans le coût de revient.",
        serialiser: (valeur) =>
          valeur
            ? { routing: String(valeur), with_operations: 1, operations: [] }
            : { routing: "", with_operations: 0, operations: [] },
      },
      // La perte de matière d'une fabrication — évaporation, cuisson,
      // carottes d'injection, chutes (GPAO, 16/10/2026). ERPNext produit
      // d'autant moins par lot et le coût de revient la reporte sur les
      // pièces bonnes.
      {
        nom: "process_loss_percentage",
        libelle: "Perte de fabrication (%)",
        type: "nombre",
        pourMetiers: ["agroalimentaire", "plasturgie", "tout"],
        aide: "La part de matière qui ne finit pas en produit : 8 % de perte, une recette de 100 kg en donne 92.",
      },
    ],
    champsCalcules: [
      { nom: "raw_material_cost", libelle: "Coût matière", type: "montant" },
      { nom: "operating_cost", libelle: "Coût des opérations", type: "montant" },
      { nom: "total_cost", libelle: "Coût de revient", type: "montant" },
    ],
    lignes: {
      champ: "items",
      libelle: "Composants",
      colonnes: [
        { nom: "item_code", libelle: "Composant", type: "lien", lien: "Item" },
        { nom: "qty", libelle: "Qté", type: "nombre", largeur: "w-28", defaut: 1 },
      ],
      total: null,
    },
    vide: {
      titre: "Aucune nomenclature",
      description:
        "Décrivez la composition d'un produit fini pour lancer des ordres de fabrication.",
    },
  },
  // ── Lancer et suivre une fabrication (13/10/2026) ──────────────────────────
  //
  // ⚠️  Un ordre créé depuis cet écran ne se VALIDAIT pas : « Work-in-Progress
  //     Warehouse is required before Submit ». Le chemin retenu, et tout ce
  //     qui a été mesuré pour y arriver, est dans `lib/erp/fabrication.ts`.
  //
  //     Ce que le formulaire envoie n'est PAS enregistré tel quel :
  //     `creerDocument` (lib/erp/api.ts) fait PRÉPARER l'ordre par ERPNext —
  //     opérations de la gamme, matières, temps — puis y pose ces champs.
  {
    base: "erp",
    slug: "ordres-fabrication",
    doctype: "Work Order",
    libelle: "Ordres de fabrication",
    libelleSingulier: "ordre de fabrication",
    nouveauLibelle: "Nouvel ordre de fabrication",
    description: "Ce qui est lancé en production, et où ça en est.",
    pole: "production",
    icone: Wrench,
    soumettable: true,
    motValider: { libelle: "Lancer la fabrication", enCours: "Lancement…", groupe: "Lancer", participe: "lancé" },
    // Un brouillon se supprime et se recrée — voir `gestesRetires`.
    gestesRetires: ["modifier"],
    triDefaut: "planned_start_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "production_item", libelle: "Article", type: "texte" },
      { nom: "qty", libelle: "Qté", type: "nombre", alignement: "right", secondaire: true },
      { nom: "planned_start_date", libelle: "Début prévu", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "produced_qty", libelle: "Produit", type: "nombre", alignement: "right" },
    ],
    champs: [
      {
        nom: "production_item",
        libelle: "Article à fabriquer",
        type: "lien",
        lien: "Item",
        requis: true,
      },
      {
        nom: "bom_no",
        libelle: "Nomenclature",
        type: "lien",
        lien: "BOM",
        requis: true,
        // Une nomenclature en brouillon est refusée par ERPNext au moment de
        // préparer l'ordre (« Default BOM … not found ») : ne pas la proposer.
        filtresLien: { docstatus: 1, is_active: 1 },
        aide: "La composition — et la gamme — à suivre. Seules les nomenclatures validées sont proposées.",
      },
      {
        nom: "qty",
        libelle: "Quantité à produire",
        type: "nombre",
        requis: true,
        defaut: 1,
        // ⚠️  ERPNext ACCEPTE zéro : l'ordre naît sans opérations ni matière.
        controler: (valeur) => (Number(valeur) > 0 ? null : "La quantité doit être supérieure à zéro."),
      },
      // ── Deux entrepôts, et pas d'en-cours ────────────────────────────────
      //
      // La matière sort de l'un et les pièces entrent dans l'autre AU MOMENT
      // où elles sont déclarées. Les deux sont proposés d'office : ERPNext les
      // crée avec la société, en anglais ou en français selon la langue du
      // site à ce moment-là. Un atelier qui n'a qu'un lieu met le même.
      //
      // ⚠️  L'entrepôt de matière est OBLIGATOIRE ici alors qu'ERPNext ne
      //     l'exige pas : sans lui les fiches de travail naissent sans
      //     entrepôt, et leur premier pointage est refusé.
      {
        nom: "source_warehouse",
        libelle: "Entrepôt de la matière",
        type: "lien",
        lien: "Warehouse",
        requis: true,
        filtresLien: { is_group: 0 },
        defautServeur: {
          doctype: "Warehouse",
          filtres: { is_group: 0, warehouse_name: ["in", ["Stores", "Magasins"]] },
        },
        sansSuffixeSociete: true,
        aide: "D'où la matière sortira, quand les pièces seront déclarées.",
      },
      {
        nom: "fg_warehouse",
        libelle: "Entrepôt des pièces finies",
        type: "lien",
        lien: "Warehouse",
        requis: true,
        filtresLien: { is_group: 0 },
        defautServeur: {
          doctype: "Warehouse",
          filtres: { is_group: 0, warehouse_name: ["in", ["Finished Goods", "Produits finis"]] },
        },
        sansSuffixeSociete: true,
        aide: "Où entreront les pièces finies.",
      },
      { nom: "planned_start_date", libelle: "Début prévu", type: "date", requis: true },
    ],
    champsCalcules: [
      { nom: "produced_qty", libelle: "Pièces produites", type: "nombre" },
      { nom: "process_loss_qty", libelle: "Pièces perdues", type: "nombre" },
      { nom: "planned_operating_cost", libelle: "Coût prévu des opérations", type: "montant" },
      // Le temps POINTÉ sur les fiches de travail × le coût horaire du poste.
      { nom: "actual_operating_cost", libelle: "Coût réel des opérations", type: "montant" },
    ],
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Tous" },
        { cle: "a-lancer", libelle: "À lancer", valeurs: ["Draft", "Not Started"] },
        { cle: "en-cours", libelle: "En cours", valeurs: ["In Process"] },
        { cle: "termines", libelle: "Terminés", valeurs: ["Completed"] },
        { cle: "en-pause", libelle: "En pause", valeurs: ["Stopped"] },
        { cle: "arretes", libelle: "Clos", valeurs: ["Closed", "Cancelled"] },
      ],
    },
    vide: {
      titre: "Aucun ordre de fabrication",
      description:
        "Lancez une fabrication à partir d'une nomenclature : ses fiches de travail suivent le temps passé, et les pièces déclarées entrent en stock.",
    },
  },
  // ── Les fiches de travail : créées par le LANCEMENT d'un ordre ─────────────
  //
  // Aucun champ de saisie, donc ni « Nouvelle fiche », ni « Modifier ». Mesuré
  // le 13/10/2026 : une fiche créée à la main s'enregistre, se pointe, se
  // termine — et l'ordre n'en sait rien, faute du lien vers SA ligne
  // d'opération (`operation_id`). C'était un écran qui avait l'air de marcher.
  //
  // Elle se pointe, se termine et se rouvre depuis sa fiche
  // (`components/erp/fiche-atelier.tsx`) : voir `gestesRetires`.
  {
    base: "erp",
    slug: "fiches-travail",
    doctype: "Job Card",
    libelle: "Fiches de travail",
    libelleSingulier: "fiche de travail",
    nouveauLibelle: "Nouvelle fiche de travail",
    description: "Une fiche par opération d'un ordre lancé : on y pointe le temps et les pièces.",
    pole: "production",
    icone: ClipboardList,
    soumettable: true,
    gestesRetires: ["valider", "annuler", "supprimer"],
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "work_order", libelle: "Ordre", type: "texte" },
      { nom: "operation", libelle: "Opération", type: "texte" },
      { nom: "workstation", libelle: "Poste", type: "texte", secondaire: true },
      { nom: "status", libelle: "État", type: "etat" },
      { nom: "for_quantity", libelle: "À faire", type: "nombre", alignement: "right", secondaire: true },
      { nom: "total_completed_qty", libelle: "Fait", type: "nombre", alignement: "right" },
    ],
    champs: [],
    champsCalcules: [
      { nom: "work_order", libelle: "Ordre de fabrication", type: "texte" },
      { nom: "production_item", libelle: "Article", type: "texte" },
      { nom: "operation", libelle: "Opération", type: "texte" },
      { nom: "workstation", libelle: "Poste de travail", type: "texte" },
      { nom: "for_quantity", libelle: "Pièces à faire", type: "nombre" },
      { nom: "total_completed_qty", libelle: "Pièces faites", type: "nombre" },
      { nom: "process_loss_qty", libelle: "Pièces perdues", type: "nombre" },
    ],
    filtreEtat: {
      champ: "status",
      onglets: [
        // « À faire » d'abord : c'est la liste de travail de l'atelier.
        {
          cle: "a-faire",
          libelle: "À faire",
          valeurs: ["Open", "Work In Progress", "Material Transferred", "On Hold"],
          vide: {
            titre: "Rien à faire pour l'instant",
            description:
              "Les fiches de travail naissent quand un ordre de fabrication est lancé : une fiche par opération de sa gamme.",
          },
        },
        { cle: "terminees", libelle: "Terminées", valeurs: ["Completed", "Submitted"] },
        { cle: "toutes", libelle: "Toutes" },
      ],
    },
    vide: {
      titre: "Aucune fiche de travail",
      description:
        "Les fiches de travail naissent quand vous lancez un ordre de fabrication dont la nomenclature porte une gamme : une fiche par opération.",
    },
  },
];

export function ressourceParSlug(slug: string): RessourceErp | undefined {
  return RESSOURCES_ERP.find((r) => r.slug === slug);
}

export function ressourcesDuPole(pole: PoleId): RessourceErp[] {
  return RESSOURCES_ERP.filter((r) => r.pole === pole);
}
