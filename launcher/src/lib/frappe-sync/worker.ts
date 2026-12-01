import {
  claimBatch,
  markDone,
  markFailure,
  pendingAlerts,
  releaseWithoutPenalty,
  requeueStale,
  type QueueItem,
  type ProvisionTenantPayload,
  type CreateUserPayload,
  type UpdateRolesPayload,
  type AutopilotRunPayload,
  type DeactivateUserPayload,
  type InstallSiteAppsPayload,
} from "./queue";
import {
  setFrappeUserEnabled,
  grantCompanyPermission,
  upsertFrappeCompany,
  ensureErpInvariants,
  ensureHrInvariants,
  deriveAbbr,
  FrappeWriteError,
  isServiceWriteConfigured,
  serviceWriteConfigHint,
  setFrappeUserRoles,
  upsertFrappeUser,
  applyAiSettings,
} from "./frappe-writer";
import { ensureCrmFields } from "./champs-crm";
import { pruneRateLimits } from "@/lib/rate-limit";
import type { FrappeUserSpec } from "./frappe-writer";
import { cancelExpiredUnpaid } from "@/lib/billing/dunning";
import { appsForPlan, planIncludesErpnext } from "@/lib/tenancy/site-apps";
import { modulesBloquesPour } from "@/config/frappe-modules";
import { withWorker } from "@/lib/db/tenant";
import { isPlanId, type PlanId } from "@/config/plans";
import {
  ensureTenantSite,
  resolveTenantTarget,
  TenantTargetError,
  type FrappeTarget,
} from "@/lib/tenancy/frappe-target";
import {
  installSiteApps,
  SiteProvisionError,
} from "@/lib/tenancy/site-provisioner-client";

/**
 * Worker de synchronisation Frappe.
 *
 * Déclenché par `POST /api/internal/frappe-sync`, appelé périodiquement (cron ou
 * boucle externe). Volontairement sans démon interne : un `setInterval` dans un
 * process Next.js se duplique à chaque instance et disparaît sans trace au
 * redéploiement — impossible à surveiller.
 */

export interface SyncRunReport {
  claimed: number;
  succeeded: number;
  failed: number;
  exhausted: number;
  requeuedStale: number;
  alerts: number;
  /** Échecs d'authentification : la file est préservée, la clé est à corriger. */
  authFailures?: number;
  skipped?: string;
}

/**
 * Vers quel site, avec quelle clé, cette opération écrit-elle ?
 *
 * ── Le point à ne pas manquer ───────────────────────────────────────────────
 *
 * Cette résolution est ce qui fait qu'une opération de la file atterrit dans la
 * base du BON client. Avant le multi-site, le worker écrivait avec une clé
 * globale lue au chargement du module : toutes les entreprises partageaient la
 * même destination. Ici, la destination est dérivée du `tenant_id` de la ligne
 * de file — la même donnée qui pose déjà le contexte RLS pour ses lectures.
 *
 * `provision_tenant` passe par `ensureTenantSite` : la société, le compte et le
 * cloisonnement n'ont nulle part où aller tant que le site n'existe pas. Créer
 * le site à la volée évite de faire dépendre deux lignes de file l'une de
 * l'autre, ce qui aurait demandé un ordonnanceur.
 */
/**
 * Forfait d'un tenant, lu au moment du traitement.
 *
 * Volontairement relu ici plutôt que transporté dans le payload : entre
 * l'enfilement et l'exécution, le client a pu changer de forfait. Un payload
 * figé provisionnerait selon un forfait périmé.
 */
async function planOfTenant(tenantId: string): Promise<PlanId> {
  const plan = await withWorker(tenantId, async (tx) => {
    const { rows } = await tx.query<{ plan: string }>(
      "SELECT plan FROM tenants WHERE id = $1",
      [tenantId],
    );
    return rows[0]?.plan ?? "en_attente";
  });
  return isPlanId(plan) ? plan : "en_attente";
}

async function targetFor(item: QueueItem): Promise<FrappeTarget> {
  // `provision_site` AUSSI, et pas seulement `provision_tenant` : c'est
  // l'opération qui CRÉE le site. La faire passer par `resolveTenantTarget`, qui
  // exige désormais un site, la ferait échouer sur son propre pré-requis — le
  // site ne naîtrait jamais, et plus aucune inscription n'aboutirait.
  if (item.operation === "provision_site" || item.operation === "provision_tenant") {
    return ensureTenantSite(item.tenantId);
  }
  return resolveTenantTarget(item.tenantId);
}

