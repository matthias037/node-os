"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, ExternalLink, Minus, RotateCcw } from "lucide-react";

import { PanneauRelances } from "@/components/crm/panneaux";
import { Button } from "@/components/erp/button";
import { Repli } from "@/components/ia/connecteurs-kit";
import { mettreAJourDocument } from "@/lib/erp/api";
import { conseilDe, GLOSSAIRE, NOMS_DES_ETAPES, parcoursDeLaReponse, type CleDeTerme, type PasDuParcours } from "@/lib/marches/accompagnement";
import { jourCourt } from "@/lib/marches/affichage";
import type { Annonce } from "@/lib/marches/annonce";
import { jourDeParis } from "@/lib/marches/annonce";
import type { Dossier } from "@/lib/marches/dossier";
import type { CleDEtape, Etape } from "@/lib/marches/etapes";
import type { RelanceLue } from "@/lib/marches/tableau";

/**
 * La réponse à un marché, pas à pas : où l'on en est, et comment faire l'étape
 * du moment (`lib/marches/accompagnement.ts`).
 *
 * Seule l'étape en cours est dépliée ; « C'est fait » la coche dans les
 * relances de l'affaire et déplie la suivante. Avant « Suivre », c'est le plan :
 * rien ne se coche, mais chaque étape s'explique déjà.
 */

type AnnonceDuParcours = Pick<Annonce, "url" | "famille" | "procedure" | "jourLimite" | "heureLimite">;

/** Les mots du métier : une pastille, et sa définition quand on la touche. */
function Mots({ termes }: { termes: readonly CleDeTerme[] }) {
  const [vu, setVu] = useState<CleDeTerme | null>(null);
  if (termes.length === 0) return null;
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-1.5">
        {termes.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setVu((v) => (v === t ? null : t))}
            aria-expanded={vu === t}
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${vu === t ? "bg-ink text-surface" : "bg-surface-2 text-ink-muted hover:text-ink"}`}
          >
            {GLOSSAIRE[t].mot}
          </button>
        ))}
      </div>
      {vu ? (
        <p className="animate-fade mt-2 text-xs leading-relaxed text-ink-muted">
          <span className="font-semibold text-ink">{GLOSSAIRE[vu].mot}</span> — {GLOSSAIRE[vu].sens}
        </p>
      ) : null}
    </div>
  );
}

function Rond({ p, numero, courante }: { p: PasDuParcours; numero: number; courante: boolean }) {
  if (p.etat === "faite")
    return (
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
        <Check className="size-4" strokeWidth={3} />
      </span>
    );
  if (p.etat === "annulee")
    return (
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-faint">
        <Minus className="size-4" />
      </span>
    );
  return (
    <span
      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${courante ? "bg-accent text-accent-ink ring-4 ring-[var(--color-accent-soft)]" : "border border-line bg-surface text-ink-muted"}`}
    >
      {numero}
    </span>
  );
}

