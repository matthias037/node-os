/**
 * Dérivation du sous-domaine d'un tenant depuis le nom de son entreprise.
 *
 * « Fontaine Industries »  → fontaine-industries.localhost
 * « ABC Gestion & Co »     → abc-gestion-co.localhost
 * « Établissements Léon »  → etablissements-leon.localhost
 *
 * ── Ce nom est structurant, pas cosmétique ───────────────────────────────────
 *
 * Il sert à la fois de :
 *   • nom du site Frappe, donc de sa base de données ;
 *   • sous-domaine d'accès du client ;
 *   • clé d'isolation — c'est l'en-tête `Host` qui décide quelle base est servie.
 *
 * Une collision entre deux entreprises ne donnerait donc pas un simple doublon
 * d'URL : elle ferait pointer deux clients vers LA MÊME base. D'où l'unicité
 * garantie en base (`tenants_frappe_site_key`) et le suffixe numérique ci-dessous.
 *
 * ── Un nom de site ne change jamais ──────────────────────────────────────────
 *
 * Renommer une entreprise ne doit PAS renommer son site : les URL mémorisées,
 * les jetons OAuth et les cookies de session y sont rattachés. Le nom est fixé à
 * la création et ne bouge plus.
 */

/** Réservé à l'infrastructure : aucun tenant ne peut s'approprier ces noms. */
const RESERVED = new Set([
  "www", "api", "admin", "app", "crm", "erp", "mail", "assets", "files",
  "static", "cdn", "status", "health", "login", "register", "auth", "billing",
  "support", "docs", "blog", "nodeos", "node-os", "site", "sites", "test",
  // Le site historique de l'instance.
  "crm", "faisabilite",
]);

/** Longueur maximale d'un label DNS. */
const MAX_LABEL = 63;
/** En deçà, le nom devient ambigu et peu lisible dans une URL. */
const MIN_LABEL = 3;

/**
 * Réduit un nom d'entreprise à un label DNS valide.
 *
 * Les accents sont décomposés puis retirés (`NFD` + suppression des diacritiques)
 * plutôt que remplacés au cas par cas : une table de correspondance manuelle
 * oublie toujours un caractère, et le résultat serait un nom de site invalide —
 * donc un site impossible à créer.
 */
export function slugifyCompany(companyName: string): string {
  const slug = companyName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    // Tout ce qui n'est pas alphanumérique devient un séparateur.
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_LABEL)
    // La troncature peut laisser un tiret final, interdit en DNS.
    .replace(/-+$/g, "");

  return slug;
}

export class InvalidCompanyNameError extends Error {
  constructor(companyName: string) {
    super(
      `« ${companyName} » ne permet pas de former une adresse valide. ` +
        "Utilisez au moins trois lettres ou chiffres.",
    );
    this.name = "InvalidCompanyNameError";
  }
}

/**
 * Nom de site complet, unique.
 *
 * `isTaken` est injecté plutôt qu'interrogé ici : cette fonction reste pure et
 * testable, et l'appelant contrôle dans quelle transaction la vérification a lieu.
 */
export async function buildSiteName(
  companyName: string,
  domain: string,
  isTaken: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const base = slugifyCompany(companyName);

  if (base.length < MIN_LABEL) {
    throw new InvalidCompanyNameError(companyName);
  }

  const suffixed = (n: number): string => {
    if (n === 0) return base;
    const tail = `-${n}`;
    // Le suffixe doit tenir dans la limite DNS : on rogne la base, pas le suffixe,
    // sinon deux entreprises tronquées identiquement resteraient en collision.
    return `${base.slice(0, MAX_LABEL - tail.length).replace(/-+$/g, "")}${tail}`;
  };

  for (let n = 0; n < 100; n += 1) {
    const label = suffixed(n);
    if (n === 0 && RESERVED.has(label)) continue;

    const candidate = `${label}.${domain}`;
    if (!(await isTaken(candidate))) return candidate;
  }

  // 100 entreprises au même nom : ce n'est plus une collision, c'est une anomalie.
  throw new Error(
    `Impossible de dériver un nom de site unique pour « ${companyName} ».`,
  );
}

/** Domaine racine des sites tenants. `.localhost` en développement. */
export function tenantDomain(): string {
  return process.env.TENANT_DOMAIN?.trim() || "localhost";
}

/**
 * URL publique de l'espace d'une entreprise.
 *
 * Construite à partir de `NODE_OS_PUBLIC_URL` — dont on ne reprend QUE le
 * protocole et le port. Le nom d'hôte, lui, vient du site : c'est tout l'objet
 * de la fonction. Réutiliser l'hôte de la variable renverrait tout le monde sur
 * le même espace.
 */
export function tenantUrl(site: string, path = "/"): string {
  const base = process.env.NODE_OS_PUBLIC_URL?.trim() || "http://localhost";

  let protocol = "http:";
  let port = "";
  try {
    const parsed = new URL(base);
    protocol = parsed.protocol;
    port = parsed.port ? `:${parsed.port}` : "";
  } catch {
    // Variable mal formée : on garde les valeurs par défaut plutôt que de lever.
    // Une URL approximative reste plus utile qu'un écran d'erreur.
  }

  return `${protocol}//${site}${port}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Extrait le nom de site d'un en-tête `Host`.
 *
 * Retire le port, met en minuscules. Renvoie `null` si l'hôte n'appartient pas au
 * domaine des tenants — auquel cas l'appelant ne doit surtout pas deviner un site
 * par défaut : servir le site d'un tenant à un hôte inconnu est précisément le
 * trou que `serve_default_site` ouvre côté Frappe.
 */
export function siteFromHost(host: string | null | undefined): string | null {
  if (!host) return null;

  const clean = host.split(":")[0].trim().toLowerCase();
  const domain = tenantDomain();

  if (clean === domain) return null;
  if (!clean.endsWith(`.${domain}`)) return null;

  const label = clean.slice(0, -(domain.length + 1));
  // Un seul niveau : `a.b.localhost` n'est pas un site tenant valide.
  if (!label || label.includes(".")) return null;

  // ── Un label RÉSERVÉ n'est jamais un tenant ────────────────────────────────
  //
  // `buildSiteName` les refuse : aucun site ne portera jamais ces noms. Les
  // rendre ici faisait passer des hôtes de la PLATEFORME (`www.…`, `app.…`, et
  // `nodeos.…` si `NODE_OS_DOMAIN` est un sous-domaine de `TENANT_DOMAIN`, ce
  // que la documentation de déploiement propose) pour des sites de client. Le
  // repli `?? defaultSite()` ne s'armait plus : /admin rendait 404, et la
  // connexion échouait en « Identifiants invalides » sur un mot de passe juste.
  //
  // Contrôle purement lexical, sur la même liste que la construction : aucune
  // lecture, aucune requête.
  if (RESERVED.has(label)) return null;

  return clean;
}
