import { randomBytes } from "node:crypto";

/**
 * Client du service de création de sites (`ops/site-provisioner/server.py`).
 *
 * ── Pourquoi le launcher ne crée pas le site lui-même ────────────────────────
 *
 * `bench new-site` est une commande CLI qui crée une base de données MariaDB.
 * L'atteindre depuis le launcher supposerait soit de monter le socket Docker
 * dans ce conteneur — une exécution de code arbitraire dans l'application
 * donnerait alors le contrôle de tout l'hôte —, soit d'ouvrir un accès SSH vers
 * Frappe. Le service annexe n'expose qu'une opération, sur le réseau interne.
 *
 * ── Ce que ce module garantit de son côté ────────────────────────────────────
 *
 *   • le mot de passe administrateur du site est TIRÉ ICI, jamais choisi par
 *     l'utilisateur ni dérivé du sien ;
 *   • un appel qui échoue est classé rejouable ou non, pour que la file
 *     n'épuise pas ses tentatives sur un défaut de configuration ;
 *   • le délai est large (10 min) : une création de site prend ~35 s mesurées,
 *     mais une machine chargée ou un premier `install-app` peut dépasser la
 *     minute, et abandonner en cours laisserait un site à moitié construit.
 */

const PROVISIONER_URL = (process.env.SITE_PROVISIONER_URL ?? "").replace(/\/$/, "");
const PROVISIONER_TOKEN = process.env.SITE_PROVISIONER_TOKEN ?? "";

/** Une création de site dépasse largement le timeout d'un appel REST ordinaire. */
const TIMEOUT_MS = 600_000;

export class SiteProvisionError extends Error {
  readonly status: number;
  /** Vrai si un nouvel essai a une chance d'aboutir. */
  readonly retryable: boolean;

  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.name = "SiteProvisionError";
    this.status = status;
    this.retryable = retryable;
  }
}

export function isSiteProvisionerConfigured(): boolean {
  return Boolean(PROVISIONER_URL && PROVISIONER_TOKEN);
}

export function siteProvisionerConfigHint(): string {
  if (!PROVISIONER_URL) return "SITE_PROVISIONER_URL absent : aucun site dédié ne peut être créé.";
  if (!PROVISIONER_TOKEN) return "SITE_PROVISIONER_TOKEN absent : le service de création de sites refusera l'appel.";
  return "";
}

export interface ProvisionedSite {
  site: string;
  /** Faux si le site existait déjà — le rejeu de la file est alors sans effet. */
  created: boolean;
  apiKey: string;
  apiSecret: string;
  /** Mot de passe Administrator du site. Utile UNIQUEMENT au support. */
  adminPassword: string;
}

/**
 * Crée (ou complète) le site Frappe d'un tenant.
 *
 * Idempotent côté service : un site déjà présent n'est pas recréé, mais son
 * compte de service est régénéré et de nouvelles clés sont rendues. L'appelant
 * doit donc TOUJOURS enregistrer les identifiants renvoyés, y compris quand
 * `created` est faux — sinon un rejeu invaliderait silencieusement la clé
 * stockée en base.
 */
export async function provisionSite(
  site: string,
  country: string,
  /**
   * Applications à installer, dérivées du forfait.
   *
   * Omise, le service retombe sur sa liste complète. On la passe donc TOUJOURS :
   * installer ERPNext sur un site Freemium coûte le triple de disque et
   * l'essentiel du temps de création, pour un logiciel auquel le client n'a pas
   * droit.
   */
  apps: string[],
): Promise<ProvisionedSite> {
  if (!isSiteProvisionerConfigured()) {
    // Non rejouable : réessayer sans configuration ne changera rien.
    throw new SiteProvisionError(siteProvisionerConfigHint(), 0, false);
  }

  // Le mot de passe Administrator du site est tiré au hasard et n'est communiqué
  // à personne : le client n'en a pas besoin (il se connecte avec son propre
  // compte), et un mot de passe dérivé du sien ferait d'une fuite côté launcher
  // une prise de contrôle de l'ERP.
  const adminPassword = randomBytes(24).toString("base64url");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${PROVISIONER_URL}/sites`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Provisioner-Token": PROVISIONER_TOKEN,
      },
      body: JSON.stringify({ site, adminPassword, country, apps }),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new SiteProvisionError(
      aborted
        ? `Le service de création de sites n'a pas répondu en ${TIMEOUT_MS / 1000} s.`
        : "Service de création de sites injoignable.",
      0,
      true,
    );
  } finally {
    clearTimeout(timer);
  }

  const payload = (await response.json().catch(() => null)) as
    | { site?: string; created?: boolean; apiKey?: string; apiSecret?: string; error?: string }
    | null;

  if (!response.ok) {
    // 409 = une création est déjà en cours (le service sérialise les appels,
    // `bench` n'étant pas sûr en concurrence) : c'est exactement le cas où
    // réessayer plus tard est la bonne conduite.
    // 401/400 = jeton ou nom de site invalide : un défaut de configuration ou de
    // programmation, que le rejeu ne corrigera pas.
    const retryable = response.status === 409 || response.status >= 500;
    throw new SiteProvisionError(
      `Création du site refusée (HTTP ${response.status}${payload?.error ? ` — ${payload.error}` : ""}).`,
      response.status,
      retryable,
    );
  }

  if (!payload?.site || !payload.apiKey || !payload.apiSecret) {
    throw new SiteProvisionError(
      "Réponse du service de création de sites incomplète : identifiants manquants.",
      response.status,
      false,
    );
  }

  return {
    site: payload.site,
    created: payload.created === true,
    apiKey: payload.apiKey,
    apiSecret: payload.apiSecret,
    adminPassword,
  };
}

