"use client";

import { useCallback, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  FileSpreadsheet,
  Loader2,
  Lock,

  Upload,
} from "lucide-react";
import { toApiError, errorMessage } from "@/lib/api-errors";
import {
  definitionDe,
  grouperParLogiciel,
  LOGICIELS,
  type FicheProposee,
} from "@/config/onboarding-fiches";

/**
 * Première étape de l'inscription : montrer, pas configurer.
 *
 * ── Pourquoi ce n'est PAS l'assistant complet ───────────────────────────────
 *
 * La première version posait la conversation entière au-dessus du sélecteur de
 * forfait : trois zones qui défilaient, et un visiteur qui ne savait plus où
 * regarder. Une démonstration n'a pas à être l'outil — elle a à donner envie de
 * l'outil.
 *
 * Cet écran tient donc en une page, sans défilement, et fait une seule chose :
 * on dépose un fichier, on voit ce que NØDE OS en tire, on continue.
 *
 * ── Trois fiches nettes, le reste flouté ────────────────────────────────────
 *
 * Montrer les cinquante lignes n'apprendrait rien de plus et remplirait
 * l'écran. Trois suffisent à prouver que la lecture est juste ; le flou dit
 * qu'il y en a d'autres et que l'espace les attend.
 *
 * ⚠️  Le flou est DÉCORATIF : les fiches masquées sont bien dans le DOM, et
 *     quiconque ouvre les outils de développement les lira. Ce sont SES
 *     données — il n'y a rien à lui cacher. On ne s'en sert pas comme d'une
 *     barrière, seulement comme d'une mise en scène honnête.
 */

/** Fiches montrées en clair. Au-delà, le flou. */
const VISIBLES = 3;

interface Props {
  secteur?: string;
  /** Reçoit le nombre de fiches détectées, pour l'avertissement de forfait. */
  onContinuer: (nombreFiches: number) => void;
  onPasser: () => void;
}

