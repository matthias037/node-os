import { CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE } from "@/config/crm-champs";
import type { Candidat } from "@/lib/registre/candidat";
import { sirenDe } from "@/lib/registre/siren";
import { texteDeNote } from "@/lib/texte-note";

/**
 * « Compléter » une fiche du CRM depuis le registre des entreprises : ce qu'on
 * y cherche, et ce qu'on y écrit.
 *
 * Demandé par le propriétaire le 12/10/2026 : « avoir plus d'infos sur les
 * entreprises » — un bouton sur ses pistes et ses entreprises, pour le SIREN,
 * l'activité, l'effectif, le dirigeant, l'adresse.
 *
 * ── Ce que le bouton écrit, et ce qu'il ne touche pas ───────────────────────
 *
 *   • des CHAMPS, seulement ceux que personne n'a remplis : l'effectif, le
 *     chiffre d'affaires, et — sur une piste — l'adresse ;
 *   • sur une piste, une NOTE « Registre des entreprises » : ce que le registre
 *     dit, ligne par ligne. Elle est mise à jour au lieu d'être redoublée.
 *
 * ⚠️  CE QUE LA PERSONNE A SAISI N'EST PAS ÉCRASÉ. Un effectif choisi, une
 *     adresse dans une autre commune (l'atelier, pas le siège) : gardés tels
 *     quels, et l'écran le dit.
 *
 * ⚠️  « 1-10 » N'EST PAS UN CHOIX. Mesuré sur un vrai Frappe le 12/10/2026 :
 *     l'effectif est une liste SANS ligne vide, et Frappe pose son premier
 *     choix — « 1-10 » — sur toute piste et toute entreprise créées sans le
 *     préciser. Les trois entreprises du site d'essai le portaient, sans que
 *     personne l'ait choisi ; une liste importée le porte sur toutes ses
 *     lignes. Rien ne distingue ce « 1-10 »-là d'un choix : il est traité comme
 *     un champ vide, et la tranche du registre le remplace. Tout autre choix
 *     est celui de quelqu'un : gardé.
 *
 * ⚠️  LE SECTEUR N'EST PAS TOUCHÉ. C'est un rangement que l'équipe fait à la
 *     main (le propriétaire a fusionné les siens un par un) : le libellé
 *     officiel d'un code d'activité irait se poser à côté de ses mots à lui.
 *     L'activité du registre va dans la note, où la recherche par métier la
 *     lit (`lib/atelier/activite.ts` : une ligne « Activité : … »).
 *
 * ⚠️  LE NOM DE LA PISTE NON PLUS : le dirigeant est écrit dans la note, pas à
 *     la place du contact que la personne a saisi.
 *
 * ⚠️  PUR : partagé par l'écran, l'essai sur un vrai Frappe et les essais. De
 *     `candidat.ts`, ce module ne prend que le TYPE : ce qui tourne dans le
 *     navigateur ne tire pas les nomenclatures (voir `siren.ts`).
 */

export type Cible = "piste" | "entreprise";

export const DOCTYPE_DE: Record<Cible, string> = { piste: "CRM Lead", entreprise: "CRM Organization" };

/** Le titre sous lequel la note est déposée — et retrouvée, pour ne pas la redoubler. */
export const TITRE_DE_LA_NOTE = "Registre des entreprises";

/** Frappe refuse un champ « Data » de plus de 140 caractères — et toute l'écriture avec (mesuré sur un vrai site). */
const LIMITE_DATA = 140;

/** L'effectif que Frappe pose de lui-même sur une fiche neuve : le premier choix de sa liste. */
export const EFFECTIF_D_OFFICE = "1-10";

const texte = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const aPlat = (v: string): string =>
  v
    .normalize("NFD")
    // Les accents, détachés de leur lettre par la décomposition : « Témoin » et « TEMOIN » sont la même ville.
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/* ─────────────────────────── Ce qu'on cherche ─────────────────────────── */

/**
 * Ce qu'on cherche au registre pour cette fiche : le nom de son entreprise, et
 * le code postal de la piste quand elle en porte un.
 *
 * ⚠️  Le nom d'une PERSONNE n'est jamais envoyé : une piste sans entreprise
 *     rend des termes vides, et l'écran demande le nom à chercher.
 */
