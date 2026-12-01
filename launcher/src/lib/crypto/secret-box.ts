import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Chiffrement des secrets stockés en base (AES-256-GCM).
 *
 * ── Ce qu'on protège, et contre quoi ─────────────────────────────────────────
 *
 * Chaque tenant a désormais son propre site Frappe, donc son propre compte de
 * service et sa propre clé d'API. Ces clés donnent un accès complet à l'ERP du
 * client : les stocker en clair reviendrait à ce qu'une lecture de la base — ou
 * une sauvegarde égarée — livre l'ERP de tous les clients d'un coup.
 *
 * La clé de chiffrement vit dans `LAUNCHER_ENCRYPTION_KEY`, donc HORS de la
 * base : un dump PostgreSQL seul ne suffit pas à déchiffrer.
 *
 * ⚠️  Conséquence pour les sauvegardes, symétrique de celle de Frappe : perdre
 *     `LAUNCHER_ENCRYPTION_KEY` rend tous les secrets illisibles, sans message
 *     d'erreur au moment de la restauration. À conserver hors du disque des dumps.
 *
 * ── Pourquoi GCM et pas CBC ──────────────────────────────────────────────────
 *
 * GCM est authentifié : une valeur altérée en base est REJETÉE au déchiffrement
 * au lieu de produire silencieusement des octets faux. Sur une clé d'API, c'est
 * la différence entre une erreur franche et un appel qui échoue sans qu'on sache
 * pourquoi.
 */

const ALGORITHM = "aes-256-gcm";
/** Recommandation NIST pour GCM : 96 bits. */
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function loadKey(): Buffer {
  const raw = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  const key = Buffer.from(raw, "utf8");

  if (key.length !== 32) {
    // Aucun repli sur une clé par défaut, délibérément : une clé en dur publiée
    // avec le code rendrait le chiffrement décoratif tout en laissant croire à
    // une protection. Mieux vaut un refus bruyant.
    throw new Error(
      `LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets (reçu : ${key.length}). ` +
        "Générer avec :  openssl rand -base64 32 | head -c 32",
    );
  }
  return key;
}

export function isEncryptionConfigured(): boolean {
  return (process.env.LAUNCHER_ENCRYPTION_KEY ?? "").length === 32;
}

/**
 * Chiffre une valeur. Le résultat est `iv:tag:données`, en base64url.
 *
 * L'IV est tiré au hasard à chaque appel : chiffrer deux fois la même valeur
 * produit deux résultats différents, ce qui empêche de déduire que deux tenants
 * partagent un secret.
 */
export function encryptSecret(plaintext: string): string {
  const key = loadKey();
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

/** Déchiffre. Lève si la valeur a été altérée — c'est tout l'intérêt de GCM. */
export function decryptSecret(payload: string): string {
  const key = loadKey();
  const parts = payload.split(":");

  if (parts.length !== 3) {
    throw new Error("Secret chiffré malformé : trois segments attendus.");
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");

  if (iv.length !== IV_LENGTH || tag.length !== AUTH_TAG_LENGTH) {
    throw new Error("Secret chiffré malformé : IV ou marqueur d'authenticité invalide.");
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
