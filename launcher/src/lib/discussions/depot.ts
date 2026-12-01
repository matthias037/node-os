import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { exceptionsDeParticipants, lireParticipants, normaliserTitre, participantsDe, type ExceptionCalculee } from "@/lib/discussions/participants";
import {
  DROITS_DE_SALON,
  DROITS_PAR_DEFAUT,
  PERMISSIONS,
  accordable,
  droitsDansSalon,
  droitsDeBase,
  normaliserDroits,
  possede,
  type ContexteDroits,
  type Exception,
} from "@/lib/discussions/permissions";
import {
  LONGUEUR_MESSAGE_MAX,
  LONGUEUR_SUJET_MAX,
  estCouleur,
  normaliserContenu,
  normaliserNomRole,
  normaliserNomSalon,
} from "@/lib/discussions/validation";

/**
 * NØDE Discussions — tout ce qui lit ou écrit la base.
 *
 * ── Trois règles tenues par CHAQUE fonction ─────────────────────────────────
 *
 * 1. Les droits sont recalculés à chaque appel, dans la même transaction que
 *    l'écriture. Aucun droit n'est lu depuis la session ni gardé en mémoire :
 *    un rôle retiré prend effet à la requête suivante.
 *
 * 2. Un salon qu'on ne voit pas répond 404, jamais 403. Un 403 confirmerait
 *    qu'il existe — et son nom se devine souvent (#direction, #licenciements).
 *
 * 3. Toute écriture visible émet un événement DANS SA transaction (`emettre`).
 *    La notification PostgreSQL part à la validation, pas avant : une écriture
 *    annulée ne produit jamais d'événement fantôme.
 */

type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];

/** Le canal PostgreSQL écouté par la passerelle. */
export const CANAL_DISCUSSIONS = "discussions";

/** Au-delà, la reprise ne rejoue pas : l'écran relit son état entier. */
export const LIMITE_REPRISE = 500;

const TAILLE_PAGE = 50;

export interface Acteur {
  tenantId: string;
  userId: string;
  isManager: boolean;
}

/**
 * Un refus expliqué. Les routes le traduisent tel quel en réponse HTTP.
 *
 * ⚠️  Champs déclarés, pas de propriétés de paramètre : Node exécute ce module
 *     par simple effacement des types (tests, essais hors Next), et une
 *     propriété de paramètre n'est pas effaçable.
 */
export class DiscussionRefusee extends Error {
  readonly statut: number;
  readonly code: string;

  constructor(statut: number, code: string, message: string) {
    super(message);
    this.name = "DiscussionRefusee";
    this.statut = statut;
    this.code = code;
  }
}

function introuvable(quoi = "Ce salon"): DiscussionRefusee {
  return new DiscussionRefusee(404, "introuvable", `${quoi} n'existe pas, ou vous n'y avez pas accès.`);
}

function interdit(message: string): DiscussionRefusee {
  return new DiscussionRefusee(403, "interdit", message);
}

