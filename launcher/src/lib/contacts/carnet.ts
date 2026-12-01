/**
 * Un carnet d'adresses lu chez Google ou Microsoft, tel que NØDE OS le garde le
 * temps d'une relecture.
 *
 * ⚠️  Lu par le navigateur ET par le serveur : aucun secret, aucun import serveur.
 *
 * ── Ce qu'on garde d'un contact, et ce qu'on laisse ────────────────────────
 *
 * Six champs : de quoi reconnaître quelqu'un et lui écrire. Ni adresse postale,
 * ni date de naissance, ni note, ni photo — un carnet en est plein, et aucune
 * n'a sa place dans une piste commerciale. Ce qu'on ne lit pas ne peut ni
 * fuir, ni être importé par mégarde.
 */

export interface ContactDeCarnet {
  prenom: string;
  nom: string;
  organisation: string;
  fonction: string;
  email: string;
  telephone: string;
}

/** Au-delà, le carnet est tronqué — et l'écran le dit. */
export const CONTACTS_MAX = 5000;

const propre = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
        .slice(0, max)
    : "";

/** Un e-mail qu'on peut écrire dans une fiche : une seule adresse, sans blanc. */
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/;

/**
 * Un contact tel qu'un fournisseur le rend, ramené à nos six champs.
 * `null` quand il ne peut servir à rien : ni nom ni organisation, ou aucun
 * moyen de le joindre.
 */
export function contactPropre(brut: Partial<Record<keyof ContactDeCarnet, unknown>>): ContactDeCarnet | null {
  const email = propre(brut.email, 140).toLowerCase();
  const c: ContactDeCarnet = {
    prenom: propre(brut.prenom, 140),
    nom: propre(brut.nom, 140),
    organisation: propre(brut.organisation, 140),
    fonction: propre(brut.fonction, 140),
    // Une adresse illisible n'est pas gardée : elle ferait refuser la fiche plus tard.
    email: EMAIL.test(email) ? email : "",
    telephone: propre(brut.telephone, 40),
  };
  if (!c.prenom && !c.nom && !c.organisation) return null;
  if (!c.email && !c.telephone) return null;
  return c;
}

const cle = (c: ContactDeCarnet) =>
  c.email || `${c.prenom}|${c.nom}|${c.organisation}|${c.telephone.replace(/\D/g, "")}`.toLowerCase();

const libelle = (c: ContactDeCarnet) => `${c.nom} ${c.prenom} ${c.organisation}`.trim().toLowerCase();

/**
 * Le carnet prêt à être relu : sans les contacts inutilisables, sans doublon
 * (même e-mail ; à défaut, même nom, même organisation, même numéro), trié, et
 * borné.
 */
export function carnetPropre(bruts: readonly Partial<Record<keyof ContactDeCarnet, unknown>>[], max = CONTACTS_MAX): { contacts: ContactDeCarnet[]; tronque: boolean } {
  const vus = new Set<string>();
  const contacts: ContactDeCarnet[] = [];
  for (const brut of bruts) {
    const c = contactPropre(brut);
    if (!c) continue;
    const k = cle(c);
    if (vus.has(k)) continue;
    vus.add(k);
    contacts.push(c);
  }
  contacts.sort((a, b) => libelle(a).localeCompare(libelle(b), "fr"));
  return { contacts: contacts.slice(0, max), tronque: contacts.length > max };
}

/** Les domaines des boîtes personnelles : un contact qui écrit de là est rarement un client professionnel. */
const DOMAINES_PERSONNELS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com",
  "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "laposte.net", "bbox.fr", "neuf.fr",
]);

export const adressePersonnelle = (email: string): boolean => DOMAINES_PERSONNELS.has(email.split("@")[1] ?? "");

/**
 * Les contacts qui ont le plus de chances d'être professionnels : une
 * organisation, ou une adresse qui n'est pas celle d'une boîte personnelle.
 *
 * Ce n'est qu'un FILTRE proposé à la personne — jamais un tri fait pour elle.
 */
