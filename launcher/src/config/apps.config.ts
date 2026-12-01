import type { LucideIcon } from "lucide-react";
import {
  IconeAutopilot,
  IconeConversation,
  IconeCrm,
  IconeDiscussions,
  IconeErp,
  IconeGrowth,
  IconeMail,
  IconeMarketSeek,
  IconeProjets,
  IconeRh,
  IconeSessions,
} from "@/components/icones-logiciels";
import type { PlanType } from "@/lib/auth/provisioning-service";
import { planMeets } from "@/config/plans";

/**
 * Les icônes des logiciels, dessinées pour eux (21/10/2026) : les clés gardent
 * les anciens noms lucide, que `icon` de chaque logiciel désigne.
 */
export const APP_ICONS = {
  Users: IconeCrm,
  Boxes: IconeErp,
  UserCheck: IconeRh,
  ReceiptText: IconeErp,
  Mails: IconeMail,
  Bot: IconeConversation,
  Mic: IconeSessions,
  Calendar: IconeProjets,
  Zap: IconeAutopilot,
  SearchCheck: IconeMarketSeek,
  TrendingUp: IconeGrowth,
  MessagesSquare: IconeDiscussions,
} satisfies Record<string, LucideIcon>;

export type AppIconName = keyof typeof APP_ICONS;

export type AppStatus = "active" | "coming_soon";

export type AppCategory = "business_app" | "ai_tool";

export interface LauncherApp {
  id: string;
  name: string;
  description: string;
  href: string;
  icon: AppIconName;
  status: AppStatus;
  version: string;
  /**
   * Couleur de la tuile — un APLAT depuis le 21/10/2026 (les dégradés à trois
   * teintes faisaient « page générée ») ; le nom du champ est resté.
   */
  accentGradient: string;
  category: AppCategory;
  requiredPlan: PlanType;
}

