import { withWorker, withoutTenant } from "@/lib/db/tenant";
import { decryptSecret, encryptSecret, isEncryptionConfigured } from "@/lib/crypto/secret-box";
import { buildSiteName, tenantDomain } from "@/lib/tenancy/site-name";
import { provisionSite } from "@/lib/tenancy/site-provisioner-client";
import { appsForPlan } from "@/lib/tenancy/site-apps";
import { isPlanId } from "@/config/plans";
import { frappeBaseUrl } from "@/lib/frappe-base-url";

/**
 * « À quelle instance Frappe, avec quelles clés, pour ce tenant ? »
 *
 * ── Le problème que ce module résout ─────────────────────────────────────────
 *
 * Un site Frappe = une base de données, donc une table `User` propre, donc un
 * compte de service et une clé d'API propres. `FRAPPE_API_KEY` du `.env` — une
 * valeur unique et globale — n'a plus de sens : elle n'authentifie que sur le
 * site où elle a été émise. Chaque écriture doit donc porter DEUX informations
 * qui n'existaient pas avant : le site visé, et la clé de ce site.
 *
 * ── Comment le site est désigné dans la requête ──────────────────────────────
 *
 * Frappe résout le site par requête, dans cet ordre (`frappe/app.py`) :
 *
 *     _site  ||  en-tête X-Frappe-Site-Name  ||  nom d'hôte de l'en-tête Host
 *
 * Le launcher parle à Frappe par son nom de conteneur (`crm-frappe-1:8000`) :
 * l'en-tête `Host` désignerait donc le conteneur, pas le site. D'où le recours à
 * `X-Frappe-Site-Name`, qui exprime l'intention sans dépendre de la façon dont
 * la connexion a été établie.
 *
 * ⚠️  PRÉ-REQUIS D'EXPLOITATION, vérifié en direct sur l'instance : tant que
 *     `common_site_config.json` contient `default_site`, `bench serve` démarre
 *     avec `_site` renseigné, et ce premier terme court-circuite les deux
 *     autres — l'en-tête est alors ignoré et TOUTES les requêtes atterrissent
 *     sur le site par défaut. Mesuré : la clé globale répondait 200 pour
 *     n'importe quel nom de site. Sur un serveur non épinglé, la même clé est
 *     refusée (401) hors de son site, et un site inconnu donne 404.
 *     Voir `ops/DEPLOIEMENT.md`, section multi-site.
 *
 * ── L'héritage, traité explicitement plutôt que par accident ─────────────────
 *
 * Les tenants créés avant le passage au multi-site n'ont pas de `frappe_site`.
 * Les basculer d'office casserait leur espace. Ils continuent donc d'être servis
 * par le site par défaut avec la clé globale — ce que `dedicated: false` signale
 * sans ambiguïté à l'appelant, au lieu de laisser croire à un cloisonnement.
 */



// FRAPPE_API_KEY / FRAPPE_API_SECRET ne sont plus lues ici : elles servaient la
// cible d'héritage, supprimée plus bas. Chaque tenant écrit avec SA clé, émise
// sur SON site. (Elles restent lues par lib/frappe-server.ts, pour les appels
// qui ne visent aucun tenant.)

/**
 * Site desservant les tenants d'avant le multi-site.
 *
 * ── Pourquoi il doit être nommé explicitement ───────────────────────────────
 *
 * Tant que `common_site_config.json` porte `default_site`, Frappe sert ce site
 * à toute requête et cette variable est superflue. Mais c'est précisément ce
 * réglage qu'il faut retirer pour que le multi-site fonctionne : `bench serve`
 * l'utilise pour épingler `_site`, ce qui court-circuite la résolution par
 * requête (vérifié — la clé globale répondait 200 pour n'importe quel site).
 *
 * Une fois retiré, un appel sans nom de site atterrit sur l'hôte du conteneur
 * (`crm-frappe-1`), qui n'est pas un site → 404. D'où cette variable : elle dit
 * où vont les requêtes qui ne désignent aucun tenant.
 */
export function defaultSite(): string | null {
  return process.env.FRAPPE_DEFAULT_SITE?.trim() || null;
}

export interface FrappeTarget {
  baseUrl: string;
  /** Site visé, envoyé en `X-Frappe-Site-Name`. `null` = site par défaut. */
  site: string | null;
  apiKey: string;
  apiSecret: string;
  /** Vrai si le tenant a son propre site — donc sa propre base de données. */
  dedicated: boolean;
}

