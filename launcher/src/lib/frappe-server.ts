import { cookies, headers } from "next/headers";
import { siteFromHost } from "@/lib/tenancy/site-name";
import { defaultSite, resolveTenantTarget, tenantIdForSite } from "@/lib/tenancy/frappe-target";
import { frappeBaseUrl } from "@/lib/frappe-base-url";

/**
 * Client Frappe **côté serveur**, pour les route handlers du broker OAuth.
 *
 * ── Pourquoi deux mécanismes d'authentification ─────────────────────────────
 *
 * Frappe saute sa vérification CSRF tant que la session n'a pas de
 * `csrf_token` (cf. `auth.py::validate_csrf_token`). Une session ouverte par
 * `POST /api/method/login` n'en a pas — mais Frappe en génère un dès que
 * l'utilisateur charge `/app` ou `/crm`.
 *
 * Conséquence mesurée sur l'instance : une écriture portée par le cookie `sid`
 * réussit juste après la connexion, puis échoue en `CSRFTokenError` dès que
 * l'utilisateur a ouvert le CRM une seule fois. Pour un launcher dont le rôle
 * est précisément d'ouvrir ces apps, c'est une panne différée garantie. Et le
 * jeton CSRF est hors de portée : `frappe.sessions.get_csrf_token` n'est pas
 * whitelisté.
 *
 * D'où la répartition :
 *   • LECTURES  → cookie `sid` de l'appelant. Les GET ne sont pas soumis au
 *     CSRF, et on hérite exactement de ses permissions.
 *   • ÉCRITURES → clé d'API. L'authentification par en-tête `Authorization`
 *     n'ouvre pas de session, donc pas de CSRF.
 *
 * ⚠️ La clé est privilégiée. Elle ne sort jamais du serveur, et toute écriture
 * doit être précédée d'une garde portant sur la SESSION de l'appelant
 * (`requireManager`, `requireSession`…) — sinon n'importe quel utilisateur
 * connecté emprunterait les droits de la clé.
 */


const API_KEY = process.env.FRAPPE_API_KEY ?? "";
const API_SECRET = process.env.FRAPPE_API_SECRET ?? "";

export class FrappeServerError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "FrappeServerError";
    this.status = status;
  }
}

export function isFrappeServerConfigured(): boolean {
  return frappeBaseUrl().length > 0;
}

/** Les écritures exigent l'URL serveur et la session ou clé d'API. */
export function isWriteConfigured(): boolean {
  return isFrappeServerConfigured();
}

function requireServerUrl() {
  if (!frappeBaseUrl()) {
    throw new FrappeServerError(
      "FRAPPE_SERVER_URL non configuré : le launcher ne peut pas joindre Frappe côté serveur.",
      500,
    );
  }
}

async function sessionCookieHeader(): Promise<string> {
  const sid = (await cookies()).get("sid")?.value;
  if (!sid || sid === "Guest") {
    throw new FrappeServerError("Session absente ou expirée.", 401);
  }
  return `sid=${sid}`;
}

/**
 * Site Frappe visé par la requête HTTP en cours.
 *
 * ── Pourquoi il faut le dire explicitement ──────────────────────────────────
 *
 * L'utilisateur navigue sur `acme-industries.localhost`. Le launcher, lui, joint
 * Frappe par le nom du conteneur : sans en-tête, l'hôte vu par Frappe serait
 * `crm-frappe-1`, et la requête partirait sur le site par défaut — donc dans la
 * base d'un autre client. `X-Frappe-Site-Name` transporte l'intention du
 * navigateur jusqu'à l'appel interne.
 *
 * Le cookie `sid` suit la même frontière : Frappe le pose sans attribut
 * `Domain`, il est donc propre à l'hôte. Une session ouverte sur le site A n'est
 * jamais envoyée au site B, et l'en-tête ne peut pas être détourné pour lire
 * ailleurs — la session n'y serait pas valide.
 *
 * Sur l'hôte racine (`localhost`), aucun tenant n'est désigné : on retombe sur
 * `FRAPPE_DEFAULT_SITE`, qui dessert les tenants d'avant le multi-site.
 */
