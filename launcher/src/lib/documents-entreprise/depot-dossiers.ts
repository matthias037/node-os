import "server-only";

import type { TenantTx } from "@/lib/db/tenant";

import { withTenant } from "@/lib/db/tenant";
import type { Dossier } from "./dossiers";

/**
 * Les dossiers en base (migration 095). Tout passe par `withTenant` : la RLS
 * forcée borne chaque requête à l'entreprise de la session.
 */

export interface Membre {
  id: string;
  nom: string;
  dirigeant: boolean;
}

/** Ce dont le service a besoin en base — passé, pour l'éprouver sans base. */
export interface DepotDesDossiers {
  lister(tenantId: string): Promise<Dossier[]>;
  creer(tenantId: string, d: { id: string; parentId: string | null; nom: string; creePar: string }): Promise<void>;
  renommer(tenantId: string, id: string, nom: string): Promise<boolean>;
  deplacer(tenantId: string, id: string, parentId: string | null): Promise<boolean>;
  /** Faux si le dossier n'est pas vide (documents ou sous-dossiers) ou n'existe plus. */
  supprimerSiVide(tenantId: string, id: string): Promise<"supprime" | "pas_vide" | "absent">;
  reglerAcces(tenantId: string, id: string, restreint: boolean, personnes: readonly string[]): Promise<boolean>;
  rangerDocument(tenantId: string, documentId: string, dossierId: string | null): Promise<boolean>;
  /** Les membres ACTIFS de l'entreprise, pour régler les accès. */
  membres(tenantId: string): Promise<Membre[]>;
}

/** Lus dans une transaction déjà ouverte — la recherche s'en sert. */
export async function dossiersDans(tx: TenantTx): Promise<Dossier[]> {
  const { rows } = await tx.query<{ id: string; parent_id: string | null; nom: string; restreint: boolean; acces: string[] | null }>(
    `SELECT d.id, d.parent_id, d.nom, d.restreint,
            ARRAY(SELECT a.user_id::text FROM documents_dossiers_acces a WHERE a.dossier_id = d.id) AS acces
       FROM documents_dossiers d
      ORDER BY lower(d.nom)`,
  );
  return rows.map((r) => ({ id: r.id, parentId: r.parent_id, nom: r.nom, restreint: r.restreint, acces: r.acces ?? [] }));
}

export const DOSSIERS_REELS: DepotDesDossiers = {
  lister: (tenantId) => withTenant(tenantId, dossiersDans),

  creer: async (tenantId, d) => {
    await withTenant(tenantId, (tx) =>
      tx.query(
        "INSERT INTO documents_dossiers (id, tenant_id, parent_id, nom, cree_par) VALUES ($1, $2, $3, $4, $5)",
        [d.id, tenantId, d.parentId, d.nom, d.creePar],
      ),
    );
  },

  renommer: (tenantId, id, nom) =>
    withTenant(tenantId, async (tx) => {
      const { rowCount } = await tx.query("UPDATE documents_dossiers SET nom = $2, maj_le = now() WHERE id = $1", [id, nom]);
      return (rowCount ?? 0) > 0;
    }),

  deplacer: (tenantId, id, parentId) =>
    withTenant(tenantId, async (tx) => {
      const { rowCount } = await tx.query("UPDATE documents_dossiers SET parent_id = $2, maj_le = now() WHERE id = $1", [id, parentId]);
      return (rowCount ?? 0) > 0;
    }),

  supprimerSiVide: (tenantId, id) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ existe: boolean; plein: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM documents_dossiers WHERE id = $1) AS existe,
                (EXISTS (SELECT 1 FROM documents_entreprise WHERE dossier_id = $1)
                 OR EXISTS (SELECT 1 FROM documents_dossiers WHERE parent_id = $1)) AS plein`,
        [id],
      );
      if (!rows[0]?.existe) return "absent" as const;
      if (rows[0].plein) return "pas_vide" as const;
      await tx.query("DELETE FROM documents_dossiers WHERE id = $1", [id]);
      return "supprime" as const;
    }),

  reglerAcces: (tenantId, id, restreint, personnes) =>
    withTenant(tenantId, async (tx) => {
      const { rowCount } = await tx.query("UPDATE documents_dossiers SET restreint = $2, maj_le = now() WHERE id = $1", [id, restreint]);
      if (!rowCount) return false;
      await tx.query("DELETE FROM documents_dossiers_acces WHERE dossier_id = $1", [id]);
      if (restreint && personnes.length > 0) {
        // Seuls les membres de CETTE entreprise : la clé étrangère (user_id,
        // tenant_id) refuserait les autres, le filtre évite l'erreur.
        await tx.query(
          `INSERT INTO documents_dossiers_acces (dossier_id, tenant_id, user_id)
           SELECT $1, $2, u.id FROM users u WHERE u.id = ANY($3::uuid[]) AND u.tenant_id = $2
           ON CONFLICT DO NOTHING`,
          [id, tenantId, [...personnes]],
        );
      }
      return true;
    }),

  rangerDocument: (tenantId, documentId, dossierId) =>
    withTenant(tenantId, async (tx) => {
      const { rowCount } = await tx.query("UPDATE documents_entreprise SET dossier_id = $2, maj_le = now() WHERE id = $1", [
        documentId,
        dossierId,
      ]);
      return (rowCount ?? 0) > 0;
    }),

  membres: (tenantId) =>
    withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{ id: string; full_name: string; role: string }>(
        "SELECT id, full_name, role FROM users WHERE tenant_id = $1 AND deactivated_at IS NULL ORDER BY lower(full_name)",
        [tenantId],
      );
      return rows.map((r) => ({ id: r.id, nom: r.full_name, dirigeant: r.role === "manager" }));
    }),
};

/** Une entreprise sans dossiers — le défaut des essais qui n'en parlent pas. */
export const AUCUN_DOSSIER: DepotDesDossiers = {
  lister: async () => [],
  creer: async () => {},
  renommer: async () => false,
  deplacer: async () => false,
  supprimerSiVide: async () => "absent",
  reglerAcces: async () => false,
  rangerDocument: async () => false,
  membres: async () => [],
};
