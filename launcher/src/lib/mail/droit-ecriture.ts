import "server-only";

import {
  callMethodOnTarget,
  createDocOnTarget,
  getDocOnTarget,
  listDocsOnTarget,
  setFrappeUserRoles,
} from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Les permissions Frappe dont la messagerie a besoin — et celles qu'elle doit
 * FERMER.
 *
 * ── Le défaut que ce fichier a d'abord fermé (21/09/2026) ──────────────────
 *
 * Frappe livre `Communication` avec, pour System Manager, la LECTURE au niveau 0
 * et l'écriture au seul niveau 2. Aucun rôle ne pouvait donc sauvegarder ni
 * étiqueter un message : les boutons « Corbeille » et « Indésirables »
 * répondaient 403 depuis le premier jour, et l'écran présentait ces refus comme
 * des messages hors de ses boîtes. LIRE marchait, donc rien ne se voyait.
 *
 * ── Ce que l'audit du 23/09/2026 a corrigé dans la correction ──────────────
 *
 * 1. Le droit d'écriture avait été accordé à SYSTEM MANAGER. Or ce rôle est
 *    celui du Dirigeant : il pouvait dès lors modifier n'importe quel message
 *    au niveau 0 — objet, contenu, expéditeur, boîte de rattachement — boîtes
 *    personnelles des salariés comprises, depuis son navigateur. Un rôle DÉDIÉ
 *    au compte de service reçoit désormais ce droit, et celui de System Manager
 *    est remis à ce qu'il était.
 *
 * 2. ⚠️  Chaque étiquette posée par `add_tags` crée chez Frappe un `Tag Link`
 *    dont le titre est L'OBJET DU MESSAGE — et `Tag Link` est livré lisible
 *    par le rôle « All ». N'importe quel salarié du site, sans aucune boîte,
 *    pouvait lister par `/api/resource/Tag Link` l'objet de chaque message
 *    classé, boîte personnelle du Dirigeant comprise. Vérifié sur l'instance :
 *    442 lignes, lues par un compte non-administrateur. La règle « All » est
 *    retirée du doctype ; seul System Manager les lit encore — et lui lit déjà
 *    les messages eux-mêmes.
 *
 * ── Comment ─────────────────────────────────────────────────────────────────
 *
 * Par les méthodes de l'écran « Gestionnaire de permissions » de Frappe
 * (`permission_manager.add / update / remove`). Frappe copie alors les
 * permissions du doctype dans `Custom DocPerm` et ne lit plus que cette copie ;
 * c'est son fonctionnement normal, et il survit aux mises à jour. ⚠️  `update`
 * sur un rôle SANS ligne ne fait RIEN et ne lève rien : pour un rôle nouveau,
 * `add` d'abord. Chaque étape est RELUE après écriture — c'est le seul moyen de
 * savoir qu'elle a eu lieu.
 *
 * Tout est idempotent, vérifié à chaque appel tant que le site n'a pas été
 * constaté conforme, puis mémorisé pour le processus.
 */

/** Le rôle qui porte l'écriture sur les messages. ASCII : il devient un nom de document. */
export const ROLE_MESSAGERIE = "NodeOS Mail Service";
/** Le compte de service de chaque site — `SERVICE_USER_EMAIL` du provisionneur. */
const COMPTE_DE_SERVICE = "nodeos-service@nodeos.local";

const PERMISSIONS = "frappe.core.page.permission_manager.permission_manager";

/** Les sites où tout a été constaté conforme. Une permission posée ne se retire pas seule. */
const constate = new Set<string>();

interface LignePerm {
  role: string;
  permlevel: number;
  if_owner: 0 | 1;
  read: 0 | 1;
  write: 0 | 1;
}

/** Les règles PERSONNALISÉES d'un doctype. Vide = Frappe lit encore les règles standard. */
async function reglesDe(
  target: FrappeTarget,
  doctype: string,
): Promise<LignePerm[]> {
  return listDocsOnTarget<LignePerm>(target, "Custom DocPerm", {
    fields: ["role", "permlevel", "if_owner", "read", "write"],
    filters: [["parent", "=", doctype]],
    limit: 100,
  });
}

const ligne = (regles: LignePerm[], role: string) =>
  regles.find(
    (r) => r.role === role && r.permlevel === 0 && r.if_owner === 0,
  ) ?? null;

