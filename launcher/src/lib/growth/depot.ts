import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { withAdminRead } from "@/lib/db/admin";
import { FUSEAU, JOURNAL_MAX, TENTATIVES_ENVOI_MAX, VERROU_MINUTES } from "@/config/growth";
import type {
  Audience,
  Destinataire,
  Etape,
  EvenementJournal,
  Inscrit,
  Regles,
  ResumeSequence,
  Sequence,
  StatsSequence,
} from "@/lib/growth/types";

/**
 * Lecture et écriture des séquences, des inscrits et des envois.
 *
 * Le tenant vient toujours de la session ou du contexte de passe, jamais d'un
 * paramètre du navigateur : la RLS fait le reste.
 *
 * ── Visibilité : l'entreprise ───────────────────────────────────────────────
 *
 * Une séquence se lit par toute l'équipe ; son créateur et le dirigeant la
 * modifient, l'activent et la suppriment. Elle s'exécute avec les DROITS du
 * créateur — c'est pour cela que la modifier ne la transfère pas : celui qui
 * la reprendrait devrait la recréer à son nom, comme pour Autopilot.
 */

interface LigneSequence {
  id: string;
  tenant_id: string;
  createur: string | null;
  createur_nom: string;
  nom: string;
  objectif: string;
  audience: Audience;
  etapes: Etape[];
  regles: Regles;
  boite: string | null;
  statut: Sequence["statut"];
  motif_pause: string | null;
  journal: EvenementJournal[];
  derniere_passe_le: Date | null;
  cree_le: Date;
  maj_le: Date;
  inscrits: string;
  en_cours: string;
  envoyes: string;
  repondus: string;
  desinscrits: string;
  arretes: string;
  echecs: string;
}

const STATS_SQL = `
  (SELECT count(*) FROM growth_inscrits i WHERE i.sequence_id = s.id)::text AS inscrits,
  (SELECT count(*) FROM growth_inscrits i WHERE i.sequence_id = s.id AND i.statut = 'en_cours')::text AS en_cours,
  (SELECT count(*) FROM growth_envois e WHERE e.sequence_id = s.id)::text AS envoyes,
  (SELECT count(*) FROM growth_inscrits i WHERE i.sequence_id = s.id AND i.statut = 'repondu')::text AS repondus,
  (SELECT count(*) FROM growth_inscrits i WHERE i.sequence_id = s.id AND i.statut = 'desinscrit')::text AS desinscrits,
  (SELECT count(*) FROM growth_inscrits i WHERE i.sequence_id = s.id AND i.statut IN ('arrete', 'termine'))::text AS arretes,
  (SELECT count(*) FROM growth_inscrits i WHERE i.sequence_id = s.id AND i.statut = 'echec')::text AS echecs`;

function stats(l: LigneSequence): StatsSequence {
  return {
    inscrits: Number(l.inscrits),
    enCours: Number(l.en_cours),
    envoyes: Number(l.envoyes),
    repondus: Number(l.repondus),
    desinscrits: Number(l.desinscrits),
    arretes: Number(l.arretes),
    echecs: Number(l.echecs),
  };
}

function versSequence(l: LigneSequence): Sequence {
  return {
    id: l.id,
    tenantId: l.tenant_id,
    createur: l.createur,
    createurNom: l.createur_nom,
    nom: l.nom,
    objectif: l.objectif,
    audience: l.audience,
    etapes: l.etapes ?? [],
    regles: l.regles,
    boite: l.boite,
    statut: l.statut,
    motifPause: l.motif_pause,
    journal: l.journal ?? [],
    dernierePasseLe: l.derniere_passe_le?.toISOString() ?? null,
    creeLe: l.cree_le.toISOString(),
    majLe: l.maj_le.toISOString(),
    stats: stats(l),
  };
}

interface LigneInscrit {
  id: string;
  email: string;
  nom: string;
  entreprise: string;
  ref_doctype: string | null;
  ref_nom: string | null;
  donnees: Record<string, string>;
  etape: number;
  statut: Inscrit["statut"];
  motif: string | null;
  tentatives: number;
  prochaine_le: Date | null;
  inscrit_le: Date;
  dernier_envoi_le: Date | null;
  journal: EvenementJournal[];
}

