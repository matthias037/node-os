/**
 * La pastille chiffrée des nouveaux messages.
 *
 * Même dessin que celle du menu du CRM (`components/crm/sidebar.tsx`) : un
 * nombre dans un disque à la couleur d'accent, plafonné à « 99+ ». Elle est
 * réunie ici parce que trois écrans l'affichent — la tuile du launcher, le rail
 * des boîtes, et l'avis en tête de liste — et qu'une pastille qui ne se
 * ressemble pas d'un écran à l'autre se lit comme deux choses différentes.
 *
 * Sans « use client » : le rail est rendu par le serveur.
 *
 * ⚠️  Le nombre est `aria-hidden` et la PHRASE est lue : « 3 » seul ne dit rien
 *     à qui écoute l'écran.
 */
export function PastilleNombre({
  texte,
  dit,
  className = "",
}: {
  /** Déjà plafonné et formaté par `texteDeLaPastille` — vide = rien à montrer. */
  texte: string;
  /** « 3 nouveaux messages », pour le survol et les lecteurs d'écran. */
  dit: string;
  className?: string;
}) {
  if (!texte) return null;
  return (
    <>
      <span
        aria-hidden="true"
        title={dit}
        className={`animate-pop min-w-5 shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-center text-[11px] font-semibold leading-4 text-white tabular-nums ${className}`}
      >
        {texte}
      </span>
      <span className="sr-only">{dit}</span>
    </>
  );
}
