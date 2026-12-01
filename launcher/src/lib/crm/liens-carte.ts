/**
 * Les liens de la carte du CRM (19/10/2026).
 *
 * « il faudrait que tu rajoutes la possibilité de pouvoir relier des
 * entreprises dans la carte en fonction de s'il y a des retours : par exemple
 * si elle m'envoie un mail elle se relie automatiquement à mon entreprise »
 * (Matthias).
 *
 * Un trait part de VOTRE entreprise vers chaque piste avec qui un e-mail a été
 * échangé, dans l'une des boîtes que la personne a le droit de lire. Rien à
 * saisir : le lien naît du premier message.
 *
 * ── Comment une piste est reconnue dans le courrier ─────────────────────────
 *
 *   1. son adresse exacte (`email` de la piste) ;
 *   2. à défaut, un message RATTACHÉ à la piste (envoyé depuis sa fiche, ou
 *      sa réponse au même fil) : la fiche n'a pas besoin de porter l'adresse
 *      — 20 des 30 premiers envois du 19/10 partaient vers une adresse
 *      trouvée sur le web, absente de la fiche, et ne se reliaient pas ;
 *   3. à défaut, son DOMAINE — celui de son adresse ou de son site : un
 *      collègue de la même entreprise (compta@acier-normand.fr) la relie aussi.
 *
 * ⚠️  Jamais par un domaine de messagerie grand public (gmail.com, orange.fr…) :
 *     tous les particuliers le partagent, et deux pistes sur gmail se seraient
 *     reliées aux messages de l'autre.
 */

/** Ce que le serveur rend d'une adresse vue dans le courrier. */
export interface EchangeAdresse {
  adresse: string;
  /** Messages reçus DE cette adresse. */
  recus: number;
  /** Messages envoyés À cette adresse. */
  envoyes: number;
  /** Le dernier échange, AAAA-MM-JJ. */
  dernier: string;
  /** Les pistes auxquelles des messages avec cette adresse sont rattachés. */
  pistes?: string[];
}

export interface LienDePiste {
  piste: string;
  recus: number;
  envoyes: number;
  dernier: string;
  /** Reconnue par son adresse exacte, un message rattaché à sa fiche, ou le domaine de son entreprise. */
  par: "adresse" | "fiche" | "domaine";
}

/** Les domaines que se partagent les particuliers : jamais un critère d'entreprise. */
export const DOMAINES_PUBLICS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr",
  "msn.com", "yahoo.com", "yahoo.fr", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "aol.fr",
  "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "neuf.fr", "bbox.fr", "laposte.net", "gmx.fr", "gmx.com",
  "protonmail.com", "proton.me", "numericable.fr", "club-internet.fr", "aliceadsl.fr", "cegetel.net",
]);

/** Une adresse e-mail propre (minuscules), ou `null`. */
export function adresseNette(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  const m = /<([^>]+)>/.exec(t);
  const a = (m ? m[1] : t).trim();
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(a) ? a : null;
}

/** Le domaine d'une adresse e-mail ou d'un site (`https://www.x.fr/…` → `x.fr`), ou `null`. */
export function domaineDe(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!t) return null;
  const apresArobase = t.includes("@") ? t.slice(t.lastIndexOf("@") + 1) : t;
  const hote = apresArobase.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:>\s]/)[0];
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(hote) ? hote : null;
}

/** Un domaine d'ENTREPRISE : ni vide, ni grand public. */
export function domaineDEntreprise(v: unknown): string | null {
  const d = domaineDe(v);
  return d && !DOMAINES_PUBLICS.has(d) ? d : null;
}

function cumuler(a: EchangeAdresse | undefined, b: EchangeAdresse): EchangeAdresse {
  if (!a) return { ...b, pistes: [...(b.pistes ?? [])] };
  const pistes = [...new Set([...(a.pistes ?? []), ...(b.pistes ?? [])])];
  return { adresse: a.adresse, recus: a.recus + b.recus, envoyes: a.envoyes + b.envoyes, dernier: a.dernier > b.dernier ? a.dernier : b.dernier, pistes };
}