function invalide(code: string, message: string): DiscussionRefusee {
  return new DiscussionRefusee(400, code, message);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filtre AVANT la base : un identifiant mal formé ferait lever PostgreSQL
 * (« invalid input syntax for type uuid »), c'est-à-dire une erreur 500 là où
 * la bonne réponse est « introuvable ».
 */
export function estUuid(valeur: unknown): valeur is string {
  return typeof valeur === "string" && UUID.test(valeur);
}

function estDoublon(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23505";
}

/* ─────────────────────────────── Ce qui est rendu ─────────────────────────── */

export interface Salon {
  id: string;
  nom: string;
  /** Le nom écrit comme on parle (« Chantier Dupont »). Le `nom` court, à défaut. */
  titre: string;
  sujet: string | null;
  position: number;
  /** Le projet auquel la discussion est rattachée (Frappe `Project`). */
  projet: { id: string; libelle: string } | null;
  /** Les personnes de la discussion ; `null` : toute l'équipe. */
  participants: string[] | null;
  /** Les droits de la personne qui lit, dans ce salon. */
  droits: number;
}

/** Ce que l'écran envoie pour une discussion : le projet est déjà vérifié par la route. */
export interface ProjetVerifie {
  id: string;
  libelle: string;
}

export interface Role {
  id: string;
  nom: string;
  couleur: string | null;
  permissions: number;
  position: number;
  parDefaut: boolean;
}

export interface Membre {
  id: string;
  nom: string;
  estDirigeant: boolean;
  roles: string[];
}

export interface Message {
  id: string;
  salonId: string;
  auteur: { id: string | null; nom: string };
  contenu: string;
  creeLe: string;
  modifieLe: string | null;
}

export const TYPES_EVENEMENT = [
  "message_cree",
  "message_modifie",
  "message_supprime",
  "salon_cree",
  "salon_modifie",
  "salon_archive",
  "droits_modifies",
] as const;

export type TypeEvenement = (typeof TYPES_EVENEMENT)[number];

export interface EvenementDiffuse {
  seq: number;
  type: TypeEvenement;
  salonId: string | null;
  refId: string | null;
  /** Joint aux créations et modifications : l'écran n'a pas à le relire. */
  message?: Message;
}

export interface EtatInitial {
  moi: { id: string; estDirigeant: boolean; droits: number };
  salons: Salon[];
  roles: Role[];
  membres: Membre[];
  /** Le numéro à partir duquel la passerelle doit reprendre. */
  dernierSeq: number;
}

export interface ExceptionSaisie {
  roleId: string | null;
  userId: string | null;
  autorise: number;
  refuse: number;
}

/* ─────────────────────────────── Lignes de base ───────────────────────────── */

interface LigneRole {
  id: string;
  nom: string;
  couleur: string | null;
  permissions: number;
  position: number;
  par_defaut: boolean;
}

interface LigneException {
  salon_id: string;
  role_id: string | null;
  user_id: string | null;
  autorise: number;
  refuse: number;
}

interface LigneMessage {
  id: string;
  salon_id: string;
  auteur: string | null;
  auteur_nom: string | null;
  contenu: string;
  cree_le: Date;
  modifie_le: Date | null;
}

interface LigneEvenement {
  /** `bigint` : le pilote le rend en chaîne. */
  seq: string;
  type: TypeEvenement;
  salon_id: string | null;
  ref_id: string | null;
}

interface LigneSalon {
  id: string;
  nom: string;
  titre: string | null;
  sujet: string | null;
  position: number;
  projet: string | null;
  projet_libelle: string | null;
}

const COLONNES_SALON = "id, nom, titre, sujet, position, projet, projet_libelle";

function versSalon(l: LigneSalon, droits: number, participants: string[] | null): Salon {
  return {
    id: l.id,
    nom: l.nom,
    titre: l.titre ?? (l.nom === "general" ? "Toute l'équipe" : l.nom),
    sujet: l.sujet,
    position: l.position,
    projet: l.projet ? { id: l.projet, libelle: l.projet_libelle ?? l.projet } : null,
    participants,
    droits,
  };
}

/** Les participants de chaque salon, lus dans ses exceptions. */
async function participantsDesSalons(tx: Tx, salonIds: string[], roles: LigneRole[]): Promise<Map<string, string[] | null>> {
  const toutLeMonde = roles.find((r) => r.par_defaut)?.id;
  const exceptions = await exceptionsDesSalons(tx, salonIds);
  return new Map(salonIds.map((id) => [id, participantsDe(exceptions.filter((e) => e.salon_id === id), toutLeMonde)]));
}

const COLONNES_MESSAGE =
  "m.id, m.salon_id, m.auteur, u.full_name AS auteur_nom, m.contenu, m.cree_le, m.modifie_le";

function versRole(l: LigneRole): Role {
  return {
    id: l.id,
    nom: l.nom,
    couleur: l.couleur,
    permissions: l.permissions,
    position: l.position,
    parDefaut: l.par_defaut,
  };
}

function versMessage(l: LigneMessage): Message {
  return {
    id: l.id,
    salonId: l.salon_id,
    // Compte effacé : le message reste, sans nom. Voir la migration 050.
    auteur: { id: l.auteur, nom: l.auteur_nom ?? "Ancien membre" },
    contenu: l.contenu,
    creeLe: l.cree_le.toISOString(),
    modifieLe: l.modifie_le ? l.modifie_le.toISOString() : null,
  };
}

function versException(l: LigneException | undefined): Exception | null {
  return l ? { autorise: l.autorise, refuse: l.refuse } : null;
}

/* ─────────────────────────────── Le calcul des droits ─────────────────────── */

async function lireRoles(tx: Tx): Promise<LigneRole[]> {
  const { rows } = await tx.query<LigneRole>(
    `SELECT id, nom, couleur, permissions, position, par_defaut
       FROM discussion_roles
      ORDER BY par_defaut DESC, position, cree_le`,
  );
  return rows;
}

async function attributionsDe(tx: Tx, userIds: string[]): Promise<Map<string, string[]>> {
  const parMembre = new Map<string, string[]>();
  if (userIds.length === 0) return parMembre;
  const { rows } = await tx.query<{ user_id: string; role_id: string }>(
    "SELECT user_id, role_id FROM discussion_attributions WHERE user_id = ANY($1::uuid[])",
    [userIds],
  );
  for (const r of rows) parMembre.set(r.user_id, [...(parMembre.get(r.user_id) ?? []), r.role_id]);
  return parMembre;
}

async function exceptionsDesSalons(tx: Tx, salonIds: string[]): Promise<LigneException[]> {
  if (salonIds.length === 0) return [];
  const { rows } = await tx.query<LigneException>(
    `SELECT salon_id, role_id, user_id, autorise, refuse
       FROM discussion_exceptions
      WHERE salon_id = ANY($1::uuid[])`,
    [salonIds],
  );
  return rows;
}

interface Personne {
  userId: string;
  estProprietaire: boolean;
  roleIds: string[];
}

function contexteDe(personne: Personne, roles: LigneRole[]): ContexteDroits {
  const portes = new Set(personne.roleIds);
  return {
    estProprietaire: personne.estProprietaire,
    toutLeMonde: roles.find((r) => r.par_defaut)?.permissions ?? 0,
    roles: roles.filter((r) => !r.par_defaut && portes.has(r.id)).map((r) => r.permissions),
  };
}

function droitsParSalon(
  personne: Personne,
  roles: LigneRole[],
  exceptions: LigneException[],
  salonIds: string[],
): Map<string, number> {
  const contexte = contexteDe(personne, roles);
  const parDefaut = roles.find((r) => r.par_defaut);
  const portes = new Set(personne.roleIds);
  const resultat = new Map<string, number>();

  for (const salonId of salonIds) {
    const duSalon = exceptions.filter((e) => e.salon_id === salonId);
    resultat.set(
      salonId,
      droitsDansSalon(contexte, {
        toutLeMonde: parDefaut ? versException(duSalon.find((e) => e.role_id === parDefaut.id)) : null,
        // Les exceptions des rôles QUE LA PERSONNE PORTE, et elles seules.
        roles: duSalon
          .filter((e) => e.role_id !== null && e.role_id !== parDefaut?.id && portes.has(e.role_id))
          .map((e) => ({ autorise: e.autorise, refuse: e.refuse })),
        membre: versException(duSalon.find((e) => e.user_id === personne.userId)),
      }),
    );
  }
  return resultat;
}

async function droitsDeLActeur(
  tx: Tx,
  acteur: Acteur,
  salonIds: string[],
): Promise<{ base: number; parSalon: Map<string, number>; roles: LigneRole[] }> {
  const roles = await lireRoles(tx);
  const roleIds = (await attributionsDe(tx, [acteur.userId])).get(acteur.userId) ?? [];
  const personne: Personne = { userId: acteur.userId, estProprietaire: acteur.isManager, roleIds };
  const exceptions = await exceptionsDesSalons(tx, salonIds);
  return {
    base: droitsDeBase(contexteDe(personne, roles)),
    parSalon: droitsParSalon(personne, roles, exceptions, salonIds),
    roles,
  };
}

/* ─────────────────────────────── Espace et événements ─────────────────────── */

/**
 * Crée l'espace d'une entreprise à sa première ouverture : le rôle « tout le
 * monde » et le salon #general.
 *
 * ⚠️  Pas dans la migration : sous RLS forcée, une migration ne voit aucune
 *     entreprise. Voir l'en-tête de la migration 050.
 *
 * L'insertion du compteur sert de verrou : deux premières ouvertures
 * simultanées se sérialisent sur sa clé primaire, et une seule crée l'espace.
 */
async function assurerEspace(tx: Tx, acteur: Acteur): Promise<void> {
  const { rowCount } = await tx.query(
    "INSERT INTO discussion_sequences (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING",
    [acteur.tenantId],
  );
  if (!rowCount) return;

  await tx.query(
    `INSERT INTO discussion_roles (tenant_id, nom, permissions, position, par_defaut)
     VALUES ($1, 'Tout le monde', $2, 0, true)`,
    [acteur.tenantId, DROITS_PAR_DEFAUT],
  );
  await tx.query(
    `INSERT INTO discussion_salons (tenant_id, nom, titre, sujet, position, cree_par)
     VALUES ($1, 'general', 'Toute l''équipe', $2, 0, $3)`,
    [acteur.tenantId, "Le salon de toute l'équipe.", acteur.userId],
  );
}

/**
 * Enregistre un événement et réveille la passerelle.
 *
 * ⚠️  LA NOTIFICATION NE PORTE QUE DES IDENTIFIANTS. La documentation de
 *     PostgreSQL le dit sans détour : les notifications sont visibles de tous
 *     les utilisateurs, sans aucun filtre de droits ni de RLS. Le contenu d'un
 *     message n'y a donc pas sa place. La passerelle relit l'événement et
 *     vérifie les droits de chaque destinataire avant d'envoyer quoi que ce
 *     soit (`preparerDiffusion`).
 *
 * ⚠️  L'incrément du compteur verrouille sa ligne jusqu'à la validation : c'est
 *     ce qui garantit que les numéros sont visibles DANS L'ORDRE. Voir la
 *     migration 050.
 */
async function emettre(
  tx: Tx,
  tenantId: string,
  type: TypeEvenement,
  salonId: string | null,
  refId: string | null,
): Promise<number> {
  const { rows } = await tx.query<{ dernier: string }>(
    `INSERT INTO discussion_sequences (tenant_id, dernier) VALUES ($1, 1)
     ON CONFLICT (tenant_id) DO UPDATE SET dernier = discussion_sequences.dernier + 1
     RETURNING dernier`,
    [tenantId],
  );
  const seq = Number(rows[0].dernier);

  await tx.query(
    `INSERT INTO discussion_evenements (tenant_id, seq, type, salon_id, ref_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [tenantId, seq, type, salonId, refId],
  );
  await tx.query("SELECT pg_notify($1, $2)", [CANAL_DISCUSSIONS, JSON.stringify({ t: tenantId, s: seq })]);
  return seq;
}

/** Le salon, s'il est actif ET visible ; ses droits dans ce salon sinon 404. */
async function exigerSalon(tx: Tx, acteur: Acteur, salonId: string): Promise<number> {
  const { rows } = await tx.query<{ id: string }>(
    "SELECT id FROM discussion_salons WHERE id = $1 AND archive_le IS NULL",
    [salonId],
  );
  if (!rows[0]) throw introuvable();

  const droits = (await droitsDeLActeur(tx, acteur, [salonId])).parSalon.get(salonId) ?? 0;
  if (!possede(droits, PERMISSIONS.VOIR_SALON)) throw introuvable();
  return droits;
}

/* ─────────────────────────────── Lecture ──────────────────────────────────── */

export async function etatInitial(acteur: Acteur): Promise<EtatInitial> {
  return withTenant(acteur.tenantId, async (tx) => {
    await assurerEspace(tx, acteur);

    // ⚠️  Le compteur est lu EN PREMIER. Lu après les salons, il pourrait déjà
    //     compter un événement validé entre les deux lectures : l'écran
    //     partirait de ce numéro sans avoir vu l'événement, qui ne lui serait
    //     jamais rejoué. Lu avant, le pire est un doublon — que l'écran écarte
    //     par l'identifiant du message.
    const { rows: compteur } = await tx.query<{ dernier: string }>(
      "SELECT dernier FROM discussion_sequences WHERE tenant_id = $1",
      [acteur.tenantId],
    );

    const { rows: salons } = await tx.query<LigneSalon>(
      `SELECT ${COLONNES_SALON}
         FROM discussion_salons
        WHERE archive_le IS NULL
        ORDER BY position, cree_le`,
    );
    const { base, parSalon, roles } = await droitsDeLActeur(tx, acteur, salons.map((s) => s.id));

    const { rows: membres } = await tx.query<{ id: string; full_name: string; role: string }>(
      `SELECT id, full_name, role
         FROM users
        WHERE deactivated_at IS NULL
        ORDER BY CASE role WHEN 'manager' THEN 0 ELSE 1 END, full_name`,
    );
    const attributions = await attributionsDe(tx, membres.map((m) => m.id));
    const participants = await participantsDesSalons(tx, salons.map((s) => s.id), roles);

    return {
      moi: { id: acteur.userId, estDirigeant: acteur.isManager, droits: base },
      salons: salons
        .map((s) => versSalon(s, parSalon.get(s.id) ?? 0, participants.get(s.id) ?? null))
        .filter((s) => possede(s.droits, PERMISSIONS.VOIR_SALON)),
      roles: roles.map(versRole),
      membres: membres.map((m) => ({
        id: m.id,
        nom: m.full_name,
        estDirigeant: m.role === "manager",
        roles: attributions.get(m.id) ?? [],
      })),
      dernierSeq: Number(compteur[0]?.dernier ?? 0),
    };
  });
}

/** Les messages d'un salon, du plus ancien au plus récent, par pages. */
export async function listerMessages(
  acteur: Acteur,
  salonId: string,
  avant: string | null,
): Promise<{ messages: Message[]; complet: boolean }> {
  if (!estUuid(salonId)) throw introuvable();
  if (avant !== null && !estUuid(avant)) throw introuvable("Ce message");

  return withTenant(acteur.tenantId, async (tx) => {
    await exigerSalon(tx, acteur, salonId);

    const { rows } = await tx.query<LigneMessage>(
      `SELECT ${COLONNES_MESSAGE}
         FROM discussion_messages m
         LEFT JOIN users u ON u.id = m.auteur
        WHERE m.salon_id = $1
          AND ($2::uuid IS NULL
               OR (m.cree_le, m.id) < (SELECT p.cree_le, p.id FROM discussion_messages p WHERE p.id = $2::uuid))
        ORDER BY m.cree_le DESC, m.id DESC
        LIMIT $3`,
      [salonId, avant, TAILLE_PAGE + 1],
    );

    return {
      messages: rows.slice(0, TAILLE_PAGE).reverse().map(versMessage),
      complet: rows.length <= TAILLE_PAGE,
    };
  });
}

/* ─────────────────────────────── Messages ─────────────────────────────────── */

const CONTENU_INVALIDE = `Un message fait entre 1 et ${LONGUEUR_MESSAGE_MAX} caractères.`;

export async function publierMessage(acteur: Acteur, salonId: string, brut: unknown): Promise<Message> {
  const contenu = normaliserContenu(brut);
  if (!contenu) throw invalide("contenu_invalide", CONTENU_INVALIDE);
  if (!estUuid(salonId)) throw introuvable();

  return withTenant(acteur.tenantId, async (tx) => {
    const droits = await exigerSalon(tx, acteur, salonId);
    if (!possede(droits, PERMISSIONS.ENVOYER_MESSAGES)) {
      throw interdit("Vous ne pouvez pas écrire dans ce salon.");
    }

    const { rows } = await tx.query<LigneMessage>(
      `WITH m AS (
         INSERT INTO discussion_messages (tenant_id, salon_id, auteur, contenu)
         VALUES ($1, $2, $3, $4)
         RETURNING id, salon_id, auteur, contenu, cree_le, modifie_le
       )
       SELECT ${COLONNES_MESSAGE} FROM m LEFT JOIN users u ON u.id = m.auteur`,
      [acteur.tenantId, salonId, acteur.userId, contenu],
    );

    await emettre(tx, acteur.tenantId, "message_cree", salonId, rows[0].id);
    return versMessage(rows[0]);
  });
}

export async function modifierMessage(acteur: Acteur, messageId: string, brut: unknown): Promise<Message> {
  const contenu = normaliserContenu(brut);
  if (!contenu) throw invalide("contenu_invalide", CONTENU_INVALIDE);
  if (!estUuid(messageId)) throw introuvable("Ce message");

  return withTenant(acteur.tenantId, async (tx) => {
    const { rows } = await tx.query<{ salon_id: string; auteur: string | null }>(
      "SELECT salon_id, auteur FROM discussion_messages WHERE id = $1 FOR UPDATE",
      [messageId],
    );
    const message = rows[0];
    if (!message) throw introuvable("Ce message");
    await exigerSalon(tx, acteur, message.salon_id);

    // Comme Discord : on ne modifie que ses propres messages, Dirigeant compris.
    // Réécrire les mots de quelqu'un sous son nom serait une falsification.
    if (message.auteur !== acteur.userId) {
      throw interdit("Seul l'auteur d'un message peut le modifier.");
    }

    const { rows: maj } = await tx.query<LigneMessage>(
      `WITH m AS (
         UPDATE discussion_messages SET contenu = $2, modifie_le = now()
          WHERE id = $1
          RETURNING id, salon_id, auteur, contenu, cree_le, modifie_le
       )
       SELECT ${COLONNES_MESSAGE} FROM m LEFT JOIN users u ON u.id = m.auteur`,
      [messageId, contenu],
    );

    await emettre(tx, acteur.tenantId, "message_modifie", message.salon_id, messageId);
    return versMessage(maj[0]);
  });
}

export async function supprimerMessage(acteur: Acteur, messageId: string): Promise<void> {
  if (!estUuid(messageId)) throw introuvable("Ce message");

  await withTenant(acteur.tenantId, async (tx) => {
    const { rows } = await tx.query<{ salon_id: string; auteur: string | null }>(
      "SELECT salon_id, auteur FROM discussion_messages WHERE id = $1 FOR UPDATE",
      [messageId],
    );
    const message = rows[0];
    if (!message) throw introuvable("Ce message");

    const droits = await exigerSalon(tx, acteur, message.salon_id);
    if (message.auteur !== acteur.userId && !possede(droits, PERMISSIONS.GERER_MESSAGES)) {
      throw interdit("Vous ne pouvez supprimer que vos propres messages.");
    }

    // Suppression réelle, pas un masquage : un message effacé ne doit plus
    // exister nulle part, ni dans la base ni dans une reprise ultérieure.
    await tx.query("DELETE FROM discussion_messages WHERE id = $1", [messageId]);
    await emettre(tx, acteur.tenantId, "message_supprime", message.salon_id, messageId);
  });
}

/* ─────────────────────────────── Salons ───────────────────────────────────── */


function lireSujet(valeur: unknown): string | null | undefined {
  if (valeur === undefined) return undefined;
  if (valeur === null) return null;
  if (typeof valeur !== "string") throw invalide("sujet_invalide", "Le sujet d'un salon est un texte.");
  const sujet = valeur.replace(/\s+/g, " ").trim();
  if (sujet.length > LONGUEUR_SUJET_MAX) {
    throw invalide("sujet_invalide", `Le sujet d'un salon fait ${LONGUEUR_SUJET_MAX} caractères au plus.`);
  }
  return sujet || null;
}

/** Un projet envoyé par la route : déjà vérifié chez Frappe, ou absent. */
function lireProjet(valeur: unknown): ProjetVerifie | null | undefined {
  if (valeur === undefined) return undefined;
  if (valeur === null) return null;
  const p = valeur as Partial<ProjetVerifie>;
  if (typeof p.id !== "string" || typeof p.libelle !== "string" || !p.id || p.id.length > 140) {
    throw invalide("projet_invalide", "Ce projet n'existe pas.");
  }
  return { id: p.id, libelle: p.libelle.slice(0, 140) };
}

function participantsDuCorps(valeur: unknown): string[] | null | undefined {
  try {
    return lireParticipants(valeur, estUuid);
  } catch {
    throw invalide("participants_invalides", "La liste des personnes est invalide.");
  }
}

/** Les personnes choisies sont-elles toutes de l'équipe, et actives ? La RLS masque les autres entreprises. */
async function exigerMembres(tx: Tx, userIds: readonly string[]): Promise<void> {
  if (userIds.length === 0) return;
  const { rowCount } = await tx.query("SELECT 1 FROM users WHERE id = ANY($1::uuid[]) AND deactivated_at IS NULL", [userIds]);
  if (rowCount !== userIds.length) throw invalide("participant_inconnu", "Une des personnes choisies n'est pas dans l'équipe.");
}

/** Pose les exceptions calculées — sans passer par `accordable` : elles sont construites ici, pas saisies. */
async function poserExceptions(tx: Tx, tenantId: string, salonId: string, exceptions: ExceptionCalculee[]): Promise<void> {
  for (const e of exceptions) {
    await tx.query(
      `INSERT INTO discussion_exceptions (tenant_id, salon_id, role_id, user_id, autorise, refuse)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, salonId, e.roleId, e.userId, e.autorise, e.refuse],
    );
  }
}

/**
 * Ouvre une discussion : un titre, un projet facultatif, des personnes.
 *
 * ⚠️  Ouverte à quiconque peut ÉCRIRE, et plus seulement à qui gère les salons :
 *     « discuter entre employés » suppose qu'un salarié puisse lancer la
 *     discussion de son chantier sans demander au Dirigeant. Il ne reçoit le
 *     droit de la régler que DANS celle-ci (`participants.ts`).
 *
 * L'ancien appel (`nom` seul, salon de toute l'équipe) reste compris.
 */
export async function creerSalon(acteur: Acteur, corps: Record<string, unknown>): Promise<Salon> {
  const titre = normaliserTitre(corps.titre ?? corps.nom);
  if (!titre) throw invalide("titre_invalide", "Donnez un nom à la discussion : 80 caractères au plus.");
  const base = normaliserNomSalon(titre) ?? "discussion";
  const sujet = lireSujet(corps.sujet) ?? null;
  const projet = lireProjet(corps.projet) ?? null;
  const participants = participantsDuCorps(corps.participants) ?? null;

  return withTenant(acteur.tenantId, async (tx) => {
    await assurerEspace(tx, acteur);
    const { base: droitsDeBase, roles } = await droitsDeLActeur(tx, acteur, []);
    if (!possede(droitsDeBase, PERMISSIONS.ENVOYER_MESSAGES) && !possede(droitsDeBase, PERMISSIONS.GERER_SALONS)) {
      throw interdit("Vous n'avez pas le droit d'ouvrir une discussion.");
    }
    if (participants) await exigerMembres(tx, participants);

    // Le nom court reste unique : « chantier-dupont », puis « chantier-dupont-2»…
    const { rows: pris } = await tx.query<{ nom: string }>(
      "SELECT nom FROM discussion_salons WHERE archive_le IS NULL AND (nom = $1 OR nom LIKE $1 || '-%')",
      [base],
    );
    const noms = new Set(pris.map((r) => r.nom));
    let nom = base;
    for (let n = 2; noms.has(nom); n++) nom = `${base.slice(0, 36)}-${n}`;

    let ligne: LigneSalon;
    try {
      const { rows } = await tx.query<LigneSalon>(
        `INSERT INTO discussion_salons (tenant_id, nom, titre, sujet, projet, projet_libelle, position, cree_par)
         VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(position), 0) + 1 FROM discussion_salons), $7)
         RETURNING ${COLONNES_SALON}`,
        [acteur.tenantId, nom, titre, sujet, projet?.id ?? null, projet?.libelle ?? null, acteur.userId],
      );
      ligne = rows[0];
    } catch (err) {
      if (estDoublon(err)) throw new DiscussionRefusee(409, "nom_pris", "Une discussion porte déjà ce nom. Réessayez.");
      throw err;
    }

    const toutLeMonde = roles.find((r) => r.par_defaut)?.id;
    if (toutLeMonde) {
      await poserExceptions(tx, acteur.tenantId, ligne.id, exceptionsDeParticipants({ toutLeMonde, participants, createur: acteur.userId }));
    }

    await emettre(tx, acteur.tenantId, "salon_cree", ligne.id, ligne.id);
    const droits = (await droitsDeLActeur(tx, acteur, [ligne.id])).parSalon.get(ligne.id) ?? 0;
    const lus = await participantsDesSalons(tx, [ligne.id], roles);
    return versSalon(ligne, droits, lus.get(ligne.id) ?? null);
  });
}

export async function modifierSalon(
  acteur: Acteur,
  salonId: string,
  corps: Record<string, unknown>,
): Promise<Salon> {
  if (!estUuid(salonId)) throw introuvable();
  const titre = corps.titre === undefined ? undefined : normaliserTitre(corps.titre);
  if (titre === null) throw invalide("titre_invalide", "Donnez un nom à la discussion : 80 caractères au plus.");
  const sujet = lireSujet(corps.sujet);
  const projet = lireProjet(corps.projet);
  const participants = participantsDuCorps(corps.participants);
  if (titre === undefined && sujet === undefined && projet === undefined && participants === undefined) {
    throw invalide("rien_a_modifier", "Rien à modifier.");
  }

  return withTenant(acteur.tenantId, async (tx) => {
    const droits = await exigerSalon(tx, acteur, salonId);
    if (!possede(droits, PERMISSIONS.GERER_SALONS)) {
      throw interdit("Vous n'avez pas le droit de modifier cette discussion.");
    }

    const { rows } = await tx.query<LigneSalon & { cree_par: string | null }>(
      `UPDATE discussion_salons
          SET titre = coalesce($2, titre),
              sujet = CASE WHEN $4 THEN $3 ELSE sujet END,
              projet = CASE WHEN $7 THEN $5 ELSE projet END,
              projet_libelle = CASE WHEN $7 THEN $6 ELSE projet_libelle END
        WHERE id = $1
        RETURNING ${COLONNES_SALON}, cree_par`,
      [salonId, titre ?? null, sujet ?? null, sujet !== undefined, projet?.id ?? null, projet?.libelle ?? null, projet !== undefined],
    );
    const ligne = rows[0];
    const { roles } = await droitsDeLActeur(tx, acteur, []);

    if (participants !== undefined) {
      if (participants) await exigerMembres(tx, participants);
      const toutLeMonde = roles.find((r) => r.par_defaut)?.id;
      if (toutLeMonde) {
        // Les exceptions des PERSONNES et de « tout le monde » sont recalculées ;
        // celles des rôles, posées par ailleurs, restent.
        await tx.query(
          "DELETE FROM discussion_exceptions WHERE salon_id = $1 AND (user_id IS NOT NULL OR role_id = $2)",
          [salonId, toutLeMonde],
        );
        // Le créateur garde sa place ; s'il a quitté l'équipe, celui qui règle la prend.
        const createur = ligne.cree_par ?? acteur.userId;
        await poserExceptions(tx, acteur.tenantId, salonId, exceptionsDeParticipants({ toutLeMonde, participants, createur }));
      }
      // SANS salon : ceux qui PERDENT la vue doivent l'apprendre aussi.
      await emettre(tx, acteur.tenantId, "droits_modifies", null, null);
    }

    await emettre(tx, acteur.tenantId, "salon_modifie", salonId, salonId);
    const apres = (await droitsDeLActeur(tx, acteur, [salonId])).parSalon.get(salonId) ?? 0;
    const lus = await participantsDesSalons(tx, [salonId], roles);
    return versSalon(ligne, apres, lus.get(salonId) ?? null);
  });
}

/** Archiver, jamais supprimer : les messages sont l'historique de l'équipe. */
export async function archiverSalon(acteur: Acteur, salonId: string): Promise<void> {
  if (!estUuid(salonId)) throw introuvable();

  await withTenant(acteur.tenantId, async (tx) => {
    const droits = await exigerSalon(tx, acteur, salonId);
    if (!possede(droits, PERMISSIONS.GERER_SALONS)) {
      throw interdit("Vous n'avez pas le droit d'archiver ce salon.");
    }
    await tx.query("UPDATE discussion_salons SET archive_le = now() WHERE id = $1", [salonId]);
    await emettre(tx, acteur.tenantId, "salon_archive", salonId, salonId);
  });
}

/* ─────────────────────────────── Exceptions de salon ──────────────────────── */

function lireException(brut: unknown): ExceptionSaisie {
  const e = (typeof brut === "object" && brut !== null ? brut : {}) as Record<string, unknown>;
  const roleId = e.roleId ?? null;
  const userId = e.userId ?? null;

  const cibleValide =
    (roleId === null) !== (userId === null) &&
    (roleId === null || estUuid(roleId)) &&
    (userId === null || estUuid(userId));
  if (!cibleValide) throw invalide("exception_invalide", "Une exception vise un rôle ou une personne.");

  const autorise = normaliserDroits(e.autorise ?? 0);
  const refuse = normaliserDroits(e.refuse ?? 0);
  if (autorise === null || refuse === null) {
    throw invalide("droits_invalides", "Les droits d'une exception sont invalides.");
  }
  if ((autorise | refuse) & ~DROITS_DE_SALON) {
    throw invalide("droits_invalides", "Une exception de salon ne règle que des droits de salon.");
  }
  if (autorise & refuse) {
    throw invalide("droits_invalides", "Un même droit ne peut être autorisé et refusé à la fois.");
  }

  return { roleId: roleId as string | null, userId: userId as string | null, autorise, refuse };
}

export async function lireExceptions(acteur: Acteur, salonId: string): Promise<ExceptionSaisie[]> {
  if (!estUuid(salonId)) throw introuvable();

  return withTenant(acteur.tenantId, async (tx) => {
    const droits = await exigerSalon(tx, acteur, salonId);
    if (!possede(droits, PERMISSIONS.GERER_SALONS)) {
      throw interdit("Vous n'avez pas le droit de régler ce salon.");
    }
    return (await exceptionsDesSalons(tx, [salonId])).map((l) => ({
      roleId: l.role_id,
      userId: l.user_id,
      autorise: l.autorise,
      refuse: l.refuse,
    }));
  });
}

/** Remplace TOUTES les exceptions d'un salon par la liste donnée. */
export async function definirExceptions(
  acteur: Acteur,
  salonId: string,
  brut: unknown,
): Promise<ExceptionSaisie[]> {
  if (!estUuid(salonId)) throw introuvable();
  if (!Array.isArray(brut) || brut.length > 100) {
    throw invalide("exceptions_invalides", "La liste des exceptions est invalide.");
  }

  const saisies = brut.map(lireException);
  const cibles = new Set<string>();
  for (const s of saisies) {
    const cle = s.roleId ? `role:${s.roleId}` : `membre:${s.userId}`;
    if (cibles.has(cle)) throw invalide("exceptions_invalides", "Une même cible apparaît deux fois.");
    cibles.add(cle);
  }
  // « Hériter » pour tous les droits : il n'y a rien à enregistrer.
  const utiles = saisies.filter((s) => s.autorise !== 0 || s.refuse !== 0);

  return withTenant(acteur.tenantId, async (tx) => {
    const droits = await exigerSalon(tx, acteur, salonId);
    if (!possede(droits, PERMISSIONS.GERER_SALONS)) {
      throw interdit("Vous n'avez pas le droit de régler ce salon.");
    }

    // ⚠️  Jamais au-delà de ses propres droits — ni pour poser une exception,
    //     ni pour en RETIRER une. Sans le second contrôle, remplacer la liste
    //     effacerait une restriction qu'on n'aurait pas eu le droit de poser.
    const avant = await exceptionsDesSalons(tx, [salonId]);
    const identique = (l: LigneException) =>
      utiles.some(
        (s) => s.roleId === l.role_id && s.userId === l.user_id && s.autorise === l.autorise && s.refuse === l.refuse,
      );
    for (const touche of [
      ...utiles.map((s) => s.autorise | s.refuse),
      ...avant.filter((l) => !identique(l)).map((l) => l.autorise | l.refuse),
    ]) {
      if (!accordable(droits, touche)) {
        throw interdit("Vous ne pouvez pas régler un droit que vous n'avez pas vous-même dans ce salon.");
      }
    }

    // ⚠️  Les cibles doivent être de CETTE entreprise. La RLS masque les
    //     autres : un identifiant étranger n'est simplement pas retrouvé.
    const roleIds = utiles.flatMap((s) => (s.roleId ? [s.roleId] : []));
    const userIds = utiles.flatMap((s) => (s.userId ? [s.userId] : []));
    if (roleIds.length > 0) {
      const { rowCount } = await tx.query("SELECT 1 FROM discussion_roles WHERE id = ANY($1::uuid[])", [roleIds]);
      if (rowCount !== roleIds.length) throw invalide("cible_inconnue", "Un des rôles visés n'existe pas.");
    }
    if (userIds.length > 0) {
      const { rowCount } = await tx.query("SELECT 1 FROM users WHERE id = ANY($1::uuid[])", [userIds]);
      if (rowCount !== userIds.length) throw invalide("cible_inconnue", "Une des personnes visées n'existe pas.");
    }

    await tx.query("DELETE FROM discussion_exceptions WHERE salon_id = $1", [salonId]);
    for (const s of utiles) {
      await tx.query(
        `INSERT INTO discussion_exceptions (tenant_id, salon_id, role_id, user_id, autorise, refuse)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [acteur.tenantId, salonId, s.roleId, s.userId, s.autorise, s.refuse],
      );
    }

    // SANS salon : un changement d'accès doit atteindre aussi ceux qui PERDENT
    // la vue du salon. Le filtrer par les nouveaux droits les exclurait
    // précisément, et leur écran continuerait d'afficher un salon fermé.
    await emettre(tx, acteur.tenantId, "droits_modifies", null, null);
    return utiles;
  });
}

