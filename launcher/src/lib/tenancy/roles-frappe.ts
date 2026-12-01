/**
 * Les rôles Frappe d'une personne, depuis les rôles choisis logiciel par
 * logiciel.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE EXISTE (13/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Quatre chemins écrivent les rôles d'une personne chez Frappe : la création
 * d'un espace, le changement de forfait, l'invitation acceptée, et l'écran
 * Équipe. Les deux premiers ajoutaient les rôles IMPLIQUÉS ; les deux autres
 * envoyaient les rôles choisis, tels quels.
 *
 * Mesuré sur un vrai Frappe, pour un membre que son Dirigeant nomme
 * « Responsable » des quatre logiciels depuis l'écran Équipe — donc promu :
 *
 *     créer un client            REFUSÉ   (il le pouvait la veille)
 *     lire une tâche             REFUSÉ   (son planning : « introuvable »)
 *     lire un entrepôt           REFUSÉ
 *     créer un mouvement de stock REFUSÉ
 *
 * Il perdait des droits en étant promu. Un seul calcul, ici, pour les quatre.
 *
 * PUR : ni base, ni réseau — pour être essayé tel quel.
 */

/**
 * Rôles Frappe qu'un rôle en implique d'autres.
 *
 * ── Le défaut que cette table corrige ───────────────────────────────────────
 *
 * Dans ERPNext, un rôle « Manager » n'est PAS un sur-ensemble du rôle « User »
 * correspondant : il ajoute des droits d'administration, mais n'accorde pas
 * forcément la lecture des documents.
 *
 * Mesuré sur un site réel : seul **Projects User** figure dans les permissions
 * de lecture du doctype `Task`. Un Dirigeant, qui reçoit `Projects Manager`,
 * obtenait donc `has_permission("Task", "read") = False` — et son planning
 * Gantt affichait « Page task introuvable ». Ses employés, eux, y accédaient.
 * Le patron était le seul à ne pas voir son propre planning.
 *
 * Vérifier cette table avant d'ajouter un rôle « Manager » à un bundle : la
 * même surprise attend probablement d'autres modules.
 */
