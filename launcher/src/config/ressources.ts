import { masquerNonConformes, RESSOURCES_ERP, type RessourceErp } from "@/config/erp";
import { RESSOURCES_RH } from "@/config/rh";
import { RESSOURCES_GANTT } from "@/config/gantt";
import { RESSOURCES_CRM } from "@/config/crm";

/**
 * Annuaire commun ERP + RH + Projets + CRM.
 *
 * ── Pourquoi il existe ──────────────────────────────────────────────────────
 *
 * Les pages génériques (`liste`, `nouveau`, `[id]`) servent les deux
 * applications. Elles ne reçoivent qu'un `slug` — les icônes des registres sont
 * des composants React, qui ne franchissent pas la frontière serveur → client.
 * Il leur faut donc un point de résolution unique.
 *
 * ⚠️  Les slugs doivent rester UNIQUES à travers les deux registres. Deux
 *     ressources nommées `conges` — une par application — rendraient la
 *     résolution ambiguë, et le premier trouvé gagnerait en silence. Le champ
 *     `base` porte ensuite le préfixe d'URL correct.
 */
export const TOUTES_RESSOURCES: RessourceErp[] = [
  ...RESSOURCES_ERP,
  ...RESSOURCES_RH,
  ...RESSOURCES_GANTT,
  ...RESSOURCES_CRM,
];

export function ressourceParSlug(slug: string): RessourceErp | undefined {
  return TOUTES_RESSOURCES.find((r) => r.slug === slug);
}

/**
 * Slugs des ressources portant une réserve réglementaire de niveau
 * « avertissement », quand l'exploitant a choisi de les masquer.
 *
 * ── Pourquoi passer par la liste des pages refusées ─────────────────────────
 *
 * Le mécanisme existe déjà : les gabarits calculent côté serveur les écrans que
 * le Dirigeant a retirés à un salarié, et les transmettent à la barre latérale,
 * qui est un composant client. Le masquage réglementaire a exactement la même
 * forme — décidé sur le serveur, appliqué à l'affichage — et emprunter le même
 * chemin évite une seconde plomberie qui divergerait de la première.
 *
 * ⚠️  Masquer un écran ne protège AUCUNE donnée : le doctype reste accessible
 *     dans le Desk de Frappe. C'est une réserve commerciale et juridique, pas
 *     une mesure de sécurité.
 */
export function cheminsMasquesParConformite(): string[] {
  if (!masquerNonConformes()) return [];
  // ⚠️  Forme `base/slug`, et non le slug nu : c'est la clé qu'attendent les
  //     barres latérales (`retires.has(\`rh/${r.slug}\`)`). Rendre le slug seul
  //     laissait l'entrée visible dans le menu alors que son URL répondait
  //     déjà 404 — le pire des deux mondes.
  return TOUTES_RESSOURCES.filter(
    (r) => r.conformite?.niveau === "avertissement",
  ).map((r) => `${r.base}/${r.slug}`);
}

/** Chemin d'une ressource, préfixé par son application. */
export function cheminDe(r: RessourceErp, suffixe = ""): string {
  return `/${r.base}/${r.slug}${suffixe}`;
}

/** Cette ressource est-elle masquée par la réserve réglementaire ? */
export function masqueParConformite(slug: string): boolean {
  if (!masquerNonConformes()) return false;
  return ressourceParSlug(slug)?.conformite?.niveau === "avertissement";
}
