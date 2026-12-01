import { planAllows, type PlanId } from "@/config/plans";

/**
 * Ouverture progressive : `SUPERPDP_ESPACES` réserve la fonction à quelques
 * espaces (identifiants d'entreprise séparés par des virgules). Vide = tous les
 * espaces dont le forfait inclut la gestion.
 *
 * ── Pourquoi ce réglage existe ──────────────────────────────────────────────
 *
 * Tant que la clé posée sur le serveur est celle du BAC À SABLE, un client qui
 * découvrirait le bouton « Relier » tomberait sur des entreprises fictives, et
 * pourrait croire envoyée une facture qui ne l'est pas. On éprouve donc la
 * chaîne sur les espaces désignés, et l'on vide la liste le jour où la clé de
 * production est en place.
 *
 * ⚠️  Ce n'est PAS la garde de forfait, qui reste posée en plus sur chaque
 *     route : un espace Freemium listé ici n'y gagne aucun accès.
 */
export function espaceOuvert(
  tenantId: string,
  reglage: string | undefined = process.env.SUPERPDP_ESPACES,
): boolean {
  const liste = (reglage ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  return liste.length === 0 || liste.includes(tenantId.toLowerCase());
}

export type DecisionAcces = "ouvert" | "forfait" | "ferme";

/**
 * LA décision d'accès, en un seul endroit : les routes, le retour d'OAuth, la
 * page des paramètres et la passe de fond posent toutes la même question.
 *
 * L'ordre compte : le forfait d'abord. Un espace Freemium reçoit « forfait »
 * même s'il figure dans `SUPERPDP_ESPACES` — la liste resserre, elle n'ouvre
 * jamais ce que le forfait ferme.
 */
export function decisionAcces(
  plan: PlanId,
  tenantId: string,
  reglage: string | undefined = process.env.SUPERPDP_ESPACES,
): DecisionAcces {
  if (!planAllows(plan, "erp")) return "forfait";
  return espaceOuvert(tenantId, reglage) ? "ouvert" : "ferme";
}

/**
 * L'espace de l'entreprise qui DÉTIENT l'application OAuth chez la plateforme.
 *
 * Lui seul peut se relier « par l'application », sans passer par l'assistant
 * d'autorisation : cet accès ouvre l'entreprise de l'exploitant, pas celle de
 * qui clique. Il se décide donc ICI, par un réglage du serveur, et jamais
 * d'après ce qu'un client a saisi dans ses paramètres — un SIREN se recopie.
 *
 * Vide = personne, ce qui est le bon défaut.
 */
export function espaceProprietaire(
  tenantId: string,
  reglage: string | undefined = process.env.SUPERPDP_ESPACE_PROPRIETAIRE,
): boolean {
  const proprietaire = (reglage ?? "").trim().toLowerCase();
  return proprietaire !== "" && proprietaire === tenantId.toLowerCase();
}

