import "server-only";

import { createHash } from "node:crypto";

import { withTenant } from "@/lib/db/tenant";
import { situerPlusieurs } from "@/lib/crm/geocodage";
import {
  NOUVELLES_PAR_APPEL,
  cleDAdresse,
  situable,
  type AdresseDePiste,
  type PositionDAdresse,
  type Precision,
} from "@/lib/crm/position";

/**
 * La position des adresses d'une entreprise : ce qu'on a déjà, et ce qu'il
 * reste à demander à l'IGN (table `positions_adresses`, migration 074).
 *
 * ── Le principe ─────────────────────────────────────────────────────────────
 *
 * La position se DÉDUIT de l'adresse : la clé est l'adresse elle-même. Une
 * piste dont l'adresse est corrigée a, de fait, une autre clé — sa position se
 * recalcule sans que personne y pense, et rien n'est jamais écrit sur la piste.
 *
 * ── Ce qui est gardé ────────────────────────────────────────────────────────
 *
 * L'EMPREINTE de l'adresse, jamais l'adresse : SHA-256 de l'identifiant de
 * l'entreprise suivi de l'adresse. L'identifiant d'abord, pour que la même rue
 * suivie par deux entreprises ne donne pas la même empreinte.
 */

/** Une adresse sans réponse sûre est redemandée au bout de ce délai : le référentiel s'enrichit. */
export const REESSAI_JOURS = 30;

export function empreinteDAdresse(tenantId: string, cle: string): string {
  return createHash("sha256").update(`${tenantId}\n${cle}`).digest("hex");
}

interface Ligne {
  empreinte: string;
  precision: Precision | "introuvable";
  latitude: number | null;
  longitude: number | null;
  /** Vrai pour une « introuvable » assez ancienne pour être redemandée. */
  a_redemander: boolean;
}

const versResultat = (l: Pick<Ligne, "precision" | "latitude" | "longitude">): PositionDAdresse =>
  l.precision === "introuvable" || l.latitude === null || l.longitude === null
    ? { etat: "introuvable" }
    : { etat: "trouvee", lat: l.latitude, lon: l.longitude, precision: l.precision };

/**
 * La position de chaque adresse, dans l'ordre reçu.
 *
 * `peutDemander` dit si cet appel a le droit d'interroger l'IGN (la bride de
 * débit est tenue par la route) : sinon, tout ce qui n'est pas déjà connu
 * revient « reportée », et l'écran le redemandera.
 *
 * Au plus `NOUVELLES_PAR_APPEL` adresses partent au service par appel : le
 * reste revient « reportée » aussi. `reportees` en donne le nombre.
 */
export async function positionsDe(
  tenantId: string,
  adresses: readonly AdresseDePiste[],
  peutDemander: () => Promise<boolean>,
): Promise<{ positions: PositionDAdresse[]; reportees: number }> {
  const cles = adresses.map((a) => (situable(a) ? empreinteDAdresse(tenantId, cleDAdresse(a)) : null));
  const distinctes = [...new Set(cles.filter((c): c is string => c !== null))];
  const positions: PositionDAdresse[] = adresses.map(() => ({ etat: "introuvable" }));
  if (distinctes.length === 0) return { positions, reportees: 0 };

  // ── 1. Ce qu'on a déjà ────────────────────────────────────────────────────
  const connues = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      `SELECT empreinte, precision, latitude, longitude,
              (precision = 'introuvable' AND calculee_le < now() - make_interval(days => $3)) AS a_redemander
         FROM positions_adresses
        WHERE tenant_id = $1 AND empreinte = ANY($2::text[])`,
      [tenantId, distinctes, REESSAI_JOURS],
    );
    // Demandée aujourd'hui : c'est ce que la purge regarde. Une fois par
    // semaine suffit — inutile d'écrire à chaque ouverture de la carte.
    await tx.query(
      `UPDATE positions_adresses SET demandee_le = now()
        WHERE tenant_id = $1 AND empreinte = ANY($2::text[]) AND demandee_le < now() - interval '7 days'`,
      [tenantId, distinctes],
    );
    return new Map(rows.map((r) => [r.empreinte, r]));
  });

  // ── 2. Ce qu'il faut demander ─────────────────────────────────────────────
  const aDemander = new Map<string, AdresseDePiste>();
  adresses.forEach((a, i) => {
    const cle = cles[i];
    if (!cle || aDemander.has(cle)) return;
    const connue = connues.get(cle);
    if (!connue || connue.a_redemander) aDemander.set(cle, a);
  });

  const trouvees = new Map<string, PositionDAdresse>();
  if (aDemander.size > 0 && (await peutDemander())) {
    const lot = [...aDemander.entries()].slice(0, NOUVELLES_PAR_APPEL);
    const { positions: rendues } = await situerPlusieurs(lot.map(([, a]) => a));

    // `undefined` : le service saturait, l'adresse n'a pas été demandée — on
    // n'écrit rien, elle reviendra « reportée ».
    const aEcrire = lot
      .map(([cle], i) => ({ cle, p: rendues[i] }))
      .filter((x): x is { cle: string; p: NonNullable<typeof x.p> | null } => x.p !== undefined);

    if (aEcrire.length > 0) {
      await withTenant(tenantId, async (tx) => {
        for (const { cle, p } of aEcrire) {
          await tx.query(
            `INSERT INTO positions_adresses (tenant_id, empreinte, precision, latitude, longitude)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (tenant_id, empreinte) DO UPDATE
               SET precision = EXCLUDED.precision, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
                   calculee_le = now(), demandee_le = now()`,
            [tenantId, cle, p ? p.precision : "introuvable", p ? p.lat : null, p ? p.lon : null],
          );
        }
      });
      for (const { cle, p } of aEcrire) {
        trouvees.set(cle, p ? { etat: "trouvee", lat: p.lat, lon: p.lon, precision: p.precision } : { etat: "introuvable" });
      }
    }
  }

  // ── 3. Dans l'ordre reçu ──────────────────────────────────────────────────
  let reportees = 0;
  adresses.forEach((_, i) => {
    const cle = cles[i];
    if (!cle) return;
    const neuve = trouvees.get(cle);
    if (neuve) {
      positions[i] = neuve;
      return;
    }
    // Déjà connue — y compris une « introuvable » ancienne qu'on n'a pas pu
    // redemander cette fois : elle reste ce qu'elle était, sans faire tourner
    // l'écran en rond.
    const connue = connues.get(cle);
    if (connue) {
      positions[i] = versResultat(connue);
      return;
    }
    positions[i] = { etat: "reportee" };
    reportees += 1;
  });
  return { positions, reportees };
}
