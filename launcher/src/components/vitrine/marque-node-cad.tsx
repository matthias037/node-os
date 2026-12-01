/**
 * La marque NØDE CAD, la même géométrie que l'icône du logiciel (`app_icon.rs`
 * dans le dépôt node-cad) : le « Ø » de NØDE dont l'anneau est l'hexagone d'un
 * cube, barré du trait corail.
 *
 * `id` nomme le masque SVG : deux marques sur une même page (le menu et la
 * page /cad) doivent en porter deux différents, sinon la seconde reprend la
 * découpe de la première. `fond` est le pavé : sur un fond nuit, il prend
 * `--color-nuit-2`, sinon il disparaîtrait.
 */
export function MarqueNodeCad({
  taille = 40,
  fond = "#131a29",
  id = "marque-cad",
}: {
  taille?: number;
  fond?: string;
  id?: string;
}) {
  return (
    <svg width={taille} height={taille} viewBox="100 100 824 824" aria-hidden="true" className="shrink-0">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <rect width="100" height="100" fill="#fff" />
          <line x1="11" y1="89" x2="89" y2="11" stroke="#000" strokeWidth="21" strokeLinecap="round" />
        </mask>
      </defs>
      <rect x="100" y="100" width="824" height="824" rx="185" fill={fond} />
      <g transform="translate(262 262) scale(5)">
        <g mask={`url(#${id})`} fill="none" stroke="#e5e5e5" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="50,9 85.507,29.5 85.507,70.5 50,91 14.493,70.5 14.493,29.5" strokeWidth="11" />
          <path d="M50 50 L14.493 29.5 M50 50 L50 91" strokeWidth="7" />
        </g>
        <line x1="11" y1="89" x2="89" y2="11" stroke="#e56e6e" strokeWidth="13" strokeLinecap="round" />
      </g>
    </svg>
  );
}
