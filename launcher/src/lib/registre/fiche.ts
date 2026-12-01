import { ACTIVITES, NATURES_JURIDIQUES, TRANCHES_D_EFFECTIF } from "@/lib/registre/nomenclatures";
import { nomDiffusible } from "@/lib/registre/siren";

// Ce qui ne demande aucune table vit dans `siren.ts`, pour les écrans ; on le rend d'ici aussi, pour le serveur.
export { nomDiffusible, sirenDe } from "@/lib/registre/siren";

/**
 * La fiche d'une entreprise — ou d'un acheteur public — au registre de l'État
 * (`recherche-entreprises.api.gouv.fr`), lue et mise en clair.
 *
 * ── Ce qu'on en lit, et rien d'autre ────────────────────────────────────────
 *
 * Le nom, la forme juridique, l'activité, l'adresse du siège, la tranche
 * d'effectif, l'année de création, le nombre d'établissements ouverts : ce qui
 * décrit l'ORGANISME.
 *
 * ⚠️  CE QU'ON NE LIT PAS. La réponse du registre porte aussi des PERSONNES :
 *     les dirigeants d'une société, et — relevé le 12/10/2026 sur la fiche d'une
 *     commune — ses 55 élus, avec leur année de naissance. Rien de cela n'est
 *     lu ici : ce module ne touche ni à `dirigeants`, ni à `complements ›
 *     collectivite_territoriale › elus`. Qui en a besoin le lit ailleurs, pour
 *     une raison écrite (`dirigeants.ts`, pour « Compléter » une fiche du CRM).
 *
 * ⚠️  UN NOM « NON DIFFUSIBLE » N'EST PAS UN NOM. Un entrepreneur individuel peut
 *     s'opposer à la diffusion de ses données : le registre rend alors
 *     « [NON-DIFFUSIBLE] » à la place de son nom et de son adresse. Affiché, il
 *     se lirait comme une raison sociale.
 *
 * ⚠️  Un code sans libellé dans nos tables (`nomenclatures.ts`) rend un champ
 *     VIDE : l'écran se tait, il n'invente pas.
 *
 * ⚠️  PUR : partagé par le serveur et les essais. PAS par les écrans, qui n'en
 *     prennent que les TYPES : ce module tire les nomenclatures (60 Ko).
 */

export interface FicheDEntreprise {
  siren: string;
  /** Le SIRET du siège. */
  siret: string;
  /** Le nom au registre ; vide quand sa diffusion a été refusée. */
  nom: string;
  /** « Commune et commune nouvelle », « SAS, société par actions simplifiée »… */
  forme: string;
  /** Le code d'activité (« 43.32A »), et son libellé quand on le connaît. */
  naf: string;
  activite: string;
  /** L'adresse du siège, telle que le registre l'écrit ; vide quand sa diffusion a été refusée. */
  adresse: string;
  codePostal: string;
  ville: string;
  /** Le département du siège, tel que le registre l'écrit (« 14 », « 01 », « 2A »). */
  departement: string;
  /** « 20 à 49 salariés » ; vide quand le registre ne le dit pas. */
  effectif: string;
  /** L'année où cet effectif a été relevé : il date souvent de deux ans. */
  anneeDeLEffectif: string;
  /** L'année de création. */
  creation: string;
  /** Vrai quand le registre la dit cessée. */
  cessee: boolean;
  /** Le nombre d'établissements ouverts ; `null` quand le registre ne le dit pas. */
  etablissements: number | null;
}

const texte = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/**
 * Les résultats d'une recherche au registre → la fiche du SIREN demandé, ou
 * `null`.
 *
 * Le registre cherche aussi par NOM : interrogé avec neuf chiffres, il peut
 * rendre une autre entreprise. On ne retient que la fiche dont le SIREN est
 * exactement celui demandé.
 */
export function lireFicheDuRegistre(resultats: unknown, siren: string): FicheDEntreprise | null {
  if (!/^\d{9}$/.test(siren) || !Array.isArray(resultats)) return null;
  const fiche = resultats.find((r): r is Record<string, unknown> => typeof r === "object" && r !== null && (r as Record<string, unknown>).siren === siren);
  return fiche ? ficheDe(fiche) : null;
}

/** Un résultat du registre → sa fiche, ou `null` s'il n'a pas de SIREN lisible. */
export function ficheDe(resultat: unknown): FicheDEntreprise | null {
  if (typeof resultat !== "object" || resultat === null) return null;
  const fiche = resultat as Record<string, unknown>;
  const siren = texte(fiche.siren);
  if (!/^\d{9}$/.test(siren)) return null;
  const siege = (typeof fiche.siege === "object" && fiche.siege !== null ? fiche.siege : {}) as Record<string, unknown>;

  const naf = texte(fiche.activite_principale);
  const tranche = texte(fiche.tranche_effectif_salarie);
  const ouverts = fiche.nombre_etablissements_ouverts;
  return {
    siren,
    siret: /^\d{14}$/.test(texte(siege.siret)) ? texte(siege.siret) : "",
    nom: nomDiffusible(texte(fiche.nom_complet)),
    forme: NATURES_JURIDIQUES[texte(fiche.nature_juridique)] ?? "",
    naf,
    activite: ACTIVITES[naf] ?? "",
    adresse: nomDiffusible(texte(siege.adresse)),
    codePostal: nomDiffusible(texte(siege.code_postal)),
    ville: nomDiffusible(texte(siege.libelle_commune)),
    departement: texte(siege.departement),
    // « NN » : aucune donnée d'effectif. Ce n'est pas « zéro salarié », et l'afficher le laisserait croire.
    effectif: tranche === "NN" ? "" : (TRANCHES_D_EFFECTIF[tranche] ?? ""),
    anneeDeLEffectif: tranche && tranche !== "NN" && TRANCHES_D_EFFECTIF[tranche] ? texte(fiche.annee_tranche_effectif_salarie) : "",
    creation: /^\d{4}/.exec(texte(fiche.date_creation))?.[0] ?? "",
    cessee: texte(fiche.etat_administratif) === "C",
    etablissements: typeof ouverts === "number" && Number.isInteger(ouverts) && ouverts >= 0 ? ouverts : null,
  };
}
