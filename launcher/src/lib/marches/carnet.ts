import { ajouterInterlocuteur, creerDocument, lireDocument, listerDocuments } from "@/lib/erp/api";
import { contactDuCarnet } from "@/lib/marches/contact";
import type { ContactDuDossier } from "@/lib/marches/dossier";

/**
 * Ajouter le contact d'un avis au CARNET de l'entreprise, et le rattacher à
 * l'affaire quand le marché est suivi.
 *
 * ── Qui écrit, et avec quels droits ─────────────────────────────────────────
 *
 * Le navigateur, chez Frappe, avec la session de la personne — comme « Suivre »
 * (`suivre.ts`). C'est elle qui décide de recopier ce contact chez elle ; nous
 * n'en gardons rien.
 *
 * ── Les écritures, dans cet ordre ───────────────────────────────────────────
 *
 *   1. le contact est-il déjà au carnet ? On le cherche par son ADRESSE : deux
 *      marchés du même acheteur ne font pas deux fiches ;
 *   2. sinon il est créé (`contactDuCarnet` l'a mis aux bornes de Frappe) ;
 *   3. s'il y a une affaire, il lui est rattaché — sauf s'il l'est déjà.
 *
 * ⚠️  `add_contact` rattache DEUX FOIS un contact qu'on lui donne deux fois
 *     (mesuré sur un vrai Frappe) : l'affaire est donc relue avant.
 *
 * ⚠️  Le rattachement est un plus, pas une condition : s'il est refusé, le
 *     contact est au carnet quand même, et on le dit (`rattache: false`).
 */

/** Ce par quoi on écrit chez Frappe : le navigateur à l'écran, la vraie API dans l'essai (`scripts/essai-marches-frappe.mts`). */
export interface Carnet {
  creer(doctype: string, doc: Record<string, unknown>): Promise<{ name: string }>;
  lister(doctype: string, options: { champs: string[]; filtres: Record<string, unknown>; limite: number }): Promise<{ name: string }[]>;
  lire(doctype: string, nom: string): Promise<Record<string, unknown>>;
  rattacher(affaire: string, contact: string): Promise<void>;
}

const PAR_LE_NAVIGATEUR: Carnet = { creer: creerDocument, lister: listerDocuments, lire: lireDocument, rattacher: ajouterInterlocuteur };

export interface ContactInscrit {
  /** Le nom de la fiche au carnet. */
  contact: string;
  /** Vrai quand il y était déjà : rien n'a été créé. */
  existait: boolean;
  /** `null` : pas d'affaire à laquelle le rattacher. `false` : le rattachement a été refusé. */
  rattache: boolean | null;
}

/** Levée quand l'avis ne donne ni adresse ni téléphone utilisables : il n'y a rien à mettre au carnet. */
export class ContactInutilisable extends Error {
  constructor() {
    super("Ce contact n'a ni adresse e-mail ni téléphone utilisables.");
    this.name = "ContactInutilisable";
  }
}

export async function inscrireAuCarnet(contact: ContactDuDossier, acheteur: string, affaire: string | null, carnet: Carnet = PAR_LE_NAVIGATEUR): Promise<ContactInscrit> {
  const fiche = contactDuCarnet(contact, acheteur);
  if (!fiche) throw new ContactInutilisable();

  const courriel = (fiche.email_ids as { email_id: string }[] | undefined)?.[0]?.email_id;
  const connus = courriel ? await carnet.lister("Contact", { champs: ["name"], filtres: { email_id: courriel }, limite: 1 }) : [];
  const existait = connus.length > 0;
  const nom = existait ? connus[0].name : (await carnet.creer("Contact", fiche)).name;
  if (!affaire) return { contact: nom, existait, rattache: null };

  try {
    const lies = (await carnet.lire("CRM Deal", affaire)).contacts;
    const deja = Array.isArray(lies) && lies.some((l) => (l as { contact?: unknown }).contact === nom);
    if (!deja) await carnet.rattacher(affaire, nom);
    return { contact: nom, existait, rattache: true };
  } catch {
    return { contact: nom, existait, rattache: false };
  }
}

/** Ce que l'écran dit après le geste. */
export function phraseDuCarnet(inscrit: ContactInscrit): string {
  const carnet = inscrit.existait ? "Ce contact était déjà dans vos interlocuteurs" : "Ajouté à vos interlocuteurs";
  if (inscrit.rattache === null) return `${carnet}.`;
  return inscrit.rattache ? `${carnet}, et rattaché à l'affaire.` : `${carnet} — mais il n'a pas pu être rattaché à l'affaire.`;
}
