/**
 * L'historique des crédits, tel que la personne le lit : un travail de l'agent
 * sur UNE ligne.
 *
 * ── Ce que la personne lisait ──────────────────────────────────────────────
 *
 * L'agent débite un crédit par étape (un appel au modèle), et rend celles qui
 * n'ont rien produit. Le journal en garde une ligne chacune — c'est ce qui le
 * rend vérifiable —, et l'écran les montrait telles quelles : huit lignes
 * « Assistant CRM — étape de travail · −1 » pour une seule demande. Le
 * propriétaire y a lu « 1 crédit à chaque fois, alors que l'agent en a utilisé
 * beaucoup plus » (19/10/2026). Le total était juste ; il ne se lisait nulle part.
 *
 * ── Ce qui fait un travail ─────────────────────────────────────────────────
 *
 * La référence de chaque mouvement (`boucle.ts`) :
 *
 *   atelier:<conversation>:<passage>:<tour>           l'étape
 *   atelier:<conversation>:<passage>:<tour>:niveau    son supplément (Expert)
 *   …:refund                                          leur remboursement
 *
 * Un PASSAGE est un travail d'un seul tenant : de la question (ou de l'accord)
 * à la réponse. Ses lignes sont réunies, même entremêlées avec celles d'un
 * autre onglet ; tout le reste du journal est rendu tel quel.
 *
 * ⚠️  PUR : aucune lecture, aucun accès au réseau. Le journal n'est pas modifié —
 *     seule sa présentation l'est.
 */

export interface MouvementBrut {
  delta: number;
  balanceAfter: number;
  reason: string;
  feature: string | null;
  model: string | null;
  ref: string | null;
  at: string;
}

export interface LigneDHistorique {
  delta: number;
  balanceAfter: number;
  reason: string;
  feature: string | null;
  model: string | null;
  at: string;
  /** Un travail de l'agent : ses étapes facturées, et celles qui ont été rendues. */
  travail?: { etapes: number; rendues: number };
}

const REF_DU_TRAVAIL = /^(atelier:[^:]+:[^:]+):[^:]+(:niveau)?(:refund)?$/;

/**
 * Réunit les mouvements d'un même travail de l'agent.
 *
 * @param mouvements Du plus récent au plus ancien, comme le journal se lit.
 * @param tronque    Vrai si la lecture s'est arrêtée à sa limite : le travail du
 *                   mouvement le plus ancien lu a pu commencer avant, il est
 *                   retiré plutôt que montré avec un total faux.
 */
export function regrouperLesTravaux(
  mouvements: readonly MouvementBrut[],
  tronque = false,
): LigneDHistorique[] {
  const lignes: LigneDHistorique[] = [];
  const parTravail = new Map<string, LigneDHistorique>();
  /** Le travail du dernier mouvement lu — le plus ancien. */
  let dernierTravail: string | null = null;

  for (const m of mouvements) {
    const r = m.ref ? REF_DU_TRAVAIL.exec(m.ref) : null;
    dernierTravail = r ? r[1] : null;
    if (!r) {
      lignes.push({ delta: m.delta, balanceAfter: m.balanceAfter, reason: m.reason, feature: m.feature, model: m.model, at: m.at });
      continue;
    }
    const [, cle, supplement, rendu] = r;
    let ligne = parTravail.get(cle);
    if (!ligne) {
      // Le plus récent arrive le premier : son heure et son solde sont ceux de
      // la FIN du travail.
      ligne = { delta: 0, balanceAfter: m.balanceAfter, reason: m.reason, feature: m.feature, model: m.model, at: m.at, travail: { etapes: 0, rendues: 0 } };
      parTravail.set(cle, ligne);
      lignes.push(ligne);
    }
    ligne.delta += m.delta;
    if (!supplement && ligne.travail) {
      if (rendu) ligne.travail.rendues++;
      else {
        ligne.travail.etapes++;
        // Le motif et le niveau d'une ÉTAPE — pas ceux d'un remboursement
        // (« assistant_crm_rembourse », sans niveau).
        ligne.reason = m.reason;
        ligne.model = m.model;
        ligne.feature = m.feature;
      }
    }
  }

  const incomplet = tronque && dernierTravail ? parTravail.get(dernierTravail) : undefined;
  return incomplet ? lignes.filter((l) => l !== incomplet) : lignes;
}
