import { planAllows, type FeatureId, type PlanId } from "@/config/plans";

/**
 * Quels modules Frappe/ERPNext un client a-t-il le droit de VOIR.
 *
 * ── Le problème que ce fichier résout ───────────────────────────────────────
 *
 * ERPNext expose 36 modules. Un client venu ouvrir ses ressources humaines
 * recevait dans sa barre latérale : Comptabilité, Achat, Vente, Stock, Actifs,
 * Production, Qualité, Projets, Assistance, Site Web, Paie, Outils, Paramètres
 * ERPNext, Intégrations, Personnalisations avancées…
 *
 * Verdict de Matthias, et il est juste : « je ne comprends rien du tout à la
 * page ». On vend « Gestion complète des RH » à une PME, elle atterrit sur un
 * tableau de bord d'ERP industriel. C'est ce qui fait la différence entre un
 * produit et un ERPNext repeint.
 *
 * ── Le mécanisme retenu : celui de Frappe ───────────────────────────────────
 *
 * `frappe/desk/desktop.py` filtre la barre latérale ainsi :
 *
 *     blocked_modules = frappe.get_cached_doc("User", user).get_blocked_modules()
 *     filters = {"module": ["not in", blocked_modules], …}
 *
 * `block_modules` est une table enfant du doctype `User`. C'est donc un
 * mécanisme NATIF, par utilisateur, et réversible : une montée de forfait
 * débloque, une rétrogradation rebloque, sans rien détruire.
 *
 * ⚠️  Il n'affecte QUE l'affichage. Les permissions réelles restent portées par
 *     les rôles — masquer n'est pas protéger, et ce fichier ne prétend pas
 *     l'être. Le verrou d'accès reste `requireFeature()` côté API et les rôles
 *     côté Frappe.
 *
 * ⚠️  Le rôle `Workspace Manager` CONTOURNE ce filtre (`if has_access: filters = []`).
 *     Vérifié : nos utilisateurs ne l'ont pas. Ne jamais l'accorder.
 */

/**
 * Modules à garder VISIBLES, par fonctionnalité de forfait.
 *
 * Tout module absent de cette table est masqué. C'est délibérément une liste
 * blanche : ERPNext en ajoute à chaque version, et un nouveau module doit
 * rester invisible tant que personne ne l'a rattaché à une fonctionnalité
 * vendue. L'inverse — une liste noire — laisserait passer les nouveautés.
 */
const MODULES_PAR_FONCTIONNALITE: Partial<Record<FeatureId, string[]>> = {
  // Le CRM de NØDE OS est l'app `crm` (Frappe CRM), pas le module `CRM`
  // d'ERPNext qui est un doublon plus ancien et bien plus austère.
  crm: ["FCRM"],

  // ── UN seul espace ERP, le nôtre ──────────────────────────────────────────
  //
  // ERPNext livre SIX espaces distincts — Accounting, Selling, Buying, Stock,
  // Manufacturing, Assets — chacun chargé de graphiques vides, de liens de
  // paramétrage et de tutoriels anglais. Une PME n'y trouve pas son chemin.
  //
  // `build_erp_workspace()` (provisionneur) en assemble UN, structuré en trois
  // pôles : Comptabilité & Finance, Logistique & Stock, Production. Il vit dans
  // le module `Setup`, qui n'a pas d'espace concurrent — d'où sa présence ici
  // et l'absence des six autres, désormais masqués.
  //
  // ⚠️  Masquer ces modules ne retire AUCUN droit : les raccourcis de notre
  //     espace pointent vers les mêmes doctypes, et les permissions restent
  //     portées par les rôles.
  erp: ["Setup"],

  // Employés, congés, paie, notes de frais, présences.
  rh: ["HR", "Payroll"],

  // Le planning Gantt s'appuie sur le module Projets.
  gantt: ["Projects"],
};

/**
 * Modules toujours masqués, quel que soit le forfait.
 *
 * Rouages internes de Frappe (Core, Desk, Workflow, Personnalisations…) et
 * modules ERPNext hors périmètre commercial. Les lister explicitement plutôt
 * que de les déduire rend l'intention lisible : ce ne sont pas des oublis.
 */
const TOUJOURS_MASQUES = [
  // Rouages de Frappe : un client n'a rien à y faire, et s'y perdre lui donne
  // le sentiment d'un outil d'administrateur plutôt que d'un logiciel métier.
  "Core", "Desk", "Custom", "Workflow", "Automation", "Integrations",
  "Printing", "Email", "Contacts", "Geo", "Social", "Website",
  // ERPNext hors périmètre vendu.
  // `Setup` a été RETIRÉ de cette liste : il porte notre espace ERP.
  "CRM", "EDI", "Portal", "Support", "Regional", "Telephony",
  "Utilities", "Maintenance", "Communication", "Subcontracting",
  "Bulk Transaction", "Quality Management", "ERPNext Integrations",
  "Lead Syncing",
  // Les six espaces bruts d'ERPNext, remplacés par notre espace « ERP ».
  "Accounts", "Selling", "Buying", "Stock", "Manufacturing", "Assets",
];

/** Tous les modules connus, visibles ou non. */
function tousLesModules(): string[] {
  const vus = new Set<string>(TOUJOURS_MASQUES);
  for (const liste of Object.values(MODULES_PAR_FONCTIONNALITE)) {
    for (const m of liste) vus.add(m);
  }
  return [...vus];
}

/**
 * Modules à BLOQUER pour ce forfait.
 *
 * Rend la liste destinée au champ `block_modules` du User Frappe.
 */
export function modulesBloquesPour(plan: PlanId): string[] {
  const autorises = new Set<string>();
  for (const [feature, modules] of Object.entries(MODULES_PAR_FONCTIONNALITE)) {
    if (planAllows(plan, feature as FeatureId)) {
      for (const m of modules) autorises.add(m);
    }
  }
  return tousLesModules().filter((m) => !autorises.has(m)).sort();
}

/** Modules VISIBLES pour ce forfait — utile aux vérifications et aux tests. */
export function modulesVisiblesPour(plan: PlanId): string[] {
  const autorises = new Set<string>();
  for (const [feature, modules] of Object.entries(MODULES_PAR_FONCTIONNALITE)) {
    if (planAllows(plan, feature as FeatureId)) {
      for (const m of modules) autorises.add(m);
    }
  }
  return [...autorises].sort();
}
