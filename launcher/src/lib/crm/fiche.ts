import { RESSOURCES_CRM } from "@/config/crm";

/**
 * Ce que les panneaux d'une fiche CRM partagent, hors de tout composant —
 * testable sans navigateur.
 */

/** Le chemin de la fiche d'un document du CRM, depuis son doctype. */
export function cheminFiche(doctype: string, nom: string): string | null {
  const r = RESSOURCES_CRM.find((x) => x.doctype === doctype);
  return r ? `/crm/${r.slug}/${encodeURIComponent(nom)}` : null;
}

const ENTITES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/**
 * Une note saisie en texte → paragraphes HTML échappés.
 *
 * `FCRM Note.content` est un éditeur riche : Frappe y attend du HTML. Ce qui
 * vient du clavier est ÉCHAPPÉ — une note collée depuis un e-mail ne doit pas
 * devenir du HTML actif chez le prochain qui l'ouvre.
 */
export function enHtml(texte: string): string {
  return texte
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/[&<>"']/g, (c) => ENTITES[c]).replace(/\n/g, "<br>")}</p>`)
    .join("");
}
