import "server-only";

import { randomBytes } from "node:crypto";

import { withoutTenant } from "@/lib/db/tenant";
import type { FicheProposee } from "@/config/onboarding-fiches";

/**
 * Brouillons d'import — le temps que le visiteur décide.
 *
 * ── Ce que ce module protège ────────────────────────────────────────────────
 *
 * L'assistant est proposé AVANT toute création de compte : c'est là que le
 * visiteur juge le produit. Il n'y a donc ni tenant ni site où écrire, et les
 * fiches attendent ici, rattachées à un jeton anonyme.
 *
 * ⚠️  Le brouillon contient des données personnelles de TIERS — les clients du
 *     visiteur. Il expire en 24 h et se purge tout seul. Un brouillon
 *     abandonné ne doit pas survivre à la visite.
 *
 * ── L'usage anonyme est BORNÉ, et c'est vital ───────────────────────────────
 *
 * Un assistant appelable sans compte est un proxy vers notre fournisseur d'IA,
 * facturé à NOUS. Sans plafond, un script le viderait. `echanges` compte les
 * appels d'un brouillon, et la route refuse au-delà.
 */

export const COOKIE_BROUILLON = "nodeos_onboarding";

/** Échanges autorisés à un visiteur anonyme, tous fichiers confondus. */
export const ECHANGES_MAX_ANONYME = 8;

export interface Brouillon {
  jeton: string;
  fiches: FicheProposee[];
  echanges: number;
  tenantId: string | null;
}

/** Crée un brouillon vide et renvoie son jeton. */
export async function creerBrouillon(): Promise<string> {
  const jeton = randomBytes(32).toString("base64url");
  await withoutTenant((tx) =>
    tx.query(`INSERT INTO onboarding_brouillons (jeton) VALUES ($1)`, [jeton]),
  );
  return jeton;
}

export async function lireBrouillon(jeton: string): Promise<Brouillon | null> {
  if (!jeton) return null;
  const { rows } = await withoutTenant((tx) =>
    tx.query<{
      jeton: string;
      fiches: FicheProposee[] | null;
      echanges: number;
      tenant_id: string | null;
    }>(
      `SELECT jeton, fiches, echanges, tenant_id
         FROM onboarding_brouillons
        WHERE jeton = $1 AND expire_le > now()`,
      [jeton],
    ),
  );
  const l = rows[0];
  return l
    ? {
        jeton: l.jeton,
        fiches: l.fiches ?? [],
        echanges: l.echanges,
        tenantId: l.tenant_id,
      }
    : null;
}

/**
 * Incrémente le compteur d'échanges et renvoie sa valeur.
 *
 * Incrément et lecture en UNE requête : deux appels concurrents depuis le même
 * jeton passeraient sinon tous deux sous le plafond.
 */
export async function compterEchange(jeton: string): Promise<number> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ echanges: number }>(
      `UPDATE onboarding_brouillons
          SET echanges = echanges + 1
        WHERE jeton = $1 AND expire_le > now()
        RETURNING echanges`,
      [jeton],
    ),
  );
  return rows[0]?.echanges ?? 0;
}

/** Remplace les fiches retenues. */
export async function enregistrerFiches(
  jeton: string,
  fiches: FicheProposee[],
): Promise<void> {
  await withoutTenant((tx) =>
    tx.query(
      `UPDATE onboarding_brouillons
          SET fiches = $2::jsonb
        WHERE jeton = $1 AND expire_le > now()`,
      [jeton, JSON.stringify(fiches.slice(0, 200))],
    ),
  );
}

/**
 * Rattache le brouillon au tenant qui vient de naître.
 *
 * Prolonge aussi l'expiration : le provisionnement du site prend quelques
 * minutes, et un brouillon qui périmerait entre-temps perdrait les fiches que
 * le client vient tout juste de valider.
 */
export async function rattacher(jeton: string, tenantId: string): Promise<number> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ n: number }>(
      `UPDATE onboarding_brouillons
          SET tenant_id = $2,
              expire_le = now() + interval '7 days'
        WHERE jeton = $1 AND tenant_id IS NULL AND expire_le > now()
        RETURNING jsonb_array_length(fiches) AS n`,
      [jeton, tenantId],
    ),
  );
  return rows[0]?.n ?? 0;
}

/**
 * Fiches à importer pour un tenant, si elles ne l'ont pas déjà été.
 *
 * `importe_le` est posé dans la MÊME requête : la file de synchronisation peut
 * rejouer une opération, et un second passage doublerait les fiches.
 */
export async function reclamerPourImport(
  tenantId: string,
): Promise<FicheProposee[]> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ fiches: FicheProposee[] | null }>(
      `UPDATE onboarding_brouillons
          SET importe_le = now()
        WHERE tenant_id = $1 AND importe_le IS NULL
        RETURNING fiches`,
      [tenantId],
    ),
  );
  return rows[0]?.fiches ?? [];
}

/**
 * Purge des brouillons périmés ou orphelins.
 *
 * Appelée à chaque création : le volume est faible, et une tâche planifiée de
 * plus serait un service à surveiller pour rien.
 */
export async function purgerBrouillons(): Promise<void> {
  await withoutTenant((tx) =>
    tx.query(`DELETE FROM onboarding_brouillons WHERE expire_le < now()`),
  );
}
