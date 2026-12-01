import { Scale, TriangleAlert } from "lucide-react";
import type { ConformiteErp } from "@/config/erp";

/**
 * Réserve réglementaire d'une ressource.
 *
 * ── Pourquoi il n'est pas refermable ────────────────────────────────────────
 *
 * Un bandeau qu'on referme est un bandeau qu'on ne lit qu'une fois, et la
 * personne qui imprimera un bulletin dans six mois ne sera pas celle qui l'a
 * fermé aujourd'hui. La réserve porte sur ce que VAUT le document produit :
 * elle doit être là chaque fois qu'on en produit un.
 *
 * ── Pourquoi il n'est pas rouge ─────────────────────────────────────────────
 *
 * Le rouge de l'interface signale une erreur à corriger. Ici il n'y a rien à
 * corriger : l'écran fonctionne comme prévu, c'est sa portée légale qui est
 * limitée. Un ton d'alerte à chaque ouverture deviendrait du bruit qu'on
 * apprend à ignorer — exactement le contraire du but.
 */
export function BandeauConformite({ conformite }: { conformite?: ConformiteErp }) {
  if (!conformite) return null;

  const avertissement = conformite.niveau === "avertissement";
  const Icone = avertissement ? TriangleAlert : Scale;

  return (
    <div
      role="note"
      className={`animate-rise flex items-start gap-3 rounded-xl border px-4 py-3.5 ${
        avertissement
          ? "border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10"
          : "border-line bg-surface-2"
      }`}
    >
      <Icone
        className={`mt-0.5 size-4 shrink-0 ${
          avertissement ? "text-[var(--color-warn)]" : "text-ink-faint"
        }`}
      />
      <div className="min-w-0 space-y-1">
        <p className="text-[13px] font-semibold text-ink">{conformite.titre}</p>
        <p className="text-[13px] leading-relaxed text-ink-muted">
          {conformite.message}
        </p>
        {conformite.reference ? (
          <p className="text-[12px] text-ink-faint">{conformite.reference}</p>
        ) : null}
      </div>
    </div>
  );
}
