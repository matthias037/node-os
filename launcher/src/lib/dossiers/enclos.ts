import "server-only";

import type { Element, Explorateur } from "@/lib/dossiers/explorateur";

/**
 * L'enclos : ce qui retient l'assistant dans les dossiers que la personne a
 * cochés.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * C'EST ICI QUE LA PROMESSE EST TENUE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'autorisation que Google et Microsoft accordent couvre tout le stockage de
 * la personne. Elle a lu, avant de la donner : « NØDE OS ne lit que dans les
 * dossiers que vous cochez ». Rien, chez le fournisseur, ne tient cette phrase
 * à notre place. Elle tient à ceci, et à ceci seulement : aucun élément n'est
 * montré à l'assistant, ni lu pour lui, sans que cette fonction ait retrouvé
 * au-dessus de lui un dossier ouvert.
 *
 * ── Comment ─────────────────────────────────────────────────────────────────
 *
 * On REMONTE : de l'élément à son dossier, de ce dossier au sien, jusqu'à
 * rencontrer un dossier ouvert — ou la racine du stockage. Par les
 * identifiants, jamais par les noms ni par les chemins : un dossier « Compta
 * 2026 » n'est pas dans « Compta », et un dossier renommé reste le même.
 *
 * ⚠️  L'identifiant que le modèle fournit n'est JAMAIS cru : un identifiant se
 *     devine, se recopie d'une autre conversation, s'obtient d'un texte lu. Ce
 *     qui est cru, c'est ce que le fournisseur répond quand on lui demande, à
 *     l'instant, où se trouve cet élément.
 *
 * ⚠️  Dans le doute, DEHORS. Un parent que le fournisseur ne dit pas, un
 *     élément introuvable, une remontée trop longue : ce n'est pas dans un
 *     dossier ouvert.
 */

/** Jusqu'où l'on remonte. Google borne ses arborescences à cent niveaux ; trente suffisent à un classement humain. */
export const PROFONDEUR_MAX = 30;

/** Ce qu'une suite de vérifications a déjà établi, pour ne pas reposer deux fois la même question au fournisseur. */
export type Memoire = Map<string, string | null>;

/**
 * L'identifiant du dossier ouvert qui contient cet élément — lui-même, s'il en
 * est un — ou `null` s'il n'est dans aucun.
 *
 * @param ouverts Les identifiants (chez le fournisseur) des dossiers ouverts.
 * @param memoire Ce qui a déjà été établi pendant CE travail. Jamais gardée au-delà : un dossier se déplace.
 */
export async function dossierOuvertContenant(
  explorateur: Pick<Explorateur, "element">,
  ouverts: ReadonlySet<string>,
  element: Element,
  memoire: Memoire = new Map(),
): Promise<string | null> {
  const parcourus: string[] = [];
  let trouve: string | null = null;
  let courant: Element | null = element;

  for (let niveau = 0; courant && niveau <= PROFONDEUR_MAX; niveau++) {
    // Un FICHIER ne peut pas être un dossier ouvert, même si son identifiant y figurait.
    if (courant.genre === "dossier" && ouverts.has(courant.id)) {
      trouve = courant.id;
      break;
    }
    if (memoire.has(courant.id)) {
      trouve = memoire.get(courant.id) ?? null;
      break;
    }
    parcourus.push(courant.id);
    if (!courant.parent) break;
    // Déjà établi pendant ce travail : la question n'est pas reposée au fournisseur.
    if (memoire.has(courant.parent)) {
      trouve = memoire.get(courant.parent) ?? null;
      break;
    }
    // Le parent est relu chez le fournisseur : c'est LUI qui dit ce qu'il est, et où il se trouve.
    const parent: Element | null = await explorateur.element(courant.parent);
    // Un parent qui n'est pas un dossier n'en est pas un : la remontée s'arrête.
    courant = parent && parent.genre === "dossier" ? parent : null;
  }

  for (const id of parcourus) memoire.set(id, trouve);
  return trouve;
}

/**
 * Parmi ces éléments, ceux qui sont dans un dossier ouvert — avec le dossier
 * qui les contient.
 *
 * Un par un, dans l'ordre : la mémoire fait que deux fichiers d'un même
 * dossier ne coûtent qu'une remontée.
 */
export async function garderCeuxDeLEnclos(
  explorateur: Pick<Explorateur, "element">,
  ouverts: ReadonlySet<string>,
  elements: readonly Element[],
  memoire: Memoire = new Map(),
): Promise<Array<{ element: Element; dans: string }>> {
  const gardes: Array<{ element: Element; dans: string }> = [];
  for (const e of elements) {
    // ⚠️  Un résultat dont le fournisseur n'a pas dit le parent est RELU avant
    //     d'être jugé : le jeter d'office ferait disparaître des fichiers bien
    //     rangés, le garder d'office ouvrirait l'enclos.
    const sur: Element | null = e.parent ? e : await explorateur.element(e.id);
    if (!sur) continue;
    const dans = await dossierOuvertContenant(explorateur, ouverts, sur, memoire);
    if (dans !== null) gardes.push({ element: sur, dans });
  }
  return gardes;
}
