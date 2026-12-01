import "server-only";

import { cookies } from "next/headers";
import { currentRequestSite } from "@/lib/frappe-server";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { planAllows, type PlanId } from "@/config/plans";
import { MISSIONS, missionDeObjectif, type Mission, type MissionCle } from "@/config/growth-missions";
import { audiencesProposables } from "@/lib/growth/validation";
import { sequencesDeMissions } from "@/lib/growth/depot";
import { lecteurDeSession, type Lecteur } from "@/lib/growth/frappe";
import type { Sequence } from "@/lib/growth/types";

/** Les missions que le forfait ouvre : une mission qui lit l'ERP demande l'ERP. */
export function missionsOuvertes(plan: PlanId): Mission[] {
  const bases = { crm: planAllows(plan, "crm"), erp: planAllows(plan, "erp") };
  const ouvertes = new Set(audiencesProposables(bases).map((a) => a.cle));
  return MISSIONS.filter((m) => ouvertes.has(m.audience.type));
}

/** La séquence en cours de chaque mission (la plus récente qui n'est pas terminée). */
export async function sequenceParMission(tenantId: string): Promise<Map<MissionCle, Sequence>> {
  const parMission = new Map<MissionCle, Sequence>();
  for (const s of await sequencesDeMissions(tenantId)) {
    const cle = missionDeObjectif(s.objectif);
    if (cle && !parMission.has(cle)) parMission.set(cle, s);
  }
  return parMission;
}

/** Lire Frappe avec la session de la personne qui regarde ; `null` sans session Frappe. */
export async function lecteurDeLaRequete(): Promise<Lecteur | null> {
  const sid = (await cookies()).get("sid")?.value ?? "";
  if (!sid) return null;
  return lecteurDeSession(frappeBaseUrl(), await currentRequestSite(), sid);
}
