import type { FeatureId } from "@/config/plans";

/**
 * Modèle de contenu des cours.
 *
 * ── Pourquoi le contenu devient une DONNÉE ──────────────────────────────────
 *
 * Les dix modules existants sont des composants React de 500 à 1 100 lignes, où
 * chaque paragraphe est écrit à la main dans du JSX — 7 000 lignes au total.
 * Cette approche a trois conséquences qu'on ne peut pas porter plus loin :
 *
 *   • ajouter les cours LOGICIELS demandés (CRM, ERP, planning) reviendrait à
 *     écrire quelques milliers de lignes de plus, à maintenir séparément ;
 *   • le filtrage par forfait serait à répéter dans chaque module, donc oublié
 *     quelque part ;
 *   • la moindre correction de mise en page se fait dix fois.
 *
 * Ici, un cours est une structure : parcours → chapitres → étapes → blocs. Un
 * lecteur unique sait rendre n'importe quel cours, et le forfait se lit à un
 * seul endroit.
 *
 * ── Ce que ce modèle N'EST PAS ──────────────────────────────────────────────
 *
 * Ce n'est pas un éditeur de cours pour le client. Le contenu reste du code,
 * relu et versionné : une plateforme qui forme au bon usage de l'IA ne peut pas
 * se permettre du contenu pédagogique modifiable sans revue.
 *
 * ── ⚠️  UN COURS NE CONTIENT QUE DE LA DONNÉE, JAMAIS UNE FONCTION ─────────
 *
 * Le lecteur est un composant CLIENT et reçoit le cours entier depuis une page
 * serveur. Une icône Lucide posée dans `Course` est une fonction : React refuse
 * de la sérialiser et la page tombe en « Functions cannot be passed directly to
 * Client Components » — vérifié en production le 7 septembre 2026, l'écran des
 * formations était inutilisable.
 *
 * Les icônes vivent donc dans le registre (`courses/index.ts`), à côté de
 * l'ordre pédagogique, et un test refuse tout cours qui n'aurait pas la sienne.
 */

// ── Blocs élémentaires ───────────────────────────────────────────────────────
//
// Chaque type existe parce qu'il se REND différemment et se lit différemment.
// On ne crée pas de bloc « générique avec une option » : c'est ce qui produit
// des pages où tout se ressemble.

export type CourseBlock =
  /** Paragraphe explicatif. Le corps du cours. */
  | { kind: "text"; content: string }
  /** Idée à retenir, mise en exergue. Une par étape au maximum. */
  | { kind: "key"; title: string; content: string }
  /** Manipulation à faire dans le logiciel, avec l'écran exact. */
  | { kind: "doIt"; title: string; steps: string[]; href?: string; hrefLabel?: string }
  /** Piège fréquent. Formulé par ce qui se passe, pas par « attention ». */
  | { kind: "pitfall"; title: string; content: string }
  /** Exemple de formulation à donner à l'IA, copiable. */
  | { kind: "prompt"; label: string; content: string }
  /** Comparaison avant/après, ou bon/mauvais. */
  | { kind: "compare"; badLabel: string; bad: string; goodLabel: string; good: string }
  /** Points à cocher : l'utilisateur vérifie qu'il a bien fait le travail. */
  | { kind: "checklist"; title: string; items: string[] }
  /**
   * Référence externe — la documentation de Mistral, un texte de loi.
   *
   * Un cours qui affirme quelque chose sur le fournisseur du modèle DOIT
   * pointer vers ce qu'il dit lui-même : la personne peut vérifier, et la
   * page reste vraie quand Mistral change ses règles — le lien, lui, suit.
   */
  | { kind: "source"; label: string; url: string; note?: string }
  /**
   * Un EXERCICE dans le vrai logiciel, vérifié dans les données.
   *
   * Demande du 19/10/2026 : « de vrais exercices ». La personne fait le geste
   * sur l'écran réel — « Montrez-moi » l'y guide, le voile et la bulle de
   * l'accompagnement —, puis « Vérifier » constate que c'est fait : la fiche
   * existe, c'est ELLE qui l'a créée, et pendant l'exercice. Une formation
   * n'est validée qu'examen réussi ET exercices faits.
   *
   * ⚠️  Jamais d'exercice qui fabrique une pièce comptable fictive : une facture
   *     validée ne se supprime plus. Un exercice de facturation porte sur une
   *     VRAIE facture, ou s'arrête au brouillon.
   */
  | {
      kind: "exercice";
      /** Stable : il est enregistré (`cours_exercices`). Ne jamais renommer. */
      id: string;
      titre: string;
      /** Ce qu'il faut faire, en une ou deux phrases. */
      consigne: string;
      /** Le pas-à-pas, avec les mots de l'écran — replié sous la consigne. */
      gestes: string[];
      /** Le guide « Montrez-moi » : une étape de l'accompagnement (`GUIDES`). */
      guide?: string;
      ecran?: { href: string; libelle: string };
      verification: VerificationExercice;
    }
  /**
   * Une question éclair, au fil de l'étape : la personne répond, la correction
   * et son explication s'affichent aussitôt. Ne compte pas dans l'examen —
   * c'est l'effort de se rappeler qui fait retenir, pas la note.
   */
  | { kind: "question"; question: string; options: string[]; reponse: number; explication: string };

