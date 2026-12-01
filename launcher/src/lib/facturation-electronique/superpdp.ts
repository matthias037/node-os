import "server-only";

import { espaceOuvert } from "@/lib/facturation-electronique/ouverture";

/**
 * Client de l'API de SUPER PDP, la plateforme agréée retenue le 17/09/2026.
 *
 * ── Ce que ce module est, et ce qu'il n'est pas ─────────────────────────────
 *
 * Un client HTTP : il connaît les adresses, l'authentification et la forme des
 * réponses (référence OpenAPI 1.30.0.beta). Il ne sait RIEN des entreprises de
 * NØDE OS ni de leurs jetons — c'est `connexion.ts` qui lui passe un jeton
 * d'accès valide. Cette séparation est ce qui permet de tester tout le reste
 * sans réseau.
 *
 * ── Bac à sable et production : les MÊMES adresses ──────────────────────────
 *
 * C'est la clé de l'application OAuth qui décide du mode, pas l'URL. Une clé de
 * bac à sable ne peut pas toucher la production ; l'inverse est vrai aussi, d'où
 * l'importance de savoir laquelle est posée : `entrepriseCourante` rend `env`.
 *
 * ⚠️  Aucune fonction ne journalise un jeton, un secret ni un corps de réponse
 *     d'authentification.
 */

const API = "https://api.superpdp.tech";
const DELAI_MS = 20_000;

export interface JetonsPlateforme {
  acces: string;
  rafraichissement: string | null;
  /** Durée de validité du jeton d'accès, en secondes. */
  dureeSecondes: number;
}

export interface EntreprisePlateforme {
  id: number;
  nom: string;
  numero: string;
  schemaNumero: string;
  environnement: "sandbox" | "production";
}

export interface EvenementPlateforme {
  id: number;
  invoice_id: number;
  status_code: string;
  status_text: string;
  created_at: string;
}

export class ErreurPlateforme extends Error {
  readonly statut: number;
  /** Vrai quand la plateforme refuse le jeton : la connexion est à refaire. */
  readonly jetonRefuse: boolean;
  constructor(message: string, statut: number, jetonRefuse = false) {
    super(message);
    this.name = "ErreurPlateforme";
    this.statut = statut;
    this.jetonRefuse = jetonRefuse;
  }
}

export function plateformeConfiguree(): boolean {
  return Boolean(identifiantClient() && secretClient());
}

/** Configurée ET ouverte à cet espace : ce que les écrans doivent demander. */
export function plateformeDisponible(tenantId: string): boolean {
  return plateformeConfiguree() && espaceOuvert(tenantId);
}

function identifiantClient(): string {
  return (process.env.SUPERPDP_CLIENT_ID ?? "").trim();
}

function secretClient(): string {
  return (process.env.SUPERPDP_CLIENT_SECRET ?? "").trim();
}

/**
 * L'adresse de retour d'OAuth. UNE seule, sur le domaine RACINE : nos clients
 * vivent chacun sur son sous-domaine, et la plateforme exige une adresse
 * enregistrée à l'avance, au caractère près.
 */
export function adresseDeRetour(): string {
  const base = (process.env.NODE_OS_PUBLIC_URL ?? "").replace(/\/+$/, "");
  return `${base}/api/facturation-electronique/retour`;
}

async function appeler(chemin: string, init: RequestInit, etape: string): Promise<Response> {
  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MS);
  try {
    return await fetch(`${API}${chemin}`, { ...init, signal: controle.signal, cache: "no-store" });
  } catch (err) {
    const delai = err instanceof Error && err.name === "AbortError";
    throw new ErreurPlateforme(
      delai
        ? `La plateforme n'a pas répondu à temps (${etape}).`
        : `La plateforme est injoignable (${etape}).`,
      0,
    );
  } finally {
    clearTimeout(minuteur);
  }
}

