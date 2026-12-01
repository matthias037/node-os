/**
 * Ce que vaut un code de pointage, au regard de la fiche du salarié chez ERPNext.
 *
 * Fonction pure, partagée par la route et par les tests — voir `salaries.ts`
 * pour le défaut qui l'a fait naître (19/10/2026).
 *
 * ⚠️  Le mot est celui de la BORNE : « actif » veut dire que la borne accepte ce
 *     code (`pointer()` exige `status === "Active"`). Tout autre état est un
 *     code qu'elle refuse, et l'écran doit le dire au lieu d'offrir
 *     « activer l'assiduité » pour une personne qui ne pourra jamais pointer.
 */

export interface SalarieLu {
  id: string;
  nom: string;
  /** Le statut ERPNext : Active, Inactive, Suspended, Left. */
  statut: string;
  rattache: boolean;
}

export type EtatCode =
  /** La borne accepte ce code. */
  | "actif"
  /** La fiche existe mais n'est plus « Active » : la borne refuse. */
  | "inactif"
  /** La fiche n'existe plus chez ERPNext. */
  | "supprime"
  /** La fiche existe, mais le Dirigeant n'a pas le droit de la lire (autre société). */
  | "hors_droits"
  /** Lecture impossible pour une autre raison (site injoignable, liste tronquée). */
  | "inconnu";

export function etatDesCodes(
  codes: ReadonlyArray<{ employe: string }>,
  salaries: ReadonlyArray<SalarieLu>,
  sondes: Readonly<Record<string, "absente" | "refusee" | "illisible">>,
): Record<string, EtatCode> {
  const parId = new Map(salaries.map((s) => [s.id, s]));
  const etats: Record<string, EtatCode> = {};
  for (const { employe } of codes) {
    const s = parId.get(employe);
    if (s) {
      etats[employe] = s.statut === "Active" ? "actif" : "inactif";
      continue;
    }
    const sonde = sondes[employe];
    etats[employe] = sonde === "absente" ? "supprime" : sonde === "refusee" ? "hors_droits" : "inconnu";
  }
  return etats;
}

/** Ce que l'écran dit d'un code que la borne refuse. `null` : rien à dire. */
export function motifDuCode(etat: EtatCode | undefined, statut?: string): string | null {
  switch (etat) {
    case "actif":
    case undefined:
      return null;
    case "inactif":
      return `fiche « ${STATUTS[statut ?? ""] ?? statut ?? "inactive"} » dans le RH : la borne refuse ce code`;
    case "supprime":
      return "fiche supprimée du RH : la borne refuse ce code";
    case "hors_droits":
      return "fiche d'une autre société, que votre compte ne voit pas : la borne refuse ce code";
    case "inconnu":
      return "fiche illisible pour l'instant : réessayez plus tard";
  }
}

/** Les statuts d'ERPNext, dans les mots de l'écran RH. */
export const STATUTS: Record<string, string> = {
  Active: "Actif",
  Inactive: "Inactif",
  Suspended: "Suspendu",
  Left: "Parti",
};

/**
 * Une heure de Frappe, rendue lisible par un champ `<input type="time">`.
 *
 * ⚠️  Frappe sérialise un champ `Time` comme un `timedelta` Python : « 9:00:00 »,
 *     SANS zéro de tête avant dix heures. Coupé à cinq caractères, cela donnait
 *     « 9:00: », que le navigateur rejette : les deux champs de l'horaire
 *     restaient VIDES, et l'écran ne montrait que leurs libellés collés au
 *     bouton (« DébutFinMettre à jour », 19/10/2026).
 */
export function heureDeChamp(valeur: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(valeur ?? "").trim());
  if (!m) return "";
  const h = Number(m[1]);
  if (h > 23) return "";
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}