export const ROLES_IMPLIQUES: Record<string, string[]> = {
  // Le planning Gantt lit `Task` et `Project` : seul `Projects User` y donne accès.
  "Projects Manager": ["Projects User"],

  // ── L'ERP promet « ventes, achats, stock, comptabilité et production » ────
  //
  // `Accounts Manager` seul ne permet pas d'exploiter cette promesse. Mesuré
  // sur les DocPerm d'un site réel :
  //
  //   Item          → Accounts User / Item Manager / Purchase User /
  //                   Sales User / Stock User / Manufacturing User
  //   Stock Entry   → Stock User / Manufacturing User
  //   Purchase Order→ Purchase User / Stock User
  //   Delivery Note → Sales User / Stock User / Accounts User
  //   Warehouse     → Accounts User / Sales User / Stock User / Purchase User
  //   BOM, Work Order → Manufacturing User
  //
  // Constat : un Dirigeant avait `Item` en lecture INTERDITE. Sans les articles,
  // il ne peut ni facturer, ni acheter, ni tenir un stock — c'est-à-dire rien
  // de ce que la carte ERP lui a vendu.
  // ── Les DEUX rôles « Master Manager », ajoutés le 06/08/2026 ─────────────
  //
  // Relevé des DocPerm, colonnes `create` et `delete` :
  //
  //   Customer  → créer : Sales Master Manager, Sales User
  //               SUPPRIMER : Sales Master Manager, et lui seul
  //   Supplier  → créer ET supprimer : Purchase Master Manager, et lui seul
  //
  // Conséquences mesurées sur un Dirigeant avant correction : impossible de
  // supprimer un client créé par erreur, et impossible de créer le moindre
  // FOURNISSEUR — donc d'enregistrer une facture d'achat ou une réception,
  // alors que la carte ERP vend « achats » et « logistique ».
  //
  // Ces deux rôles ne donnent QUE la gestion des fiches tiers. Ils n'ouvrent ni
  // la comptabilité ni le stock, déjà couverts au-dessus.
  "Accounts Manager": [
    "Accounts User", "Stock User", "Purchase User",
    "Sales User", "Manufacturing User", "Item Manager",
    "Sales Master Manager", "Purchase Master Manager",
    // Les contrôles qualité de l'atelier (16/10/2026) : voir plus bas.
    "Quality Manager",
  ],

  // Même logique pour les deux autres modules vendus.
  "Sales Manager": ["Sales User"],
  "HR Manager": ["HR User"],

  // ── L'atelier (13/10/2026) ───────────────────────────────────────────────
  //
  // `Manufacturing User` ouvre les ordres de fabrication, les fiches de
  // travail, les nomenclatures, les postes et les gammes, et les mouvements de
  // stock. Mesuré : il ne lit NI le stock (`Bin`) — la fiche d'un ordre ne peut
  // donc pas dire ce qui manque de matière —, ni les clients.
  //
  // Une personne n'a qu'UN rôle par logiciel : sans cette ligne, il faudrait
  // choisir entre tenir le stock et fabriquer. Dans un atelier de dix
  // personnes, ce sont les mêmes.
  //
  // ── Le contrôle qualité (GPAO, 16/10/2026) ───────────────────────────────
  //
  // Mesuré : `Quality Inspection` n'est ouvert qu'à `Quality Manager` — ni
  // `Manufacturing User`, ni `System Manager`. Sans lui, le bouton « Contrôle
  // qualité » d'une fiche de travail était refusé à TOUT le monde, Dirigeant
  // compris. C'est l'opérateur qui contrôle ses pièces : le rôle d'atelier
  // l'emporte.
  //
  // ── Les lots (GPAO, 16/10/2026) ──────────────────────────────────────────
  //
  // Mesuré : déclarer une pièce SUIVIE PAR LOT crée son lot, et `Batch` ne
  // s'écrit qu'avec `Item Manager`. Sans lui, l'opérateur qui avait fait ses
  // pièces voyait sa déclaration refusée (« Votre rôle ne permet pas cette
  // action »), sans comprendre pourquoi. `Item Manager` ouvre aussi la fiche
  // des articles — ce qu'un chef d'atelier tient de toute façon.
  "Manufacturing User": ["Stock User", "Quality Manager", "Item Manager"],
};


/** Développe un ensemble de rôles avec ceux qu'ils impliquent. */
export function avecRolesImpliques(roles: readonly string[]): string[] {
  const complet = new Set(roles);
  for (const r of roles) {
    for (const implique of ROLES_IMPLIQUES[r] ?? []) complet.add(implique);
  }
  return [...complet];
}

/**
 * Les rôles à poser chez Frappe pour une personne.
 *
 * `rolesParLogiciel` : ce que porte `user_app_roles` — un rôle par logiciel.
 * Un Dirigeant reçoit en plus « System Manager ».
 *
 * ⚠️  Frappe REMPLACE la table des rôles à chaque écriture : ce que rend cette
 *     fonction est l'ensemble complet, jamais un ajout.
 */
export function rolesFrappeDe(rolesParLogiciel: readonly string[], role: "manager" | "employee"): string[] {
  // Pas de dédoublonnage ici : `avecRolesImpliques` rend un ensemble.
  const choisis = rolesParLogiciel.filter(Boolean);
  if (role === "manager") choisis.push("System Manager");
  return avecRolesImpliques(choisis);
}

/**
 * Ce qu'un rôle de l'ERP laisse FAIRE, dit sous le choix de l'écran Équipe.
 *
 * Seulement là où le libellé ne suffit pas : « Atelier & stock » ne dit pas
 * qu'on n'y fait ni devis ni facture.
 */
export const PORTEE_DES_ROLES_ERP: Record<string, string> = {
  "Manufacturing User":
    "Lance et suit les fabrications, pointe et contrôle les fiches de travail, tient le stock et les articles. Ni devis, ni factures.",
};
