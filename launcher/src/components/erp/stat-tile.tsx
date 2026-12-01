import type { LucideIcon } from "lucide-react";

/**
 * Une mesure : un libellé, un chiffre, une précision facultative.
 *
 * ── Deux à quatre par page, jamais plus ─────────────────────────────────────
 *
 * Au-delà, aucune ne se détache et la zone devient un bandeau décoratif. Si
 * une cinquième mesure semble indispensable, c'est en général qu'elle mérite
 * son propre écran.
 *
 * Pas de couleur d'accent sur le chiffre : l'accent est réservé à l'action
 * principale de la page. Un tableau de bord où tout est rouge n'indique plus
 * rien. Seule `tone` colore, et seulement quand le chiffre appelle une action
 * — un impayé, un stock à zéro.
 */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "neutral",
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: LucideIcon;
  tone?: "neutral" | "ok" | "warn" | "danger";
  /** Une tuile qui mène au détail : elle devient un bouton (pilotage de l'atelier, 17/10/2026). */
  onClick?: () => void;
}) {
  const teinteChiffre = {
    neutral: "text-ink",
    ok: "text-[var(--color-ok)]",
    warn: "text-[var(--color-warn)]",
    danger: "text-[var(--color-danger)]",
  }[tone];

  const Racine = onClick ? "button" : "div";
  return (
    <Racine
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={`rounded-xl border border-line bg-surface p-4 text-left ${onClick ? "transition-colors hover:border-line-strong hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-accent" : ""}`}
    >
      <div className="flex items-center gap-2">
        {Icon ? <Icon className="size-3.5 text-ink-faint" /> : null}
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          {label}
        </p>
      </div>
      {/* `text-lg` sur mobile, et ce n'est pas de la prudence : à 375px les
          tuiles font 157px, dont 125px utiles. « 20 370,00 € » en 24px mesure
          ~132px — le symbole € était rogné. Un montant tronqué sur un tableau
          de bord financier est pire qu'un montant plus petit. */}
      <p
        className={`mt-2 text-lg font-semibold tracking-tight tabular-nums sm:text-2xl ${teinteChiffre}`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-ink-muted">{hint}</p> : null}
    </Racine>
  );
}

/** Grille de mesures : elle se replie à deux colonnes, puis à une. */
export function StatRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
  );
}
