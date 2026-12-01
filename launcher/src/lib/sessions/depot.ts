import "server-only";

import { mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { randomUUID } from "node:crypto";

import { withTenant } from "@/lib/db/tenant";
import {
  peutLire,
  peutEcrire,
  peutSupprimer,
  type AccesSessions,
} from "@/lib/sessions/visibilite";
import type { SegmentTranscrit } from "@/lib/sessions/mistral-audio";
import type { TypeSession } from "@/config/sessions";

/**
 * Sessions IA — persistance et stockage audio.
 *
 * ── Deux supports, une seule vérité ─────────────────────────────────────────
 *
 * Le texte va en base (sous RLS) ; l'audio va sur un volume disque. La ligne
 * porte le CHEMIN RELATIF du fichier, jamais un chemin absolu : le point de
 * montage diffère entre développement et production, et des chemins absolus en
 * base rendraient la base non transportable.
 *
 * ── Le chemin contient le tenant, et c'est un garde-fou ─────────────────────
 *
 * `<tenant_id>/<uuid>.<ext>`. La RLS empêche déjà de lire la ligne d'un autre
 * client ; le préfixe rend en plus visible, à l'inspection du disque, à qui
 * appartient un fichier — et permet de tout purger d'un coup à la suppression
 * d'un espace.
 */

export type StatutSession =
  | "brouillon"
  | "transcription"
  | "analyse"
  | "terminee"
  | "echec";

export interface Locuteur {
  id: string;
  nom?: string;
  tempsMs: number;
}

export interface SessionIa {
  id: string;
  titre: string;
  type: TypeSession;
  statut: StatutSession;
  audioMime: string | null;
  audioOctets: number | null;
  dureeMs: number | null;
  langue: string | null;
  transcription: string | null;
  segments: SegmentTranscrit[];
  locuteurs: Locuteur[];
  rapport: Record<string, unknown> | null;
  creditsDebites: number;
  erreur: string | null;
  auteur: string | null;
  /** Identifiant de l'auteur — sert aux gardes, jamais à l'affichage. */
  userId: string | null;
  visibilite: "privee" | "entreprise";
  sujetUserId: string | null;
  creeLe: string;
  majLe: string;
}

/** Racine du volume audio. Surchargée en production par la variable. */
const RACINE_AUDIO = process.env.SESSIONS_AUDIO_DIR?.trim() || "/data/sessions";

interface LigneSession {
  id: string;
  titre: string;
  type: TypeSession;
  statut: StatutSession;
  audio_mime: string | null;
  audio_octets: string | null;
  duree_ms: number | null;
  langue: string | null;
  transcription: string | null;
  segments: SegmentTranscrit[] | null;
  locuteurs: Locuteur[] | null;
  rapport: Record<string, unknown> | null;
  credits_debites: number;
  erreur: string | null;
  user_id: string | null;
  visibilite: string;
  sujet_user_id: string | null;
  auteur: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Ce que la LISTE ramène — et rien de plus.
 *
 * ⚠️  Une seule projection servait les deux usages. La liste ramenait donc la
 *     transcription, les segments horodatés et le compte-rendu COMPLETS de
 *     chaque session — jusqu'à 200 lignes sur « Toutes les sessions ». Et
 *     `ListeSessions` étant un composant client, tout cela était sérialisé et
 *     envoyé au NAVIGATEUR, pour afficher un titre et une date.
 *
 *     Scinder les deux projections est ce qui finance le filtre de visibilité
 *     ajouté ensuite : on retire des mégaoctets pour ajouter une condition.
 *
 *     C'est aussi une mesure de sécurité en soi — après cette scission, le
 *     contenu d'une session ne sort de la base qu'à DEUX endroits : la fiche et
 *     l'audio. La surface à garder passe de douze appels à deux.
 */
const COLONNES_LISTE = `s.id, s.titre, s.type, s.statut, s.duree_ms,
       s.credits_debites, s.created_at, s.updated_at, u.full_name AS auteur`;

/** Ce que la FICHE ramène : le résumé, plus tout le contenu. */
const COLONNES_FICHE = `${COLONNES_LISTE}, s.user_id, s.visibilite, s.sujet_user_id,
       s.audio_mime, s.audio_octets, s.langue,
       s.transcription, s.segments, s.locuteurs, s.rapport, s.erreur`;

function versSession(l: LigneSession): SessionIa {
  return {
    id: l.id,
    titre: l.titre,
    type: l.type,
    statut: l.statut,
    audioMime: l.audio_mime,
    // `bigint` revient en chaîne du pilote : le convertir ici évite que
    // l'affichage additionne des chaînes plus loin.
    audioOctets: l.audio_octets === null ? null : Number(l.audio_octets),
    dureeMs: l.duree_ms,
    langue: l.langue,
    transcription: l.transcription,
    segments: l.segments ?? [],
    locuteurs: l.locuteurs ?? [],
    rapport: l.rapport,
    creditsDebites: l.credits_debites,
    erreur: l.erreur,
    auteur: l.auteur,
    userId: l.user_id,
    visibilite: l.visibilite as "privee" | "entreprise",
    sujetUserId: l.sujet_user_id,
    creeLe: l.created_at.toISOString(),
    majLe: l.updated_at.toISOString(),
  };
}

/**
 * Ce qu'une liste affiche d'une session. JAMAIS son contenu.
 *
 * Type distinct de `SessionIa`, et c'est volontaire : le compilateur refuse
 * alors qu'un écran de liste réclame une transcription. La règle tient toute
 * seule, sans qu'on ait à s'en souvenir.
 */
export interface ResumeSession {
  id: string;
  titre: string;
  type: string;
  statut: string;
  dureeMs: number | null;
  creditsDebites: number;
  auteur: string | null;
  creeLe: string;
  majLe: string;
}

function versResume(l: LigneSession): ResumeSession {
  return {
    id: l.id,
    titre: l.titre,
    type: l.type,
    statut: l.statut,
    dureeMs: l.duree_ms,
    creditsDebites: l.credits_debites,
    auteur: l.auteur,
    creeLe: l.created_at.toISOString(),
    majLe: l.updated_at.toISOString(),
  };
}

/** Sessions du tenant, les plus récentes d'abord. */
export async function listerSessions(
  tenantId: string,
  acces: AccesSessions,
  limite = 50,
): Promise<ResumeSession[]> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneSession>(
      `SELECT ${COLONNES_LISTE}
         FROM ia_sessions s
         LEFT JOIN users u ON u.id = s.user_id
        WHERE ${peutLire(acces, 2)}
        ORDER BY s.created_at DESC
        LIMIT $1`,
      [limite, acces.userId],
    );
    return rows;
  });
  return lignes.map(versResume);
}

