import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { decryptSecret } from "@/lib/crypto/secret-box";
import { assurerCle } from "@/lib/autopilot/identite";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * La cible Frappe D'UNE PERSONNE.
 *
 * ── Ce que ce fichier change, et pourquoi il tient en trente lignes ────────
 *
 * `frappe-writer.ts` porte déjà toute la boîte à outils : lire une liste, lire
 * un document, en créer un, le modifier, appeler une méthode. Toutes ces
 * fonctions prennent une `FrappeTarget`, et cette cible porte `apiKey` et
 * `apiSecret`.
 *
 * Jusqu'ici une seule cible existait : celle du COMPTE DE SERVICE, qui porte
 * `System Manager`. Tout ce que le produit écrivait côté serveur passait donc
 * par un compte qui peut tout, quel que soit l'utilisateur derrière l'écran.
 *
 * En construisant la cible depuis la clé de la PERSONNE, la même boîte à outils
 * se met à agir en son nom. Rien à réécrire : c'est le même code, avec une
 * identité différente — et Frappe applique alors ses rôles, ses permissions et
 * ses partages réels.
 *
 * ⚠️  C'EST LA SEULE FAÇON DE TENIR LA RÈGLE CÔTÉ SERVEUR. `erp/api.ts` agit
 *     bien avec les droits réels, mais il est « use client » : il n'existe que
 *     dans le navigateur. Et `X-Frappe-On-Behalf-Of` ne sert à rien — vérifié en
 *     production, la réponse est identique avec ou sans.
 *
 * ── Vivant ou planifié, la même identité ──────────────────────────────────
 *
 * La clé est celle d'Autopilot. Une consigne exécutée pendant que la personne
 * regarde et la même consigne rejouée le lundi suivant à 8 h agissent donc avec
 * EXACTEMENT les mêmes droits. C'est voulu : un résultat qui changerait selon
 * l'heure serait impossible à expliquer au client.
 */

export class SansCleError extends Error {
  constructor() {
    super(
      "Aucune clé d'exécution : l'atelier ne peut pas agir en votre nom. " +
        "Rouvrez la page pour la réautoriser.",
    );
    this.name = "SansCleError";
  }
}

/**
 * La cible de cette personne, la clé étant posée si elle n'existe pas encore.
 *
 * `assurerCle` est sans effet quand la clé existe : elle n'en repose une que la
 * première fois. C'est important — en reposer une à chaque conversation
 * invaliderait celle des automatisations planifiées de la même personne.
 */
export async function cibleDeLUtilisateur(
  tenantId: string,
  userId: string,
  email: string,
): Promise<FrappeTarget> {
  await assurerCle(tenantId, userId, email);

  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ api_key: string; api_secret_chiffre: string }>(
      "SELECT api_key, api_secret_chiffre FROM autopilot_cles WHERE user_id = $1",
      [userId],
    );
    return rows[0] ?? null;
  });
  if (!ligne) throw new SansCleError();

  let secret: string;
  try {
    secret = decryptSecret(ligne.api_secret_chiffre);
  } catch {
    // Une clé illisible — rotation de la clé de chiffrement, sauvegarde
    // restaurée — n'est pas une raison de retomber sur des droits plus larges.
    throw new SansCleError();
  }

  // La base et le site viennent de la cible de service ; seule L'IDENTITÉ change.
  const service = await resolveTenantTarget(tenantId);
  return { ...service, apiKey: ligne.api_key, apiSecret: secret };
}
