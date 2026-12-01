import type { MissionCle } from "@/config/growth-missions";
import type { Constat } from "@/lib/veille/types";

/**
 * La veille et Growth, sans doublon (26/10/2026).
 *
 * Trois constats du point du matin — devis sans réponse, affaires immobiles,
 * pistes jamais contactées — sont exactement ce que les missions de Growth
 * relancent seules. Sans ce lien, le point du matin répétait chaque jour
 * « 12 devis attendent » pendant que Growth les relançait déjà : une alerte
 * pour un travail en cours, qu'on finit par ne plus lire.
 *
 *   • mission en cours → le constat sort du message, et se dit en une ligne
 *     « déjà pris en charge » ;
 *   • Growth au forfait, mission arrêtée → le constat mène à la mission, qui
 *     relance d'un clic, plutôt qu'à la liste des devis.
 *
 * Module PUR : testé tel quel.
 */

export const CONSTAT_VERS_MISSION: Readonly<Record<string, MissionCle>> = {
  "erp.devis_sans_reponse": "devis",
  "crm.affaires_immobiles": "affaires",
  "crm.pistes_jamais_contactees": "pistes",
};

export function relierAGrowth(
  constats: readonly Constat[],
  p: { growthOuvert: boolean; missionsActives: ReadonlySet<MissionCle> },
): { aFaire: Constat[]; prisEnCharge: Constat[] } {
  const aFaire: Constat[] = [];
  const prisEnCharge: Constat[] = [];
  for (const c of constats) {
    const mission = p.growthOuvert ? CONSTAT_VERS_MISSION[c.cle] : undefined;
    if (!mission) aFaire.push(c);
    else if (p.missionsActives.has(mission)) prisEnCharge.push(c);
    else aFaire.push({ ...c, lien: { href: `/growth/mission/${mission}`, libelle: "Les faire relancer par Growth" } });
  }
  return { aFaire, prisEnCharge };
}

/** La ligne qui dit ce que Growth fait déjà — placée en fin de message. */
export function ligneGrowth(pris: readonly Constat[]): string | null {
  if (pris.length === 0) return null;
  const quoi = pris.map((c) => c.titre.charAt(0).toLowerCase() + c.titre.slice(1)).join(" ; ");
  return `Déjà pris en charge par Growth, qui les relance seul : ${quoi}.`;
}
