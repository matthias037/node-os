import { RESSOURCES_ERP } from "@/config/erp";
import { METIER_PAR_DEFAUT, estUnMetier, metierDe, type MetierId } from "@/config/metiers";

/**
 * Ce que l'ERP d'une entreprise affiche : son métier, et ce que son Dirigeant
 * a coché ou décoché ensuite.
 *
 * ── Le réglage ──────────────────────────────────────────────────────────────
 *
 * Trois choses : le métier, les écrans AJOUTÉS à ce que ce métier affiche, et
 * ceux qui en sont RETIRÉS. On garde les écarts au métier, pas la liste
 * entière : un écran ajouté demain à l'ERP arrive chez les entreprises dont le
 * métier l'affiche, sans que chacune ait à revenir cocher une case.
 *
 * ── Pas de réglage ──────────────────────────────────────────────────────────
 *
 * Une entreprise qui n'a rien choisi voit TOUT l'ERP, comme avant les métiers.
 * Rien n'est déduit à sa place : le métier proposé d'après son code d'activité
 * (`lib/metier/naf.ts`) est une proposition affichée, jamais un réglage.
 *
 * ⚠️  Ces listes disent ce que l'interface PROPOSE — menu, tableau de bord,
 *     assistant. Elles ne ferment aucune adresse et ne protègent aucune
 *     donnée : voir `config/metiers.ts`.
 *
 * PUR : le serveur, l'écran et les essais lisent les mêmes règles.
 */

/** La clé d'un écran, telle que les menus et l'assistant la lisent : `erp/devis`. */
export type CleDEcran = string;

export interface ReglageDeMetier {
  metier: MetierId;
  /** Écrans affichés EN PLUS de ceux du métier. */
  ajoutes: CleDEcran[];
  /** Écrans du métier que le Dirigeant a décochés. */
  retires: CleDEcran[];
}

const cle = (slug: string): CleDEcran => `erp/${slug}`;

/** Tous les écrans de l'ERP, dans l'ordre du registre. */
export function ecransDeLErp(): CleDEcran[] {
  return RESSOURCES_ERP.map((r) => cle(r.slug));
}

/** Les écrans qu'un métier affiche, tels quels — avant tout choix du Dirigeant. */
export function ecransDuMetier(metier: MetierId): CleDEcran[] {
  const tous = ecransDeLErp();
  const prevus = metierDe(metier).ecrans;
  if (prevus === null) return tous;
  const retenus = new Set(prevus.map(cle));
  return tous.filter((e) => retenus.has(e));
}

/**
 * Un réglage venu d'ailleurs (la base, le navigateur) ramené à ce que l'ERP
 * connaît : un métier du catalogue, des écrans qui existent, sans doublon ni
 * contradiction, dans l'ordre du registre.
 *
 * Un métier inconnu — retiré du catalogue depuis — vaut « tout l'ERP » : mieux
 * vaut trop montrer que faire disparaître des écrans sans raison lisible.
 */
export function normaliserReglage(brut: unknown): ReglageDeMetier {
  const o = (brut ?? {}) as Record<string, unknown>;
  const metier = estUnMetier(o.metier) ? o.metier : METIER_PAR_DEFAUT;
  const connus = ecransDeLErp();
  const duMetier = new Set(ecransDuMetier(metier));
  const liste = (v: unknown): Set<string> => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

  const demandesRetires = liste(o.retires);
  const demandesAjoutes = liste(o.ajoutes);
  // Retirer ne vaut que pour un écran du métier ; ajouter, que pour un écran
  // qu'il n'affiche pas. Le même écran dans les deux listes : il reste retiré.
  const retires = connus.filter((e) => duMetier.has(e) && demandesRetires.has(e));
  const ajoutes = connus.filter((e) => !duMetier.has(e) && demandesAjoutes.has(e) && !demandesRetires.has(e));
  return { metier, ajoutes, retires };
}

/** Les écrans que l'ERP affiche pour ce réglage ; tous, sans réglage. */
export function ecransAffiches(reglage: ReglageDeMetier | null): CleDEcran[] {
  if (!reglage) return ecransDeLErp();
  const r = normaliserReglage(reglage);
  const retires = new Set(r.retires);
  const affiches = new Set([...ecransDuMetier(r.metier), ...r.ajoutes]);
  return ecransDeLErp().filter((e) => affiches.has(e) && !retires.has(e));
}

/** Les écrans que l'ERP ne propose PAS à cette entreprise. Vide sans réglage. */
export function ecransCaches(reglage: ReglageDeMetier | null): CleDEcran[] {
  const affiches = new Set(ecransAffiches(reglage));
  return ecransDeLErp().filter((e) => !affiches.has(e));
}

/**
 * Le réglage qui correspond à ce que le Dirigeant a sous les yeux : un métier,
 * et la liste des écrans cochés. Les écarts au métier sont calculés ici — il
 * ne raisonne jamais en « ajouté » ou « retiré ».
 */
export function reglageDepuisLesCoches(metier: MetierId, coches: readonly CleDEcran[]): ReglageDeMetier {
  const choisis = new Set(coches);
  const duMetier = ecransDuMetier(metier);
  const prevus = new Set(duMetier);
  return normaliserReglage({
    metier,
    retires: duMetier.filter((e) => !choisis.has(e)),
    ajoutes: ecransDeLErp().filter((e) => choisis.has(e) && !prevus.has(e)),
  });
}

/** Un ERP sans aucun écran n'est pas un réglage : c'est une erreur de saisie. */
export const ECRANS_MINIMUM = 1;
