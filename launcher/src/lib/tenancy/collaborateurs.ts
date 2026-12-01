import "server-only";

import { randomBytes } from "node:crypto";
import { withTenant } from "@/lib/db/tenant";
import { enqueueSync } from "@/lib/frappe-sync/queue";

/**
 * Retirer un collaborateur, le réintégrer, et renouveler une invitation.
 *
 * ── « Supprimer » n'est PAS supprimer, et le mot compte ────────────────────
 *
 * ⚠️  On pose `deactivated_at`, on ne supprime aucune ligne. Un salarié qui part
 *     laisse derrière lui des devis, des factures, des comptes-rendus de réunion
 *     et des messages — tous attribués à son identifiant. Effacer la personne
 *     orphelinerait ces documents, et la comptabilité ne s'en remet pas.
 *
 *     Conséquences voulues : l'accès est fermé immédiatement, le siège est
 *     libéré (tous les décomptes filtrent sur `deactivated_at IS NULL`), et le
 *     geste est RÉVERSIBLE. C'est ce que l'écran doit dire — « retirer de
 *     l'équipe », jamais « supprimer le compte ».
 *
 * ── Pourquoi on ne peut pas se contenter de réinviter ──────────────────────
 *
 * ⚠️  `user_directory` est maintenu par un déclencheur sur `users`, et la ligne
 *     SURVIT à la désactivation — c'est nécessaire, sinon la personne ne pourrait
 *     plus être résolue. Mais `emailTaken` interroge cet index : une adresse déjà
 *     connue rend donc `EmailAlreadyUsedError`, et un collaborateur retiré
 *     n'aurait JAMAIS pu revenir par une invitation.
 *
 *     D'où `reintegrer` : on remet la personne, avec son identité, son
 *     historique et ses documents. Ce n'est pas un contournement, c'est la
 *     bonne opération — réinviter aurait créé un second compte pour la même
 *     personne, et scindé son travail en deux.
 */

export class DernierDirigeantError extends Error {
  constructor() {
    super(
      "Vous êtes le dernier Dirigeant : retirer ce compte laisserait " +
        "l'entreprise sans personne pour l'administrer. Nommez d'abord un autre " +
        "Dirigeant.",
    );
    this.name = "DernierDirigeantError";
  }
}

export class SoiMemeError extends Error {
  constructor() {
    super("Vous ne pouvez pas vous retirer vous-même de l'équipe.");
    this.name = "SoiMemeError";
  }
}

export class CollaborateurIntrouvableError extends Error {
  constructor() {
    super("Ce collaborateur n'existe pas, ou a déjà été retiré.");
    this.name = "CollaborateurIntrouvableError";
  }
}

export class PlafondSiegesError extends Error {
  constructor(
    public readonly utilises: number,
    public readonly maximum: number,
  ) {
    super(
      `Votre forfait comprend ${maximum} siège${maximum > 1 ? "s" : ""}, ` +
        `tous occupés. Retirez un collaborateur ou changez de forfait.`,
    );
    this.name = "PlafondSiegesError";
  }
}

/**
 * Retire un collaborateur de l'équipe.
 *
 * ── Les deux refus, et pourquoi ils ne sont pas symétriques ────────────────
 *
 * SE RETIRER SOI-MÊME est refusé parce que c'est presque toujours une erreur de
 * clic, et parce que la personne se fermerait la porte de l'écran qui aurait pu
 * la rouvrir.
 *
 * ⚠️  RETIRER LE DERNIER DIRIGEANT est refusé pour une raison bien plus grave :
 *     l'entreprise n'aurait plus PERSONNE pouvant inviter, changer un rôle ou
 *     gérer l'abonnement. L'espace deviendrait irrécupérable sans intervention
 *     de l'exploitant, sur une base où la RLS interdit précisément ce genre de
 *     réparation à la main. Le test compte les AUTRES Dirigeants actifs, dans la
 *     même transaction que l'écriture — sinon deux retraits simultanés
 *     passeraient tous les deux.
 */
