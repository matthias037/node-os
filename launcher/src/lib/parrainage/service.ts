import "server-only";

import { withoutTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { urlPublique } from "@/lib/site-url";
import type { Candidature } from "@/lib/parrainage/lecture";
import { confirmerAuCandidat, prevenirDeLaCandidature } from "@/lib/mail/parrainage";

/**
 * L'affiliation — ce qui touche la base et l'e-mail (19/10/2026). Les
 * décisions elles-mêmes sont dans `lecture.ts` (pur, testé).
 *
 * `candidatures_affilie` est hors RLS (`withoutTenant`) ; l'exploitant la lit
 * par `withAdminRead`.
 *
 * ⚠️  Le parrainage entre clients a été retiré le 19/10/2026, le jour même de
 *     sa mise en ligne, à la demande de Matthias (« enlève le parrainage et
 *     laisse que l'affiliation »). Aucune invitation n'avait été envoyée. Ses
 *     tables (`parrainages`, `parrainage_lookup`, migration 089) restent en
 *     base, vides : plus rien ne les lit ni ne les écrit.
 */

export async function enregistrerCandidature(d: Candidature): Promise<void> {
  const id = await withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO candidatures_affilie (reponses, email, entreprise) VALUES ($1, $2, $3) RETURNING id`,
      [JSON.stringify(d), d.email, d.entreprise],
    );
    return rows[0].id;
  });

  const prevenu = await prevenirDeLaCandidature(d, `${urlPublique()}/admin/affiliation`);
  const confirme = await confirmerAuCandidat(d);
  await withoutTenant((tx) =>
    tx.query(
      `UPDATE candidatures_affilie
          SET prevenu_le = CASE WHEN $2 THEN now() ELSE prevenu_le END,
              confirme_le = CASE WHEN $3 THEN now() ELSE confirme_le END
        WHERE id = $1`,
      [id, prevenu, confirme],
    ),
  ).catch((err) => console.error("[affiliation] ligne non mise à jour :", err instanceof Error ? err.message : err));
}

// ═══════════════════════════════════════════════════════════════════════════
// L'exploitant
// ═══════════════════════════════════════════════════════════════════════════

export interface CandidatureAdmin {
  id: string;
  recueLe: string;
  etat: "nouvelle" | "acceptee" | "refusee";
  reponses: Candidature;
}

export async function lectureExploitant(): Promise<{ candidatures: CandidatureAdmin[] }> {
  return withAdminRead(async (tx) => {
    const { rows } = await tx.query<{ id: string; recue_le: Date; etat: string; reponses: Candidature }>(
      `SELECT id, recue_le, etat, reponses FROM candidatures_affilie ORDER BY (etat = 'nouvelle') DESC, recue_le DESC LIMIT 200`,
    );
    return {
      candidatures: rows.map((r) => ({
        id: r.id,
        recueLe: r.recue_le.toISOString(),
        etat: r.etat === "acceptee" || r.etat === "refusee" ? r.etat : "nouvelle",
        reponses: r.reponses,
      })),
    };
  });
}

export type ResultatAction = { ok: true } | { ok: false; status: number; error: string };

export async function deciderCandidature(id: string, etat: "acceptee" | "refusee"): Promise<ResultatAction> {
  const n = await withoutTenant(async (tx) => {
    const { rowCount } = await tx.query(`UPDATE candidatures_affilie SET etat = $2, traitee_le = now() WHERE id = $1`, [id, etat]);
    return rowCount ?? 0;
  });
  return n > 0 ? { ok: true } : { ok: false, status: 404, error: "Candidature introuvable." };
}
