import {
  BookOpen,
  BrainCircuit,
  Briefcase,
  Factory,
  GanttChart,
  Handshake,
  LayoutGrid,
  LockKeyhole,
  Mail,
  MessageSquareText,
  Mic,
  Receipt,
  ScanSearch,
  SearchCheck,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  Users,
  MessagesSquare,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { planAllows, type PlanId } from "@/config/plans";
import { PRISE_EN_MAIN_COURSE } from "./logiciel-prise-en-main";
import { CRM_COURSE } from "./crm-course";
import { ERP_COURSE } from "./erp-course";
import { ATELIER_COURSE } from "./atelier-course";
import { RH_COURSE } from "./rh-course";
import { GANTT_COURSE } from "./gantt-course";
import { SESSIONS_COURSE } from "./sessions-course";
import { MAIL_COURSE } from "./mail-course";
import { AUTOPILOT_COURSE } from "./autopilot-course";
import { POINTAGE_COURSE } from "./pointage-course";
import { DISCUSSIONS_COURSE } from "./discussions-course";
import { MARKETSEEK_COURSE } from "./marketseek-course";
import { GROWTH_COURSE } from "./growth-course";
import { CONVERSATION_COURSE } from "./conversation-course";
import { IA_COMPRENDRE } from "./ia-comprendre";
import { IA_MISTRAL } from "./ia-mistral";
import { IA_DEMANDER } from "./ia-demander";
import { IA_DONNEES } from "./ia-donnees";
import { IA_VERIFIER } from "./ia-verifier";
import { IA_METIERS } from "./ia-metiers";
import { IA_AUTOMATISER } from "./ia-automatiser";
import { stepCount, type Course } from "./types";

export * from "./types";

/**
 * Catalogue des formations.
 *
 * ── Deux parcours, deux natures ─────────────────────────────────────────────
 *
 *   • « logiciel » : se servir des outils que le client paie — un cours par
 *     logiciel, plus la prise en main du socle ;
 *   • « ia »       : de la théorie à la pratique, dans l'ordre où on l'apprend —
 *     comprendre, connaître le fournisseur, demander, protéger, vérifier,
 *     appliquer à son métier, automatiser.
 *
 * ── Ce qui a changé le 6 septembre 2026 ─────────────────────────────────────
 *
 * Les dix modules d'origine — des composants React de 500 à 1 100 lignes,
 * 7 000 lignes en tout, à quinze écrans chacun — ont été retirés. Leur
 * contenu utile est repris dans sept cours écrits dans le modèle de données :
 * un seul lecteur, une seule mise en page, un seul filtrage par forfait. Ce
 * qui n'y est pas repris (frameworks de vente, méthodes de gestion de projet)
 * n'était pas de la formation à l'IA ni au logiciel.
 *
 * ⚠️  L'ORDRE DES TABLEAUX EST L'ORDRE PÉDAGOGIQUE. Le catalogue l'affiche tel
 *     quel ; les prérequis (`prerequisiteIds`) le rappellent sans bloquer.
 */

/**
 * L'icône de chaque cours, pour le catalogue.
 *
 * ⚠️  ICI, ET NON DANS LE COURS. Une icône Lucide est une FONCTION : posée dans
 *     `Course`, elle traverse la frontière serveur → client dès que la page
 *     passe le cours au lecteur, et React refuse de la sérialiser. L'écran des
 *     formations tombait alors en « Functions cannot be passed directly to
 *     Client Components » — constaté en production le 7 septembre 2026, la page
 *     était inutilisable.
 *
 *     Le contenu d'un cours reste donc de la donnée ; l'apparence vit ici, à
 *     côté de l'ordre pédagogique. Un cours sans entrée est refusé par les tests.
 */
const ICONES: Record<string, LucideIcon> = {
  "logiciel-prise-en-main": LayoutGrid,
  "logiciel-crm": Handshake,
  "logiciel-erp": Receipt,
  "logiciel-atelier": Factory,
  "logiciel-rh": Users,
  "logiciel-gantt": GanttChart,
  "logiciel-sessions": Mic,
  "logiciel-mail": Mail,
  "logiciel-autopilot": Zap,
  "logiciel-pointage": Timer,
  "logiciel-marketseek": SearchCheck,
  "logiciel-growth": Send,
  "logiciel-conversation": Sparkles,
  "logiciel-discussions": MessagesSquare,
  "ia-comprendre": BrainCircuit,
  "ia-mistral": ShieldCheck,
  "ia-demander": MessageSquareText,
  "ia-donnees": LockKeyhole,
  "ia-verifier": ScanSearch,
  "ia-metiers": Briefcase,
  "ia-automatiser": Workflow,
};

export interface CourseEntry {
  id: string;
  title: string;
  outcome: string;
  level: Course["level"];
  duration: string;
  requiredFeature: Course["requiredFeature"];
  audience: Course["audience"];
  track: Course["track"];
  /** Lue dans `ICONES` : jamais portée par le cours lui-même. */
  icone: LucideIcon;
  course: Course;
}

const entree = (course: Course): CourseEntry => ({
  id: course.id,
  title: course.title,
  outcome: course.outcome,
  level: course.level,
  duration: course.duration,
  requiredFeature: course.requiredFeature,
  audience: course.audience,
  track: course.track,
  icone: ICONES[course.id] ?? BookOpen,
  course,
});

export const PARCOURS_LOGICIELS: Course[] = [
  PRISE_EN_MAIN_COURSE,
  CRM_COURSE,
  ERP_COURSE,
  ATELIER_COURSE,
  RH_COURSE,
  GANTT_COURSE,
  SESSIONS_COURSE,
  MAIL_COURSE,
  AUTOPILOT_COURSE,
  POINTAGE_COURSE,
  MARKETSEEK_COURSE,
  GROWTH_COURSE,
  CONVERSATION_COURSE,
  DISCUSSIONS_COURSE,
];

export const PARCOURS_IA: Course[] = [
  IA_COMPRENDRE,
  IA_MISTRAL,
  IA_DEMANDER,
  IA_DONNEES,
  IA_VERIFIER,
  IA_METIERS,
  IA_AUTOMATISER,
];

export const ALL_COURSES: CourseEntry[] = [...PARCOURS_LOGICIELS, ...PARCOURS_IA].map(entree);

/**
 * Cours réellement accessibles à cette personne.
 *
 * Le catalogue est CONSTRUIT à partir du forfait et du rôle : un cours écarté
 * n'est pas grisé, il n'est pas envoyé.
 */
export function coursesFor(params: { plan: PlanId; isManager: boolean }): CourseEntry[] {
  return ALL_COURSES.filter((entry) => {
    if (!planAllows(params.plan, entry.requiredFeature)) return false;
    if (entry.audience === "manager" && !params.isManager) return false;
    return true;
  });
}

/** Un cours par identifiant, seulement s'il est accessible. */
export function courseFor(id: string, params: { plan: PlanId; isManager: boolean }): CourseEntry | null {
  return coursesFor(params).find((c) => c.id === id) ?? null;
}

/** Cours écartés, avec la raison — affichés pour que le client SACHE ce qu'il n'a pas. */
export interface LockedCourse {
  entry: CourseEntry;
  reason: "plan" | "role";
}

export function lockedCoursesFor(params: { plan: PlanId; isManager: boolean }): LockedCourse[] {
  const locked: LockedCourse[] = [];
  for (const entry of ALL_COURSES) {
    if (!planAllows(params.plan, entry.requiredFeature)) locked.push({ entry, reason: "plan" });
    else if (entry.audience === "manager" && !params.isManager) locked.push({ entry, reason: "role" });
  }
  return locked;
}

/** Minutes annoncées d'un cours (« 40 min » → 40). */
export function minutes(entry: Pick<CourseEntry, "duration">): number {
  const m = entry.duration.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

/** Nombre total d'étapes d'un cours, pour les jauges du catalogue. */
export function etapes(entry: CourseEntry): number {
  return stepCount(entry.course);
}
