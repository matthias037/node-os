import { planAllows, type PlanId, type FeatureId } from "@/config/plans";

/**
 * Quelles applications Frappe installer sur le site d'un client.
 *
 * ── Le gaspillage que ce module supprime ────────────────────────────────────
 *
 * Le créateur de sites installait `erpnext,crm` sur TOUS les sites, quel que
 * soit le forfait. Or le Freemium ne comprend que la Conversation IA et le CRM :
 * ERPNext y était installé pour n'être jamais utilisé.
 *
 * Mesuré sur l'instance :
 *
 *   site avec CRM seul       15 Mo
 *   site avec CRM + ERPNext  48 Mo
 *
 * Soit le TRIPLE de disque par client Freemium — ceux qui, par construction,
 * sont les plus nombreux et ne rapportent rien. ERPNext représente en outre
 * l'essentiel des ~40 s de provisionnement : un prospect attendait trois fois
 * plus longtemps pour recevoir un logiciel auquel il n'a pas droit.
 *
 * ── Ce qui rend le report possible ──────────────────────────────────────────
 *
 * `bench install-app erpnext` fonctionne sur un site DÉJÀ créé. Rien n'oblige
 * donc à tout installer d'emblée : le jour où le client passe au Starter, on
 * installe ce que son nouveau forfait ouvre.
 */

/**
 * Applications de base, sur tous les sites.
 *
 * Le CRM est inclus dès le Freemium : aucun client n'existe sans lui.
 *
 * ⚠️  `nodeos_sso` N'EST PAS UNE FONCTIONNALITÉ DE FORFAIT — c'est la pièce qui
 *     permet d'ouvrir une session Frappe pour une identité déjà vérifiée, donc
 *     la connexion par compte Google ou Microsoft. Elle doit être sur TOUS les
 *     sites, y compris Freemium.
 *
 *     Elle manquait ici. Le créateur de sites la prévoyait pourtant dans son
 *     `SITE_APPS` par défaut — mais ce défaut ne sert QUE si l'appelant ne
 *     précise rien, et le launcher envoie toujours cette liste-ci. Tout site
 *     créé après l'ajout de `appsForPlan` s'est donc retrouvé sans le module :
 *     le bouton Google menait au consentement, puis à un échec de session.
 *     Constaté le 7 septembre 2026 sur un compte créé le jour même.
 */
const BASE_APPS = ["crm", "nodeos_sso"] as const;

/**
 * Fonctionnalités de forfait qui exigent ERPNext.
 *
 * `erp` est évident. `gantt` l'est moins : le planning de projets s'appuie sur
 * le doctype `Task`, qui appartient au module Projets d'ERPNext — l'activer
 * sans ERPNext donnerait un écran vide.
 *
 * `rh` en fait aussi partie : HRMS se greffe sur ERPNext et ne peut pas
 * s'installer seul. Mais il ne SUFFIT pas d'ERPNext — voir ci-dessous.
 */
const FEATURES_REQUIRING_ERPNEXT = ["erp", "gantt", "rh"] as const;

/**
 * Applications supplémentaires exigées par certaines fonctionnalités.
 *
 * ── Pourquoi une table séparée ──────────────────────────────────────────────
 *
 * `rh` figurait dans `FEATURES_REQUIRING_ERPNEXT`, ce qui installait bien
 * ERPNext — mais ERPNext ne contient PAS les ressources humaines. Employés,
 * congés, paie, notes de frais et présences appartiennent à HRMS, une
 * application distincte. Un client Starter recevait donc le rôle « HR Manager »
 * et un module Ressources humaines introuvable : la fonctionnalité était vendue
 * sans exister.
 *
 * Cette table dit quelle APPLICATION chaque fonctionnalité réclame, là où la
 * précédente ne disait que « il faut ERPNext ».
 */
const APP_BY_FEATURE = {
  rh: "hrms",
} as const satisfies Partial<Record<FeatureId, string>>;

/**
 * Applications que ce forfait justifie.
 *
 * ⚠️  L'ORDRE COMPTE, et il est contraignant :
 *
 *     1. `erpnext` en premier — HRMS s'y greffe et référence ses doctypes
 *        (Company, Department, Holiday List). L'installer avant échouerait ;
 *     2. `hrms` ensuite, pour la même raison ;
 *     3. `crm` en dernier : il porte une intégration optionnelle vers ERPNext
 *        (`crm.integrations.erpnext`), et l'installer après garantit que ses
 *        champs personnalisés trouvent les doctypes attendus.
 *
 *     `nodeos_sso` n'a ni doctype ni dépendance : sa place dans l'ordre est
 *     indifférente. Il ferme la liste, comme dans `SITE_APPS` du compose.
 */
export function appsForPlan(plan: PlanId): string[] {
  const needsErpnext = FEATURES_REQUIRING_ERPNEXT.some((feature) =>
    planAllows(plan, feature),
  );

  if (!needsErpnext) return [...BASE_APPS];

  const extras = (Object.keys(APP_BY_FEATURE) as Array<keyof typeof APP_BY_FEATURE>)
    .filter((feature) => planAllows(plan, feature))
    .map((feature) => APP_BY_FEATURE[feature]);

  return ["erpnext", ...extras, ...BASE_APPS];
}

/** Ce forfait donne-t-il accès à ERPNext ? */
export function planIncludesErpnext(plan: PlanId): boolean {
  return FEATURES_REQUIRING_ERPNEXT.some((feature) => planAllows(plan, feature));
}

/**
 * Applications à AJOUTER en passant d'un forfait à un autre.
 *
 * Vide sur une rétrogradation : on ne désinstalle jamais. Retirer ERPNext d'un
 * site détruirait les écritures comptables du client, alors qu'un forfait
 * inférieur doit seulement lui en fermer l'accès — ce que font déjà les rôles.
 */
export function appsToAddOnUpgrade(from: PlanId, to: PlanId): string[] {
  const before = new Set(appsForPlan(from));
  return appsForPlan(to).filter((app) => !before.has(app));
}
