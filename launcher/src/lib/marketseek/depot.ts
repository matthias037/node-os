import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { ETAPES_TOTAL, TENTATIVES_MAX, VERROU_MINUTES } from "@/config/marketseek";
import type {
  Etude,
  InstantaneInterne,
  PlanEtude,
  ResumeEtude,
  SectionRapport,
  SourceEtude,
  SyntheseEtude,
} from "@/lib/marketseek/types";

/**
 * Lecture et écriture des études.
 *
 * Le tenant vient toujours de la SESSION, jamais d'un paramètre : la RLS fait le
 * reste, et un identifiant valide appartenant à un autre client ne résout rien.
 *
 * ── Visibilité : l'entreprise ───────────────────────────────────────────────
 *
 * Une étude de marché n'est pas un entretien annuel. Elle appartient à
 * l'entreprise et se lit par toute l'équipe ; seuls son auteur et le dirigeant
 * peuvent la supprimer. Pas de « privé » ici — ce serait un réglage de plus
 * pour un cas qui n'existe pas.
 */

interface Ligne {
  id: string;
  tenant_id: string;
  user_id: string | null;
  auteur_nom: string;
  sujet: string;
  perimetre: string;
  objectif: string;
  statut: Etude["statut"];
  etape: number;
  etapes_total: number;
  tentatives: number;
  plan: PlanEtude | null;
  interne: InstantaneInterne | null;
  sources: SourceEtude[];
  sections: SectionRapport[];
  synthese: SyntheseEtude | null;
  erreur: string | null;
  credits_debites: number;
  credit_ref: string | null;
  cree_le: Date;
  maj_le: Date;
  terminee_le: Date | null;
}

function versEtude(l: Ligne): Etude {
  return {
    id: l.id,
    tenantId: l.tenant_id,
    userId: l.user_id,
    auteurNom: l.auteur_nom,
    sujet: l.sujet,
    perimetre: l.perimetre,
    objectif: l.objectif,
    statut: l.statut,
    etape: l.etape,
    etapesTotal: l.etapes_total,
    tentatives: l.tentatives,
    plan: l.plan,
    interne: l.interne,
    sources: l.sources ?? [],
    sections: l.sections ?? [],
    synthese: l.synthese,
    erreur: l.erreur,
    creditsDebites: l.credits_debites,
    creditRef: l.credit_ref,
    creeLe: l.cree_le.toISOString(),
    majLe: l.maj_le.toISOString(),
    termineeLe: l.terminee_le?.toISOString() ?? null,
  };
}

