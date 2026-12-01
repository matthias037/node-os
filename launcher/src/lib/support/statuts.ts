/**
 * Les états d'un ticket de support — hors de tout composant, pour être
 * partagés par le client, l'exploitant et les tests.
 *
 * ── Le cycle ────────────────────────────────────────────────────────────────
 *
 *   ouvert ──► en_cours ──► resolu ──► clos ──► archive ──► (supprimé)
 *      ▲                      │
 *      └──── le client répond ┘
 *
 * « Résolu » est un CONSTAT du support, réversible : le client qui y répond
 * la rouvre (règle du 05/09/2026 — un client qui referme par politesse un
 * problème non réglé disparaîtrait de la file). « Clos » ferme vraiment : le
 * client lit encore, n'écrit plus, et une suite est une nouvelle demande.
 * « Archivé » range hors de la file ; pour le client, c'est une demande close.
 * Seule une demande close ou archivée se supprime — et c'est définitif.
 */

export type StatutTicket = "ouvert" | "en_cours" | "resolu" | "clos" | "archive";

export const STATUTS: readonly StatutTicket[] = ["ouvert", "en_cours", "resolu", "clos", "archive"];

export function estStatut(v: unknown): v is StatutTicket {
  return typeof v === "string" && (STATUTS as readonly string[]).includes(v);
}

/** Ce que le client peut encore faire : répondre. Clos et archivé, non. */
export function accepteReponse(statut: StatutTicket): boolean {
  return statut === "ouvert" || statut === "en_cours" || statut === "resolu";
}

/** Ce qui attend encore quelque chose du support. */
export function estATraiter(statut: StatutTicket): boolean {
  return statut === "ouvert" || statut === "en_cours";
}

/** Une suppression ne se fait que sur une demande sortie du cycle. */
export function peutSupprimer(statut: StatutTicket): boolean {
  return statut === "clos" || statut === "archive";
}

/** Le libellé côté CLIENT : une archive se lit comme une demande close. */
export const LIBELLES_CLIENT: Record<StatutTicket, string> = {
  ouvert: "En attente",
  en_cours: "En cours",
  resolu: "Résolue",
  clos: "Clôturée",
  archive: "Clôturée",
};

/** Le libellé côté EXPLOITANT, où l'archive se distingue. */
export const LIBELLES_EXPLOITANT: Record<StatutTicket, string> = {
  ouvert: "En attente",
  en_cours: "En cours",
  resolu: "Résolu",
  clos: "Clos",
  archive: "Archivé",
};

/** Les onglets de la file de l'exploitant, et ce qu'ils retiennent. */
export const ONGLETS_FILE: { cle: string; libelle: string; statuts: StatutTicket[] }[] = [
  { cle: "a_traiter", libelle: "À traiter", statuts: ["ouvert", "en_cours"] },
  { cle: "resolus", libelle: "Résolus", statuts: ["resolu"] },
  { cle: "clos", libelle: "Clos", statuts: ["clos"] },
  { cle: "archives", libelle: "Archivés", statuts: ["archive"] },
];