export function termesDeLaFiche(cible: Cible, doc: Record<string, unknown>): { q: string; codePostal: string } {
  if (cible === "entreprise") return { q: texte(doc.organization_name) || texte(doc.name), codePostal: "" };
  const codePostal = texte(doc[CHAMP_CODE_POSTAL]);
  return { q: texte(doc.organization), codePostal: /^\d{5}$/.test(codePostal) ? codePostal : "" };
}

/** Le mot « SIREN » ou « SIRET », puis son numéro tout de suite — pas un numéro quelconque, ni un SIREN annoncé plus loin dans la phrase. */
const MENTION_DE_SIREN = /(?<![a-zà-ÿ])sire[nt]\s*:?\s*((?:\d[\s.]?){9,14})(?!\d)/i;

/**
 * Le SIREN qu'une note de la fiche donne déjà (« SIREN : 123 456 789 »), ou "".
 *
 * Les pistes venues d'un fichier le portent le plus souvent : avec lui, le
 * registre rend LA bonne entreprise, sans homonyme à départager.
 *
 * ⚠️  Un numéro n'est un SIREN que s'il est DIT tel. Neuf chiffres seuls sur
 *     une ligne peuvent être un téléphone, un numéro de dossier.
 */
export function sirenDesNotes(contenus: readonly unknown[]): string {
  for (const contenu of contenus) {
    if (typeof contenu !== "string") continue;
    for (const ligne of texteDeNote(contenu).split("\n")) {
      const siren = sirenDe(MENTION_DE_SIREN.exec(ligne)?.[1]);
      if (siren) return siren;
    }
  }
  return "";
}

/* ─────────────────────────── Ce qu'on écrit ─────────────────────────── */

export interface Completion {
  /** Les champs à écrire : ceux que la fiche laisse vides — et l'effectif que Frappe y a posé d'office. */
  champs: Record<string, unknown>;
  /** Ce qu'ils remplissent, dans les mots de l'écran : « l'effectif », « l'adresse ». */
  remplis: string[];
  /** Ce que la fiche disait déjà AUTREMENT, et qu'on ne touche pas. */
  gardes: string[];
}

/**
 * L'adresse du registre, dans les champs d'une piste.
 *
 *   1. la piste n'a aucune adresse → la rue, le code postal, la ville ;
 *   2. elle est dans la MÊME commune (même code postal ; à défaut, même nom de
 *      ville) → on complète ce qui lui manque ;
 *   3. elle est ailleurs → on n'y touche pas. Mêler sa ville à la rue du siège
 *      ferait une adresse qui n'existe pas.
 */
function adresse(doc: Record<string, unknown>, candidat: Candidat): { champs: Record<string, string>; gardee: boolean } {
  const duRegistre = {
    [CHAMP_ADRESSE]: candidat.rue.length <= LIMITE_DATA ? candidat.rue : "",
    [CHAMP_CODE_POSTAL]: /^\d{5}$/.test(candidat.codePostal) ? candidat.codePostal : "",
    [CHAMP_VILLE]: candidat.ville.length <= LIMITE_DATA ? candidat.ville : "",
  };
  // Sans code postal ni ville, le registre n'a pas d'adresse à donner.
  if (!duRegistre[CHAMP_CODE_POSTAL] || !duRegistre[CHAMP_VILLE]) return { champs: {}, gardee: false };

  const deLaFiche = { [CHAMP_ADRESSE]: texte(doc[CHAMP_ADRESSE]), [CHAMP_CODE_POSTAL]: texte(doc[CHAMP_CODE_POSTAL]), [CHAMP_VILLE]: texte(doc[CHAMP_VILLE]) };
  const vide = !deLaFiche[CHAMP_ADRESSE] && !deLaFiche[CHAMP_CODE_POSTAL] && !deLaFiche[CHAMP_VILLE];
  const memeCommune = deLaFiche[CHAMP_CODE_POSTAL] ? deLaFiche[CHAMP_CODE_POSTAL] === duRegistre[CHAMP_CODE_POSTAL] : aPlat(deLaFiche[CHAMP_VILLE]) === aPlat(duRegistre[CHAMP_VILLE]);
  if (!vide && !memeCommune) return { champs: {}, gardee: true };

  const champs: Record<string, string> = {};
  for (const champ of [CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE] as const) {
    if (!deLaFiche[champ] && duRegistre[champ]) champs[champ] = duRegistre[champ];
  }
  return { champs, gardee: false };
}

