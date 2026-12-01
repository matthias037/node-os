import { decrireEtat, type TonEtat } from "@/lib/facturation-electronique/etats";

/** L'état d'une facture électronique, en une pastille — même langue visuelle que `StatusPill`. */
export function PastilleFacture({ etat, texte }: { etat: string; texte?: string | null }) {
  const d = decrireEtat(etat, texte);
  const classes: Record<TonEtat, string> = {
    neutre: "bg-surface-2 text-ink-muted",
    encours: "bg-surface-2 text-ink",
    succes: "bg-[var(--color-ok)]/10 text-[var(--color-ok)]",
    alerte: "bg-[var(--color-warn)]/10 text-[var(--color-warn)]",
    echec: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${classes[d.ton]}`}
    >
      {d.libelle}
    </span>
  );
}
