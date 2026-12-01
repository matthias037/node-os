/**
 * Bloc de page — le seul conteneur de contenu des écrans métier.
 *
 * ── Pourquoi un composant plutôt qu'une classe copiée ───────────────────────
 *
 * `rounded-2xl border border-line bg-surface shadow-xs` revient partout dans le
 * launcher. Recopié à la main, il dérive : un `shadow-sm` par-ci, un `p-5`
 * par-là, et l'ensemble cesse de ressembler à un seul logiciel. Le passer en
 * composant fige la décision une fois.
 *
 * `delay` échelonne l'entrée des blocs d'une page (0, 1, 2…) via la variable
 * `--delay` que lit `.animate-rise`.
 */
export function Section({
  title,
  description,
  action,
  children,
  delay = 0,
  /** Retire le rembourrage interne — pour un tableau qui touche les bords. */
  flush = false,
  visite,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  delay?: number;
  flush?: boolean;
  /** Le nom sous lequel une visite guidée désigne cette section (`data-visite`). */
  visite?: string;
}) {
  const entete = title || action;

  return (
    <section
      data-visite={visite}
      className="animate-rise rounded-2xl border border-line bg-surface shadow-xs"
      style={{ "--delay": `${delay * 60}ms` } as React.CSSProperties}
    >
      {entete ? (
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            {title ? (
              <h2 className="text-sm font-semibold text-ink">{title}</h2>
            ) : null}
            {description ? (
              <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">
                {description}
              </p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </header>
      ) : null}

      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

/**
 * Intertitre à l'intérieur d'un bloc.
 *
 * 11px, majuscules, `text-ink-faint` : la graduation typographique déjà en
 * place dans le hub et la facturation. Il sépare sans ajouter de bordure —
 * empiler des cadres dans des cadres est ce qui rend un ERP illisible.
 */
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
      {children}
    </h3>
  );
}