/* ─────────────────────────────── Rôles ────────────────────────────────────── */

const NOM_ROLE_INVALIDE = "Un nom de rôle fait entre 1 et 40 caractères, et « Tout le monde » est réservé.";

function lireCouleur(valeur: unknown): string | null | undefined {
  if (valeur === undefined) return undefined;
  if (valeur === null || valeur === "") return null;
  if (typeof valeur !== "string" || !estCouleur(valeur)) {
    throw invalide("couleur_invalide", "Une couleur s'écrit #RRVVBB.");
  }
  return valeur.toLowerCase();
}

async function exigerGestionDesRoles(tx: Tx, acteur: Acteur): Promise<{ base: number; roles: LigneRole[] }> {
  await assurerEspace(tx, acteur);
  const { base, roles } = await droitsDeLActeur(tx, acteur, []);
  if (!possede(base, PERMISSIONS.GERER_ROLES)) {
    throw interdit("Vous n'avez pas le droit de gérer les rôles.");
  }
  return { base, roles };
}

export async function creerRole(acteur: Acteur, corps: Record<string, unknown>): Promise<Role> {
  const nom = normaliserNomRole(corps.nom);
  if (!nom) throw invalide("nom_invalide", NOM_ROLE_INVALIDE);
  const couleur = lireCouleur(corps.couleur) ?? null;
  const permissions = corps.permissions === undefined ? 0 : normaliserDroits(corps.permissions);
  if (permissions === null) throw invalide("droits_invalides", "Les droits d'un rôle sont invalides.");

  return withTenant(acteur.tenantId, async (tx) => {
    const { base } = await exigerGestionDesRoles(tx, acteur);
    if (!accordable(base, permissions)) {
      throw interdit("Vous ne pouvez pas créer un rôle plus puissant que vos propres droits.");
    }

    let ligne: LigneRole;
    try {
      const { rows } = await tx.query<LigneRole>(
        `INSERT INTO discussion_roles (tenant_id, nom, couleur, permissions, position)
         VALUES ($1, $2, $3, $4, (SELECT coalesce(max(position), 0) + 1 FROM discussion_roles))
         RETURNING id, nom, couleur, permissions, position, par_defaut`,
        [acteur.tenantId, nom, couleur, permissions],
      );
      ligne = rows[0];
    } catch (err) {
      if (estDoublon(err)) throw new DiscussionRefusee(409, "nom_pris", `Un rôle « ${nom} » existe déjà.`);
      throw err;
    }

    await emettre(tx, acteur.tenantId, "droits_modifies", null, null);
    return versRole(ligne);
  });
}

