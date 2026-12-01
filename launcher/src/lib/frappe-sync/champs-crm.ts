import "server-only";

import { CHAMPS_PERSONNALISES_CRM, type ChampPersonnalise } from "@/config/crm-champs";
import { CHAMPS_PERSONNALISES_ERP } from "@/config/erp-champs";
import { createDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Pose sur le site d'une entreprise les champs que NØDE OS ajoute aux pistes
 * (`config/crm-champs.ts`). Ne touche jamais à un champ qui existe.
 *
 * Même geste que `ensureInvoicingFields` pour la facturation : un
 * `Custom Field` par champ, créé par le compte de service s'il manque. Frappe
 * ajoute la colonne à la table en l'enregistrant.
 *
 * Rend le nombre de champs créés — zéro quand tout y était.
 */
export async function ensureCrmFields(target: FrappeTarget): Promise<number> {
  return assurerChamps(target, CHAMPS_PERSONNALISES_CRM);
}

/** Les champs de l'ERP (`config/erp-champs.ts`) : même geste, autre liste. */
export async function ensureErpFields(target: FrappeTarget): Promise<number> {
  return assurerChamps(target, CHAMPS_PERSONNALISES_ERP);
}

async function assurerChamps(target: FrappeTarget, voulus: readonly ChampPersonnalise[]): Promise<number> {
  // UNE lecture pour tous : six allers-retours par ouverture du CRM seraient
  // payés par chaque personne, pour apprendre presque toujours « tout y est ».
  const existants = await listDocsOnTarget<{ dt: string; fieldname: string }>(target, "Custom Field", {
    fields: ["dt", "fieldname"],
    filters: [
      ["dt", "in", [...new Set(voulus.map((c) => c.dt))]],
      ["fieldname", "in", voulus.map((c) => c.fieldname)],
    ],
    limit: voulus.length * 2,
  });
  const presents = new Set(existants.map((c) => `${c.dt}/${c.fieldname}`));

  let poses = 0;
  // L'un après l'autre, dans l'ordre : chacun se range après le précédent.
  for (const champ of voulus) {
    if (presents.has(`${champ.dt}/${champ.fieldname}`)) continue;
    await createDocOnTarget(target, "Custom Field", { ...champ });
    poses += 1;
  }
  return poses;
}
