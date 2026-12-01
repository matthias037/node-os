import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { withoutTenant } from "@/lib/db/tenant";

/**
 * Le compte NØDE CAD : une adresse prouvée, et rien d'autre.
 *
 * ── Pourquoi pas un espace NØDE OS ──────────────────────────────────────────
 *
 * Télécharger NØDE CAD demande un compte (décision de Matthias, 24/10/2026),
 * mais un compte LÉGER : l'inscription de NØDE OS provisionne un site Frappe et
 * une base de données par compte. Ici, la personne recopie un code à six
 * chiffres (`/api/cad/code`), une ligne est écrite dans `node_cad_comptes`, et
 * son navigateur reçoit un témoin signé. C'est tout.
 *
 * ── Le témoin ───────────────────────────────────────────────────────────────
 *
 * `nodeos_cad` porte l'adresse, une échéance et un sceau HMAC (même clé que
 * `lib/auth/porteur-preuve`). Il n'est envoyé qu'aux chemins `/cad…` : la page,
 * qui l'utilise pour montrer les boutons, et les installateurs, que Caddy ne
 * sert qu'après avoir demandé à `/api/cad/autorisation` si le témoin vaut.
 *
 * ⚠️  Sans clé de signature, aucun témoin n'est posé et AUCUN téléchargement
 *     n'est ouvert : contrairement à l'inscription, rien ne presse ici, et une
 *     porte qui s'ouvre toute seule ne serait plus une porte.
 */

export const COOKIE_NODE_CAD = "nodeos_cad";

/** Un an : le compte sert à retélécharger une nouvelle version sans tout refaire. */
export const DUREE_COMPTE_S = 365 * 24 * 60 * 60;

/** Le témoin ne part que vers la page et ses installateurs. */
export const CHEMIN_DU_COMPTE = "/cad";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function cle(): Buffer | null {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  return brut.length === 32 ? Buffer.from(brut, "utf8") : null;
}

const normaliser = (email: string) => email.trim().toLowerCase();

/**
 * Le sceau d'un témoin (`node-cad`, le navigateur) ou d'un jeton de
 * l'application (`node-cad-app`) : même clé, usage écrit dans ce qui est signé,
 * pour qu'un témoin ne serve jamais de jeton, ni l'inverse.
 */
function sceau(secret: Buffer, email: string, echeance: number, usage = USAGE_TEMOIN): string {
  return createHmac("sha256", secret).update(`${usage}:${normaliser(email)}|${echeance}`).digest("base64url");
}

const USAGE_TEMOIN = "node-cad";
const USAGE_APPLICATION = "node-cad-app";

/** L'instance sait-elle signer ? Sans cela, la page dit que le téléchargement est fermé. */
export function comptesOuverts(): boolean {
  return cle() !== null;
}

/** Le témoin à remettre au navigateur qui vient de prouver cette adresse — `null` sans clé. */
export function temoinDuCompte(email: string, maintenant: Date): string | null {
  return signer(email, maintenant, USAGE_TEMOIN);
}

/** L'adresse que ce témoin atteste, s'il vaut encore — sinon `null`. */
export function adresseDuTemoin(temoin: string | undefined | null, maintenant: Date): string | null {
  return lire(temoin, maintenant, USAGE_TEMOIN)?.email ?? null;
}

/**
 * Le jeton que l'APPLICATION reçoit après le code à six chiffres
 * (`PUT /api/cad/code` avec `application: true`) et présente ensuite à NØDE IA
 * (`Authorization: Bearer …`). Même forme que le témoin, autre usage signé.
 */
export function jetonApplication(email: string, maintenant: Date): string | null {
  return signer(email, maintenant, USAGE_APPLICATION);
}

/**
 * L'adresse qu'un jeton de l'application atteste, et quand il a été émis (pour
 * `jetons_valides_apres`) — `null` s'il ne vaut rien.
 */
export function lireJetonApplication(
  jeton: string | undefined | null,
  maintenant: Date,
): { email: string; emisLe: Date } | null {
  return lire(jeton, maintenant, USAGE_APPLICATION);
}

/** Le jeton porté par `Authorization: Bearer …`, ou `null`. */
export function jetonDeLEntete(entete: string | null): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(entete?.trim() ?? "");
  return m ? m[1] : null;
}