/** Le même que `messageDErreur`, mais à partir d'un corps déjà lu. */
function messageDeCorps(corps: string, statut: number): string {
  try {
    const j = JSON.parse(corps) as { message?: unknown; error_description?: unknown; error?: unknown };
    const m = j.message ?? j.error_description ?? j.error;
    return typeof m === "string" ? m.slice(0, 400) : `HTTP ${statut}`;
  } catch {
    return `HTTP ${statut}`;
  }
}

/** Le message d'erreur de la plateforme, sans jamais relayer autre chose. */
async function messageDErreur(r: Response): Promise<string> {
  try {
    const corps = (await r.json()) as { message?: unknown; error_description?: unknown; error?: unknown };
    const m = corps.message ?? corps.error_description ?? corps.error;
    return typeof m === "string" ? m.slice(0, 400) : `HTTP ${r.status}`;
  } catch {
    return `HTTP ${r.status}`;
  }
}

async function exiger(r: Response, etape: string): Promise<Response> {
  if (r.ok) return r;
  throw new ErreurPlateforme(
    `${etape} : ${await messageDErreur(r)}`,
    r.status,
    r.status === 401,
  );
}

// ── OAuth 2.1 ───────────────────────────────────────────────────────────────

export function adresseDeConsentement(params: {
  etat: string;
  defi: string;
  siren?: string | null;
}): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: identifiantClient(),
    redirect_uri: adresseDeRetour(),
    state: params.etat,
    code_challenge: params.defi,
    code_challenge_method: "S256",
  });
  // ── Pas de `login_hint`, et c'est voulu ──────────────────────────────────
  //
  // On proposait à la plateforme l'adresse de connexion à NØDE OS. Or rien ne
  // dit que c'est celle du compte SUPER PDP : pour le tout premier client en
  // production (18/09/2026), NØDE OS disait `…@gmail.com` quand son compte
  // était ouvert sous `…@node-tech.eu`. La plateforme a pris la personne pour
  // une inconnue et lancé une INSCRIPTION complète — pour une entreprise déjà
  // inscrite chez elle — qui s'est arrêtée net à l'étape de l'entreprise.
  //
  // Sans indice, la plateforme reconnaît la session ouverte dans le navigateur,
  // ou demande l'adresse. Taper son adresse une fois coûte moins qu'une impasse.
  // Préremplit l'entreprise sur l'écran de la plateforme. Les deux paramètres
  // sont indissociables ; un SIREN n'a de sens qu'avec le schéma `fr_siren`.
  if (params.siren) {
    q.set("superpdp_company_number", params.siren);
    q.set("superpdp_company_number_scheme", "fr_siren");
  }
  return `${API}/oauth2/authorize?${q.toString()}`;
}

async function demanderJetons(corps: URLSearchParams, etape: string): Promise<JetonsPlateforme> {
  const id = identifiantClient();
  const secret = secretClient();
  // Authentification du client par en-tête, la forme que recommande OAuth 2.1…
  let r = await appeler(
    "/oauth2/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}`,
      },
      body: corps,
    },
    etape,
  );
  // … et, si le serveur ne l'entend pas ainsi, par le corps.
  if (r.status === 400 || r.status === 401) {
    const avecClient = new URLSearchParams(corps);
    avecClient.set("client_id", id);
    avecClient.set("client_secret", secret);
    const second = await appeler(
      "/oauth2/token",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: avecClient,
      },
      etape,
    );
    // Un `invalid_grant` reste un `invalid_grant` : on garde la réponse la plus
    // parlante, c'est-à-dire la seconde si elle a abouti.
    if (second.ok || r.status === 401) r = second;
  }
  if (!r.ok) {
    const corps = await r.text();
    const message = messageDeCorps(corps, r.status);
    // ── Seul un refus NOMMÉ casse la connexion ────────────────────────────
    //
    // Traiter tout 400 comme un jeton refusé rompait définitivement la
    // connexion d'un client sur un paramètre mal reçu ou un incident passager
    // de la plateforme : il fallait alors tout reconnecter à la main. Le corps
    // d'une réponse OAuth dit ce qu'il en est (RFC 6749, § 5.2) — on le lit.
    const refus =
      r.status === 401 || /"?error"?\s*:\s*"(invalid_grant|invalid_client)"/.test(corps);
    throw new ErreurPlateforme(`${etape} : ${message}`, r.status, refus);
  }
  const j = (await r.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!j.access_token) throw new ErreurPlateforme(`${etape} : réponse sans jeton.`, 502);
  return {
    acces: j.access_token,
    rafraichissement: j.refresh_token ?? null,
    dureeSecondes: Number(j.expires_in) > 0 ? Number(j.expires_in) : 1800,
  };
}

