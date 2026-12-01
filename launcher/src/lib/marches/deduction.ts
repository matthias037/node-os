import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { normaliserSiren } from "@/lib/facturation-electronique/identifiants";
import { deduireProfil, type IndicesDEntreprise, type ProfilDeduit } from "@/lib/marches/profil";
import { ficheAuRegistre } from "@/lib/registre/registre";
import { lireEntreprise } from "@/lib/tenancy/entreprise";

export { nomDiffusible } from "@/lib/registre/fiche";

/**
 * Ce qu'on sait d'une entreprise pour lui proposer un tri sans rien lui
 * demander.
 *
 * ── Les trois sources ───────────────────────────────────────────────────────
 *
 *   • son SIREN, s'il est renseigné dans « Paramètres de l'entreprise » : le
 *     registre public des entreprises en donne le code d'activité et le
 *     département du siège ;
 *   • son nom — « Menuiserie des Deux Marées » dit son métier ;
 *   • le secteur donné à l'inscription, quand il l'a été.
 *
 * ── Ce qui sort de chez nous ────────────────────────────────────────────────
 *
 * Le SIREN, et lui seul, vers `recherche-entreprises.api.gouv.fr` (service de
 * l'État, sans clé). C'est un identifiant public d'entreprise ; l'appel part de
 * NOTRE serveur — ni l'adresse de la personne, ni son nom n'y arrivent.
 *
 * ⚠️  Rien de déduit n'est écrit en base. La déduction se refait (une heure de
 *     mémoire) tant que le Dirigeant n'a pas enregistré son propre réglage :
 *     une entreprise qui corrige son SIREN voit son tri suivre, sans migration
 *     ni reprise.
 */

const GARDE_MS = 60 * 60_000;

export interface FicheDuRegistre {
  naf: string;
  /** Le département du siège, tel que le registre l'écrit (« 14 », « 01 », « 2A »). */
  departement: string;
  nom: string;
}

/**
 * Ce que le registre dit d'un SIREN, ou `null` s'il ne le connaît pas — ou ne
 * répond pas : une panne du registre ne doit pas empêcher d'ouvrir la page.
 * L'appel lui-même est dans `lib/registre/registre.ts`.
 */
export async function chercherAuRegistre(sirenBrut: string): Promise<FicheDuRegistre | null> {
  const siren = normaliserSiren(sirenBrut);
  if (!siren) return null;
  const fiche = await ficheAuRegistre(siren);
  return fiche ? { naf: fiche.naf, departement: fiche.departement, nom: fiche.nom } : null;
}

const garde = new Map<string, { deduit: ProfilDeduit; expire: number }>();

/** Une promesse qui ne fait pas attendre l'écran : passé le délai, on fait sans. */
function auPlus<T>(promesse: Promise<T>, ms: number, defaut: T): Promise<T> {
  return Promise.race([promesse.catch(() => defaut), new Promise<T>((resolve) => setTimeout(() => resolve(defaut), ms))]);
}

/** Le profil proposé à cette entreprise, d'après ce que le logiciel sait d'elle. */
export async function profilDeduitPour(tenantId: string, tenantName: string): Promise<ProfilDeduit> {
  const connu = garde.get(tenantId);
  if (connu && connu.expire > Date.now()) return connu.deduit;

  const [entreprise, secteur] = await Promise.all([
    // ERPNext peut être absent (forfait gratuit) ou lent : quatre secondes, puis on fait sans le SIREN.
    auPlus(lireEntreprise(tenantName), 4_000, null),
    auPlus(
      withTenant(tenantId, async (tx) => {
        const { rows } = await tx.query<{ industry: string | null }>(`SELECT industry FROM tenants WHERE id = $1`, [tenantId]);
        return rows[0]?.industry ?? null;
      }),
      2_000,
      null,
    ),
  ]);

  const fiche = entreprise?.siren ? await chercherAuRegistre(entreprise.siren) : null;
  const indices: IndicesDEntreprise = { naf: fiche?.naf, departement: fiche?.departement, nom: tenantName, secteur };
  const deduit = deduireProfil(indices);
  garde.set(tenantId, { deduit, expire: Date.now() + GARDE_MS });
  return deduit;
}

/** Le profil qu'on déduirait d'un SIREN que le Dirigeant vient de saisir — rien n'est enregistré. */
export async function profilDepuisSiren(siren: string, tenantName: string): Promise<{ deduit: ProfilDeduit; fiche: FicheDuRegistre } | null> {
  const fiche = await chercherAuRegistre(siren);
  if (!fiche) return null;
  return { deduit: deduireProfil({ naf: fiche.naf, departement: fiche.departement, nom: `${tenantName} ${fiche.nom}` }), fiche };
}

/** Quand le réglage change, ou pour les essais : la déduction se refera. */
export function oublierLaDeduction(tenantId?: string): void {
  if (tenantId) garde.delete(tenantId);
  else garde.clear();
}
