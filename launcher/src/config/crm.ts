import {
  Building2,
  CheckSquare,
  Contact2,
  Handshake,
  Package,
  PhoneCall,
  StickyNote,
  UserPlus,
} from "lucide-react";
import type { ChampErp, ImportanceErp, ProjetErp, RessourceErp } from "@/config/erp";
import {
  CHAMP_ADRESSE,
  CHAMP_CODE_POSTAL,
  CHAMP_COULEUR,
  CHAMP_VILLE,
  COULEURS_PISTE,
} from "@/config/crm-champs";

/**
 * Registre des écrans CRM.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE EXISTE, ALORS QUE FRAPPE CRM MARCHAIT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le CRM était la seule application du produit dont l'interface venait
 * d'ailleurs : une application Vue de Frappe, repeinte par surcharge de ses
 * variables CSS. La peinture a tenu — mêmes couleurs, même police, mêmes
 * ombres — et elle n'a jamais suffi. Un logiciel ne se reconnaît pas seulement
 * à ses couleurs : il se reconnaît à la forme de ses listes, à l'endroit où se
 * trouve le bouton de création, au nombre de champs qu'un formulaire demande.
 *
 * Ces écrans-ci sont donc les NÔTRES, comme ceux de l'ERP, du RH et des
 * projets, et ils appellent LE MÊME backend : `/api/resource/CRM Lead`,
 * `/api/resource/CRM Deal`. Rien n'a bougé côté Frappe — ni doctype, ni champ,
 * ni permission.
 *
 * ── ⚠️  CE QUE MESURE L'ÉPURATION ─────────────────────────────────────────
 *
 * Relevé sur les doctypes installés : `CRM Lead` expose 61 champs pour 2
 * obligatoires, `CRM Deal` 70 pour 1, `CRM Organization` 11, `CRM Task` 11.
 * L'écart vendu tient là : on demande ce que le serveur ne peut pas deviner,
 * et rien de plus.
 *
 * ── ⚠️  LES PISTES VENAIENT DE L'ERP, ET C'ÉTAIT UN PIS-ALLER ─────────────
 *
 * `CRM Lead` était déclaré dans le registre de l'ERP, sous un pôle « Relation
 * client » qui n'apparaissait dans AUCUNE barre latérale — le commentaire
 * d'origine disait pourquoi : « Caddy sert /crm et /crm/* depuis Frappe avant
 * que Next ne les voie ». Cette route ayant changé, les pistes reviennent chez
 * elles. `/erp/prospects` redirige (voir `next.config.ts`) : une adresse mise
 * en favori ne doit pas tomber sur un écran manquant.
 */

export const POLES_CRM = {
  prospection: { libelle: "Prospection", icone: UserPlus },
  carnet: { libelle: "Carnet d'adresses", icone: Contact2 },
  suivi: { libelle: "Suivi", icone: CheckSquare },
  catalogue: { libelle: "Catalogue", icone: Package },
} as const;

export type PoleCrmId = keyof typeof POLES_CRM;

/**
 * Les états livrés par le CRM, en français.
 *
 * ⚠️  CE SONT DES VALEURS DE BASE, PAS DES LIBELLÉS. `CRM Lead Status` et
 *     `CRM Deal Status` sont des doctypes : le client peut en ajouter. Une
 *     valeur inconnue de cette liste reste donc affichée telle quelle par le
 *     lexique — jamais devinée, jamais masquée.
 *
 * ⚠️  Et ces champs sont des LIENS, pas des énumérations. On propose ici les
 *     sept états installés d'origine, parce qu'un sélecteur de liens obligerait
 *     l'utilisateur à ouvrir une recherche pour choisir entre « Nouveau » et
 *     « Contacté ». Un état ajouté par le client reste saisissable depuis le
 *     Desk ; c'est le compromis assumé.
 */
const ETATS_PISTE: ChampErp["choix"] = [
  { valeur: "New", libelle: "Nouvelle" },
  { valeur: "Contacted", libelle: "Contactée" },
  { valeur: "Nurture", libelle: "À entretenir" },
  { valeur: "Qualified", libelle: "Qualifiée" },
  { valeur: "Unqualified", libelle: "Non qualifiée" },
  { valeur: "Junk", libelle: "Sans suite" },
];