/**
 * Supprime le site Frappe d'un tenant.
 *
 * ── Ce que « supprimer » veut dire ici ──────────────────────────────────────
 *
 * Le service annexe exécute `bench drop-site`, qui ARCHIVE : le dossier du site
 * et un export de sa base partent dans `archived_sites/`, hors de portée du
 * client. L'accès est donc coupé immédiatement et définitivement de son point de
 * vue, sans qu'une erreur de manipulation détruise ses données commerciales.
 *
 * ── Pourquoi l'absence de site n'est pas un échec ───────────────────────────
 *
 * Un tenant peut n'avoir jamais eu de site (création échouée, tenant d'héritage
 * resté sur le site par défaut). Refuser sa suppression pour cette raison
 * laisserait un compte impossible à fermer.
 */
export async function dropSite(site: string): Promise<{ dropped: boolean }> {
  if (!isSiteProvisionerConfigured()) {
    throw new SiteProvisionError(siteProvisionerConfigHint(), 0, false);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(
      `${PROVISIONER_URL}/sites/${encodeURIComponent(site)}`,
      {
        method: "DELETE",
        headers: {
          Accept: "application/json",
          "X-Provisioner-Token": PROVISIONER_TOKEN,
        },
        cache: "no-store",
        signal: controller.signal,
      },
    );
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new SiteProvisionError(
      aborted
        ? `Le service de création de sites n'a pas répondu en ${TIMEOUT_MS / 1000} s.`
        : "Service de création de sites injoignable.",
      0,
      true,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    const retryable = response.status === 409 || response.status >= 500;
    throw new SiteProvisionError(
      `Suppression du site refusée (HTTP ${response.status}${payload?.error ? ` — ${payload.error}` : ""}).`,
      response.status,
      retryable,
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | { dropped?: boolean }
    | null;

  return { dropped: Boolean(payload?.dropped) };
}

/**
 * Installe des applications sur le site EXISTANT d'un tenant.
 *
 * ── Quand cela sert ─────────────────────────────────────────────────────────
 *
 * À la montée de forfait. Un Freemium n'a que le CRM sur son site ; le jour où
 * il souscrit un forfait qui ouvre l'ERP, il faut y poser `erpnext`. Sans cet
 * appel, le webhook Stripe lui accordait les rôles ERP sur un site où le module
 * n'existe pas — il payait pour du vide.
 *
 * ── Pourquoi le 409 est rejouable ───────────────────────────────────────────
 *
 * Le provisionneur ne tient qu'un seul `bench` à la fois et répond 409 quand il
 * est occupé. Ce n'est pas un refus définitif mais une invitation à repasser :
 * la file rejouera, exactement comme pour la création de site.
 */
export async function installSiteApps(params: {
  site: string;
  apps: string[];
  country?: string;
}): Promise<{ installed: string[] }> {
  if (!isSiteProvisionerConfigured()) {
    throw new SiteProvisionError(siteProvisionerConfigHint(), 0, false);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(
      `${PROVISIONER_URL}/sites/${encodeURIComponent(params.site)}/apps`,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Provisioner-Token": PROVISIONER_TOKEN,
        },
        body: JSON.stringify({
          apps: params.apps,
          country: params.country || "France",
        }),
        cache: "no-store",
        signal: controller.signal,
      },
    );
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new SiteProvisionError(
      aborted
        ? `Le service de création de sites n'a pas répondu en ${TIMEOUT_MS / 1000} s.`
        : "Service de création de sites injoignable.",
      0,
      true,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    const retryable = response.status === 409 || response.status >= 500;
    throw new SiteProvisionError(
      `Installation refusée (HTTP ${response.status}${payload?.error ? ` — ${payload.error}` : ""}).`,
      response.status,
      retryable,
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | { installed?: string[] }
    | null;

  return { installed: payload?.installed ?? [] };
}

