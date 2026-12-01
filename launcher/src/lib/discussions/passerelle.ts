import "server-only";

import { Client } from "pg";
import {
  CANAL_DISCUSSIONS,
  preparerDiffusion,
  type EvenementDiffuse,
} from "@/lib/discussions/depot";

/**
 * La passerelle de NØDE Discussions — l'équivalent de la « Gateway » de Discord.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE PARTAGE DES RÔLES
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Comme chez Discord : on ÉCRIT par l'API (routes HTTP ordinaires), on REÇOIT
 * par la passerelle. Elle ne sert qu'à pousser des événements vers ceux qui ont
 * le droit de les voir.
 *
 * Discord ouvre un WebSocket. Ici, c'est une réponse HTTP qui ne se ferme pas,
 * une ligne JSON par événement — le format des flux de l'atelier, qui traverse
 * déjà Caddy en production. Deux raisons :
 *
 *   • Caddy transmet immédiatement une réponse de longueur inconnue, et sa
 *     compression ne vise ni `application/x-ndjson` ni ce type de flux : pas de
 *     mise en tampon.
 *   • Le client n'a rien à envoyer sur ce canal : ses écritures passent par
 *     l'API. Un canal à sens unique suffit, et le battement part du SERVEUR —
 *     il tient la connexion ouverte à travers les intermédiaires et permet au
 *     client de constater qu'elle est morte.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE RÉVEIL : LISTEN / NOTIFY
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ⚠️  UNE connexion d'écoute pour tout le processus, HORS du pool. Une connexion
 *     rendue au pool perd son abonnement, et le pool n'en compte que dix : une
 *     écoute par personne connectée l'épuiserait à la onzième.
 *
 * ⚠️  Une notification manquée est perdue — PostgreSQL ne la garde pour
 *     personne. Si l'écoute tombe, chaque abonné reçoit `reconnecter` et
 *     reprend depuis son dernier numéro : la table des événements, elle, a
 *     tout gardé. La notification n'est qu'un réveil, jamais la source.
 */

export const BATTEMENT_MS = 25_000;

/**
 * Au-delà, le flux demande au client de se reconnecter.
 *
 * Il n'est authentifié qu'à son ouverture. Sans durée maximale, un compte
 * retiré de l'entreprise garderait un flux ouvert indéfiniment ; la reconnexion
 * repasse par la garde de session. (Les droits, eux, sont relus à chaque
 * événement — voir `preparerDiffusion`.)
 */
export const DUREE_MAX_MS = 30 * 60_000;

const CONNEXIONS_PAR_PERSONNE = 5;
const CONNEXIONS_MAX = 2_000;

export type MessagePasserelle =
  | { op: "bonjour"; battementMs: number }
  | { op: "evenement"; evenement: EvenementDiffuse }
  | { op: "pret"; seq: number }
  | { op: "battement" }
  | { op: "reconnecter" }
  | { op: "resynchroniser" };

export interface Abonne {
  tenantId: string;
  userId: string;
  pousser: (message: MessagePasserelle) => void;
}

interface Etat {
  client: Client | null;
  connexion: Promise<void> | null;
  abonnes: Map<string, Set<Abonne>>;
  /** Une file de diffusion par entreprise. Voir `recevoir`. */
  files: Map<string, Promise<void>>;
}

// Sur `globalThis` pour la même raison que les pools (`lib/db/pool.ts`) : le
// rechargement à chaud réévalue les modules, et chaque réévaluation ouvrirait
// une écoute de plus.
const memoire = globalThis as unknown as { __nodeosDiscussions?: Etat };

function etat(): Etat {
  memoire.__nodeosDiscussions ??= {
    client: null,
    connexion: null,
    abonnes: new Map(),
    files: new Map(),
  };
  return memoire.__nodeosDiscussions;
}

/** Ouvre l'écoute si elle ne l'est pas. Lève si PostgreSQL est injoignable. */
export async function assurerEcoute(): Promise<void> {
  const e = etat();
  if (e.client) return;
  if (!e.connexion) {
    e.connexion = ouvrir().finally(() => {
      e.connexion = null;
    });
  }
  await e.connexion;
}

