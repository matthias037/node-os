/**
 * Les dossiers des Documents d'entreprise : les règles, sans base ni réseau
 * (21/10/2026, migration 095). Éprouvées par `tests/documents-dossiers.test.mts`.
 *
 * ── Qui voit quoi ───────────────────────────────────────────────────────────
 *
 * Le Dirigeant voit tout, toujours. Une autre personne voit un dossier si
 * CHACUN des dossiers restreints de son chemin — lui compris, en remontant
 * jusqu'à la racine — la compte parmi ses accès. Restreindre un dossier
 * restreint donc tout ce qu'il contient ; ouvrir un sous-dossier ne rouvre pas
 * un parent fermé. Un document à la racine est vu de tous, comme avant 095.
 *
 * Ce calcul sert PARTOUT où un document se montre : la liste, le
 * téléchargement de l'original, et la recherche des assistants — un assistant
 * ne cite jamais un passage que la personne ne pourrait pas ouvrir.
 */

export interface Dossier {
  id: string;
  parentId: string | null;
  nom: string;
  restreint: boolean;
  /** Les personnes autorisées, quand le dossier est restreint. */
  acces: readonly string[];
}

/** Profondeur maximale : au-delà, un rangement devient un labyrinthe. */
export const PROFONDEUR_MAX = 5;
/** Nombre de dossiers d'une entreprise. */
export const DOSSIERS_MAX = 300;

export interface Personne {
  userId: string;
  isManager: boolean;
}

/**
 * Les dossiers que cette personne voit — `null` pour le Dirigeant, qui les
 * voit tous (aucun filtre à poser).
 */
export function dossiersVisibles(dossiers: readonly Dossier[], p: Personne): Set<string> | null {
  if (p.isManager) return null;
  const parId = new Map(dossiers.map((d) => [d.id, d]));
  const memo = new Map<string, boolean>();
  const voit = (id: string, garde = 0): boolean => {
    const deja = memo.get(id);
    if (deja !== undefined) return deja;
    const d = parId.get(id);
    // Introuvable, ou une boucle (que la base empêche) : fermé, dans le doute.
    if (!d || garde > PROFONDEUR_MAX + 2) return false;
    const ici = !d.restreint || d.acces.includes(p.userId);
    const resultat = ici && (d.parentId === null || voit(d.parentId, garde + 1));
    memo.set(id, resultat);
    return resultat;
  };
  return new Set(dossiers.filter((d) => voit(d.id)).map((d) => d.id));
}

/** Un document est-il visible ? (racine = toujours) */
export function documentVisible(dossierId: string | null | undefined, visibles: Set<string> | null): boolean {
  if (!dossierId || visibles === null) return true;
  return visibles.has(dossierId);
}

/** Le chemin d'un dossier, de la racine à lui : « Commercial / Tarifs 2026 ». */
export function cheminDe(dossiers: readonly Dossier[], id: string | null): Dossier[] {
  const parId = new Map(dossiers.map((d) => [d.id, d]));
  const chemin: Dossier[] = [];
  let courant = id ? parId.get(id) : undefined;
  while (courant && chemin.length <= PROFONDEUR_MAX + 1) {
    chemin.unshift(courant);
    courant = courant.parentId ? parId.get(courant.parentId) : undefined;
  }
  return chemin;
}

/** Profondeur d'un dossier : 1 à la racine. */
export function profondeurDe(dossiers: readonly Dossier[], id: string): number {
  return cheminDe(dossiers, id).length;
}

/** Les dossiers que contient `id`, lui compris, à toute profondeur. */
export function descendants(dossiers: readonly Dossier[], id: string): Set<string> {
  const enfants = new Map<string, string[]>();
  for (const d of dossiers) {
    if (d.parentId) enfants.set(d.parentId, [...(enfants.get(d.parentId) ?? []), d.id]);
  }
  const vus = new Set<string>();
  const pile = [id];
  while (pile.length) {
    const x = pile.pop()!;
    if (vus.has(x)) continue;
    vus.add(x);
    pile.push(...(enfants.get(x) ?? []));
  }
  return vus;
}

/**
 * Un nom de dossier propre : sans espaces de bord ni barre oblique (qui
 * casserait l'affichage du chemin), 80 caractères au plus. `null` s'il est vide.
 */
export function nomDeDossier(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const nom = brut.replace(/[/\\\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return nom || null;
}

/**
 * Pourquoi un dossier ne peut pas aller là — `null` s'il le peut. Sert à la
 * création (`id` absent) comme au déplacement d'un dossier.
 */
export function refusDePlacement(
  dossiers: readonly Dossier[],
  parentId: string | null,
  id?: string,
): string | null {
  if (parentId && !dossiers.some((d) => d.id === parentId)) return "Ce dossier n'existe plus.";
  if (id && parentId && descendants(dossiers, id).has(parentId)) return "Un dossier ne peut pas aller dans lui-même ni dans l'un de ses sous-dossiers.";
  const profondeurParent = parentId ? profondeurDe(dossiers, parentId) : 0;
  const hauteur = id ? hauteurDe(dossiers, id) : 1;
  if (profondeurParent + hauteur > PROFONDEUR_MAX) return `Pas plus de ${PROFONDEUR_MAX} niveaux de dossiers.`;
  return null;
}

/** Nombre de niveaux qu'occupe un dossier avec ses sous-dossiers (1 s'il n'en a pas). */
function hauteurDe(dossiers: readonly Dossier[], id: string): number {
  const enfants = dossiers.filter((d) => d.parentId === id);
  return 1 + Math.max(0, ...enfants.map((e) => hauteurDe(dossiers, e.id)));
}
