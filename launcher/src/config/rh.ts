import {
  BadgeCheck,
  Building,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Receipt,
  Users,
  Wallet,
} from "lucide-react";
import type { ChampErp, CreationRapideErp, RessourceErp } from "@/config/erp";

/**
 * Registre des écrans RH.
 *
 * ── Pourquoi il partage tout avec l'ERP, sauf ses données ───────────────────
 *
 * Mêmes types, mêmes pages génériques, mêmes composants. Seuls changent le
 * préfixe d'URL (`base: "rh"`), les doctypes interrogés et les libellés. Un
 * second jeu d'écrans aurait divergé au premier correctif — et le client aurait
 * eu deux logiciels qui se ressemblent sans se comporter pareil.
 *
 * ── Le principe d'épuration, sur les chiffres du RH ─────────────────────────
 *
 * Introspection du 06/08/2026 : Employee expose 122 champs, Salary Slip 95,
 * Expense Claim 45, Appraisal 36, Leave Application 29. Comme pour l'ERP, la
 * plupart des champs « obligatoires » sont remplis par HRMS lui-même —
 * `naming_series`, `company`, `employee_name`, les totaux calculés.
 *
 * On ne demande que ce que le logiciel ne peut pas deviner.
 *
 * ⚠️  Le RH manipule des données PERSONNELLES : date de naissance, salaire,
 *     arrêts. Ne jamais ajouter un champ « pour compléter la fiche » sans
 *     qu'un usage le réclame — chaque champ affiché est une donnée de plus
 *     exposée à qui ouvre l'écran.
 */

export const POLES_RH = {
  personnel: { libelle: "Personnel", icone: Users },
  temps: { libelle: "Temps & absences", icone: CalendarDays },
  paie: { libelle: "Paie & frais", icone: Wallet },
} as const;

export type PoleRhId = keyof typeof POLES_RH;

type RessourceRh = RessourceErp;

// ── Champs récurrents ───────────────────────────────────────────────────────

const employe: ChampErp = {
  nom: "employee",
  libelle: "Salarié",
  type: "lien",
  lien: "Employee",
  requis: true,
};

/**
 * Un service et un poste se créent depuis la fiche salarié, en tapant leur
 * nom : la société est posée par Frappe (défaut de la personne). Vérifié par
 * bench le 16/09/2026.
 */
const creerService: CreationRapideErp = {
  champNom: "department_name",
  construire: (texte) => ({ department_name: texte }),
};
const creerPoste: CreationRapideErp = { champNom: "designation_name" };

/** L'année en cours, pour les onglets et les soldes. */
const dateDemande: ChampErp = {
  nom: "posting_date",
  libelle: "Date de la demande",
  type: "date",
  requis: true,
};

