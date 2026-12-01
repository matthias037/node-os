import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { analyserCron, prochaineOccurrence, cronEnFrancais, fuseauValide } from "@/lib/autopilot/recurrence";
import { actionParCle, validerParametres } from "@/lib/autopilot/actions";
import { assurerCle } from "@/lib/autopilot/identite";
import { planAllows, type PlanId } from "@/config/plans";

/**
 * Lecture et écriture des automatisations.
 *
 * Le tenant vient toujours de la SESSION, jamais d'un paramètre : la RLS fait le
 * reste, et un identifiant valide appartenant à un autre client ne résout rien.
 */

export interface TacheVue {
  id: string;
  nom: string;
  description: string | null;
  statut: "actif" | "pause" | "archive";
  action: string;
  actionLibelle: string;
  parametres: Record<string, unknown>;
  /** La récurrence dite en français — l'écran ne montre jamais de cron. */
  recurrence: string;
  /**
   * L'expression brute, pour le formulaire de MODIFICATION seul.
   *
   * ⚠️  Elle n'est jamais affichée. Elle est là parce qu'un écran d'édition doit
   *     pouvoir soit pré-remplir ses listes (`decomposerCron`), soit renvoyer la
   *     récurrence INTACTE quand elle dépasse ce qu'il sait montrer. Sans elle,
   *     rouvrir une tâche réglée sur « toutes les 4 heures » la ramènerait à la
   *     seule chose que le formulaire sait composer.
   */
  cron: string | null;
  fuseau: string;
  prochaineExecution: string | null;
  coutCredits: number;
  /**
   * Coût moyen CONSTATÉ d'un passage — `null` tant que rien n'a consommé.
   *
   * ⚠️  Une action qui facture elle-même déclare `coutCredits: 0`. L'écran
   *     affichait donc « 0 crédit par exécution » pour un travail qui en
   *     consomme plusieurs à chaque passage (relevé le 30/09/2026).
   */
  coutMoyen: number | null;
  /** L'action ne consomme aucun crédit. */
  gratuite: boolean;
  plafondCreditsJour: number;
  createurNom: string;
  /** Dernière exécution, pour dire d'un coup d'œil si la chose fonctionne. */
  derniere: {
    statut: string;
    le: string;
    resume: string | null;
    erreur: string | null;
  } | null;
}

export class TacheInvalideError extends Error {
  constructor(m: string) {
    super(m);
    this.name = "TacheInvalideError";
  }
}