function versInscrit(l: LigneInscrit): Inscrit {
  return {
    id: l.id,
    email: l.email,
    nom: l.nom,
    entreprise: l.entreprise,
    refDoctype: l.ref_doctype,
    refNom: l.ref_nom,
    donnees: l.donnees ?? {},
    etape: l.etape,
    statut: l.statut,
    motif: l.motif,
    tentatives: l.tentatives,
    prochaineLe: l.prochaine_le?.toISOString() ?? null,
    inscritLe: l.inscrit_le.toISOString(),
    dernierEnvoiLe: l.dernier_envoi_le?.toISOString() ?? null,
    journal: l.journal ?? [],
  };
}

const evenement = (texte: string): string =>
  JSON.stringify([{ le: new Date().toISOString(), texte: texte.slice(0, 400) }]);

// ═══════════════════════════════════════════════════════════════════════════
// Séquences
// ═══════════════════════════════════════════════════════════════════════════

export async function creerSequence(params: {
  tenantId: string;
  userId: string;
  createurNom: string;
  nom: string;
  objectif: string;
  audience: Audience;
  etapes: Etape[];
  regles: Regles;
  boite: string | null;
}): Promise<string> {
  return withTenant(params.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO growth_sequences
         (tenant_id, createur, createur_nom, nom, objectif, audience, etapes, regles, boite, journal)
       VALUES (app_current_tenant(), $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9::jsonb)
       RETURNING id`,
      [
        params.userId,
        params.createurNom.slice(0, 200),
        params.nom,
        params.objectif.slice(0, 4000),
        JSON.stringify(params.audience),
        JSON.stringify(params.etapes),
        JSON.stringify(params.regles),
        params.boite,
        evenement("Séquence créée."),
      ],
    );
    return rows[0].id;
  });
}

export async function listerSequences(tenantId: string, limite = 100): Promise<ResumeSequence[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneSequence>(
      `SELECT s.*, ${STATS_SQL}
         FROM growth_sequences s
        ORDER BY (s.statut = 'active') DESC, s.cree_le DESC
        LIMIT $1`,
      [Math.min(Math.max(limite, 1), 200)],
    );
    return rows;
  });
  return rows.map((l) => {
    const s = stats(l);
    return {
      id: l.id,
      nom: l.nom,
      audience: l.audience.type,
      statut: l.statut,
      nbEtapes: (l.etapes ?? []).length,
      createurNom: l.createur_nom,
      creeLe: l.cree_le.toISOString(),
      stats: { inscrits: s.inscrits, enCours: s.enCours, envoyes: s.envoyes, repondus: s.repondus },
    };
  });
}

export async function lireSequence(tenantId: string, id: string): Promise<Sequence | null> {
  const ligne = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneSequence>(
      `SELECT s.*, ${STATS_SQL} FROM growth_sequences s WHERE s.id = $1`,
      [id],
    );
    return rows[0] ?? null;
  });
  return ligne ? versSequence(ligne) : null;
}

/**
 * Les séquences créées par une mission (objectif `mission:<clé>`), la plus
 * récente d'abord — une terminée ne compte plus : la mission se relance.
 */
export async function sequencesDeMissions(tenantId: string): Promise<Sequence[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneSequence>(
      `SELECT s.*, ${STATS_SQL}
         FROM growth_sequences s
        WHERE s.objectif LIKE 'mission:%' AND s.statut <> 'terminee'
        ORDER BY s.cree_le DESC
        LIMIT 50`,
    );
    return rows;
  });
  return rows.map(versSequence);
}

/** Modifiable en brouillon ou en pause seulement : une séquence active se met en pause d'abord. */
export async function modifierSequence(
  tenantId: string,
  id: string,
  c: { nom: string; objectif: string; audience: Audience; etapes: Etape[]; regles: Regles; boite: string | null },
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE growth_sequences
          SET nom = $2, objectif = $3, audience = $4::jsonb, etapes = $5::jsonb, regles = $6::jsonb,
              boite = $7, maj_le = now(),
              journal = (CASE WHEN jsonb_array_length(journal) >= $9 THEN journal - 0 ELSE journal END) || $8::jsonb
        WHERE id = $1 AND statut IN ('brouillon', 'pause')`,
      [
        id, c.nom, c.objectif.slice(0, 4000), JSON.stringify(c.audience), JSON.stringify(c.etapes),
        JSON.stringify(c.regles), c.boite, evenement("Séquence modifiée."), JOURNAL_MAX,
      ],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function changerStatut(
  tenantId: string,
  id: string,
  statut: Sequence["statut"],
  motif: string | null,
  texte: string,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE growth_sequences
          SET statut = $2, motif_pause = $3, traitement_debute_le = NULL, maj_le = now(),
              journal = (CASE WHEN jsonb_array_length(journal) >= $5 THEN journal - 0 ELSE journal END) || $4::jsonb
        WHERE id = $1 AND statut <> $2`,
      [id, statut, motif, evenement(texte), JOURNAL_MAX],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function supprimerSequence(
  tenantId: string,
  id: string,
  acces: { userId: string; isManager: boolean },
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `DELETE FROM growth_sequences WHERE id = $1 AND ($2::boolean OR createur = $3)`,
      [id, acces.isManager, acces.userId],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function journaliser(tenantId: string, id: string, texte: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE growth_sequences
          SET journal = (CASE WHEN jsonb_array_length(journal) >= $3 THEN journal - 0 ELSE journal END) || $2::jsonb
        WHERE id = $1`,
      [id, evenement(texte), JOURNAL_MAX],
    );
  });
}

