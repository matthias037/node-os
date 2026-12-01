import { randomBytes, randomUUID } from "node:crypto";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { enqueueSync } from "@/lib/frappe-sync/queue";
import {
  planOf,
  planMeets,
  planAllows,
  planRank as planRankOf,
  estPropose,
  FEATURE_BY_APP_ID,
  type PlanId,
} from "@/config/plans";
import { deriveAbbr } from "@/lib/frappe-sync/frappe-writer";
import { redact } from "@/lib/privacy/pii";
import { syncSubscriptionSeats } from "@/lib/billing/stripe";
import { envoyerInvitation } from "@/lib/mail/invitation";
import { rolesFrappeDe } from "@/lib/tenancy/roles-frappe";

/**
 * Provisionnement des tenants et des utilisateurs.
 *
 * ── Ce qui change par rapport à l'ancien provisioning-service.ts ─────────────
 *
 *   • le tenant et l'utilisateur sont réellement PERSISTÉS (il n'y avait aucune
 *     base : la fonction fabriquait des identifiants et les retournait) ;
 *   • le forfait n'est plus accepté depuis le client — un tenant naît toujours
 *     `freemium`, et seul le webhook Stripe le fait évoluer ;
 *   • les crédits viennent de la définition serveur du forfait, pas d'un champ
 *     de requête ;
 *   • la synchro Frappe est enfilée dans LA MÊME transaction, donc jamais perdue.
 *
 * ── Frappe reste le fournisseur d'identité ───────────────────────────────────
 *
 * Aucun condensat de mot de passe n'est stocké ici : le mot de passe est posé sur
 * l'utilisateur Frappe, qui délivre la session. Voir l'en-tête de la migration 001.
 * Conséquence assumée : tant que la synchro Frappe n'a pas abouti, le compte
 * existe côté NØDE OS mais **ne peut pas encore se connecter**. C'est signalé à
 * l'appelant par `frappeSynced: false`, plutôt que masqué derrière un message de
 * succès.
 */

export interface ProvisionManagerParams {
  companyName: string;
  fullName: string;
  email: string;
  /**
   * Absent quand Google ou Microsoft a prouvé l'adresse : le compte Frappe est
   * créé SANS mot de passe (`upsertFrappeUser` n'en pose un que s'il existe),
   * la personne entre par son fournisseur, et peut en créer un par « Mot de
   * passe oublié ». Ce n'est jamais le navigateur qui en décide : voir
   * `api/auth/register`.
   */
  password?: string;
  /**
   * Forfait souhaité au tunnel. INTENTION seulement : l'espace démarre toujours
   * en Freemium, et seul le webhook Stripe fait évoluer le forfait effectif.
   */
  requestedPlan?: PlanId;
  /** Secteur déclaré. Repris comme `domain` de la société ERPNext. */
  industry?: string;
  /** Effectif ANNONCÉ. Indicatif : le contrôle d'accès reste sur `max_seats`. */
  declaredTeamSize?: number;
  /** Adresses à inviter, saisies au tunnel. Étaient purement décoratives. */
  invitedEmails?: string[];
  /**
   * Les conversations IA sont-elles visibles par toute l'équipe ?
   *
   * Optionnel : une inscription qui n'exprime rien (API, invitation, script)
   * hérite du défaut de la colonne, c'est-à-dire du partage.
   */
  aiConversationsShared?: boolean;
  /** Logiciels retenus. Filtrés par forfait, puis conservés. */
  selectedModules?: string[];
  /** Rôles par app choisis à l'onboarding. Filtrés par forfait côté serveur. */
  requestedAppRoles?: Record<string, string>;
  country?: string;
  currency?: string;
}

export interface ProvisionResult {
  tenantId: string;
  userId: string;
  plan: PlanId;
  creditsBalance: number;
  maxSeats: number;
  appRoles: Record<string, string>;
  /** Faux tant que l'ERP n'a pas confirmé la création. */
  frappeSynced: boolean;
  /** Société ERPNext qui sera créée pour ce tenant. */
  companyName: string;
  /** Logiciels retenus ET permis par le forfait. */
  activatedModules: string[];
  /** Adresses effectivement invitées, plafond de sièges appliqué. */
  invited: string[];
  /** Invitations écartées faute de sièges, avec la raison. */
  invitationsSkipped: string[];
  /** Jeton opaque de suivi du provisionnement, valable une heure. */
  onboardingToken: string;
  /** Forfait souhaité, conservé pour la souscription à venir. */
  requestedPlan: PlanId;
}

