import {
  Archive,
  BadgeEuro,
  Banknote,
  Bot,
  CheckCheck,
  Clock,
  CopyCheck,
  DatabaseBackup,
  Download,
  FileCheck,
  FileUp,
  Gauge,
  Globe,
  HardDriveDownload,
  Inbox,
  KeyRound,
  Landmark,
  LayoutGrid,
  LockOpen,
  Mail,
  MapPin,
  MessageSquareText,
  MessagesSquare,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  UserCheck,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  IconeAutopilot,
  IconeConversation,
  IconeCrm,
  IconeDiscussions,
  IconeErp,
  IconeGrowth,
  IconeMail,
  IconeMarketSeek,
  IconePointage,
  IconeProjets,
  IconeRh,
  IconeSessions,
} from "@/components/icones-logiciels";
import {
  BadgeCheck,
  BellRing,
  Calculator,
  CalendarOff,
  CalendarRange,
  CircleStop,
  Clock3,
  CornerDownRight,
  Cog,
  Eye,
  Factory,
  FileDown,
  FileSpreadsheet,
  FileText,
  Flag,
  FolderKanban,
  History,
  IdCard,
  Kanban,
  Layers,
  Link2,
  ListChecks,
  ListFilter,
  MailX,
  Map as IconeCarte,
  Moon,
  Network,
  Package,
  Paperclip,
  PenLine,
  Percent,
  Quote,
  Receipt,
  Repeat,
  ScanBarcode,
  ScanLine,
  Search,
  SlidersHorizontal,
  Smartphone,
  Truck,
  Wallet,
} from "lucide-react";
import { apps } from "@/config/apps.config";
import type { CleIcone } from "@/config/pages-logiciels";
import { appDe } from "@/config/vitrine";

/**
 * L'identité visuelle de chaque logiciel, sur les pages publiques.
 *
 * ── Une seule source pour la couleur ────────────────────────────────────────
 *
 * Le dégradé d'une tuile est LU dans `config/apps.config` : c'est celui que le
 * client retrouvera sur l'accueil de son espace. Une vitrine qui colorerait le
 * CRM en bleu quand le produit le colore en vert ferait douter, au premier
 * écran, que c'est bien le même logiciel.
 *
 * Ce module n'a pas de directive `"use client"` : il est importé aussi bien par
 * les pages (serveur) que par l'en-tête et le bureau (client). Il ne contient
 * que des icônes et des chaînes.
 */
export const ICONES_LOGICIELS: Record<string, LucideIcon> = {
  crm: IconeCrm,
  erp: IconeErp,
  rh: IconeRh,
  projets: IconeProjets,
  mail: IconeMail,
  conversation: IconeConversation,
  sessions: IconeSessions,
  autopilot: IconeAutopilot,
  marketseek: IconeMarketSeek,
  growth: IconeGrowth,
  pointage: IconePointage,
  discussions: IconeDiscussions,
};

export { appDe };

/**
 * Le dégradé de la tuile, tel que le produit l'affiche.
 *
 * Le pointage n'est pas une application du catalogue — c'est une borne, ouverte
 * avec les ressources humaines — et n'a donc pas de couleur là-bas. Il reçoit
 * la seule teinte neutre de la page.
 */
export function degradeDe(idLogiciel: string): string {
  const app = apps.find((a) => a.id === appDe(idLogiciel));
  return app?.accentGradient ?? "bg-[#475467]";
}

// ── Les icônes des listes de la page d'accueil (16/10/2026) ─────────────────
//
// La refonte « plus visuelle et symétrique » met chaque entrée en tuile, avec
// son icône. Elles sont trouvées par le TITRE de l'entrée et non par sa place :
// réordonner une liste de `config/vitrine` ne doit pas donner à « Hébergé en
// France » l'icône d'une clé. Un test vérifie que chaque titre trouve la sienne
// — une entrée ajoutée sans icône s'arrête là, au lieu de recevoir l'étoile
// par défaut sans que personne le voie.

export type TableIcones = ReadonlyArray<readonly [RegExp, LucideIcon]>;

/** L'icône par défaut, quand aucun motif ne reconnaît le titre. */
export const ICONE_PAR_DEFAUT: LucideIcon = Sparkles;