async function apply(item: QueueItem, target: FrappeTarget): Promise<void> {
  switch (item.operation) {
    case "provision_site": {
      // `targetFor` n'a rien créé pour cette opération ; c'est ici que le site
      // naît. Idempotent : un site complet est laissé tel quel, sinon son compte
      // de service est régénéré.
      const resolved = await ensureTenantSite(item.tenantId);
      console.info(
        `[frappe-sync] site ${resolved.site} prêt pour le tenant ${item.tenantId}.`,
      );
      return;
    }
    case "provision_tenant": {
      const p = item.payload as ProvisionTenantPayload;

      // ── L'ORDRE EST CONTRAIGNANT ──────────────────────────────────────────
      //
      // 1. la société, car la permission de cloisonnement la référence ;
      // 2. l'utilisateur, car la permission le référence aussi ;
      // 3. la permission, qui isole enfin ses données de celles des autres tenants.
      //
      // Chaque étape est idempotente : un rejeu complet après échec partiel
      // reprend là où il faut sans rien dupliquer.
      // ── La société ERPNext n'a de sens QUE si ERPNext est installé ────────
      //
      // Le doctype `Company` appartient à ERPNext. Sur un site Freemium, qui
      // n'a que le CRM, la créer échouerait — et n'aurait de toute façon aucun
      // usage : le CRM ne s'en sert pas, et le cloisonnement vient du site.
      //
      // Elle sera créée au passage à un forfait qui ouvre l'ERP.
      const withErpnext = planIncludesErpnext(await planOfTenant(item.tenantId));

      if (withErpnext) {
        await upsertFrappeCompany(target, {
          companyName: p.company.name,
          abbr: p.company.abbr,
          country: p.company.country,
          currency: p.company.currency,
          domain: p.company.domain,
        });

        // HORS du `if` d'existence de la société, volontairement : les tenants
        // créés avant ces règles ont une société sans modèle de TVA et avec les
        // comptes auto-mappés. C'est ce rejeu qui les rattrape.
        await ensureErpInvariants(target, {
          companyName: p.company.name,
          country: p.company.country,
        });
        // Le RH aussi, quand le forfait l'installe : calendrier de fériés et
        // comptes de frais, sans lesquels ni congé ni note ne passent.
        if (appsForPlan(await planOfTenant(item.tenantId)).includes("hrms")) {
          await ensureHrInvariants(target, { companyName: p.company.name, country: p.company.country });
        }
      } else {
        console.info(
          `[frappe-sync] tenant ${item.tenantId} sans ERPNext : société ERP non créée.`,
        );
      }

      await upsertAvecRepli(
        target,
        {
          email: p.manager.email,
          firstName: p.manager.fullName,
          roles: p.manager.roles,
          password: p.manager.password,
          // Barre latérale réduite au forfait dès le premier écran.
          blockedModules: modulesBloquesPour(await planOfTenant(item.tenantId)),
        },
        `tenant ${item.tenantId} (Dirigeant)`,
      );

      // Sur un site dédié, la base est déjà cloisonnée ; cette permission
      // pré-remplit la société dans ERPNext. Sur le site partagé d'héritage,
      // elle reste le seul cloisonnement — la RLS PostgreSQL ne protège pas
      // MariaDB.
      //
      // Sans ERPNext, la permission référencerait une société inexistante :
      // Frappe la refuserait (`Could not find For Value`).
      if (withErpnext) {
        await grantCompanyPermission(target, p.manager.email, p.company.name);
      }

      // ── Les champs que NØDE OS ajoute aux pistes (12/10/2026) ─────────────
      //
      // Couleur et adresse : posés dès la naissance de l'espace, pour que sa
      // première liste de pistes les ait. Un échec ici ne doit PAS faire
      // échouer le provisionnement — l'espace est utilisable sans eux, et
      // `/api/crm/champs` les reposera à la première ouverture du CRM.
      try {
        await ensureCrmFields(target);
      } catch (err) {
        console.error(`[frappe-sync] tenant ${item.tenantId} — champs maison du CRM non posés (repris à l'ouverture du CRM).`, err);
      }
      return;
    }
    case "create_user": {
      const p = item.payload as CreateUserPayload;
      await upsertAvecRepli(
        target,
        {
          email: p.email,
          firstName: p.fullName,
          roles: p.roles,
          password: p.password,
          blockedModules: modulesBloquesPour(await planOfTenant(item.tenantId)),
        },
        `tenant ${item.tenantId} (invitation)`,
      );

      // Cloisonnement, dans la même opération pour garantir qu'il suive la
      // création du compte. Un collaborateur invité doit être restreint à la
      // société de son tenant au même titre que le Dirigeant.
      //
      // Sauté sans ERPNext : la société n'existe pas sur ce site.
      if (p.companyName && planIncludesErpnext(await planOfTenant(item.tenantId))) {
        await grantCompanyPermission(target, p.email, p.companyName);
      }
      return;
    }
    case "install_site_apps": {
      const p = item.payload as unknown as InstallSiteAppsPayload;

      // ⚠️  `site` NUL signifie « site Frappe par défaut », c'est-à-dire le site
      //     PARTAGÉ. Y installer ERPNext le poserait pour tout le monde, à la
      //     demande d'un seul client. On refuse, sans rejeu : c'est un défaut de
      //     provisionnement en amont, qu'un rejeu ne corrigera pas.
      if (!target.site) {
        throw new TenantTargetError(
          `Tenant ${item.tenantId} sans site dédié : installation refusée pour ne pas ` +
            `modifier le site partagé.`,
          false,
        );
      }

      const { installed } = await installSiteApps({
        site: target.site,
        apps: p.apps,
        country: p.country,
      });

      console.info(
        `[frappe-sync] tenant ${item.tenantId} — logiciels installés : ` +
          `[${installed.join(", ")}] (demandés : [${p.apps.join(", ")}]).`,
      );

      // ── La société ERPNext, sans quoi l'ERP reste inutilisable ──────────────
      //
      // `provision_tenant` ne crée la Company que si le forfait d'alors
      // comprenait ERPNext — donc jamais pour un Freemium. Installer `erpnext`
      // ici pose le SCHÉMA comptable mais laisse le site sans entité : le
      // client ouvrirait une comptabilité qui refuse la moindre écriture faute
      // de société. C'est le pendant exact de la condition posée plus haut.
      //
      // Relu en base plutôt que porté par le payload : le nom de l'entreprise
      // a pu changer entre l'achat et le traitement.
      if (p.apps.includes("erpnext")) {
        const info = await withWorker(item.tenantId, async (tx) => {
          const { rows } = await tx.query<{
            name: string | null;
            company_abbr: string | null;
            country: string | null;
            currency: string | null;
            industry: string | null;
            frappe_company: string | null;
          }>(
            // La raison sociale est dans `name` — il n'y a PAS de colonne
            // `company_name` sur `tenants`. TypeScript ne vérifie pas le SQL :
            // seule l'exécution révèle l'erreur, d'où le test de bout en bout.
            `SELECT name, company_abbr, country, currency, industry, frappe_company
               FROM tenants WHERE id = $1`,
            [item.tenantId],
          );
          return rows[0] ?? null;
        });

        if (info?.name && !info.frappe_company) {
          await upsertFrappeCompany(target, {
            companyName: info.name,
            // `company_abbr` peut être nulle sur un tenant créé avant que la
            // colonne existe : on la redérive plutôt que d'échouer. C'est la
            // même fonction que celle utilisée à l'inscription, donc la même
            // abréviation qu'aurait eue ce client s'il avait payé d'emblée.
            abbr: info.company_abbr ?? deriveAbbr(info.name),
            country: info.country ?? "France",
            currency: info.currency ?? "EUR",
            domain: info.industry ?? undefined,
          });

          // Écrit APRÈS la création réussie : `frappe_company` renseigné est ce
          // que le reste de l'application interroge pour savoir si l'ERP est
          // exploitable. L'écrire avant ferait mentir cet indicateur en cas
          // d'échec, et le rejeu sauterait alors la création.
          await withWorker(item.tenantId, (tx) =>
            tx.query(
              "UPDATE tenants SET frappe_company = $2, updated_at = now() WHERE id = $1",
              [item.tenantId, info.name],
            ),
          );

          console.info(
            `[frappe-sync] tenant ${item.tenantId} — société ERPNext « ${info.name} » créée.`,
          );
        }

        // ── Les invariants comptables, société neuve ou ancienne ──────────────
        //
        // ⚠️  HORS du `if` ci-dessus. Le site de production avait sa société
        //     depuis août, donc `frappe_company` renseigné : la version
        //     précédente ne repassait jamais par ici, et ses comptes par défaut
        //     auto-mappés comme l'absence de TVA ne se réparaient jamais.
        //     Rejouer `install_site_apps` est désormais LE geste de réparation.
        const societe = info?.frappe_company || info?.name;
        if (societe) {
          await ensureErpInvariants(target, { companyName: societe, country: info?.country ?? "France" });
          if (p.apps.includes("hrms")) {
            await ensureHrInvariants(target, { companyName: societe, country: info?.country ?? "France" });
          }

          // ── La société par défaut de CHAQUE compte, pas seulement du Dirigeant ──
          //
          // ⚠️  Nos écrans n'envoient pas `company` : c'est la `User Permission`
          //     `is_default` du compte qui la pré-remplit côté serveur. Elle est
          //     posée par `provision_tenant` (au Dirigeant, si ERPNext est là) et
          //     par `create_user` (si le forfait comprend déjà ERPNext). Un espace
          //     né en Freemium n'a ni l'un ni l'autre : quand son forfait monte, la
          //     société naît ici et PERSONNE ne revenait poser la permission.
          //
          //     Mesuré le 16/09/2026 sur test1 (Freemium → Pro Business) : société
          //     créée, comptes justes, et « Veuillez spécifier la Société » à la
          //     première ligne de devis, pour tous les comptes de l'espace.
          //
          //     Un compte refusé (pas encore créé côté Frappe : sa ligne
          //     `create_user` attend derrière celle-ci) ne bloque pas les autres —
          //     elle lui posera la permission elle-même.
          const comptes = await withWorker(item.tenantId, async (tx) => {
            const { rows } = await tx.query<{ email: string }>(
              "SELECT email FROM users WHERE tenant_id = $1 AND deactivated_at IS NULL",
              [item.tenantId],
            );
            return rows.map((r) => r.email);
          });
          let poses = 0;
          for (const email of comptes) {
            try {
              await grantCompanyPermission(target, email, societe);
              poses += 1;
            } catch (e) {
              console.warn(
                `[frappe-sync] « ${societe} » — société par défaut non posée pour ${email} : ${
                  e instanceof Error ? e.message : String(e)
                }`,
              );
            }
          }
          console.info(
            `[frappe-sync] « ${societe} » — société par défaut vérifiée pour ${poses}/${comptes.length} compte(s).`,
          );
        }
      }
      return;
    }
    case "update_app_roles": {
      const p = item.payload as UpdateRolesPayload;
      // Le forfait est RELU ici, pas transporté par le payload : entre
      // l'enfilement et le traitement, il a pu changer.
      await setFrappeUserRoles(
        target,
        p.email,
        p.roles,
        modulesBloquesPour(await planOfTenant(item.tenantId)),
      );
      return;
    }
    case "import_fiches": {
      // ── Les fiches sont RELUES en base, jamais transportées ──────────────
      //
      // Elles contiennent des données personnelles de tiers — les clients du
      // visiteur. Les recopier dans le payload de la file les dupliquerait dans
      // une table de travail, et un rejeu ferait resurgir un brouillon que le
      // client a peut-être révoqué depuis.
      //
      // `reclamerPourImport` pose `importe_le` dans la MÊME requête : une
      // opération rejouée ne trouve plus rien et ne double pas les fiches.
      const { reclamerPourImport } = await import("@/lib/onboarding/brouillon");
      const { importer } = await import("@/lib/onboarding/import");

      const fiches = await reclamerPourImport(item.tenantId);
      if (fiches.length === 0) {
        console.info(
          `[frappe-sync] import_fiches tenant=${item.tenantId} : rien à importer.`,
        );
        return;
      }

      const bilan = await importer(target, fiches);
      console.info(
        `[frappe-sync] import_fiches tenant=${item.tenantId} : ` +
          `${bilan.crees} créée(s), ${bilan.echecs.length} refusée(s).`,
      );
      // Les refus ne font PAS échouer l'opération : une fiche en doublon est un
      // cas normal, et rejouer l'ensemble ne la ferait pas passer davantage.
      return;
    }

    case "apply_ai_settings": {
      // Le réglage est RELU en base, pas transporté par le payload : entre
      // l'enfilement et le traitement, le client a pu changer d'avis.
      const shared = await withWorker(item.tenantId, async (tx) => {
        const { rows } = await tx.query<{ ai_conversations_shared: boolean }>(
          "SELECT ai_conversations_shared FROM tenants WHERE id = $1",
          [item.tenantId],
        );
        return rows[0]?.ai_conversations_shared ?? true;
      });
      await applyAiSettings(target, { conversationsShared: shared });
      console.info(
        `[frappe-sync] tenant ${item.tenantId} — conversations IA ` +
          `${shared ? "partagées avec l'équipe" : "privées"}.`,
      );
      return;
    }
    case "autopilot_run": {
      // ⚠️  L'EXÉCUTION NE PASSE PAS PAR `target`. Toutes les autres opérations
      //     de cette file écrivent avec le compte de service, qui est System
      //     Manager. Une automatisation, elle, doit agir avec les droits EXACTS
      //     de son créateur : le moteur récupère sa clé d'API et compose ses
      //     propres en-têtes. Lui passer `target` ici serait rouvrir la porte
      //     que tout le module referme.
      const { executerOccurrence } = await import("@/lib/autopilot/moteur");
      await executerOccurrence(item.tenantId, item.payload as AutopilotRunPayload);
      return;
    }
    case "deactivate_user": {
      const p = item.payload as DeactivateUserPayload;
      // `actif` absent = désactiver : c'est le seul sens qui existait avant, et
      // une charge déjà en file au moment du déploiement doit garder le sien.
      await setFrappeUserEnabled(target, p.email, p.actif === true);
      return;
    }
  }
}

