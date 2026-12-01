/**
 * Thin client for the Frappe REST API.
 *
 * Every call runs in the browser against the SAME ORIGIN as the launcher, so
 * there is no CORS and no auth bridge: Frappe sets its `sid` cookie on the
 * shared origin during login, and /crm and /app pick it up for free.
 *
 * `NEXT_PUBLIC_FRAPPE_BASE_URL` is an escape hatch for local setups that
 * cannot proxy. It is inlined at build time and must stay EMPTY in production
 * — a cross-origin base URL would break the cookie sharing this design relies
 * on.
 */
const BASE_URL = (process.env.NEXT_PUBLIC_FRAPPE_BASE_URL ?? "").replace(
  /\/$/,
  "",
);

function url(path: string): string {
  return `${BASE_URL}${path}`;
}

export class FrappeError extends Error {
  readonly status: number;
  /**
   * Corps JSON de la réponse en échec, tel quel.
   *
   * Le message suffit à l'affichage, mais certaines erreurs portent une donnée
   * exploitable — l'adresse de son espace, dans le cas d'une connexion tentée
   * sur le mauvais sous-domaine. La conserver ici évite de refaire l'appel pour
   * la relire, ce qui consommerait une seconde tentative de connexion.
   */
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown = null) {
    super(message);
    this.name = "FrappeError";
    this.status = status;
    this.body = body;
  }
}

type FrappeErrorBody = {
  message?: unknown;
  exception?: unknown;
  _server_messages?: unknown;
};

/**
 * Frappe answers in English and sometimes embeds HTML in its error text (the
 * guest 403, for instance, is a whole `<details><summary>…` block). Neither is
 * showable as-is in a French UI, so known messages are mapped and anything
 * else is stripped of markup.
 */
const FRAPPE_MESSAGES_FR: Record<string, string> = {
  "Invalid login credentials": "Identifiants invalides.",
  "User disabled or missing": "Ce compte est désactivé ou introuvable.",
  "Incorrect One Time Password": "Code de vérification incorrect.",
  "Invalid Request": "Requête invalide.",
};

/** Turn Frappe's HTML-laced message into plain text. */
function toPlainText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function localise(raw: string): string {
  const text = toPlainText(raw);
  return FRAPPE_MESSAGES_FR[text] ?? text;
}

/** Frappe spreads its error text across a few fields depending on the failure. */
function readErrorMessage(body: FrappeErrorBody | null, status: number): string {
  if (body) {
    if (typeof body.message === "string" && body.message.trim()) {
      return localise(body.message);
    }
    if (typeof body._server_messages === "string") {
      try {
        const parsed: unknown = JSON.parse(body._server_messages);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const first: unknown = JSON.parse(String(parsed[0]));
          if (
            first &&
            typeof first === "object" &&
            "message" in first &&
            typeof (first as { message: unknown }).message === "string"
          ) {
            return localise((first as { message: string }).message);
          }
        }
      } catch {
        // Malformed _server_messages — fall through to the generic message.
      }
    }
    if (typeof body.exception === "string" && body.exception.trim()) {
      return localise(body.exception);
    }
  }

  if (status === 401 || status === 403) {
    return "Identifiants invalides ou session expirée.";
  }
  return "Le serveur n'a pas répondu correctement. Réessayez.";
}

/**
 * Délai au-delà duquel une requête est abandonnée.
 *
 * ── Pourquoi un `fetch` sans délai est un vrai défaut ───────────────────────
 *
 * `fetch` n'expire JAMAIS de lui-même. Une connexion TCP qui s'ouvre puis reste
 * muette — conteneur redémarré pendant que l'onglet est ouvert, portable sorti
 * de veille avec une socket à moitié fermée, proxy figé — laisse la promesse en
 * suspens indéfiniment.
 *
 * Ce n'est pas théorique : c'est ce qui bloquait `/apps` sur un chargement
 * infini. `AuthProvider` attend cette promesse pour sortir de l'état
 * « loading », et `RequireAuth` affiche un spinner tant qu'on n'en est pas
 * sorti. Une promesse qui ne se règle pas produit donc une page qui tourne pour
 * toujours, sans le moindre message.
 *
 * 15 s est large pour Frappe (mesuré autour de 20 ms en local) et court devant
 * la patience d'un utilisateur.
 */
