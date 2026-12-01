/**
 * Écritures Frappe par compte de service.
 *
 * ── Pourquoi ce module existe à côté de frappe-server.ts ─────────────────────
 *
 * `frappe-server.ts` est *lié à une requête HTTP* : il lit le cookie `sid` via
 * `cookies()` de Next. Le worker de retry n'a pas de requête, donc pas de cookie.
 * Il lui faut un chemin d'écriture qui ne dépende que de la clé d'API.
 *
 * ── Ce qui était cassé, et qui ne pouvait pas fonctionner ────────────────────
 *
 * Le provisionnement appelait `frappe.client.insert` — méthode qui **n'est pas
 * whitelistée** dans Frappe v15. Vérifié en direct contre l'instance :
 *
 *   HTTP 403 — "Function frappe.client.insert is not whitelisted"
 *
 * Aucune clé d'API n'y aurait rien changé : ce n'est pas un défaut de droits mais
 * de méthode. L'appel se faisait de surcroît sans aucune authentification, et sur
 * `FRAPPE_URL` — variable définie nulle part, donc repli sur `localhost:8000`
 * *à l'intérieur du conteneur launcher*, où rien n'écoute.
 *
 * La voie correcte est l'API REST de ressources, `/api/resource/User`, avec
 * authentification par en-tête `Authorization: token <key>:<secret>`. Cet en-tête
 * n'ouvre pas de session Frappe, donc n'est pas soumis à la vérification CSRF.
 *
 * ── Pourquoi chaque fonction prend une `FrappeTarget` ────────────────────────
 *
 * Depuis le passage à un site par tenant, il n'existe plus de « la » clé d'API :
 * chaque site a sa base, donc sa table `User`, donc sa propre clé. Lire la
 * configuration depuis `process.env` au chargement du module — ce que faisait ce
 * fichier — reviendrait à écrire dans le site par défaut quel que soit le tenant
 * traité, c'est-à-dire à mélanger les données des clients.
 *
 * La cible est donc un PARAMÈTRE, résolu par `lib/tenancy/frappe-target.ts` à
 * partir du tenant de l'opération. Aucune valeur par défaut n'est prévue ici :
 * un appelant qui oublie la cible ne compile pas.
 */

import { calendrierFerme, nomCalendrier } from "@/lib/rh/jours-feries";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { frappeBaseUrl } from "@/lib/frappe-base-url";

/** Délai au-delà duquel on considère Frappe injoignable plutôt que lent. */
const TIMEOUT_MS = 10_000;

/**
 * Délai des opérations qui attendent un SERVEUR TIERS, et non Frappe.
 *
 * ⚠️  Deux appels sortent du cadre des dix secondes, et pour la même raison :
 *     Frappe y attend un serveur qui ne nous appartient pas.
 *
 *       • enregistrer un `Email Account` ouvre une connexion IMAP PUIS une
 *         connexion SMTP chez l'hébergeur du client, à chaque sauvegarde —
 *         même quand on ne change qu'un libellé, parce qu'un champ `Password`
 *         relu vaut `'*****'` et non le mot de passe, ce qui fait re-tester ;
 *       • envoyer avec `now: 1` remet le message au serveur SMTP dans la
 *         requête, une fois PAR destinataire.
 *
 *     Abandonner à dix secondes ne les annule pas : notre `AbortController`
 *     coupe NOTRE attente, la transaction Python continue, valide et commite.
 *     L'utilisateur voit une erreur, réessaie — et le message part deux fois,
 *     ou la boîte existe déjà chez Frappe alors que notre base l'ignore.
 */
const TIMEOUT_TIERS_MS = 45_000;

export class FrappeWriteError extends Error {
  readonly status: number;
  /** Vrai si un nouvel essai a une chance d'aboutir (panne, timeout, 5xx). */
  readonly retryable: boolean;

  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.name = "FrappeWriteError";
    this.status = status;
    this.retryable = retryable;
  }
}

/**
 * La configuration MINIMALE est-elle là ?
 *
 * Ne dit rien des clés par tenant, qui vivent en base : seulement que le
 * launcher sait où joindre Frappe. Le worker s'en sert pour ne pas réserver de
 * lot quand rien ne peut aboutir.
 */
export function isServiceWriteConfigured(): boolean {
  return Boolean(
    frappeBaseUrl(),
  );
}

/** Message d'explication unique, pour ne pas le dupliquer sur chaque appelant. */
export function serviceWriteConfigHint(): string {
  if (!isServiceWriteConfigured()) {
    return (
      "FRAPPE_INTERNAL_URL absent : le launcher ne sait pas où joindre Frappe, " +
      "aucune opération de la file ne peut aboutir."
    );
  }
  return "";
}

