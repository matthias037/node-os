import "server-only";

import { withTenant } from "@/lib/db/tenant";
import type { DestinataireAbonnement } from "@/lib/mail/abonnement";

/**
 * À qui écrire pour les affaires d'abonnement.
 *
 * ── Pourquoi une fonction et pas une requête recopiée ───────────────────────
 *
 * Cinq appelants en ont besoin — quatre événements Stripe et la tâche de
 * relance. Recopier la requête garantirait qu'un jour l'un d'eux écrive à
 * quelqu'un d'autre : au premier utilisateur créé plutôt qu'au Dirigeant, ou à
 * un compte désactivé dont l'adresse ne relève plus.
 *
 * ── Le Dirigeant LE PLUS ANCIEN, et actif ───────────────────────────────────
 *
 * Une entreprise peut en avoir plusieurs. Le plus ancien est celui qui a
 * souscrit, donc celui dont la carte est enregistrée et qui reconnaîtra le
 * sujet. Écrire au dernier promu ferait tomber un avis d'impayé chez quelqu'un
 * qui n'a pas accès au moyen de paiement.
 *
 * ⚠️  `deactivated_at IS NULL` n'est pas une précaution de style : un plafond de
 *     sièges dépassé DÉSACTIVE des comptes, et la relance d'impayé arrive
 *     précisément dans ces circonstances. Écrire à une adresse désactivée
 *     enverrait l'avertissement dans le vide, et l'abonnement serait annulé
 *     sans que personne n'ait rien reçu.
 */
export async function dirigeantDuTenant(
  tenantId: string,
): Promise<DestinataireAbonnement | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      email: string;
      full_name: string;
      entreprise: string;
    }>(
      `SELECT u.email, u.full_name, t.name AS entreprise
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
        WHERE u.tenant_id = $1
          AND u.role = 'manager'
          AND u.deactivated_at IS NULL
        ORDER BY u.created_at
        LIMIT 1`,
      [tenantId],
    );
    const l = rows[0];
    return l
      ? { email: l.email, prenom: l.full_name, entreprise: l.entreprise }
      : null;
  });
}
