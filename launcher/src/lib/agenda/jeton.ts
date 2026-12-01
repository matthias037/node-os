import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Le jeton du lien d'agenda.
 *
 * ── Ce qu'il est ────────────────────────────────────────────────────────────
 *
 * Un agenda ne sait pas ouvrir de session : il relit une adresse, sans cookie
 * ni en-tête. L'adresse doit donc suffire, et elle est le seul secret. Elle
 * porte l'entreprise, la personne et le numéro de version du lien, scellés par
 * un HMAC dont la clé vit dans `LAUNCHER_ENCRYPTION_KEY` — la même que les
 * secrets chiffrés et les liens de désinscription, sous son propre domaine.
 *
 * ── Signé, PUIS vérifié en base ─────────────────────────────────────────────
 *
 * Le sceau prouve que le lien vient de nous ; il ne dit pas qu'il est encore
 * bon. La route relit donc la version en cours (`agenda_abonnements.version`) :
 * « renouveler le lien » l'augmente, et l'ancien lien cesse de répondre.
 *
 * ⚠️  Le jeton ne donne accès qu'à UNE chose : les échéances de cette personne,
 *     en lecture. Il ne permet ni d'écrire, ni d'ouvrir une session, ni de lire
 *     quoi que ce soit d'un collègue.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 16 octets d'entreprise, 16 de personne, 4 de version. */
const TAILLE_CORPS = 36;

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  if (brut.length !== 32) {
    throw new Error("LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets pour signer les liens d'agenda.");
  }
  return Buffer.from(brut, "utf8");
}

function sceau(corps: string): string {
  return createHmac("sha256", cle()).update(`agenda-abonnement:${corps}`).digest("base64url").slice(0, 32);
}

const octets = (uuid: string) => Buffer.from(uuid.replace(/-/g, ""), "hex");

function enUuid(b: Buffer): string {
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function jetonAgenda(tenantId: string, userId: string, version: number): string {
  if (!UUID.test(tenantId) || !UUID.test(userId) || !Number.isInteger(version) || version < 1) {
    throw new Error("Jeton d'agenda : identifiants invalides.");
  }
  const v = Buffer.alloc(4);
  v.writeUInt32BE(version);
  const corps = Buffer.concat([octets(tenantId), octets(userId), v]).toString("base64url");
  return `${corps}.${sceau(corps)}`;
}

export function lireJetonAgenda(jeton: string): { tenantId: string; userId: string; version: number } | null {
  if (!jeton || jeton.length > 120) return null;
  const point = jeton.indexOf(".");
  if (point <= 0) return null;
  const corps = jeton.slice(0, point);
  const signature = jeton.slice(point + 1);

  const attendu = sceau(corps);
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(attendu, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const brut = Buffer.from(corps, "base64url");
  if (brut.length !== TAILLE_CORPS) return null;
  const version = brut.readUInt32BE(32);
  if (version < 1) return null;
  return { tenantId: enUuid(brut.subarray(0, 16)), userId: enUuid(brut.subarray(16, 32)), version };
}