export async function currentRequestSite(): Promise<string | null> {
  try {
    const host = (await headers()).get("host");
    return siteFromHost(host) ?? defaultSite();
  } catch {
    // Hors contexte de requête (tâche de fond) : il n'y a pas d'hôte à lire.
    return defaultSite();
  }
}

/**
 * Site désigné par l'hôte de la requête, sans repli.
 *
 * Distinct de `currentRequestSite` : celui-ci répond « quel tenant ? », l'autre
 * « où envoyer l'appel ? ». Les confondre ferait passer le site d'héritage pour
 * le site d'un tenant, et la garde de session refuserait des connexions
 * légitimes sur l'hôte racine.
 */
export async function requestTenantSite(): Promise<string | null> {
  try {
    return siteFromHost((await headers()).get("host"));
  } catch {
    return null;
  }
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  const site = await currentRequestSite();

  let response: Response;
  try {
    response = await fetch(`${frappeBaseUrl()}${path}`, {
      cache: "no-store",
      ...init,
      headers: {
        Accept: "application/json",
        ...(site ? { "X-Frappe-Site-Name": site } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new FrappeServerError("Frappe injoignable depuis le launcher.", 502);
  }

  const body = (await response.json().catch(() => null)) as T | null;
  if (!response.ok) {
    console.error("[FrappeServerError Details]", response.status, JSON.stringify(body));
    throw new FrappeServerError(
      `Frappe a répondu ${response.status}.`,
      response.status,
    );
  }
  return body as T;
}

/** Lecture au nom de l'utilisateur courant. */
/**
 * Lecture AVEC LA SESSION DE L'APPELANT — exportée pour les gardes de route.
 *
 * ⚠️  C'est la seule façon de répondre à « cette personne a-t-elle le droit
 *     d'ouvrir ce document ? ». Le compte de service répondrait toujours oui, et
 *     un bouton masqué à l'écran n'est pas une garde : la route est atteignable
 *     directement.
 */
export async function readAsUser<T>(path: string): Promise<T> {
  requireServerUrl();
  const cookie = await sessionCookieHeader();
  return send<T>(path, { headers: { Cookie: cookie } });
}

/**
 * En-tête d'authentification des écritures privilégiées.
 *
 * ── Une clé par site, pas une clé pour tous ─────────────────────────────────
 *
 * `FRAPPE_API_KEY` du `.env` n'authentifie que sur le site où elle a été émise :
 * chaque site a sa base, donc sa table `User`. Sur le site d'un tenant, elle est
 * refusée (401 — vérifié). La clé du site courant est donc lue en base, chiffrée
 * au repos, et déchiffrée seulement ici.
 *
 * Repli sur le cookie de session si aucune clé n'est disponible : l'écriture se
 * fait alors avec les droits de l'appelant, ce qui est plus restrictif — jamais
 * l'inverse.
 */
async function privilegedAuthHeaders(): Promise<Record<string, string>> {
  const tenantSite = await requestTenantSite();

  if (tenantSite) {
    const tenantId = await tenantIdForSite(tenantSite);
    if (tenantId) {
      try {
        const target = await resolveTenantTarget(tenantId);
        if (target.apiKey && target.apiSecret) {
          return { Authorization: `token ${target.apiKey}:${target.apiSecret}` };
        }
      } catch (err) {
        // Le repli sur la session reste correct : on le signale sans faire
        // échouer l'appel, faute de quoi une clé absente rendrait les écrans de
        // configuration inutilisables au lieu de simplement plus restrictifs.
        console.error(`[frappe-server] clé du site ${tenantSite} indisponible`, err);
      }
    }
    // Sous-domaine sans tenant connu, ou clé illisible : surtout PAS la clé
    // globale, qui n'a de toute façon aucun droit sur cette base.
    return { Cookie: await sessionCookieHeader() };
  }

  if (API_KEY && API_SECRET) {
    // Hôte racine : site d'héritage, clé globale.
    return { Authorization: `token ${API_KEY}:${API_SECRET}` };
  }

  return { Cookie: await sessionCookieHeader() };
}

/** Écriture privilégiée ou au nom de la session courante. */
async function writePrivileged<T>(
  path: string,
  method: "POST" | "PUT",
  payload: Record<string, unknown>,
): Promise<T> {
  requireServerUrl();

  return send<T>(path, {
    method,
    headers: {
      ...(await privilegedAuthHeaders()),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

/**
 * Appelle une méthode Frappe whitelistée, avec les droits de service.
 *
 * Certaines opérations n'ont pas d'équivalent REST : renommer un document en
 * fait partie, car changer le `name` d'une fiche impose de réécrire tous les
 * liens qui la désignent. Frappe expose cela par `frappe.client.rename_doc`, et
 * pas autrement.
 *
 * ⚠️  N'ouvrir ce chemin qu'à des méthodes NOMMÉES EN DUR par l'appelant. Le
 *     nom de la méthode ne doit jamais venir d'une requête : ce serait offrir
 *     l'exécution de n'importe quelle fonction whitelistée de Frappe avec les
 *     droits du compte de service.
 */
export async function callPrivilegedMethod<T>(
  method: string,
  args: Record<string, unknown>,
): Promise<T> {
  return writePrivileged<T>(
    `/api/method/${encodeURIComponent(method)}`,
    "POST",
    args,
  );
}

/** Met à jour un ou plusieurs champs d'un document Frappe. */
export async function setDocValues(
  doctype: string,
  name: string,
  values: Record<string, unknown>,
): Promise<void> {
  await writePrivileged(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`,
    "PUT",
    values,
  );
}

/** Supprime un document Frappe. */
export async function deleteDoc(
  doctype: string,
  name: string,
): Promise<void> {
  requireServerUrl();

  await send(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`,
    {
      method: "DELETE",
      headers: await privilegedAuthHeaders(),
    },
  );
}

/** Crée un document et renvoie son `name`. */
export async function createDoc(
  doctype: string,
  values: Record<string, unknown>,
): Promise<string> {
  const body = await writePrivileged<{ data?: { name?: string } }>(
    `/api/resource/${encodeURIComponent(doctype)}`,
    "POST",
    values,
  );
  const name = body?.data?.name;
  if (!name) throw new FrappeServerError("Création sans nom retourné.", 500);
  return name;
}

/** Nom du premier document correspondant au filtre, ou null. */
export async function findDocName(
  doctype: string,
  filters: Record<string, unknown>,
): Promise<string | null> {
  const params = new URLSearchParams({
    fields: JSON.stringify(["name"]),
    filters: JSON.stringify(filters),
    limit_page_length: "1",
  });
  const body = await readAsUser<{ data?: Array<{ name?: string }> }>(
    `/api/resource/${encodeURIComponent(doctype)}?${params.toString()}`,
  );
  return body?.data?.[0]?.name ?? null;
}

/**
 * Documents correspondant à un filtre, lus AVEC LA SESSION DE L'APPELANT.
 *
 * C'est délibérément la session, et non le compte de service : les droits
 * Frappe de l'utilisateur restent la frontière. Un salarié qui n'a pas accès
 * aux données d'une société ne doit pas les obtenir parce que notre écran, lui,
 * y a droit.
 */
export async function listDocs<T extends Record<string, unknown>>(
  doctype: string,
  fields: readonly string[],
  filters?: Record<string, unknown>,
  limit = 20,
): Promise<T[]> {
  const params = new URLSearchParams({
    fields: JSON.stringify(fields),
    limit_page_length: String(limit),
  });
  if (filters) params.set("filters", JSON.stringify(filters));

  const body = await readAsUser<{ data?: T[] }>(
    `/api/resource/${encodeURIComponent(doctype)}?${params.toString()}`,
  );
  return body?.data ?? [];
}

/** Identifiant de l'utilisateur de la session courante (ou null si invité). */
export async function currentUser(): Promise<string | null> {
  const body = await readAsUser<{ message?: string }>(
    "/api/method/frappe.auth.get_logged_user",
  );
  return body?.message && body.message !== "Guest" ? body.message : null;
}
