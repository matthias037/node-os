/**
 * La photo de profil — les règles, hors de tout composant.
 *
 * Le navigateur redimensionne (256 px, JPEG) avant d'envoyer ; le serveur ne
 * fait confiance à rien de ce qu'il reçoit : il relit le type dans les
 * PREMIERS OCTETS, pas dans l'en-tête déclaré, et borne la taille.
 */

export const TAILLE_PHOTO_MAX = 300 * 1024;
export const COTE_PHOTO = 256;

export type TypePhoto = "image/jpeg" | "image/png" | "image/webp";

const MOTIF_DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;

/** Le type réel, lu dans la signature du fichier. `null` si ce n'est pas une image connue. */
export function typeReel(octets: Uint8Array): TypePhoto | null {
  if (octets.length < 12) return null;
  if (octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff) return "image/jpeg";
  if (
    octets[0] === 0x89 && octets[1] === 0x50 && octets[2] === 0x4e && octets[3] === 0x47 &&
    octets[4] === 0x0d && octets[5] === 0x0a && octets[6] === 0x1a && octets[7] === 0x0a
  ) {
    return "image/png";
  }
  const ascii = (a: number, b: number) => String.fromCharCode(...octets.slice(a, b));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * Décode une image envoyée en `data:` URL. `null` si elle n'est pas une
 * image JPEG/PNG/WebP, si sa signature contredit son type, ou si elle dépasse.
 */
export function analyserDataUrl(
  brut: unknown,
): { type: TypePhoto; octets: Uint8Array } | null {
  if (typeof brut !== "string") return null;
  const m = MOTIF_DATA_URL.exec(brut.trim());
  if (!m) return null;
  let octets: Uint8Array;
  try {
    octets = Uint8Array.from(Buffer.from(m[2].replace(/\s/g, ""), "base64"));
  } catch {
    return null;
  }
  if (octets.length === 0 || octets.length > TAILLE_PHOTO_MAX) return null;
  const type = typeReel(octets);
  if (!type || type !== m[1]) return null;
  return { type, octets };
}

/** La version d'une photo, telle que l'adresse de l'image la porte. */
export function versionPhoto(modifieLe: Date | string | null | undefined): string | null {
  if (!modifieLe) return null;
  const d = typeof modifieLe === "string" ? new Date(modifieLe) : modifieLe;
  return Number.isNaN(d.getTime()) ? null : String(d.getTime());
}

/**
 * L'adresse de la photo d'une personne : `null` si l'on SAIT qu'elle n'en a
 * pas ; sans `v` quand on ne sait pas encore (`""`) — l'image se demande, et
 * les initiales restent si elle manque.
 */
export function adressePhoto(version: string | null, userId?: string): string | null {
  if (version === null) return null;
  const params = new URLSearchParams();
  if (version) params.set("v", version);
  if (userId) params.set("u", userId);
  const q = params.toString();
  return `/api/settings/profil/photo${q ? `?${q}` : ""}`;
}
