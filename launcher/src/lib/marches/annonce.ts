import { libelleDuDescripteur } from "@/lib/marches/referentiel";
import type { Evolution } from "@/lib/marches/suites";

/**
 * Une annonce du BOAMP, ramenée à ce que l'écran montre.
 *
 * ── Ce qu'on garde, et ce qu'on laisse là-bas ───────────────────────────────
 *
 * L'objet, l'acheteur (une personne publique), les dates, les départements, les
 * descripteurs, et le lien vers l'avis officiel. PAS le corps de l'annonce
 * (`donnees`) : il porte le nom, l'adresse e-mail et le téléphone de l'agent
 * qui suit le marché. La DILA le rappelle à tout réutilisateur — ces données
 * restent des données personnelles, et rien ne nous oblige à les copier : le
 * lien y mène.
 *
 * ⚠️  Les champs du BOAMP sont tantôt une valeur, tantôt une liste, tantôt
 *     absents, selon l'âge du formulaire (`source_schema`). Tout passe par
 *     `liste()` : une annonce mal formée donne une ligne pauvre, jamais une
 *     page blanche.
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

export interface Annonce {
  /** L'identifiant de l'avis (« 26-97911 »). */
  id: string;
  objet: string;
  acheteur: string;
  /** Jour de parution, « AAAA-MM-JJ ». */
  parution: string;
  /**
   * Date limite de réponse (ISO), telle que le BOAMP la rend, ou `null` quand l'avis n'en porte pas.
   * ⚠️  Sert à ORDONNER et à purger — jamais à afficher une heure : voir `echeanceDe`.
   */
  limite: string | null;
  /** Le jour limite, « AAAA-MM-JJ ». `null` sans date limite. */
  jourLimite: string | null;
  /** L'heure limite, « 12:00 » — seulement quand elle est sûre (avis nationaux). `null` sinon. */
  heureLimite: string | null;
  /** Codes de départements, écrits comme dans les annonces. */
  departements: string[];
  descripteurs: { code: number; libelle: string }[];
  /** TRAVAUX, SERVICES, FOURNITURES. */
  types: string[];
  /** « Marchés européens », « Marchés entre 90 k€ et seuils européens », « Marchés <90 k€ (MAPA) »… */
  famille: string;
  procedure: string;
  /** Vrai pour un avis rectificatif : le marché a changé depuis sa première parution. */
  rectificatif: boolean;
  /** Critères sociaux ou environnementaux annoncés. */
  criteres: string[];
  url: string;
  /**
   * Les avis que celui-ci DÉSIGNE (`annonce_lie`) : pour un appel d'offres, les
   * versions précédentes de la même consultation. Mesuré le 12/10/2026 sur 391
   * appels d'offres qui en désignent un autre : tous désignent un appel
   * d'offres — l'avis européen modifié reparaît en entier, sous un autre numéro.
   */
  precedents: string[];
  /**
   * Ce qui est arrivé à l'avis DEPUIS sa parution — rectifié, annulé, attribué —,
   * quand on l'a demandé au BOAMP (`lib/marches/suites.ts`). Absent d'une ligne
   * tout juste lue : sa propre ligne ne le dit jamais.
   */
  evolution?: Evolution;
}

/** Les champs demandés au BOAMP — et pas un de plus : `donnees` pèse jusqu'à 80 000 caractères par annonce. */
export const CHAMPS_DE_LISTE = [
  "idweb",
  "objet",
  "nomacheteur",
  "dateparution",
  "datelimitereponse",
  "code_departement",
  "descripteur_code",
  "type_marche",
  // Le code de la famille (« JOUE », « FNS », « MAPA ») dit le formulaire de l'avis — donc comment lire son heure limite.
  "famille",
  "famille_libelle",
  "procedure_libelle",
  "etat",
  "criteres",
  "url_avis",
  // Les numéros des versions précédentes de la consultation : ce que l'équipe en avait décidé suit la nouvelle version.
  "annonce_lie",
] as const;

const texte = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const liste = (v: unknown): string[] => (Array.isArray(v) ? v.map(texte).filter(Boolean) : texte(v) ? [texte(v)] : []);

/** L'identifiant d'un avis : deux chiffres d'année, un tiret, un numéro. Rien d'autre ne part dans une requête. */
export const identifiantValide = (id: unknown): id is string => typeof id === "string" && /^\d{2}-\d{1,7}$/.test(id);

export const urlDeLAvis = (id: string): string => `https://www.boamp.fr/pages/avis/?q=idweb:${id}`;