export async function creerEtude(params: {
  tenantId: string;
  userId: string;
  auteurNom: string;
  sujet: string;
  perimetre: string;
  objectif: string;
  interne: InstantaneInterne | null;
  creditRef: string;
  credits: number;
}): Promise<string> {
  return withTenant(params.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO marketseek_etudes
         (tenant_id, user_id, auteur_nom, sujet, perimetre, objectif,
          etapes_total, interne, credit_ref, credits_debites)
       VALUES (app_current_tenant(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       RETURNING id`,
      [
        params.userId,
        params.auteurNom.slice(0, 200),
        params.sujet,
        params.perimetre,
        params.objectif,
        ETAPES_TOTAL,
        params.interne ? JSON.stringify(params.interne) : null,
        params.creditRef,
        params.credits,
      ],
    );
    return rows[0].id;
  });
}

export async function listerEtudes(tenantId: string, limite = 50): Promise<ResumeEtude[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      id: string; sujet: string; perimetre: string; statut: Etude["statut"];
      etape: number; etapes_total: number; auteur_nom: string;
      cree_le: Date; terminee_le: Date | null; nb_sources: number;
    }>(
      `SELECT id, sujet, perimetre, statut, etape, etapes_total, auteur_nom,
              cree_le, terminee_le, jsonb_array_length(sources) AS nb_sources
         FROM marketseek_etudes
        ORDER BY cree_le DESC
        LIMIT $1`,
      [Math.min(Math.max(limite, 1), 200)],
    );
    return rows;
  });
  return rows.map((r) => ({
    id: r.id,
    sujet: r.sujet,
    perimetre: r.perimetre,
    statut: r.statut,
    etape: r.etape,
    etapesTotal: r.etapes_total,
    auteurNom: r.auteur_nom,
    creeLe: r.cree_le.toISOString(),
    termineeLe: r.terminee_le?.toISOString() ?? null,
    nbSources: Number(r.nb_sources ?? 0),
  }));
}

export async function lireEtude(tenantId: string, id: string): Promise<Etude | null> {
  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<Ligne>(
      "SELECT * FROM marketseek_etudes WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  });
  return ligne ? versEtude(ligne) : null;
}

export async function statistiques(tenantId: string): Promise<{
  total: number;
  terminees: number;
  enCours: number;
  sources: number;
}> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      total: string; terminees: string; en_cours: string; sources: string;
    }>(
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE statut = 'terminee') AS terminees,
              count(*) FILTER (WHERE statut = 'en_cours') AS en_cours,
              coalesce(sum(jsonb_array_length(sources)), 0) AS sources
         FROM marketseek_etudes`,
    );
    const r = rows[0];
    return {
      total: Number(r?.total ?? 0),
      terminees: Number(r?.terminees ?? 0),
      enCours: Number(r?.en_cours ?? 0),
      sources: Number(r?.sources ?? 0),
    };
  });
}

/**
 * Prend le verrou de traitement, ou refuse.
 *
 * ⚠️  Même règle que pour les sessions : le verrou est la PORTE. Tout ce qui
 *     écrit une étape n'est atteignable qu'après lui. Il se périme à cinq
 *     minutes, sinon un serveur redémarré en pleine étape laisserait l'étude
 *     bloquée à jamais.
 */
export async function prendreVerrou(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE marketseek_etudes
          SET traitement_debute_le = now()
        WHERE id = $1
          AND statut = 'en_cours'
          AND (traitement_debute_le IS NULL
               OR traitement_debute_le < now() - make_interval(mins => $2))`,
      [id, VERROU_MINUTES],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function rendreVerrou(tenantId: string, id: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      "UPDATE marketseek_etudes SET traitement_debute_le = NULL WHERE id = $1",
      [id],
    );
  });
}

export async function enregistrerPlan(tenantId: string, id: string, plan: PlanEtude): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE marketseek_etudes
          SET plan = $2::jsonb, etape = 1, tentatives = 0, erreur = NULL, maj_le = now()
        WHERE id = $1 AND statut = 'en_cours' AND etape = 0`,
      [id, JSON.stringify(plan)],
    );
  });
}

/**
 * Ajoute une section et ses sources, et avance d'une étape.
 *
 * ⚠️  `||` sur les deux tableaux JSON, jamais une réécriture : deux étapes ne
 *     s'exécutent pas en même temps grâce au verrou, mais une relecture qui
 *     réécrirait le tableau entier finirait un jour par en perdre un morceau.
 *
 * ⚠️  `etape = $4` : le verrou se périme à cinq minutes. Une étape plus lente
 *     que cela — moteur de recherche qui traîne, modèle saturé — laisserait un
 *     second traitement refaire la même section et l'ajouter DEUX FOIS au
 *     rapport. L'étape attendue le refuse ; le second constate, et passe.
 *     Rend faux dans ce cas.
 */
