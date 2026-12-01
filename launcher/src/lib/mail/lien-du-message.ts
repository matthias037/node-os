import { RESSOURCES_ERP } from "@/config/erp";

/**
 * Où ouvrir le document ou la fiche auquel un message est rattaché.
 *
 * À part de `lib/mail/messages.ts`, qui ne s'exécute que sur le serveur : ce
 * calcul ne lit rien, et le panneau de lecture doit pouvoir s'afficher aussi
 * sur la planche de charte (`components/admin/temoin-mail.tsx`).
 */

/**
 * Vers quel écran mène un message rattaché à un document.
 *
 * ── Le cœur du raccordement aux autres logiciels ────────────────────────────
 *
 * `enable_automatic_linking` fait que Frappe pose `reference_doctype` /
 * `reference_name` sur la réponse d'un client à un devis. Sans cette table, ce
 * rattachement resterait invisible : on saurait qu'un lien existe sans savoir
 * où l'ouvrir.
 *
 * ⚠️  Ne mène QU'À des écrans qui existent. Un doctype non reconnu n'affiche
 *     aucun lien — plutôt qu'un lien mort, qui laisse croire à un écran manquant
 *     alors que le rattachement, lui, a bien eu lieu.
 *
 * ── Déduits du registre, jamais recopiés ────────────────────────────────────
 *
 * ⚠️  Une table écrite à la main aurait été fausse dès la première lecture : les
 *     chemins réels sont `/erp/clients`, `/erp/devis`, `/erp/factures-vente` —
 *     pas ceux qu'on devine depuis le nom du doctype. Et elle se serait
 *     désynchronisée au premier renommage de slug, en produisant précisément les
 *     liens morts que le paragraphe précédent dit éviter.
 */
const ECRANS_ERP = new Map(
  RESSOURCES_ERP.filter((r) => r.base === "erp").map((r) => [
    r.doctype,
    { slug: r.slug, libelle: r.libelleSingulier },
  ]),
);

/**
 * Le CRM a ses écrans ici, sous `/crm/pistes` et `/crm/affaires`.
 *
 * ⚠️  Ces deux lignes portaient « leads » et « deals », les adresses de
 *     l'ancienne application : le lien d'un message vers sa piste menait à une
 *     page introuvable (relevé le 01/10/2026) — le lien mort que ce module dit
 *     éviter.
 */
const ECRANS_CRM: Record<string, { segment: string; libelle: string }> = {
  "CRM Lead": { segment: "pistes", libelle: "la piste" },
  "CRM Deal": { segment: "affaires", libelle: "l'affaire" },
};

export function lienDuMessage(
  doctype: string | null,
  nom: string | null,
): { href: string; libelle: string } | null {
  if (!doctype || !nom) return null;

  const crm = ECRANS_CRM[doctype];
  if (crm) {
    return { href: `/crm/${crm.segment}/${encodeURIComponent(nom)}`, libelle: crm.libelle };
  }

  const erp = ECRANS_ERP.get(doctype);
  if (erp) {
    return { href: `/erp/${erp.slug}/${encodeURIComponent(nom)}`, libelle: erp.libelle };
  }

  // Rattaché à quelque chose qu'on ne sait pas ouvrir : aucun lien, plutôt
  // qu'un lien mort qui ferait douter du rattachement lui-même.
  return null;
}
