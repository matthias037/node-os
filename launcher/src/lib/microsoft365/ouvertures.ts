import { CAPACITES, type CapaciteId } from "@/config/microsoft365";
import { espaceEnEssai, espaceOuvert } from "@/lib/comptes-relies/ouverture";

/**
 * À qui chaque fonction Microsoft 365 est ouverte.
 *
 * Une fonction, un réglage (`config/microsoft365.ts`, champ `reglage`) : l'agenda
 * peut avoir tenu sur de vrais comptes avant l'envoi d'e-mails, et l'un ne doit
 * pas ouvrir l'autre. La grammaire est celle de `lib/comptes-relies/ouverture` :
 * vide = personne, des identifiants d'entreprise = elles (et l'essai), `*` = tous.
 */

const capacite = (id: CapaciteId) => CAPACITES.find((c) => c.id === id);

export function usageOuvert(id: CapaciteId, tenantId: string): boolean {
  const c = capacite(id);
  return Boolean(c?.enService) && espaceOuvert(tenantId, process.env[c!.reglage]);
}

/** L'espace éprouve-t-il encore cette fonction — nommé dans le réglage, et non couvert par l'étoile ? */
export function usageEnEssai(id: CapaciteId, tenantId: string): boolean {
  const c = capacite(id);
  return Boolean(c?.enService) && espaceEnEssai(tenantId, process.env[c!.reglage]);
}

/** Les fonctions ouvertes à cet espace : ce que son administrateur Microsoft 365 est invité à approuver. */
export function usagesOuverts(tenantId: string): CapaciteId[] {
  return CAPACITES.filter((c) => usageOuvert(c.id, tenantId)).map((c) => c.id);
}