export async function statistiques(tenantId: string): Promise<{
  sequences: number;
  actives: number;
  enCours: number;
  envoyes30j: number;
  repondus: number;
}> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      sequences: string; actives: string; en_cours: string; envoyes: string; repondus: string;
    }>(
      `SELECT (SELECT count(*) FROM growth_sequences)::text AS sequences,
              (SELECT count(*) FROM growth_sequences WHERE statut = 'active')::text AS actives,
              (SELECT count(*) FROM growth_inscrits WHERE statut = 'en_cours')::text AS en_cours,
              (SELECT count(*) FROM growth_envois WHERE envoye_le >= now() - interval '30 days')::text AS envoyes,
              (SELECT count(*) FROM growth_inscrits WHERE statut = 'repondu')::text AS repondus`,
    );
    const r = rows[0];
    return {
      sequences: Number(r?.sequences ?? 0),
      actives: Number(r?.actives ?? 0),
      enCours: Number(r?.en_cours ?? 0),
      envoyes30j: Number(r?.envoyes ?? 0),
      repondus: Number(r?.repondus ?? 0),
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Verrou et découverte — le même mécanisme que MarketSeek
// ═══════════════════════════════════════════════════════════════════════════

export async function prendreVerrou(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE growth_sequences
          SET traitement_debute_le = now()
        WHERE id = $1 AND statut = 'active'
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
      "UPDATE growth_sequences SET traitement_debute_le = NULL, derniere_passe_le = now() WHERE id = $1",
      [id],
    );
  });
}

/** Les séquences actives que personne ne traite, tous clients confondus. */
export async function sequencesATraiter(limite = 20): Promise<Array<{ id: string; tenantId: string }>> {
  const rows = await withAdminRead(async (tx) => {
    const { rows } = await tx.query<{ id: string; tenant_id: string }>(
      `SELECT id, tenant_id
         FROM growth_sequences
        WHERE statut = 'active'
          AND (traitement_debute_le IS NULL
               OR traitement_debute_le < now() - make_interval(mins => $2))
        ORDER BY coalesce(derniere_passe_le, cree_le) ASC
        LIMIT $1`,
      [limite, VERROU_MINUTES],
    );
    return rows;
  });
  return rows.map((r) => ({ id: r.id, tenantId: r.tenant_id }));
}

/** Ce que la passe doit savoir du créateur et du forfait. */
export async function contexteSequence(tenantId: string, id: string): Promise<{
  createur: string | null;
  email: string | null;
  nomComplet: string | null;
  plan: string;
  tenantNom: string;
} | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      createur: string | null; email: string | null; full_name: string | null; plan: string; name: string;
    }>(
      `SELECT s.createur, u.email, u.full_name, t.plan, t.name
         FROM growth_sequences s
         JOIN tenants t ON t.id = s.tenant_id
         LEFT JOIN users u ON u.id = s.createur
        WHERE s.id = $1`,
      [id],
    );
    const r = rows[0];
    if (!r) return null;
    return { createur: r.createur, email: r.email, nomComplet: r.full_name, plan: r.plan, tenantNom: r.name };
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Inscrits
// ═══════════════════════════════════════════════════════════════════════════

