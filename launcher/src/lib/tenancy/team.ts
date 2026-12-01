import { versionPhoto } from "@/lib/compte/photo";
import { withTenant } from "@/lib/db/tenant";
import { loadRoleCatalog } from "@/lib/tenancy/provisioning";
import {
  planAllows,
  planMeets,
  planOf,
  FEATURE_BY_APP_ID,
  type PlanId,
} from "@/config/plans";

/**
 * Composition réelle d'une équipe.
 *
 * ── Ce que ce module remplace ────────────────────────────────────────────────
 *
 * `components/settings/team-roles-card.tsx` affichait un tableau EN DUR :
 * « Matthias Vandewalle / matthias@abc.example », « Jean Dupont », « Sophie Martin ».
 * Trois personnes qui n'existent dans aucune base, avec des identifiants
 * inventés (`usr_emp_1`).
 *
 * Ce n'était pas seulement décoratif : ces identifiants partaient réellement
 * vers `/api/settings/team/roles`, qui exige un UUID. Chaque changement de rôle
 * échouait donc en 400 — l'écran de gestion d'équipe ne pouvait rien gérer.
 *
 * ── Pourquoi le forfait est calculé ici, et non affiché puis filtré ──────────
 *
 * Les logiciels renvoyés sont ceux que le forfait AUTORISE. Un client Freemium
 * ne reçoit pas la colonne « ERP & Stocks » désactivée : il ne la reçoit pas du
 * tout. La différence compte — une colonne masquée en CSS reste lisible dans les
 * outils de développement, et laisse croire qu'un simple contournement
 * d'affichage donnerait accès au logiciel.
 */

export interface TeamAppColumn {
  appKey: string;
  labelFr: string;
  /** Rôles proposables pour ce logiciel, déjà filtrés par le forfait. */
  roles: { frappeRole: string; labelFr: string }[];
}

export interface TeamMemberView {
  id: string;
  fullName: string;
  email: string;
  role: "manager" | "employee";
  /** Vrai tant que la file de synchronisation n'a pas créé le compte Frappe. */
  pendingSync: boolean;
  appRoles: Record<string, string>;
  /** La version de sa photo de profil ; `null` sans photo. */
  photoVersion: string | null;
}

export interface PendingInvitationView {
  id: string;
  email: string;
  role: "manager" | "employee";
  expiresAt: string;
  /** Vrai si le délai est écoulé : le lien ne fonctionne plus. */
  expired: boolean;
  invitedBy: string | null;
}

export interface TeamOverview {
  plan: PlanId;
  planLabel: string;
  maxSeats: number;
  /** Sièges consommés : membres actifs + invitations encore valables. */
  usedSeats: number;
  seatsAvailable: number;
  members: TeamMemberView[];
  /**
   * Collaborateurs RETIRÉS, avec la date du retrait.
   *
   * ⚠️  Ils ne consomment aucun siège et n'ont plus accès à rien. Ils figurent
   *     ici pour une seule raison : sans eux, un retrait fait par erreur serait
   *     irrattrapable depuis l'écran. `user_directory` conserve leur adresse —
   *     c'est nécessaire à la résolution — donc `emailTaken` la refuse, et une
   *     nouvelle invitation échouerait sans dire pourquoi.
   */
  retires: Array<{ id: string; fullName: string; email: string; retireLe: string }>;
  invitations: PendingInvitationView[];
  apps: TeamAppColumn[];
  /** ERPNext est-il réellement installé sur le site de ce client ? */
  hasErp: boolean;
}

/** Libellés des logiciels, côté réglages. */
const APP_LABELS: Record<string, string> = {
  crm: "CRM Commercial",
  erp: "ERP & Stocks",
  rh: "RH & Paie",
  gantt: "Planning Gantt",
};

