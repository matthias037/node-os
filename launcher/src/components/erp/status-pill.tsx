/**
 * Pastille d'état.
 *
 * ── Le nuancier est fermé, volontairement ───────────────────────────────────
 *
 * Quatre tons, pas un de plus. ERPNext expose des dizaines d'états — `Draft`,
 * `Unpaid`, `Overdue`, `Partly Paid`, `Return`, `Credit Note Issued`… — et leur
 * donner à chacun une couleur produit un tableau bariolé où l'œil ne trouve
 * plus l'anomalie.
 *
 * La table ci-dessous fait donc DEUX choses : elle traduit, et elle ramène
 * chaque état à l'un des quatre tons. Un état inconnu retombe sur `neutral`
 * avec son libellé brut — visible, mais jamais alarmant à tort.
 *
 * La table vit dans `lib/erp/etats.ts` (16/09/2026) : l'export CSV des listes
 * la lit aussi, pour écrire « À encaisser » et non « Unpaid » au comptable.
 */
import { etatDe, type StatusTone } from "@/lib/erp/etats";

/**
 * `doctype` : le type du document, quand l'appelant le connaît. Un même mot
 * d'ERPNext change de sens d'un type à l'autre — « Open » est un devis envoyé,
 * et une fiche de travail à faire (`ETATS_PAR_DOCTYPE`).
 */
export function StatusPill({ status, doctype }: { status: string; doctype?: string }) {
  const connu = etatDe(status, doctype);
  const label = connu?.label ?? status;
  const tone = connu?.tone ?? "neutral";

  // Teintes douces : la pastille informe, elle ne doit pas concurrencer
  // l'action principale de la page.
  const classes: Record<StatusTone, string> = {
    neutral: "bg-surface-2 text-ink-muted",
    ok: "bg-[var(--color-ok)]/10 text-[var(--color-ok)]",
    warn: "bg-[var(--color-warn)]/10 text-[var(--color-warn)]",
    danger: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${classes[tone]}`}
    >
      {label}
    </span>
  );
}