/**
 * Résultat de l'acceptation d'une invitation.
 *
 * Volontairement distinct de `ProvisionResult` : un collaborateur invité rejoint
 * un espace EXISTANT. Il ne crée ni société, ni invitations, et n'a pas de jeton
 * de suivi d'onboarding — lui renvoyer ces champs vides laisserait croire qu'ils
 * ont un sens dans son parcours.
 */
export interface AcceptInvitationResult {
  tenantId: string;
  userId: string;
  plan: PlanId;
  appRoles: Record<string, string>;
  /** Faux tant que l'ERP n'a pas confirmé la création du compte. */
  frappeSynced: boolean;
}

export class EmailAlreadyUsedError extends Error {
  constructor(email: string) {
    // Adresse masquée : ce message finit dans les logs applicatifs, qui ne
    // doivent pas constituer un fichier de données personnelles. L'appelant
    // renvoie de toute façon un message générique au client.
    super(`L'adresse ${redact(email)} est déjà utilisée.`);
    this.name = "EmailAlreadyUsedError";
  }
}

export class SeatLimitReachedError extends Error {
  readonly maxSeats: number;
  readonly activeSeats: number;
  constructor(activeSeats: number, maxSeats: number) {
    super(
      `Plafond de sièges atteint : ${activeSeats}/${maxSeats} utilisateurs actifs.`,
    );
    this.name = "SeatLimitReachedError";
    this.maxSeats = maxSeats;
    this.activeSeats = activeSeats;
  }
}

/** Bundle de rôles par défaut, selon le rôle NØDE OS. */
export function defaultAppRoles(role: "manager" | "employee"): Record<string, string> {
  return role === "manager"
    ? {
        crm: "Sales Manager",
        erp: "Accounts Manager",
        rh: "HR Manager",
        gantt: "Projects Manager",
      }
    : {
        crm: "Sales User",
        erp: "Stock User",
        rh: "HR User",
        gantt: "Projects User",
      };
}

export interface CatalogEntry {
  appKey: string;
  frappeRole: string;
  minPlan: PlanId;
  /**
   * Libellé métier français.
   *
   * Lu en base et non repris de `APP_ROLE_CATALOG` (constante TypeScript) :
   * deux catalogues entretenus séparément finissent par diverger, et c'est la
   * base qui fait foi pour `min_plan`.
   */
  labelFr: string;
}

/** Catalogue des rôles, lu en base (table de référence, hors RLS). */
export async function loadRoleCatalog(): Promise<CatalogEntry[]> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{
      app_key: string;
      frappe_role: string;
      min_plan: PlanId;
      label_fr: string;
    }>("SELECT app_key, frappe_role, min_plan, label_fr FROM app_role_catalog"),
  );
  return rows.map((r) => ({
    appKey: r.app_key,
    frappeRole: r.frappe_role,
    minPlan: r.min_plan,
    labelFr: r.label_fr,
  }));
}

/**
 * Ramène chaque rôle demandé à ce que le forfait autorise réellement.
 *
 * Trois comportements, dans cet ordre :
 *
 *   1. rôle absent du catalogue         → ÉCARTÉ. L'ancienne implémentation
 *      faisait l'inverse (`if (catalogItem)` : un rôle inconnu échappait
 *      entièrement au contrôle `min_plan`) ;
 *   2. rôle au-dessus du forfait, mais un rôle de moindre niveau existe pour la
 *      même application → RÉTROGRADÉ vers le meilleur rôle autorisé ;
 *   3. aucun rôle autorisé pour cette application → écarté.
 *
 * Le point 2 n'est pas un assouplissement du contrôle mais une correction
 * d'usage : sans lui, un Dirigeant Freemium se retrouvait avec AUCUN rôle. Son
 * bundle par défaut demande `crm: Sales Manager` (niveau starter), qui était
 * simplement supprimé — alors que le CRM fait partie du forfait Freemium et
 * qu'un `Sales User` lui est légitimement accessible.
 */