/**
 * Ce que « Ajouter à la fiche » écrirait dans les champs de CETTE fiche.
 *
 * `avecAdresse` : le site porte les champs d'adresse que NØDE OS ajoute aux
 * pistes (`config/crm-champs.ts`). Écrire un champ que Frappe ne connaît pas
 * serait accepté puis ignoré : mieux vaut ne pas le promettre.
 */
export function completion(cible: Cible, doc: Record<string, unknown>, candidat: Candidat, avecAdresse: boolean): Completion {
  const champs: Record<string, unknown> = {};
  const remplis: string[] = [];
  const gardes: string[] = [];

  if (candidat.taille) {
    const actuel = texte(doc.no_of_employees);
    if (actuel === candidat.taille) {
      // La fiche dit déjà ce que dit le registre.
    } else if (!actuel || actuel === EFFECTIF_D_OFFICE) {
      champs.no_of_employees = candidat.taille;
      remplis.push("l'effectif");
    } else gardes.push("l'effectif");
  }

  if (candidat.chiffre) {
    const actuel = Number(doc.annual_revenue) || 0;
    if (actuel <= 0) {
      champs.annual_revenue = candidat.chiffre.montant;
      remplis.push("le chiffre d'affaires");
    } else if (Math.round(actuel) !== candidat.chiffre.montant) gardes.push("le chiffre d'affaires");
  }

  if (cible === "piste" && avecAdresse) {
    const a = adresse(doc, candidat);
    if (Object.keys(a.champs).length > 0) {
      Object.assign(champs, a.champs);
      remplis.push("l'adresse");
    } else if (a.gardee) gardes.push("l'adresse");
  }

  return { champs, remplis, gardes };
}

/* ─────────────────────────────── La note ─────────────────────────────── */

/** « 878234525 » → « 878 234 525 ». */
export const sirenEnClair = (siren: string): string => siren.replace(/^(\d{3})(\d{3})(\d{3})$/, "$1 $2 $3");

/** « 397 597 € » — l'espace des milliers est une espace ordinaire : une note se relit et se recopie. */
export const euros = (montant: number): string => `${String(Math.round(montant)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} €`;

/** Le même montant, pour une tuile : « 73,6 M€ », « 398 k€ », « 950 € ». */
export function montantCourt(montant: number): string {
  const dixiemes = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");
  if (montant >= 999_500) return `${dixiemes(montant / 1_000_000)} M€`;
  if (montant >= 1_000) return `${Math.round(montant / 1_000)} k€`;
  return `${Math.round(montant)} €`;
}

/** « 6 à 9 salariés (relevé en 2023) », ou « sans salarié déclaré », ou "". */
export function effectifEnClair(candidat: Pick<Candidat, "effectif" | "anneeDeLEffectif" | "sansSalarie">): string {
  if (candidat.effectif) return `${candidat.effectif}${candidat.anneeDeLEffectif ? ` (relevé en ${candidat.anneeDeLEffectif})` : ""}`;
  return candidat.sansSalarie ? "sans salarié déclaré" : "";
}

/**
 * La note déposée sur une piste : une ligne par fait, chacune sous son libellé.
 *
 * ── Pourquoi ces libellés-là ────────────────────────────────────────────────
 *
 * La recherche par métier de l'assistant lit les notes ligne par ligne
 * (`lib/atelier/activite.ts`). « Activité : … » y dit le métier ; « Dirigeant »,
 * « Adresse », « SIREN », « Source » y sont écartés — un dirigeant nommé
 * CHARPENTIER n'est pas un charpentier. Un essai tient les deux d'accord.
 *
 * `jour` : la date de lecture, écrite par l'appelant (« 12/10/2026 ») — ce que
 * dit le registre change, la note dit de quand elle date.
 */