export async function enregistrerSection(
  tenantId: string,
  id: string,
  section: SectionRapport,
  sources: SourceEtude[],
  etapeAttendue: number,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE marketseek_etudes
          SET sections = sections || $2::jsonb,
              sources = sources || $3::jsonb,
              etape = etape + 1, tentatives = 0, erreur = NULL, maj_le = now()
        WHERE id = $1 AND statut = 'en_cours' AND etape = $4`,
      [id, JSON.stringify([section]), JSON.stringify(sources), etapeAttendue],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function enregistrerSynthese(
  tenantId: string,
  id: string,
  synthese: SyntheseEtude,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE marketseek_etudes
          SET synthese = $2::jsonb, statut = 'terminee', etape = etapes_total,
              tentatives = 0, erreur = NULL, terminee_le = now(), maj_le = now()
        WHERE id = $1 AND statut = 'en_cours' AND etape = etapes_total - 1`,
      [id, JSON.stringify(synthese)],
    );
  });
}

/**
 * Note l'échec d'une étape. Au troisième, l'étude est en échec.
 *
 * Rend ce qu'il faut à l'appelant pour rembourser : le remboursement n'est pas
 * fait ici, parce qu'il touche une autre table et une autre règle — et parce
 * qu'une étude sans référence de débit (relance gratuite) n'a rien à rembourser.
 */
export async function noterEchecEtape(
  tenantId: string,
  id: string,
  message: string,
): Promise<{ definitif: boolean; creditRef: string | null; userId: string | null }> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      tentatives: number; credit_ref: string | null; user_id: string | null;
    }>(
      `UPDATE marketseek_etudes
          SET tentatives = tentatives + 1,
              erreur = $2,
              statut = CASE WHEN tentatives + 1 >= $3 THEN 'echec' ELSE statut END,
              maj_le = now()
        WHERE id = $1 AND statut = 'en_cours'
        RETURNING tentatives, credit_ref, user_id`,
      [id, message.slice(0, 1000), TENTATIVES_MAX],
    );
    const r = rows[0];
    if (!r) return { definitif: false, creditRef: null, userId: null };
    return { definitif: r.tentatives >= TENTATIVES_MAX, creditRef: r.credit_ref, userId: r.user_id };
  });
}

/** Relance une étude en échec, à l'étape où elle s'est arrêtée. */
export async function relancerEtude(
  tenantId: string,
  id: string,
  creditRef: string,
  credits: number,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE marketseek_etudes
          SET statut = 'en_cours', tentatives = 0, erreur = NULL,
              credit_ref = $2, credits_debites = $3,
              traitement_debute_le = NULL, maj_le = now()
        WHERE id = $1 AND statut = 'echec'`,
      [id, creditRef, credits],
    );
    return (rowCount ?? 0) > 0;
  });
}

/** Supprime une étude — son auteur, ou le dirigeant. */
export async function supprimerEtude(
  tenantId: string,
  id: string,
  acces: { userId: string; isManager: boolean },
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `DELETE FROM marketseek_etudes
        WHERE id = $1 AND ($2::boolean OR user_id = $3)`,
      [id, acces.isManager, acces.userId],
    );
    return (rowCount ?? 0) > 0;
  });
}

/**
 * Les études que l'ordonnanceur doit faire avancer, tous clients confondus.
 *
 * ⚠️  Lecture par le rôle d'exploitation, pour DÉCOUVRIR seulement : on ne rend
 *     que l'identifiant et le tenant. Le traitement repasse par `withTenant`
 *     avec le contexte du client, comme les occurrences d'Autopilot.
 *
 * Les plus anciennes d'abord : une étude lancée il y a une heure passe avant
 * celle lancée il y a une minute, dont le client tient encore l'onglet ouvert.
 */
export async function etudesAAvancer(limite = 5): Promise<Array<{ id: string; tenantId: string }>> {
  const rows = await withAdminRead(async (tx) => {
    const { rows } = await tx.query<{ id: string; tenant_id: string }>(
      `SELECT id, tenant_id
         FROM marketseek_etudes
        WHERE statut = 'en_cours'
          AND (traitement_debute_le IS NULL
               OR traitement_debute_le < now() - make_interval(mins => $2))
        ORDER BY maj_le ASC
        LIMIT $1`,
      [limite, VERROU_MINUTES],
    );
    return rows;
  });
  return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
}
