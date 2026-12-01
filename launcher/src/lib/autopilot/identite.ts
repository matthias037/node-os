import "server-only";

import { withTenant, withWorker } from "@/lib/db/tenant";
import { encryptSecret, decryptSecret } from "@/lib/crypto/secret-box";
import { callMethodOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * Avec quels droits une automatisation s'exécute.
 *
 * ── Le problème, et pourquoi aucun chemin existant ne le résout ────────────
 *
 * Une tâche part à 3 h du matin : son créateur n'est pas connecté, il n'y a ni
 * cookie `sid` ni session Frappe. Or la règle est « une tâche ne doit JAMAIS
 * avoir plus de droits que son créateur ». Les trois chemins d'écriture du
 * produit échouent tous à la tenir :
 *
 *   • `frappe-writer.ts` écrit avec le COMPTE DE SERVICE, qui porte
 *     `System Manager` — bien plus que n'importe quel salarié ;
 *   • `erp/api.ts` écrit avec les droits réels de la personne, mais il est
 *     marqué « use client » : il n'existe que dans le navigateur ;
 *   • le connecteur des agents pose `X-Frappe-On-Behalf-Of` quand il n'a pas de
 *     session. ⚠️  RIEN NE LE LIT. Vérifié en production : avec la clé du compte
 *     de service, `session.user` vaut `nodeos-service@nodeos.local` ; en
 *     ajoutant l'en-tête au nom d'un salarié, la réponse est IDENTIQUE. Tout
 *     traitement de fond s'exécute donc aujourd'hui en System Manager, et le
 *     commentaire qui prétend le contraire décrit un mécanisme inerte.
 *
 * ── Ce qui marche : une clé d'API par personne ─────────────────────────────
 *
 * Lu dans `apps/frappe/frappe/auth.py` : `validate_api_key_secret` fait
 * `frappe.set_user(propriétaire de la clé)` après avoir exigé `enabled: True`.
 *
 * Deux conséquences, et ce sont elles qui décident :
 *
 *   1. la tâche hérite des rôles EXACTS du créateur — ni plus, ni moins ;
 *   2. la clé cesse de fonctionner à la seconde où le compte est désactivé. Le
 *      retrait d'un collaborateur révoque donc ses automatisations sans une
 *      ligne de code de plus.
 *
 * ⚠️  LES DROITS NE SONT PAS FIGÉS À LA CRÉATION, ET C'EST LE BON CHOIX. La clé
 *     résout vers la personne : promue, la tâche gagne des droits ;
 *     rétrogradée, elle en perd. Un instantané pris à la création ferait
 *     exactement ce que la règle interdit — laisser une tâche agir avec des
 *     droits que son créateur n'a plus.
 */

export class CleImpossibleError extends Error {
  constructor(motif: string) {
    super(`La clé d'exécution n'a pas pu être posée : ${motif}`);
    this.name = "CleImpossibleError";
  }
}

interface Cle {
  apiKey: string;
  apiSecret: string;
}

/**
 * Génère — ou régénère — la clé Frappe d'une personne, et la conserve chiffrée.
 *
 * ── Pourquoi le secret est régénéré à chaque appel ─────────────────────────
 *
 * Frappe ne rend JAMAIS un `api_secret` déjà posé : il est chiffré côté site et
 * `get_decrypted_password` n'est pas exposé par l'API REST. On ne peut donc pas
 * « récupérer » une clé existante — seulement en poser une nouvelle.
 *
 * ⚠️  Conséquence à connaître : appeler ceci INVALIDE la clé précédente de cette
 *     personne. Si elle s'en servait ailleurs — un script à elle, un outil tiers
 *     — il cesserait de fonctionner. D'où l'appel unique, à la première
 *     automatisation, et la conservation en base plutôt qu'une régénération à
 *     chaque exécution.
 */
async function poserCleFrappe(tenantId: string, email: string): Promise<Cle> {
  const target = await resolveTenantTarget(tenantId);

  // `frappe.core.doctype.user.user.generate_keys` rend le secret EN CLAIR, une
  // seule fois, et pose la clé publique sur le document. C'est la méthode que
  // Frappe expose pour cela ; l'écrire à la main sur le doctype ne rendrait pas
  // le secret.
  const r = await callMethodOnTarget<{ api_secret?: string }>(
    target,
    "frappe.core.doctype.user.user.generate_keys",
    { user: email },
  );

  const apiSecret = r?.api_secret;
  if (!apiSecret) {
    throw new CleImpossibleError("Frappe n'a pas rendu de secret.");
  }

  // La clé publique n'est pas rendue par `generate_keys` : on la relit.
  const doc = await callMethodOnTarget<{ api_key?: string }>(
    target,
    "frappe.client.get_value",
    { doctype: "User", filters: { name: email }, fieldname: "api_key" },
  );
  const apiKey = doc?.api_key;
  if (!apiKey) {
    throw new CleImpossibleError("La clé publique est introuvable après sa pose.");
  }

  return { apiKey, apiSecret };
}

/**
 * La clé de cette personne, posée si elle n'existe pas encore.
 *
 * Appelée à la CRÉATION d'une automatisation, jamais à son exécution : poser
 * une clé invalide la précédente, et le faire chaque nuit casserait tout ce qui
 * s'en sert par ailleurs.
 */
export async function assurerCle(
  tenantId: string,
  userId: string,
  email: string,
): Promise<void> {
  const existante = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ api_key: string }>(
      "SELECT api_key FROM autopilot_cles WHERE user_id = $1",
      [userId],
    );
    return rows[0] ?? null;
  });
  if (existante) return;

  const cle = await poserCleFrappe(tenantId, email);

  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO autopilot_cles (tenant_id, user_id, api_key, api_secret_chiffre)
       VALUES (app_current_tenant(), $1, $2, $3)
       ON CONFLICT (tenant_id, user_id) DO UPDATE
         SET api_key = EXCLUDED.api_key,
             api_secret_chiffre = EXCLUDED.api_secret_chiffre,
             cree_le = now()`,
      [userId, cle.apiKey, encryptSecret(cle.apiSecret)],
    );
  });
}

/** Retire la clé de notre base ET du site Frappe. */
export async function revoquerCle(tenantId: string, userId: string): Promise<void> {
  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      `SELECT u.email FROM autopilot_cles c JOIN users u ON u.id = c.user_id
        WHERE c.user_id = $1`,
      [userId],
    );
    await tx.query("DELETE FROM autopilot_cles WHERE user_id = $1", [userId]);
    return rows[0] ?? null;
  });
  if (!ligne) return;

  // ⚠️  Effacer notre ligne ne suffit pas : la clé resterait valide côté Frappe,
  //     et quiconque en aurait copié le secret pourrait continuer d'agir au nom
  //     de cette personne. On la vide donc aussi là-bas — et un échec ici est
  //     journalisé plutôt que levé : notre ligne est déjà partie, la tâche ne
  //     peut plus s'exécuter, et une exception ferait échouer le retrait d'un
  //     collaborateur pour un motif de nettoyage.
  try {
    const target = await resolveTenantTarget(tenantId);
    await callMethodOnTarget(target, "frappe.client.set_value", {
      doctype: "User",
      name: ligne.email,
      fieldname: "api_key",
      value: "",
    });
  } catch (err) {
    console.error(`[autopilot] clé non révoquée côté Frappe pour ${userId}`, err);
  }
}

export interface EnTetesExecution {
  Authorization: string;
  "X-Frappe-Site-Name"?: string;
}

/**
 * Les en-têtes qui font qu'une exécution agit AU NOM du créateur.
 *
 * ⚠️  Appelé par le WORKER, qui n'a que le SELECT sur `autopilot_cles` — il lit
 *     le secret, il ne le pose ni ne le modifie. C'est volontaire : la
 *     génération d'une clé est un geste de l'utilisateur, jamais d'un
 *     traitement de fond.
 *
 * Rend `null` quand il n'y a pas de clé : l'appelant doit alors REFUSER
 * d'exécuter, et surtout pas retomber sur le compte de service — ce serait
 * exactement la faute que ce module existe pour empêcher.
 */
export async function enTetesDuCreateur(
  tenantId: string,
  userId: string,
): Promise<EnTetesExecution | null> {
  const ligne = await withWorker(tenantId, async (tx) => {
    const { rows } = await tx.query<{ api_key: string; api_secret_chiffre: string }>(
      "SELECT api_key, api_secret_chiffre FROM autopilot_cles WHERE user_id = $1",
      [userId],
    );
    return rows[0] ?? null;
  });
  if (!ligne) return null;

  let secret: string;
  try {
    secret = decryptSecret(ligne.api_secret_chiffre);
  } catch (err) {
    // Une clé illisible — rotation de la clé de chiffrement, sauvegarde
    // restaurée — n'est pas une raison de retomber sur des droits plus larges.
    console.error(`[autopilot] secret indéchiffrable pour ${userId}`, err);
    return null;
  }

  const target = await resolveTenantTarget(tenantId);
  return {
    Authorization: `token ${ligne.api_key}:${secret}`,
    ...(target.site ? { "X-Frappe-Site-Name": target.site } : {}),
  };
}
