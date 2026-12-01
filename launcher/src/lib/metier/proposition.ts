import "server-only";

import { normaliserSiren } from "@/lib/facturation-electronique/identifiants";
import { metierDuNaf, type PropositionDeMetier } from "@/lib/metier/naf";
import { ficheAuRegistre } from "@/lib/registre/registre";
import { lireEntreprise } from "@/lib/tenancy/entreprise";

/**
 * Le métier qu'on PROPOSE à une entreprise, sans rien lui demander.
 *
 * ── D'où il vient ───────────────────────────────────────────────────────────
 *
 * De son SIREN, s'il est renseigné dans « Paramètres de l'entreprise » : le
 * registre public des entreprises en donne le code d'activité, et
 * `metierDuNaf` le métier. Sans SIREN, ou pour un code qui ne dit rien,
 * `null` : l'écran laisse choisir, il n'invente pas.
 *
 * ── Ce qui sort de chez nous ────────────────────────────────────────────────
 *
 * Le SIREN, et lui seul, vers `recherche-entreprises.api.gouv.fr` (service de
 * l'État, sans clé) — comme pour les marchés publics. C'est un identifiant
 * public d'entreprise ; l'appel part de NOTRE serveur.
 *
 * ⚠️  Rien de proposé n'est écrit en base, ni appliqué : c'est une pastille
 *     sur un choix, que seul le Dirigeant enregistre.
 */

/** Une heure : le code d'activité d'une entreprise ne change pas dans la journée. */
const GARDE_MS = 60 * 60_000;
const garde = new Map<string, { proposition: PropositionDeMetier | null; expire: number }>();

/** Une promesse qui ne fait pas attendre l'écran : passé le délai, on fait sans. */
function auPlus<T>(promesse: Promise<T>, ms: number, defaut: T): Promise<T> {
  return Promise.race([promesse.catch(() => defaut), new Promise<T>((resolve) => setTimeout(() => resolve(defaut), ms))]);
}

export async function propositionDeMetier(tenantId: string, tenantName: string): Promise<PropositionDeMetier | null> {
  const connue = garde.get(tenantId);
  if (connue && connue.expire > Date.now()) return connue.proposition;

  // ERPNext peut être lent : quatre secondes, puis on fait sans le SIREN.
  const entreprise = await auPlus(lireEntreprise(tenantName), 4_000, null);
  const siren = normaliserSiren(entreprise?.siren ?? "");
  // Le registre a son propre délai (huit secondes) ; il rend `null` en panne.
  const fiche = siren ? await ficheAuRegistre(siren) : null;
  const metier = metierDuNaf(fiche?.naf);

  const proposition = fiche && metier ? { metier, naf: fiche.naf, activite: fiche.activite } : null;
  // Une absence de SIREN n'est gardée que cinq minutes : le Dirigeant vient
  // peut-être de le saisir, et la proposition doit suivre sans attendre une heure.
  garde.set(tenantId, { proposition, expire: Date.now() + (proposition ? GARDE_MS : 5 * 60_000) });
  return proposition;
}

/** Pour les essais : la proposition se refera. */
export function oublierLaProposition(tenantId?: string): void {
  if (tenantId) garde.delete(tenantId);
  else garde.clear();
}