export async function listerTaches(tenantId: string): Promise<TacheVue[]> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; nom: string; description: string | null;
      statut: TacheVue["statut"]; action: string;
      parametres: Record<string, unknown>;
      plafond_credits_jour: number;
      createur_nom: string;
      cron: string | null; type: string; fuseau: string;
      prochaine_execution: Date | null;
      d_statut: string | null; d_le: Date | null;
      d_resume: string | null; d_erreur: string | null;
      cout_moyen: string | null;
    }>(
      `SELECT t.id, t.nom, t.description, t.statut, t.action, t.parametres,
              t.plafond_credits_jour,
              u.full_name AS createur_nom,
              p.cron, p.type, p.fuseau, p.prochaine_execution,
              e.statut AS d_statut, e.demarre_le AS d_le,
              e.resume AS d_resume, e.erreur AS d_erreur,
              -- Ce qu'un passage a RÉELLEMENT coûté, en moyenne sur les dix
              -- derniers qui ont consommé. Une action qui facture elle-même n'a
              -- pas de prix fixe : c'est le seul chiffre honnête à montrer.
              (SELECT avg(y.credits_debites) FROM (
                 SELECT x.credits_debites FROM autopilot_executions x
                  WHERE x.tache_id = t.id AND x.credits_debites > 0
                  ORDER BY x.demarre_le DESC LIMIT 10
               ) y) AS cout_moyen
         FROM autopilot_taches t
         JOIN users u ON u.id = t.createur
         LEFT JOIN autopilot_planifications p ON p.tache_id = t.id
         -- La dernière exécution, et elle seule : une jointure sur tout
         -- l'historique multiplierait les lignes par le nombre de passages.
         LEFT JOIN LATERAL (
           SELECT statut, demarre_le, resume, erreur
             FROM autopilot_executions x
            WHERE x.tache_id = t.id
            ORDER BY x.demarre_le DESC LIMIT 1
         ) e ON true
        WHERE t.statut <> 'archive'
        ORDER BY t.cree_le DESC`,
    );
    return rows;
  });

  return lignes.map((l) => {
    const h = actionParCle(l.action);
    return {
      id: l.id,
      nom: l.nom,
      description: l.description,
      statut: l.statut,
      action: l.action,
      // Une action retirée du registre ne doit pas produire un écran vide : on
      // le DIT, et la tâche reste visible pour être supprimée.
      actionLibelle: h?.libelle ?? `Action « ${l.action} » indisponible`,
      parametres: l.parametres ?? {},
      recurrence:
        l.type === "unique"
          ? "Une seule fois"
          : l.cron
            ? cronEnFrancais(l.cron)
            : "Non planifiée",
      cron: l.type === "unique" ? null : l.cron,
      fuseau: l.fuseau,
      prochaineExecution: l.prochaine_execution?.toISOString() ?? null,
      coutCredits: h?.coutCredits ?? 0,
      gratuite: Boolean(h?.gratuite),
      coutMoyen: l.cout_moyen === null ? null : Math.round(Number(l.cout_moyen) * 10) / 10,
      plafondCreditsJour: l.plafond_credits_jour,
      createurNom: l.createur_nom,
      derniere: l.d_statut
        ? {
            statut: l.d_statut,
            le: (l.d_le as Date).toISOString(),
            resume: l.d_resume,
            erreur: l.d_erreur,
          }
        : null,
    };
  });
}

export interface DemandeTache {
  nom: string;
  description?: string;
  action: string;
  parametres: Record<string, unknown>;
  /** Cron canonique. L'écran le compose ; l'utilisateur ne le tape pas. */
  cron: string;
  fuseau: string;
  plafondCreditsJour?: number;
}

/**
 * Crée une automatisation.
 *
 * ── L'ordre des contrôles est celui du moindre gaspillage ──────────────────
 *
 * On valide tout ce qui est gratuit — l'action, le forfait, les paramètres, la
 * récurrence — AVANT de poser une clé d'API chez Frappe. Poser la clé d'abord
 * puis refuser laisserait derrière un secret inutile, et invaliderait au passage
 * celle dont la personne se servait peut-être ailleurs.
 */
