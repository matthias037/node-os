import "server-only";

import {
  canauxEnService,
  conclureEnvois,
  couperCanal,
  curseursDe,
  enregistrerReperages,
  envoisEnAttente,
  espaceDe,
  espacesARelever,
  noterResultat,
  oublierCurseurs,
  poserCurseur,
  reporterEnvois,
  signalerCanal,
} from "@/lib/connecteurs/depot";
import { poster } from "@/lib/connecteurs/envoi";
import { executerPasse, type BilanPasse, type Registre } from "@/lib/connecteurs/passe";
import { envoyeurWhatsApp } from "@/lib/connecteurs/whatsapp/service";
import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { urlPublique } from "@/lib/site-url";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { tenantDomain, tenantUrl } from "@/lib/tenancy/site-name";

/**
 * La passe des connecteurs, branchée sur la vraie base, le vrai Frappe et le
 * vrai réseau. Toute la logique est dans `passe.ts`, qui ne connaît aucun des
 * trois.
 */

/** Les comptes d'une passe, tenus dans PostgreSQL. Exporté pour l'essai contre une vraie base (`scripts/essai-connecteurs.mts`). */
export function registreDe(tenantId: string): Registre {
  return {
    espace: () => espaceDe(tenantId),
    canaux: () => canauxEnService(tenantId),
    curseurs: () => curseursDe(tenantId),
    poserCurseur: (evenement, curseur, actifDepuis) => poserCurseur(tenantId, evenement, curseur, actifDepuis),
    oublierCurseurs: (suivis) => oublierCurseurs(tenantId, suivis),
    enregistrer: (evenement, reperages, canalIds) => enregistrerReperages(tenantId, evenement, reperages, canalIds),
    enAttente: (limite) => envoisEnAttente(tenantId, limite),
    conclure: (canalId, ids, etat, detail) => conclureEnvois(tenantId, canalId, ids, etat, detail),
    reporter: (canalId, ids, secondes, detail) => reporterEnvois(tenantId, canalId, ids, secondes, detail),
    noter: (canalId, succes, detail) => noterResultat(tenantId, canalId, succes, detail),
    couper: (canalId, motif) => couperCanal(tenantId, canalId, motif),
    signaler: (canalId, detail) => signalerCanal(tenantId, canalId, detail),
  };
}

/**
 * Nos propres domaines : aucun canal ne doit y pointer.
 *
 * Une automatisation dirigée vers un espace NØDE OS ferait écrire le launcher à
 * lui-même à chaque relève.
 */
export function domainesInternes(): string[] {
  const domaines = [tenantDomain()];
  try {
    domaines.push(new URL(urlPublique()).hostname);
  } catch {
    // Adresse publique mal formée : le domaine des espaces suffit.
  }
  return domaines;
}

export async function passeDeLEspace(tenantId: string): Promise<BilanPasse> {
  const cible = await resolveTenantTarget(tenantId);
  return executerPasse(
    {
      registre: registreDe(tenantId),
      lire: (doctype, params) => listDocsOnTarget(cible, doctype, params),
      poster,
      lienDe: tenantUrl,
      // Les téléphones prévenus par WhatsApp : l'ouverture à l'espace et le
      // plafond du mois sont derrière cette fonction.
      whatsapp: envoyeurWhatsApp(tenantId),
    },
    new Date(),
  );
}

export interface BilanGlobal extends BilanPasse {
  espaces: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/**
 * Le bilan de la DERNIÈRE passe — ce sur quoi l'ordonnanceur alerte.
 *
 * La route répond avant de travailler : un 200 ne dit rien de ce que la passe a
 * réussi. Voir la même note dans `lib/mail/tri.ts`.
 */
export function dernierBilanGlobal(): BilanGlobal | null {
  return dernier;
}

/** La passe de l'ordonnanceur : toutes les entreprises qui ont un canal, l'une après l'autre. `null` si une passe tourne déjà. */
export function lancerPasseGlobale(): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const espaces = await espacesARelever();
    const total: BilanGlobal = { espaces: espaces.length, reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0, fin: "" };
    for (const tenantId of espaces) {
      try {
        const b = await passeDeLEspace(tenantId);
        total.reperes += b.reperes;
        total.envoyes += b.envoyes;
        total.echecs += b.echecs;
        total.coupes += b.coupes;
        total.erreurs += b.erreurs;
      } catch (err) {
        // Une entreprise en défaut (site injoignable, clé illisible) ne doit pas
        // priver les suivantes de leurs notifications.
        total.erreurs++;
        console.error(`[connecteurs] entreprise ${tenantId} : passe interrompue`, err);
      }
    }
    total.fin = new Date().toISOString();
    dernier = total;
    return total;
  })().finally(() => {
    passeGlobale = null;
  });
  return passeGlobale;
}
