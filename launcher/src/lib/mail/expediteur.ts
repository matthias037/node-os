import "server-only";

/**
 * Cette adresse est-elle celle d'un robot plutôt que d'une personne ?
 *
 * ── Le défaut que ce garde-fou ferme ────────────────────────────────────────
 *
 * Mesuré sur la première boîte réellement raccordée : une boîte Gmail
 * personnelle a produit quarante-sept prospects en deux minutes — Deezer,
 * Deliveroo, La Poste, des alertes de sécurité Google, des relevés bancaires.
 * Aucun n'était un prospect, et tous portaient une adresse dont la partie locale
 * l'annonçait.
 *
 * ── Le même filtre existe dans l'app CRM, en Python ────────────────────────
 *
 * ⚠️  Et c'est une duplication ASSUMÉE, contrairement à la règle du dépôt. Les
 *     deux ne peuvent pas partager de code : l'un tourne dans Frappe à la
 *     relève, l'autre dans le launcher à l'affichage, et rien ne relie les deux
 *     langages. La liste est courte, stable, et son rôle est le même des deux
 *     côtés ; la recopier coûte moins qu'un service de plus à maintenir.
 *
 *     Si l'un des deux évolue, l'autre doit suivre — d'où ce commentaire dans
 *     les deux fichiers.
 */
const AUTOMATIQUES = [
  "no-reply",
  "noreply",
  "no_reply",
  "donotreply",
  "do-not-reply",
  "ne-pas-repondre",
  "nepasrepondre",
  "mailer-daemon",
  "postmaster",
  "bounce",
  "bounces",
  "notification",
  "notifications",
  "newsletter",
  "mailing",
  "automated",
  "noresponse",
];

export function estExpediteurAutomatique(adresse: string | null | undefined): boolean {
  if (!adresse || !adresse.includes("@")) return false;

  // ⚠️  La comparaison porte sur la PARTIE LOCALE seule, avant l'arobase. Sur
  //     l'adresse entière, un vrai prospect chez « noreply-conseil.example » ou
  //     « bounce-industries.com » serait écarté — et un prospect manqué ne se
  //     voit jamais, alors qu'une fiche en trop se supprime.
  const partieLocale = adresse.slice(0, adresse.lastIndexOf("@")).toLowerCase();
  return AUTOMATIQUES.some((motif) => partieLocale.includes(motif));
}