/**
 * Ce qui se constate dans la base de NØDE OS, fait PAR LA PERSONNE depuis le
 * début de l'exercice (`lib/formations/exercices.ts`).
 */
export type VerificationDeBase =
  | "assistant"
  | "conversation"
  | "preferences-ia"
  | "messagerie"
  | "pointage"
  | "planning"
  | "sessions"
  | "autopilot"
  | "agenda"
  | "marketseek"
  | "growth"
  | "equipe"
  | "discussions";

export type VerificationExercice =
  /**
   * Une fiche du logiciel de gestion (un doctype), créée par la personne
   * depuis le début de l'exercice ; `filtres` en plus, à la manière de Frappe.
   */
  | { fiche: string; filtres?: unknown[]; mot: readonly [singulier: string, pluriel: string] }
  | { base: VerificationDeBase };

export interface CourseStep {
  id: string;
  title: string;
  /** Une phrase qui dit ce que la personne saura faire après cette étape. */
  objective: string;
  blocks: CourseBlock[];
}

export interface CourseChapter {
  id: string;
  title: string;
  /** Ce que le chapitre couvre, en une phrase. */
  summary: string;
  steps: CourseStep[];
}

// ── Examen ───────────────────────────────────────────────────────────────────

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  /** Index dans `options`. */
  answerIndex: number;
  /**
   * Pourquoi cette réponse, affichée APRÈS validation.
   *
   * Obligatoire : un examen qui dit seulement « faux » n'apprend rien. C'est
   * l'explication qui fait la différence entre un quiz et une évaluation.
   */
  explanation: string;
}

// ── Cours ────────────────────────────────────────────────────────────────────

export type CourseAudience = "everyone" | "manager";

export interface Course {
  id: string;
  title: string;
  /** Ce que la personne saura faire à la fin. Pas un résumé du contenu. */
  outcome: string;
  level: "Débutant" | "Intermédiaire" | "Avancé";
  /** Durée annoncée, calculée à la rédaction et non générée. */
  duration: string;

  /**
   * Fonctionnalité requise.
   *
   * C'est ce qui rend le catalogue différent selon le forfait : un cours sur la
   * facturation ERP n'a aucun sens pour un client dont le site n'a même pas
   * ERPNext installé — il apprendrait à se servir d'écrans qui répondent 404.
   */
  requiredFeature: FeatureId;

  /**
   * `manager` réserve le cours au Dirigeant.
   *
   * Utilisé pour ce qui relève du pilotage (paramétrage de la société,
   * facturation, garde-fous IA) : un commercial n'y a pas accès dans le
   * logiciel, lui montrer comment faire créerait de la frustration.
   */
  audience: CourseAudience;

  /** Ce qu'il vaut mieux avoir suivi avant. Affiché, jamais bloquant. */
  prerequisiteIds?: string[];

  /** À quoi sert ce cours : se servir de l'IA, ou se servir d'un logiciel. */
  track: "ia" | "logiciel";

  /**
   * L'écran dont le cours a besoin, sous la forme `erp/ordres-fabrication`.
   * Retiré par le métier de l'entreprise (un cabinet de conseil ne fabrique
   * pas) ou à la personne, le cours ne lui est pas proposé : ses exercices
   * seraient impossibles à faire.
   */
  ecran?: string;

  chapters: CourseChapter[];
  quiz: QuizQuestion[];
}

/** Nombre total d'étapes, pour la barre de progression. */
export function stepCount(course: Course): number {
  return course.chapters.reduce((n, c) => n + c.steps.length, 0);
}

/** Étapes à plat, dans l'ordre de lecture. */
export function flatSteps(course: Course): Array<CourseStep & { chapterTitle: string }> {
  return course.chapters.flatMap((c) =>
    c.steps.map((s) => ({ ...s, chapterTitle: c.title })),
  );
}

/** Note minimale pour valider l'examen. */
export const PASSING_SCORE = 80;

export type ExerciceDeCours = Extract<CourseBlock, { kind: "exercice" }>;

/** Les exercices d'un cours, dans l'ordre de lecture. */
export function exercicesDe(course: Course): ExerciceDeCours[] {
  return course.chapters.flatMap((c) =>
    c.steps.flatMap((s) => s.blocks.filter((b): b is ExerciceDeCours => b.kind === "exercice")),
  );
}
