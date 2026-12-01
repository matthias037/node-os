import { NextResponse } from "next/server";
import { appPool, isDatabaseConfigured } from "@/lib/db/pool";
import { withoutTenant } from "@/lib/db/tenant";
import { queueStats } from "@/lib/frappe-sync/queue";
import { isServiceWriteConfigured } from "@/lib/frappe-sync/frappe-writer";
import { isFrappeServerConfigured } from "@/lib/frappe-server";
import { stripeEnvironmentProblem } from "@/lib/billing/stripe";
import { defaultSite } from "@/lib/tenancy/frappe-target";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { diagnosticMail } from "@/lib/mail/mailer";

/**
 * GET /api/health — état réel des dépendances.
 *
 * ── Pourquoi cette route existe ──────────────────────────────────────────────
 *
 * Le healthcheck du Dockerfile interrogeait `/api/credits`, qui renvoyait une
 * constante en dur : le conteneur était donc signalé `healthy` quoi qu'il arrive.
 * C'est exactement ce qui s'est produit pendant l'audit — 100 % des synchros
 * Frappe échouaient et le conteneur était `healthy` depuis 7 minutes.
 *
 * Un healthcheck qui ne peut pas échouer ne sert à rien. Celui-ci teste ce dont
 * le service dépend réellement.
 *
 * `degraded` (200) et `unhealthy` (503) sont distingués : une file de retry qui
 * accumule des échecs mérite une alerte, pas un redémarrage en boucle du
 * conteneur.
 */
/**
 * Site d'un tenant quelconque, pour donner une cible à la sonde Frappe.
 *
 * `withoutTenant` : lecture transverse, hors RLS — la sonde n'a par nature
 * aucun tenant courant. Elle ne rend qu'un nom de site, aucune donnée métier.
 */
async function anyTenantSite(): Promise<string | null> {
  try {
    const { rows } = await withoutTenant((tx) =>
      tx.query<{ frappe_site: string }>(
        "SELECT frappe_site FROM site_lookup LIMIT 1",
      ),
    );
    return rows[0]?.frappe_site ?? null;
  } catch {
    return null;
  }
}

