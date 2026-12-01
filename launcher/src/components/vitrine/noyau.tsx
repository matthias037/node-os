/**
 * Le noyau : une base par entreprise, et les logiciels qui y puisent.
 *
 * ── Ce que la figure apprend ────────────────────────────────────────────────
 *
 * Que les logiciels ne se parlent pas entre eux — ils lisent et écrivent au
 * même endroit. Il n'y a donc rien à synchroniser, rien à recopier, et une
 * seule version de chaque information. Le texte le dit en un paragraphe ; la
 * figure le montre avant qu'on l'ait lu.
 *
 * ── Ce qui bouge ────────────────────────────────────────────────────────────
 *
 * Des tirets avancent le long des liaisons (classe `flux`, définie dans
 * `globals.css`). C'est une animation continue, mais discrète et sans
 * transformation de mise en page ; `prefers-reduced-motion` l'arrête. Sans
 * script et sans animation, la figure est complète : liaisons tracées, nœuds
 * nommés.
 *
 * SVG écrit à la main, en `currentColor` : il suit la couleur du texte de la
 * bande où il est posé, et pèse quelques centaines d'octets.
 */
export function Noyau({
  modules,
  className = "",
}: {
  /** Libellés courts : ils doivent tenir dans un nœud de 104 px. */
  modules: string[];
  className?: string;
}) {
  const cx = 320;
  const cy = 216;
  const rx = 252;
  const ry = 158;
  const n = modules.length;

  const noeuds = modules.map((m, i) => {
    // Départ en haut, sens horaire.
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return { m, x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });

  return (
    <figure className={className}>
      <svg
        viewBox="0 0 640 432"
        role="img"
        aria-label={`Au centre, une base de données par entreprise ; autour, ${n} logiciels reliés chacun directement à elle. Les logiciels ne se parlent pas entre eux : ils lisent et écrivent au même endroit.`}
        className="w-full"
      >
        {/* Liaisons : un trait sourd, et par-dessus le flux animé. */}
        {noeuds.map((p) => (
          <g key={p.m}>
            <line
              x1={cx}
              y1={cy}
              x2={p.x}
              y2={p.y}
              className="stroke-current opacity-15"
              strokeWidth="1"
            />
            <line
              x1={cx}
              y1={cy}
              x2={p.x}
              y2={p.y}
              className="flux stroke-[var(--color-accent)] opacity-70"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </g>
        ))}

        {/* Les nœuds */}
        {noeuds.map((p) => (
          <g key={p.m}>
            <rect
              x={p.x - 52}
              y={p.y - 15}
              width="104"
              height="30"
              rx="8"
              className="fill-[var(--color-nuit-2)] stroke-current opacity-90"
              strokeWidth="1"
            />
            <text
              x={p.x}
              y={p.y + 4}
              textAnchor="middle"
              className="fill-current text-[11px] font-medium"
            >
              {p.m}
            </text>
          </g>
        ))}

        {/* Le noyau */}
        <g>
          <circle cx={cx} cy={cy} r="58" className="fill-[var(--color-nuit)] stroke-[var(--color-accent)]" strokeWidth="1.5" />
          <circle cx={cx} cy={cy} r="66" className="fill-none stroke-[var(--color-accent)] opacity-25" strokeWidth="1" />
          <text x={cx} y={cy - 6} textAnchor="middle" className="fill-current text-[12px] font-semibold">
            Une base
          </text>
          <text x={cx} y={cy + 10} textAnchor="middle" className="fill-current text-[11px] opacity-70">
            par entreprise
          </text>
        </g>
      </svg>
    </figure>
  );
}