export const sansDouteProfessionnel = (c: ContactDeCarnet): boolean => Boolean(c.organisation) || (Boolean(c.email) && !adressePersonnelle(c.email));

const sansAccent = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Ce que l'écran de relecture montre : tout le carnet, ceux qui ont l'air
 * professionnels, ou les autres. Un TRI proposé, jamais un choix fait d'avance.
 */
export type FiltreDeCarnet = "tous" | "pro" | "perso";

/** Combien de contacts sous chaque filtre — ce que les onglets annoncent. */
export function decompteDuCarnet(contacts: readonly ContactDeCarnet[]): Record<FiltreDeCarnet, number> {
  const pro = contacts.filter(sansDouteProfessionnel).length;
  return { tous: contacts.length, pro, perso: contacts.length - pro };
}

/**
 * Les contacts qui passent la recherche et le filtre de l'écran de relecture.
 *
 * On rend des RANGS, pas des contacts : c'est le rang dans le carnet qui
 * identifie un contact d'un geste à l'autre — ce qui est coché le reste quand
 * la recherche change.
 *
 * La recherche ignore la casse et les accents (« helene » trouve « Hélène ») et
 * regarde les six champs : on cherche aussi bien un nom qu'une entreprise ou un
 * bout d'adresse.
 */
export function rangsVisibles(contacts: readonly ContactDeCarnet[], recherche: string, filtre: FiltreDeCarnet): number[] {
  const q = sansAccent(recherche.trim());
  const rangs: number[] = [];
  contacts.forEach((c, i) => {
    if (filtre !== "tous" && sansDouteProfessionnel(c) !== (filtre === "pro")) return;
    if (q && !sansAccent(`${c.prenom} ${c.nom} ${c.organisation} ${c.fonction} ${c.email} ${c.telephone}`).includes(q)) return;
    rangs.push(i);
  });
  return rangs;
}

/** Comment on nomme un contact à l'écran : la personne, à défaut son organisation. */
export const nomDuContact = (c: ContactDeCarnet): string => [c.prenom, c.nom].filter(Boolean).join(" ") || c.organisation;

/**
 * Deux initiales pour la pastille d'un contact : la première et la dernière
 * partie de son nom (« Jean-Pierre Martin » → JM, « Atelier du Bois » → AB),
 * une seule quand il n'y en a qu'une. Jamais vide : un point d'interrogation
 * plutôt qu'une pastille muette.
 */
export function initialesDuContact(c: ContactDeCarnet): string {
  const mots = nomDuContact(c)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (mots.length === 0) return "?";
  const premiere = [...mots[0]][0];
  const derniere = mots.length > 1 ? [...mots[mots.length - 1]][0] : "";
  return `${premiere}${derniere}`.toUpperCase();
}

/**
 * Une teinte pour la pastille, parmi `nombre` : la même pour le même contact
 * d'un affichage à l'autre (elle vient de son nom, pas du hasard), et répartie
 * pour que deux voisins de liste portent rarement la même.
 */
export function teinteDuContact(c: ContactDeCarnet, nombre: number): number {
  let h = 0;
  for (const lettre of sansAccent(nomDuContact(c) || c.email)) h = (h * 31 + lettre.codePointAt(0)!) >>> 0;
  return nombre > 0 ? h % nombre : 0;
}

/** Ce qu'il faut pour créer une piste : la forme que le CRM sait déjà valider et dédoublonner. */
export function pisteDuContact(c: ContactDeCarnet): Record<string, string> {
  const valeurs: Record<string, string> = {};
  // Une piste se nomme par un prénom, seul champ obligatoire : à défaut, le nom ; à défaut, l'organisation.
  if (c.prenom) valeurs.first_name = c.prenom;
  else if (c.nom) valeurs.first_name = c.nom;
  if (c.prenom && c.nom) valeurs.last_name = c.nom;
  if (c.organisation) valeurs.organization = c.organisation;
  if (c.fonction) valeurs.job_title = c.fonction;
  if (c.email) valeurs.email = c.email;
  if (c.telephone) valeurs.mobile_no = c.telephone;
  return valeurs;
}
