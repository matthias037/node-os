import { randomBytes } from "node:crypto";

/**
 * Protection CSRF du flux OAuth, par nonce à usage unique.
 *
 * Pas de secret à gérer : au départ on pose un nonce dans un cookie httpOnly
 * ET dans le paramètre `state` de l'URL Google. Au retour, on vérifie que les
 * deux coïncident — un tiers ne peut pas forger un `state` sans connaître le
 * cookie. L'identifiant du connecteur voyage dans le `state` pour que le
 * callback (partagé) sache quoi brancher.
 */
export const OAUTH_STATE_COOKIE = "nodeos_oauth_state";

interface StatePayload {
  /** id du connecteur (ex. "google-calendar"). */
  c: string;
  /** nonce aléatoire. */
  n: string;
}

export function createState(connectorId: string): { state: string; nonce: string } {
  const nonce = randomBytes(24).toString("base64url");
  const payload: StatePayload = { c: connectorId, n: nonce };
  const state = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { state, nonce };
}

export function parseState(state: string): StatePayload | null {
  try {
    const json = Buffer.from(state, "base64url").toString("utf8");
    const payload = JSON.parse(json) as StatePayload;
    if (typeof payload.c === "string" && typeof payload.n === "string") {
      return payload;
    }
  } catch {
    // state illisible → traité comme invalide
  }
  return null;
}

/** Compare en temps constant pour ne pas fuiter d'information par timing. */
export function nonceMatches(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