export async function modifierRole(
  acteur: Acteur,
  roleId: string,
  corps: Record<string, unknown>,
): Promise<Role> {
  if (!estUuid(roleId)) throw introuvable("Ce rôle");
  const nom = corps.nom === undefined ? undefined : normaliserNomRole(corps.nom);
  if (nom === null) throw invalide("nom_invalide", NOM_ROLE_INVALIDE);
  const couleur = lireCouleur(corps.couleur);
  const permissions = corps.permissions === undefined ? undefined : normaliserDroits(corps.permissions);
  if (permissions === null) throw invalide("droits_invalides", "Les droits d'un rôle sont invalides.");
  if (nom === undefined && couleur === undefined && permissions === undefined) {
    throw invalide("rien_a_modifier", "Rien à modifier.");
  }

  return withTenant(acteur.tenantId, async (tx) => {
    const { base, roles } = await exigerGestionDesRoles(tx, acteur);
    const role = roles.find((r) => r.id === roleId);
    if (!role) throw introuvable("Ce rôle");

    if (role.par_defaut && (nom !== undefined || couleur !== undefined)) {
      throw invalide("role_reserve", "Le rôle « Tout le monde » ne se renomme pas et n'a pas de couleur.");
    }
    // Ni modifier un rôle plus puissant que soi, ni en faire un.
    if (!accordable(base, role.permissions)) {
      throw interdit(`Le rôle « ${role.nom} » porte des droits que vous n'avez pas : vous ne pouvez pas le modifier.`);
    }
    if (permissions !== undefined && !accordable(base, permissions)) {
      throw interdit("Vous ne pouvez pas donner à un rôle des droits que vous n'avez pas.");
    }

    let ligne: LigneRole;
    try {
      const { rows } = await tx.query<LigneRole>(
        `UPDATE discussion_roles
            SET nom = coalesce($2, nom),
                couleur = CASE WHEN $5 THEN $3 ELSE couleur END,
                permissions = coalesce($4, permissions)
          WHERE id = $1
          RETURNING id, nom, couleur, permissions, position, par_defaut`,
        [roleId, nom ?? null, couleur ?? null, permissions ?? null, couleur !== undefined],
      );
      ligne = rows[0];
    } catch (err) {
      if (estDoublon(err)) throw new DiscussionRefusee(409, "nom_pris", `Un rôle « ${nom} » existe déjà.`);
      throw err;
    }

    await emettre(tx, acteur.tenantId, "droits_modifies", null, null);
    return versRole(ligne);
  });
}

