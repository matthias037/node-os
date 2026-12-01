import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { urlPublique } from "@/lib/site-url";

/**
 * Le jeton du lien « ne plus recevoir de messages ».
 *
 * ── Signé, pas stocké ───────────────────────────────────────────────────────
 *
 * Il porte l'entreprise et l'adresse, scellés par un HMAC dont la clé vit dans
 * `LAUNCHER_ENCRYPTION_KEY` — la même que pour les secrets chiffrés et les
 * codes de pointage, avec son propre domaine. Rien à conserver, rien à faire
 * expirer : un lien reçu il y a six mois désinscrit encore, et c'est le
 * comportement voulu.
 *
 * ⚠️  Le jeton n'ouvre rien d'autre : il ne permet ni de lire l'adresse d'un
 *     tiers, ni de savoir si elle est inscrite. Un jeton forgé sans la clé ne
 *     passe pas la comparaison ; un jeton valide ne fait que retirer une
 *     adresse — le geste que le destinataire a le droit de faire.
 */

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  if (brut.length !== 32) {
    throw new Error("LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets pour signer les jetons.");
  }
  return Buffer.from(brut, "utf8");
}

function sceau(corps: string): string {
  return createHmac("sha256", cle()).update(`growth-desinscription:${corps}`).digest("base64url").slice(0, 32);
}

export function jetonDesinscription(tenantId: string, email: string): string {
  const corps = Buffer.from(`${tenantId}|${email.trim().toLowerCase()}`, "utf8").toString("base64url");
  return `${corps}.${sceau(corps)}`;
}

/**
 * Le lien complet, tel qu'il s'écrit au pied d'un message.
 *
 * Le MÊME pour les séquences et pour les messages que l'agent adresse à un
 * contact relevé sur le web : une seule liste d'oppositions par entreprise, que
 * les deux respectent.
 */
export function lienDeDesinscription(tenantId: string, email: string): string {
  return `${urlPublique()}/growth/desinscription?j=${encodeURIComponent(jetonDesinscription(tenantId, email))}`;
}

export function lireJeton(jeton: string): { tenantId: string; email: string } | null {
  if (!jeton || jeton.length > 600) return null;
  const point = jeton.lastIndexOf(".");
  if (point <= 0) return null;
  const corps = jeton.slice(0, point);
  const signature = jeton.slice(point + 1);
  const attendu = sceau(corps);
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(attendu, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const clair = Buffer.from(corps, "base64url").toString("utf8");
  const barre = clair.indexOf("|");
  if (barre <= 0) return null;
  const tenantId = clair.slice(0, barre);
  const email = clair.slice(barre + 1);
  if (!/^[0-9a-f-]{36}$/i.test(tenantId) || !email.includes("@")) return null;
  return { tenantId, email };
}