export async function retirerCollaborateur(params: {
  tenantId: string;
  /** Celui qui agit. */
  parUserId: string;
  /** Celui qu'on retire. */
  cibleUserId: string;
}): Promise<{ email: string; fullName: string }> {
  if (params.parUserId === params.cibleUserId) throw new SoiMemeError();

  return withTenant(params.tenantId, async (tx) => {
    // `FOR UPDATE` : sérialise deux retraits concurrents. Sans lui, deux
    // Dirigeants se retirant l'un l'autre au même instant liraient chacun
    // « il en reste un autre » et l'entreprise finirait sans aucun.
    const cible = await tx.query<{
      id: string;
      email: string;
      full_name: string;
      role: "manager" | "employee";
    }>(
      `SELECT id, email, full_name, role
         FROM users
        WHERE id = $1 AND deactivated_at IS NULL
        FOR UPDATE`,
      [params.cibleUserId],
    );
    const u = cible.rows[0];
    if (!u) throw new CollaborateurIntrouvableError();

    if (u.role === "manager") {
      const autres = await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n
           FROM users
          WHERE role = 'manager' AND deactivated_at IS NULL AND id <> $1`,
        [u.id],
      );
      if ((autres.rows[0]?.n ?? 0) === 0) throw new DernierDirigeantError();
    }

    await tx.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [u.id]);

    // ⚠️  Le compte FRAPPE est fermé par la file, pas ici. Deux raisons : le
    //     site du client peut être momentanément injoignable, et un retrait qui
    //     échouerait pour cette raison laisserait la personne dans l'équipe
    //     alors que le Dirigeant l'a retirée. La base tranche tout de suite —
    //     `requireSession` refuse déjà un compte désactivé — et la file rattrape
    //     Frappe quand il répond.
    await enqueueSync(tx, {
      tenantId: params.tenantId,
      userId: u.id,
      operation: "deactivate_user",
      payload: { email: u.email, actif: false },
    });

    return { email: u.email, fullName: u.full_name };
  });
}

/**
 * Remet un collaborateur retiré dans l'équipe.
 *
 * Il retrouve son identifiant, donc ses documents, ses boîtes et son historique.
 * Le plafond de sièges est revérifié : le forfait a pu changer entre-temps, ou
 * la place avoir été reprise par quelqu'un d'autre.
 */
export async function reintegrerCollaborateur(params: {
  tenantId: string;
  cibleUserId: string;
  maxSeats: number;
}): Promise<{ email: string; fullName: string }> {
  return withTenant(params.tenantId, async (tx) => {
    await tx.query("SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE", [params.tenantId]);

    const cible = await tx.query<{ id: string; email: string; full_name: string }>(
      `SELECT id, email, full_name
         FROM users
        WHERE id = $1 AND deactivated_at IS NOT NULL`,
      [params.cibleUserId],
    );
    const u = cible.rows[0];
    if (!u) throw new CollaborateurIntrouvableError();

    // Les invitations en attente comptent aussi : elles réservent un siège.
    const { rows } = await tx.query<{ actifs: number; attente: number }>(
      `SELECT (SELECT count(*)::int FROM users WHERE deactivated_at IS NULL) AS actifs,
              (SELECT count(*)::int FROM invitations
                WHERE accepted_at IS NULL AND expires_at > now()) AS attente`,
    );
    const utilises = (rows[0]?.actifs ?? 0) + (rows[0]?.attente ?? 0);
    if (utilises >= params.maxSeats) {
      throw new PlafondSiegesError(utilises, params.maxSeats);
    }

    await tx.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [u.id]);

    await enqueueSync(tx, {
      tenantId: params.tenantId,
      userId: u.id,
      operation: "deactivate_user",
      payload: { email: u.email, actif: true },
    });

    return { email: u.email, fullName: u.full_name };
  });
}

export class InvitationIntrouvableError extends Error {
  constructor() {
    super("Cette invitation n'existe plus, ou a déjà été acceptée.");
    this.name = "InvitationIntrouvableError";
  }
}

/**
 * Renouvelle une invitation : nouveau jeton, nouveau délai.
 *
 * ── Pourquoi un geste à part, et non « annuler puis réinviter » ────────────
 *
 * C'est ce que le Dirigeant fait aujourd'hui faute de mieux, et c'est piégeux :
 *
 *   • entre l'annulation et la nouvelle invitation, le siège est libre — sur un
 *     forfait plein, une autre invitation peut le prendre, et le Dirigeant se
 *     retrouve incapable de réinviter la personne qu'il vient d'annuler ;
 *   • et s'il réinvite SANS annuler, il crée une SECONDE invitation pour la même
 *     adresse : rien ne l'en empêche — `invitations` ne porte aucune contrainte
 *     d'unicité — et il brûle silencieusement un second siège.
 *
 * ⚠️  LE JETON EST REGÉNÉRÉ, jamais réutilisé. Une invitation qu'on renvoie est
 *     souvent une invitation dont on ne sait pas où le premier lien a atterri —
 *     boîte fermée, adresse mal tapée, message transféré. Le nouveau lien doit
 *     donc invalider l'ancien, sans quoi une adresse erronée conserverait
 *     indéfiniment un droit d'entrée dans l'entreprise.
 */
export async function renouvelerInvitation(params: {
  tenantId: string;
  invitationId: string;
}): Promise<{ email: string; role: "manager" | "employee"; token: string; expiresAt: string }> {
  const token = randomBytes(32).toString("base64url");

  return withTenant(params.tenantId, async (tx) => {
    const maj = await tx.query<{
      email: string;
      role: "manager" | "employee";
      expires_at: Date;
    }>(
      `UPDATE invitations
          SET token = $2, expires_at = now() + interval '14 days'
        WHERE id = $1 AND accepted_at IS NULL
        RETURNING email, role, expires_at`,
      [params.invitationId, token],
    );
    const inv = maj.rows[0];
    // Une invitation DÉJÀ ACCEPTÉE n'est pas renouvelable : la personne est
    // entrée, et lui renvoyer un lien d'inscription l'enverrait sur un
    // formulaire de création de compte qu'elle ne peut plus remplir.
    if (!inv) throw new InvitationIntrouvableError();

    return {
      email: inv.email,
      role: inv.role,
      token,
      expiresAt: inv.expires_at.toISOString(),
    };
  });
}

/**
 * L'invitation en attente pour cette adresse, s'il y en a une.
 *
 * Sert à `POST /invite` : réinviter une adresse déjà invitée doit RENOUVELER,
 * pas empiler. Voir `renouvelerInvitation`.
 */
export async function invitationEnAttentePour(
  tenantId: string,
  email: string,
): Promise<{ id: string } | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `SELECT id FROM invitations
        WHERE lower(email) = lower($1) AND accepted_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1`,
      [email],
    );
    return rows[0] ?? null;
  });
}
