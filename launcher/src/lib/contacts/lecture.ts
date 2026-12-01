import "server-only";

import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import { CONTACTS_MAX, carnetPropre, type ContactDeCarnet } from "@/lib/contacts/carnet";
import { natureDe as natureGoogle } from "@/lib/google-agenda/api";
import type { Graph } from "@/lib/microsoft365/graph";

/**
 * Lire le carnet d'adresses d'une personne, UNE FOIS, chez Google ou chez
 * Microsoft.
 *
 * ── Ce que ce module ne fait pas ───────────────────────────────────────────
 *
 * Il ne garde rien de l'autorisation : le jeton qu'on lui passe sert à cette
 * lecture, puis il est abandonné. Aucune relecture plus tard, aucune
 * synchronisation — ce que la personne change ensuite dans son carnet ne
 * revient pas dans NØDE OS, et c'est dit à l'écran.
 *
 * Il ne demande que six champs (`lib/contacts/carnet.ts`). Chez Google comme
 * chez Microsoft, la requête NOMME ces champs : ni adresse postale, ni
 * anniversaire, ni note ne traversent même le réseau.
 *
 * ⚠️  Écrit contre la documentation (People API, Microsoft Graph) et éprouvé
 *     contre des doubles. Les formes des réponses sont celles des documentations.
 */

export interface CarnetLu {
  contacts: ContactDeCarnet[];
  /** Le compte en avait davantage que ce que nous gardons. */
  tronque: boolean;
}

// Deux fois le plafond : après le retrait des contacts inutilisables et des
// doublons, il doit rester de quoi remplir le carnet sans relire tout le compte.
const BRUTS_MAX = CONTACTS_MAX * 2;

// ═══════════════════════════════ Google ═════════════════════════════════════

const ORIGINE_GOOGLE = "https://people.googleapis.com";
const CHEMIN_GOOGLE = "/v1/people/me/connections";
/** Les seuls champs demandés à Google. */
export const CHAMPS_GOOGLE = "names,emailAddresses,phoneNumbers,organizations";

export interface ReponseBrute {
  statut: number;
  corps: unknown;
  attendreS: number | null;
}
export type TransportGoogle = (o: { adresse: string; enTetes: Record<string, string> }) => Promise<ReponseBrute>;

const transportReel: TransportGoogle = async ({ adresse, enTetes }) => {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      method: "GET",
      headers: enTetes,
      cache: "no-store",
      // Suivre un 3xx renverrait l'en-tête d'autorisation à l'adresse que la réponse désigne.
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { statut: 0, corps: null, attendreS: null };
  }
  const attente = Number(reponse.headers.get("retry-after"));
  const corps = await reponse.json().catch(() => null);
  return { statut: reponse.status, corps, attendreS: Number.isFinite(attente) && attente > 0 ? Math.min(attente, 3600) : null };
};

/** Le jeton ne part que vers la lecture du carnet de la personne — et vers rien d'autre chez Google. */
export function adresseGoogleSure(adresse: string): boolean {
  try {
    const u = new URL(adresse);
    return u.origin === ORIGINE_GOOGLE && !u.username && !u.password && u.pathname === CHEMIN_GOOGLE;
  } catch {
    return false;
  }
}

interface PersonneGoogle {
  names?: Array<{ givenName?: unknown; familyName?: unknown; displayName?: unknown; metadata?: { primary?: unknown } }>;
  emailAddresses?: Array<{ value?: unknown; metadata?: { primary?: unknown } }>;
  phoneNumbers?: Array<{ value?: unknown; canonicalForm?: unknown; metadata?: { primary?: unknown } }>;
  organizations?: Array<{ name?: unknown; title?: unknown; metadata?: { primary?: unknown } }>;
}

/** L'entrée marquée « principale », sinon la première. */
const principal = <T extends { metadata?: { primary?: unknown } }>(liste: T[] | undefined): T | undefined =>
  liste?.find((x) => x.metadata?.primary === true) ?? liste?.[0];

function dePersonneGoogle(p: PersonneGoogle) {
  const nom = principal(p.names);
  const organisation = principal(p.organizations);
  const telephone = principal(p.phoneNumbers);
  const sansNomDecoupe = !nom?.givenName && !nom?.familyName;
  return {
    // Un contact saisi d'un seul tenant (« Menuiserie Martin ») n'a qu'un nom affiché.
    prenom: sansNomDecoupe ? nom?.displayName : nom?.givenName,
    nom: nom?.familyName,
    organisation: organisation?.name,
    fonction: organisation?.title,
    email: principal(p.emailAddresses)?.value,
    telephone: telephone?.canonicalForm ?? telephone?.value,
  };
}

/**
 * La raison d'un refus de Google, d'où qu'elle vienne.
 *
 * Google écrit ses refus de deux façons : l'ancienne (`errors[].reason`, celle
 * de l'agenda) et la nouvelle (`details[]`, où la raison est portée par UN des
 * détails — pas forcément le premier — et `status` en repli).
 */
