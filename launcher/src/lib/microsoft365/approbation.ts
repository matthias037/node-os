import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { urlPublique } from "@/lib/site-url";

/**
 * Le lien d'approbation à transmettre à l'administrateur Microsoft 365 d'une
 * entreprise — et l'état qu'il porte chez Microsoft.
 *
 * ── Un jeton SIGNÉ, sans rien en base ni dans le navigateur ─────────────────
 *
 * Il le faut : le lien est fait pour être transmis à quelqu'un d'autre (le
 * prestataire informatique, qui n'a ni session NØDE OS ni témoin), parfois des
 * jours plus tard. Et il le peut : au retour, rien n'est accordé — on note
 * seulement une information (voir `comptes_relies_approbations`).
 *
 * Google n'a pas d'équivalent : chez lui, chacun consent pour soi.
 */

const PREFIXE = "m365a.";
/** Trente jours : le temps qu'un prestataire informatique ouvre le lien qu'on lui a transmis. */
const DUREE_MS = 30 * 86_400_000;

export const estUnEtatDApprobation = (etat: string) => etat.startsWith(PREFIXE);

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  if (brut.length !== 32) {
    throw new Error("LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets pour signer un lien d'approbation.");
  }
  return Buffer.from(brut, "utf8");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sceau(tenantId: string, echeance: number): string {
  return createHmac("sha256", cle()).update(`microsoft365-approbation:${tenantId}|${echeance}`).digest("base64url").slice(0, 32);
}

/** Le jeton du lien d'approbation d'une entreprise. Il sert aussi d'état chez Microsoft. */
export function etatDApprobation(tenantId: string, maintenant: Date): string {
  const echeance = maintenant.getTime() + DUREE_MS;
  return `${PREFIXE}${tenantId.toLowerCase()}.${echeance.toString(36)}.${sceau(tenantId.toLowerCase(), echeance)}`;
}

/** L'entreprise à qui appartient ce lien d'approbation — ou `null` s'il n'est pas de nous, ou périmé. */
export function lireEtatDApprobation(etat: unknown, maintenant: Date): string | null {
  if (typeof etat !== "string" || !estUnEtatDApprobation(etat) || etat.length > 160) return null;
  const [tenantId, echeanceBrute, recu, ...reste] = etat.slice(PREFIXE.length).split(".");
  if (reste.length > 0 || !tenantId || !echeanceBrute || !recu || !UUID.test(tenantId)) return null;
  const echeance = Number.parseInt(echeanceBrute, 36);
  if (!Number.isFinite(echeance) || echeance < maintenant.getTime() || echeance > maintenant.getTime() + DUREE_MS) {
    return null;
  }
  const a = Buffer.from(recu, "utf8");
  const b = Buffer.from(sceau(tenantId, echeance), "utf8");
  return a.length === b.length && timingSafeEqual(a, b) ? tenantId : null;
}

/**
 * Le lien complet à transmettre à l'administrateur Microsoft 365 d'une
 * entreprise — ou `null` quand la clé de signature manque : pas de lien, et
 * l'écran le dit, plutôt qu'un lien que le retour refuserait.
 */
export function lienDApprobation(tenantId: string, maintenant: Date): string | null {
  try {
    return `${urlPublique()}/api/microsoft365/approbation?e=${encodeURIComponent(etatDApprobation(tenantId, maintenant))}`;
  } catch (err) {
    console.error("[microsoft365] lien d'approbation impossible", err);
    return null;
  }
}
