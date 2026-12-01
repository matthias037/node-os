import "server-only";

import { espaceEnEssai, espaceOuvert } from "@/lib/comptes-relies/ouverture";

/**
 * À qui les marchés publics du CRM sont ouverts.
 *
 * Réglage `MARCHES_PUBLICS_ESPACES`, même grammaire que les autres ouvertures
 * (`lib/comptes-relies/ouverture.ts`) : vide = personne, des identifiants
 * d'entreprise = elles, `*` = tous.
 *
 * ⚠️  Fermé par défaut. La page lit un service public que nous ne tenons pas,
 *     et n'a été vue sur aucun espace connecté le jour de sa livraison
 *     (12/10/2026) : elle s'ouvre d'abord à l'espace de l'exploitant.
 */
export const marchesOuvertsA = (tenantId: string): boolean => espaceOuvert(tenantId, process.env.MARCHES_PUBLICS_ESPACES);

/** L'espace est-il nommé dans le réglage — donc encore à l'essai — et non couvert par l'étoile ? */
export const marchesEnEssai = (tenantId: string): boolean => espaceEnEssai(tenantId, process.env.MARCHES_PUBLICS_ESPACES);

/**
 * À qui la VEILLE des marchés est ouverte : la pastille des nouveaux marchés,
 * les dates limites rectifiées, et la tâche de fond qui recale une affaire
 * quand l'acheteur rectifie son avis.
 *
 * Réglage `MARCHES_VEILLE_ESPACES`, même grammaire. Un réglage À PART : la
 * veille écrit dans le CRM d'un espace sans qu'une personne ait cliqué — elle
 * s'ouvre d'abord à l'espace de l'exploitant (décision du propriétaire, le
 * 12/10/2026), les marchés publics étant, eux, déjà ouverts à tous.
 *
 * ⚠️  Elle n'a de sens que là où les marchés publics le sont : les deux
 *     réglages se CUMULENT.
 */
export const veilleOuverteA = (tenantId: string): boolean => marchesOuvertsA(tenantId) && espaceOuvert(tenantId, process.env.MARCHES_VEILLE_ESPACES);

/**
 * À qui le TABLEAU DE BORD d'un marché et l'ASSISTANT des marchés sont ouverts :
 * la page d'un marché refaite (avancement, acheteur, concurrence), chaque
 * marché expliqué en clair, et l'avis « pour vous ? ».
 *
 * Réglage `MARCHES_TABLEAU_ESPACES`, même grammaire. Demandé par le
 * propriétaire le 13/10/2026 (« un vrai dashboard de suivi avec les infos ext
 * et tout le côté IA »), livré d'abord à son seul espace : les autres gardent
 * la page d'avant tant qu'il ne l'a pas vue chez lui.
 *
 * ⚠️  Se CUMULE aux marchés publics, comme la veille.
 */
export const tableauOuvertA = (tenantId: string): boolean => marchesOuvertsA(tenantId) && espaceOuvert(tenantId, process.env.MARCHES_TABLEAU_ESPACES);
