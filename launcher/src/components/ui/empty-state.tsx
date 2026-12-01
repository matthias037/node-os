import type { LucideIcon } from "lucide-react";

/**
 * État vide partagé par les pages dont le backend n'existe pas encore.
 *
 * Il dit ce que la page fera, sans simuler de données. Tant qu'il n'y a rien à
 * afficher, mieux vaut une promesse explicite qu'un faux tableau rempli.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  /**
   * Le geste suivant. Facultatif, mais à fournir dès qu'il en existe un : sur
   * un écran métier, l'état vide est le PREMIER que voit un client qui vient de
   * s'abonner. Sans bouton, il constate une absence et repart.
   */
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-surface/60 px-6 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-xl bg-surface-2 text-ink-faint">
        <Icon className="size-5" />
      </span>
      <p className="mt-3 text-sm font-medium text-ink">{title}</p>
      <p className="mt-1 max-w-md text-[13px] leading-relaxed text-ink-muted">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