export class TenantTargetError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = "TenantTargetError";
    this.retryable = retryable;
  }
}

// ── `legacyTarget()` a été SUPPRIMÉE ────────────────────────────────────────
//
// Elle rendait « site par défaut + clé globale ». Comme la clé globale est celle
// émise sur ce site-là, toute écriture qu'elle dirigeait RÉUSSISSAIT — dans la
// base d'un autre client. Elle n'avait qu'un appelant, le repli sur
// `frappe_site` NULL de `resolveTenantTarget`, qui refuse désormais.
//
// Ne pas la réintroduire : un tenant sans site n'a pas de cible de repli, il a
// un provisionnement à terminer.

interface SiteRow {
  frappe_site: string | null;
  frappe_api_key: string | null;
  frappe_api_secret_encrypted: string | null;
  name: string;
  country: string | null;
  plan: string;
}

async function loadSiteRow(tenantId: string): Promise<SiteRow | null> {
  return withWorker(tenantId, async (tx) => {
    const { rows } = await tx.query<SiteRow>(
      `SELECT frappe_site, frappe_api_key, frappe_api_secret_encrypted, name, country, plan
         FROM tenants WHERE id = $1`,
      [tenantId],
    );
    return rows[0] ?? null;
  });
}

/**
 * Cible d'écriture d'un tenant.
 *
 * Ne crée rien : si le tenant n'a pas encore de site, on retombe sur la cible
 * historique. C'est `ensureTenantSite` qui provisionne.
 */
export async function resolveTenantTarget(tenantId: string): Promise<FrappeTarget> {
  if (!frappeBaseUrl()) {
    throw new TenantTargetError("FRAPPE_INTERNAL_URL absent : Frappe injoignable.", false);
  }

  const row = await loadSiteRow(tenantId);
  if (!row) {
    // Le tenant a disparu entre l'enfilement et le traitement. Rejouer ne le
    // fera pas revenir.
    throw new TenantTargetError(`Tenant ${tenantId} introuvable.`, false);
  }

  if (!row.frappe_site) {
    // ── Pas de repli sur le site par défaut ──────────────────────────────────
    //
    // Le repli d'héritage retombait ici sur `FRAPPE_DEFAULT_SITE` avec la clé
    // GLOBALE — c'est-à-dire la clé émise sur ce site-là. L'écriture ne
    // échouait donc pas : elle RÉUSSISSAIT dans la base d'un autre client, et
    // la ligne était marquée `done`. Le choix de confidentialité d'un client
    // (`apply_ai_settings`) basculait celui du site partagé.
    //
    // Or `frappe_site` est NULL par construction entre l'inscription et la fin
    // de `provision_site` : ce n'est pas un cas rare, c'est le cas NORMAL
    // pendant quelques secondes à chaque nouveau client.
    //
    // Rejouable : `provision_site` pose `frappe_site` peu après, et le recul
    // exponentiel sur 8 tentatives (~8 h) couvre très largement les ~35 s de
    // création d'un site. Si le site ne naît jamais, la ligne finit en `failed`
    // et l'alerte se déclenche — un incident visible vaut mieux qu'une donnée
    // client silencieusement déposée chez le voisin.
    //
    // ⚠️  Vérifié en base avant d'appliquer : zéro tenant d'héritage
    //     (`frappe_site IS NULL AND onboarding_completed_at IS NOT NULL`). Si
    //     un tel client réapparaissait, il faudrait une colonne explicite —
    //     NULL ne peut pas signifier à la fois « héritage » et « pas encore
    //     provisionné ».
    throw new TenantTargetError(
      `Tenant ${tenantId} sans site dédié : écriture refusée pour ne pas viser ` +
        `le site partagé. Le provisionnement n'est pas terminé.`,
      true,
    );
  }

  if (!row.frappe_api_key || !row.frappe_api_secret_encrypted) {
    // Site créé mais identifiants absents : provisionnement interrompu entre les
    // deux écritures. Rejouable — `ensureTenantSite` régénère la clé.
    throw new TenantTargetError(
      `Le site ${row.frappe_site} n'a pas d'identifiants d'API enregistrés.`,
      true,
    );
  }

  let apiSecret: string;
  try {
    apiSecret = decryptSecret(row.frappe_api_secret_encrypted);
  } catch (err) {
    // Déchiffrement impossible = mauvaise LAUNCHER_ENCRYPTION_KEY, ou valeur
    // altérée. Rejouer avec la même clé donnera le même échec ; il faut une
    // intervention. On le dit clairement plutôt que de brûler la file.
    throw new TenantTargetError(
      `Secret d'API illisible pour ${row.frappe_site} : ` +
        `LAUNCHER_ENCRYPTION_KEY a-t-elle changé ? (${err instanceof Error ? err.message : String(err)})`,
      false,
    );
  }

  return {
    baseUrl: frappeBaseUrl(),
    site: row.frappe_site,
    apiKey: row.frappe_api_key,
    apiSecret,
    dedicated: true,
  };
}