export async function inscritsDeSequence(tenantId: string, sequenceId: string, limite = 300): Promise<Inscrit[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneInscrit>(
      `SELECT * FROM growth_inscrits
        WHERE sequence_id = $1
        ORDER BY (statut = 'en_cours') DESC, coalesce(dernier_envoi_le, inscrit_le) DESC
        LIMIT $2`,
      [sequenceId, Math.min(Math.max(limite, 1), 1000)],
    );
    return rows;
  });
  return rows.map(versInscrit);
}

export async function inscritsEnCours(tenantId: string, sequenceId: string): Promise<Inscrit[]> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneInscrit>(
      `SELECT * FROM growth_inscrits WHERE sequence_id = $1 AND statut = 'en_cours' ORDER BY inscrit_le ASC LIMIT 2000`,
      [sequenceId],
    );
    return rows;
  });
  return rows.map(versInscrit);
}

export async function emailsInscrits(tenantId: string, sequenceId: string): Promise<Set<string>> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      "SELECT email FROM growth_inscrits WHERE sequence_id = $1",
      [sequenceId],
    );
    return rows;
  });
  return new Set(rows.map((r) => r.email));
}

export async function inscritsDus(
  tenantId: string,
  sequenceId: string,
  maintenant: Date,
  limite: number,
): Promise<Inscrit[]> {
  if (limite <= 0) return [];
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneInscrit>(
      `SELECT * FROM growth_inscrits
        WHERE sequence_id = $1 AND statut = 'en_cours'
          AND prochaine_le IS NOT NULL AND prochaine_le <= $2
        ORDER BY prochaine_le ASC
        LIMIT $3`,
      [sequenceId, maintenant, limite],
    );
    return rows;
  });
  return rows.map(versInscrit);
}

/**
 * Inscrit un destinataire — sauf s'il l'est déjà, ou s'il s'est désinscrit.
 *
 * ⚠️  La désinscription est vérifiée DANS L'INSERTION, pas avant : entre une
 *     lecture et une écriture, quelqu'un peut cliquer sur le lien.
 */
export async function inscrire(
  tenantId: string,
  sequenceId: string,
  d: Destinataire,
  prochaineLe: Date,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      // ⚠️  CHAQUE PARAMÈTRE EST TYPÉ EXPLICITEMENT, et ce n'est pas de la
      //     coquetterie. Dans un `SELECT` sans `FROM`, PostgreSQL déduit le
      //     type d'un paramètre de son usage : `$2` servait à la fois de valeur
      //     insérée (déduite `text`) et de comparaison avec `x.email`
      //     (`varchar`), d'où « inconsistent types deduced for parameter $2 »
      //     — et l'inscription échouait à CHAQUE passe, pour tout le monde.
      //     Le moteur ne pouvait donc inscrire personne. Trouvé au premier
      //     essai réel, le 7 septembre 2026 : aucun test ne l'avait vu, aucune
      //     relecture non plus.
      `INSERT INTO growth_inscrits
         (tenant_id, sequence_id, email, nom, entreprise, ref_doctype, ref_nom, donnees, prochaine_le, journal)
       SELECT app_current_tenant(), $1::uuid, $2::varchar, $3::varchar, $4::varchar,
              $5::varchar, $6::varchar, $7::jsonb, $8::timestamptz, $9::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM growth_desinscriptions x
           WHERE x.tenant_id = app_current_tenant() AND x.email = $2::varchar
        )
       ON CONFLICT (sequence_id, email) DO NOTHING`,
      [
        sequenceId, d.email, d.nom.slice(0, 200), d.entreprise.slice(0, 200),
        d.refDoctype, d.refNom, JSON.stringify(d.donnees), prochaineLe,
        evenement(`Inscrit depuis ${d.refDoctype} ${d.refNom}.`),
      ],
    );
    return (rowCount ?? 0) > 0;
  });
}