export async function runSyncOnce(batchSize = 10): Promise<SyncRunReport> {
  const report: SyncRunReport = {
    claimed: 0,
    succeeded: 0,
    failed: 0,
    exhausted: 0,
    requeuedStale: 0,
    alerts: 0,
  };

  if (!isServiceWriteConfigured()) {
    // On ne réserve RIEN dans ce cas : réserver puis échouer brûlerait les
    // tentatives de chaque ligne alors que le problème est une configuration
    // absente, pas une panne. La file attend, intacte.
    report.skipped = serviceWriteConfigHint();
    console.warn(`[frappe-sync] ${report.skipped}`);
    return report;
  }

  report.requeuedStale = await requeueStale();

  const batch = await claimBatch(batchSize);
  report.claimed = batch.length;

  for (const item of batch) {
    try {
      const target = await targetFor(item);
      await apply(item, target);
      await markDone(item);
      report.succeeded++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = err instanceof FrappeWriteError ? err.status : 0;

      // ── Cas particulier : échec d'AUTHENTIFICATION (401/403) ────────────────
      //
      // Une clé d'API invalide ou dépourvue des droits est un défaut de
      // CONFIGURATION, pas de donnée. Compter ces échecs comme des tentatives
      // épuiserait toute la file en un seul passage : chaque compte en attente
      // basculerait en `failed` et demanderait une reprise manuelle, alors que
      // corriger la clé suffirait.
      //
      // On remet donc la ligne en attente SANS incrémenter le compteur, et on
      // alerte — c'est le même raisonnement que pour la clé absente.
      if (status === 401 || status === 403) {
        report.authFailures = (report.authFailures ?? 0) + 1;
        await releaseWithoutPenalty(item, message);
        console.error(
          `[ALERTE frappe-sync] Clé d'API refusée par Frappe (HTTP ${status}). ` +
            `La file est PRÉSERVÉE (aucune tentative consommée) ; corriger ` +
            `FRAPPE_API_KEY/FRAPPE_API_SECRET et leurs droits. — ${message}`,
        );
        continue;
      }

      // Chaque famille d'erreur porte son propre verdict de rejeu. Le défaut est
      // « rejouable » : une erreur inattendue est plus souvent un incident
      // passager qu'un défaut de donnée, et l'abandon reste plafonné par
      // `max_attempts`.
      const retryable =
        err instanceof FrappeWriteError ||
        err instanceof SiteProvisionError ||
        err instanceof TenantTargetError
          ? err.retryable
          : true;

      const { exhausted } = await markFailure(item, message, retryable);
      report.failed++;
      if (exhausted) report.exhausted++;

      console.error(
        `[frappe-sync] ${item.operation} tenant=${item.tenantId} ` +
          `tentative=${item.attempts + 1}/${item.maxAttempts} ` +
          `${exhausted ? "ABANDON" : "sera réessayé"} — ${message}`,
      );
    }
  }

  // Alerte sur les abandons définitifs. `console.error` est le canal minimal :
  // il part dans les logs Docker, où un collecteur peut le capter. Le branchement
  // sur une alerte réelle (e-mail, webhook) relève de la phase 3 monitoring.
  const alerts = await pendingAlerts();
  report.alerts = alerts.length;
  for (const alert of alerts) {
    console.error(
      `[ALERTE frappe-sync] Abandon définitif après ${alert.attempts} tentatives — ` +
        `tenant=${alert.tenantId} operation=${alert.operation} id=${alert.id} — ` +
        `${alert.lastError ?? "sans détail"}`,
    );
  }

  // Entretien opportuniste : la table de rate limit croît sinon indéfiniment.
  try {
    await pruneRateLimits();
  } catch (err) {
    console.error("[frappe-sync] purge des compteurs de rate limit échouée", err);
  }

  // ── Impayés au-delà du délai de grâce ──────────────────────────────────────
  //
  // Greffé sur ce worker plutôt que sur un ordonnanceur dédié : il est déjà
  // appelé périodiquement et déjà surveillé. Un second mécanisme de tâches
  // planifiées serait un second endroit où une panne passe inaperçue.
  //
  // Isolé dans son propre `try` : un incident Stripe ne doit pas empêcher la
  // synchronisation Frappe, qui n'a rien à voir.
  try {
    const dunning = await cancelExpiredUnpaid();
    if (dunning.annules > 0 || dunning.echecs > 0) {
      console.warn(
        `[frappe-sync] impayés : ${dunning.annules} abonnement(s) annulé(s), ` +
          `${dunning.echecs} échec(s) sur ${dunning.examines} examiné(s).`,
      );
    }
  } catch (err) {
    console.error("[frappe-sync] traitement des impayés échoué", err);
  }

  return report;
}


