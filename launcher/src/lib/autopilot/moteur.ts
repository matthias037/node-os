import "server-only";

import { withTenant, withWorker } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { enqueueSyncStandalone } from "@/lib/frappe-sync/queue";
import { analyserCron, prochaineOccurrence } from "@/lib/autopilot/recurrence";
import { actionParCle } from "@/lib/autopilot/actions";
import { enTetesDuCreateur } from "@/lib/autopilot/identite";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { debitCredits, InsufficientCreditsError } from "@/lib/credits/credits-service";
import { planAllows, type PlanId } from "@/config/plans";
import {
  CreditsEpuisesError,
  EchecFactureError,
  type ContexteExecution,
} from "@/lib/autopilot/registre";

/**
 * Le moteur : ce qui pose les occurrences, et ce qui les exécute.
 *
 * ── Deux moitiés, deux rôles de base, et ce n'est pas un choix ─────────────
 *
 * ⚠️  LA MATÉRIALISATION appartient à la route interne, sous le rôle applicatif.
 *     `GRANT SELECT, UPDATE ON frappe_sync_queue TO nodeos_worker` — le worker
 *     n'a PAS le droit d'insérer. Une conception qui le ferait replanifier à la
 *     fin de chaque exécution échouerait en « permission denied », et seulement
 *     une fois déployée.
 *
 * ⚠️  L'EXÉCUTION appartient au worker, qui n'a que le SELECT sur les tâches et
 *     les clés. Il exécute et rend compte ; il ne planifie jamais.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Matérialisation — sous le rôle applicatif
// ═══════════════════════════════════════════════════════════════════════════

export interface BilanMaterialisation {
  examinees: number;
  posees: number;
  erreurs: number;
}

/**
 * Pose une ligne de file pour chaque occurrence due.
 *
 * ── Pourquoi on lit les tenants par le rôle d'administration ───────────────
 *
 * La passe est globale : elle doit voir les planifications de tous les clients.
 * `nodeos_admin` porte BYPASSRLS mais SELECT SEUL — il liste, il n'écrit rien.
 * Chaque écriture se fait ensuite sous le contexte du client concerné.
 */
