import type { Boite } from "@/lib/mail/depot";

/**
 * Ce que la relève à la demande DÉCIDE : quelles boîtes relever, et ce qu'on
 * rend quand l'une d'elles ne répond pas.
 *
 * ── Pourquoi ces deux fonctions vivent à part ───────────────────────────────
 *
 * `relever-maintenant.ts` parle à Frappe et à PostgreSQL ; rien de ce qu'il
 * contient n'est éprouvable sans eux. Les deux règles qui décident de quelque
 * chose sont ici, sans aucune dépendance exécutable (le type `Boite` est
 * effacé à la compilation) : `tests/mail-relever.test.mts` les éprouve
 * directement.
 */

export interface BilanReleve {
  /** Boîtes relevées sans encombre. */
  relevees: number;
  /** Boîtes dont la relève a échoué : la panne est chez l'hébergeur du client. */
  echecs: number;
}

/**
 * Les comptes Frappe à relever, parmi les boîtes de l'appelant.
 *
 * Trois conditions, et chacune écarte un cas réel : la boîte doit être relevée
 * (`entrant` — une boîte d'envoi seul n'a rien à aller chercher), tenue par
 * Frappe (`transport` — une boîte Microsoft 365 est relevée par notre propre
 * passe, avec le jeton de son titulaire, et Frappe n'a rien pour s'y
 * connecter), et porter un compte chez lui (`compteFrappe` reste nul tant que
 * la boîte n'a pas été créée là-bas).
 */
export function comptesARelever(boites: Boite[]): string[] {
  const comptes = boites
    .filter((b) => b.entrant && b.transport === "frappe" && b.compteFrappe)
    .map((b) => b.compteFrappe as string);
  // Une même boîte ne peut pas apparaître deux fois, mais deux boîtes de notre
  // registre pourraient désigner un même compte Frappe : le relever deux fois
  // doublerait l'attente pour rien.
  return [...new Set(comptes)];
}

/**
 * Relève une liste de comptes, UN PAR UN, et rend le bilan.
 *
 * L'appel est injecté : c'est ce qui rend cette boucle éprouvable sans Frappe.
 *
 * ⚠️  AUCUN NOUVEL ESSAI, jamais. Frappe compte les échecs consécutifs d'une
 *     boîte entrante et, au-delà de cinq, la MET HORS SERVICE
 *     (`handle_incoming_connect_error`). Réessayer trois fois « pour être sûr »
 *     consommerait ce crédit en un seul clic et couperait la messagerie de
 *     quelqu'un pendant une panne passagère de son hébergeur. Un échec se
 *     rapporte ; il ne se relance pas.
 *
 * ⚠️  Et l'échec de l'une ne décide de rien pour les autres : deux boîtes, un
 *     mot de passe périmé sur la première, et la seconde doit entrer quand
 *     même.
 */
export async function releverLesComptes(
  comptes: string[],
  appel: (compte: string) => Promise<unknown>,
): Promise<BilanReleve> {
  let relevees = 0;
  let echecs = 0;

  for (const compte of comptes) {
    try {
      await appel(compte);
      relevees += 1;
    } catch (err) {
      // On journalise le COMPTE, jamais le contenu : le motif vient de
      // l'hébergeur et peut citer une adresse.
      console.error(`[mail-releve] la relève de « ${compte} » a échoué`, err);
      echecs += 1;
    }
  }

  return { relevees, echecs };
}
