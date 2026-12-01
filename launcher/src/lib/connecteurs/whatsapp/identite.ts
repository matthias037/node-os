/**
 * Qui reçoit : un numéro de téléphone, l'identifiant WhatsApp d'une personne,
 * ou les deux.
 *
 * ── Pourquoi deux identifiants ──────────────────────────────────────────────
 *
 * WhatsApp laisse désormais une personne MASQUER son numéro aux entreprises :
 * elle nous écrit alors sous un identifiant (`from_user_id`), et le champ du
 * numéro (`from`) peut être absent de ce que nous recevons. Relevé dans la
 * documentation de Meta le 08/10/2026 : un message s'envoie alors avec
 * `"recipient": "<identifiant>"` à la place de `"to": "<numéro>"`.
 *
 * On garde donc ce que WhatsApp nous a donné — l'un, l'autre ou les deux — et
 * on écrit au numéro quand on l'a.
 *
 * ── D'où il vient, et c'est ce qui compte ───────────────────────────────────
 *
 * ⚠️  Un destinataire n'est JAMAIS saisi par le Dirigeant. Il est lu dans le
 *     message que la personne nous a envoyé depuis son téléphone : c'est WhatsApp
 *     qui atteste que le numéro est le sien. Rien dans ce module ne fabrique un
 *     destinataire à partir d'un champ de formulaire.
 *
 * ⚠️  PUR : des chaînes en entrée, des chaînes en sortie.
 */

export interface Destinataire {
  /** Le numéro, en chiffres, indicatif compris, sans « + » : « 33612345678 ». */
  tel?: string;
  /** L'identifiant que WhatsApp donne à la personne. */
  id?: string;
}

/** Un numéro international : huit à quinze chiffres (recommandation E.164). */
const TEL = /^\d{8,15}$/;
/** L'identifiant WhatsApp d'une personne : sa forme exacte n'est pas garantie par Meta, on n'en borne que les signes. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/;

/** Ce que WhatsApp nous donne de l'expéditeur, contrôlé. `null` : rien d'utilisable. */
export function lireDestinataire(brut: { tel?: unknown; id?: unknown }): Destinataire | null {
  const tel = typeof brut.tel === "string" ? brut.tel.trim().replace(/^\+/, "") : "";
  const id = typeof brut.id === "string" ? brut.id.trim() : "";
  const d: Destinataire = {};
  if (TEL.test(tel)) d.tel = tel;
  if (ID.test(id)) d.id = id;
  return d.tel || d.id ? d : null;
}

/** Ce qui est rangé — chiffré — dans la colonne « adresse » du canal. */
export function adresseDe(d: Destinataire): string {
  return JSON.stringify({ ...(d.tel ? { tel: d.tel } : {}), ...(d.id ? { id: d.id } : {}) });
}

/** Le destinataire relu depuis la colonne « adresse ». `null` : la valeur n'est pas la nôtre. */
export function destinataireDe(adresse: string): Destinataire | null {
  try {
    const lu = JSON.parse(adresse) as unknown;
    if (typeof lu !== "object" || lu === null || Array.isArray(lu)) return null;
    return lireDestinataire(lu as { tel?: unknown; id?: unknown });
  } catch {
    return null;
  }
}

/**
 * Ce que l'écran peut montrer : les quatre derniers chiffres — assez pour que le
 * Dirigeant reconnaisse de qui il s'agit, pas assez pour appeler.
 */
export function apercuDe(d: Destinataire): string {
  return d.tel ? `numéro en …${d.tel.slice(-4)}` : "numéro masqué";
}

/**
 * Ce qui désigne la personne, une chaîne par identifiant connu — la matière des
 * empreintes (`sceau.ts`). Le préfixe empêche qu'un identifiant fait de
 * chiffres soit pris pour un numéro.
 */
export function clesDe(d: Destinataire): string[] {
  return [...(d.tel ? [`tel:${d.tel}`] : []), ...(d.id ? [`id:${d.id}`] : [])];
}