export function filterRolesByPlan(
  requested: Record<string, string>,
  catalog: CatalogEntry[],
  plan: PlanId,
): { allowed: Record<string, string>; rejected: string[] } {
  const allowed: Record<string, string> = {};
  const rejected: string[] = [];

  for (const [appKey, frappeRole] of Object.entries(requested)) {
    const entry = catalog.find(
      (c) => c.appKey === appKey && c.frappeRole === frappeRole,
    );
    if (!entry) {
      rejected.push(`${appKey}:${frappeRole} (hors catalogue)`);
      continue;
    }

    // planMeets utilise `??` : freemium (rang 0) n'est plus confondu avec starter.
    if (planMeets(plan, entry.minPlan)) {
      allowed[appKey] = frappeRole;
      continue;
    }

    // Rétrogradation : le rôle le plus élevé que le forfait permette pour cette
    // application. `min_plan` sert de critère de tri — à défaut d'ordre métier
    // explicite, c'est la seule graduation dont on dispose.
    const fallback = catalog
      .filter((c) => c.appKey === appKey && planMeets(plan, c.minPlan))
      .sort((a, b) => planRankOf(b.minPlan) - planRankOf(a.minPlan))[0];

    if (fallback) {
      allowed[appKey] = fallback.frappeRole;
      rejected.push(
        `${appKey}:${frappeRole} (nécessite ${entry.minPlan}) → rétrogradé en ${fallback.frappeRole}`,
      );
    } else {
      rejected.push(`${appKey}:${frappeRole} (nécessite ${entry.minPlan}, aucun repli)`);
    }
  }

  return { allowed, rejected };
}

export async function emailTaken(email: string): Promise<boolean> {
  const { rowCount } = await withoutTenant((tx) =>
    tx.query("SELECT 1 FROM user_directory WHERE email = $1", [email.toLowerCase()]),
  );
  return rowCount > 0;
}

/**
 * Crée un tenant, son Dirigeant, et provisionne les logiciels.
 *
 * ── Ce que l'onboarding faisait de ses données : rien ─────────────────────────
 *
 * Le tunnel collectait secteur, effectif, adresses des collaborateurs et
 * logiciels souhaités. Tout était ignoré : seuls le nom de l'entreprise et le
 * compte du Dirigeant étaient conservés. Aucune société ERPNext n'était créée,
 * donc `/app` restait inutilisable ; aucune invitation n'était émise, malgré le
 * « Chaque membre recevra une invitation sécurisée » affiché à l'écran.
 *
 * Désormais la fin du tunnel enclenche un provisionnement réel :
 *   • société ERPNext, avec le secteur en `domain` ;
 *   • compte Frappe du Dirigeant, avec ses rôles par logiciel ;
 *   • cloisonnement de ses données sur cette société ;
 *   • invitations pour les collaborateurs saisis, sous plafond de sièges ;
 *   • mémorisation des logiciels retenus.
 *
 * Le forfait naît TOUJOURS `en_attente` (16/10/2026 ; `freemium` avant) : aucun
 * logiciel, aucun crédit, aucun rôle de logiciel chez Frappe. Seul le webhook
 * Stripe le fait évoluer — le premier paiement ouvre l'espace.
 */