/** Une ligne de l'API → une annonce, ou `null` si elle n'a ni identifiant ni objet. */
export function lireAnnonce(ligne: unknown): Annonce | null {
  const o = (ligne ?? {}) as Record<string, unknown>;
  const id = texte(o.idweb);
  const objet = texte(o.objet).replace(/\s+/g, " ");
  if (!identifiantValide(id) || !objet) return null;

  const limite = texte(o.datelimitereponse);
  const limiteIso = limite && !Number.isNaN(Date.parse(limite)) ? new Date(limite).toISOString() : null;
  const echeance = echeanceDe(limiteIso, texte(o.famille));
  const codes = [...new Set(liste(o.descripteur_code).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const lien = texte(o.url_avis);

  return {
    id,
    objet,
    acheteur: texte(o.nomacheteur).replace(/\s+/g, " "),
    parution: texte(o.dateparution).slice(0, 10),
    limite: limiteIso,
    jourLimite: echeance.jour,
    heureLimite: echeance.heure,
    departements: [...new Set(liste(o.code_departement))],
    descripteurs: codes.map((code) => ({ code, libelle: libelleDuDescripteur(code) })),
    types: [...new Set(liste(o.type_marche).map((t) => t.toUpperCase()))],
    famille: texte(o.famille_libelle),
    procedure: texte(o.procedure_libelle),
    rectificatif: texte(o.etat).toUpperCase() === "RECTIFICATIF",
    criteres: liste(o.criteres),
    // Seul le site officiel est accepté comme destination : un lien venu d'ailleurs n'est pas suivi.
    url: /^https:\/\/www\.boamp\.fr\//.test(lien) ? lien : urlDeLAvis(id),
    precedents: [...new Set(liste(o.annonce_lie).filter(identifiantValide))].filter((n) => n !== id),
  };
}

/** Une annonce annulée n'a plus à être proposée. */
export const estAnnulee = (ligne: unknown): boolean => texte(((ligne ?? {}) as Record<string, unknown>).etat).toUpperCase() === "ANNULATION";

const JOUR = 86_400_000;
/** Le jour qu'il est à Paris, « AAAA-MM-JJ ». */
export const jourDeParis = (d: Date): string => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** Les familles du BOAMP dont le formulaire est national : « FNS » (FNSimple) et « MAPA ». */
const FAMILLES_NATIONALES = new Set(["FNS", "MAPA"]);

/**
 * Le jour et l'heure limites, tels que l'ACHETEUR les a écrits.
 *
 * ⚠️  `datelimitereponse` a l'air d'un instant (« 2026-11-03T12:00:00+00:00 »),
 *     et n'en est pas toujours un. Relevé le 12/10/2026 sur 300 avis ouverts,
 *     en comparant ce champ à la date écrite dans le corps de chaque avis :
 *
 *       • avis NATIONAUX (familles « FNS » et « MAPA », 59 avis) : c'est l'heure
 *         saisie par l'acheteur, recopiée telle quelle et étiquetée UTC — « midi »
 *         s'écrit « 12:00+00:00 ». La convertir à l'heure de Paris affichait
 *         13 h pour un dépôt à midi : une heure de TROP, sur la seule ligne qui
 *         ne pardonne pas. Lue telle qu'écrite, elle est juste 59 fois sur 59 ;
 *
 *       • avis EUROPÉENS (famille « JOUE », 241 avis) : un vrai instant, mais
 *         calculé avec le décalage que la plateforme de l'acheteur a posé —
 *         souvent celui du jour de la SAISIE (« +02:00 » en octobre) pour une
 *         échéance de novembre. L'heure convertie est juste pour 155 avis,
 *         fausse d'une heure ou plus pour 86. Le JOUR, lui, est juste (238 sur
 *         241 ; les trois autres portent plusieurs dates limites, une par lot).
 *
 * D'où la règle : national → le jour ET l'heure, lus tels qu'écrits ; sinon →
 * le jour seul, à Paris. Une heure qu'on ne sait pas juste ne s'affiche pas :
 * l'avis officiel la porte, et le résumé la lit dans le corps de l'avis.
 */
export function echeanceDe(limite: string | null, famille: string): { jour: string | null; heure: string | null } {
  if (!limite || Number.isNaN(Date.parse(limite))) return { jour: null, heure: null };
  const iso = new Date(limite).toISOString();
  if (FAMILLES_NATIONALES.has(famille.trim().toUpperCase())) return { jour: iso.slice(0, 10), heure: iso.slice(11, 16) };
  return { jour: jourDeParis(new Date(limite)), heure: null };
}

/**
 * Les jours qu'il reste pour répondre, comptés en jours CALENDAIRES : une date
 * limite demain à 9 h, c'est « demain », pas « dans 0 jour ».
 * `null` sans date limite ; négatif si elle est passée.
 */
export function joursRestants(jourLimite: string | null, maintenant: Date): number | null {
  if (!jourLimite || !/^\d{4}-\d{2}-\d{2}$/.test(jourLimite)) return null;
  const aMinuit = (jour: string) => Date.parse(`${jour}T00:00:00Z`);
  return Math.round((aMinuit(jourLimite) - aMinuit(jourDeParis(maintenant))) / JOUR);
}