const REQUEST_TIMEOUT_MS = 15_000;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;

  // Un signal fourni par l'appelant reste prioritaire : on n'écrase pas une
  // annulation déjà pilotée ailleurs.
  const controller = init.signal ? null : new AbortController();
  const timer = controller
    ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    : null;

  try {
    response = await fetch(url(path), {
      // Send and accept the Frappe session cookie.
      credentials: "include",
      cache: "no-store",
      ...init,
      signal: init.signal ?? controller?.signal,
      headers: {
        Accept: "application/json",
        ...init.headers,
      },
    });
  } catch (error) {
    const expire = error instanceof Error && error.name === "AbortError";
    throw new FrappeError(
      expire
        ? `Le serveur n'a pas répondu en ${REQUEST_TIMEOUT_MS / 1000} s.`
        : "Serveur injoignable. Vérifiez votre connexion.",
      0,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  const body = (await response.json().catch(() => null)) as T | null;

  if (!response.ok) {
    throw new FrappeError(
      readErrorMessage(body as FrappeErrorBody | null, response.status),
      response.status,
      body,
    );
  }

  return body as T;
}

export interface TenantContext {
  tenantId: string;
  plan: string;
  planLabel: string;
  role: "manager" | "employee";
  tenantName: string;
  creditsBalance: number;
  onboardingCompleted: boolean;
}

export interface LoginResult {
  success: boolean;
  user: string;
  fullName?: string | null;
  /** `null` pour un compte Frappe sans espace NØDE OS (l'Administrator). */
  tenant?: TenantContext | null;
  /** Vrai si le compte existe mais que ses logiciels ne sont pas encore prêts. */
  onboardingPending?: boolean;
  /**
   * Écran d'arrivée imposé par le serveur, chemin ABSOLU LOCAL (`/admin`).
   * Renseigné dans un seul cas : l'exploitant vient d'ouvrir sa session sur le
   * site d'exploitation et non sur celui de son entreprise. Sans lui, il
   * atterrirait sur `/apps`, c'est-à-dire chez son propre client.
   */
  apres?: string | null;
}

/**
 * Connexion, via le launcher.
 *
 * ── Pourquoi ne plus appeler Frappe directement ──────────────────────────────
 *
 * Le navigateur appelait `POST /api/method/login` de Frappe en direct. Cela
 * fonctionne — Frappe pose le cookie `sid` sur l'origine partagée — mais le
 * launcher ne voyait jamais passer les tentatives : **le rate limit défini pour
 * la connexion ne s'appliquait donc à rien**, et le brute-force n'était freiné
 * que par Frappe.
 *
 * `/api/auth/login` relaie l'appel, applique la limitation, recopie les cookies
 * émis par Frappe tels quels, et joint le contexte tenant (forfait, rôle) que
 * Frappe ne connaît pas.
 *
 * Frappe reste la seule autorité sur le mot de passe et sur la session : le
 * launcher ne fabrique aucun cookie.
 */
export async function login(usr: string, pwd: string): Promise<LoginResult> {
  try {
    return await request<LoginResult>("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usr, pwd }),
    });
  } catch (error) {
    // Identifiants valides, mais l'espace de cette entreprise vit sur sa propre
    // adresse : on y renvoie l'appelant plutôt que de le laisser la deviner.
    if (error instanceof FrappeError && error.status === 409) {
      const body = error.body as
        | {
            error?: string;
            redirectTo?: string;
            message?: string;
            /** Vrai quand `redirectTo` emporte déjà la session (ticket). */
            sessionPortee?: boolean;
          }
        | null;

      if (body?.error === "wrong_host" && typeof body.redirectTo === "string") {
        throw new WrongLoginHostError(
          body.message ?? "Votre espace a sa propre adresse.",
          body.redirectTo,
          body.sessionPortee === true,
        );
      }
    }
    throw error;
  }
}

/**
 * Connexion valide, mais sur l'adresse d'une autre entreprise que la sienne.
 *
 * `sessionPortee` dit si `redirectTo` emporte DÉJÀ la session, derrière un
 * ticket à usage unique : dans ce cas il n'y a plus rien à saisir, et surtout
 * plus rien à ajouter à l'URL. Sinon on retombe sur l'ancien parcours, où
 * l'utilisateur retape son mot de passe sur le bon hôte.
 */
export class WrongLoginHostError extends Error {
  readonly redirectTo: string;
  readonly sessionPortee: boolean;
  constructor(message: string, redirectTo: string, sessionPortee = false) {
    super(message);
    this.name = "WrongLoginHostError";
    this.redirectTo = redirectTo;
    this.sessionPortee = sessionPortee;
  }
}

/**
 * Resolves to the logged-in user id, or `null` when the visitor is a guest.
 * Never throws for the "not logged in" case — Frappe answers that with a 403.
 */
