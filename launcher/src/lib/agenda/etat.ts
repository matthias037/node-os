import "server-only";

import { sourcesOuvertes, type SourceAgenda } from "@/config/connecteurs";
import type { PlanId } from "@/config/plans";
import { abonnementDe, siteDeLEspace, type Abonnement } from "@/lib/agenda/abonnement";
import { jetonAgenda } from "@/lib/agenda/jeton";
import { liensAgenda, type LiensAgenda } from "@/lib/agenda/liens";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { tenantUrl } from "@/lib/tenancy/site-name";

/**
 * Ce que l'écran des connecteurs montre de l'agenda d'une personne.
 *
 * Calculé au même endroit pour la page (rendue côté serveur) et pour la route
 * qui répond après chaque geste : deux appelants, un seul calcul.
 */
export interface EtatAgenda {
  abonnement: Abonnement | null;
  /** Les liens à proposer. `null` tant que l'abonnement n'est pas en service. */
  liens: LiensAgenda | null;
  /** Ce que la personne peut y mettre, selon son forfait, son rôle et ses écrans. */
  ouvertes: SourceAgenda[];
}

export async function etatAgenda(session: {
  tenantId: string;
  userId: string;
  isManager: boolean;
  plan: PlanId;
  tenantName: string;
}): Promise<EtatAgenda> {
  const [abonnement, site, retires] = await Promise.all([
    abonnementDe(session.tenantId, session.userId),
    siteDeLEspace(session.tenantId),
    ecransRetiresPour(session),
  ]);

  const ouvertes = sourcesOuvertes({ plan: session.plan, estDirigeant: session.isManager, ecransRetires: retires });

  let liens: LiensAgenda | null = null;
  if (abonnement?.actif && site) {
    const jeton = jetonAgenda(session.tenantId, session.userId, abonnement.version);
    liens = liensAgenda(tenantUrl(site, `/api/agenda/${jeton}/agenda.ics`), `NØDE OS — ${session.tenantName}`);
  }

  return { abonnement, liens, ouvertes };
}