export const RESSOURCES_RH: RessourceRh[] = [
  // ── Personnel ─────────────────────────────────────────────────────────────
  {
    base: "rh",
    slug: "salaries",
    doctype: "Employee",
    libelle: "Salariés",
    libelleSingulier: "salarié",
    nouveauLibelle: "Nouveau salarié",
    description: "Vos collaborateurs, leur poste et leur date d'entrée.",
    pole: "personnel",
    icone: Users,
    soumettable: false,
    champTitre: "employee_name",
    triDefaut: "modified",
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Tous" },
        { cle: "en_poste", libelle: "En poste", valeurs: ["Active"] },
        { cle: "inactifs", libelle: "Inactifs", valeurs: ["Inactive", "Suspended"] },
        { cle: "partis", libelle: "Partis", valeurs: ["Left"] },
      ],
    },
    colonnes: [
      { nom: "employee_name", libelle: "Nom", type: "texte" },
      { nom: "designation", libelle: "Poste", type: "texte", secondaire: true },
      { nom: "department", libelle: "Service", type: "texte", secondaire: true },
      { nom: "date_of_joining", libelle: "Entrée", type: "date", secondaire: true },
      { nom: "status", libelle: "Statut", type: "terme" },
    ],
    champs: [
      { nom: "first_name", libelle: "Prénom", type: "texte", requis: true },
      { nom: "last_name", libelle: "Nom", type: "texte" },
      {
        nom: "gender",
        libelle: "Genre",
        type: "lien",
        lien: "Gender",
        requis: true,
        aide: "Exigé par HRMS pour la paie et les déclarations.",
      },
      { nom: "date_of_birth", libelle: "Date de naissance", type: "date", requis: true },
      { nom: "date_of_joining", libelle: "Date d'entrée", type: "date", requis: true },
      {
        nom: "status",
        libelle: "Statut",
        type: "liste",
        requis: true,
        defaut: "Active",
        choix: [
          { valeur: "Active", libelle: "En poste" },
          { valeur: "Inactive", libelle: "Inactif" },
          { valeur: "Suspended", libelle: "Suspendu" },
          { valeur: "Left", libelle: "Parti" },
        ],
      },
    ],
    champsOptionnels: [
      { nom: "designation", libelle: "Poste", type: "lien", lien: "Designation", creationRapide: creerPoste },
      { nom: "department", libelle: "Service", type: "lien", lien: "Department", creationRapide: creerService },
      { nom: "company_email", libelle: "E-mail professionnel", type: "texte" },
      { nom: "cell_number", libelle: "Téléphone", type: "texte" },
      {
        nom: "relieving_date",
        libelle: "Date de sortie",
        type: "date",
        aide: "Exigée par HRMS dès que le statut passe à « Parti ».",
      },
    ],
    vide: {
      titre: "Aucun salarié",
      description:
        "Créez vos fiches salariés : elles conditionnent les congés, les présences et la paie.",
    },
  },
  {
    base: "rh",
    slug: "services",
    doctype: "Department",
    libelle: "Services",
    libelleSingulier: "service",
    nouveauLibelle: "Nouveau service",
    description: "L'organisation interne de votre entreprise.",
    pole: "personnel",
    icone: Building,
    soumettable: false,
    triDefaut: "name",
    colonnes: [
      { nom: "name", libelle: "Service", type: "texte" },
      { nom: "parent_department", libelle: "Rattaché à", type: "texte", secondaire: true },
      { nom: "is_group", libelle: "Regroupement", type: "booleen" },
    ],
    champs: [
      { nom: "department_name", libelle: "Nom du service", type: "texte", requis: true },
      {
        nom: "parent_department",
        libelle: "Rattaché à",
        type: "lien",
        lien: "Department",
        filtresLien: { is_group: 1 },
        aide: "Laissez vide pour un service de premier niveau.",
      },
    ],
    vide: {
      titre: "Aucun service",
      description: "Déclarez vos services pour organiser vos salariés et vos congés.",
    },
  },
  {
    base: "rh",
    slug: "postes",
    doctype: "Designation",
    libelle: "Postes",
    libelleSingulier: "poste",
    nouveauLibelle: "Nouveau poste",
    description: "Les intitulés de poste de votre entreprise.",
    pole: "personnel",
    icone: BadgeCheck,
    soumettable: false,
    triDefaut: "name",
    colonnes: [{ nom: "name", libelle: "Poste", type: "texte" }],
    champs: [
      { nom: "designation_name", libelle: "Intitulé du poste", type: "texte", requis: true },
    ],
    vide: {
      titre: "Aucun poste",
      description: "Créez vos intitulés de poste pour les affecter à vos salariés.",
    },
  },

  // ── Temps & absences ──────────────────────────────────────────────────────
  {
    base: "rh",
    slug: "conges",
    doctype: "Leave Application",
    libelle: "Congés",
    libelleSingulier: "demande de congé",
    nouveauLibelle: "Nouvelle demande de congé",
    description: "Les demandes d'absence de vos salariés et leur validation.",
    pole: "temps",
    icone: CalendarRange,
    soumettable: true,
    champTitre: "employee_name",
    triDefaut: "from_date",
    // ⚠️  « Open » est l'état d'une demande PAS ENCORE STATUÉE : c'est la file
    //     du Dirigeant. Approuvée ou refusée, elle est validée dans la foulée.
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Toutes" },
        { cle: "a_valider", libelle: "À statuer", valeurs: ["Open"] },
        { cle: "approuvees", libelle: "Approuvées", valeurs: ["Approved"] },
        { cle: "refusees", libelle: "Refusées", valeurs: ["Rejected"] },
      ],
    },
    colonnes: [
      { nom: "employee_name", libelle: "Salarié", type: "texte" },
      { nom: "leave_type", libelle: "Type", type: "terme", secondaire: true },
      { nom: "from_date", libelle: "Du", type: "date" },
      { nom: "to_date", libelle: "Au", type: "date" },
      { nom: "status", libelle: "État", type: "terme" },
      { nom: "total_leave_days", libelle: "Jours", type: "nombre", alignement: "right" },
    ],
    champs: [
      employe,
      {
        nom: "leave_type",
        libelle: "Type de congé",
        type: "lien",
        lien: "Leave Type",
        requis: true,
      },
      { nom: "from_date", libelle: "Du", type: "date", requis: true },
      { nom: "to_date", libelle: "Au", type: "date", requis: true },
      dateDemande,
    ],
    champsOptionnels: [
      { nom: "half_day", libelle: "Demi-journée", type: "case", aide: "Une seule demi-journée, sur le premier jour." },
      { nom: "description", libelle: "Motif", type: "zone" },
    ],
    vide: {
      titre: "Aucune demande de congé",
      description:
        "Les demandes apparaîtront ici. Un solde doit d'abord être attribué au salarié.",
    },
  },
  {
    base: "rh",
    slug: "attributions-conges",
    doctype: "Leave Allocation",
    libelle: "Soldes de congés",
    libelleSingulier: "attribution de congés",
    nouveauLibelle: "Nouvelle attribution",
    description: "Les droits à congés attribués à chaque salarié.",
    pole: "temps",
    icone: CalendarCheck,
    soumettable: true,
    champTitre: "employee_name",
    triDefaut: "from_date",
    colonnes: [
      { nom: "employee_name", libelle: "Salarié", type: "texte" },
      { nom: "leave_type", libelle: "Type", type: "terme", secondaire: true },
      { nom: "from_date", libelle: "Du", type: "date", secondaire: true },
      { nom: "to_date", libelle: "Au", type: "date", secondaire: true },
      { nom: "docstatus", libelle: "État", type: "etat" },
      {
        nom: "total_leaves_allocated",
        libelle: "Jours",
        type: "nombre",
        alignement: "right",
      },
    ],
    champs: [
      employe,
      {
        nom: "leave_type",
        libelle: "Type de congé",
        type: "lien",
        lien: "Leave Type",
        requis: true,
      },
      { nom: "from_date", libelle: "Du", type: "date", requis: true },
      { nom: "to_date", libelle: "Au", type: "date", requis: true },
      {
        nom: "new_leaves_allocated",
        libelle: "Jours attribués",
        type: "nombre",
        requis: true,
        aide: "Le solde de congés ouvert au salarié sur cette période.",
      },
    ],
    vide: {
      titre: "Aucun solde attribué",
      description:
        "Sans attribution, un salarié ne peut poser aucun congé : commencez par ici.",
    },
  },
  {
    base: "rh",
    slug: "presences",
    doctype: "Attendance",
    libelle: "Présences",
    libelleSingulier: "présence",
    nouveauLibelle: "Nouvelle présence",
    description: "Le pointage quotidien de vos salariés.",
    pole: "temps",
    icone: CalendarDays,
    soumettable: true,
    champTitre: "employee_name",
    triDefaut: "attendance_date",
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "toutes", libelle: "Toutes" },
        { cle: "presents", libelle: "Présents", valeurs: ["Present", "Work From Home", "Half Day"] },
        { cle: "absents", libelle: "Absents", valeurs: ["Absent"] },
        { cle: "conges", libelle: "En congé", valeurs: ["On Leave"] },
      ],
    },
    colonnes: [
      { nom: "employee_name", libelle: "Salarié", type: "texte" },
      { nom: "attendance_date", libelle: "Date", type: "date" },
      { nom: "status", libelle: "Statut", type: "terme" },
      { nom: "working_hours", libelle: "Heures", type: "nombre", alignement: "right" },
    ],
    champs: [
      employe,
      { nom: "attendance_date", libelle: "Date", type: "date", requis: true },
      {
        nom: "status",
        libelle: "Statut",
        type: "liste",
        requis: true,
        defaut: "Present",
        choix: [
          { valeur: "Present", libelle: "Présent" },
          { valeur: "Absent", libelle: "Absent" },
          { valeur: "On Leave", libelle: "En congé" },
          { valeur: "Half Day", libelle: "Demi-journée" },
          { valeur: "Work From Home", libelle: "Télétravail" },
        ],
      },
    ],
    champsOptionnels: [
      { nom: "working_hours", libelle: "Heures travaillées", type: "nombre" },
    ],
    vide: {
      titre: "Aucune présence enregistrée",
      description:
        "Enregistrez les présences pour alimenter la paie et suivre l'absentéisme.",
    },
  },
  {
    base: "rh",
    slug: "jours-feries",
    doctype: "Holiday List",
    libelle: "Jours fériés",
    libelleSingulier: "calendrier de jours fériés",
    nouveauLibelle: "Nouveau calendrier",
    description: "Les calendriers de fermeture appliqués aux congés.",
    pole: "temps",
    icone: CalendarDays,
    soumettable: false,
    triDefaut: "modified",
    colonnes: [
      { nom: "name", libelle: "Calendrier", type: "texte" },
      { nom: "from_date", libelle: "Du", type: "date", secondaire: true },
      { nom: "to_date", libelle: "Au", type: "date", secondaire: true },
      { nom: "total_holidays", libelle: "Jours", type: "nombre", alignement: "right" },
    ],
    champs: [
      {
        nom: "holiday_list_name",
        libelle: "Nom du calendrier",
        type: "texte",
        requis: true,
        aide: "Par exemple « Jours fériés 2026 ».",
      },
      { nom: "from_date", libelle: "Du", type: "date", requis: true },
      { nom: "to_date", libelle: "Au", type: "date", requis: true },
    ],
    vide: {
      titre: "Aucun calendrier",
      description:
        "Déclarez vos jours fériés : ils sont déduits automatiquement des congés posés.",
    },
  },

  // ── Paie & frais ──────────────────────────────────────────────────────────
  {
    base: "rh",
    slug: "bulletins-paie",
    doctype: "Salary Slip",
    libelle: "Bulletins de paie",
    libelleSingulier: "bulletin de paie",
    nouveauLibelle: "Nouveau bulletin",
    description: "Les bulletins émis, leur période et leur net à payer.",
    pole: "paie",
    icone: Wallet,
    soumettable: true,
    champTitre: "employee_name",
    triDefaut: "posting_date",
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "employee_name", libelle: "Salarié", type: "texte" },
      { nom: "start_date", libelle: "Du", type: "date", secondaire: true },
      { nom: "end_date", libelle: "Au", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "terme" },
      { nom: "net_pay", libelle: "Net à payer", type: "montant", alignement: "right" },
    ],
    champs: [
      employe,
      { nom: "start_date", libelle: "Début de période", type: "date", requis: true },
      { nom: "end_date", libelle: "Fin de période", type: "date", requis: true },
      dateDemande,
    ],
    // ── Ce que ce module N'EST PAS ────────────────────────────────────────
    //
    // `Salary Slip` est le bulletin générique d'ERPNext. Il calcule un net à
    // payer à partir d'une structure de salaire, et il l'imprime. C'est tout
    // ce qu'il fait — et c'est très loin d'un bulletin de paie français :
    //
    //   • aucune des rubriques du bulletin clarifié (arrêté du 23/12/2021) ;
    //   • aucun barème URSSAF, aucune tranche, aucun plafond de sécurité
    //     sociale, aucune réduction générale ;
    //   • aucune DSN ne peut en être tirée ;
    //   • le prélèvement à la source n'est pas géré.
    //
    // Le danger n'est pas qu'il manque des fonctions : c'est que le document
    // PRODUIT RESSEMBLE à un bulletin. Un dirigeant qui l'imprime et le remet
    // à son salarié croit avoir rempli son obligation, et c'est LUI que
    // l'administration sanctionnera, pas nous.
    //
    // On ne retire donc pas l'écran en silence — il sert à consulter ce qui
    // existe déjà — mais aucun de ses écrans ne s'affiche sans cette réserve.
    conformite: {
      niveau: "avertissement",
      titre: "Ces bulletins ne sont pas conformes à la paie française",
      message:
        "Le calcul n'applique ni les barèmes URSSAF, ni le prélèvement à la source, et ne suit pas le modèle du bulletin clarifié. Aucune DSN ne peut en être produite. N'utilisez pas ces documents comme bulletins de paie officiels : confiez la paie à votre expert-comptable ou à un logiciel agréé.",
      reference:
        "Bulletin clarifié : arrêté du 23 décembre 2021. DSN : article L. 133-5-3 du code de la sécurité sociale.",
    },
    vide: {
      titre: "Aucun bulletin de paie",
      description:
        "Une structure de salaire doit être affectée au salarié avant d'émettre un bulletin.",
    },
  },
  {
    base: "rh",
    slug: "notes-frais",
    doctype: "Expense Claim",
    libelle: "Notes de frais",
    libelleSingulier: "note de frais",
    nouveauLibelle: "Nouvelle note de frais",
    description: "Les dépenses avancées par vos salariés et leur remboursement.",
    pole: "paie",
    icone: Receipt,
    soumettable: true,
    champTitre: "employee_name",
    triDefaut: "posting_date",
    // L'état d'approbation, pas le docstatus : « Draft » est la file à statuer.
    filtreEtat: {
      champ: "approval_status",
      onglets: [
        { cle: "toutes", libelle: "Toutes" },
        { cle: "a_valider", libelle: "À statuer", valeurs: ["Draft"] },
        { cle: "approuvees", libelle: "Approuvées", valeurs: ["Approved"] },
        { cle: "refusees", libelle: "Refusées", valeurs: ["Rejected"] },
      ],
    },
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "employee_name", libelle: "Salarié", type: "texte" },
      { nom: "posting_date", libelle: "Date", type: "date", secondaire: true },
      { nom: "approval_status", libelle: "État", type: "terme" },
      { nom: "status", libelle: "Remboursement", type: "terme", secondaire: true },
      {
        nom: "total_claimed_amount",
        libelle: "Montant",
        type: "montant",
        alignement: "right",
      },
    ],
    champs: [employe, dateDemande],
    lignes: {
      champ: "expenses",
      libelle: "Dépenses",
      colonnes: [
        {
          nom: "expense_type",
          libelle: "Nature",
          type: "lien",
          lien: "Expense Claim Type",
        },
        { nom: "expense_date", libelle: "Date", type: "texte", largeur: "w-36" },
        { nom: "description", libelle: "Détail", type: "texte" },
        { nom: "amount", libelle: "Montant", type: "montant", largeur: "w-32" },
      ],
      // Une note de frais s'additionne, elle ne se multiplie pas : pas de
      // quantité × prix. Le total est calculé par HRMS à l'enregistrement.
      total: null,
    },
    vide: {
      titre: "Aucune note de frais",
      description:
        "Enregistrez les dépenses avancées par vos salariés pour préparer leur remboursement.",
    },
  },
];

export function ressourcesDuPoleRh(pole: string): RessourceRh[] {
  return RESSOURCES_RH.filter((r) => r.pole === pole);
}