export async function lireSession(
  tenantId: string,
  acces: AccesSessions,
  id: string,
): Promise<SessionIa | null> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneSession>(
      `SELECT ${COLONNES_FICHE}
         FROM ia_sessions s
         LEFT JOIN users u ON u.id = s.user_id
        WHERE s.id = $1 AND ${peutLire(acces, 2)}`,
      [id, acces.userId],
    );
    return rows;
  });
  return lignes[0] ? versSession(lignes[0]) : null;
}

/**
 * Réglages de visibilité de l'entreprise, posés par le Dirigeant.
 *
 * Lus à la CRÉATION, jamais reçus du navigateur : c'est la règle de
 * l'entreprise, pas une préférence de l'appelant.
 */
export async function reglagesVisibilite(tenantId: string): Promise<{
  parType: Record<TypeSession, "privee" | "entreprise">;
  imposee: boolean;
}> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      sessions_visibilite_reunion: "privee" | "entreprise";
      sessions_visibilite_entretien: "privee" | "entreprise";
      sessions_visibilite_audit: "privee" | "entreprise";
      sessions_visibilite_imposee: boolean;
    }>(
      `SELECT sessions_visibilite_reunion, sessions_visibilite_entretien,
              sessions_visibilite_audit, sessions_visibilite_imposee
         FROM tenants WHERE id = $1`,
      [tenantId],
    );
    const l = rows[0];
    return {
      parType: {
        reunion: l?.sessions_visibilite_reunion ?? "entreprise",
        // Le défaut du défaut : un entretien est privé. Se tromper dans ce
        // sens-là ne blesse personne ; l'inverse expose une évaluation.
        entretien: l?.sessions_visibilite_entretien ?? "privee",
        audit: l?.sessions_visibilite_audit ?? "entreprise",
      },
      imposee: l?.sessions_visibilite_imposee ?? false,
    };
  });
}

