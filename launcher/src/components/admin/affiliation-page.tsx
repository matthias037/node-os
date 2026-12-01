"use client";

import { useState } from "react";
import { Check, Handshake, X } from "lucide-react";
import { Carte, EnChargement, EnTetePage, Erreur, Nature, useLectureAdmin } from "@/components/admin/briques";
import { candidatureEnLignes, type Candidature } from "@/lib/parrainage/lecture";

/**
 * /admin/affiliation (19/10/2026) — les candidatures d'affiliés : accepter
 * (après l'appel) ou écarter. Le parrainage entre clients, qui partageait
 * cette page, a été retiré le même jour.
 */

interface CandidatureAdmin {
  id: string;
  recueLe: string;
  etat: "nouvelle" | "acceptee" | "refusee";
  reponses: Candidature;
}

function date(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

export function AffiliationPage() {
  const { data, erreur, chargement, recharger } = useLectureAdmin<{ candidatures: CandidatureAdmin[] }>("/api/admin/affiliation");
  const [enCours, setEnCours] = useState<string | null>(null);
  const [refus, setRefus] = useState<string | null>(null);

  async function agir(action: "accepter" | "ecarter", id: string) {
    setEnCours(`${action}:${id}`);
    setRefus(null);
    try {
      const r = await fetch("/api/admin/affiliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      const b = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) setRefus(b.error ?? `Le serveur a répondu ${r.status}.`);
      await recharger();
    } finally {
      setEnCours(null);
    }
  }

  if (chargement && !data) return <EnChargement texte="Lecture des candidatures…" />;
  if (erreur && !data) return <Erreur message={erreur} onReessayer={() => void recharger()} />;
  const candidatures = data?.candidatures ?? [];
  const nouvelles = candidatures.filter((c) => c.etat === "nouvelle");

  return (
    <div className="space-y-6">
      <EnTetePage titre="Affiliation" description="Les candidatures d'affiliés : acceptez-les après l'appel, ou écartez-les." />

      {refus ? (
        <p role="alert" className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3 text-sm text-ink">
          {refus}
        </p>
      ) : null}

      <Carte titre={`Candidatures d'affiliés (${nouvelles.length} nouvelle${nouvelles.length > 1 ? "s" : ""})`} icone={<Handshake className="size-4" />}>
        {candidatures.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucune candidature pour l&apos;instant.</p>
        ) : (
          <ul className="divide-y divide-line">
            {candidatures.map((c) => (
              <li key={c.id} className="grid gap-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">
                    {c.reponses.entreprise} <span className="font-normal text-ink-muted">· reçue le {date(c.recueLe)}</span>
                  </p>
                  {c.etat === "nouvelle" ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={enCours !== null}
                        onClick={() => void agir("accepter", c.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-ok)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        <Check className="size-4" /> Accepter
                      </button>
                      <button
                        type="button"
                        disabled={enCours !== null}
                        onClick={() => void agir("ecarter", c.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm text-ink-muted hover:text-ink disabled:opacity-50"
                      >
                        <X className="size-4" /> Écarter
                      </button>
                    </div>
                  ) : (
                    <Nature>{c.etat === "acceptee" ? "Acceptée" : "Écartée"}</Nature>
                  )}
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-[11rem_minmax(0,1fr)]">
                  {candidatureEnLignes(c.reponses).map(([q, r]) => (
                    <div key={q} className="contents">
                      <dt className="text-ink-faint">{q}</dt>
                      <dd className="min-w-0 break-words text-ink">{r}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </Carte>

    </div>
  );
}