export async function provisionTenantWithManager(
  params: ProvisionManagerParams,
): Promise<ProvisionResult> {
  const email = params.email.trim().toLowerCase();

  if (await emailTaken(email)) throw new EmailAlreadyUsedError(email);

  // ⚠️  `en_attente`, plus `freemium` (16/10/2026) : un nouvel inscrit n'a rien
  //     tant qu'il n'a pas payé. Le site Frappe naît pourtant COMPLET — mêmes
  //     applications de base qu'Essentiel (`appsForPlan`) —, si bien que le
  //     premier paiement n'installe rien : il rend les rôles, et l'espace
  //     s'ouvre dans la minute.
  const plan: PlanId = "en_attente";
  // Le choix du tunnel : un forfait PROPOSÉ, sinon Essentiel — jamais
  // `en_attente`, que `requested_plan` refuse (un état n'est pas un choix).
  const requestedPlan: PlanId = estPropose(params.requestedPlan) ? params.requestedPlan : "essentiel";
  const definition = planOf(plan);
  const catalog = await loadRoleCatalog();

  const requested = { ...defaultAppRoles("manager"), ...(params.requestedAppRoles ?? {}) };
  const { allowed: appRoles, rejected } = filterRolesByPlan(requested, catalog, plan);

  if (rejected.length > 0) {
    console.info(
      `[provisioning] rôles écartés pour ${redact(email)} (forfait ${plan}) : ${rejected.join(", ")}`,
    );
  }

  // Les logiciels retenus sont filtrés par le forfait : demander l'ERP en
  // Freemium ne l'active pas. On conserve l'intersection, pas la demande brute.
  // ⚠️  Liste ABSENTE ≠ liste vide. Le tunnel d'inscription ne fait plus
  //     choisir les logiciels — le forfait les détermine — et n'envoie donc
  //     rien. Sans ce repli, le nouvel espace n'avait AUCUN module enregistré,
  //     et l'écran de progression accueillait le client par « aucun logiciel
  //     sélectionné » à la seconde même où il découvre le produit. Rien
  //     n'était cassé ; tout avait l'air vide.
  //
  //     Une liste explicitement vide reste respectée : c'est un choix, pas une
  //     omission.
  const demandes =
    params.selectedModules === undefined
      ? Object.keys(FEATURE_BY_APP_ID)
      : params.selectedModules;

  const activatedModules = [...new Set(demandes)].filter((appKey) => {
    const feature = FEATURE_BY_APP_ID[appKey];
    return feature ? planAllows(plan, feature) : false;
  });

  const companyName = params.companyName.trim();
  const abbr = deriveAbbr(companyName);
  // ── Pays et devise : validés, pas seulement « non vides » ─────────────────
  //
  // `params.country` arrive brut du corps de la route d'INSCRIPTION PUBLIQUE,
  // sans validation (contrairement au forfait, filtré par `isPlanId`). Or
  // `|| "France"` ne s'arme que sur une chaîne vide : « Belgium », ou même
  // « france » en minuscules, traversait.
  //
  // Ce qui suit n'est pas cosmétique. En aval, `planComptablePour` et
  // `TVA_PAR_PAYS` n'ont que la clé exacte « France ». Une clé inconnue fait
  // installer le plan comptable AMÉRICAIN — qu'ERPNext ne sait plus changer une
  // fois des écritures passées — et ne pose AUCUN modèle de TVA : les devis et
  // les factures partent alors à 0 %, sans rien signaler.
  const country = paysConnu(params.country) ?? "France";
  const currency = deviseConnue(params.currency) ?? "EUR";

  // L'identifiant est généré côté application, et non par la base : il faut le
  // connaître AVANT d'ouvrir le contexte tenant, puisque c'est lui qui autorise
  // l'insertion (policy WITH CHECK sur `tenants.id`).
  const tenantId = randomUUID();
  const onboardingToken = randomBytes(32).toString("base64url");

  const frappeRoles = rolesFrappeDe(Object.values(appRoles), "manager");

  // Adresses à inviter : normalisées, dédoublonnées, et privées de celle du
  // Dirigeant — s'inviter soi-même consommerait un siège pour rien.
  const wantedInvites = [...new Set(
    (params.invitedEmails ?? [])
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e && e !== email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)),
  )];

  // Jetons des invitations, collectés DANS la transaction et consommés APRÈS
  // elle. Envoyer un e-mail pendant une transaction la maintiendrait ouverte le
  // temps d'un aller-retour SMTP — verrous compris — et un serveur d'e-mail
  // lent bloquerait les inscriptions.
  const jetonsInvitation: { email: string; token: string }[] = [];

  const rapport = await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tenants (
         id, name, plan, credits_pool_balance, credits_included, max_seats,
         industry, declared_team_size, company_abbr, country, currency,
         onboarding_token, onboarding_token_expires_at, requested_plan,
         ai_conversations_shared
       )
       VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, now() + interval '1 hour', $12,
               $13)`,
      [
        tenantId,
        companyName,
        plan,
        definition.monthlyCredits,
        definition.maxSeats,
        params.industry?.trim() || null,
        params.declaredTeamSize && params.declaredTeamSize > 0 ? params.declaredTeamSize : null,
        abbr,
        country,
        currency,
        onboardingToken,
        requestedPlan,
        // `?? true` et non `|| true` : `false` est une réponse légitime, que
        // `||` écraserait silencieusement en « partagé ».
        params.aiConversationsShared ?? true,
      ],
    );

    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO users (tenant_id, email, full_name, role)
       VALUES ($1, $2, $3, 'manager')
       RETURNING id`,
      [tenantId, email, params.fullName.trim()],
    );
    const userId = inserted.rows[0].id;

    for (const [appKey, frappeRole] of Object.entries(appRoles)) {
      await tx.query(
        `INSERT INTO user_app_roles (user_id, tenant_id, app_key, frappe_role, updated_by)
         VALUES ($1, $2, $3, $4, $1)`,
        [userId, tenantId, appKey, frappeRole],
      );
    }

    for (const appKey of activatedModules) {
      await tx.query(
        `INSERT INTO tenant_modules (tenant_id, app_key) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [tenantId, appKey],
      );
    }

    // ── Invitations ───────────────────────────────────────────────────────────
    // Le Dirigeant occupe déjà un siège : le plafond restant en tient compte.
    // Les adresses en trop sont ÉCARTÉES et signalées, plutôt que créées puis
    // rejetées silencieusement à l'acceptation.
    const remainingSeats = Math.max(0, definition.maxSeats - 1);
    const invited: string[] = [];
    const invitationsSkipped: string[] = [];

    for (const inviteEmail of wantedInvites) {
      if (invited.length >= remainingSeats) {
        invitationsSkipped.push(inviteEmail);
        continue;
      }
      if (await emailTaken(inviteEmail)) {
        invitationsSkipped.push(inviteEmail);
        continue;
      }
      const jeton = randomBytes(32).toString("base64url");
      await tx.query(
        `INSERT INTO invitations (tenant_id, email, role, token, invited_by, expires_at)
         VALUES ($1, $2, 'employee', $3, $4, now() + interval '14 days')`,
        [tenantId, inviteEmail, jeton, userId],
      );
      invited.push(inviteEmail);
      jetonsInvitation.push({ email: inviteEmail, token: jeton });
    }

    // ── Le site dédié, avant tout le reste ────────────────────────────────────
    //
    // Le tenant a sa propre base de données Frappe, nommée d'après son
    // entreprise. C'est ce qui cloisonne réellement ses données : la
    // `User Permission` sur la société ne couvre ni le CRM ni les masters
    // partagés d'ERPNext, mesuré à l'audit.
    //
    // Ligne distincte de `provision_tenant` parce que la création dure ~35 s et
    // s'adresse à un autre service : lui donner son propre budget de tentatives
    // évite qu'une lenteur du créateur de sites consomme celles des écritures
    // qui suivent. L'ordre est garanti par `claimBatch`.
    await enqueueSync(tx, {
      tenantId,
      userId,
      operation: "provision_site",
      payload: {},
    });

    // Même transaction que la création : une panne ici annule tout, et il ne peut
    // pas exister d'utilisateur sans opération de synchro en attente.
    await enqueueSync(tx, {
      tenantId,
      userId,
      operation: "provision_tenant",
      payload: {
        company: { name: companyName, abbr, country, currency, domain: params.industry?.trim() },
        manager: {
          email,
          fullName: params.fullName.trim(),
          roles: frappeRoles,
          // Omis, et non `null` : la file ne doit pas porter de clé vide que le
          // worker prendrait pour un mot de passe à poser.
          ...(params.password ? { password: params.password } : {}),
        },
      },
    });

    // Le réglage de partage descend vers le site du tenant.
    //
    // Enfilé APRÈS `provision_tenant` : `claimBatch` conserve l'ordre
    // d'insertion, et écrire dans un site qui n'existe pas encore échouerait
    // inutilement une première fois.
    await enqueueSync(tx, {
      tenantId,
      userId,
      operation: "apply_ai_settings",
      payload: {},
    });

    return {
      tenantId,
      userId,
      plan,
      creditsBalance: definition.monthlyCredits,
      maxSeats: definition.maxSeats,
      appRoles,
      frappeSynced: false,
      companyName,
      activatedModules,
      invited,
      invitationsSkipped,
      onboardingToken,
      requestedPlan,
    };
  });

  // ── Les invitations de l'inscription partent enfin ────────────────────────
  //
  // Elles étaient créées en base et JAMAIS transmises : aucune route ne rend le
  // jeton d'une invitation existante (`team.ts` sélectionne tout sauf lui), et
  // le tunnel promettait pourtant « chaque membre recevra une invitation
  // sécurisée ». Les collaborateurs saisis à l'inscription n'avaient donc aucun
  // moyen d'entrer.
  //
  // Séquentiel et non `Promise.all` : un serveur SMTP applique des limites de
  // débit, et dix connexions simultanées se font refuser.
  const base = process.env.NODE_OS_PUBLIC_URL ?? "";
  const echeance = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  for (const { email: destinataire, token } of jetonsInvitation) {
    await envoyerInvitation({
      destinataire,
      entreprise: companyName,
      invitePar: params.fullName ?? null,
      lien: `${base}/register?invitation=${token}`,
      expiresAt: echeance,
    });
  }

  return rapport;
}

export interface ReprovisionReport {
  /** Utilisateurs dont les rôles ont changé et qui sont repoussés vers Frappe. */
  usersUpdated: number;
  /** Logiciels désormais activés pour le tenant. */
  modules: string[];
  /** Logiciels retirés parce que le nouveau forfait ne les couvre plus. */
  modulesRemoved: string[];
}

/**
 * Recalcule les accès de TOUS les utilisateurs après un changement de forfait.
 *
 * ── Le trou que cette fonction referme ───────────────────────────────────────
 *
 * Le webhook Stripe mettait à jour le forfait, les crédits et le plafond de
 * sièges dans PostgreSQL… et ne touchait pas à Frappe. Or les rôles Frappe sont
 * attribués à l'inscription et RÉTROGRADÉS selon le forfait d'alors : un tenant
 * Freemium repart avec `Sales User` sur le CRM, et rien d'autre.
 *
 * Conséquence : un client qui payait le Starter voyait bien son forfait changer,
 * ses crédits passer à 3 000 et l'ERP apparaître dans son hub — mais en
 * l'ouvrant, Frappe lui refusait l'accès, faute des rôles correspondants. Il
 * avait payé pour des logiciels qu'il ne pouvait pas utiliser.
 *
 * ── Ce qu'elle fait, dans les deux sens ──────────────────────────────────────
 *
 *   • MONTÉE : les rôles rétrogradés sont rétablis au niveau du nouveau forfait,
 *     et les logiciels qu'il couvre sont activés ;
 *   • DESCENTE : les rôles au-dessus du nouveau forfait sont rétrogradés, et les
 *     logiciels non couverts retirés. Sans cela, un tenant redescendu en
 *     Freemium conserverait indéfiniment ses accès ERP.
 *
 * Les Dirigeants gardent `System Manager` dans tous les cas : le leur retirer les
 * enfermerait hors de l'administration de leur propre espace.
 */
export async function applyPlanToTenantUsers(
  tenantId: string,
  plan: PlanId,
): Promise<ReprovisionReport> {
  const catalog = await loadRoleCatalog();

  // Logiciels que le nouveau forfait couvre réellement.
  const allowedModules = Object.entries(FEATURE_BY_APP_ID)
    .filter(([, feature]) => planAllows(plan, feature))
    .map(([appKey]) => appKey);

  return withTenant(tenantId, async (tx) => {
    // ── Logiciels ─────────────────────────────────────────────────────────────
    const before = await tx.query<{ app_key: string }>(
      "SELECT app_key FROM tenant_modules",
    );
    const previous = new Set(before.rows.map((r) => r.app_key));

    const modulesRemoved = [...previous].filter((m) => !allowedModules.includes(m));
    if (modulesRemoved.length > 0) {
      await tx.query(
        "DELETE FROM tenant_modules WHERE app_key = ANY($1::text[])",
        [modulesRemoved],
      );
    }

    for (const appKey of allowedModules) {
      await tx.query(
        "INSERT INTO tenant_modules (tenant_id, app_key) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [tenantId, appKey],
      );
    }

    // ── Rôles, utilisateur par utilisateur ────────────────────────────────────
    const users = await tx.query<{
      id: string;
      email: string;
      role: "manager" | "employee";
    }>(
      "SELECT id, email, role FROM users WHERE deactivated_at IS NULL",
    );

    let usersUpdated = 0;

    for (const user of users.rows) {
      // On repart du bundle standard du rôle, filtré par le NOUVEAU forfait.
      // Repartir du bundle plutôt que des rôles actuels est délibéré : c'est ce
      // qui permet à une montée de forfait de RÉTABLIR ce qu'une descente
      // précédente avait rétrogradé.
      const { allowed } = filterRolesByPlan(defaultAppRoles(user.role), catalog, plan);

      const current = await tx.query<{ app_key: string; frappe_role: string }>(
        "SELECT app_key, frappe_role FROM user_app_roles WHERE user_id = $1",
        [user.id],
      );
      const currentMap = Object.fromEntries(
        current.rows.map((r) => [r.app_key, r.frappe_role]),
      );

      const unchanged =
        Object.keys(allowed).length === Object.keys(currentMap).length &&
        Object.entries(allowed).every(([k, v]) => currentMap[k] === v);

      if (unchanged) continue;

      // Les rôles d'applications que le forfait ne couvre plus sont retirés.
      await tx.query("DELETE FROM user_app_roles WHERE user_id = $1", [user.id]);
      for (const [appKey, frappeRole] of Object.entries(allowed)) {
        await tx.query(
          `INSERT INTO user_app_roles (user_id, tenant_id, app_key, frappe_role, updated_by)
           VALUES ($1, $2, $3, $4, $1)`,
          [user.id, tenantId, appKey, frappeRole],
        );
      }

      const frappeRoles = rolesFrappeDe(Object.values(allowed), user.role);

      // L'API Frappe remplace la table enfant `roles` en entier : on envoie donc
      // l'ensemble complet, jamais un delta.
      await enqueueSync(tx, {
        tenantId,
        userId: user.id,
        operation: "update_app_roles",
        payload: { email: user.email, roles: frappeRoles },
      });

      usersUpdated++;
    }

    console.info(
      `[reprovision] tenant=${tenantId} forfait=${plan} — ` +
        `${usersUpdated} utilisateur(s) mis à jour, ` +
        `${allowedModules.length} logiciel(s) actifs, ${modulesRemoved.length} retiré(s)`,
    );

    return { usersUpdated, modules: allowedModules, modulesRemoved };
  });
}

/** Sièges actifs du tenant (utilisateurs non désactivés). */
export async function activeSeats(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM users WHERE deactivated_at IS NULL",
    );
    return rows[0]?.n ?? 0;
  });
}

export interface InviteResult {
  invitationId: string;
  token: string;
  expiresAt: string;
}

/**
 * Invite un collaborateur, sous plafond de sièges.
 *
 * Le plafond est vérifié CÔTÉ SERVEUR, et compte les invitations en attente en
 * plus des utilisateurs actifs : sans cela, 20 invitations simultanées sur un
 * forfait à 2 sièges passeraient toutes.
 */
export async function inviteUser(params: {
  tenantId: string;
  invitedBy: string;
  email: string;
  role: "manager" | "employee";
  maxSeats: number;
}): Promise<InviteResult> {
  const email = params.email.trim().toLowerCase();

  if (await emailTaken(email)) throw new EmailAlreadyUsedError(email);

  const token = randomBytes(32).toString("base64url");

  return withTenant(params.tenantId, async (tx) => {
    // `FOR UPDATE` sur la ligne tenant sérialise les invitations concurrentes du
    // même tenant : deux appels simultanés ne peuvent pas lire le même décompte.
    await tx.query("SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE", [params.tenantId]);

    const { rows } = await tx.query<{ active: number; pending: number }>(
      `SELECT (SELECT count(*)::int FROM users WHERE deactivated_at IS NULL) AS active,
              (SELECT count(*)::int FROM invitations
                WHERE accepted_at IS NULL AND expires_at > now()) AS pending`,
    );
    const used = (rows[0]?.active ?? 0) + (rows[0]?.pending ?? 0);

    if (used >= params.maxSeats) {
      throw new SeatLimitReachedError(used, params.maxSeats);
    }

    const inserted = await tx.query<{ id: string; expires_at: Date }>(
      `INSERT INTO invitations (tenant_id, email, role, token, invited_by, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + interval '14 days')
       RETURNING id, expires_at`,
      [params.tenantId, email, params.role, token, params.invitedBy],
    );

    return {
      invitationId: inserted.rows[0].id,
      token,
      expiresAt: inserted.rows[0].expires_at.toISOString(),
    };
  });
}

/**
 * Consomme une invitation et crée l'utilisateur correspondant.
 *
 * Le jeton est l'unique preuve d'appartenance : l'appelant n'est pas encore
 * authentifié à cette étape. Le plafond de sièges est revérifié — l'invitation a
 * pu être émise avant une rétrogradation de forfait.
 */
export async function acceptInvitation(params: {
  token: string;
  fullName: string;
  password: string;
}): Promise<AcceptInvitationResult> {
  // Amorçage : l'invité n'a pas de tenant, donc rien de `invitations` ne lui est
  // visible sous RLS. L'index `invitation_lookup` fournit la seule information
  // nécessaire — le tenant porteur du jeton. Tout le reste (adresse, rôle,
  // expiration) est relu ensuite sous contexte, donc sous RLS.
  const tenantId = await tenantIdForToken(params.token);
  if (!tenantId) throw new Error("Invitation introuvable, déjà utilisée ou expirée.");

  const resultat = await withTenant(tenantId, async (tx) => {
    const invitation = await tx.query<{
      id: string;
      email: string;
      role: "manager" | "employee";
    }>(
      `SELECT id, email, role FROM invitations
        WHERE token = $1 AND accepted_at IS NULL AND expires_at > now()
        FOR UPDATE`,
      [params.token],
    );
    const inv = invitation.rows[0];
    if (!inv) throw new Error("Invitation introuvable, déjà utilisée ou expirée.");

    const tenant = await tx.query<{ plan: PlanId; max_seats: number }>(
      "SELECT plan, max_seats FROM tenants WHERE id = $1 FOR UPDATE",
      [tenantId],
    );
    const { plan, max_seats: maxSeats } = tenant.rows[0];

    const seats = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM users WHERE deactivated_at IS NULL",
    );
    if ((seats.rows[0]?.n ?? 0) >= maxSeats) {
      throw new SeatLimitReachedError(seats.rows[0].n, maxSeats);
    }

    const catalog = await loadRoleCatalog();
    const { allowed: appRoles } = filterRolesByPlan(
      defaultAppRoles(inv.role),
      catalog,
      plan,
    );

    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO users (tenant_id, email, full_name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [tenantId, inv.email, params.fullName.trim(), inv.role],
    );
    const userId = inserted.rows[0].id;

    for (const [appKey, frappeRole] of Object.entries(appRoles)) {
      await tx.query(
        `INSERT INTO user_app_roles (user_id, tenant_id, app_key, frappe_role, updated_by)
         VALUES ($1, $2, $3, $4, $1)`,
        [userId, tenantId, appKey, frappeRole],
      );
    }

    await tx.query("UPDATE invitations SET accepted_at = now() WHERE id = $1", [inv.id]);

    // Avec ce que ces rôles impliquent (13/10/2026) : un co-dirigeant invité
    // recevait « Accounts Manager » SEUL, et ne pouvait créer ni client ni
    // mouvement de stock — voir `lib/tenancy/roles-frappe.ts`.
    const frappeRoles = rolesFrappeDe(Object.values(appRoles), inv.role);

    // Société du tenant rejoint, pour le cloisonnement du nouveau compte.
    const company = await tx.query<{ frappe_company: string | null }>(
      "SELECT frappe_company FROM tenants WHERE id = $1",
      [tenantId],
    );
    const companyName = company.rows[0]?.frappe_company;

    await enqueueSync(tx, {
      tenantId,
      userId,
      operation: "create_user",
      payload: {
        email: inv.email,
        fullName: params.fullName.trim(),
        roles: frappeRoles,
        password: params.password,
        // Cloisonnement sur la société du tenant rejoint. Absente si le
        // provisionnement du Dirigeant n'a pas encore abouti : la permission
        // sera alors posée par une mise à jour de rôles ultérieure.
        companyName: companyName ?? undefined,
      },
    });

    return { tenantId, userId, plan, appRoles, frappeSynced: false };
  });

  // ── Facturer le siège qui vient d'être occupé ──────────────────────────────
  //
  // HORS de la transaction, et volontairement : un appel réseau à Stripe garderait
  // sinon une transaction PostgreSQL ouverte pendant tout son aller-retour, et
  // un incident chez Stripe la ferait annuler — donc annulerait l'adhésion d'un
  // collaborateur parfaitement légitime.
  //
  // Sans cette étape, la quantité restait celle de la souscription initiale : un
  // client entré seul puis rejoint par six collaborateurs payait UN siège, pour
  // toujours.
  const abonnement = await withTenant(resultat.tenantId, async (tx) => {
    const { rows } = await tx.query<{ stripe_subscription_id: string | null }>(
      "SELECT stripe_subscription_id FROM tenants WHERE id = $1",
      [resultat.tenantId],
    );
    return rows[0]?.stripe_subscription_id ?? null;
  });

  await syncSubscriptionSeats({
    subscriptionId: abonnement,
    seats: await activeSeats(resultat.tenantId),
  });

  return resultat;
}

/**
 * Résout le tenant d'un jeton d'invitation.
 *
 * `invitations` étant sous RLS, aucune lecture n'est possible sans tenant — et
 * l'invité n'en a pas encore. Cette fonction est le pendant de `user_directory`
 * pour le parcours d'invitation : elle balaie les tenants existants jusqu'à
 * trouver le porteur du jeton.
 *
 * Le jeton fait 256 bits : le deviner est hors de portée, et le connaître est la
 * preuve d'appartenance attendue.
 *//**
 * Pays et devises réellement pris en charge — c'est-à-dire ceux pour lesquels un
 * plan comptable ET des barèmes de TVA existent (`frappe-writer.ts`).
 *
 * Liste FERMÉE, et non « valeur nettoyée » : un pays inconnu ne casse rien de
 * visible, il livre une comptabilité fausse. En ajouter un suppose d'ajouter
 * d'abord son plan comptable et ses taux.
 */
const PAYS_SUPPORTES = new Map<string, string>([["france", "France"]]);
const DEVISES_SUPPORTEES = new Map<string, string>([["eur", "EUR"]]);

function paysConnu(brut: string | undefined): string | null {
  return PAYS_SUPPORTES.get((brut ?? "").trim().toLowerCase()) ?? null;
}

function deviseConnue(brut: string | undefined): string | null {
  return DEVISES_SUPPORTEES.get((brut ?? "").trim().toLowerCase()) ?? null;
}


async function tenantIdForToken(token: string): Promise<string | null> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ tenant_id: string }>(
      "SELECT tenant_id FROM invitation_lookup WHERE token = $1",
      [token],
    ),
  );
  return rows[0]?.tenant_id ?? null;
}
