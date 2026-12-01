"use client";

import type { RechargesVendues } from "@/lib/admin/recharges";
import { dateCourte, euros, nombre, pluriel } from "@/lib/admin/format";
import { Carte, Chiffre } from "@/components/admin/briques";

/**
 * Les recharges de crédits vendues.
 *
 * Deux chiffres — trente jours, depuis le début — puis les ventes elles-mêmes.
 * Sur la vue d'ensemble (`resume`), seule la dernière est rappelée : le détail
 * est à un clic.
 *
 * ⚠️  « mesuré » : chaque montant a été lu sur un paiement abouti, hors taxes.
 *     Une vente d'avant le 12/10/2026 fait exception, et c'est écrit sur sa
 *     ligne : son montant est celui du catalogue.
 */
export function RechargesVenduesCarte({
  recharges,
  icone,
  action,
  resume = false,
}: {
  recharges: RechargesVendues;
  icone?: React.ReactNode;
  action?: React.ReactNode;
  resume?: boolean;
}) {
  const { trenteJours, total, dernieres, horsEuro } = recharges;
  const lignes = resume ? dernieres.slice(0, 1) : dernieres;

  return (
    <Carte titre="Recharges de crédits vendues" icone={icone} nature={recharges.nature} action={action}>
      <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
        <Chiffre
          valeur={euros(trenteJours.htCents / 100)}
          libelle={`${pluriel(trenteJours.nombre, "recharge")} sur 30 jours, hors taxes`}
          accent={trenteJours.htCents > 0}
        />
        <Chiffre
          valeur={euros(total.htCents / 100)}
          libelle={`${pluriel(total.nombre, "recharge")} depuis le début`}
        />
      </div>

      {lignes.length === 0 ? (
        <p className="mt-4 text-[13px] text-ink-faint">Aucune recharge vendue pour l&apos;instant.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
          {lignes.map((v) => (
            <li key={`${v.le}-${v.entreprise}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0">
                <span className="text-ink">{v.entreprise}</span>
                <span className="ml-2 text-ink-muted">
                  {v.pack} · {nombre(v.credits)} crédits
                </span>
              </span>
              <span className="flex items-center gap-3 tabular-nums">
                {v.reconstitue ? (
                  <span
                    title="Achat d'avant le 12/10/2026 : le montant payé n'avait pas été gardé, c'est celui du catalogue."
                    className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted"
                  >
                    prix du catalogue
                  </span>
                ) : null}
                <span className="text-ink-muted">{dateCourte(v.le)}</span>
                <span className="font-semibold text-ink">{euros(v.htCents / 100)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {horsEuro > 0 ? (
        <p className="mt-3 text-xs text-warn">
          {`${pluriel(horsEuro, "vente")} dans une autre monnaie que l'euro : non ${horsEuro > 1 ? "additionnées" : "additionnée"} ici.`}
        </p>
      ) : null}
    </Carte>
  );
}
