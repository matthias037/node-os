/**
 * Le commercial d'une piste ou d'une affaire, et ce que chacun voit du CRM
 * (12/10/2026).
 *
 * ── Ce que le CRM applique, et qu'aucun écran ne disait ─────────────────────
 *
 * Le module de droits du CRM (`crm/permissions/org_hierarchy.py`, côté Frappe)
 * ne montre à un « Commercial » (`Sales User`) que les pistes et les affaires
 * dont il est LE COMMERCIAL (`lead_owner`, `deal_owner`), ou qu'on lui a
 * attribuées. Le Dirigeant et le « Responsable Commercial » (`Sales Manager`)
 * voient tout.
 *
 * Mesuré le 12/10/2026, sur le site d'un client et sur un Frappe du poste :
 *
 *   • 455 pistes, aucune n'a de commercial : le salarié invité en voit 0 ;
 *   • une piste créée PAR un Commercial sans remplir « Commercial » lui est
 *     aussitôt invisible — absente de sa liste, fiche refusée (403). Or nos
 *     écrans ne remplissaient jamais ce champ : tout ce qu'un Commercial
 *     créait disparaissait sous ses yeux ;
 *   • la même, avec lui pour commercial, se voit et s'ouvre.
 *
 * ── La règle posée ici ──────────────────────────────────────────────────────
 *
 * Celui qui crée une piste ou une affaire sans désigner de commercial EN
 * DEVIENT le commercial — sauf le Dirigeant, qui voit tout et pour qui « sans
 * commercial » veut dire « à répartir ».
 *
 * ⚠️  « Sauf le Dirigeant », et non « sauf qui voit tout ». Le rôle CRM d'un
 *     salarié est copié vers Frappe par une file : entre la base et Frappe, il
 *     peut différer un instant. Le Dirigeant, lui, est administrateur du site
 *     par construction. Un Responsable Commercial salarié devient donc le
 *     commercial de ce qu'il crée — ce qui ne lui retire rien.
 *
 * ⚠️  Ne remplace JAMAIS un commercial choisi : confier une piste à un
 *     collègue dès sa création reste possible.
 *
 * PUR : ni réseau ni base. Les écrans (`lib/erp/api.ts`), l'assistant
 * (`lib/atelier/comme-l-ecran.ts`) et la route (`/api/crm/portee`) s'en
 * servent tels quels.
 */

/** Le champ qui porte le commercial, par type de document — le même que celui que le CRM regarde. */
export const CHAMP_DU_COMMERCIAL: Readonly<Record<string, string>> = {
  "CRM Lead": "lead_owner",
  "CRM Deal": "deal_owner",
};

export function champDuCommercial(doctype: string): string | null {
  return Object.hasOwn(CHAMP_DU_COMMERCIAL, doctype) ? CHAMP_DU_COMMERCIAL[doctype] : null;
}

function vide(valeur: unknown): boolean {
  return valeur === undefined || valeur === null || (typeof valeur === "string" && valeur.trim() === "");
}

/** Ce document a-t-il besoin qu'on lui pose un commercial ? Faux pour tout autre type. */
export function sansCommercial(doctype: string, donnees: Record<string, unknown>): boolean {
  const champ = champDuCommercial(doctype);
  return champ !== null && vide(donnees[champ]);
}

/**
 * Celui qui crée, s'il doit devenir le commercial de ce qu'il crée : son
 * identifiant Frappe, ou `null` pour le Dirigeant.
 */
export function createurQuiGarde(personne: { dirigeant: boolean; adresse: string }): string | null {
  if (personne.dirigeant) return null;
  const adresse = personne.adresse.trim();
  return adresse === "" ? null : adresse;
}

/**
 * Les données d'une CRÉATION, avec leur commercial.
 *
 * Rend les mêmes données quand il n'y a rien à poser : un autre type de
 * document, un commercial déjà choisi, ou personne à désigner.
 */
export function avecLeCommercial(
  doctype: string,
  donnees: Record<string, unknown>,
  createur: string | null,
): Record<string, unknown> {
  const champ = champDuCommercial(doctype);
  if (champ === null || createur === null || !vide(donnees[champ])) return donnees;
  return { ...donnees, [champ]: createur };
}

// ── Ce que chacun voit ────────────────────────────────────────────────────

/** « tout » : chaque piste de l'entreprise. « les-siennes » : celles dont on est le commercial. */
export type PorteeCrm = "tout" | "les-siennes";

/** Le rôle du catalogue qui voit toutes les pistes et les affaires. */
export const ROLE_QUI_VOIT_TOUT = "Sales Manager";

/**
 * Ce que voit une personne, d'après son rôle NØDE OS et son rôle sur le CRM.
 *
 * Sans rôle connu sur le CRM, la réponse est la plus étroite : annoncer « vous
 * voyez tout » à quelqu'un qui ne voit rien serait le défaut que ce module
 * corrige.
 */
export function porteeCrm(dirigeant: boolean, roleCrm: string | null): PorteeCrm {
  return dirigeant || roleCrm === ROLE_QUI_VOIT_TOUT ? "tout" : "les-siennes";
}

/**
 * Ce que chaque rôle du CRM laisse voir, dit sous le choix du rôle (Paramètres
 * → Équipe). C'est là que le Dirigeant décide : c'est là qu'il doit le lire.
 */
export const PORTEE_DES_ROLES: Readonly<Record<string, string>> = {
  "Sales User": "Ne voit que les pistes et les affaires dont il est le commercial.",
  "Sales Manager": "Voit toutes les pistes et les affaires.",
};

/** Ce que la route `/api/crm/portee` rend à l'écran. */
export interface MaPortee {
  /** À poser comme commercial sur ce que la personne crée ; `null` pour le Dirigeant. */
  createur: string | null;
  portee: PorteeCrm;
}

/**
 * La réponse de la route, relue champ par champ — `null` si elle n'a pas la
 * forme attendue. Une réponse illisible ne vaut pas « personne à désigner » :
 * l'écran doit savoir qu'il ne sait pas.
 */
export function lireMaPortee(recu: unknown): MaPortee | null {
  if (typeof recu !== "object" || recu === null) return null;
  const { createur, portee } = recu as { createur?: unknown; portee?: unknown };
  if (portee !== "tout" && portee !== "les-siennes") return null;
  if (createur === null) return { createur: null, portee };
  if (typeof createur !== "string" || createur.trim() === "") return null;
  return { createur, portee };
}