/**
 * Les états d'une piste qui ne se saisissent pas : « Convertie » est posé par
 * la conversion en affaire, jamais à la main. Il figure au tableau, pour que
 * les pistes converties restent visibles ; pas dans le sélecteur.
 */
export const ETATS_PISTE_AUTOMATIQUES = ["Converted"] as const;

/** Les états de piste qui exigent un motif — `CRM Lead Status.type = Lost`. */
export const PISTE_PERDUE = ["Unqualified", "Junk"];
export const AFFAIRE_PERDUE = ["Lost"];
/** Les états d'affaire encore en cours : ni gagnée, ni perdue. */
export const AFFAIRE_EN_COURS = ["Qualification", "Demo/Making", "Proposal/Quotation", "Negotiation", "Ready to Close"];
export const RELANCE_A_FAIRE = ["Backlog", "Todo", "In Progress"];

/**
 * L'importance d'une relance, en couleur (16/10/2026, demande de Matthias :
 * « des couleurs pour leur niveau d'importance »). Les trois valeurs sont
 * celles du champ `priority` de Frappe CRM ; rouge, orange, bleu se distinguent
 * au premier coup d'œil, et aucune ne se confond avec le vert du « Fait ».
 */
export const IMPORTANCE_RELANCE: ImportanceErp = {
  champ: "priority",
  niveaux: [
    { valeur: "High", libelle: "Haute", couleur: "rouge", rang: 3 },
    { valeur: "Medium", libelle: "Moyenne", couleur: "orange", rang: 2 },
    { valeur: "Low", libelle: "Basse", couleur: "bleu", rang: 1 },
  ],
};

/**
 * Le projet d'une relance : l'affaire ou la piste qui la porte (16/10/2026,
 * « que les relances puissent se trier par projet »). Une affaire se nomme par
 * son entreprise, comme dans sa liste ; une piste par son entreprise, ou par la
 * personne quand l'entreprise manque.
 */
export const PROJET_RELANCE: ProjetErp = {
  champType: "reference_doctype",
  champNom: "reference_docname",
  titres: {
    "CRM Deal": ["organization"],
    "CRM Lead": ["organization", "lead_name"],
  },
};

const MOTIFS_DE_PERTE = { doctype: "CRM Lost Reason", champ: "lost_reason", champNotes: "lost_notes" };

const ETATS_AFFAIRE: ChampErp["choix"] = [
  { valeur: "Qualification", libelle: "Qualification" },
  { valeur: "Demo/Making", libelle: "Démonstration" },
  { valeur: "Proposal/Quotation", libelle: "Proposition" },
  { valeur: "Negotiation", libelle: "Négociation" },
  { valeur: "Ready to Close", libelle: "Prête à conclure" },
  { valeur: "Won", libelle: "Gagnée" },
  { valeur: "Lost", libelle: "Perdue" },
];

const TAILLES: ChampErp["choix"] = [
  { valeur: "1-10", libelle: "1 à 10" },
  { valeur: "11-50", libelle: "11 à 50" },
  { valeur: "51-200", libelle: "51 à 200" },
  { valeur: "201-500", libelle: "201 à 500" },
  { valeur: "501-1000", libelle: "501 à 1 000" },
  { valeur: "1000+", libelle: "Plus de 1 000" },
];

/**
 * Les comptes qu'un champ « Commercial » propose : les personnes de
 * l'entreprise, pas « Guest », « Administrator » ni les comptes de portail.
 */
const UTILISATEURS_ACTIFS = { enabled: 1, user_type: "System User" };

/**
 * Dit sous le champ « Commercial » d'une piste et d'une affaire. C'est le seul
 * endroit du formulaire où le Dirigeant apprend ce que ce champ décide.
 */
const AIDE_COMMERCIAL = "Celui qui la suit. Un « Commercial » ne voit que celles dont il est le commercial.";