export async function loadTeam(params: {
  tenantId: string;
  plan: PlanId;
  maxSeats: number;
}): Promise<TeamOverview> {
  const { tenantId, plan, maxSeats } = params;

  const catalog = await loadRoleCatalog();

  // ── Colonnes de logiciels ──────────────────────────────────────────────────
  //
  // Construites depuis le forfait, pas filtrées après coup. `FEATURE_BY_APP_ID`
  // fait le lien entre la clé d'application et la fonctionnalité facturée ; une
  // clé sans fonctionnalité connue est écartée plutôt que supposée autorisée.
  const apps: TeamAppColumn[] = Object.entries(APP_LABELS)
    .filter(([appKey]) => {
      const feature = FEATURE_BY_APP_ID[appKey];
      return feature ? planAllows(plan, feature) : false;
    })
    .map(([appKey, labelFr]) => ({
      appKey,
      labelFr,
      // Un rôle dont le `min_plan` dépasse le forfait n'est même pas proposé :
      // `/api/settings/team/roles` le refuserait, et proposer un choix qui
      // échoue systématiquement est pire que ne pas le proposer.
      roles: catalog
        .filter((entry) => entry.appKey === appKey && planMeets(plan, entry.minPlan))
        .map((entry) => ({ frappeRole: entry.frappeRole, labelFr: entry.labelFr })),
    }));

  return withTenant(tenantId, async (tx) => {
    const membersRows = await tx.query<{
      id: string;
      full_name: string;
      email: string;
      role: "manager" | "employee";
      frappe_synced: boolean;
      avatar_modifie_le: Date | null;
    }>(
      `SELECT id, full_name, email, role, frappe_synced, avatar_modifie_le
         FROM users
        WHERE deactivated_at IS NULL
        ORDER BY CASE role WHEN 'manager' THEN 0 ELSE 1 END, created_at`,
    );

    // Les retirés : lus à part, et sans leurs rôles par logiciel — ils n'ont
    // accès à rien, afficher une grille d'accès pour eux n'aurait aucun sens.
    // Bornés à trente : au-delà, la liste devient un historique, pas un moyen
    // de rattraper un clic malheureux.
    const retiresRows = await tx.query<{
      id: string;
      full_name: string;
      email: string;
      deactivated_at: Date;
    }>(
      `SELECT id, full_name, email, deactivated_at
         FROM users
        WHERE deactivated_at IS NOT NULL
        ORDER BY deactivated_at DESC
        LIMIT 30`,
    );

    const roleRows = await tx.query<{
      user_id: string;
      app_key: string;
      frappe_role: string;
    }>("SELECT user_id, app_key, frappe_role FROM user_app_roles");

    const rolesByUser = new Map<string, Record<string, string>>();
    for (const row of roleRows.rows) {
      const current = rolesByUser.get(row.user_id) ?? {};
      current[row.app_key] = row.frappe_role;
      rolesByUser.set(row.user_id, current);
    }

    const invitationRows = await tx.query<{
      id: string;
      email: string;
      role: "manager" | "employee";
      expires_at: Date;
      invited_by_name: string | null;
    }>(
      `SELECT i.id, i.email, i.role, i.expires_at, u.full_name AS invited_by_name
         FROM invitations i
         LEFT JOIN users u ON u.id = i.invited_by
        WHERE i.accepted_at IS NULL
        ORDER BY i.created_at DESC`,
    );

    const now = Date.now();

    const members: TeamMemberView[] = membersRows.rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
      pendingSync: !row.frappe_synced,
      appRoles: rolesByUser.get(row.id) ?? {},
      photoVersion: versionPhoto(row.avatar_modifie_le),
    }));

    const invitations: PendingInvitationView[] = invitationRows.rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      expiresAt: row.expires_at.toISOString(),
      expired: row.expires_at.getTime() < now,
      invitedBy: row.invited_by_name,
    }));

    // Une invitation EXPIRÉE ne consomme plus de siège : son lien ne fonctionne
    // plus, donc personne ne peut l'utiliser pour entrer. La compter bloquerait
    // le Dirigeant sur un plafond fantôme.
    const usedSeats = members.length + invitations.filter((i) => !i.expired).length;

    return {
      plan,
      planLabel: planOf(plan).labelFr,
      maxSeats,
      usedSeats,
      seatsAvailable: Math.max(0, maxSeats - usedSeats),
      members,
      retires: retiresRows.rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        retireLe: r.deactivated_at.toISOString(),
      })),
      invitations,
      apps,
      hasErp: planAllows(plan, "erp"),
    };
  });
}
