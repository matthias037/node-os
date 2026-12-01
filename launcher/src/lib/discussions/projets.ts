import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { DiscussionRefusee, type ProjetVerifie } from "@/lib/discussions/depot";

/**
 * Les projets auxquels une discussion peut être rattachée : ceux de NØDE
 * Projets (Frappe `Project`), ouverts.
 *
 * ⚠️  On ne fait pas confiance à l'identifiant envoyé par l'écran : la route le
 *     retrouve ici avant de l'enregistrer (même règle que la borne de pointage,
 *     `lib/pointage/affaires.ts`). Un espace sans projets rend une liste vide :
 *     le choix n'apparaît simplement pas.
 */
export async function projetsOuverts(tenantId: string): Promise<ProjetVerifie[]> {
  try {
    const cible = await resolveTenantTarget(tenantId);
    const projets = await listDocsOnTarget<{ name: string; project_name?: string }>(cible, "Project", {
      fields: ["name", "project_name"],
      filters: { status: "Open" },
      orderBy: "modified desc",
      limit: 200,
    });
    return projets
      .map((p) => ({ id: p.name, libelle: p.project_name?.trim() || p.name }))
      .sort((a, b) => a.libelle.localeCompare(b.libelle, "fr"));
  } catch {
    return [];
  }
}

/**
 * Le projet demandé par l'écran, vérifié : `undefined` s'il n'est pas demandé,
 * `null` pour « aucun projet », sinon le projet retrouvé — ou une erreur.
 */
export async function projetDemande(tenantId: string, valeur: unknown): Promise<ProjetVerifie | null | undefined> {
  if (valeur === undefined) return undefined;
  if (valeur === null || valeur === "") return null;
  if (typeof valeur !== "string") throw new RangeError("projet_inconnu");
  const trouve = (await projetsOuverts(tenantId)).find((p) => p.id === valeur);
  if (!trouve) throw new RangeError("projet_inconnu");
  return trouve;
}

/** Le corps d'une création ou d'une modification, son projet remplacé par le projet vérifié. */
export async function avecProjetVerifie(tenantId: string, corps: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const projet = await projetDemande(tenantId, corps.projet);
    return { ...corps, projet };
  } catch {
    throw new DiscussionRefusee(422, "projet_inconnu", "Ce projet n'existe pas, ou il est clos.");
  }
}