export async function creerSession(params: {
  tenantId: string;
  userId: string;
  titre: string;
  type: TypeSession;
  visibilite: "privee" | "entreprise";
  /** Personne dont la session PARLE — un entretien. Distincte de l'auteur. */
  sujetUserId?: string | null;
}): Promise<string> {
  return withTenant(params.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO ia_sessions
         (tenant_id, user_id, titre, type, statut, consentement_le, visibilite, sujet_user_id)
       VALUES ($1, $2, $3, $4, 'brouillon', now(), $5, $6)
       RETURNING id`,
      [
        params.tenantId,
        params.userId,
        params.titre,
        params.type,
        params.visibilite,
        params.sujetUserId ?? null,
      ],
    );
    return rows[0].id;
  });
}

/**
 * Compteurs du tableau de bord, en une requête.
 *
 * ⚠️  Le PRÉDICAT S'APPLIQUE AUSSI ICI. Un comptage non filtré fuit sans montrer
 *     de contenu : un salarié qui lit « 12 sessions » alors qu'il en voit 9 sait
 *     que trois réunions privées existent, et la vignette « par usage » lui
 *     dirait combien d'entretiens ont été enregistrés cette semaine.
 *
 *     Le filtre est gratuit : l'index posé par la migration 030 porte les trois
 *     colonnes du prédicat en `INCLUDE`, et l'agrégat devient un parcours
 *     d'index seul — là où il faisait un parcours COMPLET de la table.
 */
export async function statistiques(
  tenantId: string,
  acces: AccesSessions,
): Promise<{
  total: number;
  terminees: number;
  enCours: number;
  /** Minutes d'audio traitées. `0` seulement s'il n'y en a aucune. */
  minutesAudio: number;
  /** Vrai s'il existe de l'audio, mais moins d'une minute au total. */
  moinsDUneMinute: boolean;
  parType: Record<string, number>;
}> {
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      type: string;
      statut: string;
      n: string;
      ms: string | null;
    }>(
      `SELECT s.type, s.statut, count(*) AS n, sum(coalesce(s.duree_ms, 0)) AS ms
         FROM ia_sessions s
        WHERE ${peutLire(acces, 1)}
        GROUP BY s.type, s.statut`,
      [acces.userId],
    );
    return rows;
  });

  let total = 0;
  let terminees = 0;
  let enCours = 0;
  let ms = 0;
  const parType: Record<string, number> = {};

  for (const l of lignes) {
    const n = Number(l.n);
    total += n;
    ms += Number(l.ms ?? 0);
    parType[l.type] = (parType[l.type] ?? 0) + n;
    if (l.statut === "terminee") terminees += n;
    if (l.statut === "transcription" || l.statut === "analyse") enCours += n;
  }

  // `Math.round` affichait « 0 min » pour une session de quarante secondes :
  // le client, lui, vient d'en enregistrer une et croit que rien n'a été traité.
  // On distingue donc « rien » de « moins d'une minute ».
  return {
    total,
    terminees,
    enCours,
    minutesAudio: Math.floor(ms / 60000),
    moinsDUneMinute: ms > 0 && ms < 60000,
    parType,
  };
}

// ── Audio ───────────────────────────────────────────────────────────────────

/** Extension déduite du type MIME. Liste fermée, alignée sur `AUDIO_MIMES`. */
function extensionPour(mime: string): string {
  const table: Record<string, string> = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/flac": "flac",
  };
  return table[mime] ?? "bin";
}

/**
 * Écrit l'audio sur le volume et renvoie son chemin relatif.
 *
 * Le nom du fichier est un UUID que NOUS tirons : reprendre celui fourni par le
 * navigateur laisserait l'utilisateur choisir un chemin (`../../etc/…`).
 */
export async function ecrireAudio(
  tenantId: string,
  sessionId: string,
  contenu: Buffer,
  mime: string,
): Promise<string> {
  const relatif = `${tenantId}/${sessionId}-${randomUUID()}.${extensionPour(mime)}`;
  const absolu = cheminAbsolu(relatif);
  await mkdir(dirname(absolu), { recursive: true });
  await writeFile(absolu, contenu);
  return relatif;
}

/**
 * Chemin absolu d'un fichier du dépôt, avec garde anti-traversée.
 *
 * Le chemin vient de la base, donc en principe de nous — mais une injection ou
 * une migration bâclée pourrait y glisser `..`. La vérification coûte une
 * comparaison de chaînes et ferme définitivement la question.
 */
export function cheminAbsolu(relatif: string): string {
  const absolu = normalize(join(RACINE_AUDIO, relatif));
  if (!absolu.startsWith(normalize(RACINE_AUDIO) + "/")) {
    throw new Error("Chemin audio hors du dépôt.");
  }
  return absolu;
}

export async function lireAudio(relatif: string): Promise<Buffer> {
  return readFile(cheminAbsolu(relatif));
}

/** La taille de l'enregistrement, sans le lire. */
export async function tailleAudio(relatif: string): Promise<number> {
  return (await stat(cheminAbsolu(relatif))).size;
}

/**
 * Une PLAGE de l'enregistrement, bornes incluses.
 *
 * ⚠️  Lue à sa place sur le disque, et non découpée dans le fichier entier : un
 *     lecteur qui avance par morceaux — Safari le fait — relirait sinon vingt
 *     mégaoctets pour en rendre deux cents kilo-octets, à chaque morceau.
 */
export async function lirePlageAudio(relatif: string, debut: number, fin: number): Promise<Buffer> {
  const fichier = await open(cheminAbsolu(relatif), "r");
  try {
    const longueur = fin - debut + 1;
    const tampon = Buffer.alloc(longueur);
    const { bytesRead } = await fichier.read(tampon, 0, longueur, debut);
    return bytesRead === longueur ? tampon : tampon.subarray(0, bytesRead);
  } finally {
    await fichier.close();
  }
}

export async function supprimerAudio(relatif: string | null): Promise<void> {
  if (!relatif) return;
  try {
    await unlink(cheminAbsolu(relatif));
  } catch (err) {
    // Fichier déjà absent : l'objectif est atteint. Une erreur ici ne doit pas
    // empêcher la suppression de la ligne, sans quoi la session deviendrait
    // impossible à effacer.
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("[sessions] suppression audio impossible", err);
    }
  }
}

/**
 * Ce qu'il faut pour servir l'audio : son chemin et son type, sous le prédicat
 * de LECTURE.
 *
 * ⚠️  Cette fonction remplace `cheminAudio`, qui faisait sa propre requête
 *     `WHERE id = $1` sans aucun prédicat. La route audio n'était correcte que
 *     parce qu'elle appelait `lireSession` juste avant — un couplage INVISIBLE.
 *     Quiconque aurait supprimé cet appel « pour économiser une requête »
 *     aurait ouvert l'audio de toutes les sessions privées de l'entreprise.
 *
 *     Ici la garde est DANS la requête, et l'appel unique remplace les deux :
 *     la sécurité s'ajoute en retirant un aller-retour.
 */
export async function audioDeSession(
  tenantId: string,
  acces: AccesSessions,
  id: string,
): Promise<{
  chemin: string;
  mime: string | null;
  /** Pour la trace, sans payer une lecture complète de la fiche. */
  titre: string;
  userId: string | null;
} | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      audio_chemin: string | null;
      audio_mime: string | null;
      titre: string;
      user_id: string | null;
    }>(
      `SELECT s.audio_chemin, s.audio_mime, s.titre, s.user_id
         FROM ia_sessions s
        WHERE s.id = $1 AND ${peutLire(acces, 2)}`,
      [id, acces.userId],
    );
    const l = rows[0];
    return l?.audio_chemin
      ? { chemin: l.audio_chemin, mime: l.audio_mime, titre: l.titre, userId: l.user_id }
      : null;
  });
}

/**
 * Prend le verrou de traitement, ou refuse.
 *
 * ── Pourquoi un UPDATE conditionnel, et non un SELECT puis un UPDATE ────────
 *
 * Deux requêtes laisseraient une fenêtre entre la lecture et l'écriture : deux
 * traitements simultanés y liraient tous deux « libre ». Un `UPDATE … WHERE`
 * est atomique — PostgreSQL sérialise les écritures sur la même ligne, et le
 * second obtient `rowCount = 0`.
 *
 * Le verrou se PÉRIME au-delà de dix minutes : un serveur redémarré en plein
 * traitement laisserait sinon la session bloquée à jamais, sans aucun moyen de
 * la reprendre.
 *
 * ⚠️  C'EST AUSSI LA PORTE DU TRAITEMENT. Le prédicat d'écriture est posé ICI,
 *     et tout ce qui suit — transcription, analyse, enregistrement du rapport,
 *     enregistrement d'un échec — n'est atteignable qu'après l'avoir franchie.
 *     Ces fonctions-là n'ont donc pas besoin de leur propre garde.
 *
 *     Ne JAMAIS appeler `enregistrerTranscription`, `enregistrerRapport` ou
 *     `enregistrerEchec` depuis un chemin qui n'a pas pris ce verrou : elles
 *     écriraient sans aucun contrôle d'accès.
 */
export async function prendreVerrouTraitement(
  tenantId: string,
  acces: AccesSessions,
  id: string,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE ia_sessions AS s
          SET traitement_debute_le = now(), updated_at = now()
        WHERE s.id = $1
          AND ${peutEcrire(acces, 2)}
          AND (s.traitement_debute_le IS NULL
               OR s.traitement_debute_le < now() - interval '10 minutes')`,
      [id, acces.userId],
    );
    return (rowCount ?? 0) > 0;
  });
}

