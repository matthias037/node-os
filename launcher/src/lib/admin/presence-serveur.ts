import "server-only";

import { createHash } from "node:crypto";
import { withTenant } from "@/lib/db/tenant";
import { jourISO } from "@/lib/admin/jours";
import {
  lireEnDirect,
  noterActiviteCad,
  noterPageSite,
  noterPouls,
  nouvelEtat,
  type EnDirect,
  type EtatPresence,
} from "@/lib/admin/presence";

/**
 * Le registre de présence du serveur, et l'écriture des totaux du jour.
 *
 * ⚠️  Sur `globalThis`, pas dans une variable de module : chaque route de Next
 *     est compilée à part, et une variable de module donnerait à la route du
 *     pouls et à celle de /admin deux registres différents — l'écran afficherait
 *     zéro personne en ligne pendant que tout le monde travaille.
 *
 * ⚠️  Un seul processus (le conteneur `node-os-launcher`) : le registre est
 *     juste tant qu'il n'y a qu'une instance. Le jour où il y en aurait deux,
 *     chacune ne verrait que sa moitié.
 */

interface Registre {
  etat: EtatPresence;
  depuis: number;
}

const CLE = "__nodeosPresence" as const;

function registre(): Registre {
  const g = globalThis as unknown as Record<string, Registre | undefined>;
  if (!g[CLE]) g[CLE] = { etat: nouvelEtat(), depuis: Date.now() };
  // Un registre posé par une version précédente du module (rechargement à
  // chaud) n'a pas forcément tous ses champs.
  g[CLE].etat.cad ??= new Map();
  return g[CLE];
}

/**
 * L'empreinte d'un compte, pour le reconnaître d'un pouls à l'autre. Gardée
 * en mémoire seulement : l'adresse elle-même n'entre pas dans le registre.
 */
function empreinteDe(utilisateur: string): string {
  return createHash("sha256").update(utilisateur.trim().toLowerCase()).digest("base64url").slice(0, 22);
}

export async function enregistrerPouls(params: {
  tenantId: string;
  utilisateur: string;
  actif: boolean;
}): Promise<void> {
  const maintenant = Date.now();
  const jour = jourISO(new Date(maintenant));
  const aEcrire = noterPouls(registre().etat, {
    empreinte: empreinteDe(params.utilisateur),
    entreprise: params.tenantId,
    actif: params.actif,
    maintenant,
    jour,
  });
  if (aEcrire.minutes === 0 && aEcrire.personnes === null) return;

  // Deux totaux, rien d'autre. Les minutes s'ajoutent ; les personnes gardent
  // le plus grand nombre vu dans la journée (le registre repart de zéro à un
  // redémarrage, une somme compterait deux fois les mêmes).
  await withTenant(params.tenantId, (tx) =>
    tx.query(
      `INSERT INTO temps_utilisation (tenant_id, jour, minutes, personnes)
       VALUES ($1, $2::date, $3, $4)
       ON CONFLICT (tenant_id, jour) DO UPDATE
         SET minutes = temps_utilisation.minutes + EXCLUDED.minutes,
             personnes = GREATEST(temps_utilisation.personnes, EXCLUDED.personnes)`,
      [params.tenantId, jour, aEcrire.minutes, aEcrire.personnes ?? 0],
    ),
  );
}

/**
 * Un compte NØDE CAD vient d'appeler le serveur (`lib/node-cad/ia-http.ts`).
 * Rien n'est écrit : NØDE CAD a déjà ses propres comptes et sa consommation
 * du mois (`/admin/logiciels`). Ceci ne sert qu'au « en ce moment ».
 */
export function enregistrerActiviteCad(compteId: string): void {
  noterActiviteCad(registre().etat, empreinteDe(`node-cad:${compteId}`), Date.now());
}

export function enregistrerPageSite(nouvelleVisite: boolean): void {
  noterPageSite(registre().etat, Date.now(), nouvelleVisite);
}

export function enDirect(): EnDirect {
  const r = registre();
  return lireEnDirect(r.etat, Date.now(), r.depuis);
}