async function ouvrir(): Promise<void> {
  const dsn = process.env.DATABASE_URL;
  if (!dsn) {
    throw new Error("DATABASE_URL manquant : la passerelle des discussions ne peut pas écouter PostgreSQL.");
  }

  const client = new Client({ connectionString: dsn, keepAlive: true });
  client.on("notification", (n) => {
    if (n.channel === CANAL_DISCUSSIONS && n.payload) recevoir(n.payload);
  });
  // ⚠️  Un écouteur `error` doit TOUJOURS rester posé : un client pg qui émet
  //     `error` sans écouteur fait tomber le processus Node entier.
  client.on("error", (err) => {
    console.error("[discussions] écoute PostgreSQL interrompue", err);
    perdre(client);
  });
  client.on("end", () => perdre(client));

  try {
    await client.connect();
    await client.query(`LISTEN ${CANAL_DISCUSSIONS}`);
  } catch (err) {
    void client.end().catch(() => {});
    throw err;
  }
  etat().client = client;
}

function perdre(client: Client): void {
  const e = etat();
  if (e.client !== client) return;
  e.client = null;
  client.removeAllListeners("notification");
  void client.end().catch(() => {});

  for (const abonnes of e.abonnes.values()) {
    for (const abonne of abonnes) abonne.pousser({ op: "reconnecter" });
  }
}

/**
 * Une notification arrive : `{ t: tenant, s: numéro }`.
 *
 * ⚠️  UNE FILE PAR ENTREPRISE. Préparer un événement lit la base ; sans file,
 *     l'événement 12 partirait avant le 11 dès que sa lecture finit la
 *     première, et l'écran afficherait une réponse avant sa question. Les
 *     notifications arrivent dans l'ordre des validations ; la file garde cet
 *     ordre jusqu'au client.
 */
function recevoir(charge: string): void {
  let tenantId: string;
  let seq: number;
  try {
    const p = JSON.parse(charge) as { t?: unknown; s?: unknown };
    tenantId = String(p.t);
    seq = Number(p.s);
  } catch {
    return;
  }
  if (!Number.isSafeInteger(seq)) return;

  const e = etat();
  if (!e.abonnes.get(tenantId)?.size) return;

  const precedent = e.files.get(tenantId) ?? Promise.resolve();
  const suivant = precedent
    .then(() => diffuser(tenantId, seq))
    .catch((err) => console.error("[discussions] diffusion impossible", err));
  e.files.set(tenantId, suivant);
  void suivant.then(() => {
    if (e.files.get(tenantId) === suivant) e.files.delete(tenantId);
  });
}

async function diffuser(tenantId: string, seq: number): Promise<void> {
  const abonnes = [...(etat().abonnes.get(tenantId) ?? [])];
  if (abonnes.length === 0) return;

  const diffusion = await preparerDiffusion(tenantId, seq, [...new Set(abonnes.map((a) => a.userId))]);
  if (!diffusion) return;

  const autorises = new Set(diffusion.destinataires);
  for (const abonne of abonnes) {
    if (autorises.has(abonne.userId)) abonne.pousser({ op: "evenement", evenement: diffusion.evenement });
  }
}

/**
 * Inscrit un flux ouvert. Rend la fonction de désinscription, ou `null` si
 * cette personne — ou le serveur — a atteint son plafond de connexions.
 */
export function abonner(abonne: Abonne): (() => void) | null {
  const e = etat();

  let total = 0;
  for (const s of e.abonnes.values()) total += s.size;
  const duTenant = e.abonnes.get(abonne.tenantId) ?? new Set<Abonne>();
  let miens = 0;
  for (const a of duTenant) if (a.userId === abonne.userId) miens += 1;
  if (total >= CONNEXIONS_MAX || miens >= CONNEXIONS_PAR_PERSONNE) return null;

  duTenant.add(abonne);
  e.abonnes.set(abonne.tenantId, duTenant);

  return () => {
    duTenant.delete(abonne);
    if (duTenant.size === 0 && e.abonnes.get(abonne.tenantId) === duTenant) {
      e.abonnes.delete(abonne.tenantId);
    }
  };
}
