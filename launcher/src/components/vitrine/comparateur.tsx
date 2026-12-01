"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { PLANS } from "@/config/plans";
import { BESOINS_COMPARES, NON_COMPARES, type BesoinId } from "@/config/outils-dedies";
import { comparer, comprisEnPlus, horsTaxesCents, offrePour, placesPayees } from "@/lib/billing/comparateur";
import { eurosDe, placesMaxEnLigne } from "@/lib/billing/grille";
import { useValeurAnimee } from "@/lib/use-valeur-animee";

/**
 * « Et face aux outils dédiés ? » — sous les cartes des tarifs, avec la taille
 * d'équipe du même curseur.
 *
 * Demandé le 20/10/2026. Un seul résultat en grand (l'économie par mois), le
 * reste replié : chaque ligne y dit l'outil, l'offre, son prix tel qu'affiché,
 * ce qui diffère, et la page où il a été relevé. Aucun montant ici : ceux de
 * NØDE OS viennent de `config/plans`, ceux des autres de `config/outils-dedies`.
 */

/** « 2026-10-20 » → « 20 octobre 2026 ». */
function dateEnClair(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
}

const personnes = (n: number) => `${n} personne${n > 1 ? "s" : ""}`;

/** Un montant au centime près, sauf quand il tombe rond. */
const euros = (cents: number) => eurosDe(Math.round(cents));