export function iconeDe(titre: string, table: TableIcones): LucideIcon {
  return table.find(([motif]) => motif.test(titre))?.[1] ?? ICONE_PAR_DEFAUT;
}

/**
 * Les trois raisons, par leur ANCRE (`PILIERS[].ancre`), avec la teinte d'un
 * logiciel qui les porte : l'assistant, la facturation, la gestion de projet.
 */
export const VISUELS_PILIERS: Record<string, { Icone: LucideIcon; teinte: string }> = {
  "#ia": { Icone: Bot, teinte: degradeDe("conversation") },
  "#installation": { Icone: BadgeEuro, teinte: degradeDe("erp") },
  "#preuves": { Icone: ShieldCheck, teinte: degradeDe("projets") },
};

/** Huit teintes du produit, pour les grilles de tuiles : jamais deux voisines pareilles. */
export const TEINTES: readonly string[] = ["crm", "erp", "rh", "projets", "conversation", "mail", "growth", "marketseek"].map(degradeDe);

/** ⚠️  L'ordre compte : le premier motif reconnu gagne (« envoyée deux fois » avant « envoyée »). */
export const ICONES_FACTURE: TableIcones = [
  [/deux fois/i, CopyCheck],
  [/fournisseurs/i, Inbox],
  [/encaissement/i, Banknote],
  [/envoy/i, Send],
];

export const ICONES_IA: TableIcones = [
  [/chaque logiciel/i, Bot],
  [/en français/i, MessageSquareText],
  [/propose/i, CheckCheck],
  [/atelier/i, Wrench],
  [/heure fixe/i, Clock],
  [/comptes rendus/i, FileCheck],
  [/fichier/i, FileUp],
  [/recherche web/i, Globe],
];

export const ICONES_PREUVES: TableIcones = [
  [/France/, MapPin],
  [/accède/, KeyRound],
  [/vôtres/, HardDriveDownload],
  [/administration/, Landmark],
];

export const ICONES_REVERSIBILITE: TableIcones = [
  [/sauvegarde/i, DatabaseBackup],
  [/sortent/i, Download],
  [/libre/i, LockOpen],
  [/efface/i, Archive],
];

export const ICONES_CONTROLES: TableIcones = [
  [/conversations/i, MessagesSquare],
  [/crédits/i, Gauge],
  [/boîte/i, Mail],
  [/écran/i, LayoutGrid],
];

/**
 * Les icônes des tuiles de fonctions, sur les pages de chaque logiciel
 * (16/10/2026). `Record<CleIcone, …>` : une clé de `config/pages-logiciels`
 * sans icône ici ne compile pas.
 */
export const ICONES_FONCTIONS: Record<CleIcone, LucideIcon> = {
  tableau: Kanban,
  carte: IconeCarte,
  registre: Landmark,
  marche: Flag,
  relance: BellRing,
  fiche: IdCard,
  mail: Mail,
  import: FileSpreadsheet,
  recherche: Search,
  assistant: Bot,
  devis: FileText,
  facture: Receipt,
  tva: Percent,
  fec: FileDown,
  stock: Package,
  usine: Factory,
  planning: CalendarRange,
  besoins: Calculator,
  lot: ScanBarcode,
  qualite: BadgeCheck,
  "sous-traitance": Truck,
  document: Layers,
  metier: Cog,
  salarie: Users,
  conge: CalendarOff,
  presence: UserCheck,
  frais: Wallet,
  organisation: Network,
  projet: FolderKanban,
  temps: Timer,
  jalon: Flag,
  boite: Inbox,
  tri: ListFilter,
  horloge: Clock3,
  "piece-jointe": Paperclip,
  signature: PenLine,
  cle: KeyRound,
  web: Globe,
  niveaux: SlidersHorizontal,
  partage: Link2,
  effacement: History,
  micro: Mic,
  consentement: ShieldCheck,
  citation: Quote,
  suite: CornerDownRight,
  pdf: FileDown,
  alerte: BellRing,
  repetition: Repeat,
  envoi: Send,
  apercu: Eye,
  source: ListChecks,
  synthese: FileText,
  audience: Users,
  arret: CircleStop,
  desinscription: MailX,
  badge: ScanLine,
  machine: Cog,
  nuit: Moon,
  telephone: Smartphone,
  groupe: Users,
};
