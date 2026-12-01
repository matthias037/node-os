/**
 * La partie d'un enregistrement que le navigateur demande.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI L'AUDIO SE SERT PAR PLAGES
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La route rendait le fichier entier, sans annoncer qu'elle savait en rendre un
 * morceau. Deux conséquences, relevées le 05/10/2026 en ajoutant « écouter ce
 * passage » au compte-rendu :
 *
 *   • SE PLACER à la quarantième minute obligeait le navigateur à télécharger
 *     les quarante premières — sur un téléphone, c'est le bouton qui ne répond
 *     pas ;
 *   • Safari exige des réponses partielles pour lire un média : il sonde le
 *     serveur avec « bytes=0-1 », et renonce s'il reçoit le fichier entier.
 *
 * ⚠️  PUR : l'en-tête et la taille en entrée, la plage en sortie. La lecture du
 *     fichier et la garde d'accès restent dans la route.
 */

export type Plage =
  /** Les octets à rendre, bornes INCLUSES. */
  | { debut: number; fin: number }
  /** La demande dépasse le fichier : le navigateur doit le savoir (416). */
  | "insatisfiable"
  /** Pas de plage, ou une forme que l'on ne sert pas : le fichier entier. */
  | null;

/**
 * Lit un en-tête `Range`.
 *
 * Trois formes : « bytes=0-499 », « bytes=500- » (jusqu'à la fin) et
 * « bytes=-500 » (les 500 derniers). Plusieurs plages à la fois
 * (« bytes=0-1,5-9 ») ne sont pas servies : aucun lecteur audio ne les demande,
 * et la réponse en plusieurs parties qu'elles exigent ne vaut pas son code. Le
 * fichier entier est alors une réponse correcte — la norme le permet.
 */
export function plageDemandee(enTete: string | null | undefined, taille: number): Plage {
  if (!enTete || taille <= 0) return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(enTete);
  if (!m) return null;
  const [, a, b] = m;
  if (a === "" && b === "") return null;

  // « bytes=-500 » : les derniers octets.
  if (a === "") {
    const longueur = Number(b);
    if (!Number.isSafeInteger(longueur) || longueur === 0) return "insatisfiable";
    return { debut: Math.max(0, taille - longueur), fin: taille - 1 };
  }

  const debut = Number(a);
  if (!Number.isSafeInteger(debut) || debut >= taille) return "insatisfiable";
  const fin = b === "" ? taille - 1 : Math.min(Number(b), taille - 1);
  if (!Number.isSafeInteger(fin) || fin < debut) return null;
  return { debut, fin };
}

// ═══════════════════════════════════════════════════════════════════════════
// Une écoute, une trace
// ═══════════════════════════════════════════════════════════════════════════

const FENETRE_DE_TRACE_MS = 10 * 60_000;
const dernieresTraces = new Map<string, number>();

/**
 * Faut-il consigner CETTE demande au journal d'accès ?
 *
 * ── Le problème que les plages créent ───────────────────────────────────────
 *
 * Un Dirigeant qui écoute ce qu'il n'a pas enregistré laisse une trace. Tant que
 * la route rendait le fichier d'un bloc, une écoute faisait une requête, donc
 * une ligne. Servie par plages, la même écoute en fait cinq à cinquante : les
 * consigner toutes noierait le journal — et un journal qu'on ne relit plus ne
 * trace rien.
 *
 * ⚠️  ON NE TRIE PAS LES DEMANDES SELON LEUR PLAGE. La tentation était de ne
 *     consigner que celle qui commence à l'octet zéro, « celle qui ouvre
 *     l'écoute » : il suffisait alors de demander le fichier à partir du
 *     deuxième octet pour écouter sans laisser de ligne — et celui qui aurait
 *     le plus de raisons de le faire est celui que le journal surveille.
 *     TOUTE demande compte ; seule leur répétition, pour la même personne et la
 *     même session, est regroupée en une ligne par dix minutes.
 *
 * L'état vit dans le processus : un redémarrage du serveur consigne une ligne
 * de plus, jamais une de moins.
 */
export function ouvreUneTrace(cle: string, maintenant: number = Date.now()): boolean {
  const derniere = dernieresTraces.get(cle);
  if (derniere !== undefined && maintenant - derniere < FENETRE_DE_TRACE_MS) return false;
  dernieresTraces.set(cle, maintenant);
  // La table ne grossit pas sans fin : ce qui est périmé s'en va.
  if (dernieresTraces.size > 2_000) {
    for (const [k, t] of dernieresTraces) {
      if (maintenant - t >= FENETRE_DE_TRACE_MS) dernieresTraces.delete(k);
    }
  }
  return true;
}
