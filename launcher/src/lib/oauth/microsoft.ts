/**
 * Fournisseur OAuth2 Microsoft Entra ID — logique pure, côté serveur uniquement.
 *
 * ⚠️  Ce module manipule le secret client de NØDE OS. Il ne doit JAMAIS être
 *     importé depuis un composant client : le secret partirait dans le bundle
 *     navigateur, donc chez tous les clients. Aucune valeur d'identifiant ne
 *     doit non plus apparaître dans un `console.*` — un journal se copie.
 *
 * ── Pourquoi `organizations` et JAMAIS `common` ─────────────────────────────
 *
 * Microsoft expose trois points d'entrée :
 *
 *   common          comptes professionnels ET comptes personnels (outlook.com…)
 *   organizations   comptes professionnels ou scolaires SEULEMENT
 *   <tenant-id>     une seule entreprise
 *
 * NØDE OS retient `organizations`, et c'est une décision de SÉCURITÉ, pas de
 * périmètre commercial.
 *
 * Google fournit un booléen `verified_email` : on refuse quand il est faux.
 * Microsoft n'a pas d'équivalent — sa documentation avertit explicitement que
 * la revendication `email` « n'est pas garantie vérifiée ». Sur `common`, un
 * compte personnel peut donc porter une adresse que son titulaire ne contrôle
 * pas, et `ouvrirSessionFrappe` — le seul appel du produit qui ouvre une
 * session sans mot de passe — s'en contenterait.
 *
 * Un compte `organizations` appartient forcément à un annuaire Entra, et un
 * domaine ne s'y ajoute qu'après une preuve de propriété DNS. L'adresse est
 * donc adossée à un domaine vérifié par Microsoft. C'est ce qui remplace ici le
 * `verified_email` de Google.
 *
 * ⚠️  Ne pas « élargir à common pour dépanner un client » : ce serait rouvrir
 *     exactement le trou que ce choix ferme.
 *
 * Sécurité complémentaire, dans le callback : on refuse le tenant réservé aux
 * comptes personnels, au cas où Microsoft laisserait passer l'un d'eux.
 *
 * ── Ce sur quoi cette confiance repose VRAIMENT (relu le 11/10/2026) ────────
 *
 * La revendication `email` vient de l'attribut `mail` de l'annuaire, que
 * l'administrateur d'un annuaire peut régler sur n'importe quelle adresse — y
 * compris d'un domaine qui n'est pas le sien. Microsoft écrit que les
 * applications « ne doivent jamais utiliser la revendication email pour
 * autoriser », et que le risque vise précisément les applications ouvertes à
 * plusieurs annuaires, comme la nôtre.
 *
 * Ce qui nous protège est un COMPORTEMENT PAR DÉFAUT de Microsoft : il retire
 * du jeton les adresses dont le propriétaire du domaine n'est pas vérifié,
 * sauf pour les applications à annuaire unique et celles qui avaient déjà de
 * telles connexions. Notre inscription (septembre 2026) n'est dans aucune des
 * deux exceptions.
 *
 * ⚠️  Ne JAMAIS poser `authenticationBehaviors.removeUnverifiedEmailClaim` à
 *     `false` sur l'inscription d'application : n'importe qui pourrait alors
 *     ouvrir la session d'un autre, en réglant son propre annuaire.
 * ⚠️  Quand Microsoft joint `xms_edov` (« le propriétaire du domaine de
 *     l'adresse est vérifié »), on le lit, et `false` est un refus. Il n'est
 *     joint que si l'inscription d'application le demande (revendication
 *     facultative du jeton d'identité) : voir `ops/CONNEXION-MICROSOFT.md`.
 *
 * Le remède de fond est connu : reconnaître quelqu'un par `tid` + `oid`, que
 * personne ne règle, et non par son adresse. Il demande de garder ce couple à
 * la première connexion ; ce n'est pas fait.
 */

/**
 * Identifiant d'annuaire des comptes personnels Microsoft (MSA).
 *
 * Valeur publique et stable, documentée par Microsoft. Un jeton portant ce
 * `tid` vient d'un compte personnel : on le refuse, quelle que soit la manière
 * dont il est arrivé jusqu'ici.
 */
export const TENANT_COMPTES_PERSONNELS = "9188040d-6c67-4c5b-b112-36a304b66dad";

const AUTORITE = "https://login.microsoftonline.com/organizations";
const AUTH_ENDPOINT = `${AUTORITE}/oauth2/v2.0/authorize`;
const TOKEN_ENDPOINT = `${AUTORITE}/oauth2/v2.0/token`;

export interface MicrosoftCredentials {
  clientId: string;
  clientSecret: string;
}

/**
 * Identifiants OAuth Microsoft, depuis l'environnement — et de là seul.
 *
 * Les DEUX valeurs sont exigées, pour la même raison que côté Google : un
 * demi-secret ne configure rien. Sans cela le parcours démarrerait, le client
 * choisirait son compte, accorderait l'accès… puis l'échange échouerait tout à
 * la fin sur un secret vide. Il aurait consenti pour rien.
 */
