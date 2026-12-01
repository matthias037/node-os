import { NextResponse } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";

/** Forme d'un UUID v1–v5, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/tenant/team/invitations/[id] — révoque une invitation.
 *
 * ── Pourquoi c'est nécessaire, et pas un confort ─────────────────────────────
 *
 * Une invitation vaut 14 jours et consomme un siège. Sans révocation :
 *
 *   • une adresse saisie de travers bloque un siège pendant deux semaines, sur
 *     un forfait Freemium qui n'en compte que deux ;
 *   • un lien envoyé à la mauvaise personne reste utilisable, et lui ouvre
 *     l'entreprise.
 *
 * La SUPPRESSION est préférée à un marquage : le trigger `invitations_sync_lookup`
 * retire alors l'entrée de `invitation_lookup`, donc le jeton cesse d'être
 * résolvable. Un simple drapeau laisserait le jeton vivant dans l'index.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;

  // Un identifiant malformé partirait sinon dans un `WHERE id = $1` sur une
  // colonne `uuid` : PostgreSQL lève, et l'appelant reçoit un 500 pour ce qui
  // est une erreur de sa part.
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Invitation introuvable." }, { status: 404 });
  }

  const deleted = await withTenant(session.tenantId, async (tx) => {
    // Aucune clause `tenant_id` ici : la RLS l'impose déjà. Une invitation
    // appartenant à une autre entreprise est simplement introuvable, ce qui
    // donne un 404 — jamais la confirmation qu'elle existe ailleurs.
    const { rows } = await tx.query<{ email: string }>(
      "DELETE FROM invitations WHERE id = $1 AND accepted_at IS NULL RETURNING email",
      [id],
    );
    return rows[0]?.email ?? null;
  });

  if (!deleted) {
    return NextResponse.json(
      { error: "Cette invitation n'existe plus ou a déjà été acceptée." },
      { status: 404 },
    );
  }

  console.info(
    `[team] invitation révoquée par ${session.userId} (tenant ${session.tenantId})`,
  );

  return NextResponse.json({ success: true, email: deleted });
}
