"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Loader2, TrendingUp } from "lucide-react";
import { MISSIONS, type MissionCle } from "@/config/growth-missions";
import { Pastille, TuileDegrade } from "@/components/ia/connecteurs-kit";

/**
 * L'accueil de Growth : ce qui dort dans les données de l'entreprise, et ce que
 * les missions ont déjà rapporté. Une tuile par mission, un seul geste par
 * tuile.
 */

interface EtatTuile {
  cle: MissionCle;
  candidats: number | null;
  enJeu: number | null;
  resultat: { gagnes: number; montant: number | null } | null;
  sequence: { id: string; statut: string; motifPause: string | null; envoyes: number; enCours: number; repondus: number } | null;
  erreur: string | null;
}

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nombre = new Intl.NumberFormat("fr-FR");

function pluriel(n: number, u: { un: string; des: string }) {
  return `${nombre.format(n)} ${n > 1 ? u.des : u.un}`;
}

export function MissionsGrowth() {
  const [etats, setEtats] = useState<EtatTuile[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/growth/missions", { cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json().catch(() => null)) as { missions?: EtatTuile[]; error?: string } | null;
        if (!vivant) return;
        if (!r.ok || !d?.missions) setErreur(d?.error ?? "Les missions n'ont pas pu être lues.");
        else setEtats(d.missions);
      })
      .catch(() => vivant && setErreur("Les missions n'ont pas pu être lues."));
    return () => {
      vivant = false;
    };
  }, []);

  if (erreur) return <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-muted">{erreur}</p>;

  const gagne = (etats ?? []).reduce((t, e) => t + (e.resultat?.montant ?? 0), 0);
  const victoires = (etats ?? []).reduce((t, e) => t + (e.resultat?.gagnes ?? 0), 0);
  const enJeu = (etats ?? []).reduce((t, e) => t + (e.enJeu ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 p-6 text-white shadow-[0_24px_48px_-24px_rgba(16,24,40,0.45)]">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-medium text-white/80">Récupéré grâce à Growth</p>
            {etats ? (
              <p className="animate-rise text-4xl font-bold tracking-tight">{euros.format(gagne)}</p>
            ) : (
              <Loader2 className="size-8 animate-spin text-white/70" />
            )}
            <p className="text-sm text-white/80">
              {victoires > 0 ? `${nombre.format(victoires)} succès après relance` : "Vos relances commencent ici."}
            </p>
          </div>
          {etats && enJeu > 0 ? (
            <div className="rounded-2xl bg-white/15 px-4 py-3 ring-1 ring-inset ring-white/30 backdrop-blur">
              <p className="text-xs font-medium text-white/80">En attente dans vos devis</p>
              <p className="text-xl font-bold">{euros.format(enJeu)}</p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {MISSIONS.map((m) => {
          const e = etats?.find((x) => x.cle === m.cle);
          if (etats && !e) return null; // hors forfait
          const active = e?.sequence?.statut === "active";
          const pause = e?.sequence?.statut === "pause";
          return (
            <Link
              key={m.cle}
              href={`/growth/mission/${m.cle}`}
              className="group flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <TuileDegrade degrade={m.degrade} icone={m.icone} />
                {active ? <Pastille ton="ok">En cours</Pastille> : pause ? <Pastille ton="attention">En pause</Pastille> : null}
              </div>
              <p className="text-[15px] font-semibold leading-snug text-ink">{m.titre}</p>
              <div className="min-h-10 text-sm text-ink-muted">
                {!e ? (
                  <span className="inline-flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Je regarde vos données…</span>
                ) : e.erreur ? (
                  e.erreur
                ) : active ? (
                  <>
                    {pluriel(e.sequence!.enCours, m.unite)} en cours de relance
                    {e.resultat && e.resultat.gagnes > 0 ? (
                      <span className="mt-0.5 flex items-center gap-1.5 font-medium text-[var(--color-ok)]">
                        <TrendingUp className="size-3.5" />
                        {nombre.format(e.resultat.gagnes)} {m.victoire}
                        {e.resultat.montant ? ` · ${euros.format(e.resultat.montant)}` : ""}
                      </span>
                    ) : null}
                  </>
                ) : e.candidats === 0 ? (
                  `Rien à relancer pour le moment.`
                ) : (
                  <>
                    <span className="font-semibold text-ink">{pluriel(e.candidats ?? 0, m.unite)}</span> à relancer
                    {e.enJeu ? <> · <span className="font-semibold text-ink">{euros.format(e.enJeu)}</span> en jeu</> : null}
                  </>
                )}
              </div>
              <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
                {active || pause ? "Voir la mission" : "Préparer la relance"}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