export function getMicrosoftCredentials(): MicrosoftCredentials | null {
  const clientId = process.env.MICROSOFT_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.MICROSOFT_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function microsoftOAuthConfigured(): boolean {
  return getMicrosoftCredentials() !== null;
}

/** URL de consentement Microsoft. `state` protège du CSRF. */
export function buildMicrosoftAuthUrl(params: {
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
    response_mode: "query",
    scope: params.scopes.join(" "),
    state: params.state,
  });
  if (params.loginHint) query.set("login_hint", params.loginHint);
  return `${AUTH_ENDPOINT}?${query.toString()}`;
}

/** Ce que le jeton d'identité nous apprend, une fois décodé. */
export interface IdentiteMicrosoft {
  email: string;
  nomComplet: string | null;
  /** Identifiant d'annuaire. Absent ou personnel ⇒ refus. */
  tenantId: string | null;
  /** Identifiant immuable de l'utilisateur chez Microsoft. */
  objectId: string | null;
  /**
   * `xms_edov` : le propriétaire du domaine de l'adresse est-il vérifié ?
   * `null` quand Microsoft ne le dit pas (revendication non demandée, ou
   * adresse tirée de l'identifiant de connexion). `false` est un REFUS.
   */
  domaineVerifie: boolean | null;
}

/** `xms_edov` arrive en booléen ; on accepte aussi ses écritures en texte. */
function lireBooleen(v: unknown): boolean | null {
  if (v === true || v === "true" || v === "1" || v === 1) return true;
  if (v === false || v === "false" || v === "0" || v === 0) return false;
  return null;
}

/**
 * L'identité que portent les revendications d'un jeton — ou `null` sans adresse.
 *
 * ── D'où vient l'adresse ────────────────────────────────────────────────────
 *
 * `email` n'est présent que si l'attribut est renseigné dans l'annuaire (et,
 * par défaut, seulement quand le propriétaire de son domaine est vérifié).
 * `preferred_username` porte alors l'identifiant de connexion, qui a la forme
 * d'une adresse dans l'immense majorité des annuaires — mais pas toujours. On
 * ne le retient donc qu'à la condition qu'il ressemble réellement à une
 * adresse. Son domaine, lui, est toujours un domaine prouvé de l'annuaire.
 */
export function identiteDesRevendications(claims: Record<string, unknown>): IdentiteMicrosoft | null {
  const lire = (cle: string): string | null => {
    const v = claims[cle];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };

  const upn = lire("preferred_username");
  const declaree = lire("email");
  const email = declaree ?? (upn && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(upn) ? upn : null);
  if (!email) return null;

  return {
    email: email.toLowerCase(),
    nomComplet: lire("name"),
    tenantId: lire("tid"),
    objectId: lire("oid"),
    // Il ne qualifie que la revendication `email` : sans elle, il ne dit rien.
    domaineVerifie: declaree ? lireBooleen(claims.xms_edov) : null,
  };
}

/**
 * Décode la charge utile d'un jeton d'identité, SANS vérifier sa signature.
 *
 * ⚠️  L'absence de vérification est acceptable ICI, et nulle part ailleurs : ce
 *     jeton ne vient pas du navigateur mais d'un appel serveur-à-serveur vers
 *     le point de jeton de Microsoft, en TLS, authentifié par notre secret
 *     client. Son authenticité est donc établie par le transport.
 *
 *     Le jour où un jeton d'identité arriverait par un autre chemin — un flux
 *     implicite, un POST du navigateur — il faudrait vérifier la signature
 *     contre les clés publiques de Microsoft. Ce décodage ne conviendrait pas.
 */
export function decoderJetonIdentite(idToken: string): Record<string, unknown> | null {
  const parties = idToken.split(".");
  if (parties.length !== 3) return null;
  try {
    // base64url → base64, puis décodage.
    const charge = parties[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(charge, "base64").toString("utf8");
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Échange le code d'autorisation contre l'identité de l'utilisateur.
 *
 * On lit les revendications du JETON D'IDENTITÉ plutôt que d'appeler Microsoft
 * Graph : cela évite de demander la portée `User.Read`, donc un écran de
 * consentement plus lourd pour une information qu'on a déjà.
 */
export async function echangerCodeMicrosoft(params: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<IdentiteMicrosoft> {
  const reponse = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await reponse.json().catch(() => null)) as {
    id_token?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!reponse.ok || !data?.id_token) {
    // Le détail reste dans le journal : il cite des identifiants d'application.
    console.error("[sso-microsoft] échange refusé", reponse.status, data?.error);
    throw new Error(
      data?.error_description ?? data?.error ?? "Échange de jeton Microsoft échoué.",
    );
  }

  const claims = decoderJetonIdentite(data.id_token);
  if (!claims) throw new Error("Jeton d'identité Microsoft illisible.");

  const identite = identiteDesRevendications(claims);
  if (!identite) throw new Error("Aucune adresse e-mail dans le jeton Microsoft.");
  return identite;
}