// ─────────────────────────────────────────────────────────────────────────────
// Le mot de passe refusé par Frappe ne doit plus bloquer un espace
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Frappe a-t-il refusé le MOT DE PASSE (politique de complexité) ?
 *
 * Il répond 417 `ValidationError`, avec un texte qui parle du mot de passe
 * (« This is similar to a commonly used password », ou sa traduction).
 */
function refusDeMotDePasse(err: unknown): boolean {
  return (
    err instanceof FrappeWriteError &&
    err.status === 417 &&
    /password|mot de passe/i.test(err.message)
  );
}

/**
 * Crée ou met à jour le compte ; si Frappe refuse le mot de passe, le crée SANS.
 *
 * ── Le défaut que ce repli ferme (24/09/2026) ──────────────────────────────
 *
 * Un client s'inscrit, choisit un mot de passe que NOTRE règle accepte (huit
 * caractères, une majuscule, un chiffre) mais que Frappe juge « similaire à un
 * mot de passe courant » (score zxcvbn < 2). Le refus tombait APRÈS l'écran
 * « espace créé » : l'opération passait en échec définitif (un 4xx ne se
 * rejoue pas), le compte n'existait pas sur son site, et le client restait à la
 * porte — 401 par mot de passe, 404 par Google — avec « Provisionnement
 * inachevé » dans l'espace d'exploitation. Rien ne le lui disait.
 *
 * L'inscription interroge désormais Frappe AVANT de créer quoi que ce soit
 * (`api/auth/register`). Ce repli couvre ce qui passerait quand même : la
 * personne entre par Google ou Microsoft, ou pose un mot de passe par « mot de
 * passe oublié ». Un compte sans mot de passe vaut infiniment mieux qu'un
 * espace inaccessible.
 */
async function upsertAvecRepli(
  target: Parameters<typeof upsertFrappeUser>[0],
  spec: FrappeUserSpec,
  contexte: string,
): Promise<void> {
  try {
    await upsertFrappeUser(target, spec);
  } catch (err) {
    if (!spec.password || !refusDeMotDePasse(err)) throw err;
    console.error(
      `[frappe-sync] ${contexte} : mot de passe refusé par la politique de Frappe — compte créé SANS mot de passe (connexion Google/Microsoft ou « mot de passe oublié »).`,
    );
    await upsertFrappeUser(target, { ...spec, password: undefined });
  }
}

