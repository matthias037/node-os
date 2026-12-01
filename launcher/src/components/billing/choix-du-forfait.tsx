"use client";

import { useState } from "react";
import { ArrowRight, Check, Loader2, ShieldCheck } from "lucide-react";
import { PLANS, prixPourPeriodiciteCents, tranchesAffichees, type FeatureId, type PlanId } from "@/config/plans";
import { OFFRE_ESSENTIEL, eurosDe, prixDEntreprise } from "@/lib/billing/grille";

/**
 * Le choix du forfait, en trois tuiles (16/10/2026).
 *
 * C'est l'écran d'un espace SANS FORFAIT : un nouvel inscrit avant son premier
 * paiement, ou un client dont l'abonnement a pris fin. Il remplace l'accueil
 * des logiciels tant qu'aucun n'est ouvert, et se retrouve dans la facturation.
 *
 * ── Ce qu'il ne fait pas ────────────────────────────────────────────────────
 *
 * Il n'écrit aucun prix : tout vient de `config/plans` et de la grille, comme
 * la page publique — il ne peut donc pas annoncer un montant que la caisse ne
 * prélèverait pas. Et il n'ouvre rien lui-même : il demande la caisse
 * (`/api/stripe/checkout`), qui vérifie le prix chez Stripe, et c'est le
 * paiement confirmé qui ouvre l'espace.
 */

/** Ce que chaque fonctionnalité ouvre, en deux ou trois mots. */
export const NOMS: Partial<Record<FeatureId, string>> = {
  crm: "CRM et affaires",
  conversation: "Assistant IA",
  erp: "Devis, factures, stock",
  rh: "RH et pointage",
  gantt: "Projets",
  mail: "Messagerie",
  sessions: "Réunions résumées",
  discussions: "Salons d'équipe",
  autopilot: "Autopilot",
  marketseek: "Études de marché",
  growth: "Prospection",
};

/** Les tuiles, dans l'ordre : chacune dit ce qu'elle ajoute à la précédente. */
const FORFAITS: { id: PlanId; couleur: string }[] = [
  { id: "essentiel", couleur: "from-sky-500 to-blue-600" },
  { id: "starter", couleur: "from-rose-500 to-red-600" },
  { id: "pro_business", couleur: "from-violet-500 to-purple-700" },
];

/** Ce qu'un forfait ouvre de plus que le précédent — dit aussi par la facturation. */
export function nouveautes(id: PlanId, precedent: PlanId | null): string[] {
  const avant = new Set(precedent ? PLANS[precedent].features : []);
  return PLANS[id].features
    .filter((f) => !avant.has(f))
    .map((f) => NOMS[f])
    .filter((n): n is string => Boolean(n));
}

export function ChoixDuForfait({
  sieges,
  isManager,
  titre,
}: {
  /** Les personnes de l'équipe : le prix de Starter et de Pro en dépend. */
  sieges: number;
  isManager: boolean;
  titre?: string;
}) {
  const [enCours, setEnCours] = useState<PlanId | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const n = Math.max(1, sieges);

  async function choisir(plan: PlanId) {
    setEnCours(plan);
    setErreur(null);
    try {
      const r = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, interval: "month" }),
      });
      const data = (await r.json().catch(() => ({}))) as { url?: string; message?: string; error?: string };
      if (!r.ok || !data.url) throw new Error(data.message || "Le paiement n'a pas pu s'ouvrir. Réessayez dans un instant.");
      window.location.assign(data.url);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Le paiement n'a pas pu s'ouvrir.");
      setEnCours(null);
    }
  }

  return (
    <section className="space-y-5">
      {titre ? (
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{titre}</h1>
          <p className="text-[13px] text-ink-muted">Sans engagement, résiliable à tout moment.</p>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        {FORFAITS.map(({ id, couleur }, i) => {
          const plan = PLANS[id];
          const entreprise = prixDEntreprise(tranchesAffichees(id));
          const mois = prixPourPeriodiciteCents(id, n, "month");
          const tropPetit = n > plan.maxSeats;
          const ajouts = nouveautes(id, i === 0 ? null : FORFAITS[i - 1].id);
          return (
            <article
              key={id}
              className={`flex flex-col overflow-hidden rounded-2xl border bg-surface shadow-xs ${
                id === "essentiel" ? "border-sky-300" : "border-line"
              }`}
            >
              <div className={`bg-gradient-to-br ${couleur} px-5 py-4 text-white`}>
                <p className="text-[15px] font-semibold">{plan.labelFr}</p>
                {entreprise ? (
                  <>
                    <p className="mt-1 text-3xl font-bold tabular-nums">{OFFRE_ESSENTIEL.premierMois}</p>
                    <p className="text-[12px] text-white/85">
                      le premier mois, puis {OFFRE_ESSENTIEL.parMois} par mois
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-3xl font-bold tabular-nums">{mois !== null ? eurosDe(mois) : "—"}</p>
                    <p className="text-[12px] text-white/85">
                      par mois pour {n} personne{n > 1 ? "s" : ""}
                    </p>
                  </>
                )}
              </div>

              <ul className="flex-1 space-y-1.5 px-5 py-4 text-[13px] text-ink-muted">
                {i > 0 ? (
                  <li className="font-medium text-ink">Tout {PLANS[FORFAITS[i - 1].id].labelFr}, plus :</li>
                ) : null}
                {ajouts.map((a) => (
                  <li key={a} className="flex gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-accent" />
                    {a}
                  </li>
                ))}
                <li className="flex gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-accent" />
                  {plan.monthlyCredits.toLocaleString("fr-FR")} crédits par mois
                </li>
                <li className="flex gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-accent" />
                  Jusqu&apos;à {plan.maxSeats} personnes
                </li>
              </ul>

              <div className="px-5 pb-5">
                <button
                  type="button"
                  disabled={!isManager || enCours !== null || tropPetit}
                  onClick={() => void choisir(id)}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    id === "essentiel"
                      ? "bg-accent text-white hover:bg-accent-hover"
                      : "border border-line-strong bg-surface text-ink hover:bg-surface-2"
                  }`}
                >
                  {enCours === id ? <Loader2 className="size-4 animate-spin" /> : null}
                  {tropPetit ? `Jusqu'à ${plan.maxSeats} personnes` : enCours === id ? "Ouverture…" : "Choisir"}
                  {enCours !== id && !tropPetit ? <ArrowRight className="size-4" /> : null}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {erreur ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-900">
          {erreur}
        </p>
      ) : null}

      <p className="flex items-center justify-center gap-2 text-center text-[12px] text-ink-faint">
        <ShieldCheck className="size-3.5 shrink-0 text-emerald-600" />
        {isManager
          ? "Paiement sécurisé par Stripe. Vos logiciels s'ouvrent dès le paiement confirmé."
          : "Seul le Dirigeant de l'entreprise peut choisir le forfait."}
      </p>
    </section>
  );
}