export async function noterEnvoi(
  tenantId: string,
  p: {
    sequenceId: string;
    inscrit: Inscrit;
    communication: string | null;
    prochaineLe: Date | null;
    derniere: boolean;
  },
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO growth_envois (tenant_id, sequence_id, inscrit_id, etape, email, communication)
       VALUES (app_current_tenant(), $1, $2, $3, $4, $5)`,
      [p.sequenceId, p.inscrit.id, p.inscrit.etape, p.inscrit.email, p.communication],
    );
    await tx.query(
      `UPDATE growth_inscrits
          SET etape = etape + 1, tentatives = 0, dernier_envoi_le = now(),
              prochaine_le = $2, statut = $3, motif = $4,
              journal = (CASE WHEN jsonb_array_length(journal) >= $6 THEN journal - 0 ELSE journal END) || $5::jsonb
        WHERE id = $1`,
      [
        p.inscrit.id,
        p.derniere ? null : p.prochaineLe,
        p.derniere ? "termine" : "en_cours",
        p.derniere ? "Tous les messages ont été envoyés." : null,
        evenement(`Message ${p.inscrit.etape + 1} envoyé.`),
        JOURNAL_MAX,
      ],
    );
  });
}

export async function noterEchecEnvoi(tenantId: string, inscritId: string, motif: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ tentatives: number }>(
      `UPDATE growth_inscrits
          SET tentatives = tentatives + 1,
              statut = CASE WHEN tentatives + 1 >= $3 THEN 'echec' ELSE statut END,
              motif = $2,
              journal = (CASE WHEN jsonb_array_length(journal) >= $5 THEN journal - 0 ELSE journal END) || $4::jsonb
        WHERE id = $1 AND statut = 'en_cours'
        RETURNING tentatives`,
      [inscritId, motif.slice(0, 400), TENTATIVES_ENVOI_MAX, evenement(`Envoi impossible : ${motif}`), JOURNAL_MAX],
    );
    return (rows[0]?.tentatives ?? 0) >= TENTATIVES_ENVOI_MAX;
  });
}

export async function arreterInscrit(
  tenantId: string,
  inscritId: string,
  statut: "repondu" | "arrete" | "desinscrit" | "termine",
  motif: string,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE growth_inscrits
          SET statut = $2, motif = $3, prochaine_le = NULL,
              journal = (CASE WHEN jsonb_array_length(journal) >= $5 THEN journal - 0 ELSE journal END) || $4::jsonb
        WHERE id = $1 AND statut = 'en_cours'`,
      [inscritId, statut, motif.slice(0, 400), evenement(motif), JOURNAL_MAX],
    );
  });
}

/** Messages partis aujourd'hui (heure de Paris) pour cette séquence. */
export async function envoyesAujourdhui(tenantId: string, sequenceId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM growth_envois
        WHERE sequence_id = $1
          AND envoye_le >= (date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2)`,
      [sequenceId, FUSEAU],
    );
    return Number(rows[0]?.n ?? 0);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Désinscriptions
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Retire une adresse de toutes les séquences de l'entreprise, pour toujours.
 *
 * Appelée avec le tenant lu dans le JETON, sans session : le contexte RLS est
 * posé par `withTenant`, et l'écriture ne touche que cette entreprise.
 */
export async function desinscrire(tenantId: string, email: string, sequenceId: string | null): Promise<void> {
  const adresse = email.trim().toLowerCase();
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO growth_desinscriptions (tenant_id, email, sequence_id)
       VALUES (app_current_tenant(), $1, $2)
       ON CONFLICT (tenant_id, email) DO NOTHING`,
      [adresse, sequenceId],
    );
    await tx.query(
      `UPDATE growth_inscrits
          SET statut = 'desinscrit', motif = 'A demandé à ne plus recevoir de messages.', prochaine_le = NULL,
              journal = (CASE WHEN jsonb_array_length(journal) >= $3 THEN journal - 0 ELSE journal END) || $2::jsonb
        WHERE email = $1 AND statut = 'en_cours'`,
      [adresse, evenement("A demandé à ne plus recevoir de messages."), JOURNAL_MAX],
    );
  });
}

export async function desinscrits(tenantId: string): Promise<Set<string>> {
  const rows = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ email: string }>("SELECT email FROM growth_desinscriptions");
    return rows;
  });
  return new Set(rows.map((r) => r.email));
}
