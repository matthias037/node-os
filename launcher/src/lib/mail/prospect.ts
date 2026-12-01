import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { estExpediteurAutomatique } from "@/lib/mail/expediteur";
import type { MessageResume } from "@/lib/mail/messages";

/**
 * « Cet expéditeur n'est pas encore dans votre CRM. »
 *
 * ── Ce qui a remplacé quoi ─────────────────────────────────────────────────
 *
 * Le CRM CRÉAIT une fiche dès qu'un inconnu écrivait sur une boîte dont la case
 * était cochée. Mesuré sur la première boîte réellement raccordée : quarante-
 * sept prospects en deux minutes — Deezer, Deliveroo, La Poste, des alertes de
 * sécurité Google. Aucun n'était un prospect.
 *
 * Le propriétaire a tranché : « il faut pas que les prospects se créent
 * automatiquement, il faut que l'action soit proposée ». C'est aussi la règle du
 * produit — un assistant PROPOSE, il n'exécute pas — et elle vaut d'autant plus
 * ici que la donnée créée est visible par toute l'entreprise et se supprime une
 * par une.
 *
 * ── Pourquoi la détection est DÉTERMINISTE ─────────────────────────────────
 *
 * Aucun modèle de langage n'intervient. « Cette adresse a-t-elle déjà une fiche
 * ? » est une question à réponse exacte : on la pose à la base. Y mettre un
 * modèle coûterait des crédits pour rendre une réponse moins fiable.
 */

export interface ProspectPropose {
  adresse: string;
  /** Nom affiché par l'expéditeur, tel quel. Jamais découpé. */
  nom: string;
}

/**
 * Parmi ces messages, lesquels viennent d'un expéditeur SANS fiche CRM ?
 *
 * ── Un seul appel, jamais un par message ───────────────────────────────────
 *
 * ⚠️  Interroger le CRM pour chaque ligne affichée ferait cinquante allers-
 *     retours HTTP vers Frappe sur le chemin de rendu de la page. On regroupe,
 *     et on plafonne : le filtre voyage dans la chaîne de requête d'un GET, qui
 *     a une longueur limitée.
 *
 * ── Pourquoi on n'interroge PAS le doctype Contact ─────────────────────────
 *
 * ⚠️  Ce serait le réflexe, et il ne marche pas : nos comptes portent
 *     `create_contact: 1`, donc Frappe fabrique déjà un Contact pour CHAQUE
 *     expéditeur à la relève. Mesuré : quarante-sept expéditeurs sur
 *     quarante-sept en avaient un. La proposition ne se serait jamais affichée,
 *     et le défaut serait passé pour « la fonctionnalité ne marche pas ».
 */
export async function expediteursSansFiche(
  tenantId: string,
  messages: MessageResume[],
): Promise<Set<string>> {
  const candidats = new Map<string, string>();
  for (const m of messages) {
    if (!m.recu || !m.expediteur) continue;
    const a = m.expediteur.trim().toLowerCase();
    // Les robots ne sont pas des prospects : c'est ce qui a produit les
    // quarante-sept fiches parasites.
    if (estExpediteurAutomatique(a)) continue;
    if (!candidats.has(a)) candidats.set(a, m.expediteurNom || "");
    if (candidats.size >= 50) break;
  }
  if (candidats.size === 0) return new Set();

  try {
    const target = await resolveTenantTarget(tenantId);
    const connus = await listDocsOnTarget<{ email: string }>(target, "CRM Lead", {
      fields: ["email"],
      filters: [["email", "in", [...candidats.keys()]]],
      limit: 50,
    });
    const dejaLa = new Set(connus.map((l) => (l.email ?? "").trim().toLowerCase()));
    return new Set([...candidats.keys()].filter((a) => !dejaLa.has(a)));
  } catch {
    // Question sans réponse : on ne propose RIEN. Proposer de créer une fiche
    // qui existe déjà produirait un doublon, ce qui est pire que l'absence de
    // proposition.
    return new Set();
  }
}

/**
 * Le chemin du formulaire de prospect, prérempli.
 *
 * ── Ce qu'on ose préremplir, et ce qu'on laisse vide ───────────────────────
 *
 * L'ADRESSE : elle vient de l'en-tête du message, c'est un fait.
 *
 * LE NOM : le nom affiché de l'expéditeur, ENTIER, dans `first_name`.
 *
 * ⚠️  Surtout pas découpé en prénom + nom sur l'espace. C'est ce qui a produit
 *     « Ariane Codeurcom » et « La Etude » dans la base du premier client : le
 *     nom affiché d'un e-mail n'est pas un état civil, c'est une chaîne libre où
 *     l'on trouve aussi bien « Kim de Click&Boat » que « Votre conseiller ».
 *
 * LA SOCIÉTÉ : VIDE. La déduire du domaine donnerait « announce.deliveroo.com »
 * comme raison sociale, et une société inventée ne se voit pas à la relecture.
 *
 * L'ÉTAT : VIDE. Le serveur le pose à « Nouveau » lui-même ; le demander
 * obligerait à interroger la liste des états pour n'y rien gagner.
 *
 * LE TÉLÉPHONE : VIDE. Un numéro extrait du corps est le plus souvent celui de
 * la signature du DESTINATAIRE, recopiée dans la citation — on créerait une
 * fiche prospect portant le numéro de son propre client.
 */
export function cheminProspect(p: ProspectPropose): string {
  const params = new URLSearchParams({ email: p.adresse });
  const nom = p.nom.trim().slice(0, 140);
  if (nom) params.set("first_name", nom);
  return `/erp/prospects/nouveau?${params.toString()}`;
}