/** Rend le verrou, quel que soit l'issue du traitement. */
export async function rendreVerrouTraitement(tenantId: string, id: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE ia_sessions SET traitement_debute_le = NULL WHERE id = $1`,
      [id],
    );
  });
}

/**
 * Consigne un geste sensible sur une session.
 *
 * ── Ce qui est consigné, et ce qui ne l'est pas ─────────────────────────────
 *
 * Trois gestes seulement : un Dirigeant qui LIT ou ÉCOUTE une session qu'il n'a
 * pas créée, et toute SUPPRESSION. Journaliser chaque ouverture produirait un
 * volume que personne ne relirait — donc un journal qu'on n'ouvre pas, ce qui
 * est pire qu'aucun journal : on se croit couvert.
 *
 * ⚠️  N'ÉCHOUE JAMAIS vers l'appelant. Un journal indisponible ne doit pas
 *     empêcher un Dirigeant de lire un document de son entreprise — la trace
 *     est un contrepoids, pas une condition. L'échec est journalisé côté
 *     serveur, où il se voit.
 */
export async function consignerAcces(params: {
  tenantId: string;
  sessionId: string;
  titre: string;
  userId: string;
  auteur: string | null;
  geste: "lecture_dirigeant" | "ecoute_dirigeant" | "suppression";
}): Promise<void> {
  try {
    await withTenant(params.tenantId, async (tx) => {
      await tx.query(
        `INSERT INTO ia_session_acces
           (tenant_id, session_id, titre, user_id, auteur, geste)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          params.tenantId,
          params.sessionId,
          params.titre.slice(0, 200),
          params.userId,
          params.auteur?.slice(0, 200) ?? null,
          params.geste,
        ],
      );
    });
  } catch (err) {
    console.error("[sessions] trace d'accès non consignée", err);
  }
}