async function regler(
  target: FrappeTarget,
  doctype: string,
  role: string,
  ptype: "read" | "write" | "print" | "email",
  value: 0 | 1,
): Promise<void> {
  await callMethodOnTarget(target, `${PERMISSIONS}.update`, {
    doctype,
    role,
    permlevel: 0,
    ptype,
    value,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. L'écriture sur les messages, par un rôle dédié
// ─────────────────────────────────────────────────────────────────────────────

async function assurerRole(target: FrappeTarget): Promise<void> {
  const existants = await listDocsOnTarget<{ name: string }>(target, "Role", {
    fields: ["name"],
    filters: [["name", "=", ROLE_MESSAGERIE]],
    limit: 1,
  });
  if (existants.length === 0) {
    await createDocOnTarget(target, "Role", {
      role_name: ROLE_MESSAGERIE,
      desk_access: 1,
    });
  }

  const utilisateur = await getDocOnTarget<{ roles?: { role: string }[] }>(
    target,
    "User",
    COMPTE_DE_SERVICE,
  );
  const roles = (utilisateur?.roles ?? []).map((r) => r.role);
  if (!roles.includes(ROLE_MESSAGERIE)) {
    // `setFrappeUserRoles` REMPLACE la table : on rend les rôles existants avec
    // le nouveau, sinon le compte de service perdrait tout ce que le
    // provisionneur lui a donné.
    await setFrappeUserRoles(target, COMPTE_DE_SERVICE, [
      ...roles,
      ROLE_MESSAGERIE,
    ]);
  }
}

async function assurerEcriture(target: FrappeTarget): Promise<boolean> {
  let regles = await reglesDe(target, "Communication");

  if (!ligne(regles, ROLE_MESSAGERIE)) {
    await callMethodOnTarget(target, `${PERMISSIONS}.add`, {
      parent: "Communication",
      role: ROLE_MESSAGERIE,
      permlevel: 0,
    });
    regles = await reglesDe(target, "Communication");
  }
  if (ligne(regles, ROLE_MESSAGERIE)?.write !== 1) {
    await regler(target, "Communication", ROLE_MESSAGERIE, "write", 1);
  }

  // Le droit accordé à System Manager entre le 21 et le 23/09 est REPRIS : au
  // niveau 0, Frappe ne lui donne que la lecture, et c'est ce qu'on rétablit.
  if (ligne(regles, "System Manager")?.write === 1) {
    await regler(target, "Communication", "System Manager", "write", 0);
  }

  regles = await reglesDe(target, "Communication");
  const dedie = ligne(regles, ROLE_MESSAGERIE);
  const sm = ligne(regles, "System Manager");
  return dedie?.write === 1 && dedie.read === 1 && sm?.write !== 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Les étiquettes ne sont plus lisibles par tous
// ─────────────────────────────────────────────────────────────────────────────

async function fermerEtiquettes(target: FrappeTarget): Promise<boolean> {
  let regles = await reglesDe(target, "Tag Link");
  // Aucune règle personnalisée = les règles standard de Frappe, où « All » lit.
  // `remove` les copie d'abord toutes, puis retire celle de « All ».
  if (regles.length === 0 || ligne(regles, "All")) {
    await callMethodOnTarget(target, `${PERMISSIONS}.remove`, {
      doctype: "Tag Link",
      role: "All",
      permlevel: 0,
      if_owner: 0,
    });
    regles = await reglesDe(target, "Tag Link");
  }
  return regles.length > 0 && !regles.some((r) => r.role === "All");
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Rend `true` si ce site est conforme — en le rendant conforme s'il ne l'est pas.
 *
 * ⚠️  Un échec ne lève PAS : l'appelant poursuit, ses écritures seront refusées
 *     une à une et comptées comme telles. Mais il est JOURNALISÉ, parce que
 *     c'est exactement le défaut qui est resté invisible trois semaines.
 */
export async function assurerEcritureMessages(
  target: FrappeTarget,
): Promise<boolean> {
  const cle = target.site ?? target.baseUrl ?? "";
  if (constate.has(cle)) return true;

  try {
    await assurerRole(target);
    const ecriture = await assurerEcriture(target);
    const etiquettes = await fermerEtiquettes(target);
    if (!ecriture || !etiquettes) {
      console.error(
        `[mail] permissions : écriture ${ecriture ? "ok" : "MANQUANTE"}, étiquettes ${etiquettes ? "fermées" : "ENCORE LISIBLES"} (${cle})`,
      );
      return ecriture;
    }
    console.log(
      `[mail] permissions conformes : rôle ${ROLE_MESSAGERIE} en écriture, Tag Link fermé (${cle})`,
    );
    constate.add(cle);
    return true;
  } catch (err) {
    console.error(`[mail] permissions : impossible à régler (${cle})`, err);
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 3. Envoyer un devis : lire, imprimer, envoyer — et rien d'autre
// ─────────────────────────────────────────────────────────────────────────
//
// ── Le défaut que ceci ferme (07/10/2026) ──────────────────────────────────
//
// Tout envoi part avec le compte de service. Or Frappe exige, pour envoyer un
// document par e-mail, le droit « e-mail » SUR CE DOCUMENT (`communication/
// email.py`, première ligne de `_make`) — et pour en rendre le PDF, le droit de
// le lire ou de l'imprimer. Le compte de service a ces droits sur les factures
// (rôle « Accounts User »), PAS sur les devis : seuls « Sales User », « Sales
// Manager » et les rôles de maintenance les ont.
//
// Mesuré sur un vrai Frappe, avec les rôles exacts du serveur : envoyer une
// facture est accepté, envoyer un DEVIS lève `PermissionError`. Le bouton
// « Envoyer le devis par e-mail » ne pouvait donc aboutir pour personne — et
// aucun test ne le voyait, parce qu'aucun ne parle à un vrai Frappe.
//
// ── Pourquoi une règle, et pas le rôle « Sales User » ──────────────────────
//
// « Sales User » ouvrirait aussi la création et la modification des devis, des
// commandes et des clients, et fait partie des rôles que le CRM regarde. Le
// compte de service n'a besoin que de LIRE, IMPRIMER et ENVOYER un devis :
// c'est exactement ce que reçoit le rôle dédié, par le même mécanisme que plus
// haut. Vérifié sur un vrai Frappe : les règles d'origine du doctype sont
// copiées telles quelles, et le rôle n'obtient ni écriture, ni création.

/** Les documents que le produit propose d'envoyer et que le compte de service ne lit pas d'origine. */
export const DOCUMENTS_A_OUVRIR: readonly string[] = ["Quotation"];

const DROITS_D_ENVOI = ["read", "print", "email"] as const;

interface LigneEnvoi {
  role: string;
  permlevel: number;
  if_owner: 0 | 1;
  read: 0 | 1;
  print: 0 | 1;
  email: 0 | 1;
}

/** Les couples site + doctype constatés conformes. */
const envoiConstate = new Set<string>();

async function reglesDEnvoi(target: FrappeTarget, doctype: string): Promise<LigneEnvoi | null> {
  const regles = await listDocsOnTarget<LigneEnvoi>(target, "Custom DocPerm", {
    fields: ["role", "permlevel", "if_owner", ...DROITS_D_ENVOI],
    filters: [["parent", "=", doctype]],
    limit: 100,
  });
  return regles.find((r) => r.role === ROLE_MESSAGERIE && r.permlevel === 0 && r.if_owner === 0) ?? null;
}

/**
 * Rend `true` si le compte de service peut envoyer ce type de document — en le
 * lui permettant s'il ne le pouvait pas.
 *
 * Sans effet, et sans appel, pour un doctype qu'il sait déjà lire (les
 * factures) : poser une règle personnalisée fige les permissions d'un doctype,
 * on ne le fait que là où c'est nécessaire.
 *
 * ⚠️  Un échec ne lève PAS : l'envoi suit son cours, et c'est le refus de
 *     Frappe qui parlera. Mais il est JOURNALISÉ.
 */
export async function assurerEnvoiDesDocuments(target: FrappeTarget, doctype: string): Promise<boolean> {
  if (!DOCUMENTS_A_OUVRIR.includes(doctype)) return true;
  const cle = `${target.site ?? target.baseUrl ?? ""}|${doctype}`;
  if (envoiConstate.has(cle)) return true;

  try {
    await assurerRole(target);
    let regle = await reglesDEnvoi(target, doctype);
    if (!regle) {
      // `add` copie d'abord toutes les règles d'origine du doctype, puis ajoute
      // la nôtre — avec la lecture seule. `update` sans ligne ne ferait RIEN.
      await callMethodOnTarget(target, `${PERMISSIONS}.add`, { parent: doctype, role: ROLE_MESSAGERIE, permlevel: 0 });
      regle = await reglesDEnvoi(target, doctype);
    }
    for (const droit of DROITS_D_ENVOI) {
      if (regle?.[droit] !== 1) await regler(target, doctype, ROLE_MESSAGERIE, droit, 1);
    }
    // RELU après écriture : c'est le seul moyen de savoir que cela a eu lieu.
    regle = await reglesDEnvoi(target, doctype);
    const conforme = DROITS_D_ENVOI.every((droit) => regle?.[droit] === 1);
    if (!conforme) {
      console.error(`[mail] permissions : le compte de service ne peut toujours pas envoyer un « ${doctype} » (${cle})`);
      return false;
    }
    console.log(`[mail] permissions conformes : rôle ${ROLE_MESSAGERIE} lit, imprime et envoie « ${doctype} » (${cle})`);
    envoiConstate.add(cle);
    return true;
  } catch (err) {
    console.error(`[mail] permissions d'envoi : impossible à régler pour « ${doctype} » (${cle})`, err);
    return false;
  }
}
