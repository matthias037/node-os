import { CheckSquare, Clock, FolderKanban, Settings2, Tags } from "lucide-react";
import type { ChampErp, CreationRapideErp, RessourceErp } from "@/config/erp";

/**
 * Registre des écrans Projets (Gantt).
 *
 * ── Ce qui distingue ce module des deux autres ──────────────────────────────
 *
 * L'ERP et le RH se consultent en listes. Un planning, non : sa valeur est
 * d'être VU sur un axe de temps — c'est là qu'on repère un chevauchement, un
 * retard, un trou. Les listes restent (elles servent à saisir), mais l'écran
 * d'accueil du module est le diagramme.
 *
 * ── Chiffres relevés le 06/08/2026 ──────────────────────────────────────────
 *
 * Project expose 57 champs, Task 48, Timesheet 37. Comme ailleurs, la plupart
 * sont remplis par ERPNext. On ne demande que le nécessaire.
 */

export const POLES_GANTT = {
  planning: { libelle: "Planning", icone: FolderKanban },
  suivi: { libelle: "Suivi du temps", icone: Clock },
  // Ce qu'on règle une fois et qu'on rouvre rarement : rangé en bas du menu,
  // pour que le travail de tous les jours vienne en premier (18/10/2026).
  reglages: { libelle: "Réglages", icone: Settings2 },
} as const;

export type PoleGanttId = keyof typeof POLES_GANTT;

/**
 * Un projet se crée depuis la tâche qui le cherche, un type d'activité depuis
 * la ligne de temps — en tapant leur nom. Vérifié par bench le 16/09/2026.
 */
export const creerProjet: CreationRapideErp = {
  champNom: "project_name",
  construire: (texte) => ({ project_name: texte, status: "Open" }),
};
const creerTypeActivite: CreationRapideErp = { champNom: "activity_type" };
const creerTache: CreationRapideErp = {
  champNom: "subject",
  construire: (texte) => ({ subject: texte, status: "Open" }),
};

const projet: ChampErp = {
  nom: "project",
  libelle: "Projet",
  type: "lien",
  lien: "Project",
  creationRapide: creerProjet,
};

const ETATS_PROJET = [
  { valeur: "Open", libelle: "En cours" },
  { valeur: "On hold", libelle: "En attente" },
  { valeur: "Completed", libelle: "Terminé" },
  { valeur: "Cancelled", libelle: "Annulé" },
];

const ETATS_TACHE = [
  { valeur: "Open", libelle: "À faire" },
  { valeur: "Working", libelle: "En cours" },
  { valeur: "Pending Review", libelle: "À relire" },
  { valeur: "Completed", libelle: "Terminée" },
  { valeur: "Cancelled", libelle: "Annulée" },
];

