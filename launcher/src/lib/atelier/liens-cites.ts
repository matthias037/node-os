import "server-only";

import { cheminDeFiche } from "@/lib/atelier/comme-l-ecran";
import type { MessageAtelier } from "@/lib/atelier/depot";
import type { LienEcran } from "@/lib/atelier/fil";

/**
 * Les fiches qu'une réponse cite, à ouvrir d'UN CLIC.
 *
 * ── Pourquoi ───────────────────────────────────────────────────────────────
 *
 * Sa demande du 14/10/2026 : « chaque action doit être actionnable avec un
 * bouton ». L'assistant cite chaque document avec son identifiant (consigne,
 * règle 21) — « SPGI (CRM-LEAD-2026-00102) » —, et la personne devait ensuite
 * le retrouver elle-même dans la liste. Chaque fiche citée — par son
 * identifiant ou par son nom — devient un bouton sous la réponse.
 *
 * ── D'où vient le lien ─────────────────────────────────────────────────────
 *
 * Jamais de la réponse : un identifiant n'y dit pas son TYPE, et la numérotation
 * change d'un site à l'autre (« ACC-SINV-… » ici, « FAC-… » ailleurs). Le type
 * est relu dans ce que les OUTILS ont rendu pendant la conversation — une liste,
 * une fiche, une recherche — et le chemin vient du registre des écrans
 * (`cheminDeFiche`). Un identifiant que rien n'a lu n'a donc pas de bouton :
 * c'est aussi celui qui pourrait être inventé.
 */

/** Au-delà, c'est une liste — et une liste a son écran (`ouvrir_ecran`). */
export const LIENS_CITES_MAX = 8;

/** Les champs qui nomment une fiche, du plus parlant au moins parlant. */
// L'entreprise AVANT la personne : on cherche « EURL JULIEN ANDRE », pas « Julien ANDRE ».
const CHAMPS_DE_TITRE = [
  "organization", "organization_name", "customer_name", "lead_name", "party_name", "title", "subject",
  "employee_name", "project_name", "item_name", "supplier_name", "first_name", "customer",
] as const;

export interface FicheLue {
  doctype: string;
  titre?: string;
}

/**
 * Ce que les outils ont rendu : chaque identifiant, son type, et un nom lisible.
 *
 * Le type d'une ligne est celui de la liste qui la porte (`type_document`), ou
 * celui qu'elle déclare (`doctype`) ; une tâche dit aussi la fiche à laquelle
 * elle est rattachée (`reference_doctype`, `reference_docname`).
 */
export function fichesLues(fil: readonly MessageAtelier[], fiches = new Map<string, FicheLue>()): Map<string, FicheLue> {
  const noter = (nom: unknown, doctype: string | undefined, titre?: unknown) => {
    if (typeof nom !== "string" || !nom || !doctype) return;
    const deja = fiches.get(nom);
    const lisible = typeof titre === "string" && titre.trim() ? titre.trim() : deja?.titre;
    fiches.set(nom, { doctype, ...(lisible ? { titre: lisible } : {}) });
  };
  const relever = (v: unknown, doctype: string | undefined): void => {
    if (Array.isArray(v)) {
      for (const x of v) relever(x, doctype);
      return;
    }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    const ici = typeof o.type_document === "string" ? o.type_document : typeof o.doctype === "string" ? o.doctype : doctype;
    const titre = CHAMPS_DE_TITRE.map((c) => o[c]).find((x) => typeof x === "string" && x.trim());
    noter(o.name, ici, titre);
    noter(o.identifiant, ici, titre);
    if (typeof o.reference_doctype === "string") noter(o.reference_docname, o.reference_doctype);
    for (const x of Object.values(o)) if (x && typeof x === "object") relever(x, ici);
  };

  for (const m of fil) {
    if (m.role !== "outil" || m.outilStatut !== "execute") continue;
    const doctype = typeof m.outilParams?.type_document === "string" ? m.outilParams.type_document : undefined;
    relever(m.outilParams, undefined);
    relever(m.outilResultat, doctype);
  }
  return fiches;
}

/**
 * Un nom qu'on peut chercher dans une réponse sans se tromper : quatre signes au
 * moins, et une majuscule ou un chiffre. « moi » — un vrai client d'essai de son
 * espace — ou « test » ne deviennent jamais des boutons sur chaque phrase.
 */
function citable(nom: string): boolean {
  return nom.trim().length >= 4 && /[\p{Lu}\p{N}]/u.test(nom);
}

/** Où la réponse cite ce nom — mot pour mot, en entier —, ou -1. */
function position(texte: string, nom: string): number {
  const echappe = nom.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${echappe}(?![\\p{L}\\p{N}])`, "u").exec(texte)?.index ?? -1;
}

/**
 * Les boutons d'une réponse : un par fiche citée ET lue, dans l'ordre où la
 * réponse les cite — par son identifiant (« CRM-LEAD-2026-00102 ») ou par son
 * nom (« Couverture Lemoine », « SPGI »).
 */
export function liensDepuis(texte: string, fiches: ReadonlyMap<string, FicheLue>): LienEcran[] {
  const trouves: { ou: number; lien: LienEcran }[] = [];
  const vus = new Set<string>();
  for (const [id, fiche] of fiches) {
    const href = cheminDeFiche(fiche.doctype, id);
    if (!href || vus.has(href)) continue;
    const ou = [id, fiche.titre]
      .filter((nom): nom is string => Boolean(nom) && citable(String(nom)))
      .map((nom) => position(texte, nom))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)[0];
    if (ou === undefined) continue;
    vus.add(href);
    trouves.push({ ou, lien: { href, libelle: fiche.titre && fiche.titre !== id ? fiche.titre : id } });
  }
  return trouves
    .sort((a, b) => a.ou - b.ou)
    .slice(0, LIENS_CITES_MAX)
    .map((t) => t.lien);
}

/** Les mêmes, depuis le fil entier. */
export function liensCites(texte: string, fil: readonly MessageAtelier[]): LienEcran[] {
  return liensDepuis(texte, fichesLues(fil));
}
