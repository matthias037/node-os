import type { LucideIcon } from "lucide-react";

/**
 * Bouton des écrans métier.
 *
 * ── Une seule action en `primary` par écran ─────────────────────────────────
 *
 * L'accent `#e11d48` est la couleur la plus forte de la charte. Deux boutons
 * rouges sur un écran, et le client doit choisir entre deux appels également
 * pressants : il hésite. Tout ce qui n'est pas LA chose à faire ici passe en
 * `secondary` (bordé) ou `ghost` (texte seul).
 *
 * `danger` reste réservé aux actions destructrices, et jamais en action
 * principale — supprimer ne doit pas être le geste le plus facile d'une page.
 */
export function Button({
  children,
  variant = "secondary",
  icon: Icon,
  type = "button",
  disabled = false,
  onClick,
  visite,
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: LucideIcon;
  type?: "button" | "submit";
  disabled?: boolean;
  onClick?: () => void;
  /** Le nom sous lequel une visite guidée désigne ce bouton (`data-visite`). */
  visite?: string;
}) {
  const variantes = {
    primary:
      "bg-accent text-accent-ink hover:bg-accent-hover border border-transparent shadow-xs",
    secondary:
      "bg-surface text-ink border border-line hover:bg-surface-hover hover:border-line-strong",
    ghost:
      "bg-transparent text-ink-muted border border-transparent hover:bg-surface-hover hover:text-ink",
    danger:
      "bg-[var(--color-danger-soft)] text-[var(--color-danger)] border border-transparent hover:bg-[var(--color-danger)] hover:text-white",
  }[variant];

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-visite={visite}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${variantes}`}
    >
      {Icon ? <Icon className="size-4" /> : null}
      {children}
    </button>
  );
}