export function raisonGoogle(corps: unknown): string {
  const erreur = (corps as { error?: { errors?: unknown; status?: unknown; details?: unknown } } | null)?.error;
  const raisonDe = (liste: unknown): string | undefined => {
    if (!Array.isArray(liste)) return undefined;
    for (const e of liste as Array<{ reason?: unknown } | null>) if (typeof e?.reason === "string" && e.reason) return e.reason;
    return undefined;
  };
  return raisonDe(erreur?.errors) ?? raisonDe(erreur?.details) ?? (typeof erreur?.status === "string" ? erreur.status : "");
}

export async function lireCarnetGoogle(jeton: string, transport: TransportGoogle = transportReel): Promise<CarnetLu> {
  const bruts: ReturnType<typeof dePersonneGoogle>[] = [];
  let page: string | null = null;
  let reste = false;
  // Une borne sur les pages aussi : une réponse qui se désignerait elle-même tournerait sans fin.
  for (let tour = 0; tour < 20; tour++) {
    const q = new URLSearchParams({ personFields: CHAMPS_GOOGLE, pageSize: "1000", ...(page ? { pageToken: page } : {}) });
    const adresse = `${ORIGINE_GOOGLE}${CHEMIN_GOOGLE}?${q.toString()}`;
    if (!adresseGoogleSure(adresse)) throw new ErreurDeFournisseur("requete", 0, "adresse_refusee");
    const r = await transport({ adresse, enTetes: { Authorization: `Bearer ${jeton}`, Accept: "application/json" } });
    if (r.statut === 0) throw new ErreurDeFournisseur("panne", 0, "reseau");
    if (r.statut < 200 || r.statut >= 300) {
      const raison = raisonGoogle(r.corps);
      throw new ErreurDeFournisseur(natureGoogle(r.statut, raison), r.statut, raison, r.attendreS);
    }
    const lu = r.corps as { connections?: unknown; nextPageToken?: unknown } | null;
    if (Array.isArray(lu?.connections)) for (const p of lu.connections as PersonneGoogle[]) bruts.push(dePersonneGoogle(p));
    page = typeof lu?.nextPageToken === "string" && lu.nextPageToken ? lu.nextPageToken : null;
    if (!page) break;
    if (bruts.length >= BRUTS_MAX) {
      reste = true;
      break;
    }
  }
  const propre = carnetPropre(bruts);
  return { contacts: propre.contacts, tronque: propre.tronque || reste };
}

// ═══════════════════════════════ Microsoft ══════════════════════════════════

/** Les seuls champs demandés à Microsoft. */
export const CHAMPS_MICROSOFT = "givenName,surname,displayName,companyName,jobTitle,emailAddresses,mobilePhone,businessPhones";

interface ContactOutlook {
  givenName?: unknown;
  surname?: unknown;
  displayName?: unknown;
  companyName?: unknown;
  jobTitle?: unknown;
  emailAddresses?: Array<{ address?: unknown }>;
  mobilePhone?: unknown;
  businessPhones?: unknown[];
}

export async function lireCarnetOutlook(graph: Graph): Promise<CarnetLu> {
  const lus = await graph.lister<ContactOutlook>(`/me/contacts?$select=${CHAMPS_MICROSOFT}&$top=100`, { max: BRUTS_MAX + 1 });
  const bruts = lus.slice(0, BRUTS_MAX).map((c) => ({
    prenom: !c.givenName && !c.surname ? c.displayName : c.givenName,
    nom: c.surname,
    organisation: c.companyName,
    fonction: c.jobTitle,
    email: c.emailAddresses?.[0]?.address,
    telephone: c.mobilePhone || c.businessPhones?.[0],
  }));
  const propre = carnetPropre(bruts);
  return { contacts: propre.contacts, tronque: propre.tronque || lus.length > BRUTS_MAX };
}

// ═══════════════════════════ Ce qu'un refus veut dire ═══════════════════════

/**
 * L'issue à rendre à l'écran quand la lecture échoue. Une clé de notre table,
 * jamais le texte du fournisseur.
 */
export function issueDeLecture(err: unknown): "accord_requis" | "indisponible" | "pas_active" | "sans_boite" | "refuse" {
  if (!(err instanceof ErreurDeFournisseur)) return "refuse";
  // L'API n'est pas activée dans NOTRE console : ce n'est pas à la personne d'agir.
  if (err.code === "accessNotConfigured" || err.code === "SERVICE_DISABLED") return "pas_active";
  // Chez Microsoft, les contacts vivent dans la boîte : sans boîte, pas de carnet.
  if (err.nature === "boite") return "sans_boite";
  if (err.nature === "droit" || err.nature === "jeton") return "accord_requis";
  if (err.nature === "trop" || err.nature === "panne") return "indisponible";
  return "refuse";
}
