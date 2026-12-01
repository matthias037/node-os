import "server-only";

import { createHmac } from "node:crypto";

import { clesDe, type Destinataire } from "@/lib/connecteurs/whatsapp/identite";

/**
 * Les empreintes : de quoi RETROUVER sans pouvoir RELIRE.
 *
 * ── Deux choses à retrouver ─────────────────────────────────────────────────
 *
 *   • une INVITATION, par le code que la personne nous envoie ;
 *   • les CANAUX d'une personne, par le numéro qui vient de répondre « STOP ».
 *
 * Ni le code ni le numéro ne sont en clair dans la base (le numéro y est
 * chiffré avec un aléa : on ne peut rien y chercher). On y range donc leur
 * empreinte — un HMAC-SHA256 dont la clé vit HORS de la base
 * (`LAUNCHER_ENCRYPTION_KEY`). Une copie de la base ne permet ni de retrouver un
 * code, ni de vérifier si tel numéro reçoit les notifications de telle
 * entreprise : sans la clé, une empreinte ne se recalcule pas.
 *
 * ⚠️  Un simple SHA-256 du numéro ne protégerait rien : il n'existe que
 *     quelques centaines de millions de numéros français, et on les essaie
 *     tous en une heure.
 */

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  if (brut.length !== 32) {
    throw new Error("LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets pour sceller une empreinte WhatsApp.");
  }
  return Buffer.from(brut, "utf8");
}

/**
 * @param domaine Ce que l'empreinte désigne. Il entre dans le calcul : l'empreinte
 *                d'un code ne peut pas être prise pour celle d'un numéro.
 */
function empreinte(domaine: "invitation" | "destinataire", valeur: string): string {
  return createHmac("sha256", cle()).update(`whatsapp-${domaine}:${valeur}`).digest("hex");
}

/** L'empreinte d'un code d'invitation, dans sa forme normalisée (`codes.ts`). */
export const empreinteDuCode = (code: string): string => empreinte("invitation", code);

/** Une empreinte par identifiant connu de la personne : son numéro, son identifiant WhatsApp. */
export const empreintesDuDestinataire = (d: Destinataire): string[] => clesDe(d).map((c) => empreinte("destinataire", c));