export async function supprimerRole(acteur: Acteur, roleId: string): Promise<void> {
  if (!estUuid(roleId)) throw introuvable("Ce rôle");

  await withTenant(acteur.tenantId, async (tx) => {
    const { base, roles } = await exigerGestionDesRoles(tx, acteur);
    const role = roles.find((r) => r.id === roleId);
    if (!role) throw introuvable("Ce rôle");
    if (role.par_defaut) throw invalide("role_reserve", "Le rôle « Tout le monde » ne se supprime pas.");
    if (!accordable(base, role.permissions)) {
      throw interdit(`Le rôle « ${role.nom} » porte des droits que vous n'avez pas : vous ne pouvez pas le supprimer.`);
    }

    // Les attributions et les exceptions de ce rôle partent avec lui : clés
    // étrangères en cascade, voir la migration 050.
    await tx.query("DELETE FROM discussion_roles WHERE id = $1", [roleId]);
    await emettre(tx, acteur.tenantId, "droits_modifies", null, null);
  });
}

/** Remplace les rôles d'un membre. « Tout le monde » n'en fait jamais partie. */
export async function attribuerRoles(acteur: Acteur, userId: string, brut: unknown): Promise<string[]> {
  if (!estUuid(userId)) throw introuvable("Ce membre");
  if (!Array.isArray(brut) || brut.length > 50 || !brut.every((id) => estUuid(id))) {
    throw invalide("roles_invalides", "La liste des rôles est invalide.");
  }
  const demandes = [...new Set(brut as string[])];

  return withTenant(acteur.tenantId, async (tx) => {
    const { base, roles } = await exigerGestionDesRoles(tx, acteur);

    const { rows: cible } = await tx.query<{ id: string }>(
      "SELECT id FROM users WHERE id = $1 AND deactivated_at IS NULL",
      [userId],
    );
    if (!cible[0]) throw introuvable("Ce membre");

    const parId = new Map(roles.map((r) => [r.id, r]));
    for (const id of demandes) {
      const role = parId.get(id);
      if (!role || role.par_defaut) throw invalide("role_inconnu", "Un des rôles demandés n'existe pas.");
    }

    // Donner OU retirer : dans les deux cas, jamais un rôle plus puissant que soi.
    const actuels = (await attributionsDe(tx, [userId])).get(userId) ?? [];
    const touches = [
      ...demandes.filter((id) => !actuels.includes(id)),
      ...actuels.filter((id) => !demandes.includes(id)),
    ];
    for (const id of touches) {
      const role = parId.get(id);
      if (role && !accordable(base, role.permissions)) {
        throw interdit(
          `Le rôle « ${role.nom} » porte des droits que vous n'avez pas : vous ne pouvez ni le donner ni le retirer.`,
        );
      }
    }

    await tx.query("DELETE FROM discussion_attributions WHERE user_id = $1", [userId]);
    for (const id of demandes) {
      await tx.query(
        "INSERT INTO discussion_attributions (tenant_id, role_id, user_id) VALUES ($1, $2, $3)",
        [acteur.tenantId, id, userId],
      );
    }

    if (touches.length > 0) await emettre(tx, acteur.tenantId, "droits_modifies", null, null);
    return demandes;
  });
}

