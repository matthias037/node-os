/**
 * La sélection multiple d'une liste, et l'exécution d'un geste sur chacun de
 * ses éléments — hors de tout composant, pour être testé sans navigateur.
 *
 * ── Le point de vue ─────────────────────────────────────────────────────────
 *
 * Gmail, Notion, Linear : on coche, une barre apparaît, on agit sur tout d'un
 * coup. Trois règles y sont constantes, et elles sont fixées ici :
 *
 *   • la case d'en-tête porte sur ce qui est VISIBLE (la page filtrée), jamais
 *     sur ce qui ne l'est pas — cocher « tout » puis supprimer ne doit jamais
 *     emporter une ligne qu'on ne voyait pas. Depuis que les listes ont des
 *     pages (12/10/2026), étendre aux autres pages est un geste À PART, qui
 *     écrit leur nombre ; et la barre dit toujours combien sont cochées ;
 *   • Maj+clic étend la sélection entre deux lignes, dans l'ordre affiché ;
 *   • un geste groupé s'exécute élément par élément, et CONTINUE après un
 *     refus : le bilan nomme chaque refus, et les refusés restent cochés pour
 *     être repris. S'arrêter au premier laisserait le client compter à la main
 *     ce qui est passé.
 */

export function basculerChoix(choisis: ReadonlySet<string>, id: string): Set<string> {
  const suivant = new Set(choisis);
  if (suivant.has(id)) suivant.delete(id);
  else suivant.add(id);
  return suivant;
}

/**
 * Maj+clic : tout ce qui se trouve entre le dernier élément choisi et
 * celui-ci, dans l'ordre affiché. Sans point de départ connu, c'est un clic
 * ordinaire.
 */
export function etendreChoix(
  choisis: ReadonlySet<string>,
  ordre: readonly string[],
  depuis: string | null,
  jusqua: string,
): Set<string> {
  const a = depuis ? ordre.indexOf(depuis) : -1;
  const b = ordre.indexOf(jusqua);
  if (a < 0 || b < 0) return basculerChoix(choisis, jusqua);
  const suivant = new Set(choisis);
  for (let i = Math.min(a, b); i <= Math.max(a, b); i += 1) suivant.add(ordre[i]);
  return suivant;
}

/** La case d'en-tête : tout ce qui est visible, ou plus rien de ce qui l'est. */
export function toutOuRien(choisis: ReadonlySet<string>, visibles: readonly string[]): Set<string> {
  const suivant = new Set(choisis);
  const toutChoisi = visibles.length > 0 && visibles.every((v) => suivant.has(v));
  for (const v of visibles) {
    if (toutChoisi) suivant.delete(v);
    else suivant.add(v);
  }
  return suivant;
}

/**
 * La liste tient sur plusieurs pages, et toute la page affichée est cochée :
 * que proposer ?
 *
 *   • « etendre »  — cocher AUSSI les autres pages, par un geste écrit en
 *     toutes lettres, avec leur nombre (« Cocher les 458 ») ;
 *   • « tout »     — c'est déjà fait : on le dit, et on propose de tout décocher ;
 *   • `null`       — rien à proposer : la page n'est pas entièrement cochée, ou
 *     elle est la seule.
 *
 * La case d'en-tête, elle, ne porte toujours que sur la page : étendre aux
 * autres est un second geste, jamais une conséquence du premier.
 */
export function propositionDEtendre(
  choisis: ReadonlySet<string>,
  page: readonly string[],
  toutes: readonly string[],
): "etendre" | "tout" | null {
  if (page.length === 0 || toutes.length <= page.length) return null;
  if (!page.every((id) => choisis.has(id))) return null;
  return toutes.every((id) => choisis.has(id)) ? "tout" : "etendre";
}

/** Après rechargement : ce qui n'existe plus ne reste pas coché en silence. */
export function conserverExistants(
  choisis: ReadonlySet<string>,
  existants: readonly string[],
): Set<string> {
  const e = new Set(existants);
  return new Set([...choisis].filter((id) => e.has(id)));
}

export interface RefusGroupe {
  id: string;
  message: string;
}

export interface BilanGroupe {
  reussis: string[];
  refus: RefusGroupe[];
}

/**
 * Exécute `operation` sur chaque identifiant, l'un après l'autre.
 *
 * En série et non en parallèle : Frappe verrouille par document, et vingt
 * suppressions simultanées se font attendre mutuellement — ou se voient
 * refuser pour « document modifié entre-temps ». L'avancement est annoncé à
 * chaque pas, pour que la barre dise « 7/20 » plutôt qu'un sablier.
 */
export async function executerEnSerie(
  ids: readonly string[],
  operation: (id: string) => Promise<void>,
  surAvancement?: (fait: number, total: number) => void,
): Promise<BilanGroupe> {
  const bilan: BilanGroupe = { reussis: [], refus: [] };
  let fait = 0;
  for (const id of ids) {
    try {
      await operation(id);
      bilan.reussis.push(id);
    } catch (e) {
      bilan.refus.push({
        id,
        message: e instanceof Error && e.message ? e.message : "Le geste a échoué.",
      });
    }
    fait += 1;
    surAvancement?.(fait, ids.length);
  }
  return bilan;
}

/** Le nom de ce qu'on compte : « 1 piste », « 3 pistes », et son genre. */
export interface NomGroupe {
  un: string;
  des: string;
  feminin?: boolean;
}

/** « 3 pistes supprimées », « 1 devis validé ». */
export function accorder(n: number, nom: NomGroupe, participe: string): string {
  const pluriel = n > 1;
  const accord = `${participe}${nom.feminin ? "e" : ""}${pluriel ? "s" : ""}`;
  return `${n} ${pluriel ? nom.des : nom.un} ${accord}`;
}

const REFUS_MONTRES = 5;

/**
 * Le bilan d'un geste groupé, en une phrase qui ne cache rien : combien sont
 * passés, combien ont été refusés, et POURQUOI chacun l'a été.
 */
export function resumerBilan(
  bilan: BilanGroupe,
  nom: NomGroupe,
  participe: string,
  suite = "",
): string {
  const fin = suite ? ` ${suite}` : "";
  const reussis = bilan.reussis.length;
  const refus = bilan.refus.length;
  const aucun = nom.feminin ? "Aucune" : "Aucun";
  const refuse = `refusé${nom.feminin ? "e" : ""}${refus > 1 ? "s" : ""}`;

  const details = bilan.refus
    .slice(0, REFUS_MONTRES)
    .map((r) => `${r.id} — ${r.message}`)
    .join(" ; ");
  const reste = refus > REFUS_MONTRES ? ` ; et ${refus - REFUS_MONTRES} de plus` : "";

  if (refus === 0) return `${accorder(reussis, nom, participe)}${fin}.`;
  if (reussis === 0) {
    return `${aucun} ${nom.un} ${participe}${nom.feminin ? "e" : ""}${fin} : ${details}${reste}.`;
  }
  return `${accorder(reussis, nom, participe)}${fin} · ${refus} ${refuse} : ${details}${reste}.`;
}
