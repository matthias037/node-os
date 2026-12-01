import "server-only";

import { etapesDuParcours, type ConditionEtape, type EtapeAccompagnement } from "@/config/accompagnement";
import { aDesDossiers } from "@/config/metiers";
import { planAllows } from "@/config/plans";
import { accompagnementOuvertA } from "@/lib/accompagnement/suivi";
import type { ServerSession } from "@/lib/auth/session";
import { plateformeDisponible } from "@/lib/facturation-electronique/superpdp";
import { marchesOuvertsA } from "@/lib/marches/ouverture";
import { metierDeLEntreprise } from "@/lib/metier/depot";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";

/**
 * Le parcours de l'accompagnement d'une personne — partagé par la route
 * (`/api/accompagnement`) et l'onglet Formations, qui en montre l'avancée.
 */

/**
 * Pour le DIRIGEANT, et pas avant le choix du forfait : paramétrer
 * l'entreprise, inviter l'équipe, relier une boîte — ce sont ses écrans.
 */
export function accompagnementPour(session: ServerSession): boolean {
  return session.isManager && session.plan !== "en_attente" && accompagnementOuvertA(session.tenantId);
}

/**
 * Ce que cet espace remplit, parmi les conditions des étapes (`CONDITIONS`).
 * Une étape qui ne pourrait jamais se faire ici n'a rien à faire dans son
 * parcours : la plateforme agréée non branchée, des dossiers véhicules pour un
 * cabinet de conseil.
 */
export async function conditionsDe(session: ServerSession): Promise<Set<ConditionEtape>> {
  const remplies = new Set<ConditionEtape>();
  if (plateformeDisponible(session.tenantId)) remplies.add("plateforme-agreee");
  if (marchesOuvertsA(session.tenantId)) remplies.add("marches-publics");
  if (aDesDossiers(await metierDeLEntreprise(session.tenantId))) remplies.add("dossiers-vehicules");
  return remplies;
}

/** Les étapes de son parcours : son forfait, les écrans de son métier, les conditions de son espace. */
export async function parcoursDe(session: ServerSession): Promise<EtapeAccompagnement[]> {
  const [retires, conditions] = await Promise.all([ecransRetiresPour(session), conditionsDe(session)]);
  return etapesDuParcours((f) => planAllows(session.plan, f), retires, conditions);
}