export async function creerTache(
  session: { tenantId: string; userId: string; frappeUser: string; plan: PlanId },
  d: DemandeTache,
): Promise<{ id: string }> {
  const nom = d.nom?.trim().slice(0, 140) ?? "";
  if (!nom) throw new TacheInvalideError("Donnez un nom à cette automatisation.");

  const handler = actionParCle(d.action);
  if (!handler) throw new TacheInvalideError("Cette action n'existe pas.");

  if (!planAllows(session.plan, handler.featureRequise)) {
    throw new TacheInvalideError(
      `« ${handler.libelle} » n'est pas comprise dans votre forfait.`,
    );
  }

  const parametres = validerParametres(handler, d.parametres ?? {});

  if (!fuseauValide(d.fuseau)) {
    throw new TacheInvalideError("Fuseau horaire inconnu.");
  }

  let cron;
  try {
    cron = analyserCron(d.cron);
  } catch (err) {
    throw new TacheInvalideError(err instanceof Error ? err.message : "Récurrence invalide.");
  }

  // ⚠️  FRÉQUENCE MINIMALE. Sans elle, une automatisation réglée à la minute
  //     déclencherait 1 440 exécutions par jour — et, sur une action facturée,
  //     viderait un forfait en une nuit sans que personne ne soit là pour le
  //     voir. Le plafond quotidien de crédits est le second garde-fou ; celui-ci
  //     empêche d'abord la file de se remplir.
  const a = prochaineOccurrence(cron, d.fuseau);
  const b = a ? prochaineOccurrence(cron, d.fuseau, a) : null;
  if (a && b && b.getTime() - a.getTime() < 15 * 60_000) {
    throw new TacheInvalideError(
      "Une automatisation ne peut pas se répéter plus souvent que toutes les 15 minutes.",
    );
  }
  if (!a) {
    throw new TacheInvalideError(
      "Cette récurrence ne correspond à aucune date des deux prochaines années.",
    );
  }

  // La clé d'exécution, en dernier — et seulement si elle n'existe pas déjà.
  await assurerCle(session.tenantId, session.userId, session.frappeUser);

  return withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO autopilot_taches
         (tenant_id, nom, description, createur, action, parametres, plafond_credits_jour)
       VALUES (app_current_tenant(), $1, $2, $3, $4, $5::jsonb, $6)
       RETURNING id`,
      [
        nom,
        d.description?.trim().slice(0, 2000) || null,
        session.userId,
        d.action,
        JSON.stringify(parametres),
        Math.min(Math.max(d.plafondCreditsJour ?? 50, 0), 5000),
      ],
    );
    const id = rows[0].id;

    await tx.query(
      `INSERT INTO autopilot_planifications
         (tache_id, tenant_id, type, cron, fuseau, prochaine_execution)
       VALUES ($1, app_current_tenant(), 'recurrent', $2, $3, $4)`,
      [id, d.cron, d.fuseau, a],
    );
    return { id };
  });
}

/**
 * Modifie une automatisation déjà enregistrée.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * TROIS DÉCISIONS, ET AUCUNE N'EST DE CONFORT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ── ⚠️  L'ACTION NE CHANGE PAS ─────────────────────────────────────────────
 *
 * On modifie ce qu'une automatisation dit et quand elle part ; on ne la
 * transforme pas en une autre. Les paramètres sont validés contre le schéma de
 * SON action : accepter d'en changer laisserait en base des paramètres écrits
 * pour un autre formulaire, que `validerParametres` ne relirait jamais — une
 * relance de facture devenue résumé d'activité, avec les destinataires de
 * l'ancienne. Pour faire autre chose, on crée autre chose.
 *
 * ── ⚠️  LA TÂCHE PASSE À CELUI QUI LA MODIFIE ──────────────────────────────
 *
 * Une automatisation s'exécute avec les droits de son créateur (voir
 * `identite.ts`). Si modifier ne changeait pas le créateur, un dirigeant
 * pourrait réécrire le message d'un collègue, choisir les destinataires — et le
 * courrier partirait avec l'identité de l'autre, depuis SA boîte, sous son nom
 * dans « Programmée par ».
 *
 * Il y a plus concret encore : l'écran de modification propose les boîtes
 * d'envoi de CELUI QUI REGARDE. Laisser le créateur inchangé ferait donc
 * enregistrer une boîte que l'exécutant n'a pas le droit d'utiliser — et
 * `boiteDeLaTache` refuserait, la nuit, sans que personne ne soit là. Le
 * formulaire et l'exécution doivent parler de la même personne.
 *
 * ── ⚠️  UNE TÂCHE EN PAUSE RESTE EN PAUSE ──────────────────────────────────
 *
 * On recalcule la prochaine occurrence DEPUIS MAINTENANT — même motif que dans
 * `basculerStatut` — mais seulement si la tâche est active. Sinon la corriger
 * la relancerait, alors que la corriger est justement ce qu'on fait avant de
 * décider si on la relance.
 */
export async function modifierTache(
  session: { tenantId: string; userId: string; frappeUser: string; plan: PlanId },
  tacheId: string,
  d: DemandeTache,
): Promise<boolean> {
  const nom = d.nom?.trim().slice(0, 140) ?? "";
  if (!nom) throw new TacheInvalideError("Donnez un nom à cette automatisation.");

  const existante = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      action: string;
      statut: string;
      plafond_credits_jour: number;
    }>(
      `SELECT action, statut, plafond_credits_jour
         FROM autopilot_taches WHERE id = $1 AND statut <> 'archive'`,
      [tacheId],
    );
    return rows[0] ?? null;
  });
  if (!existante) return false;

  if (d.action && d.action !== existante.action) {
    throw new TacheInvalideError(
      "On ne peut pas changer ce que fait une automatisation. Créez-en une autre, " +
        "puis arrêtez celle-ci.",
    );
  }

  const handler = actionParCle(existante.action);
  if (!handler) {
    throw new TacheInvalideError(
      "Cette action n'existe plus : cette automatisation ne peut être qu'arrêtée.",
    );
  }

  if (!planAllows(session.plan, handler.featureRequise)) {
    throw new TacheInvalideError(
      `« ${handler.libelle} » n'est pas comprise dans votre forfait.`,
    );
  }

  const parametres = validerParametres(handler, d.parametres ?? {});

  if (!fuseauValide(d.fuseau)) {
    throw new TacheInvalideError("Fuseau horaire inconnu.");
  }

  let cron;
  try {
    cron = analyserCron(d.cron);
  } catch (err) {
    throw new TacheInvalideError(err instanceof Error ? err.message : "Récurrence invalide.");
  }

  // Les deux mêmes garde-fous qu'à la création : sans eux, une automatisation
  // créée sagement pourrait être ramenée à la minute par une simple correction.
  const a = prochaineOccurrence(cron, d.fuseau);
  const b = a ? prochaineOccurrence(cron, d.fuseau, a) : null;
  if (a && b && b.getTime() - a.getTime() < 15 * 60_000) {
    throw new TacheInvalideError(
      "Une automatisation ne peut pas se répéter plus souvent que toutes les 15 minutes.",
    );
  }
  if (!a) {
    throw new TacheInvalideError(
      "Cette récurrence ne correspond à aucune date des deux prochaines années.",
    );
  }

  // La clé de CELUI QUI MODIFIE, puisque la tâche va s'exécuter en son nom.
  // Sans effet s'il en a déjà une : la poser deux fois invaliderait la première.
  await assurerCle(session.tenantId, session.userId, session.frappeUser);

  return withTenant(session.tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE autopilot_taches
          SET nom = $2, description = $3, parametres = $4::jsonb,
              plafond_credits_jour = $5, createur = $6, maj_le = now()
        WHERE id = $1 AND statut <> 'archive' AND action = $7`,
      [
        tacheId,
        nom,
        d.description?.trim().slice(0, 2000) || null,
        JSON.stringify(parametres),
        // ⚠️  Le plafond retombe sur CELUI DÉJÀ POSÉ, pas sur la valeur par
        //     défaut. L'écran ne montre pas ce réglage : reprendre 50 ferait
        //     effacer un plafond réglé exprès, à chaque correction de libellé.
        Math.min(Math.max(d.plafondCreditsJour ?? existante.plafond_credits_jour, 0), 5000),
        session.userId,
        existante.action,
      ],
    );
    if ((rowCount ?? 0) === 0) return false;

    await tx.query(
      `UPDATE autopilot_planifications
          SET cron = $2, fuseau = $3,
              prochaine_execution = CASE
                WHEN (SELECT statut FROM autopilot_taches WHERE id = $1) = 'actif'
                THEN $4::timestamptz ELSE NULL END
        WHERE tache_id = $1`,
      [tacheId, d.cron, d.fuseau, a],
    );
    return true;
  });
}

/** Met en pause ou réactive. La reprise recalcule la prochaine occurrence. */
export async function basculerStatut(
  tenantId: string,
  tacheId: string,
): Promise<{ statut: string } | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ statut: string; cron: string | null; fuseau: string }>(
      `SELECT t.statut, p.cron, p.fuseau
         FROM autopilot_taches t
         LEFT JOIN autopilot_planifications p ON p.tache_id = t.id
        WHERE t.id = $1 AND t.statut <> 'archive'`,
      [tacheId],
    );
    const t = rows[0];
    if (!t) return null;

    const nouveau = t.statut === "actif" ? "pause" : "actif";
    await tx.query(
      "UPDATE autopilot_taches SET statut = $2, maj_le = now() WHERE id = $1",
      [tacheId, nouveau],
    );

    // ⚠️  À la reprise, on recalcule DEPUIS MAINTENANT. Reprendre l'ancienne
    //     date ferait se déclencher immédiatement toutes les occurrences
    //     manquées pendant la pause — un mois d'e-mails d'un coup.
    let suivante: Date | null = null;
    if (nouveau === "actif" && t.cron) {
      try {
        suivante = prochaineOccurrence(analyserCron(t.cron), t.fuseau);
      } catch {
        /* récurrence devenue illisible : la tâche reste sans occurrence */
      }
    }
    await tx.query(
      "UPDATE autopilot_planifications SET prochaine_execution = $2 WHERE tache_id = $1",
      [tacheId, suivante],
    );

    return { statut: nouveau };
  });
}

/** Archive. Jamais de suppression — l'historique doit rester lisible. */
export async function archiverTache(tenantId: string, tacheId: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE autopilot_taches SET statut = 'archive', maj_le = now()
        WHERE id = $1 AND statut <> 'archive'`,
      [tacheId],
    );
    await tx.query(
      "UPDATE autopilot_planifications SET prochaine_execution = NULL WHERE tache_id = $1",
      [tacheId],
    );
    return (rowCount ?? 0) > 0;
  });
}

