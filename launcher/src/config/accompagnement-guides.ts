import type { EtapeDeVisite, Visite } from "@/config/visites";

/**
 * Les guides de l'accompagnement : « Montrez-moi », sur le vrai écran.
 *
 * Sa demande du 19/10/2026, en voyant la première version : « pas trop de
 * texte, il faut surtout que ça guide comme il faut l'utilisateur sur ce qu'il
 * doit faire, un peu comme le système de flou et de pop-up ». D'où ces guides :
 * le moteur des visites guidées (`MoteurDeVisite`), son voile flouté et sa
 * bulle, posés sur le bouton ou le champ exact — une phrase par bulle.
 *
 * ── Pourquoi À PART des visites guidées ─────────────────────────────────────
 *
 * Les visites (`config/visites.ts`) se proposent d'elles-mêmes à l'entrée d'un
 * logiciel, et sont ouvertes par leur propre réglage. Un guide de
 * l'accompagnement, lui, ne se lance QUE quand la personne clique
 * « Montrez-moi » : rangé avec les visites, il se serait proposé tout seul.
 *
 * ── Les repères ─────────────────────────────────────────────────────────────
 *
 * Ceux des listes et des formulaires partagés (`liste-nouveau`, `champ-<nom>`,
 * `formulaire-enregistrer`, `document-valider`…) valent pour tous les logiciels
 * de gestion ; les écrans de réglages ont les leurs (`entreprise-siren`…).
 * `tests/accompagnement-contenu.test.mts` refuse un repère posé nulle part.
 *
 * ── Les façons d'avancer (voir `Avance`) ─────────────────────────────────────
 *
 *   • « clic » : la personne clique ce qui est montré ;
 *   • « saisie » : elle écrit dedans — seulement dans un champ VIDE ;
 *   • « depart » : elle enregistre, et l'écran change ;
 *   • « remplir » : le champ ou les lignes sont libres, « Suivant » ouvert —
 *     pour un champ déjà rempli à corriger, une liste, des lignes. JAMAIS
 *     « suivant » sur un champ : sous la vitre, il ne se remplit pas, et
 *     l'enregistrement qui suit est refusé.
 */

const FIN = "C'est fait. La suite vous attend en bas à droite.";

/**
 * Ce que dit un guide quand ce qu'il devait montrer manque à l'écran. Celui des
 * visites parle d'un droit à demander au dirigeant : c'est au dirigeant, ici,
 * qu'on parle.
 */
const INTROUVABLE = "Je ne trouve pas ce que je voulais vous montrer sur cet écran. « Plus de détails », dans l'accompagnement, dit comment faire.";

/** Un guide : l'écran où il commence, et ses bulles. */
function guide(etape: string, ouvre: string, etapes: EtapeDeVisite[], introuvable = INTROUVABLE): Visite {
  return {
    id: `accompagnement-${etape}`,
    titre: "",
    // Jamais proposé d'office : il n'est dans aucune liste que lit `VisiteGuidee`.
    chemin: ouvre,
    ouvre,
    invitation: "",
    conclusion: FIN,
    introuvable,
    etapes,
  };
}

/** Le geste d'une liste de gestion : « Nouveau … », un ou deux champs, « Enregistrer ». */
function creer(
  etape: string,
  liste: string,
  bouton: string,
  champs: EtapeDeVisite[],
  apres: EtapeDeVisite[] = [],
): Visite {
  return guide(etape, liste, [
    { cible: "liste-nouveau", titre: bouton, texte: "Tout commence par ce bouton.", avance: "clic" },
    ...champs,
    { cible: "formulaire-enregistrer", titre: "Enregistrez", texte: "Le reste se complète quand vous voulez.", avance: "depart" },
    ...apres,
  ]);
}

const VALIDER = (texte: string): EtapeDeVisite => ({ cible: "document-valider", titre: "Validez", texte, avance: "clic" });