/* ─────────────────────────────── Passerelle ───────────────────────────────── */

async function enrichir(tx: Tx, lignes: LigneEvenement[]): Promise<EvenementDiffuse[]> {
  const ids = lignes.flatMap((l) =>
    (l.type === "message_cree" || l.type === "message_modifie") && l.ref_id ? [l.ref_id] : [],
  );

  const messages = new Map<string, Message>();
  if (ids.length > 0) {
    const { rows } = await tx.query<LigneMessage>(
      `SELECT ${COLONNES_MESSAGE}
         FROM discussion_messages m
         LEFT JOIN users u ON u.id = m.auteur
        WHERE m.id = ANY($1::uuid[])`,
      [ids],
    );
    for (const r of rows) messages.set(r.id, versMessage(r));
  }

  const resultat: EvenementDiffuse[] = [];
  for (const l of lignes) {
    const evenement: EvenementDiffuse = {
      seq: Number(l.seq),
      type: l.type,
      salonId: l.salon_id,
      refId: l.ref_id,
    };
    if (l.type === "message_cree" || l.type === "message_modifie") {
      // Supprimé depuis : sa suppression suivra dans le flux, cet événement
      // n'a plus rien à montrer.
      const message = l.ref_id ? messages.get(l.ref_id) : undefined;
      if (!message) continue;
      evenement.message = message;
    }
    resultat.push(evenement);
  }
  return resultat;
}