export async function getLoggedUser(): Promise<string | null> {
  try {
    // ── Le launcher, pas Frappe en direct ────────────────────────────────────
    //
    // Caddy achemine `/api/method/*` vers Frappe en conservant l'hôte. Sur le
    // DOMAINE RACINE, Frappe y cherche un site nommé `node-os.fr`, n'en trouve
    // aucun, et rend 404 — que le `catch` ci-dessous ne traduisait PAS en
    // « invité » (il n'accepte que 401 et 403). L'erreur remontait donc, et
    // l'appelant effaçait les cookies d'une session valide à chaque chargement.
    //
    // `/api/auth/session` répond toujours 200, avec `user: null` pour un invité.
    const data = await request<{ user?: unknown }>("/api/auth/session");
    const user = data?.user;
    return typeof user === "string" && user !== "Guest" ? user : null;
  } catch (error) {
    if (error instanceof FrappeError && (error.status === 401 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

/**
 * GET (not POST) on purpose: Frappe only runs its CSRF check on unsafe verbs,
 * and we have no way to read the CSRF token from the launcher.
 */
export async function logout(): Promise<void> {
  try {
    // `/api/auth/logout` (le launcher) et non `/api/method/logout` (Frappe en
    // direct) : Caddy achemine bien le second, mais en conservant l'hôte. Sur le
    // DOMAINE RACINE, Frappe y cherche un site nommé `node-os.fr`, n'en trouve
    // pas, et rend 404 — la session restait ouverte pendant que le navigateur
    // croyait l'avoir fermée. Le launcher, lui, sait quel site viser, et il
    // expire les cookies par en-tête (le `sid` est `HttpOnly` : `document.cookie`
    // ne peut pas y toucher).
    await request<unknown>("/api/auth/logout", { method: "POST" });
  } catch {
    // Ignore network errors on logout
  } finally {
    clearSessionCookies();
  }
}

/**
 * Clears Frappe session cookies from the browser.
 * This is crucial to break redirect loops when the server rejects a stale `sid`,
 * otherwise the proxy middleware will keep redirecting `/login` to `/apps`.
 */
export function clearSessionCookies(): void {
  if (typeof document === "undefined") return;
  const past = "expires=Thu, 01 Jan 1970 00:00:00 GMT";
  const host = window.location.hostname;
  
  // Frappe can set the cookie with or without a Domain attribute.
  // To delete a cookie, we must match its Domain exactly.
  const domains = [
    "", // No domain specified
    `domain=${host}`,
    `domain=.${host}`,
  ];
  
  for (const d of domains) {
    const domainStr = d ? `; ${d}` : "";
    document.cookie = `sid=; ${past}; path=/${domainStr}`;
    document.cookie = `system_user=; ${past}; path=/${domainStr}`;
    document.cookie = `full_name=; ${past}; path=/${domainStr}`;
    document.cookie = `user_id=; ${past}; path=/${domainStr}`;
    document.cookie = `user_image=; ${past}; path=/${domainStr}`;
  }
}

/**
 * Display name of the signed-in user, read from the `full_name` cookie Frappe
 * sets alongside `sid` at login.
 *
 * This deliberately does NOT hit /api/resource/User/<id>: Frappe's single-
 * document endpoint ignores the `fields` query parameter and returns the whole
 * User document (~8 KB — every role, last_ip, last_login, session settings).
 * That is a pointless round-trip and needlessly ships identity metadata to the
 * browser, for a string that is already sitting in a readable cookie.
 *
 * Returns `null` when the cookie is absent — it only feeds chrome, so a missing
 * name must never break the session.
 */
export function getFullName(): string | null {
  if (typeof document === "undefined") return null;

  const match = document.cookie.match(/(?:^|;\s*)full_name=([^;]*)/);
  if (!match) return null;

  try {
    // Frappe URL-encodes the value and wraps it in double quotes.
    const value = decodeURIComponent(match[1]).replace(/^"|"$/g, "").trim();
    return value && value !== "Guest" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Row count for a doctype, or `null` when the doctype is absent or the user
 * lacks the permission. Callers render a dash instead of failing the page.
 */
export async function getCount(
  doctype: string,
  filters: Record<string, unknown> = {},
): Promise<number | null> {
  const params = new URLSearchParams({
    doctype,
    filters: JSON.stringify(filters),
  });

  try {
    const data = await request<{ message?: unknown }>(
      `/api/method/frappe.client.get_count?${params.toString()}`,
    );
    return typeof data?.message === "number" ? data.message : null;
  } catch {
    return null;
  }
}
