/**
 * Fournisseur OAuth2 Google — logique pure, exécutée uniquement côté serveur.
 *
 * Utilise l'endpoint d'autorisation officiel v2 Google OAuth.
 *
 * ⚠️  Ce module manipule le secret client de NØDE OS. Il ne doit JAMAIS être
 *     importé depuis un composant client : le secret partirait dans le bundle
 *     navigateur, donc chez tous les clients. Vérifié : 0 occurrence dans
 *     `.next/static`. Aucune valeur d'identifiant ne doit non plus apparaître
 *     dans un `console.*` — un journal se copie, s'exporte et se partage.
 */
const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

/**
 * Identifiants OAuth Google de NØDE OS, depuis l'environnement — et de là seul.
 *
 * ── Pourquoi les DEUX valeurs sont exigées ──────────────────────────────────
 *
 * Cette fonction rendait auparavant `{ clientId, clientSecret: "" }` quand seul
 * l'identifiant était renseigné. Conséquence en production : `authorize` ne
 * teste que `clientId`, donc le parcours démarrait, le client choisissait son
 * compte Google, accordait l'accès à son agenda et à sa boîte mail… puis
 * l'échange de jeton échouait, tout à la fin, sur un secret vide. Il avait
 * consenti pour rien et voyait une erreur technique.
 *
 * Rendre `null` fait refuser le parcours dès le premier clic. Un demi-secret
 * ne configure rien : autant le dire tout de suite.
 *
 * ── Pourquoi le repli Frappe a été retiré ───────────────────────────────────
 *
 * Il lisait le doctype `Google Settings` en HTTP simple, SANS authentification
 * et SANS `X-Frappe-Site-Name`. Deux défauts, un seul geste :
 *
 *   1. Il ne fonctionnait pas. Mesuré : 404 « crm-frappe-1 does not exist » —
 *      Frappe résout le site depuis l'hôte, et aucun site ne porte le nom du
 *      conteneur. Ce chemin n'a jamais rendu d'identifiants.
 *   2. S'il avait fonctionné, il aurait lu des secrets sur le site que l'hôte
 *      résout — pas sur celui du client. C'est exactement la classe de faille
 *      déjà fermée dans `CRMConnector`, qui lisait la base d'un AUTRE client
 *      faute d'en-tête de site.
 *
 * Du code mort qui, réanimé, lirait des secrets hors périmètre : il vaut mieux
 * qu'il n'existe pas. Si les identifiants doivent un jour venir de Frappe, il
 * faudra une clé d'API ET l'en-tête de site — pas ce `fetch` nu.
 */
export async function getGoogleCredentials(): Promise<GoogleCredentials | null> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) return null;

  return { clientId, clientSecret };
}

export async function googleOAuthConfigured(): Promise<boolean> {
  return (await getGoogleCredentials()) !== null;
}

/** URL de consentement Google Account Chooser. `state` protège du CSRF. */
export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  loginHint?: string;
}): string {
  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: "code",
    scope: params.scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: params.state,
  });
  if (params.loginHint) query.set("login_hint", params.loginHint);
  return `${AUTH_ENDPOINT}?${query.toString()}`;
}

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope: string;
  userEmail?: string;
}

/** Échange le code d'autorisation contre les jetons (appel serveur → Google). */
export async function exchangeGoogleCode(params: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<GoogleTokens> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const data = (await response.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error_description?: string;
    error?: string;
  } | null;

  if (!response.ok || !data?.access_token) {
    console.error("[exchangeGoogleCode Failed]", response.status, data);
    throw new Error(
      data?.error_description ?? data?.error ?? "Échange de jeton Google échoué.",
    );
  }

  let userEmail: string | undefined;
  try {
    const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    if (userInfoRes.ok) {
      const userInfo = (await userInfoRes.json()) as { email?: string };
      userEmail = userInfo.email;
    }
  } catch {
    // Ignorer si la récupération d'email échoue
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresIn: data.expires_in ?? 0,
    scope: data.scope ?? "",
    userEmail,
  };
}