/**
 * Les liens des pistes : par adresse exacte d'abord, sinon par les messages
 * rattachés à leur fiche, sinon par le domaine de leur adresse ou de leur site. Une piste sans aucun échange n'a pas de lien.
 */
export function liensDesPistes(
  pistes: readonly ({ name: string } & Record<string, unknown>)[],
  echanges: readonly EchangeAdresse[],
): LienDePiste[] {
  const parAdresse = new Map<string, EchangeAdresse>();
  const parDomaine = new Map<string, EchangeAdresse>();
  const parFiche = new Map<string, EchangeAdresse>();
  for (const e of echanges) {
    for (const piste of e.pistes ?? []) parFiche.set(piste, cumuler(parFiche.get(piste), { ...e, adresse: piste, pistes: [] }));
    const a = adresseNette(e.adresse);
    if (!a) continue;
    parAdresse.set(a, cumuler(parAdresse.get(a), e));
    const d = domaineDEntreprise(a);
    if (d) parDomaine.set(d, cumuler(parDomaine.get(d), e));
  }

  const liens: LienDePiste[] = [];
  for (const p of pistes) {
    const a = adresseNette(p.email);
    const exact = a ? parAdresse.get(a) : undefined;
    if (exact && exact.recus + exact.envoyes > 0) {
      liens.push({ piste: p.name, recus: exact.recus, envoyes: exact.envoyes, dernier: exact.dernier, par: "adresse" });
      continue;
    }
    const fiche = parFiche.get(p.name);
    if (fiche && fiche.recus + fiche.envoyes > 0) {
      liens.push({ piste: p.name, recus: fiche.recus, envoyes: fiche.envoyes, dernier: fiche.dernier, par: "fiche" });
      continue;
    }
    const domaines = [domaineDEntreprise(p.email), domaineDEntreprise(p.website)].filter((d): d is string => Boolean(d));
    const parDom = domaines.map((d) => parDomaine.get(d)).find((e) => e && e.recus + e.envoyes > 0);
    if (parDom) liens.push({ piste: p.name, recus: parDom.recus, envoyes: parDom.envoyes, dernier: parDom.dernier, par: "domaine" });
  }
  return liens;
}

/**
 * L'épaisseur d'un trait (2 à 6) : elle croît avec le nombre d'échanges, sans
 * qu'un client à deux cents messages n'écrase la carte.
 */
export function epaisseurDuLien(l: Pick<LienDePiste, "recus" | "envoyes">): number {
  const n = l.recus + l.envoyes;
  // 2 px au moins : un trait d'un pixel se perdait dans les routes du fond.
  return Math.min(6, 2 + Math.floor(Math.log2(Math.max(1, n))));
}

/**
 * Vif si la piste vous a ÉCRIT dans les trente derniers jours (un « retour »),
 * estompé sinon — ou si vous seul lui avez écrit.
 */
export function lienVif(l: Pick<LienDePiste, "recus" | "dernier">, aujourdhui: string): boolean {
  if (l.recus <= 0) return false;
  const jours = (Date.parse(`${aujourdhui}T00:00:00Z`) - Date.parse(`${l.dernier}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(jours) && jours <= 30;
}

/** « 3 reçus, 1 envoyé · dernier le 12/10/2026 » */
export function resumeDuLien(l: Pick<LienDePiste, "recus" | "envoyes" | "dernier" | "par">): string {
  const parts: string[] = [];
  if (l.recus) parts.push(`${l.recus} reçu${l.recus > 1 ? "s" : ""}`);
  if (l.envoyes) parts.push(`${l.envoyes} envoyé${l.envoyes > 1 ? "s" : ""}`);
  const [a, m, j] = l.dernier.split("-");
  const date = a && m && j ? ` · dernier le ${j}/${m}/${a}` : "";
  return `${parts.join(", ")}${date}${l.par === "domaine" ? " · par son entreprise" : ""}`;
}