export const apps: LauncherApp[] = [
  // ── 1. LOGICIELS DE GESTION & MÉTIER ────────────────────
  {
    id: "mail",
    name: "NØDE Mail",
    // ⚠️  L'ancienne description promettait « Gmail, Outlook, WhatsApp &
    //     Formulaires avec réponses IA ». Trois de ces quatre promesses sont
    //     fausses : Microsoft a retiré l'authentification par mot de passe sur
    //     IMAP et n'est pas raccordable, WhatsApp et les formulaires n'existent
    //     nulle part, et le module ne contient aucune réponse générée. Le nom
    //     perd aussi son « IA », pour la même raison.
    description:
      "Vos boîtes professionnelles, rattachées à vos clients et à vos documents.",
    href: "/mail",
    icon: "Mails",
    // ── Repassé en « active » le 02/09/2026 ────────────────────────────────
    //
    // Le motif de la mise en attente était « maquette : aucune route d'API ».
    // Il ne tient plus : six routes servent l'écran (réglages des boîtes,
    // envoi, pièces jointes, échanges d'un document), la déclaration d'une
    // boîte teste réellement les connexions IMAP et SMTP chez l'hébergeur du
    // client, et un envoi n'est annoncé « parti » qu'après relecture de la file
    // d'expédition de Frappe.
    //
    // ⚠️  CE QUI RESTE NON VÉRIFIÉ, et qui ne peut l'être sans une vraie boîte :
    //     qu'une relève IMAP fasse effectivement entrer des messages, et qu'un
    //     envoi atteigne une boîte de réception. Le premier raccordement réel
    //     sera l'épreuve. En attendant, l'écran affiche un état vide honnête —
    //     « aucune boîte raccordée » — et non des données inventées.
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#d9483f]",
    category: "business_app",
    requiredPlan: "starter",
  },
  {
    id: "crm",
    name: "CRM",
    description: "Pistes, contacts, affaires et suivi commercial.",
    href: "/crm",
    icon: "Users",
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#2c6bd1]",
    category: "business_app",
    requiredPlan: "freemium",
  },
  {
    id: "erp",
    name: "ERP",
    description: "Production, comptabilité-finance et logistique-stock.",
    // `/erp` : NOS écrans, dans le launcher — plus l'espace de travail Frappe.
    //
    // L'étape précédente (`/app/erp`) assemblait un espace ERPNext en trois
    // pôles. Il fonctionnait, mais restait le Desk : formulaires à 210 champs,
    // libellés anglais, montants en roupies tant qu'on n'y touchait pas.
    //
    // Ces écrans interrogent la MÊME base par l'API REST — mêmes documents,
    // mêmes contrôles, mêmes permissions — avec deux à cinq champs à saisir au
    // lieu de deux cents. L'espace `/app/erp` reste en place : la fiche d'un
    // document y renvoie pour l'impression et les cas rares.
    href: "/erp",
    icon: "Boxes",
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#d97a12]",
    category: "business_app",
    requiredPlan: "starter",
  },
  {
    // `rh` et non `hr` : c'est l'identifiant utilisé PARTOUT ailleurs — clé de
    // `FEATURE_BY_APP_ID`, `app_key` du catalogue de rôles, et valeur stockée
    // dans `tenant_modules`. La carte était la seule à dire `hr`.
    //
    // Sans conséquence aujourd'hui — la barre latérale et le hub filtrent sur
    // `requiredPlan`, jamais sur l'identifiant — mais le premier filtre qui
    // croiserait la carte et les modules du tenant aurait fait disparaître le RH
    // sans que rien ne l'explique.
    id: "rh",
    name: "RH",
    // « Paie » retirée : la fonction porte un avertissement réglementaire non
    // refermable (bulletin sans barèmes URSSAF, sans PAS, sans DSN). L'annoncer
    // ici revenait à vendre ce que le produit lui-même déconseille.
    description: "Gestion des RH : Employés, Congés, Notes de frais et Présences.",
    // `/rh` : NOS écrans, comme pour l'ERP. L'espace HRMS `/app/hr` reste en
    // place, mais un client n'a plus à y aller — 122 champs sur une fiche
    // salarié, en anglais, ce n'est pas ce qu'on lui vend.
    href: "/rh",
    icon: "UserCheck",
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#7a52cc]",
    category: "business_app",
    requiredPlan: "starter",
  },
  {
    id: "gantt",
    name: "Gantt (Planning Projets)",
    description: "Planification visuelle des tâches, jalons et dépendances (Frappe Gantt).",
    // `/gantt` : NOS écrans. Le planning est la page d'accueil du module —
    // c'est une vue, pas une liste, et c'est ce qu'on vient y chercher.
    href: "/gantt",
    icon: "Calendar",
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#16896a]",
    category: "business_app",
    requiredPlan: "starter",
  },

  // ── 2. OUTILS & AGENTS IA (MICRO-APPS & AUTOMATISATION) ───────────────────
  {
    id: "conversation",
    name: "Conversation IA",
    description: "Assistant LLM interactif, réflexion autonome et analyse de documents.",
    href: "/conversation",
    icon: "Bot",
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#4f46b8]",
    category: "ai_tool",
    requiredPlan: "freemium",
  },
  {
    id: "sessions",
    name: "Sessions IA",
    description: "Enregistrement audio & analyse IA de réunions, entretiens et audits.",
    href: "/sessions",
    icon: "Mic",
    // ── Repassé en « active » le 02/09/2026 ────────────────────────────────
    //
    // Le motif de la mise en attente visait l'ANCIEN montage : un conteneur
    // `sessions-api` séparé, vivant mais sans route Caddy, donc injoignable.
    // Ce montage n'existe plus — le module a été reconstruit DANS le launcher :
    // sept routes d'API, cinq écrans, enregistrement, transcription et analyse
    // par l'API Voxtral, consentement bloquant, et compte-rendu vérifiable.
    //
    // Il consomme des crédits réels et en a déjà débité : le laisser marqué
    // « bientôt » revenait à masquer un module que le client paie et utilise.
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#c9532a]",
    category: "ai_tool",
    requiredPlan: "starter",
  },
  {
    id: "autopilot",
    name: "NØDE Autopilot",
    description: "Automatisation planifiée : actualités, rapports, alertes et processus.",
    href: "/autopilot",
    icon: "Zap",
    // Longtemps « coming_soon » : l'écran n'était qu'une maquette à contenu en
    // dur, sans une seule route d'API. Déclaré actif, le module était proposé à
    // l'achat sous « Forfait supérieur » — un client aurait payé pour du vide.
    //
    // Passé « active » le 4 septembre 2026, sur un essai réel et non sur une
    // relecture : automatisation posée chez un vrai client, occurrence
    // matérialisée, exécutée par le worker avec la clé de son créateur, e-mail
    // parti, exécution « succes » en 616 ms, 1 crédit débité sous la référence
    // d'idempotence, replanification au lendemain 08:00 heure de Paris.
    // C'est cet essai qui a révélé le défaut réparé par la migration 038.
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#b8860b]",
    category: "ai_tool",
    requiredPlan: "pro_business",
  },
  {
    id: "marketseek",
    name: "NØDE MarketSeek",
    description: "Études de marché multi-sources approfondies générées en 1 heure.",
    href: "/marketseek",
    icon: "SearchCheck",
    // Passé « active » le 6 septembre 2026, sur une étude réelle et non sur
    // une relecture : étude lancée sur le tenant de recette, plan de recherche,
    // six sections documentées sur des pages lues (24 sources), synthèse,
    // rejeu automatique d'une étape en échec par l'ordonnanceur, étude
    // terminée en une dizaine de minutes. Avant cela : une maquette à contenu
    // en dur, sans aucune route d'API — vendue sous « Forfait supérieur ».
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#0e7490]",
    category: "ai_tool",
    requiredPlan: "pro_business",
  },
  {
    id: "growth",
    name: "NØDE Growth Engine",
    description: "Moteur d'automatisation pour vos stratégies marketing et commerciales.",
    href: "/growth",
    icon: "TrendingUp",
    // Passé « active » le 6 septembre 2026, SUR DÉCISION DU CLIENT après la
    // construction du module (séquences : audiences CRM/ERP, messages, règles
    // d'arrêt, désinscription signée, passe toutes les dix minutes). Vérifié :
    // types, tests, migration 047, passe, mise en pause hors forfait, chaîne de
    // désinscription. NON vérifié en recette : l'envoi réel — la machine de
    // recette n'a aucune boîte raccordée. Avant cela : une maquette à contenu
    // en dur, sans aucune route d'API.
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#2f7d4f]",
    category: "ai_tool",
    requiredPlan: "pro_business",
  },
  {
    id: "discussions",
    name: "NØDE Discussions",
    description: "Discutez entre collègues, par projet, avec les personnes que vous choisissez.",
    href: "/discussions",
    icon: "MessagesSquare",
    // « active » depuis le 23/10/2026, sur sa décision (« ouvre Discussions à
    // tous »), avec l'écran simplifié : un nom, un projet, des personnes.
    status: "active",
    version: "v1.0",
    accentGradient: "bg-[#3a6ea5]",
    category: "business_app",
    requiredPlan: "starter",
  },
];

export function getApp(id: string): LauncherApp | undefined {
  return apps.find((app) => app.id === id);
}

export function isAppAllowedForPlan(appPlan: PlanType, userPlan: PlanType): boolean {
  // Une seule hiérarchie, celle de `config/plans.ts` : une copie ici aurait
  // oublié Essentiel et l'état « sans forfait » (16/10/2026).
  return planMeets(userPlan, appPlan);
}