export const GUIDES: Readonly<Record<string, Visite>> = {
  entreprise: guide("entreprise", "/settings/entreprise", [
    { cible: "entreprise-siren", titre: "Votre SIREN", texte: "Ses 9 chiffres partent sur chaque devis et chaque facture.", avance: "remplir" },
    { cible: "entreprise-tva", titre: "Votre n° de TVA", texte: "FR suivi de 11 caractères. Il est vérifié pendant que vous tapez.", avance: "remplir" },
    { cible: "entreprise-coordonnees", titre: "Vos coordonnées", texte: "Téléphone, e-mail, site : en pied de vos documents.", avance: "remplir" },
    { cible: "entreprise-enregistrer", titre: "Enregistrez", texte: "Le bouton s'active dès que tout est juste.", avance: "clic" },
  ]),
  metier: guide("metier", "/settings/metier", [
    { cible: "metier-tuiles", titre: "Votre activité", texte: "Cliquez la tuile qui vous ressemble le plus.", avance: "clic" },
    { cible: "metier-enregistrer", titre: "Enregistrez", texte: "L'ERP n'affichera que les écrans de votre métier.", avance: "clic" },
  ]),
  "facturation-electronique": guide("facturation-electronique", "/settings/facturation-electronique", [
    {
      cible: "fe-relier",
      titre: "Reliez votre espace",
      texte: "Sur la plateforme agréée, indiquez votre e-mail et acceptez : vous revenez ici, relié.",
      avance: "clic",
    },
  ]),
  equipe: guide(
    "equipe",
    "/settings/equipe",
    [
      { cible: "equipe-email", titre: "Son adresse e-mail", texte: "Celle de votre collaborateur.", avance: "saisie" },
      { cible: "equipe-inviter", titre: "Invitez-le", texte: "Il reçoit un e-mail pour créer son mot de passe.", avance: "clic" },
    ],
    // Le seul cas où le Dirigeant ne voit pas le champ : toutes les places sont prises.
    "Toutes les places de votre forfait sont attribuées : annulez une invitation en attente, ou changez de forfait pour inviter quelqu'un de plus.",
  ),
  messagerie: guide("messagerie", "/settings/messagerie", [
    { cible: "messagerie-raccorder", titre: "Raccordez une boîte", texte: "Commencez ici.", avance: "clic" },
    { cible: "messagerie-hebergeur", titre: "Votre hébergeur", texte: "Saisissez l'adresse, puis choisissez l'hébergeur : les serveurs se remplissent seuls.", avance: "remplir" },
    { cible: "messagerie-mot-de-passe", titre: "Le mot de passe", texte: "Celui de la boîte. Pour Gmail, un mot de passe d'application.", avance: "saisie" },
    { cible: "messagerie-valider", titre: "Raccordez", texte: "La connexion est essayée avant d'être acceptée.", avance: "clic" },
  ]),
  clients: creer("clients", "/erp/clients", "Nouveau client", [
    { cible: "champ-customer_name", titre: "Son nom", texte: "La raison sociale, telle qu'elle figurera sur vos factures.", avance: "saisie" },
  ]),
  articles: creer("articles", "/erp/articles", "Nouvel article", [
    { cible: "champ-item_code", titre: "Sa référence", texte: "Votre code interne.", avance: "saisie" },
    { cible: "champ-item_name", titre: "Son nom", texte: "La désignation, en clair.", avance: "saisie" },
  ]),
  fournisseurs: creer("fournisseurs", "/erp/fournisseurs", "Nouveau fournisseur", [
    { cible: "champ-supplier_name", titre: "Son nom", texte: "Tel qu'il figure sur ses factures.", avance: "saisie" },
  ]),
  devis: creer(
    "devis",
    "/erp/devis",
    "Nouveau devis",
    [
      { cible: "champ-party_name", titre: "Le client", texte: "Tapez son nom : s'il n'existe pas, la liste propose de le créer.", avance: "saisie" },
      { cible: "document-lignes", titre: "Les lignes", texte: "Un article, une quantité, un prix par ligne. Le total se calcule.", avance: "remplir" },
    ],
    [VALIDER("Validé, il s'envoie par e-mail ou devient une facture d'un clic.")],
  ),
  factures: creer(
    "factures",
    "/erp/factures-vente",
    "Nouvelle facture de vente",
    [
      { cible: "champ-customer", titre: "Le client", texte: "Ses conditions de paiement s'appliquent seules.", avance: "saisie" },
      { cible: "document-lignes", titre: "Les lignes", texte: "Un article, une quantité, un prix par ligne.", avance: "remplir" },
    ],
    [VALIDER("Elle prend son numéro définitif, et s'envoie par e-mail.")],
  ),
  // Par l'onglet « À encaisser » : sous « Toutes », on ouvrait un brouillon, qui
  // ne s'encaisse pas.
  commandes: creer(
    "commandes",
    "/erp/commandes",
    "Nouvelle commande",
    [
      { cible: "champ-customer", titre: "Le client", texte: "Tapez son nom.", avance: "saisie" },
      { cible: "champ-delivery_date", titre: "La livraison", texte: "Pré-remplie à aujourd'hui : mettez la date promise.", avance: "remplir" },
      { cible: "document-lignes", titre: "Les lignes", texte: "Un article, une quantité, un prix par ligne.", avance: "remplir" },
    ],
    [VALIDER("Validée, elle se facture d'un clic : « Créer la facture ».")],
  ),
  carrosserie: guide("carrosserie", "/erp/carrosserie", [
    { cible: "carrosserie-taux", titre: "Vos taux horaires", texte: "Tôlerie, peinture, mécanique : ils chiffrent chaque dossier.", avance: "clic" },
    { cible: "carrosserie-taux-champs", titre: "Vos prix de l'heure", texte: "HT, tels qu'affichés à l'accueil.", avance: "remplir" },
    { cible: "carrosserie-taux-enregistrer", titre: "Enregistrez-les", texte: "Chaque dossier se chiffrera avec.", avance: "clic" },
    { cible: "carrosserie-nouveau", titre: "Nouveau dossier", texte: "Un véhicule qui arrive : un dossier.", avance: "clic" },
    { cible: "carrosserie-vehicule", titre: "Le véhicule", texte: "Sa plaque, et le client : tapez son nom, ou créez-le.", avance: "remplir" },
    { cible: "carrosserie-ouvrir", titre: "Ouvrez-le", texte: "Il suit le véhicule jusqu'à la facture.", avance: "clic" },
  ]),
  paiements: guide(
    "paiements",
    "/erp/factures-vente",
    [
      { cible: "liste-onglet-ouvertes", titre: "À encaisser", texte: "Les factures validées qui attendent leur paiement.", avance: "clic" },
      { cible: "liste-lignes", titre: "Ouvrez-en une", texte: "Celle que le client vient de régler.", avance: "clic" },
      { cible: "facture-encaisser", titre: "Encaissez", texte: "Montant, date, mode, référence — puis « Confirmer ».", avance: "clic" },
    ],
    "Aucune facture à encaisser pour l'instant : validez d'abord une facture (l'étape d'avant), puis revenez ici.",
  ),
  "factures-achat": creer(
    "factures-achat",
    "/erp/factures-achat",
    "Nouvelle facture d'achat",
    [
      { cible: "champ-supplier", titre: "Le fournisseur", texte: "Tapez son nom : s'il n'existe pas, la liste propose de le créer.", avance: "saisie" },
      { cible: "champ-bill_no", titre: "Son numéro", texte: "Celui de la facture reçue : c'est ainsi qu'on la retrouve.", avance: "remplir" },
      { cible: "document-lignes", titre: "Les lignes", texte: "Un article, une quantité, un prix par ligne.", avance: "remplir" },
    ],
    [VALIDER("Validée, elle compte dans vos dépenses ; « Régler » la solde.")],
  ),
  "commandes-fournisseur": creer(
    "commandes-fournisseur",
    "/erp/commandes-fournisseur",
    "Nouvelle commande fournisseur",
    [
      { cible: "champ-supplier", titre: "Le fournisseur", texte: "Tapez son nom.", avance: "saisie" },
      { cible: "champ-schedule_date", titre: "La réception", texte: "Pré-remplie à aujourd'hui : mettez la date annoncée.", avance: "remplir" },
      { cible: "document-lignes", titre: "Les lignes", texte: "Un article, une quantité, un prix par ligne.", avance: "remplir" },
    ],
    [VALIDER("Validée, elle se reçoit puis se facture, d'un clic chacune.")],
  ),
  "stock-initial": creer(
    "stock-initial",
    "/erp/mouvements-stock",
    "Nouveau mouvement de stock",
    [
      // Une liste déroulante, déjà réglée : « saisie » n'y verrait jamais rien d'écrit.
      { cible: "champ-stock_entry_type", titre: "Une réception", texte: "Ce qui entre en stock : déjà choisi.", avance: "remplir" },
      { cible: "document-lignes", titre: "Vos quantités", texte: "Par article : la quantité en stock, et son entrepôt dans « Vers ».", avance: "remplir" },
    ],
    [VALIDER("Validé, votre stock de départ est en place.")],
  ),
  // Le bouton change de nom avec le métier (« Nouvelle machine » en plasturgie,
  // « Nouvelle recette » en agroalimentaire) : la bulle ne le cite pas.
  "postes-travail": creer("postes-travail", "/erp/postes-travail", "Commencez ici", [
    { cible: "champ-workstation_name", titre: "Son nom", texte: "« Tour CN », « Centre d'usinage »…", avance: "saisie" },
    { cible: "champ-hour_rate_labour", titre: "Son coût", texte: "La main-d'œuvre, par heure.", avance: "remplir" },
    { cible: "document-lignes", titre: "Ses horaires", texte: "Au moins une plage : « De » 08:00, « À » 12:00.", avance: "remplir" },
  ]),
  operations: creer("operations", "/erp/operations", "Nouvelle opération", [
    { cible: "champ-name", titre: "Son nom", texte: "« Tournage », « Contrôle »…", avance: "saisie" },
    { cible: "champ-workstation", titre: "Son poste", texte: "Celui où elle se fait d'habitude.", avance: "remplir" },
  ]),
  gammes: creer("gammes", "/erp/gammes", "Nouvelle gamme", [
    { cible: "champ-routing_name", titre: "Son nom", texte: "La pièce, ou la famille de pièces.", avance: "saisie" },
    { cible: "document-lignes", titre: "Les opérations", texte: "Dans l'ordre : l'opération, le poste, les minutes par pièce.", avance: "remplir" },
  ]),
  nomenclatures: creer(
    "nomenclatures",
    "/erp/nomenclatures",
    "Commencez ici",
    [
      { cible: "champ-item", titre: "Le produit fini", texte: "L'article que vous fabriquez.", avance: "saisie" },
      { cible: "document-lignes", titre: "Ses composants", texte: "Chaque matière ou pièce, et sa quantité.", avance: "remplir" },
    ],
    [VALIDER("Validée, elle sert à vos ordres de fabrication.")],
  ),
  "ordres-fabrication": creer(
    "ordres-fabrication",
    "/erp/ordres-fabrication",
    "Nouvel ordre de fabrication",
    [
      { cible: "champ-production_item", titre: "Ce qu'on fabrique", texte: "L'article à produire.", avance: "saisie" },
      { cible: "champ-bom_no", titre: "Sa nomenclature", texte: "Celle qui dit ses composants.", avance: "remplir" },
      { cible: "champ-qty", titre: "Combien", texte: "La quantité à produire.", avance: "remplir" },
    ],
    [{ cible: "document-valider", titre: "Lancez-la", texte: "Les fiches de travail sont créées : l'atelier peut pointer.", avance: "clic" }],
  ),
  marches: guide(
    "marches",
    "/crm/marches",
    [{ cible: "marches-suivre", titre: "Suivez-le", texte: "Il devient une affaire du CRM, avec sa date limite de réponse.", avance: "clic" }],
    "Aucune annonce à suivre pour l'instant : « Régler le tri » dit votre métier et votre zone.",
  ),
  "notes-frais": creer(
    "notes-frais",
    "/rh/notes-frais",
    "Nouvelle note de frais",
    [
      { cible: "champ-employee", titre: "Le salarié", texte: "Tapez son nom.", avance: "saisie" },
      { cible: "document-lignes", titre: "Les dépenses", texte: "Pour chacune : sa nature, sa date, son montant.", avance: "remplir" },
    ],
    [{ cible: "note-approuver", titre: "Approuvez-la", texte: "Puis, une fois payée au salarié : « Rembourser ».", avance: "clic" }],
  ),
  temps: creer(
    "temps",
    "/gantt/feuilles-temps",
    "Nouvelle feuille de temps",
    [
      { cible: "champ-parent_project", titre: "Le projet", texte: "Celui sur lequel vous avez travaillé.", avance: "remplir" },
      { cible: "document-lignes", titre: "Le temps passé", texte: "Une ligne par activité : la tâche, le début, les heures.", avance: "remplir" },
    ],
    [VALIDER("Validée, elle compte dans le coût du projet.")],
  ),
  agenda: guide(
    "agenda",
    "/ia/connecteurs",
    [
      { cible: "connecteurs-google", titre: "Votre agenda", texte: "Ouvrez Google — ou Outlook, ou Apple : le lien marche partout.", avance: "clic" },
      { cible: "agenda-creer-lien", titre: "Votre lien", texte: "Ce qui est coché ira dans votre agenda : créez le lien.", avance: "clic" },
    ],
    "Votre lien d'agenda est déjà créé : il est dans ce panneau, avec les boutons pour l'ajouter à votre agenda.",
  ),
  marketseek: guide("marketseek", "/marketseek", [
    { cible: "marketseek-nouvelle", titre: "Nouvelle étude", texte: "Commencez ici.", avance: "clic" },
    { cible: "marketseek-sujet", titre: "Le sujet", texte: "Ce que vous voulez étudier, et la décision à éclairer.", avance: "saisie" },
    { cible: "marketseek-lancer", titre: "Lancez-la", texte: "60 crédits, remboursés si l'étude échoue.", avance: "clic" },
  ]),
  growth: guide("growth", "/growth", [
    { cible: "growth-nouvelle", titre: "Nouvelle séquence", texte: "Commencez ici.", avance: "clic" },
    { cible: "growth-nom", titre: "Son nom", texte: "Pour vous la retrouver, et ce qu'elle doit obtenir.", avance: "remplir" },
    { cible: "growth-audience", titre: "À qui", texte: "Les pistes, les devis ou les clients à relancer.", avance: "remplir" },
    { cible: "growth-messages", titre: "Les messages", texte: "L'IA les rédige ; vous les relisez.", avance: "remplir" },
    { cible: "growth-enregistrer", titre: "Enregistrez", texte: "En brouillon : rien ne part avant « Activer ».", avance: "clic" },
  ]),
  // Pas une étape de l'accompagnement : le « Montrez-moi » des exercices de
  // formation qui se font dans la Conversation IA.
  conversation: guide("conversation", "/conversation", [
    { cible: "conversation-saisie", titre: "Votre demande", texte: "Écrivez-la ici, comme à un collègue, puis envoyez-la.", avance: "remplir" },
  ]),
  pistes: creer("pistes", "/crm/pistes", "Nouvelle piste", [
    { cible: "champ-first_name", titre: "Son prénom", texte: "Le seul champ obligatoire.", avance: "saisie" },
    { cible: "champ-organization", titre: "Son entreprise", texte: "Et, si vous l'avez, son e-mail et son téléphone.", avance: "remplir" },
  ]),
  affaires: creer("affaires", "/crm/affaires", "Nouvelle affaire", [
    { cible: "champ-organization", titre: "L'entreprise", texte: "Tapez son nom : si elle n'est pas au carnet, la liste propose de la créer.", avance: "saisie" },
    { cible: "champ-expected_deal_value", titre: "Le montant", texte: "Ce que vous espérez signer.", avance: "remplir" },
  ]),
  relances: creer("relances", "/crm/relances", "Nouvelle relance", [
    { cible: "champ-title", titre: "Le geste", texte: "En une phrase : « Rappeler pour le devis ».", avance: "saisie" },
    { cible: "champ-due_date", titre: "Pour quand", texte: "Une vraie date : sans elle, la relance s'oublie.", avance: "remplir" },
  ]),
  salaries: creer("salaries", "/rh/salaries", "Nouveau salarié", [
    { cible: "champ-first_name", titre: "Son prénom", texte: "Puis son nom.", avance: "saisie" },
    { cible: "champ-gender", titre: "Son genre", texte: "Exigé par le logiciel RH.", avance: "remplir" },
    { cible: "champ-date_of_birth", titre: "Sa date de naissance", texte: "Pré-remplie au jour même : mettez la vraie, sinon la fiche est refusée.", avance: "remplir" },
    { cible: "champ-date_of_joining", titre: "Son arrivée", texte: "Sa date d'entrée dans l'entreprise.", avance: "remplir" },
  ]),
  conges: creer(
    "conges",
    "/rh/attributions-conges",
    "Nouvelle attribution",
    [
      { cible: "champ-employee", titre: "Le salarié", texte: "Tapez son nom.", avance: "saisie" },
      { cible: "champ-leave_type", titre: "Le type de congé", texte: "Congés payés, RTT…", avance: "remplir" },
      { cible: "champ-to_date", titre: "Jusqu'à quand", texte: "La fin de la période ; « Du » est aujourd'hui, à changer si besoin.", avance: "remplir" },
      { cible: "champ-new_leaves_allocated", titre: "Les jours", texte: "Le solde ouvert sur la période.", avance: "saisie" },
    ],
    [VALIDER("Validé, le solde est ouvert : le salarié peut poser ses congés.")],
  ),
  pointage: guide("pointage", "/settings/pointage", [
    { cible: "pointage-nom", titre: "Le nom de la borne", texte: "Par exemple « Entrée principale ».", avance: "saisie" },
    { cible: "pointage-installer", titre: "Installez-la", texte: "Notez le jeton affiché : il ne sera plus jamais montré.", avance: "clic" },
    { cible: "pointage-codes", titre: "Les codes", texte: "Un clic sur « + » devant un nom crée le code de ce salarié.", avance: "remplir" },
  ]),
  projets: creer("projets", "/gantt/projets", "Nouveau projet", [
    { cible: "champ-project_name", titre: "Son nom", texte: "Le chantier ou la mission.", avance: "saisie" },
    { cible: "champ-expected_start_date", titre: "Ses dates", texte: "Début et fin prévus : le Gantt s'en sert.", avance: "remplir" },
  ]),
  taches: creer("taches", "/gantt/taches", "Nouvelle tâche", [
    { cible: "champ-subject", titre: "Son intitulé", texte: "Ce qu'il y a à faire.", avance: "saisie" },
    { cible: "champ-project", titre: "Son projet", texte: "Le projet auquel elle appartient.", avance: "remplir" },
  ]),
  planning: guide(
    "planning",
    "/gantt/equipe",
    [
      { cible: "planning-ajouter", titre: "Un créneau", texte: "Ce « + » ajoute un créneau à ce salarié, ce jour-là.", avance: "clic" },
      { cible: "planning-creneau", titre: "Le créneau", texte: "Le genre et l'horaire ; « Pour » le rattache à un projet.", avance: "remplir" },
      { cible: "planning-poser", titre: "Posez-le", texte: "Il apparaît dans la semaine du salarié.", avance: "clic" },
    ],
    "Le planning se remplit avec les fiches de vos salariés en poste : créez-les d'abord (RH › Salariés).",
  ),
  assistant: guide("assistant", "/crm", [
    { cible: "copilote-bouton", titre: "Votre assistant", texte: "Il est sur chaque écran. Cliquez : il s'ouvre.", avance: "clic" },
    { cible: "copilote-saisie", titre: "Demandez-lui", texte: "Comme à un collègue. Rien ne part sans votre accord.", avance: "remplir" },
  ]),
  "preferences-ia": guide("preferences-ia", "/ia/configuration", [
    { cible: "ia-contexte", titre: "Votre métier", texte: "Activité, clients, vocabulaire : il s'en sert dans chaque réponse. Puis « Enregistrer ».", avance: "remplir" },
  ]),
  sessions: guide("sessions", "/sessions/nouvelle", [
    { cible: "sessions-consentement", titre: "L'accord des participants", texte: "Cochez l'attestation : c'est obligatoire.", avance: "clic" },
    { cible: "sessions-capture", titre: "Enregistrez", texte: "« Enregistrer », puis « Arrêter l'enregistrement » à la fin.", avance: "remplir" },
  ]),
  autopilot: guide("autopilot", "/autopilot/taches", [
    { cible: "autopilot-nouvelle", titre: "Nouvelle automatisation", texte: "Commencez ici.", avance: "clic" },
    { cible: "autopilot-formulaire", titre: "Ce qu'elle fait", texte: "Un nom, ce qu'elle doit faire, et quand.", avance: "remplir" },
    { cible: "autopilot-programmer", titre: "Programmez-la", texte: "Elle se fera seule, à l'heure dite.", avance: "clic" },
  ]),
};

export function guideDe(etape: string): Visite | undefined {
  return GUIDES[etape];
}
