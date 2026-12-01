"use client";

import { Compass, MousePointerClick, Play, Route } from "lucide-react";

import { ouvrirAccompagnement } from "@/components/accompagnement/signal";
import { lancerGuide } from "@/components/formations/lanceur-de-guides";

/**
 * « Apprendre en faisant », en tête des Formations : l'accompagnement de la
 * mise en route et les visites guidées, à portée d'un clic (demande du
 * 19/10/2026 : « directement accessibles depuis l'onglet Formations »).
 *
 * Tout se passe sur les VRAIS écrans : la visite ouvre le logiciel, floute le
 * reste et montre le geste, bulle après bulle.
 */

export interface VisiteDuCatalogue {
  id: string;
  titre: string;
  /** Le logiciel où elle se joue, en clair : « CRM », « Gestion »… */
  logiciel: string;
  bulles: number;
  invitation: string;
}

export interface AccompagnementDuCatalogue {
  faites: number;
  total: number;
  etat: "ouvert" | "pause" | "termine";
}

export function ApprendreEnFaisant({
  accompagnement,
  visites,
}: {
  /** Absent : il n'est pas pour cette personne (un salarié, un espace où il est fermé). */
  accompagnement: AccompagnementDuCatalogue | null;
  visites: VisiteDuCatalogue[];
}) {
  if (!accompagnement && visites.length === 0) return null;
  const part = accompagnement && accompagnement.total > 0 ? Math.round((accompagnement.faites / accompagnement.total) * 100) : 0;

  return (
    <section className="space-y-4" aria-labelledby="apprendre-en-faisant">
      <div className="space-y-1">
        <h3 id="apprendre-en-faisant" className="flex items-center gap-2 text-base font-semibold text-ink">
          <MousePointerClick className="size-4 text-accent" />
          Apprendre en faisant
        </h3>
        <p className="text-sm text-ink-muted">Sur vos vrais écrans : le reste se floute, une bulle vous montre le geste, vous le faites.</p>
      </div>

      {accompagnement ? (
        <div className="flex flex-col gap-4 rounded-2xl border border-accent/30 bg-accent-soft/40 p-5 sm:flex-row sm:items-center">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-white" aria-hidden>
            <Route className="size-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="text-[15px] font-semibold text-ink">L&apos;accompagnement de la mise en route</p>
              <p className="text-[13px] leading-relaxed text-ink-muted">
                Paramétrer l&apos;entreprise, puis remplir chaque logiciel, une étape à la fois.{" "}
                {accompagnement.faites} étape{accompagnement.faites > 1 ? "s" : ""} faite{accompagnement.faites > 1 ? "s" : ""} sur {accompagnement.total}.
              </p>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden>
              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${part}%` }} />
            </div>
          </div>
          <button
            type="button"
            onClick={ouvrirAccompagnement}
            data-visite="formations-accompagnement"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-bold text-white shadow-xs transition-colors hover:bg-accent-hover"
          >
            <Play className="size-4 fill-current" />
            {accompagnement.etat === "termine" ? "Rouvrir l'accompagnement" : "Reprendre l'accompagnement"}
          </button>
        </div>
      ) : null}

      {visites.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visites.map((v) => (
            <div key={v.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent" aria-hidden>
                  <Compass className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{v.logiciel}</p>
                  <p className="text-[14px] font-semibold leading-snug text-ink">{v.titre}</p>
                </div>
              </div>
              <p className="flex-1 text-[12.5px] leading-relaxed text-ink-muted">{v.invitation}</p>
              <button
                type="button"
                onClick={() => lancerGuide({ source: "visite", id: v.id })}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-accent/40 px-3 py-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent-soft"
              >
                <Play className="size-3.5 fill-current" />
                Lancer la visite · {v.bulles} bulle{v.bulles > 1 ? "s" : ""}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