/**
 * Garantit que le tenant a son site, et renvoie sa cible.
 *
 * Trois cas, tous idempotents :
 *   • pas de site en base       → un nom est dérivé, le site est créé ;
 *   • site en base, pas de clé  → le compte de service est régénéré ;
 *   • site et clé présents      → rien à faire, une seule lecture.
 */
export async function ensureTenantSite(tenantId: string): Promise<FrappeTarget> {
  if (!isEncryptionConfigured()) {
    // Sans clé de chiffrement, on refuse de créer le site : stocker le secret en
    // clair « en attendant » est exactement le genre de provisoire qui reste.
    throw new TenantTargetError(
      "LAUNCHER_ENCRYPTION_KEY absente ou invalide : refus de créer un site dont " +
        "le secret d'API ne pourrait pas être chiffré.",
      false,
    );
  }

  const row = await loadSiteRow(tenantId);
  if (!row) throw new TenantTargetError(`Tenant ${tenantId} introuvable.`, false);

  // Déjà complet : ne pas rappeler le créateur de sites, qui régénérerait la clé
  // pour rien et invaliderait celle en cours d'utilisation.
  if (row.frappe_site && row.frappe_api_key && row.frappe_api_secret_encrypted) {
    return resolveTenantTarget(tenantId);
  }

  // Le nom est fixé à la création et ne bouge plus, même si l'entreprise est
  // renommée : les URL mémorisées et les sessions y sont rattachées.
  const site =
    row.frappe_site ??
    (await buildSiteName(row.name, tenantDomain(), siteNameTaken));

  // Le pays détermine le plan comptable et les modèles d'adresse installés sur
  // le site : c'est celui déclaré par le tenant, pas une valeur d'ambiance.
  //
  // Les applications, elles, découlent du FORFAIT. Un site Freemium ne reçoit
  // que le CRM : 15 Mo au lieu de 48, et un provisionnement bien plus court.
  const plan = isPlanId(row.plan) ? row.plan : "en_attente";
  const apps = appsForPlan(plan);
  console.info(`[site] ${site} — forfait ${plan}, applications : ${apps.join(", ")}`);

  const provisioned = await provisionSite(
    site,
    row.country?.trim() || "France",
    apps,
  );

  await withWorker(tenantId, async (tx) => {
    await tx.query(
      `UPDATE tenants
          SET frappe_site = $2,
              frappe_api_key = $3,
              frappe_api_secret_encrypted = $4,
              frappe_site_created_at = COALESCE(frappe_site_created_at, now()),
              updated_at = now()
        WHERE id = $1`,
      [tenantId, provisioned.site, provisioned.apiKey, encryptSecret(provisioned.apiSecret)],
    );
  });

  return {
    baseUrl: frappeBaseUrl(),
    site: provisioned.site,
    apiKey: provisioned.apiKey,
    apiSecret: provisioned.apiSecret,
    dedicated: true,
  };
}

/**
 * Un nom de site est-il déjà attribué ?
 *
 * Interroge `site_lookup`, hors RLS : la question porte sur TOUS les tenants,
 * précisément pour empêcher que deux entreprises homonymes se retrouvent sur la
 * même base de données. Sous contexte tenant, la requête ne verrait que sa
 * propre ligne et répondrait « libre » à tort.
 */
export async function siteNameTaken(candidate: string): Promise<boolean> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ one: number }>(
      "SELECT 1 AS one FROM site_lookup WHERE frappe_site = $1",
      [candidate],
    ),
  );
  return rows.length > 0;
}

/**
 * Tenant desservi par un site donné.
 *
 * Sert au routage entrant : le launcher reçoit une requête sur
 * `acme-industries.localhost` et doit savoir de quel tenant il s'agit AVANT
 * d'avoir une session — donc avant de pouvoir poser un contexte RLS.
 */
export async function tenantIdForSite(site: string): Promise<string | null> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string }>(
      "SELECT tenant_id FROM site_lookup WHERE frappe_site = $1",
      [site],
    ),
  );
  return rows[0]?.tenant_id ?? null;
}
