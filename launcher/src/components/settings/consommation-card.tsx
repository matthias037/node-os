"use client";

import { useCallback, useState } from "react";
import { AlertCircle, Loader2, Sparkles } from "lucide-react";
import { toApiError, errorMessage } from "@/lib/api-errors";

/**
 * Consommation de crédits IA, salarié par salarié.
 *
 * ── Ce que le Dirigeant vient chercher ──────────────────────────────────────
 *
 * Une seule question : « où partent mes crédits ? ». La réponse tient dans un
 * classement décroissant — celui qui consomme le plus est en haut, et la barre
 * donne la proportion sans qu'on ait à diviser de tête.
 *
 * On n'affiche PAS de graphique dans le temps. Sur une PME de cinq personnes,
 * une courbe de trente points ne dirait rien de plus qu'un total, et coûterait
 * une dépendance de rendu.
 *
 * ── Les périodes ────────────────────────────────────────────────────────────
 *
 * 7 / 30 / 90 jours. Trente par défaut : c'est le pas de facturation des
 * crédits, donc l'horizon sur lequel un dépassement se décide.
 */

interface MembreConsommation {
  userId: string | null;
  nom: string;
  email: string | null;
  total: number;
  echanges: number;
  parModule: Record<string, number>;
  derniere: string | null;
}

export interface ReleveConsommation {
  jours: number;
  total: number;
  membres: MembreConsommation[];
}

const PERIODES = [
  { jours: 7, libelle: "7 jours" },
  { jours: 30, libelle: "30 jours" },
  { jours: 90, libelle: "90 jours" },
];

/** Modules tels que le client les nomme, pas tels que le journal les code. */
const MODULES: Record<string, string> = {
  crm: "CRM",
  erp: "Gestion",
  rh: "RH",
  gantt: "Projets",
  conversation: "Assistant",
  autre: "Autre",
};

const dateCourte = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
});

export function ConsommationCard({ initial }: { initial: ReleveConsommation }) {
  const [releve, setReleve] = useState<ReleveConsommation>(initial);
  const [chargement, setChargement] = useState<number | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const changerPeriode = useCallback(async (jours: number) => {
    setChargement(jours);
    setErreur(null);
    try {
      const res = await fetch(`/api/settings/team/credits?jours=${jours}`, {
        cache: "no-store",
      });
      if (!res.ok) throw await toApiError(res);
      setReleve((await res.json()) as ReleveConsommation);
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setChargement(null);
    }
  }, []);

  // Référence des barres : le plus gros consommateur, pas le total. Rapporter au
  // total écraserait tout le monde dès qu'une équipe compte plus de trois
  // personnes — les barres deviendraient des traits indistinguables.
  const maximum = Math.max(1, ...releve.membres.map((m) => m.total));

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-2xs">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-ink-faint" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-ink">Consommation de crédits IA</h3>
            <p className="text-sm leading-relaxed text-ink-muted">
              Qui utilise l&apos;assistant, dans quel logiciel, et pour combien de
              crédits.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 rounded-xl border border-line p-0.5">
          {PERIODES.map((p) => {
            const actif = releve.jours === p.jours;
            return (
              <button
                key={p.jours}
                type="button"
                onClick={() => void changerPeriode(p.jours)}
                disabled={chargement !== null}
                className={`rounded-[10px] px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                  actif
                    ? "bg-accent text-white shadow-xs"
                    : "text-ink-muted hover:bg-surface-2"
                }`}
              >
                {chargement === p.jours ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  p.libelle
                )}
              </button>
            );
          })}
        </div>
      </header>

      {erreur && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" />
          <p className="text-xs text-danger">{erreur}</p>
        </div>
      )}

      <div className="flex items-baseline gap-2 rounded-xl bg-surface-2 px-4 py-3">
        <span className="text-2xl font-semibold tabular-nums text-ink">
          {releve.total.toLocaleString("fr-FR")}
        </span>
        <span className="text-sm text-ink-muted">
          crédits consommés sur {releve.jours} jours
        </span>
      </div>

      {releve.membres.length === 0 ? (
        <p className="py-4 text-sm text-ink-muted">
          Aucune consommation sur cette période. Les crédits ne sont débités
          qu&apos;à l&apos;usage de l&apos;assistant.
        </p>
      ) : (
        <ul className="space-y-3">
          {releve.membres.map((m) => {
            const modules = Object.entries(m.parModule).sort((a, b) => b[1] - a[1]);
            return (
              <li key={m.userId ?? "orphelin"} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{m.nom}</p>
                    {m.email && (
                      <p className="truncate text-xs text-ink-muted">{m.email}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-ink">
                      {m.total.toLocaleString("fr-FR")}
                    </p>
                    <p className="text-xs text-ink-faint">
                      {m.echanges} échange{m.echanges > 1 ? "s" : ""}
                      {m.derniere &&
                        ` · ${dateCourte.format(new Date(m.derniere))}`}
                    </p>
                  </div>
                </div>

                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${(m.total / maximum) * 100}%` }}
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {modules.map(([module, credits]) => (
                    <span
                      key={module}
                      className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-ink-muted"
                    >
                      {MODULES[module] ?? module}{" "}
                      <span className="tabular-nums text-ink-faint">{credits}</span>
                    </span>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