export const RESSOURCES_GANTT: RessourceErp[] = [
  {
    base: "gantt",
    slug: "projets",
    doctype: "Project",
    libelle: "Projets",
    libelleSingulier: "projet",
    nouveauLibelle: "Nouveau projet",
    description: "Vos chantiers et missions, leur avancement et leurs échéances.",
    pole: "planning",
    icone: FolderKanban,
    soumettable: false,
    champTitre: "project_name",
    triDefaut: "modified",
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "tous", libelle: "Tous" },
        { cle: "en_cours", libelle: "En cours", valeurs: ["Open"] },
        { cle: "en_attente", libelle: "En attente", valeurs: ["On hold"] },
        { cle: "termines", libelle: "Terminés", valeurs: ["Completed"] },
      ],
    },
    kanban: {
      champ: "status",
      colonnes: ETATS_PROJET.filter((e) => e.valeur !== "Cancelled"),
      titre: "project_name",
      sousTitre: "customer",
      echeance: "expected_end_date",
    },
    colonnes: [
      { nom: "project_name", libelle: "Projet", type: "texte" },
      { nom: "status", libelle: "État", type: "terme" },
      { nom: "expected_start_date", libelle: "Début", type: "date", secondaire: true },
      { nom: "expected_end_date", libelle: "Fin", type: "date", secondaire: true },
      { nom: "priority", libelle: "Priorité", type: "terme", secondaire: true },
      {
        nom: "percent_complete",
        libelle: "Avancement",
        type: "nombre",
        alignement: "right",
      },
    ],
    champs: [
      { nom: "project_name", libelle: "Nom du projet", type: "texte", requis: true },
      {
        nom: "status",
        libelle: "État",
        type: "liste",
        requis: true,
        defaut: "Open",
        choix: ETATS_PROJET,
      },
      { nom: "expected_start_date", libelle: "Début prévu", type: "date" },
      { nom: "expected_end_date", libelle: "Fin prévue", type: "date" },
    ],
    champsOptionnels: [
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
      {
        nom: "customer",
        libelle: "Client",
        type: "lien",
        lien: "Customer",
        creationRapide: { champNom: "customer_name", construire: (t) => ({ customer_name: t, customer_type: "Company" }) },
      },
      { nom: "notes", libelle: "Notes", type: "zone" },
    ],
    vide: {
      titre: "Aucun projet",
      description:
        "Créez un projet pour y rattacher des tâches et voir leur enchaînement sur le planning.",
    },
  },
  {
    base: "gantt",
    slug: "taches",
    doctype: "Task",
    libelle: "Tâches",
    libelleSingulier: "tâche",
    nouveauLibelle: "Nouvelle tâche",
    description: "Le détail du travail à faire, ses dates et son avancement.",
    pole: "planning",
    icone: CheckSquare,
    soumettable: false,
    champTitre: "subject",
    triDefaut: "exp_start_date",
    filtreEtat: {
      champ: "status",
      onglets: [
        { cle: "toutes", libelle: "Toutes" },
        { cle: "a_faire", libelle: "À faire", valeurs: ["Open", "Overdue"] },
        { cle: "en_cours", libelle: "En cours", valeurs: ["Working"] },
        { cle: "a_relire", libelle: "À relire", valeurs: ["Pending Review"] },
        { cle: "terminees", libelle: "Terminées", valeurs: ["Completed"] },
      ],
    },
    // Le tableau : une carte par tâche, glissée d'« À faire » à « Terminée ».
    kanban: {
      champ: "status",
      colonnes: [...ETATS_TACHE.filter((e) => e.valeur !== "Cancelled"), { valeur: "Overdue", libelle: "En retard" }],
      titre: "subject",
      sousTitre: "project",
      echeance: "exp_end_date",
    },
    colonnes: [
      { nom: "subject", libelle: "Tâche", type: "texte" },
      { nom: "project", libelle: "Projet", type: "texte", secondaire: true },
      { nom: "exp_start_date", libelle: "Début", type: "date", secondaire: true },
      { nom: "exp_end_date", libelle: "Fin", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "terme" },
      { nom: "progress", libelle: "Avancement", type: "nombre", alignement: "right" },
    ],
    champs: [
      { nom: "subject", libelle: "Intitulé", type: "texte", requis: true },
      projet,
      { nom: "exp_start_date", libelle: "Début prévu", type: "date" },
      { nom: "exp_end_date", libelle: "Fin prévue", type: "date" },
      {
        nom: "status",
        libelle: "État",
        type: "liste",
        requis: true,
        defaut: "Open",
        choix: ETATS_TACHE,
      },
    ],
    champsOptionnels: [
      {
        nom: "priority",
        libelle: "Priorité",
        type: "liste",
        defaut: "Medium",
        choix: [
          { valeur: "Low", libelle: "Basse" },
          { valeur: "Medium", libelle: "Moyenne" },
          { valeur: "High", libelle: "Haute" },
          { valeur: "Urgent", libelle: "Urgente" },
        ],
      },
      {
        nom: "parent_task",
        libelle: "Tâche parente",
        type: "lien",
        lien: "Task",
        aide: "Pour découper un gros lot en sous-tâches.",
      },
      {
        nom: "completed_on",
        libelle: "Terminée le",
        type: "date",
        aide: "Posée d'elle-même quand la tâche est terminée depuis sa fiche.",
      },
      {
        nom: "is_milestone",
        libelle: "Jalon",
        type: "case",
        aide: "Un jalon marque une échéance, il n'a pas de durée.",
      },
      { nom: "progress", libelle: "Avancement (%)", type: "nombre" },
      { nom: "description", libelle: "Description", type: "zone" },
    ],
    vide: {
      titre: "Aucune tâche",
      description:
        "Créez vos tâches avec une date de début et de fin : elles apparaîtront sur le planning.",
    },
  },
  {
    base: "gantt",
    slug: "feuilles-temps",
    doctype: "Timesheet",
    libelle: "Feuilles de temps",
    libelleSingulier: "feuille de temps",
    nouveauLibelle: "Nouvelle feuille de temps",
    description: "Le temps passé par chaque personne sur un projet ou une tâche, saisi ici ou pointé à la borne : il dit ce qu'un projet a coûté en heures, et ce qui se facture au temps passé.",
    pole: "suivi",
    icone: Clock,
    soumettable: true,
    champTitre: "employee_name",
    triDefaut: "modified",
    filtreEtat: {
      champ: "docstatus",
      onglets: [
        { cle: "toutes", libelle: "Toutes" },
        { cle: "brouillons", libelle: "Brouillons", valeurs: ["0"] },
        { cle: "validees", libelle: "Validées", valeurs: ["1"] },
      ],
    },
    colonnes: [
      { nom: "name", libelle: "N°", type: "texte" },
      { nom: "employee_name", libelle: "Salarié", type: "texte", secondaire: true },
      { nom: "start_date", libelle: "Du", type: "date", secondaire: true },
      { nom: "end_date", libelle: "Au", type: "date", secondaire: true },
      { nom: "status", libelle: "État", type: "terme" },
      { nom: "total_hours", libelle: "Heures", type: "nombre", alignement: "right" },
    ],
    champs: [
      {
        nom: "employee",
        libelle: "Salarié",
        type: "lien",
        lien: "Employee",
        aide: "Laissez vide pour une feuille non nominative.",
      },
      {
        nom: "parent_project",
        libelle: "Projet",
        type: "lien",
        lien: "Project",
        creationRapide: creerProjet,
        aide: "Le projet de la feuille ; chaque ligne peut viser une tâche.",
      },
    ],
    lignes: {
      champ: "time_logs",
      libelle: "Temps passé",
      colonnes: [
        {
          nom: "activity_type",
          libelle: "Activité",
          type: "lien",
          lien: "Activity Type",
          creationRapide: creerTypeActivite,
        },
        { nom: "project", libelle: "Projet", type: "lien", lien: "Project", creationRapide: creerProjet },
        { nom: "task", libelle: "Tâche", type: "lien", lien: "Task", creationRapide: creerTache },
        // ERPNext calcule `to_time` depuis `from_time` + heures : une seule
        // saisie de date-heure suffit.
        { nom: "from_time", libelle: "Début", type: "texte", largeur: "w-44" },
        { nom: "hours", libelle: "Heures", type: "nombre", largeur: "w-24" },
      ],
      // Des heures s'additionnent, elles ne se multiplient pas. Le total est
      // recalculé par ERPNext à l'enregistrement.
      total: null,
    },
    vide: {
      titre: "Aucune feuille de temps",
      description:
        "Enregistrez le temps passé pour suivre la charge réelle face au planning prévu.",
    },
  },
  {
    base: "gantt",
    slug: "types-activite",
    doctype: "Activity Type",
    libelle: "Types d'activité",
    libelleSingulier: "type d'activité",
    nouveauLibelle: "Nouveau type d'activité",
    description: "Les catégories du temps passé (pose, études, déplacement…), chacune avec son tarif horaire. Une feuille de temps choisit l'une d'elles ; la liste se règle une fois.",
    pole: "reglages",
    icone: Tags,
    soumettable: false,
    triDefaut: "name",
    // `lien` sur sa propre colonne : les cinq types livrés par ERPNext s'affichent en français (`nomLivre`).
    colonnes: [{ nom: "name", libelle: "Type d'activité", type: "texte", lien: "Activity Type" }],
    champs: [
      { nom: "activity_type", libelle: "Intitulé", type: "texte", requis: true },
    ],
    vide: {
      titre: "Aucun type d'activité",
      description:
        "Déclarez vos natures de travail : conception, pose, déplacement, réunion…",
    },
  },
];
