/**
 * Le relais MCP de NØDE CAD dans le navigateur.
 *
 * Une IA extérieure (Claude, ou tout client MCP « HTTP ») pilote un onglet ouvert sur
 * /cad/app. Rien n'est calculé ici : le relais garde les messages de l'IA jusqu'à ce que l'onglet
 * les prenne (attente longue), puis rend à l'IA la réponse que l'onglet renvoie.
 *
 *   onglet  POST /api/cad/mcp/session          → { jeton, adresse }
 *   IA      POST /api/cad/mcp/<jeton>          → un message JSON-RPC, la réponse de l'onglet
 *   onglet  GET  /api/cad/mcp/<jeton>/onglet   → { messages: [{ rid, message }] } (≤ 25 s)
 *   onglet  POST /api/cad/mcp/<jeton>/onglet   ← { reponses: [{ rid, message }] }
 *
 * ── Ce que ce fichier s'interdit ────────────────────────────────────────────
 *
 * • Pas de base de données : une session vit en mémoire, le temps que l'onglet est ouvert. Après
 *   un redémarrage du site, l'onglet en ouvre une autre et affiche la nouvelle adresse.
 * • Le jeton EST l'autorisation : 32 octets aléatoires, jamais écrits dans un journal.
 * • Un navigateur garde son jeton : après un rechargement il redemande la même liaison, et l'adresse
 *   donnée à l'IA ne change pas tant que la personne ne coupe pas la liaison.
 * • Bornes : 500 sessions, 16 Mo par message, 64 messages en attente par session, une session
 *   dont l'onglet ne s'est pas manifesté depuis 2 minutes est fermée.
 */
import { randomBytes } from "node:crypto";

export const ATTENTE_ONGLET_MS = 25_000;
/** Un long lot de l'IA tourne image par image dans l'onglet : jusqu'à 5 minutes. */
export const ATTENTE_REPONSE_MS = 300_000;
export const TAILLE_MAX = 16 * 1024 * 1024;
const SESSIONS_MAX = 500;
const EN_ATTENTE_MAX = 64;
const ONGLET_PERDU_MS = 120_000;
/** L'onglet ne s'est pas manifesté depuis ce temps : l'IA apprend qu'il n'est pas ouvert. */
const ONGLET_ABSENT_MS = 45_000;

type Attente = { resoudre: (message: unknown) => void; minuterie: ReturnType<typeof setTimeout> };

export type Session = {
  jeton: string;
  creee: number;
  vu: number;
  /** Messages de l'IA pas encore pris par l'onglet. */
  file: Array<{ rid: string; message: unknown }>;
  /** Réponses attendues par l'IA, par numéro de relais. */
  reponses: Map<string, Attente>;
  /** L'attente longue de l'onglet en cours. */
  onglet: ((messages: Array<{ rid: string; message: unknown }>) => void) | null;
  serie: number;
};

type Registre = { sessions: Map<string, Session>; menage: ReturnType<typeof setInterval> | null };

// Un seul registre par processus, même si Next recharge le module.
const g = globalThis as unknown as { __relaisMcpNodeCad?: Registre };
const registre: Registre = (g.__relaisMcpNodeCad ??= { sessions: new Map(), menage: null });

function menage() {
  const maintenant = Date.now();
  for (const [jeton, s] of registre.sessions) {
    if (maintenant - s.vu > ONGLET_PERDU_MS) fermer(jeton);
  }
}

const FORME_JETON = /^[A-Za-z0-9_-]{43}$/;

/**
 * Ouvre une liaison. `reprendre` : le jeton que ce navigateur a gardé d'un chargement précédent.
 * La session encore en mémoire est rendue telle quelle ; oubliée (onglet fermé plus de deux
 * minutes, site redémarré), elle est rouverte sous le même jeton, pour que l'adresse donnée à l'IA
 * reste bonne. Le jeton reste le seul secret : qui le connaît pouvait déjà piloter l'onglet.
 */
export function ouvrir(reprendre?: string): Session | null {
  registre.menage ??= setInterval(menage, 30_000);
  registre.menage.unref?.();
  menage();
  const garde = typeof reprendre === "string" && FORME_JETON.test(reprendre) ? reprendre : null;
  if (garde) {
    const ancienne = registre.sessions.get(garde);
    if (ancienne) {
      // L'onglet a été rechargé : son ancienne attente repart vide, la session continue.
      ancienne.onglet?.([]);
      ancienne.onglet = null;
      ancienne.vu = Date.now();
      return ancienne;
    }
  }
  if (registre.sessions.size >= SESSIONS_MAX) return null;
  const jeton = garde ?? randomBytes(32).toString("base64url");
  const s: Session = { jeton, creee: Date.now(), vu: Date.now(), file: [], reponses: new Map(), onglet: null, serie: 0 };
  registre.sessions.set(jeton, s);
  return s;
}

export function trouver(jeton: string): Session | null {
  if (!FORME_JETON.test(jeton)) return null;
  return registre.sessions.get(jeton) ?? null;
}

export function fermer(jeton: string) {
  const s = registre.sessions.get(jeton);
  if (!s) return;
  registre.sessions.delete(jeton);
  s.onglet?.([]);
  for (const [, a] of s.reponses) {
    clearTimeout(a.minuterie);
    a.resoudre(null);
  }
}

export function ongletPresent(s: Session): boolean {
  return Date.now() - s.vu < ONGLET_ABSENT_MS;
}

/** L'onglet attend les messages de l'IA (au plus `ATTENTE_ONGLET_MS`). */
export function attendreMessages(s: Session): Promise<Array<{ rid: string; message: unknown }>> {
  s.vu = Date.now();
  if (s.file.length > 0) return Promise.resolve(s.file.splice(0));
  // Une seule attente à la fois : la précédente (onglet rechargé) repart vide.
  s.onglet?.([]);
  return new Promise((resoudre) => {
    const minuterie = setTimeout(() => {
      if (s.onglet === fin) s.onglet = null;
      s.vu = Date.now();
      resoudre([]);
    }, ATTENTE_ONGLET_MS);
    const fin = (messages: Array<{ rid: string; message: unknown }>) => {
      clearTimeout(minuterie);
      s.onglet = null;
      s.vu = Date.now();
      resoudre(messages);
    };
    s.onglet = fin;
  });
}

/** Un message de l'IA pour l'onglet ; la promesse rend la réponse de l'onglet (`null` : aucune). */
export function transmettre(s: Session, message: unknown): Promise<unknown> | null {
  if (s.file.length >= EN_ATTENTE_MAX) return null;
  const rid = `${Date.now().toString(36)}-${(s.serie += 1)}`;
  const reponse = new Promise<unknown>((resoudre) => {
    const minuterie = setTimeout(() => {
      s.reponses.delete(rid);
      resoudre(undefined);
    }, ATTENTE_REPONSE_MS);
    s.reponses.set(rid, { resoudre, minuterie });
  });
  if (s.onglet) s.onglet([{ rid, message }]);
  else s.file.push({ rid, message });
  return reponse;
}

/** Les réponses de l'onglet. */
export function recevoir(s: Session, reponses: Array<{ rid?: unknown; message?: unknown }>) {
  s.vu = Date.now();
  for (const r of reponses) {
    if (typeof r.rid !== "string") continue;
    const a = s.reponses.get(r.rid);
    if (!a) continue;
    s.reponses.delete(r.rid);
    clearTimeout(a.minuterie);
    a.resoudre(r.message ?? null);
  }
}

/** Pour les tests. */
export function _toutFermer() {
  for (const jeton of [...registre.sessions.keys()]) fermer(jeton);
}