/**
 * Titre d'une séance, lu sous le prédicat de SUPPRESSION.
 *
 * Sert uniquement à la trace : un Dirigeant peut supprimer un coffre sans
 * pouvoir le lire, et une trace « (session supprimée) » sans titre ne dit plus
 * de quoi elle parle — ce que la migration 031 recopie le titre pour éviter.
 */
export async function titrePourSuppression(
  tenantId: string,
  acces: AccesSessions,
  id: string,
): Promise<string | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ titre: string }>(
      `SELECT s.titre FROM ia_sessions s
        WHERE s.id = $1 AND ${peutSupprimer(acces, 2)}`,
      [id, acces.userId],
    );
    return rows[0]?.titre ?? null;
  });
}

/** Les gestes consignés, du plus récent au plus ancien. */
export async function journalAcces(
  tenantId: string,
  limite = 100,
): Promise<
  {
    titre: string | null;
    auteur: string | null;
    geste: string;
    faitLe: string;
    sessionId: string | null;
  }[]
> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{
      titre: string | null;
      auteur: string | null;
      geste: string;
      fait_le: Date;
      session_id: string | null;
    }>(
      `SELECT titre, auteur, geste, fait_le, session_id
         FROM ia_session_acces
        ORDER BY fait_le DESC
        LIMIT $1`,
      [limite],
    );
    return rows.map((l) => ({
      titre: l.titre,
      auteur: l.auteur,
      geste: l.geste,
      faitLe: l.fait_le.toISOString(),
      sessionId: l.session_id,
    }));
  });
}

