import "server-only";

import { after } from "next/server";

import { passeDuMiroir } from "@/lib/agenda/miroir-service";
import { FOURNISSEURS } from "@/lib/comptes-relies/fournisseurs";

/**
 * Relance, APRÈS la réponse, le miroir de la personne chez chaque fournisseur :
 * un rendez-vous ajouté ou retiré arrive dans son agenda « NØDE OS » sans
 * attendre la passe des cinq minutes. Une passe où rien n'est relié ne fait
 * rien ; une passe qui échoue sera refaite par l'ordonnanceur.
 */
export function mettreAJourSesAgendas(tenantId: string, userId: string): void {
  after(async () => {
    for (const fournisseur of FOURNISSEURS) {
      await passeDuMiroir(tenantId, userId, fournisseur).catch((err: unknown) =>
        console.error(`[agenda] miroir ${fournisseur} non mis à jour après un rendez-vous`, err),
      );
    }
  });
}
