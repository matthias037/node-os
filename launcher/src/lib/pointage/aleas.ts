import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { getDocOnTarget, updateDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { CHAMP_MAINTENANCE } from "@/config/erp-champs";
import { declarerPanne, ecrireCarnet, lireCarnet, remettreEnService } from "@/lib/erp/maintenance";
import type { CauseDAlea } from "@/lib/erp/aleas";

/**
 * Les aléas de l'atelier, côté serveur (migration 100, 26/10/2026).
 *
 * Déclarés à la borne sur une fiche de travail ; rangés par POSTE. Voir
 * `lib/erp/aleas.ts` pour le calcul du rendement.
 *
 * ⚠️  UNE PANNE VA AUSSI AU CARNET DE LA MACHINE (`nodeos_maintenance`), et le
 *     poste passe « Problem » : la maintenance et le planning la voient sans
 *     que personne la recopie. Quand l'opérateur dit « elle repart », la panne
 *     est refermée au carnet. Ce double geste ne lève jamais : l'arrêt est
 *     déjà écrit chez nous, et la borne doit répondre devant l'opérateur.
 */

export interface AleaOuvert {
  id: string;
  poste: string;
  fiche: string;
  cause: CauseDAlea;
  debut: string;
  ouvertParNom: string;
}

export async function aleaOuvert(tenantId: string, poste: string): Promise<AleaOuvert | null> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string; poste: string; fiche: string; cause: CauseDAlea; debut: Date; ouvert_par_nom: string }>(
      `SELECT id, poste, fiche, cause, debut, ouvert_par_nom
         FROM atelier_aleas
        WHERE poste = $1 AND fin IS NULL`,
      [poste.slice(0, 140)],
    );
    return rows;
  });
  const r = rows[0];
  return r ? { id: r.id, poste: r.poste, fiche: r.fiche, cause: r.cause, debut: r.debut.toISOString(), ouvertParNom: r.ouvert_par_nom } : null;
}

/** Ouvre un arrêt. `false` si la machine en a déjà un : l'index unique tranche. */
export async function ouvrirAlea(
  tenantId: string,
  a: { poste: string; fiche: string; cause: CauseDAlea; employe: string; employeNom: string; borne: string },
): Promise<boolean> {
  try {
    await withTenant(tenantId, async (tx) => {
      await tx.query(
        `INSERT INTO atelier_aleas (tenant_id, poste, fiche, cause, ouvert_par, ouvert_par_nom, borne)
         VALUES (app_current_tenant(), $1, $2, $3, $4, $5, $6)`,
        [a.poste.slice(0, 140), a.fiche.slice(0, 140), a.cause, a.employe.slice(0, 140), a.employeNom.slice(0, 200), a.borne.slice(0, 120)],
      );
    });
    return true;
  } catch (err) {
    if (/atelier_aleas_un_ouvert/.test(err instanceof Error ? err.message : "")) return false;
    throw err;
  }
}

/** Referme l'arrêt d'une machine ; rend sa cause et sa durée, ou `null` s'il n'y en avait pas. */
export async function fermerAlea(
  tenantId: string,
  poste: string,
  employeNom: string,
): Promise<{ cause: CauseDAlea; dureeMs: number } | null> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ cause: CauseDAlea; debut: Date; fin: Date }>(
      `UPDATE atelier_aleas
          SET fin = now(), ferme_par_nom = $2
        WHERE poste = $1 AND fin IS NULL
        RETURNING cause, debut, fin`,
      [poste.slice(0, 140), employeNom.slice(0, 200)],
    );
    return rows;
  });
  const r = rows[0];
  return r ? { cause: r.cause, dureeMs: r.fin.getTime() - r.debut.getTime() } : null;
}

/** Porte la panne au carnet de la machine (ou la referme). Ne lève jamais. */
export async function reporterAuCarnet(
  cible: FrappeTarget,
  poste: string,
  geste: "panne" | "remise",
  par: string,
  maintenant: Date,
): Promise<void> {
  try {
    const doc = await getDocOnTarget<Record<string, unknown>>(cible, "Workstation", poste);
    if (!doc) return;
    const carnet = lireCarnet(doc[CHAMP_MAINTENANCE]);
    const suite =
      geste === "panne"
        ? declarerPanne(carnet, "Autre", `Déclarée à la borne par ${par}`, par, maintenant)
        : remettreEnService(carnet, `Repartie, dit à la borne par ${par}`, maintenant);
    await updateDocOnTarget(cible, "Workstation", poste, {
      [CHAMP_MAINTENANCE]: ecrireCarnet(suite),
      status: geste === "panne" ? "Problem" : "Production",
    });
  } catch (err) {
    console.warn(`[aleas] carnet de ${poste} non mis à jour`, err);
  }
}

// ════════════════════════════════════════════════════════════════════════════
// LA LECTURE, pour l'écran du rendement
// ════════════════════════════════════════════════════════════════════════════

export interface AleaLu {
  id: string;
  poste: string;
  fiche: string;
  cause: string;
  debut: string;
  fin: string | null;
  par: string;
}

/**
 * Les arrêts qui touchent la période, et les pièces REBUTÉES à la borne par
 * fiche de travail (elles ne vivent que chez nous). Mille arrêts au plus : un
 * atelier de dix machines en déclare rarement plus de quelques par jour.
 */
export async function aleasEtRebuts(
  tenantId: string,
  depuis: Date,
): Promise<{ aleas: AleaLu[]; rebuts: Record<string, number> }> {
  return withTenant(tenantId, async (tx) => {
    const { rows: aleas } = await tx.query<{ id: string; poste: string; fiche: string; cause: string; debut: Date; fin: Date | null; ouvert_par_nom: string }>(
      `SELECT id, poste, fiche, cause, debut, fin, ouvert_par_nom
         FROM atelier_aleas
        WHERE fin IS NULL OR fin >= $1
        ORDER BY debut DESC
        LIMIT 1000`,
      [depuis],
    );
    const { rows: rebuts } = await tx.query<{ affaire: string; rebutees: string }>(
      `SELECT affaire, sum(pieces_rebutees)::bigint AS rebutees
         FROM pointage_declarations
        WHERE affaire_type = 'fiche' AND fin >= $1 AND pieces_rebutees > 0
        GROUP BY affaire`,
      [depuis],
    );
    return {
      aleas: aleas.map((a) => ({
        id: a.id,
        poste: a.poste,
        fiche: a.fiche,
        cause: a.cause,
        debut: a.debut.toISOString(),
        fin: a.fin ? a.fin.toISOString() : null,
        par: a.ouvert_par_nom,
      })),
      rebuts: Object.fromEntries(rebuts.map((r) => [r.affaire, Number(r.rebutees)])),
    };
  });
}