export function EtapeDecouverte({ secteur = "Services", onContinuer, onPasser }: Props) {
  const [fiches, setFiches] = useState<FicheProposee[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nomFichier, setNomFichier] = useState<string | null>(null);
  const champFichier = useRef<HTMLInputElement>(null);

  const analyser = useCallback(
    async (fichier: File) => {
      setEnvoi(true);
      setErreur(null);
      setNomFichier(fichier.name);
      try {
        const form = new FormData();
        form.append("fichier", fichier);
        form.append("question", "Analyse ce fichier et propose les fiches à créer.");
        form.append("secteur", secteur);
        const res = await fetch("/api/onboarding/demo", { method: "POST", body: form });
        if (!res.ok) throw await toApiError(res);
        const d = (await res.json()) as { message: string; fiches: FicheProposee[] };
        setFiches(d.fiches);
        setMessage(d.message);
      } catch (err) {
        setErreur(errorMessage(err));
        setNomFichier(null);
      } finally {
        setEnvoi(false);
      }
    },
    [secteur],
  );

  const destinations = grouperParLogiciel(fiches);
  const visibles = fiches.slice(0, VISIBLES);
  const masquees = Math.max(0, fiches.length - VISIBLES);

  return (
    // `h-full` et `overflow-hidden` : l'étape occupe la hauteur disponible et
    // ne défile jamais. C'est la contrainte qui a dicté toute la mise en page.
    <div className="flex h-full flex-col overflow-hidden">
      <div className="mb-4 shrink-0 space-y-1">
        <h3 className="text-lg font-bold text-ink">
          Voyez ce que NØDE OS ferait de vos données
        </h3>
        <p className="text-xs leading-relaxed text-ink-muted">
          Déposez un export de clients, un catalogue, une sauvegarde — nous vous
          montrons où chaque information irait. Rien n&apos;est enregistré.
        </p>
      </div>

      {erreur ? (
        <div className="mb-3 flex shrink-0 items-start gap-2 rounded-lg border border-danger/25 bg-danger-soft px-3 py-2">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" />
          <p className="text-xs text-danger">{erreur}</p>
        </div>
      ) : null}

      {/* ── Zone centrale : dépôt, puis aperçu ─────────────────────────────── */}
      <div className="min-h-0 flex-1">
        {fiches.length === 0 ? (
          <label
            className={`flex h-full cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 text-center transition-colors ${
              envoi
                ? "border-accent/40 bg-accent-soft/30"
                : "border-line bg-surface-2/40 hover:border-accent/40 hover:bg-surface-2"
            }`}
          >
            {envoi ? (
              <>
                <Loader2 className="size-7 animate-spin text-accent" />
                <p className="text-sm font-medium text-ink">
                  Lecture de {nomFichier}…
                </p>
                <p className="text-xs text-ink-muted">Quelques secondes.</p>
              </>
            ) : (
              <>
                <span className="grid size-12 place-items-center rounded-full bg-surface text-ink-faint">
                  <Upload className="size-5" />
                </span>
                <p className="text-sm font-semibold text-ink">
                  Déposez un fichier
                </p>
                <p className="max-w-xs text-xs leading-relaxed text-ink-muted">
                  Excel, CSV, PDF ou SQL — 5 Mo maximum.
                  <br />
                  Nous lisons les premières lignes pour vous montrer le résultat.
                </p>
              </>
            )}
            <input
              ref={champFichier}
              type="file"
              accept=".xlsx,.xls,.csv,.sql,.pdf,.txt"
              disabled={envoi}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void analyser(f);
                e.target.value = "";
              }}
            />
          </label>
        ) : (
          <div className="flex h-full flex-col gap-3 overflow-hidden">
            {message ? (
              <p className="shrink-0 text-xs leading-relaxed text-ink-muted">
                <FileSpreadsheet className="mr-1 inline size-3.5 text-ink-faint" />
                {message}
              </p>
            ) : null}

            {/* Destinations — la réponse à « où va quoi ». */}
            <div className="shrink-0 space-y-1.5">
              {destinations.map((d) => {
                const l = LOGICIELS[d.logiciel];
                return (
                  <div
                    key={d.logiciel}
                    className={`rounded-lg border px-3 py-2 ${l.couleur}`}
                  >
                    <p className="text-xs font-semibold">
                      {d.total} fiche{d.total > 1 ? "s" : ""} → {l.nom}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">
                      {d.natures
                        .map((n) => {
                          const def = definitionDe(n.nature);
                          return def
                            ? `${n.nombre} ${n.nombre > 1 ? def.pluriel.toLowerCase() : def.singulier.toLowerCase()} dans ${def.ecran}`
                            : "";
                        })
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Aperçu : trois fiches nettes, le reste estompé. */}
            {/* `overflow-hidden` : si l'écran est court, ce sont les fiches
                nettes qui se coupent — jamais le badge, qui porte le message. */}
            <div className="min-h-0 flex-1 overflow-hidden">
              <div className="space-y-1.5">
                {visibles.map((f, i) => {
                  const def = definitionDe(f.nature);
                  return (
                    <div
                      key={i}
                      className="rounded-lg border border-line bg-surface px-3 py-2"
                    >
                      <p className="truncate text-xs font-semibold text-ink">
                        {f.champs.nom ||
                          `${f.champs.prenom ?? ""} ${f.champs.nom ?? ""}`.trim()}
                        <span className="ml-1.5 font-normal text-ink-faint">
                          {def?.singulier}
                        </span>
                      </p>
                      <p className="truncate text-[11px] text-ink-muted">
                        {(def?.champs ?? [])
                          .filter((c) => c.cle !== "nom" && f.champs[c.cle])
                          .map((c) => f.champs[c.cle])
                          .join(" · ") || "—"}
                      </p>
                    </div>
                  );
                })}

                {masquees > 0 ? (
                  <div className="relative">
                    {/* Deux lignes factices, floutées : elles donnent la texture
                        de ce qui suit sans prétendre montrer des données. */}
                    <div aria-hidden="true" className="blur-[5px] select-none">
                      <div className="rounded-lg border border-line bg-surface px-3 py-2">
                        <p className="text-xs font-semibold text-ink">
                          ██████████ ████
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          ████████ · ██████████ · █████
                        </p>
                      </div>
                    </div>
                    <div className="absolute inset-0 grid place-items-center">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-semibold text-ink shadow-xs">
                        <Lock className="size-3 text-ink-faint" />+ {masquees} autre
                        {masquees > 1 ? "s" : ""} fiche{masquees > 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Pied : passer ou continuer ─────────────────────────────────────── */}
      <div className="mt-4 flex shrink-0 items-center justify-between gap-3 border-t border-line pt-3">
        <button
          type="button"
          onClick={onPasser}
          className="text-xs font-medium text-ink-muted transition-colors hover:text-ink"
        >
          Passer cette étape
        </button>

        <button
          type="button"
          onClick={() => onContinuer(fiches.length)}
          className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-accent-hover"
        >
          {fiches.length > 0 ? "Continuer avec ces données" : "Continuer"}
          <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