export function noteDuRegistre(candidat: Candidat, jour: string): string {
  const dirigeants = candidat.dirigeants.map((d) => (d.qualite ? `${d.nom} (${d.qualite})` : d.nom));
  return [
    candidat.cessee ? "État : cessée, d'après le registre" : "",
    candidat.activite || candidat.naf ? `Activité : ${[candidat.activite, candidat.naf ? `(NAF ${candidat.naf})` : ""].filter(Boolean).join(" ")}` : "",
    candidat.forme ? `Forme : ${candidat.forme}` : "",
    effectifEnClair(candidat) ? `Effectif : ${effectifEnClair(candidat)}` : "",
    candidat.chiffre ? `Chiffre d'affaires : ${euros(candidat.chiffre.montant)} (${candidat.chiffre.annee})` : "",
    candidat.creation ? `Création : ${candidat.creation}` : "",
    dirigeants.length > 0 ? `${dirigeants.length > 1 ? "Dirigeants" : "Dirigeant"} : ${dirigeants.join(", ")}` : "",
    candidat.adresse ? `Adresse : ${candidat.adresse}` : "",
    `SIREN : ${sirenEnClair(candidat.siren)}`,
    candidat.etablissements !== null && candidat.etablissements > 1 ? `Établissements ouverts : ${candidat.etablissements}` : "",
    `Source : registre des entreprises (État), lu le ${jour}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/* ───────────────────────── Ce que l'écran en dit ───────────────────────── */

export interface Ajout {
  remplis: string[];
  gardes: string[];
  /** `null` : pas de note sur ce type de fiche. */
  note: "creee" | "mise-a-jour" | "refusee" | null;
  /** Ce que Frappe a répondu en refusant les champs ; `null` quand ils sont passés, ou qu'il n'y en avait pas. */
  refusDesChamps: string | null;
}

/** « l'effectif, l'adresse et une note ». */
export const enumeration = (mots: readonly string[]): string => (mots.length > 1 ? `${mots.slice(0, -1).join(", ")} et ${mots[mots.length - 1]}` : (mots[0] ?? ""));

/**
 * Ce que « Ajouter à la fiche » va écrire, dit AVANT le clic : les champs, et —
 * sur une piste — la note, qui est toujours à déposer ou à mettre à jour.
 * Vide : il n'y a rien à ajouter, et le bouton ne s'affiche pas.
 */
export function aAjouter(cible: Cible, doc: Record<string, unknown>, candidat: Candidat, avecAdresse: boolean): string[] {
  return [...completion(cible, doc, candidat, avecAdresse).remplis, ...(cible === "piste" ? ["une note"] : [])];
}

/** Ce que l'écran dit après le geste : ce qui a été fait, puis ce qui ne l'a pas été. */
export function phrasesDeLAjout(ajout: Ajout): { faits: string[]; reserves: string[] } {
  const ecrits = [...(ajout.refusDesChamps === null ? ajout.remplis : []), ...(ajout.note === "creee" ? ["une note"] : [])];
  const faits = [ecrits.length > 0 ? `Ajouté à la fiche : ${enumeration(ecrits)}.` : "", ajout.note === "mise-a-jour" ? `La note « ${TITRE_DE_LA_NOTE} » est mise à jour.` : ""].filter(Boolean);
  // Rien d'écrit et rien de refusé : la fiche portait déjà tout ce qu'on sait y ranger.
  if (faits.length === 0 && ajout.refusDesChamps === null && ajout.note !== "refusee") faits.push("Rien à ajouter : la fiche le disait déjà.");
  const reserves = [
    ajout.gardes.length > 0 ? `Gardé tel que vous l'aviez saisi : ${enumeration(ajout.gardes)}.` : "",
    ajout.refusDesChamps !== null ? `Les champs n'ont pas pu être remplis : ${ajout.refusDesChamps}` : "",
    ajout.note === "refusee" ? "La note n'a pas pu être ajoutée." : "",
  ].filter(Boolean);
  return { faits, reserves };
}