export async function materialiser(): Promise<BilanMaterialisation> {
  const dues = await withAdminRead(async (tx) => {
    const { rows } = await tx.query<{
      tache_id: string;
      tenant_id: string;
      prochaine_execution: Date;
    }>(
      `SELECT p.tache_id, p.tenant_id, p.prochaine_execution
         FROM autopilot_planifications p
         JOIN autopilot_taches t ON t.id = p.tache_id
        WHERE t.statut = 'actif'
          AND p.prochaine_execution IS NOT NULL
          AND p.prochaine_execution <= now()
        ORDER BY p.prochaine_execution
        LIMIT 200`,
    );
    return rows;
  });

  let posees = 0;
  let erreurs = 0;

  for (const d of dues) {
    try {
      // ⚠️  L'OCCURRENCE EST RÉSERVÉE AVANT D'ÊTRE ENFILÉE, et la réservation
      //     avance TOUJOURS `prochaine_execution` — même si l'enfilement échoue
      //     juste après. Sans cela, une file indisponible ferait repasser la
      //     même occurrence à chaque tour, toutes les minutes, indéfiniment.
      const reserve = await withTenant(d.tenant_id, async (tx) => {
        const t = await tx.query<{
          nom: string;
          action: string;
          createur: string;
        }>(
          "SELECT nom, action, createur FROM autopilot_taches WHERE id = $1",
          [d.tache_id],
        );
        const tache = t.rows[0];
        if (!tache) return null;

        // La clé d'idempotence. Un conflit signifie que cette occurrence a déjà
        // été réservée : on ne refait rien.
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO autopilot_executions
             (tenant_id, tache_id, occurrence, action, tache_nom)
           VALUES (app_current_tenant(), $1, $2, $3, $4)
           ON CONFLICT (tenant_id, tache_id, occurrence) DO NOTHING
           RETURNING id`,
          [d.tache_id, d.prochaine_execution, tache.action, tache.nom],
        );

        await avancerPlanification(tx, d.tache_id, d.prochaine_execution);
        return ins.rows[0]?.id ?? null;
      });

      if (!reserve) continue;

      await enqueueSyncStandalone({
        tenantId: d.tenant_id,
        operation: "autopilot_run",
        payload: { executionId: reserve, tacheId: d.tache_id },
      });
      posees++;
    } catch (err) {
      // Un client qui échoue n'interrompt pas les autres : la passe est un
      // travail de fond, et l'abandonner au premier incident laisserait toutes
      // les automatisations suivantes sans occurrence.
      console.error(`[autopilot] matérialisation impossible (tâche ${d.tache_id})`, err);
      erreurs++;
    }
  }

  return { examinees: dues.length, posees, erreurs };
}

/** Avance `prochaine_execution` à l'occurrence suivante, ou l'éteint. */
async function avancerPlanification(
  tx: { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> },
  tacheId: string,
  depuis: Date,
): Promise<void> {
  const p = (await tx.query(
    "SELECT type, cron, fuseau FROM autopilot_planifications WHERE tache_id = $1",
    [tacheId],
  )) as { rows: { type: string; cron: string | null; fuseau: string }[] };
  const plan = p.rows[0];
  if (!plan) return;

  // Une exécution unique n'a pas de suite : on éteint plutôt que de laisser une
  // date passée que la passe reprendrait à chaque tour.
  if (plan.type === "unique" || !plan.cron) {
    await tx.query(
      `UPDATE autopilot_planifications SET prochaine_execution = NULL WHERE tache_id = $1`,
      [tacheId],
    );
    await tx.query(
      `UPDATE autopilot_taches SET statut = 'archive', maj_le = now()
        WHERE id = $1 AND statut = 'actif'`,
      [tacheId],
    );
    return;
  }

  let suivante: Date | null = null;
  try {
    suivante = prochaineOccurrence(analyserCron(plan.cron), plan.fuseau, depuis);
  } catch (err) {
    // Un cron devenu invalide — édité à la main en base, ou un fuseau supprimé —
    // ne doit pas boucler : on éteint et on le dit dans les journaux.
    console.error(`[autopilot] récurrence illisible sur la tâche ${tacheId}`, err);
  }

  await tx.query(
    "UPDATE autopilot_planifications SET prochaine_execution = $2 WHERE tache_id = $1",
    [tacheId, suivante],
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Exécution — appelée par le worker
// ═══════════════════════════════════════════════════════════════════════════

export interface ChargeAutopilot {
  executionId: string;
  tacheId: string;
}

/**
 * Exécute une occurrence réservée.
 *
 * ── L'ordre des gardes n'est pas indifférent ───────────────────────────────
 *
 * On vérifie, dans cet ordre : l'exécution est-elle encore à faire, le forfait
 * couvre-t-il l'action, le plafond quotidien est-il atteint, le créateur a-t-il
 * une clé, le solde suffit-il. Chaque refus est ÉCRIT dans le journal avec son
 * motif — une automatisation qui cesse sans dire pourquoi est le pire des
 * défauts, parce qu'on ne le découvre qu'en constatant l'absence.
 */
export async function executerOccurrence(
  tenantId: string,
  charge: ChargeAutopilot,
): Promise<void> {
  const ctx = await withWorker(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      statut: string;
      action: string;
      parametres: Record<string, unknown>;
      tache_nom: string;
      createur: string;
      email: string;
      nom_complet: string;
      plafond: number;
      plan: PlanId;
      tenant_nom: string;
      consommes_jour: number;
    }>(
      `SELECT e.statut,
              e.action,
              t.parametres,
              t.nom              AS tache_nom,
              t.createur,
              u.email,
              u.full_name        AS nom_complet,
              t.plafond_credits_jour AS plafond,
              n.plan,
              n.name             AS tenant_nom,
              coalesce((
                SELECT sum(x.credits_debites)::int FROM autopilot_executions x
                 WHERE x.tache_id = t.id AND x.demarre_le >= date_trunc('day', now())
              ), 0) AS consommes_jour
         FROM autopilot_executions e
         JOIN autopilot_taches t ON t.id = e.tache_id
         JOIN users   u ON u.id = t.createur
         JOIN tenants n ON n.id = e.tenant_id
        WHERE e.id = $1`,
      [charge.executionId],
    );
    return rows[0] ?? null;
  });

  if (!ctx) {
    console.error(`[autopilot] exécution ${charge.executionId} introuvable`);
    return;
  }

  // ⚠️  LA GARDE D'IDEMPOTENCE. `requeueStale` repasse en `pending` toute ligne
  //     restée en `processing` plus de quinze minutes SANS incrémenter
  //     `attempts` : une occurrence déjà terminée serait rejouée indéfiniment.
  //     Ce test est ce qui l'en empêche.
  if (ctx.statut !== "encours") return;

  const debut = Date.now();
  const lignes: string[] = [];
  const journal = (l: string) => {
    lignes.push(l);
  };

  const conclure = async (
    statut: "succes" | "echec" | "ignoree",
    texte: string,
    credits = 0,
  ) => {
    await withWorker(tenantId, async (tx) => {
      await tx.query(
        `UPDATE autopilot_executions
            SET statut = $2, termine_le = now(), duree_ms = $3,
                resume = $4, erreur = $5, credits_debites = $6
          WHERE id = $1`,
        [
          charge.executionId,
          statut,
          Date.now() - debut,
          statut === "echec" ? lignes.join(" · ") || null : texte,
          statut === "echec" ? texte : null,
          credits,
        ],
      );
    });
  };

  const action = actionParCle(ctx.action);
  if (!action) {
    await conclure("echec", `Action « ${ctx.action} » inconnue.`);
    return;
  }

  // Le forfait a pu changer entre la création de la tâche et cette nuit.
  if (!planAllows(ctx.plan, action.featureRequise)) {
    await conclure(
      "ignoree",
      `Cette automatisation n'est plus comprise dans votre forfait ${ctx.plan}.`,
    );
    return;
  }

  if (ctx.consommes_jour + action.coutCredits > ctx.plafond) {
    await conclure(
      "ignoree",
      `Plafond quotidien atteint (${ctx.plafond} crédits). L'exécution est passée, ` +
        `la suivante repartira demain.`,
    );
    return;
  }

  // ⚠️  Sans clé, on REFUSE — et surtout pas de repli sur le compte de service :
  //     ce serait donner à la tâche les droits de System Manager, exactement ce
  //     que tout ce module existe pour empêcher.
  const frappe = await enTetesDuCreateur(tenantId, ctx.createur);
  if (!frappe) {
    await conclure(
      "echec",
      `Aucune clé d'exécution pour ${ctx.email} — son compte a peut-être été ` +
        `désactivé. Rouvrez l'automatisation pour la réautoriser.`,
    );
    return;
  }

  // ⚠️  LE DÉBIT PRÉCÈDE LE TRAVAIL, comme partout ailleurs dans le produit : un
  //     client à découvert doit être refusé avant qu'on ne travaille, pas après.
  //     `ref` porte l'identifiant d'exécution — la même clé d'idempotence, donc
  //     un rejeu ne débite pas deux fois.
  try {
    // Une action à coût nul facture elle-même, au fil de son travail : la
    // débiter ici ferait payer deux fois. Voir `ActionHandler.coutCredits`.
    if (action.coutCredits > 0)
    await debitCredits({
      tenantId,
      userId: ctx.createur,
      amount: action.coutCredits,
      reason: `autopilot_${action.cle}`,
      ref: `autopilot:${charge.executionId}`,
    });
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      // Mise en PAUSE, pas simple échec : une tâche qui échoue chaque nuit
      // pendant un mois est un défaut que le client découvre bien trop tard.
      await withTenant(tenantId, async (tx) => {
        await tx.query(
          "UPDATE autopilot_taches SET statut = 'pause', maj_le = now() WHERE id = $1",
          [charge.tacheId],
        );
      });
      await conclure(
        "ignoree",
        "Crédits insuffisants : l'automatisation est mise en pause. " +
          "Rechargez, puis réactivez-la.",
      );
      return;
    }
    throw err;
  }

  try {
    const resultat = await action.executer({
      tenantId,
      tenantNom: ctx.tenant_nom,
      createur: {
        userId: ctx.createur,
        email: ctx.email,
        nomComplet: ctx.nom_complet,
      },
      frappe,
      frappeUrl: frappeBaseUrl(),
      parametres: ctx.parametres ?? {},
      executionId: charge.executionId,
      journal,
      creditsRestantsJour: Math.max(0, ctx.plafond - ctx.consommes_jour),
      plan: ctx.plan,
    } satisfies ContexteExecution);

    // ⚠️  DE LA TENUE DE LIVRES, PAS UN RÉSULTAT. Cet horodatage se faisait ici
    //     sans filet, et le worker n'avait que le SELECT sur `autopilot_cles`
    //     (réparé par la migration 038, par un droit sur LA SEULE colonne
    //     `utilisee_le`). L'ordre échouait donc APRÈS l'envoi de l'e-mail et
    //     AVANT `conclure("succes")` : l'exécution était enregistrée en ÉCHEC
    //     alors qu'elle avait abouti.
    //
    //     Le try local est le vrai correctif : quoi qu'il arrive à une date de
    //     dernière utilisation, elle ne doit jamais changer le verdict d'une
    //     action déjà exécutée.
    try {
      await withWorker(tenantId, async (tx) => {
        await tx.query(
          "UPDATE autopilot_cles SET utilisee_le = now() WHERE user_id = $1",
          [ctx.createur],
        );
      });
    } catch (err) {
      console.error("[autopilot] horodatage de la clé impossible", err);
    }

    // Le coût réel prime sur le coût annoncé : c'est lui que le plafond
    // quotidien additionnera demain.
    await conclure("succes", resultat.resume, resultat.creditsConsommes ?? action.coutCredits);
  } catch (err) {
    const motif = err instanceof Error ? err.message : "cause inconnue";
    // Ce que l'action a RÉELLEMENT consommé avant d'échouer, quand elle le sait.
    const credits = err instanceof EchecFactureError ? err.creditsConsommes : action.coutCredits;

    // ── Le solde s'est vidé EN COURS de travail ─────────────────────────────
    //
    // ⚠️  La pause n'était posée que sur le débit d'avance — que les actions
    //     qui facturent elles-mêmes n'ont pas. Une consigne planifiée retombait
    //     donc chaque nuit sur un solde vide, en échec, sans que personne ne
    //     soit prévenu (relevé le 30/09/2026).
    if (err instanceof CreditsEpuisesError) {
      await withTenant(tenantId, async (tx) => {
        await tx.query(
          "UPDATE autopilot_taches SET statut = 'pause', maj_le = now() WHERE id = $1",
          [charge.tacheId],
        );
      });
      await conclure(
        "ignoree",
        "Crédits insuffisants : l'automatisation est mise en pause. Rechargez, puis réactivez-la.",
        credits,
      );
      return;
    }

    // ⚠️  Le crédit N'EST PAS remboursé ici. L'action a peut-être fait la moitié
    //     de son travail — un e-mail parti, un document créé — et rembourser
    //     après un effet réel serait aussi faux que facturer un travail non
    //     fait. Le journal porte le montant et le motif ; l'écart se règle à la
    //     lecture, pas par un automatisme qui devine.
    await conclure("echec", motif, credits);
    throw err;
  }
}