export async function GET() {
  const checks: Record<string, { ok: boolean; detail?: string }> = {};

  // ── PostgreSQL : un vrai aller-retour, pas seulement la présence du DSN ────
  if (!isDatabaseConfigured()) {
    checks.database = { ok: false, detail: "DATABASE_URL absent" };
  } else {
    try {
      const started = Date.now();
      await appPool().query("SELECT 1");
      checks.database = { ok: true, detail: `${Date.now() - started} ms` };
    } catch (err) {
      checks.database = {
        ok: false,
        detail: err instanceof Error ? err.message : "échec de connexion",
      };
    }
  }

  // ── Frappe : joignable ? ───────────────────────────────────────────────────
  if (!isFrappeServerConfigured()) {
    checks.frappe = { ok: false, detail: "FRAPPE_INTERNAL_URL absent" };
  } else {
    try {
      const base = frappeBaseUrl();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4_000);

      // ── Quel site sonder ? ──────────────────────────────────────────────
      //
      // En multi-site, Frappe résout le site par requête ; un ping anonyme vise
      // l'hôte du conteneur, qui n'est pas un site, et répond 404 en permanence.
      //
      // On prend donc le site par défaut s'il existe, SINON celui d'un tenant
      // réel. `FRAPPE_DEFAULT_SITE` ne sert qu'aux tenants d'héritage : sur une
      // instance moderne il est vide, et s'en tenir à lui condamnait la sonde.
      const defaut = defaultSite();
      const site = defaut ?? (await anyTenantSite());

      const res = await fetch(`${base}/api/method/ping`, {
        cache: "no-store",
        signal: controller.signal,
        headers: site ? { "X-Frappe-Site-Name": site } : undefined,
      });
      clearTimeout(timer);

      if (!site) {
        // ── Aucun site à sonder : instance NEUVE, et c'est normal ────────────
        //
        // Zéro tenant, pas de site par défaut. Un 404 signifie alors « Frappe
        // répond mais ne connaît pas cet hôte » — ce qui PROUVE qu'il est
        // vivant. Le compter comme une panne faisait hurler l'alerte dès le
        // premier démarrage sur un VPS fraîchement déployé, avant même le
        // premier client. Une alerte qui crie à tort est une alerte qu'on
        // apprend à ignorer, et c'est ainsi qu'on rate la vraie.
        checks.frappe = {
          ok: true,
          detail: `joignable (HTTP ${res.status}) — aucun site à sonder, instance sans client`,
        };
      } else if (res.ok) {
        checks.frappe = { ok: true, detail: `HTTP ${res.status}` };
      } else if (res.status === 404) {
        // ── Un 404 PROUVE que Frappe est vivant ─────────────────────────────
        //
        // Il a reçu la requête, résolu le nom de site, et l'a rejeté. Le service
        // répond donc, et tous les clients à site dédié sont servis normalement.
        // Le compter comme une panne mettait le conteneur en `unhealthy` et
        // déclenchait « service hors service » alors que rien ne l'était.
        //
        // Mais ce n'est pas rien pour autant : le site par défaut sert /admin, la
        // connexion depuis le domaine racine, et les tenants sans site dédié. On
        // le signale donc à part — dégradé, jamais critique.
        checks.frappe = {
          ok: true,
          detail: `joignable (HTTP 404) — mais le site « ${site} » lui est inconnu`,
        };
        checks.frappeDefaultSite = {
          ok: false,
          detail: defaut
            ? `FRAPPE_DEFAULT_SITE = « ${site} » : site inconnu de Frappe ` +
              `(supprimé ou renommé). /admin, la connexion depuis le domaine ` +
              `racine et les tenants sans site dédié sont hors service.`
            : `Le site « ${site} » est enregistré en base mais absent de ` +
              `Frappe : ce client est hors service.`,
        };
      } else {
        checks.frappe = { ok: false, detail: `HTTP ${res.status}` };
      }
    } catch (err) {
      checks.frappe = {
        ok: false,
        detail: err instanceof Error ? err.message : "injoignable",
      };
    }
  }

  // ── Provisionnement : la clé de service est-elle en place ? ────────────────
  checks.frappeProvisioning = {
    ok: isServiceWriteConfigured(),
    detail: isServiceWriteConfigured()
      ? "clé de service configurée"
      : "FRAPPE_API_KEY/SECRET absents — les comptes s'accumulent dans la file",
  };

  // ── Envoi d'e-mails de la plateforme ──────────────────────────────────────
  //
  // NON critique : sans transport, l'application reste utilisable et l'écran
  // Équipe propose le lien d'invitation à transmettre soi-même. Le bilan le
  // signale quand même, parce qu'une configuration incohérente (expéditeur
  // différent de la boîte authentifiée) ne se manifeste autrement qu'au premier
  // envoi perdu.
  checks.mail = diagnosticMail();

  // ── Environnement Stripe : pas de clé de test active en production ─────────
  const stripeProblem = stripeEnvironmentProblem();
  checks.stripeEnvironment = {
    ok: stripeProblem === null,
    detail: stripeProblem ?? "cohérent",
  };

  // ── File de synchro : les abandons définitifs sont l'indicateur à surveiller
  let queue: Record<string, number> | null = null;
  if (checks.database.ok) {
    try {
      queue = await queueStats();
      checks.frappeSyncQueue = {
        ok: queue.failed === 0,
        detail:
          queue.failed > 0
            ? `${queue.failed} opération(s) abandonnée(s) — intervention requise`
            : `${queue.pending} en attente`,
      };
    } catch (err) {
      checks.frappeSyncQueue = {
        ok: false,
        detail: err instanceof Error ? err.message : "illisible",
      };
    }
  }

  // Seules les dépendances vitales rendent le service `unhealthy`. Le reste
  // dégrade sans justifier un redémarrage.
  const critical = ["database", "frappe"];
  const unhealthy = critical.some((key) => checks[key] && !checks[key].ok);
  const degraded = Object.values(checks).some((c) => !c.ok);

  const status = unhealthy ? "unhealthy" : degraded ? "degraded" : "ok";

  return NextResponse.json(
    { status, checks, queue, at: new Date().toISOString() },
    {
      status: unhealthy ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