export function Comparateur({ equipe }: { equipe: number }) {
  const [besoins, setBesoins] = useState<BesoinId[]>(BESOINS_COMPARES.map((b) => b.id));
  const c = comparer(besoins, equipe);
  const economie = c.economieMoisCents ?? 0;
  const affiche = useValeurAnimee(Math.abs(economie));
  const basculer = (id: BesoinId) =>
    setBesoins((avant) => (avant.includes(id) ? avant.filter((b) => b !== id) : [...avant, id]));

  const dates = [...new Set(c.lignes.flatMap((l) => l.outil.offres.map((o) => o.source.releveLe)))];

  return (
    <div className="mx-auto mt-14 max-w-3xl rounded-2xl border border-line bg-canvas">
      <div className="px-5 pt-6 text-center sm:px-8">
        <h3 className="text-[19px] font-medium tracking-tight text-ink">Et face aux outils dédiés ?</h3>
        <p className="mt-1 text-[13.5px] text-ink-muted">
          {`Pour ${personnes(equipe)} `}
          <a href="#taille-equipe" className="underline underline-offset-2 hover:text-ink">
            (changer)
          </a>
          , ce dont vous avez besoin :
        </p>

        <div className="mt-4 flex flex-wrap justify-center gap-2" role="group" aria-label="Vos besoins">
          {BESOINS_COMPARES.map((b) => {
            const actif = besoins.includes(b.id);
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={actif}
                onClick={() => basculer(b.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13.5px] font-medium transition-colors ${
                  actif
                    ? "border-[var(--color-ink)] bg-[var(--color-ink)] text-white"
                    : "border-line-strong bg-surface text-ink-muted hover:text-ink"
                }`}
              >
                {actif ? <Check className="size-3.5" aria-hidden /> : null}
                {b.libelle}
              </button>
            );
          })}
        </div>
      </div>

      {/* Le résultat, en un seul nombre. `aria-live` : il change avec les choix. */}
      <div className="px-5 py-7 text-center sm:px-8" aria-live="polite">
        {c.lignes.length === 0 ? (
          <p className="text-[14px] text-ink-muted">Cochez au moins un besoin.</p>
        ) : c.forfait === null || c.nodeCents === null ? (
          <p className="text-[14px] text-ink-muted">
            {`Au-delà de ${placesMaxEnLigne()} personnes, NØDE OS est sur devis : la comparaison se fait avec vous.`}
          </p>
        ) : economie > 0 ? (
          <>
            <div className="text-4xl font-semibold tracking-tight tabular-nums text-[var(--color-accent-strong)] sm:text-5xl">
              {euros(affiche)}
            </div>
            <div className="mt-1 text-[14px] font-medium text-ink">économisés par mois</div>
            <div className="text-[13px] text-ink-muted">{`soit ${euros(economie * 12)} par an`}</div>
          </>
        ) : (
          <>
            <div className="text-[17px] font-medium text-ink">Ici, les outils dédiés coûtent moins cher</div>
            <div className="mt-1 text-[13px] text-ink-muted">
              {economie === 0 ? "Le même prix." : `${euros(affiche)} de moins par mois.`}
            </div>
          </>
        )}

        {c.forfait && c.nodeCents !== null && c.lignes.length > 0 ? (
          <dl className="mx-auto mt-5 grid max-w-md grid-cols-2 gap-3 text-left">
            <div className="rounded-xl border border-line bg-surface px-4 py-3">
              <dt className="text-[12px] text-ink-muted">{c.lignes.map((l) => l.outil.outil).join(" + ")}</dt>
              <dd className="mt-0.5 text-[17px] font-semibold tabular-nums text-ink">
                <span className="whitespace-nowrap">{euros(c.autresCents)}</span>
                <span className="block text-[12px] font-normal text-ink-muted">HT par mois</span>
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--color-accent)] bg-accent-soft px-4 py-3">
              <dt className="text-[12px] text-ink-muted">{`NØDE OS ${PLANS[c.forfait].labelFr}`}</dt>
              <dd className="mt-0.5 text-[17px] font-semibold tabular-nums text-ink">
                <span className="whitespace-nowrap">{euros(c.nodeCents)}</span>
                <span className="block text-[12px] font-normal text-ink-muted">par mois, sans TVA</span>
              </dd>
            </div>
          </dl>
        ) : null}

        {/* Les vrais logiciels, nommés à l'écran et non plus seulement dans le
            détail replié (21/10/2026, demande de Matthias). Leur NOM seulement,
            pas leur logo : une marque citée pour comparer est permise (art.
            L122-1 du code de la consommation) ; reproduire son dessin demande
            l'accord de son éditeur. */}
        {c.forfait && c.nodeCents !== null && c.lignes.length > 0 ? (
          <ul className="mx-auto mt-4 max-w-md divide-y divide-line rounded-xl border border-line bg-surface text-left">
            {c.lignes.map((l) => (
              <li key={l.besoin} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-[13px] font-semibold text-ink"
                >
                  {l.outil.outil.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink">
                    {`${l.outil.outil} ${offrePour(l.outil, equipe).nom}`}
                  </span>
                  <span className="block text-[12px] text-ink-muted">
                    {BESOINS_COMPARES.find((b) => b.id === l.besoin)!.libelle}
                  </span>
                </span>
                <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink">{`${euros(l.cents)} HT`}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {c.forfait && c.nodeCents !== null && c.lignes.length > 0 && comprisEnPlus(c.forfait, besoins).length > 0 ? (
          <p className="mx-auto mt-3 max-w-md text-balance text-[12.5px] text-ink-muted">
            {`Compris aussi, non compté\u00a0: ${comprisEnPlus(c.forfait, besoins).join(", ")}.`}
          </p>
        ) : null}
      </div>

      {c.lignes.length > 0 ? (
        <details className="question border-t border-line">
          <summary className="flex items-center justify-between gap-3 px-5 py-4 text-[14px] font-medium text-ink sm:px-8">
            Le détail, outil par outil, et nos sources
            <ChevronDown className="question-chevron size-4 shrink-0 text-ink-faint" />
          </summary>
          <div className="question-corps space-y-4 border-t border-line px-5 py-5 sm:px-8">
            <ul className="space-y-4">
              {c.lignes.map((l) => {
                const o = offrePour(l.outil, equipe);
                const places = placesPayees(o, equipe);
                const besoin = BESOINS_COMPARES.find((b) => b.id === l.besoin)!.libelle;
                return (
                  <li key={l.besoin} className="text-[13px] text-ink-muted">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[14px] font-medium text-ink">
                        {`${besoin} : ${l.outil.outil} ${o.nom}`}
                      </span>
                      <span className="shrink-0 font-medium tabular-nums text-ink">{`${euros(l.cents)} HT`}</span>
                    </div>
                    <p className="mt-0.5">
                      {[
                        `${eurosDe(o.cents)} par ${o.unite} et par mois`,
                        o.plusParPersonneCents ? `+ ${eurosDe(o.plusParPersonneCents)} par personne` : null,
                        places !== null && places > equipe ? `${places} places au moins` : null,
                        o.facturation === "annuelle" ? "payé à l'année" : "au mois",
                        o.taxes === "HT"
                          ? "hors taxes"
                          : `sans mention de taxes : compté TTC, soit ${euros(horsTaxesCents(o.cents, o.taxes))} HT`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {[...(o.ecarts ?? []), ...l.outil.ecarts].map((e) => (
                      <p key={e} className="mt-0.5">
                        {e}
                      </p>
                    ))}
                    <a
                      href={o.source.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="mt-0.5 inline-block text-ink-faint underline underline-offset-2 hover:text-ink"
                    >
                      {`Tarifs ${l.outil.outil}, relevés le ${dateEnClair(o.source.releveLe)}`}
                    </a>
                  </li>
                );
              })}
            </ul>

            <div className="space-y-1.5 border-t border-line pt-4 text-[12.5px] text-ink-muted">
              <p>
                Pour chaque outil, son offre la moins chère qui répond au besoin, et son prix le plus bas, souvent payé
                à l&apos;année. Pour NØDE OS, le prix au mois sans engagement
                {c.forfait === "essentiel" ? ", sans la remise du premier mois" : ""}.
              </p>
              <p>
                NØDE OS ne facture pas de TVA (franchise en base) : le prix affiché est le prix payé. Les autres
                sont comptés hors taxes ; si votre entreprise ne récupère pas la TVA, ils vous coûtent 20 % de plus.
              </p>
              {NON_COMPARES.map((n) => (
                <p key={n}>{`Non compté. ${n}`}</p>
              ))}
              <p>{`Prix publics relevés le ${dates.map(dateEnClair).join(", ")} ; ils peuvent avoir changé depuis.`}</p>
            </div>
          </div>
        </details>
      ) : null}
    </div>
  );
}
