import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * La preuve qu'un essai vient d'être accepté — pour les services qui ne disent
 * pas si le message est arrivé.
 *
 * ── Le geste en deux temps ──────────────────────────────────────────────────
 *
 * Pour Teams, l'enregistrement d'un canal se fait en deux appels :
 *
 *   1. l'essai part ; Microsoft l'accepte ; RIEN n'est enregistré, et l'écran
 *      demande à la personne de regarder son canal ;
 *   2. elle confirme que le message y est : le canal est enregistré.
 *
 * Entre les deux, le serveur ne garde rien. Il rend cette preuve au premier
 * appel et la redemande au second : elle atteste que CET espace a fait accepter
 * un essai à CETTE adresse il y a moins d'un quart d'heure. Sans elle, le second
 * appel suffirait seul à enregistrer n'importe quelle adresse sans aucun essai —
 * et l'on retrouverait l'ancien écran, qui affichait « Branché » sur parole.
 *
 * ⚠️  Elle ne prouve pas que le message est ARRIVÉ : seul l'œil de la personne
 *     le peut. Elle prouve que l'essai a eu lieu.
 */

const DUREE_MS = 15 * 60 * 1000;

function cle(): Buffer {
  const brut = process.env.LAUNCHER_ENCRYPTION_KEY ?? "";
  if (brut.length !== 32) {
    throw new Error("LAUNCHER_ENCRYPTION_KEY doit faire exactement 32 octets pour signer une preuve d'essai.");
  }
  return Buffer.from(brut, "utf8");
}

function sceau(tenantId: string, objet: string, echeance: number): string {
  return createHmac("sha256", cle()).update(`connecteurs-essai:${tenantId}|${objet}|${echeance}`).digest("base64url").slice(0, 32);
}

/**
 * @param objet Ce qui a été essayé : l'adresse d'un canal à créer, ou
 *              « rallumer:<identifiant> » pour un canal à remettre en service.
 */
export function preuveDEssai(tenantId: string, objet: string, maintenant: Date): string {
  const echeance = maintenant.getTime() + DUREE_MS;
  return `${echeance.toString(36)}.${sceau(tenantId, objet, echeance)}`;
}

export function preuveValable(tenantId: string, objet: string, preuve: unknown, maintenant: Date): boolean {
  if (typeof preuve !== "string" || preuve.length > 80) return false;
  const point = preuve.indexOf(".");
  if (point <= 0) return false;
  const echeance = Number.parseInt(preuve.slice(0, point), 36);
  if (!Number.isFinite(echeance) || echeance < maintenant.getTime() || echeance > maintenant.getTime() + DUREE_MS) return false;
  const a = Buffer.from(preuve.slice(point + 1), "utf8");
  const b = Buffer.from(sceau(tenantId, objet, echeance), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Ce qu'une demande d'enregistrement (ou de rallumage) doit faire.
 *
 *   • `essayer` puis `enregistrer` — Slack, Discord, Google Chat, une
 *     automatisation : leur réponse dit si le message est arrivé ;
 *   • `essayer` puis `demander` — Teams, premier temps : l'essai part, RIEN
 *     n'est enregistré, et l'écran demande à la personne de regarder ;
 *   • `enregistrer` — Teams, second temps : elle a confirmé, et sa preuve vaut ;
 *   • `refuser` — la preuve est périmée, ou vaut pour une autre adresse.
 */
export type DecisionDEnregistrement =
  | { geste: "essayer"; puis: "enregistrer" | "demander" }
  | { geste: "enregistrer" }
  | { geste: "refuser" };

/**
 * LA décision, au même endroit pour la création et pour le rallumage.
 *
 * ⚠️  La première ligne est la plus importante. Une preuve présentée pour un
 *     service qui n'en demande pas est IGNORÉE : sans cela, il suffirait
 *     d'ajouter une preuve — même valable, obtenue pour un canal Teams — à une
 *     demande Slack pour enregistrer une adresse sans qu'aucun message n'y soit
 *     jamais parti.
 */
export function deciderEnregistrement(o: {
  /** Le service accepte un envoi sans dire s'il l'a publié (`DefinitionGenre.confirmation`). */
  confirmation: boolean;
  /** Ce que le navigateur a présenté — `undefined` s'il n'a rien présenté. */
  preuve: unknown;
  valable: (preuve: unknown) => boolean;
}): DecisionDEnregistrement {
  if (!o.confirmation) return { geste: "essayer", puis: "enregistrer" };
  if (o.preuve === undefined) return { geste: "essayer", puis: "demander" };
  return o.valable(o.preuve) ? { geste: "enregistrer" } : { geste: "refuser" };
}