/** La vue, sans ses lectures : ce que la planche de charte monte avec des relances imitées. */
export function VueDuParcours({
  etapes,
  dossier,
  annonce,
  relances,
  aujourdHui,
  occupe,
  refus,
  surCocher,
  autres,
}: {
  etapes: readonly Etape[];
  dossier: Dossier;
  annonce: AnnonceDuParcours;
  /** `null` : le marché n'est pas suivi — le parcours est le plan. `undefined` : relances en cours de lecture. */
  relances: readonly RelanceLue[] | null | undefined;
  aujourdHui: string;
  /** L'étape dont la coche part chez Frappe. */
  occupe?: CleDEtape | null;
  refus?: string | null;
  surCocher?: (p: PasDuParcours, faite: boolean) => void;
  /** Toutes les relances de l'affaire, celles de l'équipe comprises : repliées sous le parcours. */
  autres?: React.ReactNode;
}) {
  const suivi = relances !== null;
  const parcours = parcoursDeLaReponse(etapes, relances ?? null, aujourdHui);
  // `undefined` : on suit l'étape en cours — elle se déplie seule quand la précédente est cochée.
  const [choisie, setChoisie] = useState<CleDEtape | null | undefined>(undefined);
  const ouverte = choisie === undefined ? (parcours.courante ?? (suivi ? null : (parcours.pas[0]?.cle ?? null))) : choisie;

  if (relances === undefined) {
    return (
      <div className="space-y-2" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-10 animate-pulse rounded-xl bg-surface-2" />
        ))}
      </div>
    );
  }

  return (
    <div>
      {suivi && parcours.lie ? (
        <div className="mb-4">
          <div className="flex items-baseline justify-between gap-3 text-xs text-ink-muted">
            <span>
              <span className="font-semibold text-ink tabular-nums">{parcours.faites}</span> étape{parcours.faites > 1 ? "s" : ""} faite{parcours.faites > 1 ? "s" : ""} sur {parcours.total}
            </span>
            {parcours.courante === null && parcours.total > 0 ? <span className="font-medium text-[var(--color-ok)]">Tout est fait</span> : null}
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${parcours.total > 0 ? Math.round((parcours.faites / parcours.total) * 100) : 0}%` }} />
          </div>
        </div>
      ) : null}

      <ol>
        {parcours.pas.map((p, i) => {
          const courante = p.cle === parcours.courante;
          const ouvert = p.cle === ouverte;
          const derniere = i === parcours.pas.length - 1;
          const conseil = ouvert ? conseilDe(p.cle, dossier, annonce) : null;
          return (
            <li key={p.cle} className="relative flex gap-3">
              {/* Le fil qui relie les étapes. */}
              {!derniere ? <span aria-hidden="true" className={`absolute top-8 bottom-0 left-[13px] w-0.5 ${p.etat === "faite" ? "bg-emerald-300" : "bg-line"}`} /> : null}
              <Rond p={p} numero={i + 1} courante={courante} />
              <div className={`min-w-0 flex-1 ${derniere ? "" : "pb-3"}`}>
                <button
                  type="button"
                  onClick={() => setChoisie(ouvert ? null : p.cle)}
                  aria-expanded={ouvert}
                  className="group flex min-h-7 w-full items-center gap-2 text-left"
                >
                  <span className={`min-w-0 flex-1 text-[13px] leading-snug ${courante ? "font-semibold text-ink" : p.etat === "a_faire" ? "text-ink" : "text-ink-muted"} ${p.etat === "annulee" ? "line-through" : ""}`}>
                    {NOMS_DES_ETAPES[p.cle]}
                  </span>
                  {p.jour ? (
                    <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${p.enRetard ? "bg-rose-50 text-rose-700" : "bg-surface-2 text-ink-muted"}`}>
                      {p.enRetard ? `en retard · ${jourCourt(p.jour)}` : jourCourt(p.jour)}
                    </span>
                  ) : null}
                  <ChevronDown className={`size-3.5 shrink-0 text-ink-faint transition-transform duration-200 group-hover:text-ink-muted ${ouvert ? "rotate-180" : ""}`} />
                </button>

                {conseil ? (
                  <div className="animate-fade mt-2 rounded-xl bg-surface-2/60 px-3.5 py-3">
                    <p className="text-[13px] leading-relaxed text-ink">{conseil.pourquoi}</p>
                    <ul className="mt-2 space-y-1.5">
                      {conseil.comment.map((c) => (
                        <li key={c} className="flex gap-2 text-[13px] leading-relaxed text-ink-muted">
                          <span aria-hidden="true" className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-accent" />
                          <span className="min-w-0">{c}</span>
                        </li>
                      ))}
                    </ul>
                    {conseil.faits.length > 0 ? (
                      <div className="mt-3 border-l-2 border-amber-300 pl-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Pour ce marché</p>
                        <ul className="mt-1 space-y-0.5">
                          {conseil.faits.map((f) => (
                            <li key={f} className="break-words text-[13px] leading-relaxed text-ink">
                              {f}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <Mots termes={conseil.termes} />
                    {conseil.lien || (suivi && surCocher && p.relance) ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {suivi && surCocher && p.relance && p.etat !== "annulee" ? (
                          p.etat === "faite" ? (
                            <Button variant="ghost" icon={RotateCcw} disabled={occupe === p.cle} onClick={() => surCocher(p, false)}>
                              Rouvrir
                            </Button>
                          ) : (
                            <Button
                              icon={Check}
                              disabled={occupe === p.cle}
                              onClick={() => {
                                // L'étape suivante se dépliera d'elle-même.
                                setChoisie(undefined);
                                surCocher(p, true);
                              }}
                            >
                              C&apos;est fait
                            </Button>
                          )
                        ) : null}
                        {conseil.lien ? (
                          <a
                            href={conseil.lien.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl px-2 py-2 text-[13px] font-medium text-accent transition-colors hover:text-accent-hover"
                          >
                            {conseil.lien.libelle}
                            <ExternalLink className="size-3.5" />
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {refus ? (
        <p role="alert" className="animate-fade mt-3 rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--color-danger)]">
          {refus}
        </p>
      ) : null}

      <p className="mt-4 text-xs leading-relaxed text-ink-muted">
        {!suivi
          ? "Suivez ce marché : ces étapes s'ajoutent à vos relances, datées à rebours de la date limite, et se cochent ici. "
          : !parcours.lie
            ? "Ce marché a été suivi avant que ses étapes existent : elles ne sont pas dans ses relances. "
            : ""}
        Des repères valables pour la plupart des marchés : le règlement de la consultation de celui-ci fait foi.
      </p>

      {autres ? (
        <div className="mt-4">
          <Repli titre="Toutes les relances de l'affaire">{autres}</Repli>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Le parcours d'un marché SUIVI : ses relances sont lues par le panneau des
 * relances, monté replié en dessous — une seule lecture pour les deux, et ce
 * que l'équipe ajoute ou coche là-bas se voit ici.
 */
export function ParcoursDeLaReponse({
  etapes,
  dossier,
  annonce,
  affaire,
  surChange,
}: {
  etapes: readonly Etape[];
  dossier: Dossier;
  annonce: AnnonceDuParcours;
  affaire: string;
  /** Doit être STABLE (`useCallback`) : rappelée à chaque changement des relances. */
  surChange?: (relances: readonly RelanceLue[]) => void;
}) {
  const [relances, setRelances] = useState<RelanceLue[] | undefined>(undefined);
  const [occupe, setOccupe] = useState<CleDEtape | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  // Relu après une coche d'ici : le panneau se remonte, relit Frappe, et rend la vérité — refus compris.
  const [tour, setTour] = useState(0);

  const recevoir = useCallback((lues: RelanceLue[]) => setRelances(lues), []);

  useEffect(() => {
    if (relances) surChange?.(relances);
  }, [relances, surChange]);

  async function cocher(p: PasDuParcours, faite: boolean) {
    if (!p.relance) return;
    const nom = p.relance;
    setOccupe(p.cle);
    setRefus(null);
    // Optimiste : la coche répond au doigt, et revient si Frappe refuse.
    setRelances((l) => (l ?? []).map((r) => (r.name === nom ? { ...r, status: faite ? "Done" : "Todo" } : r)));
    try {
      await mettreAJourDocument("CRM Task", nom, { status: faite ? "Done" : "Todo" });
    } catch (err) {
      setRefus(err instanceof Error && err.message ? err.message : "L'étape n'a pas pu être cochée.");
    } finally {
      setOccupe(null);
      setTour((t) => t + 1);
    }
  }

  return (
    <VueDuParcours
      etapes={etapes}
      dossier={dossier}
      annonce={annonce}
      relances={relances}
      aujourdHui={jourDeParis(new Date())}
      occupe={occupe}
      refus={refus}
      surCocher={(p, faite) => void cocher(p, faite)}
      autres={<PanneauRelances key={tour} doctype="CRM Deal" nom={affaire} delay={0} surChange={recevoir} />}
    />
  );
}
