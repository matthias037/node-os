/**
 * Squelettes de chargement.
 *
 * ── Pourquoi pas un logo qui tourne ─────────────────────────────────────────
 *
 * Un indicateur centré ne dit rien de ce qui arrive et fait paraître l'attente
 * plus longue qu'elle n'est. Un squelette qui a la FORME du contenu attendu
 * annonce la mise en page : l'œil s'y installe avant que les données arrivent,
 * et le remplacement ne provoque aucun saut.
 *
 * La classe `.skeleton` (globals.css) porte le balayage `nodeos-shimmer`, déjà
 * neutralisé par `prefers-reduced-motion`.
 */

/** Une barre de texte. `w` accepte n'importe quelle largeur Tailwind. */
export function SkeletonLine({ w = "w-full" }: { w?: string }) {
  return <div className={`skeleton h-3 rounded-full ${w}`} />;
}

/**
 * Squelette de tableau : autant de lignes que la liste en affichera.
 *
 * La barre de recherche en tête n'est pas décorative — sans elle, son apparition
 * au moment où les données arrivent décalait tout le tableau de 57px vers le
 * bas. Un squelette qui ne reproduit pas la mise en page ne sert à rien.
 */
export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-line">
      <div className="px-5 py-3">
        <div className="skeleton h-9 max-w-xs rounded-lg" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-3.5">
          <SkeletonLine w="w-1/4" />
          <SkeletonLine w="w-1/3" />
          <div className="ml-auto">
            <SkeletonLine w="w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Squelette de la bande de mesures. */
export function SkeletonStats({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <SkeletonLine w="w-20" />
          <div className="skeleton h-6 w-24 rounded-lg" />
        </div>
      ))}
    </div>
  );
}