/** Réglages de visibilité modifiés par le Dirigeant. */
export async function enregistrerReglagesVisibilite(
  tenantId: string,
  r: {
    reunion: "privee" | "entreprise";
    entretien: "privee" | "entreprise";
    audit: "privee" | "entreprise";
    imposee: boolean;
  },
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE tenants
          SET sessions_visibilite_reunion = $2,
              sessions_visibilite_entretien = $3,
              sessions_visibilite_audit = $4,
              sessions_visibilite_imposee = $5
        WHERE id = $1`,
      [tenantId, r.reunion, r.entretien, r.audit, r.imposee],
    );
  });
}

/**
 * Entretiens encore visibles par toute l'entreprise, en DEUX populations.
 *
 * ⚠️  La distinction n'est pas cosmétique. Un entretien qu'un salarié a
 *     enregistré SUR LUI-MÊME devient un « coffre » dès qu'il passe en privé —
 *     donc définitivement illisible par le Dirigeant, sans aucun chemin de
 *     retour dans le produit. Lui montrer un total unique lui ferait perdre
 *     l'accès à des documents sans qu'il l'ait su.
 */
export async function entretiensPartages(tenantId: string): Promise<{
  total: number;
  /** Ceux que le Dirigeant ne pourra plus lire ensuite. */
  deviendraientCoffres: number;
}> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: string; coffres: string }>(
      `SELECT count(*) AS n,
              count(*) FILTER (
                WHERE sujet_user_id IS NOT NULL AND sujet_user_id = user_id
              ) AS coffres
         FROM ia_sessions
        WHERE type = 'entretien' AND visibilite = 'entreprise'`,
    );
    return {
      total: Number(rows[0]?.n ?? 0),
      deviendraientCoffres: Number(rows[0]?.coffres ?? 0),
    };
  });
}

/**
 * Repasse en privé les entretiens déjà enregistrés.
 *
 * Proposé au Dirigeant, jamais fait d'office : basculer sans le lui demander
 * retirerait à des managers l'accès à des documents qu'ils utilisent peut-être.
 *
 * ⚠️  EXCLUT les séances qu'un salarié a enregistrées sur lui-même. Les basculer
 *     en fabriquerait des « coffres » — définitivement hors d'atteinte du
 *     Dirigeant, sans aucun chemin de retour dans le produit. Un geste de mise
 *     en conformité ne doit pas retirer un accès de façon irréversible, à plus
 *     forte raison sans que celui qui clique l'ait demandé.
 *
 *     Ces séances-là relèvent d'une conversation avec l'intéressé, pas d'un
 *     UPDATE de masse.
 */
export async function passerEntretiensEnPrive(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE ia_sessions SET visibilite = 'privee', updated_at = now()
        WHERE type = 'entretien' AND visibilite = 'entreprise'
          AND NOT (sujet_user_id IS NOT NULL AND sujet_user_id = user_id)`,
    );
    return rowCount ?? 0;
  });
}

// ── Transitions d'état ──────────────────────────────────────────────────────

export async function enregistrerAudio(params: {
  tenantId: string;
  id: string;
  chemin: string;
  mime: string;
  octets: number;
  acces: AccesSessions;
}): Promise<void> {
  await withTenant(params.tenantId, async (tx) => {
    await tx.query(
      `UPDATE ia_sessions AS s
          SET audio_chemin = $2, audio_mime = $3, audio_octets = $4,
              statut = 'transcription', erreur = NULL, updated_at = now()
        WHERE s.id = $1 AND ${peutEcrire(params.acces, 5)}`,
      [params.id, params.chemin, params.mime, params.octets, params.acces.userId],
    );
  });
}