function signer(email: string, maintenant: Date, usage: string): string | null {
  const secret = cle();
  if (!secret || !EMAIL.test(normaliser(email))) return null;
  const echeance = maintenant.getTime() + DUREE_COMPTE_S * 1000;
  const adresse = Buffer.from(normaliser(email), "utf8").toString("base64url");
  return `${echeance.toString(36)}.${adresse}.${sceau(secret, email, echeance, usage)}`;
}

function lire(
  signe: string | undefined | null,
  maintenant: Date,
  usage: string,
): { email: string; emisLe: Date } | null {
  const secret = cle();
  if (!secret || typeof signe !== "string" || signe.length > 600) return null;
  const [echeanceBrute, adresse, recu, ...reste] = signe.split(".");
  if (reste.length > 0 || !echeanceBrute || !adresse || !recu) return null;
  const echeance = Number.parseInt(echeanceBrute, 36);
  const t = maintenant.getTime();
  if (!Number.isFinite(echeance) || echeance < t || echeance > t + DUREE_COMPTE_S * 1000) return null;
  const email = Buffer.from(adresse, "base64url").toString("utf8");
  if (!EMAIL.test(email)) return null;
  const a = Buffer.from(recu, "utf8");
  const b = Buffer.from(sceau(secret, email, echeance, usage), "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { email, emisLe: new Date(echeance - DUREE_COMPTE_S * 1000) };
}

/** Les réglages du témoin : illisible par la page, envoyé aux seuls chemins `/cad…`. */
export function reglagesDuCompte(): {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: (process.env.NODE_OS_PUBLIC_URL ?? "").startsWith("https://"),
    path: CHEMIN_DU_COMPTE,
    maxAge: DUREE_COMPTE_S,
  };
}

/** Ouvre le compte, ou note une nouvelle preuve pour une adresse déjà connue. */
export async function ouvrirCompte(email: string): Promise<void> {
  const adresse = normaliser(email);
  if (!EMAIL.test(adresse) || adresse.length > 255) return;
  await withoutTenant(async (tx) => {
    await tx.query(
      `INSERT INTO node_cad_comptes (email) VALUES ($1)
       ON CONFLICT (LOWER(email)) DO UPDATE SET verifie_le = now()`,
      [adresse],
    );
  });
}

/** Compte un téléchargement. Ne lève jamais : un compteur ne doit pas fermer la porte. */
export async function noterTelechargement(email: string): Promise<void> {
  try {
    await withoutTenant(async (tx) => {
      await tx.query(
        `UPDATE node_cad_comptes
            SET telechargements = telechargements + 1, dernier_le = now()
          WHERE LOWER(email) = $1`,
        [normaliser(email)],
      );
    });
  } catch (err) {
    console.error("[node-cad] téléchargement non compté.", err);
  }
}

/** Un compte NØDE CAD, avec ce que NØDE IA en lit. */
export interface CompteNodeCad {
  id: string;
  email: string;
  stripe_customer_id: string | null;
  abonnement_id: string | null;
  abonnement_statut: string | null;
  abonnement_fin: Date | null;
  essai_fin: Date | null;
  essai_demande_le: Date | null;
  jetons_valides_apres: Date | null;
}

const COLONNES_COMPTE = `id, email, stripe_customer_id, abonnement_id, abonnement_statut, abonnement_fin,
       essai_fin, essai_demande_le, jetons_valides_apres`;

/** Le compte de cette adresse, ou `null`. */
export async function compteParEmail(email: string): Promise<CompteNodeCad | null> {
  const adresse = normaliser(email);
  if (!EMAIL.test(adresse)) return null;
  return withoutTenant(async (tx) => {
    const r = await tx.query<CompteNodeCad>(
      `SELECT ${COLONNES_COMPTE} FROM node_cad_comptes WHERE LOWER(email) = $1`,
      [adresse],
    );
    return r.rows[0] ?? null;
  });
}

/**
 * Le compte d'une requête de l'application : un jeton valable, d'un compte qui
 * existe, émis après la dernière déconnexion de tous les appareils.
 */
export async function compteDuJeton(entete: string | null, maintenant: Date): Promise<CompteNodeCad | null> {
  const jeton = lireJetonApplication(jetonDeLEntete(entete), maintenant);
  if (!jeton) return null;
  const compte = await compteParEmail(jeton.email);
  if (!compte) return null;
  if (compte.jetons_valides_apres && jeton.emisLe < compte.jetons_valides_apres) return null;
  return compte;
}