/**
 * Ce qu'Autopilot a fait sur les trente derniers jours, pour l'accueil : les
 * vérifications menées, et celles qui ont abouti à un message.
 *
 * Un passage « rien à signaler » compte comme une vérification, pas comme un
 * message : c'est exactement ce qu'Autopilot promet — se taire quand tout va.
 */
export async function bilanTrenteJours(tenantId: string): Promise<{ verifications: number; messages: number }> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ verifications: string; messages: string }>(
      `SELECT count(*)::text AS verifications,
              count(*) FILTER (WHERE resume IS NOT NULL AND resume !~* 'aucun message envoy|rien ne demande|aucune facture')::text AS messages
         FROM autopilot_executions
        WHERE statut = 'succes' AND demarre_le >= now() - interval '30 days'`,
    );
    return { verifications: Number(rows[0]?.verifications ?? 0), messages: Number(rows[0]?.messages ?? 0) };
  });
}

export async function historique(
  tenantId: string,
  tacheId: string,
  limite = 50,
): Promise<
  Array<{
    id: string; statut: string; occurrence: string; demarreLe: string;
    dureeMs: number | null; resume: string | null; erreur: string | null;
    creditsDebites: number;
  }>
> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; statut: string; occurrence: Date; demarre_le: Date;
      duree_ms: number | null; resume: string | null; erreur: string | null;
      credits_debites: number;
    }>(
      `SELECT id, statut, occurrence, demarre_le, duree_ms, resume, erreur, credits_debites
         FROM autopilot_executions
        WHERE tache_id = $1
        ORDER BY demarre_le DESC
        LIMIT $2`,
      [tacheId, Math.min(Math.max(limite, 1), 200)],
    );
    return rows;
  });

  return rows.map((r) => ({
    id: r.id,
    statut: r.statut,
    occurrence: r.occurrence.toISOString(),
    demarreLe: r.demarre_le.toISOString(),
    dureeMs: r.duree_ms,
    resume: r.resume,
    erreur: r.erreur,
    creditsDebites: r.credits_debites,
  }));
}
