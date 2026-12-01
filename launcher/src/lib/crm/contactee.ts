import "server-only";

import { listDocsOnTarget, updateDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { pistesAPasserContactees } from "@/lib/crm/contactee-regle";

/**
 * Une piste à qui l'on écrit devient « Contactée » (21/10/2026).
 *
 * Constat de Matthias : « j'en ai contacté plein et rien n'a changé ». Rien,
 * dans NØDE OS, ne faisait passer une piste de « Nouvelle » à « Contactée » —
 * il fallait le faire à la main, fiche par fiche, et la carte restait bleue.
 *
 * Appelée par `expedier` (lib/mail/envoi), par où part TOUT message : l'écran de
 * messagerie, la fiche, Autopilot, les séquences Growth. Seules les pistes
 * « Nouvelle » bougent (`contactee-regle`) : une piste qualifiée, à
 * entretenir ou sans suite ne redescend jamais.
 *
 * Jamais bloquante : le message est PARTI quand on arrive ici. Un échec se dit
 * au journal et n'annule rien.
 */
export async function marquerPistesContactees(
  target: FrappeTarget,
  adresses: readonly string[],
  /**
   * La piste dont le message part de la fiche (le document joint à l'envoi) :
   * contactée même sans adresse sur sa fiche — 25 des 58 pistes rattrapées
   * sur node-tech l'avaient été ainsi.
   */
  pisteDuDocument?: string,
): Promise<string[]> {
  if (adresses.length === 0 && !pisteDuDocument) return [];
  try {
    const pistes = await listDocsOnTarget<{ name: string; status: string; email: string }>(target, "CRM Lead", {
      fields: ["name", "status", "email"],
      filters: [["status", "=", "New"]],
      orFilters: [
        ...(adresses.length ? [["email", "in", [...adresses]]] : []),
        ...(pisteDuDocument ? [["name", "=", pisteDuDocument]] : []),
      ],
      limit: 200,
    });
    const aPasser = pistesAPasserContactees(pistes, adresses, pisteDuDocument);
    for (const nom of aPasser) await updateDocOnTarget(target, "CRM Lead", nom, { status: "Contacted" });
    return aPasser;
  } catch (err) {
    console.error("[crm] pistes non passées « Contactée »", err instanceof Error ? err.message : err);
    return [];
  }
}