async function request<T>(
  target: FrappeTarget,
  path: string,
  method: "POST" | "PUT" | "GET" | "DELETE",
  body?: unknown,
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  if (!target.baseUrl || !target.apiKey || !target.apiSecret) {
    // Non-rejouable : réessayer sans clé ne servirait à rien.
    throw new FrappeWriteError(
      target.site
        ? `Identifiants d'API manquants pour le site ${target.site}.`
        : "FRAPPE_API_KEY / FRAPPE_API_SECRET absents pour le site par défaut.",
      0,
      false,
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    Authorization: `token ${target.apiKey}:${target.apiSecret}`,
  };

  // Désigne le site visé. Le launcher joint Frappe par son nom de conteneur :
  // l'en-tête `Host` désignerait le conteneur, pas le site.
  if (target.site) headers["X-Frappe-Site-Name"] = target.site;

  let response: Response;
  try {
    response = await fetch(`${target.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (err) {
    // Panne réseau ou timeout : rejouable.
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new FrappeWriteError(
      aborted
        ? `Frappe n'a pas répondu en ${Math.round(timeoutMs / 1000)} s.`
        : "Frappe injoignable.",
      0,
      true,
    );
  } finally {
    clearTimeout(timer);
  }

  const payload = (await response.json().catch(() => null)) as
    | { data?: T; exception?: string; message?: string }
    | null;

  if (!response.ok) {
    // 4xx = requête invalide ou droits insuffisants : rejouer à l'identique
    // donnera le même résultat. 5xx et 429 = incident passager, rejouable.
    //
    // ── ⚠️  LE 404 EST L'EXCEPTION, ET ELLE A COÛTÉ UNE VRAIE PANNE ─────────
    //
    // « Le document n'existe pas » se lit naturellement comme définitif. Il ne
    // l'est pas chez nous : la file écrit sur des documents que NOUS créons, et
    // les deux opérations ne sont pas ordonnées entre elles.
    //
    // Mesuré en production le 03/09/2026 : trois `update_app_roles` mis en file
    // à 09:29:43, 46 et 48, pour un compte Frappe créé à 09:30:01. Les trois ont
    // reçu un 404 parfaitement légitime — l'utilisateur n'existait pas ENCORE —
    // et ont été classés définitifs après UNE tentative, alors que leur budget
    // en annonçait huit. Résultat : les droits d'un salarié n'ont jamais été
    // appliqués, et personne n'a rien vu passer sinon une santé « dégradée ».
    //
    // Le recul exponentiel rend l'erreur bénigne dans l'autre sens : un
    // document réellement absent est réessayé huit fois sur une heure, puis
    // abandonné. Huit lignes de journal contre des droits perdus en silence.
    const retryable =
      response.status >= 500 || response.status === 429 || response.status === 404;
    const detail = payload?.exception ?? payload?.message ?? "";
    throw new FrappeWriteError(
      `Frappe a répondu ${response.status}${detail ? ` — ${detail.slice(0, 300)}` : ""}`,
      response.status,
      retryable,
    );
  }

  // ⚠️  ON REND LE CONTENU DÉBALLÉ, pas l'enveloppe.
  //
  //     Frappe répond `{"data": <document ou tableau>}` sur /api/resource, et
  //     `{"message": <valeur>}` sur /api/method. Cette ligne retire l'enveloppe
  //     `data` une bonne fois : l'appelant reçoit le document, la liste, ou la
  //     valeur — jamais `{data: …}`.
  //
  //     Quatre appelants l'ignoraient et refaisaient `body.data`. Sur un tableau,
  //     `.data` vaut `undefined` : `listDocsOnTarget` rendait `[]` À TOUS LES
  //     COUPS, `getDocOnTarget` `null`, `createDocOnTarget` la chaîne vide, et
  //     l'index des comptes comptables restait vide.
  //
  //     Rien ne plantait, rien ne se journalisait. Pire : ces trois valeurs sont
  //     exactement les replis « pas de donnée » du module messagerie, de sorte
  //     que chaque garde écrite pour ne rien inventer absorbait la panne et la
  //     présentait comme un état normal — boîte de réception vide, comptes
  //     « introuvables sur le serveur », sonde d'ordonnanceur muette.
  //
  //     Le paramètre de type `T` doit donc décrire le CONTENU (`Ligne[]`,
  //     `{name: string}`), jamais `{data: …}`. Un `T` qui porte encore `data`
  //     est le signe du défaut.
  return (payload?.data ?? payload) as T;
}

export interface FrappeUserSpec {
  /**
   * Modules Frappe à masquer dans la barre latérale.
   *
   * Posé dès la CRÉATION : sans cela, le tout premier écran du client est la
   * liste complète des 36 modules d'ERPNext, et la correction n'arriverait
   * qu'au prochain changement de rôles.
   */
  blockedModules?: string[];
  email: string;
  firstName: string;
  /** Rôles Frappe à attribuer (`Sales Manager`, `HR User`, …). */
  roles: string[];
  /** Mot de passe initial. Absent → le compte existe sans pouvoir se connecter. */
  password?: string;
}

/** Vrai si l'utilisateur existe déjà dans Frappe. */
/**
 * Crée un document SUR UNE CIBLE EXPLICITE, et rend son nom.
 *
 * ── Pourquoi celle-ci existe, alors que `createDoc` existe déjà ─────────────
 *
 * `createDoc` (lib/frappe-server) déduit le site de la REQUÊTE HTTP en cours.
 * C'est juste dans une route servie sur le sous-domaine d'un client. Ça ne l'est
 * pas dans le worker de synchronisation : là, il n'y a pas de requête d'un
 * client, l'hôte est celui du conteneur, et la déduction retombe sur le site par
 * défaut — donc sur le site PARTAGÉ, avec la clé globale, qui y est valide.
 * Les fiches d'un client atterrissaient alors dans la base d'un autre, et
 * l'opération était marquée `done`.
 *
 * Ici le site et la clé viennent de la cible du tenant, jamais du contexte.
 */
export async function createDocOnTarget(
  target: FrappeTarget,
  doctype: string,
  values: Record<string, unknown>,
): Promise<string> {
  const doc = await request<{ name?: string } | null>(
    target,
    `/api/resource/${encodeURIComponent(doctype)}`,
    "POST",
    values,
  );
  return doc?.name ?? "";
}

/**
 * Liste des documents d'un doctype SUR UNE CIBLE EXPLICITE.
 *
 * ── Pourquoi un chemin de service pour LIRE ─────────────────────────────────
 *
 * `lib/erp/api.ts` lit depuis le navigateur avec le cookie du client, et c'est
 * la bonne voie partout où les permissions d'ERPNext font le travail.
 *
 * `Email Account` n'en fait pas partie : Frappe le réserve au System Manager.
 * Un salarié — qui ne l'est pas — ne peut donc pas lire la fiche de sa PROPRE
 * boîte. Lui accorder le doctype lui donnerait au passage toutes les boîtes de
 * l'entreprise, y compris celles de ses collègues. La lecture passe donc par
 * ici, filtrée en amont par `lib/mail/visibilite.ts`.
 *
 * @param filtres Filtres Frappe, sérialisés en JSON dans la requête.
 */
export async function listDocsOnTarget<T>(
  target: FrappeTarget,
  doctype: string,
  params: {
    fields: string[];
    filters?: unknown;
    limit?: number;
    /** Ex. « communication_date desc ». À poser dès qu'on affiche « les N derniers ». */
    orderBy?: string;
    /** Décalage, pour paginer. */
    offset?: number;
    /**
     * Filtres combinés en OU, en plus des `filters` combinés en ET.
     *
     * ⚠️  Frappe assemble les deux en `AND(filters) AND OR(orFilters)`. Un
     *     filtre de cloisonnement — « uniquement les boîtes de cette
     *     personne » — n'a donc RIEN à faire ici : il deviendrait une
     *     alternative parmi d'autres, et une recherche rendrait les messages
     *     de toute l'entreprise. Le cloisonnement reste dans `filters`.
     */
    orFilters?: unknown;
    /**
     * Le doctype PARENT, quand on interroge une table enfant.
     *
     * ⚠️  Sans lui, `/api/resource/Timesheet Detail` refuse : Frappe interdit
     *     par principe de lire une table enfant hors de son parent, pour que les
     *     permissions du parent s'appliquent. C'est le seul moyen d'obtenir une
     *     somme par affaire en UN appel plutôt qu'en relisant chaque feuille.
     */
    parent?: string;
  },
): Promise<T[]> {
  const q = new URLSearchParams({
    fields: JSON.stringify(params.fields),
    limit_page_length: String(params.limit ?? 100),
  });
  if (params.filters !== undefined) q.set("filters", JSON.stringify(params.filters));

  // ── LE TRI N'EST PAS FACULTATIF, ET IL N'EXISTE PAS PAR DÉFAUT ────────────
  //
  // ⚠️  Contrairement à ce que tout le monde croit — et à ce qu'un commentaire
  //     de ce dépôt affirmait — Frappe ne trie PAS par `modified` quand on
  //     n'envoie pas `order_by`. `DatabaseQuery.execute` a bien un défaut, mais
  //     `frappe.client.get_list`, SEUL chemin de l'API REST, lui passe
  //     explicitement `order_by=None`, ce qui tombe dans une branche où l'ordre
  //     reste la chaîne vide. Le SGBD rend alors les lignes dans l'ordre qui
  //     l'arrange.
  //
  //     Conséquence : une limite sans tri n'est pas « les N plus récents », c'est
  //     un ÉCHANTILLON ARBITRAIRE de N lignes. Trier en mémoire après coup ne
  //     corrige rien — on trie proprement le mauvais échantillon.
  if (params.orderBy) q.set("order_by", params.orderBy);
  if (params.offset) q.set("limit_start", String(params.offset));
  if (params.orFilters !== undefined) q.set("or_filters", JSON.stringify(params.orFilters));
  if (params.parent) q.set("parent", params.parent);

  const lignes = await request<T[] | null>(
    target,
    `/api/resource/${encodeURIComponent(doctype)}?${q.toString()}`,
    "GET",
  );
  // `Array.isArray` et non `?? []` : si Frappe rendait un jour autre chose
  // qu'une liste, la retomber sur une liste vide vaut mieux qu'un `.map` qui
  // explose dans un composant, loin d'ici.
  return Array.isArray(lignes) ? lignes : [];
}

/**
 * Appelle une MÉTHODE Frappe sur une cible explicite.
 *
 * ── Pourquoi cette primitive manquait ───────────────────────────────────────
 *
 * Le module n'exposait que `/api/resource`. Or tout l'envoi d'e-mail passe par
 * `/api/method/frappe.core.doctype.communication.email.make` — impossible à
 * atteindre autrement.
 *
 * Frappe répond `{"message": <valeur>}` sur ce chemin ; `request` déballe la
 * clé `data`, absente ici, et rend donc l'objet entier. On extrait `message`.
 */
export async function callMethodOnTarget<T>(
  target: FrappeTarget,
  method: string,
  args: Record<string, unknown>,
  options: { attendTiers?: boolean } = {},
): Promise<T> {
  const corps = await request<{ message?: T } | T>(
    target,
    `/api/method/${encodeURIComponent(method)}`,
    "POST",
    args,
    options.attendTiers ? TIMEOUT_TIERS_MS : TIMEOUT_MS,
  );
  return (corps as { message?: T })?.message ?? (corps as T);
}

/**
 * Récupère un fichier de Frappe EN FLUX, sans le charger en mémoire.
 *
 * ── Pourquoi pas `request` ──────────────────────────────────────────────────
 *
 * `request` fait `response.json()`. Sur une pièce jointe de 20 Mo, cela produit
 * une chaîne invalide et occupe la mémoire du conteneur. Ici on rend la réponse
 * brute : l'appelant relaie le corps sans jamais le matérialiser.
 *
 * ⚠️  Le chemin doit être PERCENT-ENCODÉ par l'appelant. Frappe n'assainit le
 *     nom de fichier que de `/ \ % ? #` — les espaces, accents, points-virgules
 *     et guillemets survivent dans `file_url`, et `download_private_file`
 *     compare `request.path`, que Werkzeug a déjà décodé. Un espace brut ne
 *     produit pas une erreur lisible : la requête est simplement invalide.
 *
 * ⚠️  ET LE `?fid=` EST OBLIGATOIRE. Frappe déduplique par `content_hash` :
 *     plusieurs `File` partagent délibérément un même `file_url`. Sans `fid`,
 *     `find_file_by_url` rend le PREMIER que l'appelant peut lire — donc un
 *     fichier plausible, jamais une erreur. Le défaut serait invisible.
 */
export async function fetchFileOnTarget(
  target: FrappeTarget,
  fileUrl: string,
  fileName: string,
  enTetes: { range?: string | null; ifNoneMatch?: string | null } = {},
): Promise<Response> {
  if (!target.baseUrl || !target.apiKey || !target.apiSecret) {
    throw new FrappeWriteError("Identifiants d'API manquants.", 0, false);
  }
  const chemin = fileUrl
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  const q = new URLSearchParams({ fid: fileName });

  const headers: Record<string, string> = {
    Authorization: `token ${target.apiKey}:${target.apiSecret}`,
  };
  if (target.site) headers["X-Frappe-Site-Name"] = target.site;
  // Relayés pour que le navigateur puisse reprendre un téléchargement
  // interrompu et remettre en cache sans retransférer les octets.
  if (enTetes.range) headers["Range"] = enTetes.range;
  if (enTetes.ifNoneMatch) headers["If-None-Match"] = enTetes.ifNoneMatch;

  const reponse = await fetch(`${target.baseUrl}${chemin}?${q.toString()}`, {
    method: "GET",
    headers,
    cache: "no-store",
  });
  if (!reponse.ok && reponse.status !== 206 && reponse.status !== 304) {
    throw new FrappeWriteError(
      `Le fichier n'a pas pu être lu (${reponse.status}).`,
      reponse.status,
      reponse.status >= 500,
    );
  }
  return reponse;
}

/** Le temps laissé à Frappe pour mettre en page un PDF. */
const PDF_TIMEOUT_MS = 60_000;

/**
 * Frappe a répondu 200, mais pas par un PDF : c'est CE document qui ne sort
 * pas, pas Frappe qui est en panne. Une classe à part pour que l'appelant
 * puisse le savoir sans lire un message.
 */
export class PdfIllisible extends FrappeWriteError {
  constructor() {
    super("Le PDF rendu par Frappe n'en est pas un.", 502, true);
    this.name = "PdfIllisible";
  }
}

/**
 * Le PDF d'un document, rendu par Frappe au format d'impression donné.
 *
 * C'est le rendu que `communication.email.make` joint lui-même quand on lui
 * passe `print_format`. Une boîte qui n'envoie pas par Frappe (Microsoft 365,
 * `lib/mail/envoi-microsoft.ts`) doit aller le chercher pour le joindre.
 *
 * ⚠️  Une réponse 200 qui n'est PAS un PDF est un refus : Frappe répond parfois
 *     par une page d'erreur en HTML, et la joindre sous le nom « devis.pdf »
 *     ferait partir chez le client un fichier illisible.
 */
export async function fetchPdfOnTarget(
  target: FrappeTarget,
  doctype: string,
  name: string,
  format = "Standard",
): Promise<Buffer> {
  if (!target.baseUrl || !target.apiKey || !target.apiSecret) {
    throw new FrappeWriteError("Identifiants d'API manquants.", 0, false);
  }
  const q = new URLSearchParams({ doctype, name, format, no_letterhead: "0" });
  const headers: Record<string, string> = {
    Authorization: `token ${target.apiKey}:${target.apiSecret}`,
  };
  if (target.site) headers["X-Frappe-Site-Name"] = target.site;

  // ⚠️  Borné : la mise en page d'un PDF peut ne jamais revenir (un modèle
  //     d'impression qui appelle une image injoignable). Sans borne, l'envoi
  //     d'un devis — ou toute une passe de rangement — attendrait pour toujours.
  const controleur = new AbortController();
  const minuterie = setTimeout(() => controleur.abort(), PDF_TIMEOUT_MS);
  let reponse: Response;
  let octets: Buffer;
  try {
    reponse = await fetch(
      `${target.baseUrl}/api/method/frappe.utils.print_format.download_pdf?${q.toString()}`,
      { method: "GET", headers, cache: "no-store", signal: controleur.signal },
    );
    if (!reponse.ok) {
      throw new FrappeWriteError(
        `Le PDF n'a pas pu être produit (${reponse.status}).`,
        reponse.status,
        reponse.status >= 500,
      );
    }
    // Le corps aussi sous la borne : les en-têtes peuvent arriver, et la suite jamais.
    octets = Buffer.from(await reponse.arrayBuffer());
  } catch (err) {
    if (err instanceof FrappeWriteError) throw err;
    const interrompu = err instanceof Error && err.name === "AbortError";
    throw new FrappeWriteError(
      interrompu ? `Frappe n'a pas rendu le PDF en ${Math.round(PDF_TIMEOUT_MS / 1000)} s.` : "Frappe injoignable.",
      0,
      true,
    );
  } finally {
    clearTimeout(minuterie);
  }
  // « %PDF- » : les cinq premiers octets de tout fichier PDF.
  if (octets.subarray(0, 5).toString("latin1") !== "%PDF-") throw new PdfIllisible();
  return octets;
}

/**
 * Lit UN document sur une cible explicite — y compris un doctype « Single ».
 *
 * Un Single (System Settings, Global Defaults…) n'a qu'une instance, nommée
 * comme son doctype. `listDocsOnTarget` ne sait pas les lire : ils n'ont pas de
 * table de lignes.
 */
export async function getDocOnTarget<T>(
  target: FrappeTarget,
  doctype: string,
  name: string,
  fields?: string[],
): Promise<T | null> {
  const q = fields ? `?fields=${encodeURIComponent(JSON.stringify(fields))}` : "";
  try {
    const doc = await request<T | null>(
      target,
      `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}${q}`,
      "GET",
    );
    return doc ?? null;
  } catch (err) {
    if (err instanceof FrappeWriteError && err.status === 404) return null;
    throw err;
  }
}

/** Met à jour un document SUR UNE CIBLE EXPLICITE. */
export async function updateDocOnTarget(
  target: FrappeTarget,
  doctype: string,
  name: string,
  values: Record<string, unknown>,
): Promise<void> {
  await request(
    target,
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`,
    "PUT",
    values,
  );
}

/**
 * Supprime un document SUR UNE CIBLE EXPLICITE.
 *
 * ⚠️  Un 404 est traité comme un succès, à dessein. Le seul appelant est la
 *     suppression d'une boîte mail : si la fiche Frappe a déjà disparu — purge
 *     manuelle, site recréé — refuser laisserait une ligne orpheline dans notre
 *     base, que l'utilisateur ne pourrait plus jamais retirer. L'état visé est
 *     « ce document n'existe pas », et il est atteint.
 */
export async function deleteDocOnTarget(
  target: FrappeTarget,
  doctype: string,
  name: string,
): Promise<void> {
  try {
    await request(
      target,
      `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`,
      "DELETE",
    );
  } catch (err) {
    if (err instanceof FrappeWriteError && err.status === 404) return;
    throw err;
  }
}

export async function frappeUserExists(
  target: FrappeTarget,
  email: string,
): Promise<boolean> {
  try {
    await request(target, `/api/resource/User/${encodeURIComponent(email)}`, "GET");
    return true;
  } catch (err) {
    if (err instanceof FrappeWriteError && err.status === 404) return false;
    throw err;
  }
}

/**
 * Crée l'utilisateur dans Frappe, ou complète celui qui existe déjà.
 *
 * Idempotent : le worker de retry peut rejouer l'opération sans créer de doublon
 * ni échouer sur un « déjà existant ».
 */
export async function upsertFrappeUser(
  target: FrappeTarget,
  spec: FrappeUserSpec,
): Promise<void> {
  const exists = await frappeUserExists(target, spec.email);

  const doc: Record<string, unknown> = {
    email: spec.email,
    first_name: spec.firstName,
    ...(spec.blockedModules
      ? { block_modules: spec.blockedModules.map((module) => ({ module })) }
      : {}),
    // `System User` est nécessaire pour accéder à /app et /crm ; un
    // `Website User` serait créé sans accès au Desk.
    user_type: "System User",
    enabled: 1,
    send_welcome_email: 0,
    // ── UNE SEULE SESSION PAR COMPTE ────────────────────────────────────────
    //
    // NØDE OS est facturé au siège. Sans cette limite, trois personnes
    // partagent un identifiant et consomment trois places pour le prix d'une :
    // le plafond de sièges compterait alors des comptes, pas des personnes.
    //
    // Le défaut de Frappe est 2 — pensé pour « un ordinateur + un téléphone ».
    // La valeur est posée à CHAQUE écriture (création comme mise à jour), donc
    // un compte antérieur à cette règle est corrigé au premier rejeu.
    //
    // ⚠️  Ce champ ne suffit pas seul : `System Settings.deny_multiple_sessions`
    //     doit aussi être actif, sinon Frappe ne compte jamais les sessions.
    //     Il est posé par le créateur de sites (`enforce_single_session`).
    simultaneous_sessions: 1,
    roles: spec.roles.map((role) => ({ role })),
  };

  if (spec.password) doc.new_password = spec.password;

  if (exists) {
    // On ne réécrit pas le mot de passe d'un compte existant : ce serait écraser
    // celui que l'utilisateur a peut-être déjà changé.
    delete doc.new_password;
    await request(target, `/api/resource/User/${encodeURIComponent(spec.email)}`, "PUT", doc);
  } else {
    await request(target, "/api/resource/User", "POST", doc);
  }
}

/**
 * Pose un nouveau mot de passe sur un compte EXISTANT.
 *
 * ── Pourquoi `upsertFrappeUser` ne peut pas servir ──────────────────────────
 *
 * Il supprime délibérément `new_password` dès que le compte existe — sans quoi
 * chaque rejeu de la file de synchronisation réécrirait le mot de passe initial
 * par-dessus celui que l'utilisateur a choisi. C'est la bonne règle pour lui, et
 * elle rend justement la réinitialisation impossible par ce chemin.
 *
 * Il réécrit aussi `roles` à chaque appel : l'emprunter avec une liste vide
 * dépouillerait l'utilisateur de tous ses accès. Il retrouverait son mot de
 * passe et perdrait son espace.
 *
 * D'où cette fonction, qui n'envoie QUE le champ concerné.
 *
 * ⚠️  Aucun contrôle d'identité ici. L'appelant DOIT avoir prouvé que la
 *     personne a le droit de changer ce mot de passe — jeton de
 *     réinitialisation consommé, ou session en cours.
 */
export async function setFrappeUserPassword(
  target: FrappeTarget,
  email: string,
  password: string,
): Promise<void> {
  await request(target, `/api/resource/User/${encodeURIComponent(email)}`, "PUT", {
    new_password: password,
  });
}

/** Remplace l'ensemble des rôles d'un utilisateur Frappe. */
export async function setFrappeUserRoles(
  target: FrappeTarget,
  email: string,
  roles: string[],
  blockedModules?: string[],
): Promise<void> {
  const doc: Record<string, unknown> = {
    roles: roles.map((role) => ({ role })),
  };

  // ── Barre latérale réduite au forfait ─────────────────────────────────────
  //
  // `block_modules` est la table que Frappe consulte pour filtrer les espaces
  // de travail (`frappe/desk/desktop.py`). Sans elle, un client venu ouvrir ses
  // RH voyait les 36 modules d'ERPNext — Site Web, Workflow, Intégrations,
  // Personnalisations avancées comprises.
  //
  // Écrit à CHAQUE mise à jour de rôles, donc recalculé à chaque changement de
  // forfait : une montée débloque, une rétrogradation rebloque.
  //
  // `undefined` (et non `[]`) laisse le champ intact — utile pour un appel qui
  // ne concerne que les rôles.
  if (blockedModules) {
    doc.block_modules = blockedModules.map((module) => ({ module }));
  }

  await request(target, `/api/resource/User/${encodeURIComponent(email)}`, "PUT", doc);
}

/**
 * Active ou désactive un compte Frappe, sans jamais le supprimer.
 *
 * ── Pourquoi on ne supprime PAS ────────────────────────────────────────────
 *
 * ⚠️  Un compte Frappe supprimé emporte ou orpheline tout ce qu'il a signé :
 *     documents créés, communications, écritures. Un salarié qui part laisse
 *     derrière lui des devis et des factures qui doivent rester attribués — la
 *     comptabilité l'exige, et la reconstitution est impossible.
 *
 *     Désactiver ferme l'accès et libère le siège ; c'est tout ce qu'on veut,
 *     et c'est réversible. Le retrait d'un collaborateur est un geste que l'on
 *     regrette parfois le lendemain.
 */
export async function setFrappeUserEnabled(
  target: FrappeTarget,
  email: string,
  actif: boolean,
): Promise<void> {
  await request(target, `/api/resource/User/${encodeURIComponent(email)}`, "PUT", {
    enabled: actif ? 1 : 0,
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Société ERPNext et cloisonnement
// ═══════════════════════════════════════════════════════════════════════════

export interface CompanySpec {
  /** Raison sociale. Sert aussi de `name` du document. */
  companyName: string;
  /** Abréviation ERPNext (préfixe des écritures comptables). 2 à 5 caractères. */
  abbr: string;
  country: string;
  currency: string;
  /** Secteur d'activité déclaré à l'inscription. */
  domain?: string;
}

/**
 * Abréviation ERPNext dérivée de la raison sociale.
 *
 * ERPNext l'exige et l'utilise comme préfixe des numéros de pièces. Elle doit
 * être courte et stable — la dériver du nom évite de la demander à
 * l'utilisateur, qui n'a aucune raison de savoir ce que c'est.
 */
export function deriveAbbr(companyName: string): string {
  const words = companyName
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return "CO";

  // Plusieurs mots → initiales. Un seul mot → ses premières lettres.
  const abbr =
    words.length > 1
      ? words.map((w) => w[0]).join("").slice(0, 5)
      : words[0].slice(0, 5);

  return abbr.length >= 2 ? abbr : `${abbr}O`;
}

/**
 * Référentiel comptable à appliquer à la création de la société.
 *
 * ── Le défaut d'ERPNext est américain ───────────────────────────────────────
 *
 * Sans `chart_of_accounts`, ERPNext installe son plan « Standard » : 81 comptes
 * en ANGLAIS et SANS NUMÉRO — « Write Off », « Utility Expenses », « Stock
 * Received But Not Billed ». Constaté sur les deux sites existants, dont le
 * `country` valait pourtant « France » : ce champ pilote la TVA et les fuseaux,
 * pas le plan comptable.
 *
 * Un expert-comptable français ne peut rien faire d'un tel plan, et un
 * dirigeant n'y reconnaît aucun de ses comptes. On impose donc le PCG.
 *
 * ── Pourquoi la version 2025 ────────────────────────────────────────────────
 *
 * Le plan comptable général a été refondu au 1er janvier 2025. C'est le
 * référentiel en vigueur ; livrer l'ancien à un client qui ouvre son ERP
 * aujourd'hui l'obligerait à migrer plus tard, écritures à l'appui.
 *
 * ⚠️  Ce choix ne vaut qu'à la CRÉATION. Une société existante conserve son
 *     plan : ERPNext ne sait pas en changer une fois des écritures passées, et
 *     le rattrapage des sites déjà provisionnés a été fait à la main.
 */
function planComptablePour(pays: string): string | null {
  const parPays: Record<string, string> = {
    France: "France - Plan Comptable General 2025 avec code",
  };
  return parPays[pays] ?? null;
}

/** Vrai si la société existe déjà dans ERPNext. */
export async function frappeCompanyExists(
  target: FrappeTarget,
  companyName: string,
): Promise<boolean> {
  try {
    await request(target, `/api/resource/Company/${encodeURIComponent(companyName)}`, "GET");
    return true;
  } catch (err) {
    if (err instanceof FrappeWriteError && err.status === 404) return false;
    throw err;
  }
}

/**
 * Crée la société du tenant dans ERPNext, si elle n'existe pas.
 *
 * Sans société, `/app` est inutilisable : ERPNext ouvre son assistant de
 * configuration, auquel un rôle limité n'a pas droit. C'est le « Not permitted »
 * documenté dans le README.
 *
 * Idempotent : une société déjà présente est laissée telle quelle. On ne
 * réécrit PAS ses champs — le client a pu les ajuster dans l'ERP, et
 * l'onboarding n'a pas à écraser ses réglages à chaque rejeu de la file.
 */
export async function upsertFrappeCompany(
  target: FrappeTarget,
  spec: CompanySpec,
): Promise<string> {
  if (await frappeCompanyExists(target, spec.companyName)) {
    return spec.companyName;
  }

  const doc: Record<string, unknown> = {
    company_name: spec.companyName,
    abbr: spec.abbr,
    default_currency: spec.currency,
    country: spec.country,
  };

  const plan = planComptablePour(spec.country);
  if (plan) doc.chart_of_accounts = plan;

  if (spec.domain) doc.domain = spec.domain;

  try {
    await request(target, "/api/resource/Company", "POST", doc);
  } catch (err) {
    // Course entre deux exécutions de la file, ou abréviation déjà prise :
    // si la société existe désormais, l'objectif est atteint.
    if (err instanceof FrappeWriteError && err.status === 409) {
      if (await frappeCompanyExists(target, spec.companyName)) return spec.companyName;
    }
    throw err;
  }

  return spec.companyName;
}

// ═══════════════════════════════════════════════════════════════════════════
// Modèles de TVA
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Taux de TVA à provisionner, par pays.
 *
 * `compte` est le NUMÉRO du compte de TVA collectée au plan comptable. On ne
 * met pas le nom complet : ERPNext le compose avec l'abréviation de la société
 * (« 445720 - TVA 20% Collectée - NT »), qui change d'un tenant à l'autre.
 */
interface TauxTva {
  /** Titre du modèle, tel que le client le verra. */
  titre: string;
  taux: number;
  /** Numéro du compte de TVA collectée. Absent = modèle sans ligne de taxe. */
  compte?: string;
  /** Le modèle proposé par défaut sur les nouveaux documents. */
  defaut?: boolean;
}

/**
 * ── Pourquoi ce provisionnement est indispensable ───────────────────────────
 *
 * Sans modèle de taxe, ERPNext crée les devis et les factures à 0 % de TVA,
 * SANS RIEN SIGNALER : le total TTC est égal au total HT et le document part
 * chez le client. Constaté le 31/08/2026 sur un tenant en service — le premier
 * devis émis, 2 600 €, ne portait aucune TVA. Une facture française sans TVA
 * collectée n'est pas seulement fausse, elle est irrégulière.
 *
 * Le plan comptable français d'ERPNext fournit bien les comptes 4457xx ; ce
 * sont les MODÈLES qui manquent, et eux seuls font le lien entre un taux et un
 * compte.
 *
 * ⚠️  Les taux ci-dessous sont ceux en vigueur en France. Ils ne sont posés
 *     qu'à la création : un client qui ajuste ou supprime un modèle le garde.
 */
const TVA_PAR_PAYS: Record<string, TauxTva[]> = {
  France: [
    { titre: "TVA 20 %", taux: 20, compte: "445720", defaut: true },
    { titre: "TVA 10 %", taux: 10, compte: "445710" },
    { titre: "TVA 5,5 %", taux: 5.5, compte: "445755" },
    { titre: "TVA 2,1 %", taux: 2.1, compte: "445721" },
    // Franchise en base, exportations, prestations intracommunautaires : pas de
    // ligne de taxe du tout, plutôt qu'une ligne à 0 % qui polluerait le
    // document d'un compte de TVA jamais mouvementé.
    { titre: "Exonéré de TVA", taux: 0 },
  ],
};

/** Comptes non-groupes de la société, indexés par numéro. */
async function comptesParNumero(
  target: FrappeTarget,
  companyName: string,
): Promise<Map<string, string>> {
  const params = new URLSearchParams({
    filters: JSON.stringify([
      ["company", "=", companyName],
      ["is_group", "=", 0],
      ["account_number", "like", "4457%"],
    ]),
    fields: JSON.stringify(["name", "account_number"]),
    limit_page_length: "50",
  });
  // ⚠️  Ce `request` rend déjà la LISTE. Le `corps?.data` d'origine valait donc
  //     toujours `undefined`, l'index restait vide, et les modèles de TVA
  //     partaient sans compte comptable — sans la moindre erreur.
  const corps = await request<{ name: string; account_number: string }[] | null>(
    target,
    `/api/resource/Account?${params.toString()}`,
    "GET",
  );
  const index = new Map<string, string>();
  for (const compte of Array.isArray(corps) ? corps : []) {
    if (compte.account_number) index.set(compte.account_number, compte.name);
  }
  return index;
}

/**
 * Crée les modèles de TVA de la société, si le pays en déclare.
 *
 * Idempotent, et volontairement appelé HORS du court-circuit d'existence de
 * `upsertFrappeCompany` : les tenants provisionnés avant l'ajout de cette
 * fonction ont une société mais aucun modèle, et c'est ce rejeu qui les
 * rattrape.
 *
 * Ne lève jamais : une TVA absente doit se voir dans les écrans, pas faire
 * échouer un provisionnement qui a par ailleurs réussi. Un échec est signalé à
 * l'appelant par le nombre de modèles créés.
 */
export async function ensureSalesTaxTemplates(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<number> {
  const taux = TVA_PAR_PAYS[spec.country];
  if (!taux?.length) {
    // Rendre 0 en silence, c'est livrer une société SANS modèle de taxe — donc
    // des devis et des factures à 0 % de TVA que rien ne signale. Le pays est
    // désormais validé en amont (`paysConnu`, provisioning.ts), mais si une
    // valeur inattendue arrivait quand même, elle doit crier.
    console.error(
      `[frappe-sync] aucun barème de TVA pour le pays « ${spec.country} » : ` +
        `la société « ${spec.companyName} » est créée SANS modèle de taxe. ` +
        `Ses devis et factures partiront à 0 %.`,
    );
    return 0;
  }

  let comptes: Map<string, string>;
  try {
    comptes = await comptesParNumero(target, spec.companyName);
  } catch (err) {
    // ⚠️  Ce chemin a réellement été emprunté : le compte de service n'avait
    //     aucun rôle comptable et `Account` lui renvoyait 403 (31/08/2026).
    //     Rendre 0 sans rien dire aurait laissé croire le provisionnement
    //     réussi, alors que chaque facture serait partie à 0 % de TVA.
    console.error(
      `[frappe-sync] TVA non provisionnée pour « ${spec.companyName} » : plan comptable illisible.`,
      err,
    );
    return 0;
  }

  // Aucun compte de TVA collectée trouvé : le plan comptable n'est pas celui
  // qu'on attend. Créer le seul modèle « Exonéré » donnerait un espace où la
  // TVA semble gérée alors qu'aucun taux n'est proposable.
  const auMoinsUnTaux = taux.some((t) => t.compte && comptes.has(t.compte));
  if (!auMoinsUnTaux) {
    console.error(
      `[frappe-sync] TVA non provisionnée pour « ${spec.companyName} » : aucun compte de TVA collectée au plan comptable.`,
    );
    return 0;
  }

  let crees = 0;
  for (const t of taux) {
    // Un taux dont le compte manque au plan comptable est SAUTÉ, pas créé sans
    // compte : ERPNext accepterait le modèle et l'écriture comptable échouerait
    // plus tard, à la validation de la facture — au pire moment.
    const compte = t.compte ? comptes.get(t.compte) : undefined;
    if (t.compte && !compte) continue;

    const doc: Record<string, unknown> = {
      title: t.titre,
      company: spec.companyName,
      is_default: t.defaut ? 1 : 0,
      taxes: compte
        ? [
            {
              charge_type: "On Net Total",
              account_head: compte,
              description: t.titre,
              rate: t.taux,
            },
          ]
        : [],
    };

    try {
      await request(target, "/api/resource/Sales Taxes and Charges Template", "POST", doc);
      crees += 1;
    } catch (err) {
      // 409 = le modèle existe déjà : c'est l'état recherché, on continue.
      if (err instanceof FrappeWriteError && err.status === 409) continue;
      // Toute autre panne : on abandonne la série. Réessayer les suivants sur
      // une base qui refuse n'apporterait rien, et la file rejouera.
      console.error(
        `[frappe-sync] modèle de TVA « ${t.titre} » refusé pour « ${spec.companyName} ».`,
        err,
      );
      break;
    }
  }
  return crees;
}

// ═══════════════════════════════════════════════════════════════════════════
// Les invariants comptables d'une société — ce que l'assistant d'ERPNext
// poserait, et que personne ne posait
// ═══════════════════════════════════════════════════════════════════════════
//
// ── Ce qui a été mesuré le 16/09/2026 sur le site de production ─────────────
//
// La société avait été créée avec le plan comptable français, mais ERPNext
// auto-mappe ses comptes par défaut sur le PREMIER compte de chaque type — et
// dans le PCG, ce premier compte n'est jamais le bon :
//
//     créances   4188 Clients - Intérêts courus        au lieu de 4111
//     dettes     4047 Retenues de garantie              au lieu de 4011
//     banque     5124 Comptes en devises                au lieu de 5121
//     produits   4191 Avances et acomptes reçus         au lieu de 706
//     arrondis   766  Gains de change                   au lieu de 658
//
// La seule facture émise avait débité 4188 et crédité 4191 : une écriture que
// n'importe quel expert-comptable renverrait. Et aucun modèle de TVA n'existait
// — chaque facture serait partie à 0 %. Les deux défauts sont silencieux :
// l'ERP fonctionne, il compte faux.
//
// Ces invariants se VÉRIFIENT à chaque passage — inscription, montée de
// forfait, rejeu de la file — et se réparent d'eux-mêmes. Ils ne lèvent
// jamais : un provisionnement par ailleurs réussi ne doit pas échouer sur eux,
// mais leur échec doit se lire dans le journal.

/**
 * Comptes par défaut attendus d'une société française, par numéro du PCG.
 *
 * Plusieurs candidats par rôle, dans l'ordre de préférence : le plan livré par
 * ERPNext varie d'une version à l'autre, et un client peut avoir renuméroté.
 */
const COMPTES_PAR_DEFAUT_PAR_PAYS: Record<string, Record<string, string[]>> = {
  France: {
    default_receivable_account: ["4111", "411"],
    default_payable_account: ["4011", "401"],
    default_bank_account: ["5121", "512"],
    default_cash_account: ["530", "531"],
    default_income_account: ["706", "707", "70"],
    default_expense_account: ["607", "604", "60"],
    round_off_account: ["6588", "658", "6580"],
    write_off_account: ["6541", "654"],
    stock_received_but_not_billed: ["4081", "408"],
  },
};

/** Comptes non-groupes de la société, indexés par numéro. */
async function comptesDeLaSociete(
  target: FrappeTarget,
  companyName: string,
): Promise<Map<string, string>> {
  const comptes = await listDocsOnTarget<{ name: string; account_number: string }>(
    target,
    "Account",
    {
      fields: ["name", "account_number"],
      filters: [["company", "=", companyName], ["is_group", "=", 0]],
      limit: 2000,
      orderBy: "name asc",
    },
  );
  const index = new Map<string, string>();
  for (const c of comptes) if (c.account_number) index.set(String(c.account_number), c.name);
  return index;
}

/**
 * Pose les comptes par défaut de la société, s'ils sont encore ceux de
 * l'auto-mappage.
 *
 * ⚠️  Une société qui a déjà PASSÉ des écritures garde ses défauts : les
 *     changer après coup ferait imputer deux factures identiques sur deux
 *     comptes différents, ce qui est pire que le mauvais compte tenu avec
 *     constance. Seuls ses défauts VIDES sont alors complétés. Une écriture
 *     annulée ne compte pas — c'est le cas du site de production.
 *
 * Rend le nombre de défauts modifiés.
 */
export async function ensureCompanyDefaults(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<number> {
  const attendus = COMPTES_PAR_DEFAUT_PAR_PAYS[spec.country];
  if (!attendus) return 0;

  const societe = await getDocOnTarget<Record<string, unknown>>(target, "Company", spec.companyName);
  if (!societe) return 0;
  const comptes = await comptesDeLaSociete(target, spec.companyName);
  if (comptes.size === 0) {
    console.error(
      `[frappe-sync] comptes par défaut non posés pour « ${spec.companyName} » : plan comptable vide ou illisible.`,
    );
    return 0;
  }

  const ecritures = await listDocsOnTarget<{ name: string }>(target, "GL Entry", {
    fields: ["name"],
    filters: [["company", "=", spec.companyName], ["is_cancelled", "=", 0]],
    limit: 1,
    orderBy: "name asc",
  });
  const aDejaCompte = ecritures.length > 0;

  const changements: Record<string, string> = {};
  for (const [champ, numeros] of Object.entries(attendus)) {
    const voulu = numeros.map((n) => comptes.get(n)).find(Boolean);
    if (!voulu) continue;
    const actuel = String(societe[champ] ?? "");
    if (actuel === voulu) continue;
    if (actuel && aDejaCompte) continue;
    changements[champ] = voulu;
  }
  if (Object.keys(changements).length === 0) return 0;

  await updateDocOnTarget(target, "Company", spec.companyName, changements);
  console.info(
    `[frappe-sync] « ${spec.companyName} » — comptes par défaut posés : ` +
      Object.entries(changements).map(([k, v]) => `${k} → ${v}`).join(", ") +
      (aDejaCompte ? " (société ayant déjà compté : seuls les défauts vides ont été complétés)" : ""),
  );
  return Object.keys(changements).length;
}

/**
 * TVA DÉDUCTIBLE, pour les factures d'achat.
 *
 * Même logique que la TVA collectée, sur les comptes 4456xx du PCG. Sans ces
 * modèles, une facture d'achat s'enregistre TTC en charges : la TVA payée au
 * fournisseur n'est jamais récupérée, et le résultat est faux d'autant.
 */
const TVA_ACHAT_PAR_PAYS: Record<string, TauxTva[]> = {
  France: [
    { titre: "TVA 20 % déductible", taux: 20, compte: "445620", defaut: true },
    { titre: "TVA 10 % déductible", taux: 10, compte: "445610" },
    { titre: "TVA 5,5 % déductible", taux: 5.5, compte: "445655" },
    { titre: "TVA 2,1 % déductible", taux: 2.1, compte: "445621" },
    { titre: "Sans TVA déductible", taux: 0 },
  ],
};

export async function ensurePurchaseTaxTemplates(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<number> {
  const taux = TVA_ACHAT_PAR_PAYS[spec.country];
  if (!taux?.length) return 0;

  let comptes: Map<string, string>;
  try {
    comptes = await comptesDeLaSociete(target, spec.companyName);
  } catch (err) {
    console.error(`[frappe-sync] TVA déductible non provisionnée pour « ${spec.companyName} » : plan comptable illisible.`, err);
    return 0;
  }
  if (!taux.some((t) => t.compte && comptes.has(t.compte))) {
    console.error(`[frappe-sync] TVA déductible non provisionnée pour « ${spec.companyName} » : aucun compte 4456xx au plan.`);
    return 0;
  }

  // Ce qui existe déjà, par titre : un modèle se nomme `{titre} - {abréviation}`,
  // et le 409 de Frappe ne couvre pas un titre égal sous un autre nom.
  const existants = new Set(
    (
      await listDocsOnTarget<{ title: string }>(target, "Purchase Taxes and Charges Template", {
        fields: ["title"],
        filters: [["company", "=", spec.companyName]],
        limit: 100,
        orderBy: "name asc",
      })
    ).map((t) => t.title),
  );

  let crees = 0;
  for (const t of taux) {
    if (existants.has(t.titre)) continue;
    const compte = t.compte ? comptes.get(t.compte) : undefined;
    if (t.compte && !compte) continue;
    try {
      await request(target, "/api/resource/Purchase Taxes and Charges Template", "POST", {
        title: t.titre,
        company: spec.companyName,
        is_default: t.defaut ? 1 : 0,
        taxes: compte
          ? [{ category: "Total", add_deduct_tax: "Add", charge_type: "On Net Total", account_head: compte, description: t.titre, rate: t.taux }]
          : [],
      });
      crees += 1;
    } catch (err) {
      if (err instanceof FrappeWriteError && err.status === 409) continue;
      console.error(`[frappe-sync] modèle de TVA déductible « ${t.titre} » refusé pour « ${spec.companyName} ».`, err);
      break;
    }
  }
  return crees;
}

/**
 * Tout ce qu'une société doit avoir pour compter juste, en un passage.
 *
 * Appelée à l'inscription ET à chaque montée de forfait ou rejeu, que la
 * société soit neuve ou non : c'est ce qui répare les sites créés avant que
 * ces règles existent. Ne lève jamais.
 */
// ── Les champs de la facturation électronique (17/09/2026) ─────────────────
//
// Une facture électronique se ROUTE par le SIREN de l'acheteur : c'est son
// adresse dans l'annuaire de la réforme. Or ERPNext n'a de champ SIREN ni sur
// `Customer`, ni sur `Supplier`, ni sur `Company` — relevé sur test1. Et il ne
// sait rien du régime de TVA ni de la nature de l'activité, qui fixent le
// calendrier des déclarations et le cadre de chaque facture.
//
// ⚠️  Ce sont des `Custom Field`, pas des colonnes ajoutées à la main : Frappe
//     les recrée à chaque `bench migrate`, et ils survivent à une montée de
//     version d'ERPNext.
// ⚠️  Les `options` des deux listes sont celles de
//     `lib/facturation-electronique/societe.ts`. Frappe REFUSE une valeur hors
//     liste : changer l'une sans l'autre rendrait le réglage inenregistrable.

const CHAMPS_FACTURATION: ReadonlyArray<Record<string, unknown>> = [
  {
    dt: "Customer",
    fieldname: "siren",
    label: "SIREN",
    fieldtype: "Data",
    insert_after: "tax_id",
    description: "Neuf chiffres. C'est l'adresse du client dans l'annuaire de la facturation électronique.",
  },
  {
    dt: "Supplier",
    fieldname: "siren",
    label: "SIREN",
    fieldtype: "Data",
    insert_after: "tax_id",
  },
  {
    dt: "Company",
    fieldname: "siren",
    label: "SIREN",
    fieldtype: "Data",
    insert_after: "tax_id",
  },
  {
    dt: "Company",
    fieldname: "regime_tva",
    label: "Régime de TVA",
    fieldtype: "Select",
    options: "\nFranchise en base\nRéel simplifié\nRéel normal mensuel\nRéel normal trimestriel",
    insert_after: "siren",
  },
  {
    dt: "Company",
    fieldname: "nature_activite",
    label: "Nature de l'activité",
    fieldtype: "Select",
    options: "\nServices\nBiens\nMixte",
    insert_after: "regime_tva",
  },
];

/** Pose les champs absents. Rend le nombre de champs créés. */
export async function ensureInvoicingFields(target: FrappeTarget): Promise<number> {
  let poses = 0;
  for (const champ of CHAMPS_FACTURATION) {
    const existants = await listDocsOnTarget<{ name: string }>(target, "Custom Field", {
      fields: ["name"],
      filters: [
        ["dt", "=", champ.dt],
        ["fieldname", "=", champ.fieldname],
      ],
      limit: 1,
    });
    if (existants.length > 0) continue;
    await createDocOnTarget(target, "Custom Field", champ);
    poses += 1;
  }
  return poses;
}

export async function ensureErpInvariants(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<void> {
  const etapes: Array<[string, () => Promise<number>]> = [
    ["comptes par défaut", () => ensureCompanyDefaults(target, spec)],
    ["modèles de TVA collectée", () => ensureSalesTaxTemplates(target, spec)],
    ["modèles de TVA déductible", () => ensurePurchaseTaxTemplates(target, spec)],
    ["champs de la facturation électronique", () => ensureInvoicingFields(target)],
  ];
  for (const [libelle, etape] of etapes) {
    try {
      const n = await etape();
      if (n > 0) console.info(`[frappe-sync] « ${spec.companyName} » — ${libelle} : ${n} posé(s).`);
    } catch (err) {
      console.error(`[frappe-sync] « ${spec.companyName} » — ${libelle} : échec.`, err);
    }
  }
}

// ── Les invariants du RH (16/09/2026) ──────────────────────────────────────
//
// Mesuré par bench sur test1, HRMS fraîchement installé : « Veuillez définir
// une Liste de Vacances par défaut » à la première approbation de congé, et
// « Définissez le compte par défaut pour Type de Note de Frais Travel » à la
// première note de frais. Deux réglages que l'assistant de configuration de
// HRMS pose — et que nous ne jouons pas. Sans eux, AUCUN client ne pouvait
// approuver un congé ni saisir une note de frais, sans qu'aucun écran ne le
// dise avant le refus.

/** Les comptes de charges des types de frais livrés par HRMS, en PCG. */
const COMPTES_FRAIS_PAR_PAYS: Record<string, Record<string, readonly string[]>> = {
  France: {
    Travel: ["6251", "625"],
    Food: ["6257", "6256", "625"],
    Calls: ["6262", "626"],
    Medical: ["6475", "647"],
    Others: ["6256", "6288", "628", "625"],
  },
};

/** Le compte « personnel à payer » qui porte le remboursement, en PCG. */
const COMPTE_FRAIS_A_PAYER_PAR_PAYS: Record<string, readonly string[]> = {
  France: ["421", "4286", "428"],
};

/**
 * Le calendrier de jours fériés de l'année, posé par défaut sur la société.
 *
 * Un calendrier par an, nommé « Jours fériés AAAA » : le client complète le
 * sien (ponts, fermeture d'août) sans que le rejeu l'écrase — on ne touche
 * jamais à un calendrier qui existe.
 */
export async function ensureHolidayList(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<number> {
  const annee = new Date().getUTCFullYear();
  const nom = nomCalendrier(annee);
  let poses = 0;
  const existant = await getDocOnTarget<{ name: string }>(target, "Holiday List", nom);
  if (!existant) {
    await request(target, "/api/resource/Holiday List", "POST", {
      holiday_list_name: nom,
      from_date: `${annee}-01-01`,
      to_date: `${annee}-12-31`,
      holidays: calendrierFerme(annee).map((j) => ({ holiday_date: j.date, description: j.libelle })),
    });
    poses += 1;
  }
  const societe = await getDocOnTarget<{ default_holiday_list: string | null }>(target, "Company", spec.companyName, [
    "default_holiday_list",
  ]);
  if (societe && !societe.default_holiday_list) {
    await updateDocOnTarget(target, "Company", spec.companyName, { default_holiday_list: nom });
    poses += 1;
  }
  return poses;
}

/**
 * Le compte de charges de chaque type de frais, pour cette société, et le
 * compte à payer du remboursement. Seuls les manques sont complétés.
 */
export async function ensureExpenseClaimAccounts(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<number> {
  const attendus = COMPTES_FRAIS_PAR_PAYS[spec.country];
  const aPayer = COMPTE_FRAIS_A_PAYER_PAR_PAYS[spec.country];
  if (!attendus || !aPayer) return 0;
  const comptes = await comptesDeLaSociete(target, spec.companyName);
  if (comptes.size === 0) return 0;
  const premier = (numeros: readonly string[]) => numeros.map((n) => comptes.get(n)).find(Boolean) ?? null;
  let poses = 0;

  const types = await listDocsOnTarget<{ name: string }>(target, "Expense Claim Type", {
    fields: ["name"],
    limit: 50,
    orderBy: "name asc",
  });
  for (const t of types) {
    const doc = await getDocOnTarget<{ accounts?: Array<{ company: string; default_account: string }> }>(
      target,
      "Expense Claim Type",
      t.name,
    );
    if (!doc) continue;
    const lignes = doc.accounts ?? [];
    if (lignes.some((l) => l.company === spec.companyName && l.default_account)) continue;
    const compte = premier(attendus[t.name] ?? attendus.Others);
    if (!compte) continue;
    await updateDocOnTarget(target, "Expense Claim Type", t.name, {
      accounts: [...lignes, { company: spec.companyName, default_account: compte }],
    });
    poses += 1;
  }

  const societe = await getDocOnTarget<{ default_expense_claim_payable_account: string | null }>(
    target,
    "Company",
    spec.companyName,
    ["default_expense_claim_payable_account"],
  );
  if (societe && !societe.default_expense_claim_payable_account) {
    const compte = premier(aPayer);
    if (compte) {
      await updateDocOnTarget(target, "Company", spec.companyName, { default_expense_claim_payable_account: compte });
      poses += 1;
    }
  }
  return poses;
}

/** Les invariants du RH, rejoués à chaque passage où HRMS est présent. Ne lève jamais. */
export async function ensureHrInvariants(
  target: FrappeTarget,
  spec: Pick<CompanySpec, "companyName" | "country">,
): Promise<void> {
  const etapes: Array<[string, () => Promise<number>]> = [
    ["calendrier de jours fériés", () => ensureHolidayList(target, spec)],
    ["comptes des notes de frais", () => ensureExpenseClaimAccounts(target, spec)],
  ];
  for (const [libelle, etape] of etapes) {
    try {
      const n = await etape();
      if (n > 0) console.info(`[frappe-sync] « ${spec.companyName} » — ${libelle} : ${n} posé(s).`);
    } catch (err) {
      console.error(`[frappe-sync] « ${spec.companyName} » — ${libelle} : échec.`, err);
    }
  }
}

/**
 * Cloisonne un utilisateur sur sa société.
 *
 * ── Pourquoi c'est indispensable ────────────────────────────────────────────
 *
 * La Row-Level Security protège PostgreSQL. Elle ne protège RIEN dans MariaDB,
 * où vivent le CRM, l'ERP et les RH — et tous les tenants partagent le même site
 * Frappe. Sans `User Permission`, un utilisateur du tenant A ouvre `/app` et voit
 * les factures, les stocks et les employés du tenant B.
 *
 * Constaté sur l'instance : ZÉRO `User Permission` existante.
 *
 * `apply_to_all_doctypes = 1` étend la restriction à tout document portant un
 * champ `company`, ce qui couvre l'essentiel d'ERPNext.
 *
 * ⚠️  LIMITE CONNUE, à ne pas masquer : le CRM de Frappe (doctypes `CRM Lead`,
 *     `CRM Deal`) n'a PAS de champ `company` — son champ `organization` désigne
 *     l'organisation du prospect, pas celle du client NØDE OS. Ce mécanisme ne
 *     cloisonne donc pas le CRM. C'est la raison même du passage à un site par
 *     tenant : une base par client cloisonne TOUT, y compris ce que la
 *     `User Permission` ne couvre pas.
 *
 * On la pose néanmoins sur un site dédié, pour deux raisons : elle pré-remplit
 * la société dans les formulaires ERPNext (`is_default`), et elle reste le seul
 * cloisonnement des tenants d'héritage restés sur le site partagé.
 */
export async function grantCompanyPermission(
  target: FrappeTarget,
  email: string,
  companyName: string,
): Promise<void> {
  // ── Toutes les permissions Company de cet utilisateur ─────────────────────
  //
  // On les lit TOUTES, et pas seulement celle de la société visée. La version
  // précédente ne cherchait que `for_value = companyName` : n'en trouvant pas,
  // elle créait la nouvelle avec `is_default: 1` sans savoir qu'une autre
  // société portait déjà ce drapeau. Frappe refuse :
  //
  //   HTTP 417 — ValidationError: User Permission <…> has already assigned
  //              default value for Company.
  //
  // Le cas n'a rien d'exotique : il survient dès qu'un tenant change de raison
  // sociale, ou qu'un compte est rattaché à une nouvelle société. Constaté en
  // direct sur le compte Dirigeant de NØDE.
  const params = new URLSearchParams({
    filters: JSON.stringify([
      ["user", "=", email],
      ["allow", "=", "Company"],
    ]),
    fields: JSON.stringify(["name", "for_value", "is_default"]),
    limit_page_length: "0",
  });

  const existing = await request<
    Array<{ name: string; for_value: string; is_default: 0 | 1 }>
  >(target, `/api/resource/User Permission?${params.toString()}`, "GET");

  const permissions = Array.isArray(existing) ? existing : [];
  const mine = permissions.find((p) => p.for_value === companyName);

  // Déjà en place ET déjà par défaut : rien à faire. C'est le cas courant, celui
  // du rejeu de la file, et il ne doit rien écrire.
  if (mine?.is_default) return;

  // ── Libérer le drapeau `is_default` détenu par une AUTRE société ───────────
  //
  // Frappe n'en autorise qu'un seul par doctype. On rétrograde plutôt que de
  // supprimer : l'utilisateur peut avoir des permissions légitimes sur
  // plusieurs sociétés, et les effacer lui retirerait des accès.
  for (const p of permissions) {
    if (p.for_value !== companyName && p.is_default) {
      await request(
        target,
        `/api/resource/User Permission/${encodeURIComponent(p.name)}`,
        "PUT",
        { is_default: 0 },
      );
    }
  }

  if (mine) {
    // Elle existait sans être par défaut : la promouvoir suffit.
    await request(
      target,
      `/api/resource/User Permission/${encodeURIComponent(mine.name)}`,
      "PUT",
      { is_default: 1 },
    );
    return;
  }

  await request(target, "/api/resource/User Permission", "POST", {
    user: email,
    allow: "Company",
    for_value: companyName,
    apply_to_all_doctypes: 1,
    // `is_default` fait de cette société la valeur pré-remplie des formulaires
    // ERPNext : l'utilisateur n'a pas de sélecteur à renseigner à chaque écran.
    is_default: 1,
  });
}

/**
 * Applique les réglages IA sur le site du tenant.
 *
 * `CRM AI Settings` est un doctype *Single* : un seul enregistrement par site,
 * dont le nom vaut celui du doctype. L'API du CRM le relit à chaque
 * enregistrement de conversation, ce qui évite un aller-retour vers NØDE OS sur
 * le chemin critique — et évite qu'une indisponibilité du launcher empêche un
 * utilisateur d'enregistrer sa conversation.
 *
 * Le site n'est pas l'autorité : il détient une COPIE, rafraîchie ici.
 */
export async function applyAiSettings(
  target: FrappeTarget,
  settings: { conversationsShared: boolean },
): Promise<void> {
  await request(
    target,
    "/api/resource/CRM%20AI%20Settings/CRM%20AI%20Settings",
    "PUT",
    { conversations_shared: settings.conversationsShared ? 1 : 0 },
  );
}