export async function enregistrerTranscription(params: {
  tenantId: string;
  id: string;
  texte: string;
  langue: string | null;
  segments: SegmentTranscrit[];
  locuteurs: Locuteur[];
  dureeMs: number;
}): Promise<void> {
  await withTenant(params.tenantId, async (tx) => {
    await tx.query(
      `UPDATE ia_sessions
          SET transcription = $2, langue = $3, segments = $4::jsonb,
              locuteurs = $5::jsonb, duree_ms = $6,
              statut = 'analyse', erreur = NULL, updated_at = now()
        WHERE id = $1`,
      [
        params.id,
        params.texte,
        params.langue,
        JSON.stringify(params.segments),
        JSON.stringify(params.locuteurs),
        params.dureeMs,
      ],
    );
  });
}

export async function enregistrerRapport(params: {
  tenantId: string;
  id: string;
  rapport: Record<string, unknown>;
  creditsDebites: number;
}): Promise<void> {
  await withTenant(params.tenantId, async (tx) => {
    await tx.query(
      `UPDATE ia_sessions
          SET rapport = $2::jsonb, credits_debites = credits_debites + $3,
              statut = 'terminee', erreur = NULL, updated_at = now()
        WHERE id = $1`,
      [params.id, JSON.stringify(params.rapport), params.creditsDebites],
    );
  });
}

export async function enregistrerEchec(
  tenantId: string,
  id: string,
  message: string,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE ia_sessions
          SET statut = 'echec', erreur = $2, updated_at = now()
        WHERE id = $1`,
      [id, message.slice(0, 500)],
    );
  });
}

/** Renomme les locuteurs (« speaker_1 » → « Marie »). */
export async function renommerLocuteurs(
  tenantId: string,
  acces: AccesSessions,
  id: string,
  noms: Record<string, string>,
): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    // La LECTURE des locuteurs porte déjà le prédicat d'écriture : nommer les
    // intervenants d'une réunion, c'est la modifier. Un collègue pouvait
    // renommer les participants de l'entretien annuel d'un autre.
    const { rows } = await tx.query<{ locuteurs: Locuteur[] | null }>(
      `SELECT s.locuteurs FROM ia_sessions s
        WHERE s.id = $1 AND ${peutEcrire(acces, 2)}`,
      [id, acces.userId],
    );
    const actuels = rows[0]?.locuteurs ?? [];
    const majs = actuels.map((l) => {
      const nom = noms[l.id]?.trim();
      // Chaîne vide = retour à l'identifiant technique, pas un nom vide.
      return nom ? { ...l, nom } : { id: l.id, tempsMs: l.tempsMs };
    });
    await tx.query(
      `UPDATE ia_sessions AS s SET locuteurs = $2::jsonb, updated_at = now()
        WHERE s.id = $1 AND ${peutEcrire(acces, 3)}`,
      [id, JSON.stringify(majs), acces.userId],
    );
  });
}

export async function supprimerSession(
  tenantId: string,
  acces: AccesSessions,
  id: string,
): Promise<boolean> {
  // Le chemin est relu SOUS le prédicat de suppression, et non de lecture : le
  // Dirigeant peut purger un coffre sans avoir le droit de l'écouter.
  const chemin = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ audio_chemin: string | null }>(
      `SELECT s.audio_chemin FROM ia_sessions s
        WHERE s.id = $1 AND ${peutSupprimer(acces, 2)}`,
      [id, acces.userId],
    );
    return rows[0]?.audio_chemin ?? null;
  });
  const supprimee = await withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `DELETE FROM ia_sessions AS s WHERE s.id = $1 AND ${peutSupprimer(acces, 2)}`,
      [id, acces.userId],
    );
    return (rowCount ?? 0) > 0;
  });
  // Le fichier part APRÈS la ligne : si la suppression en base échoue, on ne
  // veut pas d'une session qui pointe sur un audio disparu.
  if (supprimee) await supprimerAudio(chemin);
  return supprimee;
}
