import "server-only";

import { FrappeWriteError, getDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { NOM_HORAIRE } from "@/lib/pointage/horaires";
import { etatDesCodes, type EtatCode, type SalarieLu } from "@/lib/pointage/etat-codes";

/**
 * Le personnel tel que le Dirigeant le voit, et ce que vaut chaque code.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  POURQUOI CE FICHIER EXISTE (19/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'écran disait « Aucun salarié lisible » et, juste en dessous, « Franck Pogu ·
 * Code à 6 chiffres · activer l'assiduité ». Les deux venaient de sources
 * différentes qui ne se parlaient pas : la liste lisait chez ERPNext les
 * salariés `Active`, les codes vivent dans NOTRE base et ne sont synchronisés
 * avec rien. Un code survit donc à une fiche passée « Partie », supprimée, ou
 * rattachée à une société que le Dirigeant ne voit pas — et l'écran continuait
 * d'offrir « activer l'assiduité » pour une personne que la borne REFUSE.
 *
 * Trois façons, mesurées sur un vrai Frappe, de disparaître de la liste sans
 * aucune erreur :
 *
 *   • le statut : la lecture ne demandait que `status = Active` ;
 *   • la suppression : un code garde le nom d'une fiche qui n'existe plus ;
 *   • la société : chaque compte porte une `User Permission` sur `Company`
 *     appliquée à TOUS les doctypes ; une fiche d'une autre société est filtrée
 *     de la liste en silence (`get_list` ne lève rien), et refusée en 403 à la
 *     lecture directe. Le compte de service, lui, la voit.
 *
 * On lit donc TOUT le personnel visible, statut compris, puis on sonde une à
 * une les fiches des codes absents de la liste — avec la clé du Dirigeant,
 * jamais avec le compte de service : ce qu'il ne peut pas lire, il ne doit pas
 * l'apprendre ici. On sait seulement lui dire qu'il ne le voit pas.
 */

export interface PersonnelLu {
  /** Faux si ERPNext a refusé la lecture du personnel : l'écran le DIT. */
  lu: boolean;
  salaries: SalarieLu[];
  etats: Record<string, EtatCode>;
}

export async function lirePersonnel(
  cible: FrappeTarget,
  codes: ReadonlyArray<{ employe: string }>,
): Promise<PersonnelLu> {
  let lignes: Array<{ name: string; employee_name?: string; status?: string; default_shift?: string }>;
  try {
    lignes = await listDocsOnTarget(cible, "Employee", {
      fields: ["name", "employee_name", "status", "default_shift"],
      orderBy: "employee_name asc",
      limit: 500,
    });
  } catch {
    return { lu: false, salaries: [], etats: {} };
  }

  const salaries: SalarieLu[] = lignes.map((l) => ({
    id: l.name,
    nom: l.employee_name?.trim() || l.name,
    statut: l.status ?? "Active",
    rattache: l.default_shift === NOM_HORAIRE,
  }));

  // Les codes dont la fiche n'est pas dans la liste : une lecture chacun. Il y
  // en a peu — un code orphelin est une anomalie, pas un régime.
  const connus = new Set(salaries.map((s) => s.id));
  const sondes: Record<string, "absente" | "refusee" | "illisible"> = {};
  await Promise.all(
    codes
      .filter((c) => !connus.has(c.employe))
      .map(async (c) => {
        try {
          const fiche = await getDocOnTarget<{ name: string }>(cible, "Employee", c.employe, ["name"]);
          // Lisible seule, absente de la liste : la liste a été coupée à 500.
          sondes[c.employe] = fiche ? "illisible" : "absente";
        } catch (err) {
          sondes[c.employe] =
            err instanceof FrappeWriteError && err.status === 403 ? "refusee" : "illisible";
        }
      }),
  );

  return { lu: true, salaries, etats: etatDesCodes(codes, salaries, sondes) };
}