/**
 * Ce qu'une personne a manqué depuis un numéro — la « reprise » de Discord.
 *
 * ⚠️  `jusqua` est le dernier numéro LU, jamais le compteur de l'entreprise.
 *     Relu dans une autre instruction, le compteur peut déjà compter un
 *     événement validé entre-temps. Cet événement arrive AUSSI par la
 *     notification ; le flux, croyant l'avoir déjà transmis, l'écarterait
 *     comme un doublon. Il serait perdu, sans erreur.
 */
export async function evenementsDepuis(
  acteur: Acteur,
  depuis: number,
): Promise<{ resynchroniser: boolean; evenements: EvenementDiffuse[]; jusqua: number }> {
  return withTenant(acteur.tenantId, async (tx) => {
    const { rows: compteur } = await tx.query<{ dernier: string }>(
      "SELECT dernier FROM discussion_sequences WHERE tenant_id = $1",
      [acteur.tenantId],
    );
    // Un numéro qui dépasse le compteur vient d'ailleurs — base restaurée,
    // espace recréé. Rien ne se rattrape : l'écran relit tout.
    if (depuis > Number(compteur[0]?.dernier ?? 0)) {
      return { resynchroniser: true, evenements: [], jusqua: depuis };
    }

    const { rows } = await tx.query<LigneEvenement>(
      `SELECT seq, type, salon_id, ref_id
         FROM discussion_evenements
        WHERE seq > $1
        ORDER BY seq
        LIMIT $2`,
      [depuis, LIMITE_REPRISE + 1],
    );
    if (rows.length > LIMITE_REPRISE) {
      return { resynchroniser: true, evenements: [], jusqua: depuis };
    }

    const jusqua = rows.length > 0 ? Number(rows[rows.length - 1].seq) : depuis;
    const salonIds = [...new Set(rows.flatMap((r) => (r.salon_id ? [r.salon_id] : [])))];
    const { parSalon } = await droitsDeLActeur(tx, acteur, salonIds);
    const visibles = rows.filter(
      (r) => r.salon_id === null || possede(parSalon.get(r.salon_id) ?? 0, PERMISSIONS.VOIR_SALON),
    );

    return { resynchroniser: false, evenements: await enrichir(tx, visibles), jusqua };
  });
}

