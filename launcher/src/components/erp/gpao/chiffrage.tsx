"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileText, Timer } from "lucide-react";

import { Section } from "@/components/erp/section";
import { formaterEuros } from "@/components/erp/line-items";
import { CLASSE_LIEN_BOUTON } from "@/components/ia/connecteurs-kit";
import { inputClasses } from "@/components/erp/field";
import type { DocumentFrappe } from "@/lib/erp/api";
import { dureeLisible, nombreLisible } from "@/lib/erp/fabrication";
import { fichesTermineesDe } from "@/lib/erp/gpao-api";
import { QUANTITES_DE_DEVIS, chiffrage, tempsConstates, type TempsConstate } from "@/lib/erp/leviers-usinage";
import { SEUIL_DE_DERIVE } from "@/lib/erp/gpao";

/**
 * Sur la fiche d'une nomenclature (17/10/2026) : le PRIX PAR QUANTITÉ — le
 * réglage s'amortit, une pièce ne coûte pas la même chose à 10 et à 200 — et
 * le TEMPS CONSTATÉ sur les fabrications terminées, à côté du temps de la
 * gamme. Un devis d'usinage, c'est cette grille ; une gamme jamais confrontée
 * au pointage chiffre faux pour toujours.
 */

const MARGE_PAR_DEFAUT = 25;

export function PanneauChiffrage({ bom, delay }: { bom: DocumentFrappe; delay: number }) {
  const [marge, setMarge] = useState(String(MARGE_PAR_DEFAUT));
  const m = (Number(marge.replace(",", ".")) || 0) / 100;
  const c = chiffrage(bom, m, QUANTITES_DE_DEVIS);
  const article = String(bom.item ?? "");
  if (!Array.isArray(bom.operations) || bom.operations.length === 0) return null;

  return (
    <Section
      title="Prix par quantité"
      description={`Réglage ${formaterEuros(c.coutReglage)} une fois, puis ${formaterEuros(c.matiereParPiece)} de matière et ${formaterEuros(c.usinageParPiece)} d'usinage par pièce.`}
      delay={delay}
      flush
    >
      <div className="flex flex-wrap items-center gap-3 px-5 pt-1 pb-3 text-[13px]">
        <label className="flex items-center gap-2 whitespace-nowrap text-ink-muted">
          Marge sur le prix
          <input inputMode="decimal" value={marge} onChange={(e) => setMarge(e.target.value)} className={`${inputClasses(false)} !w-16 text-right`} />
          %
        </label>
        {c.incomplet ? <span className="text-[12px] text-[var(--color-warn)]">Une opération n&apos;a pas de coût horaire : le prix est sous-estimé.</span> : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-[13px]">
          <thead>
            <tr className="border-y border-line text-right text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="px-5 py-2 text-left font-semibold">Quantité</th>
              <th className="px-2 py-2 font-semibold">Réglage / pièce</th>
              <th className="px-2 py-2 font-semibold">Revient / pièce</th>
              <th className="px-2 py-2 font-semibold">Prix / pièce</th>
              <th className="px-2 py-2 font-semibold">Total</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {c.lignes.map((l) => (
              <tr key={l.quantite} className="text-right tabular-nums">
                <td className="px-5 py-2 text-left font-medium text-ink">{nombreLisible(l.quantite)}</td>
                <td className="px-2 py-2 text-ink-muted">{formaterEuros(l.reglage)}</td>
                <td className="px-2 py-2 text-ink">{formaterEuros(l.revient)}</td>
                <td className="px-2 py-2 font-semibold text-ink">{formaterEuros(l.prix)}</td>
                <td className="px-2 py-2 text-ink-muted">{formaterEuros(l.total)}</td>
                <td className="px-5 py-1.5">
                  {article ? (
                    <Link
                      href={`/erp/devis/nouveau?${new URLSearchParams({
                        "ligne.item_code": article,
                        "ligne.qty": String(l.quantite),
                        "ligne.rate": l.prix.toFixed(2),
                        "ligne.price_list_rate": l.prix.toFixed(2),
                      }).toString()}`}
                      className={`${CLASSE_LIEN_BOUTON} !px-2 !py-1 text-[12px]`}
                      title="Ouvre un devis prérempli avec cet article, cette quantité et ce prix"
                    >
                      <FileText className="size-3.5" /> Devis
                    </Link>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 text-[12px] text-ink-faint">
        Coûts de la nomenclature (matière au coût du moment, temps de la gamme × coût horaire des postes). La marge est la part du prix de vente.
      </p>
      <TempsConstates bom={bom} />
    </Section>
  );
}

function TempsConstates({ bom }: { bom: DocumentFrappe }) {
  const [temps, setTemps] = useState<TempsConstate[] | null>(null);
  useEffect(() => {
    let annule = false;
    fichesTermineesDe(bom.name)
      .then((f) => !annule && setTemps(tempsConstates(bom, f)))
      .catch(() => !annule && setTemps([]));
    return () => {
      annule = true;
    };
  }, [bom]);
  if (!temps || temps.every((t) => t.constate === null)) {
    return temps ? (
      <p className="flex items-center gap-1.5 border-t border-line px-5 py-3 text-[12px] text-ink-faint">
        <Timer className="size-3.5" /> Aucune fabrication terminée : le temps constaté s&apos;affichera ici, à côté de celui de la gamme.
      </p>
    ) : null;
  }
  return (
    <div className="border-t border-line px-5 py-3">
      <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-ink">
        <Timer className="size-3.5" /> Temps constaté sur les fabrications terminées
      </p>
      <ul className="space-y-1.5 text-[12px]">
        {temps.map((t) => {
          const rouge = t.derive !== null && t.derive > SEUIL_DE_DERIVE;
          const vert = t.derive !== null && t.derive < -SEUIL_DE_DERIVE;
          return (
            <li key={t.operation} className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-ink">{t.operation}</span>
              <span className="tabular-nums text-ink-muted">
                {t.constate === null ? (
                  "—"
                ) : (
                  <>
                    <strong className={rouge ? "text-[var(--color-danger)]" : vert ? "text-[var(--color-ok)]" : "text-ink"}>{dureeLisible(t.constate)}</strong>
                    {t.fixe ? " par ordre" : " par pièce"} contre {dureeLisible(t.prevu)} dans la gamme
                    {t.derive !== null ? ` · ${t.derive > 0 ? "+" : ""}${nombreLisible(Math.round(t.derive * 100))} %` : ""} · {t.fiches} fiche{t.fiches > 1 ? "s" : ""}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {temps.some((t) => t.derive !== null && t.derive > SEUIL_DE_DERIVE) ? (
        <p className="mt-2 text-[12px] text-[var(--color-danger)]">
          La gamme est plus courte que la réalité : vos prix ci-dessus sont sous-estimés. Mettez le temps à jour dans la gamme, puis refaites cette nomenclature.
        </p>
      ) : null}
    </div>
  );
}
