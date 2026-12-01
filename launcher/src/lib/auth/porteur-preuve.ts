import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Le témoin qui attache une preuve d'adresse au NAVIGATEUR qui l'a obtenue.
 *
 * ── Le défaut qu'il ferme (11/10/2026) ──────────────────────────────────────
 *
 * La preuve qu'une adresse appartient à quelqu'un — le code à six chiffres
 * recopié, ou la confirmation de Google ou de Microsoft — est une ligne en
 * base, rattachée à l'ADRESSE et à rien d'autre. Pendant l'heure où elle vaut,
 * n'importe quel navigateur qui connaît cette adresse pouvait donc appeler
 * `/api/auth/register` et créer l'espace à la place de la personne : avec le
 * mot de passe de son choix, et le jeton de suivi qui permet d'y inviter qui
 * l'on veut. La personne légitime, arrivée une minute plus tard au bout de son
 * formulaire, se voyait répondre que son adresse est déjà prise.
 *
 * Le navigateur qui prouve l'adresse reçoit désormais ce témoin ; l'inscription
 * l'exige. Il est SIGNÉ pour cette adresse et pour une heure : un autre
 * navigateur ne peut ni le deviner, ni le fabriquer.
 *
 * ── Ce qu'il n'est pas ──────────────────────────────────────────────────────
 *
 * Ce n'est pas la preuve. Seul, il ne vaut rien : la ligne en base reste
 * exigée, à usage unique, et c'est elle qui dit si l'adresse a été prouvée par
 * un code ou par un fournisseur. Le témoin dit seulement « c'est bien ici que
 * cela s'est passé ».
 *
 * ⚠️  Rien n'est écrit en base, et c'est voulu : une colonne de plus aurait
 *     demandé une migration pour un contrôle qui tient en une signature.
 */

export const COOKIE_PREUVE = "nodeos_preuve";

/** La durée d'une preuve (`FENETRE_PREUVE_MINUTES`) : au-delà, la ligne en base ne vaut plus rien non plus. */
export const DUREE_PORTEUR_S = 60 * 60;

/** Le seul chemin qui lit le témoin : il n'est envoyé nulle part ailleurs. */
export const CHEMIN_DU_PORTEUR = "/api/auth/register";

function cle(): Buffer | null {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  return brut.length === 32 ? Buffer.from(brut, "utf8") : null;
}

const normaliser = (email: string) => email.trim().toLowerCase();

function sceau(secret: Buffer, email: string, echeance: number): string {
  return createHmac("sha256", secret).update(`preuve-adresse:${normaliser(email)}|${echeance}`).digest("base64url");
}

/**
 * L'instance sait-elle signer ?
 *
 * Sans clé, l'attache n'est pas exigée : c'est un défaut de configuration, dit
 * dans les journaux, pas une raison de refuser toutes les inscriptions (même
 * règle que l'instance sans messagerie).
 */
export function attacheExigee(): boolean {
  return cle() !== null;
}

/** Le témoin à remettre au navigateur qui vient de prouver cette adresse — `null` sans clé de signature. */
export function porteurDePreuve(email: string, maintenant: Date): string | null {
  const secret = cle();
  if (!secret) return null;
  const echeance = maintenant.getTime() + DUREE_PORTEUR_S * 1000;
  return `${echeance.toString(36)}.${sceau(secret, email, echeance)}`;
}

/** Ce témoin est-il celui de CETTE adresse, et vaut-il encore ? */
export function porteurValable(temoin: string | undefined | null, email: string, maintenant: Date): boolean {
  const secret = cle();
  if (!secret || typeof temoin !== "string") return false;
  const [echeanceBrute, recu, ...reste] = temoin.split(".");
  if (reste.length > 0 || !echeanceBrute || !recu) return false;
  const echeance = Number.parseInt(echeanceBrute, 36);
  const t = maintenant.getTime();
  // Ni périmé, ni daté d'un futur que nous n'aurions pas pu signer.
  if (!Number.isFinite(echeance) || echeance < t || echeance > t + DUREE_PORTEUR_S * 1000) return false;
  const a = Buffer.from(recu, "utf8");
  const b = Buffer.from(sceau(secret, email, echeance), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Les réglages du témoin : illisible par la page, envoyé à la seule route qui le lit. */
export function reglagesDuPorteur(): {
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
    path: CHEMIN_DU_PORTEUR,
    maxAge: DUREE_PORTEUR_S,
  };
}