/** « Jean Dupont » saisi dans un champ d'interlocuteur → prénom + nom. */
export function prenomNom(texte: string): Record<string, unknown> {
  const mots = texte.trim().split(/\s+/);
  const [prenom, ...reste] = mots;
  return reste.length > 0 ? { first_name: prenom, last_name: reste.join(" ") } : { first_name: prenom };
}

const source: ChampErp = {
  nom: "source",
  libelle: "Origine",
  type: "lien",
  lien: "CRM Lead Source",
  aide: "D'où vient ce contact : salon, recommandation, site web…",
};

const secteur: ChampErp = {
  nom: "industry",
  libelle: "Secteur",
  type: "lien",
  lien: "CRM Industry",
};

export const RESSOURCES_CRM: RessourceErp[] = [
  /* ── Prospection ────────────────────────────────────────────────────────── */
  {
    base: "crm",
    slug: "pistes",
    doctype: "CRM Lead",
    libelle: "Pistes",
    libelleSingulier: "piste",
    nouveauLibelle: "Nouvelle piste",
    description:
      "Les contacts pas encore qualifiés : ce qui entre, avant d'en faire une affaire.",
    pole: "prospection",
    icone: UserPlus,
    soumettable: false,
    champTitre: "lead_name",
    triDefaut: "modified",
    // Couleur, adresse : des champs que NØDE OS ajoute à la piste (12/10/2026).
    // Un site qui ne les a pas encore affiche la liste sans eux.
    champsMaison: [CHAMP_COULEUR, CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE],
    champCouleur: CHAMP_COULEUR,
    // ⚠️  « À traiter » regroupe TOUT ce qui n'est ni qualifié ni classé : une
    //     piste contactée une fois puis oubliée est exactement celle qui se
    //     perd, et un onglet « Nouvelles » l'aurait cachée.
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Toutes" },
        { cle: "a-traiter", libelle: "À traiter", valeurs: ["New", "Contacted", "Nurture"] },
        { cle: "qualifiees", libelle: "Qualifiées", valeurs: ["Qualified", ...ETATS_PISTE_AUTOMATIQUES] },
        { cle: "sans-suite", libelle: "Sans suite", valeurs: PISTE_PERDUE },
      ],
    },
    motifDePerte: { etats: PISTE_PERDUE, ...MOTIFS_DE_PERTE },
    colonnes: [
      { nom: "lead_name", libelle: "Nom", type: "texte" },
      { nom: "organization", libelle: "Entreprise", type: "texte" },
      { nom: "status", libelle: "État", type: "terme" },
      // Le secteur est une colonne pour la même raison que la ville : taper
      // « usinage » dans la recherche de la liste trouve les pistes de ce
      // métier sans passer par l'assistant (demandé le 12/10/2026). Un champ
      // d'origine du CRM, présent sur tous les sites — pas un champ maison.
      { nom: "industry", libelle: "Secteur", type: "texte", secondaire: true },
      { nom: "email", libelle: "E-mail", type: "texte", secondaire: true },
      { nom: "mobile_no", libelle: "Téléphone", type: "texte", secondaire: true },
      // La ville est une colonne pour qu'on puisse la CHERCHER : la recherche
      // de la liste porte sur ce qu'elle affiche.
      { nom: CHAMP_VILLE, libelle: "Ville", type: "texte", secondaire: true },
      { nom: "modified", libelle: "Dernier échange", type: "date", secondaire: true },
    ],
    // ⚠️  `first_name` et `status` sont les DEUX seuls champs obligatoires du
    //     doctype. Tout le reste est facultatif — y compris l'e-mail, parce
    //     qu'une piste prise au téléphone n'en a pas encore.
    champs: [
      { nom: "first_name", libelle: "Prénom", type: "texte", requis: true },
      { nom: "last_name", libelle: "Nom", type: "texte" },
      { nom: "organization", libelle: "Entreprise", type: "texte" },
      { nom: "email", libelle: "E-mail", type: "texte" },
      { nom: "mobile_no", libelle: "Téléphone", type: "texte" },
      // ⚠️  PAS `requis`, malgré `reqd: 1` sur le doctype. Vérifié lors d'une
      //     session précédente : `validate_status()` pose « New » AVANT le
      //     contrôle des champs obligatoires. L'exiger ici ne protégerait de
      //     rien et bloquerait une saisie faite en sortant d'un rendez-vous.
      { nom: "status", libelle: "État", type: "liste", defaut: "New", choix: ETATS_PISTE },
    ],
    kanban: {
      champ: "status",
      colonnes: [
        ...ETATS_PISTE.map((e) => ({ valeur: e.valeur, libelle: e.libelle })),
        { valeur: "Converted", libelle: "Convertie" },
      ],
      titre: "lead_name",
      sousTitre: "organization",
    },
    champsOptionnels: [
      { nom: "job_title", libelle: "Fonction", type: "texte" },
      { nom: "phone", libelle: "Téléphone fixe", type: "texte" },
      // L'adresse place la piste sur la carte. Le code postal et la ville
      // suffisent : sans rue, elle est posée au centre de sa commune.
      { nom: CHAMP_ADRESSE, libelle: "Adresse", type: "texte", aide: "Le numéro et la rue." },
      { nom: CHAMP_CODE_POSTAL, libelle: "Code postal", type: "texte" },
      { nom: CHAMP_VILLE, libelle: "Ville", type: "texte", aide: "Avec le code postal, elle suffit à placer la piste sur la carte." },
      {
        nom: CHAMP_COULEUR,
        libelle: "Couleur",
        type: "liste",
        choix: COULEURS_PISTE.map((c) => ({ valeur: c.valeur, libelle: c.libelle })),
        aide: "Un repère à vous — à rappeler, gros compte, vu au salon… Toute l'équipe le voit.",
      },
      source,
      secteur,
      { nom: "website", libelle: "Site web", type: "texte" },
      { nom: "no_of_employees", libelle: "Effectif", type: "liste", choix: TAILLES },
      { nom: "annual_revenue", libelle: "Chiffre d'affaires annuel", type: "montant" },
      // ⚠️  CE CHAMP DÉCIDE DE QUI VOIT LA PISTE : un « Commercial » ne voit que
      //     celles dont il est le commercial (`lib/crm/commercial.ts`). Laissé
      //     vide à la création, il vaut celui qui crée — sauf le Dirigeant.
      {
        nom: "lead_owner",
        libelle: "Commercial",
        type: "lien",
        lien: "User",
        filtresLien: UTILISATEURS_ACTIFS,
        aide: AIDE_COMMERCIAL,
      },
    ],
    vide: {
      titre: "Aucune piste",
      description:
        "Une piste, c'est un contact dont on ne sait pas encore s'il achètera. Créez la première, puis transformez-la en affaire quand elle se précise.",
    },
    videRestreint: {
      titre: "Aucune piste à votre nom",
      description:
        "Vous voyez ici les pistes dont vous êtes le commercial. Créez la vôtre, ou demandez à votre Dirigeant de vous en confier.",
    },
  },
  {
    base: "crm",
    slug: "affaires",
    doctype: "CRM Deal",
    libelle: "Affaires",
    libelleSingulier: "affaire",
    nouveauLibelle: "Nouvelle affaire",
    description:
      "Ce que vous êtes en train de vendre : montant, échéance et état d'avancement.",
    pole: "prospection",
    icone: Handshake,
    soumettable: false,
    champTitre: "organization",
    triDefaut: "modified",
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Toutes" },
        { cle: "en-cours", libelle: "En cours", valeurs: AFFAIRE_EN_COURS },
        { cle: "gagnees", libelle: "Gagnées", valeurs: ["Won"] },
        { cle: "perdues", libelle: "Perdues", valeurs: AFFAIRE_PERDUE },
      ],
    },
    motifDePerte: { etats: AFFAIRE_PERDUE, ...MOTIFS_DE_PERTE },
    colonnes: [
      { nom: "organization", libelle: "Entreprise", type: "texte" },
      { nom: "status", libelle: "État", type: "terme" },
      {
        nom: "expected_deal_value",
        libelle: "Montant attendu",
        type: "montant",
        alignement: "right",
      },
      { nom: "expected_closure_date", libelle: "Échéance", type: "date", secondaire: true },
      // ⚠️  « Prochaine étape » est une colonne SECONDAIRE de la liste, mais la
      //     carte du tableau s'en sert comme sous-titre. Les champs affichés par
      //     le kanban doivent être demandés au serveur : sans cette ligne, la
      //     carte serait muette.
      { nom: "next_step", libelle: "Prochaine étape", type: "texte", secondaire: true },
      { nom: "deal_owner", libelle: "Commercial", type: "texte", secondaire: true },
      { nom: "probability", libelle: "Probabilité", type: "nombre", secondaire: true, alignement: "right" },
    ],
    // ⚠️  Seul `status` est obligatoire côté doctype. On demande aussi
    //     l'entreprise : une affaire sans entreprise ne se retrouve pas dans une
    //     liste, et c'est elle qui nomme la fiche (`title_field: organization`).
    //
    //     Et elle se CRÉE depuis le champ. Le 16/09/2026, le propriétaire :
    //     « si je veux rajouter une affaire il faut que je rentre l'entreprise
    //     mais je ne peux pas récupérer les entreprises qu'il y a dans les
    //     pistes ». Les entreprises des pistes ne sont que du texte ; la liste
    //     les propose désormais sous « Depuis vos pistes », et un clic les
    //     inscrit au carnet.
    champs: [
      {
        nom: "organization",
        libelle: "Entreprise",
        type: "lien",
        lien: "CRM Organization",
        requis: true,
        aide: "Tapez son nom : si elle n'est pas encore dans le carnet, la liste propose de la créer.",
        creationRapide: {
          champNom: "organization_name",
          suggererDepuis: { doctype: "CRM Lead", champ: "organization", libelle: "Depuis vos pistes" },
        },
      },
      {
        nom: "status",
        libelle: "État",
        type: "liste",
        defaut: "Qualification",
        choix: ETATS_AFFAIRE,
      },
      { nom: "expected_deal_value", libelle: "Montant attendu", type: "montant" },
      { nom: "expected_closure_date", libelle: "Échéance", type: "date" },
    ],
    // ⚠️  LE TABLEAU EST LA RAISON D'ÊTRE DE CET ÉCRAN pour un commercial :
    //     c'est là qu'on voit ce qui avance et ce qui stagne. Les colonnes
    //     suivent le processus livré par le CRM, et une affaire dont l'état a
    //     été ajouté par le client reste visible dans « Autres états ».
    kanban: {
      champ: "status",
      colonnes: ETATS_AFFAIRE.map((e) => ({ valeur: e.valeur, libelle: e.libelle })),
      titre: "organization",
      sousTitre: "next_step",
      montant: "expected_deal_value",
      echeance: "expected_closure_date",
    },
    champsOptionnels: [
      { nom: "next_step", libelle: "Prochaine étape", type: "texte" },
      // ⚠️  `contact` seul ne sert à rien chez Frappe CRM : l'e-mail et le
      //     téléphone de l'affaire viennent de la table `contacts`, et de son
      //     interlocuteur PRINCIPAL. Le champ affiché est simple ; c'est la
      //     table qui part.
      {
        nom: "contact",
        libelle: "Interlocuteur principal",
        type: "lien",
        lien: "Contact",
        aide: "Les autres interlocuteurs s'ajoutent depuis la fiche de l'affaire.",
        creationRapide: { champNom: "first_name", construire: prenomNom },
        serialiser: (valeur) =>
          valeur ? { contacts: [{ contact: String(valeur), is_primary: 1 }] } : { contacts: [] },
      },
      { nom: "probability", libelle: "Probabilité (%)", type: "nombre" },
      // Même règle que pour une piste : voir `lead_owner`, plus haut.
      {
        nom: "deal_owner",
        libelle: "Commercial",
        type: "lien",
        lien: "User",
        filtresLien: UTILISATEURS_ACTIFS,
        aide: AIDE_COMMERCIAL,
      },
      { nom: "lead", libelle: "Piste d'origine", type: "lien", lien: "CRM Lead" },
      source,
    ],
    vide: {
      titre: "Aucune affaire en cours",
      description:
        "Une affaire suit une vente du premier rendez-vous à la signature. Créez-en une, ou partez d'une piste qualifiée.",
    },
    videRestreint: {
      titre: "Aucune affaire à votre nom",
      description:
        "Vous voyez ici les affaires dont vous êtes le commercial. Créez la vôtre, ou demandez à votre Dirigeant de vous en confier.",
    },
  },

  /* ── Carnet d'adresses ──────────────────────────────────────────────────── */
  {
    base: "crm",
    slug: "entreprises",
    doctype: "CRM Organization",
    libelle: "Entreprises",
    libelleSingulier: "entreprise",
    nouveauLibelle: "Nouvelle entreprise",
    description: "Les sociétés que vous suivez, qu'elles soient clientes ou non.",
    pole: "carnet",
    icone: Building2,
    soumettable: false,
    champTitre: "organization_name",
    triDefaut: "modified",
    colonnes: [
      { nom: "organization_name", libelle: "Entreprise", type: "texte" },
      { nom: "industry", libelle: "Secteur", type: "texte", secondaire: true },
      { nom: "website", libelle: "Site web", type: "texte", secondaire: true },
      { nom: "no_of_employees", libelle: "Effectif", type: "texte", secondaire: true },
      {
        nom: "annual_revenue",
        libelle: "Chiffre d'affaires",
        type: "montant",
        alignement: "right",
      },
    ],
    // ⚠️  Le doctype se nomme PAR son champ (`autoname: field:organization_name`).
    //     Sans nom, la création échoue avec un message de Frappe illisible : on
    //     le rend donc obligatoire ici, alors que le doctype ne l'exige pas.
    champs: [
      {
        nom: "organization_name",
        libelle: "Raison sociale",
        type: "texte",
        requis: true,
      },
      { nom: "website", libelle: "Site web", type: "texte" },
      secteur,
    ],
    champsOptionnels: [
      { nom: "no_of_employees", libelle: "Effectif", type: "liste", choix: TAILLES },
      { nom: "annual_revenue", libelle: "Chiffre d'affaires annuel", type: "montant" },
    ],
    vide: {
      titre: "Aucune entreprise",
      description:
        "Le carnet des sociétés que vous suivez. Une affaire s'y rattache : commencez par celle que vous démarchez.",
    },
  },
  {
    base: "crm",
    slug: "interlocuteurs",
    doctype: "Contact",
    libelle: "Interlocuteurs",
    libelleSingulier: "interlocuteur",
    nouveauLibelle: "Nouvel interlocuteur",
    description: "Les personnes chez vos prospects et vos clients.",
    pole: "carnet",
    icone: Contact2,
    soumettable: false,
    champTitre: "full_name",
    triDefaut: "modified",
    colonnes: [
      { nom: "first_name", libelle: "Prénom", type: "texte" },
      { nom: "last_name", libelle: "Nom", type: "texte" },
      { nom: "company_name", libelle: "Entreprise", type: "texte" },
      { nom: "email_id", libelle: "E-mail", type: "texte", secondaire: true },
      { nom: "mobile_no", libelle: "Téléphone", type: "texte", secondaire: true },
      { nom: "designation", libelle: "Fonction", type: "texte", secondaire: true },
    ],
    // ⚠️  `Contact` EST PARTAGÉ AVEC L'ERP — c'est un doctype du cœur de Frappe,
    //     pas une copie du CRM. Les fiches créées ici apparaissent dans les
    //     devis et les factures, et réciproquement. C'est voulu : une entreprise
    //     n'a qu'un carnet d'adresses.
    //
    // ⚠️  L'e-mail et le téléphone ne sont PAS des champs simples chez Frappe :
    //     `email_id` et `mobile_no` sont recopiés depuis deux tables
    //     (`email_ids`, `phone_nos`) et EFFACÉS à la validation si ces tables
    //     sont vides. Le formulaire n'offrait donc ni l'un ni l'autre — un
    //     carnet d'adresses sans adresses. `serialiser` range chaque valeur
    //     dans sa table.
    champs: [
      { nom: "first_name", libelle: "Prénom", type: "texte", requis: true },
      { nom: "last_name", libelle: "Nom", type: "texte" },
      {
        nom: "email_id",
        libelle: "E-mail",
        type: "texte",
        serialiser: (valeur) =>
          valeur ? { email_ids: [{ email_id: String(valeur).trim(), is_primary: 1 }] } : { email_ids: [] },
      },
      {
        nom: "mobile_no",
        libelle: "Téléphone",
        type: "texte",
        serialiser: (valeur) =>
          valeur ? { phone_nos: [{ phone: String(valeur).trim(), is_primary_mobile_no: 1 }] } : { phone_nos: [] },
      },
      { nom: "company_name", libelle: "Entreprise", type: "texte" },
      { nom: "designation", libelle: "Fonction", type: "texte" },
    ],
    vide: {
      titre: "Aucun interlocuteur",
      description:
        "Les personnes que vous appelez chez vos prospects. Ce carnet est partagé avec vos devis et vos factures.",
    },
  },

  /* ── Suivi ──────────────────────────────────────────────────────────────── */
  {
    base: "crm",
    slug: "relances",
    doctype: "CRM Task",
    libelle: "Relances",
    libelleSingulier: "relance",
    nouveauLibelle: "Nouvelle relance",
    description: "Ce qu'il reste à faire, et pour quand : rappels, envois, rendez-vous.",
    pole: "suivi",
    icone: CheckSquare,
    soumettable: false,
    champTitre: "title",
    importance: IMPORTANCE_RELANCE,
    projet: PROJET_RELANCE,
    triDefaut: "due_date",
    sensDefaut: "asc",
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "a-faire", libelle: "À faire", valeurs: RELANCE_A_FAIRE },
        { cle: "faites", libelle: "Faites", valeurs: ["Done"] },
        { cle: "tous", libelle: "Toutes" },
      ],
    },
    colonnes: [
      { nom: "title", libelle: "À faire", type: "texte" },
      { nom: "status", libelle: "État", type: "terme" },
      { nom: "priority", libelle: "Priorité", type: "terme", secondaire: true },
      { nom: "due_date", libelle: "Échéance", type: "date" },
      { nom: "assigned_to", libelle: "Assignée à", type: "texte", secondaire: true },
    ],
    champs: [
      { nom: "title", libelle: "À faire", type: "texte", requis: true },
      {
        nom: "status",
        libelle: "État",
        type: "liste",
        requis: true,
        defaut: "Todo",
        choix: [
          { valeur: "Backlog", libelle: "En réserve" },
          { valeur: "Todo", libelle: "À faire" },
          { valeur: "In Progress", libelle: "En cours" },
          { valeur: "Done", libelle: "Fait" },
          { valeur: "Canceled", libelle: "Annulé" },
        ],
      },
      { nom: "due_date", libelle: "Échéance", type: "date" },
      {
        nom: "priority",
        libelle: "Priorité",
        type: "liste",
        defaut: "Medium",
        choix: [
          { valeur: "Low", libelle: "Basse" },
          { valeur: "Medium", libelle: "Moyenne" },
          { valeur: "High", libelle: "Haute" },
        ],
      },
    ],
    kanban: {
      champ: "status",
      colonnes: [
        { valeur: "Backlog", libelle: "En réserve" },
        { valeur: "Todo", libelle: "À faire" },
        { valeur: "In Progress", libelle: "En cours" },
        { valeur: "Done", libelle: "Fait" },
        { valeur: "Canceled", libelle: "Annulé" },
      ],
      titre: "title",
      sousTitre: "assigned_to",
      echeance: "due_date",
    },
    champsOptionnels: [
      { nom: "assigned_to", libelle: "Assignée à", type: "lien", lien: "User", filtresLien: UTILISATEURS_ACTIFS },
      { nom: "description", libelle: "Détail", type: "zone" },
    ],
    vide: {
      titre: "Aucune relance",
      description:
        "Une affaire se perd surtout par oubli. Notez ici le prochain geste et sa date.",
    },
  },
  {
    base: "crm",
    slug: "notes",
    doctype: "FCRM Note",
    libelle: "Notes",
    libelleSingulier: "note",
    nouveauLibelle: "Nouvelle note",
    description: "Ce qui s'est dit, et qu'on ne veut pas garder de tête.",
    pole: "suivi",
    icone: StickyNote,
    soumettable: false,
    champTitre: "title",
    triDefaut: "modified",
    colonnes: [
      { nom: "title", libelle: "Titre", type: "texte" },
      { nom: "reference_doctype", libelle: "Rattachée à", type: "terme", secondaire: true },
      { nom: "reference_docname", libelle: "Fiche", type: "texte", secondaire: true },
      { nom: "modified", libelle: "Modifiée", type: "date" },
    ],
    champs: [
      { nom: "title", libelle: "Titre", type: "texte", requis: true },
      { nom: "content", libelle: "Note", type: "zone" },
    ],
    vide: {
      titre: "Aucune note",
      description:
        "Un compte rendu d'appel, une objection, un prix évoqué : ce qui se perd entre deux rendez-vous se note ici.",
    },
  },

  /**
   * Journal d'appels — EN LECTURE SEULE, et ce n'est pas un oubli.
   *
   * ⚠️  `CRM Call Log` se nomme par son champ `id` (`autoname: field:id`), que
   *     la téléphonie fournit. Offrir un formulaire obligerait quelqu'un à
   *     inventer cet identifiant, et deux appels saisis à la main finiraient par
   *     porter le même — le doublon serait alors refusé par une erreur de
   *     Frappe que personne ne saurait lire.
   *
   *     Les appels arrivent par l'intégration téléphonique (Twilio, Exotel). Ce
   *     journal les montre ; il ne les fabrique pas.
   */
  {
    base: "crm",
    slug: "appels",
    doctype: "CRM Call Log",
    libelle: "Journal d'appels",
    libelleSingulier: "appel",
    nouveauLibelle: "Nouvel appel",
    description: "L'historique de ce qui est entré et sorti, quand la téléphonie est reliée.",
    pole: "suivi",
    icone: PhoneCall,
    soumettable: false,
    triDefaut: "start_time",
    colonnes: [
      { nom: "start_time", libelle: "Date", type: "date" },
      { nom: "type", libelle: "Sens", type: "terme" },
      { nom: "from", libelle: "De", type: "texte" },
      { nom: "to", libelle: "Vers", type: "texte" },
      { nom: "status", libelle: "État", type: "terme", secondaire: true },
      { nom: "duration", libelle: "Durée", type: "nombre", secondaire: true, alignement: "right" },
    ],
    // Vide = lecture seule. Voir le commentaire ci-dessus.
    champs: [],
    vide: {
      titre: "Aucun appel enregistré",
      description:
        "Ce journal se remplit tout seul dès qu'une téléphonie est reliée au CRM. Rien à saisir ici.",
    },
  },

  /* ── Catalogue ──────────────────────────────────────────────────────────── */
  {
    base: "crm",
    slug: "produits",
    doctype: "CRM Product",
    champDesactivation: "disabled",
    libelle: "Produits",
    libelleSingulier: "produit",
    nouveauLibelle: "Nouveau produit",
    description: "Ce que vous vendez, et à quel prix, pour chiffrer une affaire.",
    pole: "catalogue",
    icone: Package,
    soumettable: false,
    champTitre: "product_name",
    triDefaut: "modified",
    colonnes: [
      { nom: "product_code", libelle: "Référence", type: "texte" },
      { nom: "product_name", libelle: "Produit", type: "texte" },
      {
        nom: "standard_rate",
        libelle: "Prix de vente",
        type: "montant",
        alignement: "right",
      },
      { nom: "disabled", libelle: "Désactivé", type: "booleen" },
    ],
    // ⚠️  `product_code` nomme le document (`autoname: field:product_code`) :
    //     obligatoire ici, comme la raison sociale d'une entreprise.
    champs: [
      { nom: "product_code", libelle: "Référence", type: "texte", requis: true },
      { nom: "product_name", libelle: "Nom du produit", type: "texte" },
      { nom: "standard_rate", libelle: "Prix de vente", type: "montant" },
    ],
    champsOptionnels: [{ nom: "description", libelle: "Description", type: "zone" }],
    vide: {
      titre: "Aucun produit",
      description:
        "Le catalogue sert à chiffrer une affaire sans retaper les prix. Ajoutez ce que vous vendez le plus souvent.",
    },
  },
];