/**
 * Pour la passerelle : l'événement `seq`, et parmi les abonnés, ceux qui ont
 * le droit de le recevoir.
 *
 * Les droits sont relus MAINTENANT, pas à l'ouverture du flux : un rôle retiré
 * ou un compte désactivé cesse de recevoir dès l'événement suivant.
 */
export async function preparerDiffusion(
  tenantId: string,
  seq: number,
  abonnes: string[],
): Promise<{ evenement: EvenementDiffuse; destinataires: string[] } | null> {
  if (abonnes.length === 0) return null;

  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneEvenement>(
      "SELECT seq, type, salon_id, ref_id FROM discussion_evenements WHERE seq = $1",
      [seq],
    );
    const ligne = rows[0];
    if (!ligne) return null;

    const { rows: actifs } = await tx.query<{ id: string; role: string }>(
      "SELECT id, role FROM users WHERE id = ANY($1::uuid[]) AND deactivated_at IS NULL",
      [abonnes],
    );

    let destinataires = actifs.map((a) => a.id);
    if (ligne.salon_id !== null) {
      const salonId = ligne.salon_id;
      const roles = await lireRoles(tx);
      const attributions = await attributionsDe(tx, destinataires);
      const exceptions = await exceptionsDesSalons(tx, [salonId]);
      destinataires = actifs
        .filter((a) => {
          const personne: Personne = {
            userId: a.id,
            // Le rôle relu en base, pas celui de la session d'ouverture.
            estProprietaire: a.role === "manager",
            roleIds: attributions.get(a.id) ?? [],
          };
          const droits = droitsParSalon(personne, roles, exceptions, [salonId]).get(salonId) ?? 0;
          return possede(droits, PERMISSIONS.VOIR_SALON);
        })
        .map((a) => a.id);
    }
    if (destinataires.length === 0) return null;

    const [evenement] = await enrichir(tx, [ligne]);
    return evenement ? { evenement, destinataires } : null;
  });
}