export function echangerCode(code: string, verificateur: string): Promise<JetonsPlateforme> {
  return demanderJetons(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: adresseDeRetour(),
      code_verifier: verificateur,
    }),
    "Échange du code d'autorisation",
  );
}

export function rafraichir(jetonDeRafraichissement: string): Promise<JetonsPlateforme> {
  return demanderJetons(
    new URLSearchParams({ grant_type: "refresh_token", refresh_token: jetonDeRafraichissement }),
    "Renouvellement de la connexion",
  );
}

/** Révocation (RFC 7009). Ne lève jamais : se déconnecter doit toujours aboutir. */
/**
 * Le jeton de l'APPLICATION elle-même (« client credentials ») : il ouvre
 * l'entreprise sous laquelle l'application a été créée, et elle seule.
 *
 * Pas de jeton de rafraîchissement dans ce mode : à l'expiration, on en
 * redemande un. ⚠️ À ne servir qu'à l'espace propriétaire (`espaceProprietaire`).
 */
export async function jetonDApplication(): Promise<JetonsPlateforme> {
  return demanderJetons(
    new URLSearchParams({ grant_type: "client_credentials" }),
    "Connexion de l'application",
  );
}

export async function revoquer(jetonDeRafraichissement: string): Promise<void> {
  try {
    await appeler(
      "/oauth2/revoke",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${Buffer.from(`${encodeURIComponent(identifiantClient())}:${encodeURIComponent(secretClient())}`).toString("base64")}`,
        },
        body: new URLSearchParams({ token: jetonDeRafraichissement, token_type_hint: "refresh_token" }),
      },
      "Révocation",
    );
  } catch {
    /* la ligne locale est supprimée de toute façon */
  }
}

// ── Appels authentifiés ─────────────────────────────────────────────────────

function porteur(jeton: string): Record<string, string> {
  return { Authorization: `Bearer ${jeton}` };
}

export async function entrepriseCourante(jeton: string): Promise<EntreprisePlateforme> {
  const r = await exiger(
    await appeler("/v1.beta/companies/me", { headers: porteur(jeton) }, "Lecture de l'entreprise"),
    "Lecture de l'entreprise",
  );
  const c = (await r.json()) as Record<string, unknown>;
  return {
    id: Number(c.id),
    nom: String(c.formal_name ?? c.trade_name ?? ""),
    numero: String(c.number ?? ""),
    schemaNumero: String(c.number_scheme ?? ""),
    // Dans le doute, PRODUCTION : en bac à sable, l'envoi emprunte des parties
    // fictives et suffixe le numéro. Se croire à tort en essai déposerait une
    // fausse facture dans le vrai système ; se croire à tort en production ne
    // fait qu'échouer l'acheminement d'un essai.
    environnement: c.env === "sandbox" ? "sandbox" : "production",
  };
}

/** La facture de référence du bac à sable : ses parties sont celles de l'essai. */
export async function factureDeReference(jeton: string): Promise<Record<string, unknown>> {
  const r = await exiger(
    await appeler(
      "/v1.beta/invoices/generate_test_invoice?format=en16931",
      { headers: porteur(jeton) },
      "Facture de référence",
    ),
    "Facture de référence",
  );
  return (await r.json()) as Record<string, unknown>;
}

/** Notre JSON au modèle EN 16931 → CII (XML). */
export async function convertirEnCii(jeton: string, facture: Record<string, unknown>): Promise<string> {
  const r = await exiger(
    await appeler(
      "/v1.beta/invoices/convert?from=en16931&to=cii",
      {
        method: "POST",
        headers: { ...porteur(jeton), "Content-Type": "application/json" },
        body: JSON.stringify(facture),
      },
      "Conversion de la facture",
    ),
    "Conversion de la facture",
  );
  const xml = await r.text();
  if (!xml.trimStart().startsWith("<")) {
    throw new ErreurPlateforme("Conversion de la facture : la plateforme n'a pas rendu de XML.", 502);
  }
  return xml;
}

export interface VerdictValidation {
  valide: boolean;
  /** Les règles en échec ou en avertissement, telles que la plateforme les dit. */
  remarques: string[];
}

/**
 * ⚠️  Pour la plateforme, un simple AVERTISSEMENT vaut `is_valid: false` —
 *     constaté le 17/09/2026 : 140 contrôles sans échec, et trois factures
 *     « invalides » pour un bloc de livraison vide. Les avertissements sont donc
 *     remontés au même titre que les échecs.
 */
export async function validerXml(jeton: string, xml: string, nom: string): Promise<VerdictValidation> {
  const forme = new FormData();
  forme.append("file_name", new Blob([xml], { type: "application/xml" }), nom);
  const r = await exiger(
    await appeler(
      "/v1.beta/validation_reports",
      { method: "POST", headers: porteur(jeton), body: forme },
      "Validation de la facture",
    ),
    "Validation de la facture",
  );
  const rapport = (await r.json()) as {
    data?: Array<{
      is_valid?: boolean;
      error?: string;
      subreports?: Array<{
        failures?: Array<{ message?: string }>;
        messages?: Array<{ message?: string }>;
      }>;
    }>;
  };
  const remarques: string[] = [];
  let valide = true;
  for (const rep of rapport.data ?? []) {
    if (!rep.is_valid) valide = false;
    if (rep.error) remarques.push(rep.error);
    for (const sous of rep.subreports ?? []) {
      for (const m of [...(sous.failures ?? []), ...(sous.messages ?? [])]) {
        if (m.message) remarques.push(String(m.message).slice(0, 300));
      }
    }
  }
  return { valide, remarques: [...new Set(remarques)].slice(0, 12) };
}

export async function envoyerXml(
  jeton: string,
  xml: string,
  identifiantExterne: string,
): Promise<{ id: number; regle: string | null }> {
  const r = await exiger(
    await appeler(
      `/v1.beta/invoices?external_id=${encodeURIComponent(identifiantExterne)}`,
      {
        method: "POST",
        headers: { ...porteur(jeton), "Content-Type": "application/xml" },
        body: xml,
      },
      "Envoi de la facture",
    ),
    "Envoi de la facture",
  );
  const j = (await r.json()) as { id?: number; processing_rule?: string };
  if (!j.id) throw new ErreurPlateforme("Envoi de la facture : réponse sans identifiant.", 502);
  return { id: Number(j.id), regle: j.processing_rule ?? null };
}

/** Tous les événements postérieurs au curseur, pagination comprise. */
export async function evenementsApres(jeton: string, apresId: number): Promise<EvenementPlateforme[]> {
  const tous: EvenementPlateforme[] = [];
  let curseur = apresId;
  // Borne de sécurité : 20 pages de 100. Au-delà, le tour suivant reprendra.
  for (let page = 0; page < 20; page += 1) {
    const r = await exiger(
      await appeler(
        `/v1.beta/invoice_events?starting_after_id=${curseur}&limit=100`,
        { headers: porteur(jeton) },
        "Lecture des événements",
      ),
      "Lecture des événements",
    );
    const j = (await r.json()) as { data?: EvenementPlateforme[]; has_after?: boolean };
    const lot = j.data ?? [];
    tous.push(...lot);
    if (lot.length) curseur = Math.max(curseur, ...lot.map((e) => Number(e.id)));
    if (!j.has_after || lot.length === 0) break;
  }
  return tous;
}

export interface ApercuFacture {
  id: number;
  direction: "in" | "out";
  created_at: string;
}

/** Les factures REÇUES postérieures au curseur. */
export async function facturesRecuesApres(jeton: string, apresId: number): Promise<ApercuFacture[]> {
  const toutes: ApercuFacture[] = [];
  let curseur = apresId;
  for (let page = 0; page < 20; page += 1) {
    const r = await exiger(
      await appeler(
        `/v1.beta/invoices?direction=in&order=asc&starting_after_id=${curseur}&limit=100`,
        { headers: porteur(jeton) },
        "Lecture des factures reçues",
      ),
      "Lecture des factures reçues",
    );
    const j = (await r.json()) as { data?: ApercuFacture[]; has_after?: boolean };
    const lot = j.data ?? [];
    toutes.push(...lot);
    if (lot.length) curseur = Math.max(curseur, ...lot.map((f) => Number(f.id)));
    if (!j.has_after || lot.length === 0) break;
  }
  return toutes;
}

/**
 * Les factures ÉMISES postérieures au curseur, avec leur identifiant EXTERNE.
 *
 * ── À quoi ça sert, et pourquoi ça ne peut pas être plus simple ─────────────
 *
 * Quand un envoi s'interrompt entre le dépôt et l'écriture du registre, une
 * seule chose peut dire si la facture est partie : la plateforme. Or son API ne
 * sait PAS chercher par `external_id` (relevé dans sa spécification 1.30.0.beta,
 * le 17/09/2026 : la liste n'accepte que direction, date, order, curseurs et
 * limite). On part donc de la dernière facture que nous connaissons et on
 * parcourt ce qui a été déposé ensuite — ce qui est court par construction.
 */
export async function facturesEmisesApres(
  jeton: string,
  apresId: number,
): Promise<Array<{ id: number; externalId: string | null }>> {
  const toutes: Array<{ id: number; externalId: string | null }> = [];
  let curseur = apresId;
  for (let page = 0; page < 5; page += 1) {
    const r = await exiger(
      await appeler(
        `/v1.beta/invoices?direction=out&order=asc&starting_after_id=${curseur}&limit=100`,
        { headers: porteur(jeton) },
        "Lecture des factures émises",
      ),
      "Lecture des factures émises",
    );
    const j = (await r.json()) as { data?: Array<{ id: number; external_id?: string }>; has_after?: boolean };
    const lot = j.data ?? [];
    for (const f of lot) toutes.push({ id: Number(f.id), externalId: f.external_id ?? null });
    if (lot.length) curseur = Math.max(curseur, ...lot.map((f) => Number(f.id)));
    if (!j.has_after || lot.length === 0) break;
  }
  return toutes;
}

/** Une facture, avec son contenu complet au modèle EN 16931. */
export async function factureComplete(jeton: string, id: number): Promise<Record<string, unknown>> {
  const r = await exiger(
    await appeler(`/v1.beta/invoices/${id}`, { headers: porteur(jeton) }, "Lecture d'une facture"),
    "Lecture d'une facture",
  );
  return (await r.json()) as Record<string, unknown>;
}

/** Signale un événement du cycle de vie — `fr:212` = encaissée. */
export async function signalerEvenement(jeton: string, idFacture: number, code: string): Promise<void> {
  await exiger(
    await appeler(
      "/v1.beta/invoice_events",
      {
        method: "POST",
        headers: { ...porteur(jeton), "Content-Type": "application/json" },
        body: JSON.stringify({ invoice_id: idFacture, status_code: code }),
      },
      "Signalement d'un événement",
    ),
    "Signalement d'un événement",
  );
}
