"use client";

import React, { useState } from "react";
import { libelleDuMotif, libelleDuTravail } from "@/lib/credits/motifs";
import type { LigneDHistorique } from "@/lib/credits/historique";
import { LIBELLE_NIVEAU, type NiveauIA } from "@/config/modeles-ia";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  Settings2,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";
import { CREDIT_PACKS, type CreditPack } from "@/config/credit-packs";
import {
  MOIS_OFFERTS_ANNUEL,
  PLANS,
  REMISE_ANNUELLE_POURCENT,
  economieAnnuelleCents,
  estPayant,
  planOf,
  prixPourPeriodiciteCents,
  tranchesAffichees,
  type BillingInterval,
  type PlanId,
} from "@/config/plans";
import { eurosDe, prixDEntreprise } from "@/lib/billing/grille";
import { ChoixDuForfait, nouveautes } from "@/components/billing/choix-du-forfait";
import { Repli } from "@/components/ia/connecteurs-kit";
import { MENTION_FRANCHISE_TVA } from "@/config/legal";

/**
 * L'écran de l'abonnement — refait le 19/10/2026 pour donner envie.
 *
 * Il disait tout à la fois : deux cartes, la grille en phrase, quatre packs
 * décrits en paragraphes, un tableau de vingt lignes. Il s'ouvre désormais sur
 * UNE carte — le forfait, ce qu'il coûte, les crédits qu'il reste — puis UNE
 * proposition : le forfait du dessus, avec ce qu'il ajoute et son prix pour
 * l'équipe. Les recharges sont des tuiles d'un chiffre ; l'historique est replié.
 *
 * Rien n'a changé de ce qui engage : mêmes appels à la caisse, mêmes montants
 * lus sur la grille, même portail Stripe pour résilier, toujours visible.
 */

/**
 * La couleur d'un forfait : la famille des tuiles du choix du forfait, en plus
 * profond — un dégradé à trois tons, sur lequel le verre dépoli se lit.
 */
const DEGRADE_DU_FORFAIT: Record<PlanId, string> = {
  en_attente: "from-slate-600 via-slate-700 to-slate-900",
  freemium: "from-emerald-600 via-teal-600 to-cyan-800",
  essentiel: "from-sky-600 via-blue-700 to-indigo-800",
  starter: "from-pink-600 via-rose-600 to-red-800",
  pro_business: "from-fuchsia-600 via-violet-700 to-indigo-800",
  enterprise: "from-amber-500 via-orange-600 to-red-700",
};

/** Les deux taches de lumière derrière le verre : décor seulement, écrites en entier pour Tailwind. */
const HALOS_DU_FORFAIT: Record<PlanId, [string, string]> = {
  en_attente: ["bg-slate-400", "bg-sky-300"],
  freemium: ["bg-emerald-400", "bg-cyan-300"],
  essentiel: ["bg-sky-400", "bg-indigo-400"],
  starter: ["bg-rose-400", "bg-orange-300"],
  pro_business: ["bg-fuchsia-400", "bg-indigo-400"],
  enterprise: ["bg-amber-300", "bg-rose-400"],
};

/** Le verre clair d'Apple : blanc translucide, flou fort, liseré lumineux en haut. */
const VERRE =
  "border border-white/70 bg-white/55 shadow-[0_1px_0_0_rgba(255,255,255,0.9)_inset,0_24px_48px_-24px_rgba(16,24,40,0.25)] backdrop-blur-2xl backdrop-saturate-150";

/** Le verre posé sur une couleur : il laisse passer la teinte du dessous. */
const VERRE_SUR_COULEUR =
  "bg-white/15 ring-1 ring-inset ring-white/30 shadow-[0_1px_0_0_rgba(255,255,255,0.35)_inset] backdrop-blur-xl backdrop-saturate-150";

/**
 * Le forfait qu'on propose au-dessus. L'Enterprise n'a pas de prix affiché :
 * il ne se vend pas d'un bouton, et le Pro n'a donc rien au-dessus ici.
 */
const FORFAIT_SUIVANT: Partial<Record<PlanId, PlanId>> = {
  freemium: "starter",
  essentiel: "starter",
  starter: "pro_business",
};

/**
 * Ce que la colonne « modèle » du journal veut dire pour la personne.
 *
 * Elle porte tantôt un niveau (« niveau:moyen »), tantôt l'identifiant d'un
 * assistant (« crm »), tantôt celui d'un modèle. Seul le niveau lui parle : le
 * reste est de la plomberie, qu'on n'affiche pas.
 */
function niveauLisible(modele: string | null | undefined): string | null {
  const m = /^niveau:(faible|moyen|fort)$/.exec(modele ?? "");
  return m ? `niveau ${LIBELLE_NIVEAU[m[1] as NiveauIA]}` : null;
}

type Transaction = LigneDHistorique;

/** « 9 étapes, dont 1 rendue » — ce que le total additionne. */
function phraseDesEtapes({ etapes, rendues }: { etapes: number; rendues: number }): string {
  const phrase = `${etapes} étape${etapes > 1 ? "s" : ""} de travail`;
  return rendues > 0 ? `${phrase}, dont ${rendues} rendue${rendues > 1 ? "s" : ""}` : phrase;
}

interface BillingViewProps {
  initialData: {
    tenant: {
      name: string;
      plan: PlanId;
      planLabel: string;
      billingInterval: BillingInterval;
    };
    seats: {
      active: number;
      max: number;
    };
    credits: {
      balance: number;
      included: number;
    };
    subscription: {
      currentPeriodEnd: string | null;
      active: boolean;
    };
    history: Transaction[];
  };
  stripeConfigured: boolean;
  isManager: boolean;
}

export function BillingView({ initialData, stripeConfigured, isManager }: BillingViewProps) {
  const searchParams = useSearchParams();
  const checkoutStatus = searchParams.get("checkout");

  // ── Ce que paie CE tenant, à quel rythme ─────────────────────────────────
  //
  // Depuis le 29/09/2026 les prix sont DÉGRESSIFS par tranches : il n'y a plus
  // « un » prix par siège, et le montant ne vaut plus prix × sièges. Il se lit
  // sur la grille du forfait, pour le nombre de sièges occupés et la
  // périodicité — une fois, ici, pour tout l'écran. Un abonnement porte au
  // moins un siège (voir `syncSubscriptionSeats`).
  const annuel = initialData.tenant.billingInterval === "year";
  const plan = initialData.tenant.plan;
  const sieges = Math.max(1, initialData.seats.active);
  const montantCourantCents = estPayant(plan)
    ? prixPourPeriodiciteCents(plan, sieges, annuel ? "year" : "month")
    : null;
  // Essentiel se paie à l'entreprise, pas par personne (16/10/2026).
  const parEntreprise = prixDEntreprise(tranchesAffichees(plan));
  // L'offre annuelle ne se propose qu'à qui paie déjà, au mois, un forfait qui
  // a un prix annuel. La proposer à l'année serait absurde, au Freemium ferait
  // doublon avec la proposition du Starter, et à l'Enterprise n'a pas de tarif
  // à afficher. Essentiel n'a pas de prix annuel : ne pas le lui proposer.
  const peutPasserAnnuel =
    !annuel && initialData.subscription.active && estPayant(plan) && !planOf(plan).mensuelSeulement;
  const annuelPourMesSiegesCents = prixPourPeriodiciteCents(plan, sieges, "year") ?? 0;
  const pourQui = `pour ${sieges} personne${sieges > 1 ? "s" : ""}`;

  // ── Le forfait du dessus ─────────────────────────────────────────────────
  //
  // Chiffré pour l'équipe telle qu'elle est, à la périodicité choisie. Un
  // abonné à l'année le reste : on ne lui propose pas de revenir au mois.
  const suivant = stripeConfigured ? FORFAIT_SUIVANT[plan] ?? null : null;
  const [periodeSuivant, setPeriodeSuivant] = useState<BillingInterval>(
    annuel || plan === "freemium" ? "year" : "month",
  );
  const suivantCents = suivant ? prixPourPeriodiciteCents(suivant, sieges, periodeSuivant) : null;
  const ajoutsDuSuivant = suivant ? nouveautes(suivant, plan) : [];

  const [balance, setBalance] = useState(initialData.credits.balance);
  const [history, setHistory] = useState<Transaction[]>(initialData.history);
  const [loadingPackId, setLoadingPackId] = useState<string | null>(null);
  const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  // ── Le retour de Stripe est un ÉTAT INITIAL, pas un effet ────────────────
  //
  // ⚠️  Un effet posait ce message au montage, donc un `setState` synchrone
  //     dans un effet : l'écran se peignait deux fois, et le compilateur React
  //     le refuse. Or il n'y a rien à synchroniser — le message se DÉDUIT du
  //     paramètre d'URL, connu dès le premier rendu.
  //
  // ⚠️  Volontairement figé au montage. Le client revient de Stripe par un vrai
  //     chargement de page ; ne pas réagir aux changements ultérieurs du
  //     paramètre évite qu'une bannière de succès déjà fermée ne réapparaisse à
  //     la première navigation interne.
  const [notification, setNotification] = useState<{
    type: "success" | "error" | "info";
    message: string;
    /** Ce qu'il reste à faire, quand le message ne suffit pas : régler une échéance impayée. */
    action?: { libelle: string; href: string };
  } | null>(() => {
    if (checkoutStatus === "success") {
      return { type: "success", message: "Paiement validé avec succès ! Votre compte d'entreprise a été crédité." };
    }
    if (checkoutStatus === "updated") {
      // Le forfait n'est appliqué qu'à l'annonce de Stripe : l'écran ne promet pas qu'il l'est déjà.
      return { type: "success", message: "Changement de forfait enregistré : il s'applique dès que Stripe le confirme, en général dans la minute." };
    }
    if (checkoutStatus === "cancelled") {
      return { type: "info", message: "Session de paiement annulée." };
    }
    return null;
  });

  const handleBuyPack = async (pack: CreditPack) => {
    setLoadingPackId(pack.id);
    setNotification(null);

    try {
      const response = await fetch("/api/stripe/credits-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packId: pack.id,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || "Une erreur est survenue lors de l'ouverture du paiement.");
      }

      if (data.demoMode) {
        setBalance(data.balanceAfter);
        setHistory((prev) => [
          {
            delta: pack.credits,
            balanceAfter: data.balanceAfter,
            reason: `Recharge ${pack.name} (+${pack.credits.toLocaleString("fr-FR")} crédits) - Test`,
            feature: "credit_topup",
            model: null,
            at: new Date().toISOString(),
          },
          ...prev,
        ]);
        setNotification({
          type: "success",
          message: data.message || `+${pack.credits.toLocaleString("fr-FR")} crédits ajoutés avec succès !`,
        });
      } else if (data.url) {
        // ⚠️  `assign()` et non `location.href = …`. Le compilateur React
        //     interdit d'AFFECTER une valeur définie hors du composant ; un
        //     appel de méthode fait la même chose sans enfreindre la règle, et
        //     c'est déjà l'idiome retenu ailleurs dans le produit.
        window.location.assign(data.url);
      }
    } catch (err) {
      // ⚠️  `catch (err: any)` puis `err.message` : on ne sait PAS ce qui a
      //     été levé. Un rejet non-Error rendait `undefined`, et le client
      //     voyait une notification vide.
      setNotification({
        type: "error",
        message:
          err instanceof Error && err.message ? err.message : "Erreur lors de l'ouverture du paiement.",
      });
    } finally {
      setLoadingPackId(null);
    }
  };

  const handleUpgradePlan = async (
    targetPlan: PlanId,
    interval: BillingInterval = "month",
  ) => {
    if (!isManager) {
      setNotification({
        type: "error",
        message: "Seul le Dirigeant de l'entreprise peut modifier le forfait.",
      });
      return;
    }

    setLoadingPlanId(targetPlan);
    setNotification(null);

    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: targetPlan, interval }),
      });

      const data = await response.json();
      if (!response.ok) {
        // Une échéance impayée : la caisse n'ouvre pas de second abonnement, elle
        // dit où régler celui qui existe. Le client n'y est pas envoyé d'office —
        // il a demandé un forfait, pas une facture.
        if (data.error === "echeance_impayee" && typeof data.url === "string" && data.url.startsWith("https://")) {
          setNotification({
            type: "error",
            message: data.message,
            action: { libelle: "Régler l'échéance", href: data.url },
          });
          return;
        }
        throw new Error(data.message || data.error || "Échec de l'ouverture de l'abonnement.");
      }

      if (data.url) {
        window.location.assign(data.url);
      }
    } catch (err) {
      // ⚠️  `catch (err: any)` puis `err.message` : on ne sait PAS ce qui a
      //     été levé. Un rejet non-Error rendait `undefined`, et le client
      //     voyait une notification vide.
      setNotification({
        type: "error",
        message:
          err instanceof Error && err.message ? err.message : "Erreur de paiement Stripe.",
      });
    } finally {
      setLoadingPlanId(null);
    }
  };

  /**
   * Ouvre le portail Stripe : résiliation, moyen de paiement, factures.
   *
   * Le portail est hébergé par Stripe — aucune donnée bancaire ne transite par
   * NØDE OS. On redirige plutôt que d'ouvrir un onglet : `window.open` est
   * bloqué par les navigateurs quand l'appel réseau précède l'ouverture, et un
   * client qui cherche à résilier ne doit pas tomber sur un blocage silencieux.
   */
  const handleOpenPortal = async () => {
    setPortalLoading(true);
    setNotification(null);

    try {
      const response = await fetch("/api/stripe/portal", { method: "POST" });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || data.error || "Portail indisponible.");
      }
      if (data.url) window.location.assign(data.url);
    } catch (err) {
      setNotification({
        type: "error",
        message: err instanceof Error ? err.message : "Portail de facturation indisponible.",
      });
    } finally {
      setPortalLoading(false);
    }
  };

  const usagePercent = Math.min(100, Math.round((balance / (initialData.credits.included || 1)) * 100));
  const renouvellement = initialData.subscription.currentPeriodEnd
    ? new Date(initialData.subscription.currentPeriodEnd).toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;
  const sansForfait = plan === "en_attente" && stripeConfigured;

  const [haloA, haloB] = HALOS_DU_FORFAIT[plan];
  const haloSuivant = suivant ? HALOS_DU_FORFAIT[suivant] : null;

  return (
    <div className="relative isolate mx-auto max-w-4xl space-y-8 pb-20">
      {/* La lumière du fond : des taches floues aux couleurs du forfait, que le
          verre des cartes laisse deviner. Décor seulement. */}
      {/* Les boîtes restent DANS la colonne (aucun défilement horizontal) ; seul
          leur flou en déborde, sans être rogné — un rognage dessinait un bord net. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[900px]">
        <span className={`absolute left-0 top-10 size-80 rounded-full opacity-40 blur-[100px] ${haloA}`} />
        <span className={`absolute right-0 top-64 size-96 rounded-full opacity-35 blur-[100px] ${haloB}`} />
        <span className="absolute left-1/3 top-[34rem] size-72 rounded-full bg-amber-300 opacity-30 blur-[100px]" />
      </div>

      {/* En-tête : un titre, une ligne. */}
      <header className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight text-ink">Abonnement</h1>
        <p className="text-[13px] text-ink-muted">{initialData.tenant.name}</p>
      </header>

      {notification && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          role={notification.type === "error" ? "alert" : "status"}
          className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-[13px] backdrop-blur-xl ${
            notification.type === "success"
              ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-950"
              : notification.type === "error"
              ? "border-red-200/80 bg-red-50/80 text-red-950"
              : "border-blue-200/80 bg-blue-50/80 text-blue-950"
          }`}
        >
          {notification.type === "success" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          ) : notification.type === "error" ? (
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
          ) : (
            <Info className="mt-0.5 size-4 shrink-0 text-blue-600" />
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
            <span>{notification.message}</span>
            {notification.action ? (
              <a
                href={notification.action.href}
                className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
              >
                {notification.action.libelle}
              </a>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            aria-label="Fermer"
            className="shrink-0 rounded-md p-0.5 opacity-60 transition-opacity hover:opacity-100"
          >
            <X className="size-4" />
          </button>
        </motion.div>
      )}

      {/* Sans Stripe, rien n'est achetable : on le dit, en une ligne. Il n'existe
          AUCUN « mode test » côté client — la simulation d'achat a été retirée
          parce qu'elle permettait de se créditer sans payer. */}
      {!stripeConfigured && (
        <p className="flex items-center gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-3 text-[13px] text-amber-950 backdrop-blur-xl">
          <AlertCircle className="size-4 shrink-0 text-amber-600" />
          Paiement indisponible sur cette instance.
        </p>
      )}

      {/* ── Un espace sans forfait : le choisir ici aussi (16/10/2026) ──────── */}
      {plan === "en_attente" && stripeConfigured ? (
        <ChoixDuForfait sieges={sieges} isManager={isManager} titre="Choisissez votre forfait" />
      ) : null}

      {/* ── La carte du forfait ─────────────────────────────────────────────── */}
      {!sansForfait && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className={`relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br ${DEGRADE_DU_FORFAIT[plan]} p-6 text-white shadow-[0_1px_0_0_rgba(255,255,255,0.3)_inset,0_30px_60px_-30px_rgba(16,24,40,0.7)] sm:p-8`}
        >
          {/* Des reflets dans la couleur, pour la profondeur : décor seulement. */}
          <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 -z-10 size-72 rounded-full bg-white/15 blur-3xl" />
          <span aria-hidden="true" className={`pointer-events-none absolute -bottom-32 -left-16 -z-10 size-96 rounded-full opacity-40 mix-blend-soft-light blur-3xl ${haloB}`} />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(120%_80%_at_0%_0%,rgba(255,255,255,0.12),transparent_50%)]" />

          <div className="relative flex flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-4">
              <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/80">Votre forfait</p>
              <div>
                <p className="text-4xl font-bold tracking-tight drop-shadow-sm sm:text-5xl">{initialData.tenant.planLabel}</p>
                {/* Le montant affiché est celui qui est PRÉLEVÉ, pour TOUTE
                    l'équipe. Un tenant à l'année voyait « 29,00 € / siège /
                    mois » alors que sa carte est débitée une fois l'an. */}
                {montantCourantCents !== null && (
                  <p className="mt-2 text-[15px] text-white/90">
                    <span className="font-semibold tabular-nums">{eurosDe(montantCourantCents)}</span> par{" "}
                    {annuel ? "an" : "mois"} {parEntreprise ? "pour l'entreprise" : pourQui}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2 text-[12px]">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${VERRE_SUR_COULEUR}`}>
                  <Users className="size-3.5" />
                  {initialData.seats.active} / {initialData.seats.max} personnes
                </span>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${VERRE_SUR_COULEUR}`}>
                  <CalendarClock className="size-3.5" />
                  {renouvellement ? `Renouvelé le ${renouvellement}` : "Sans engagement"}
                </span>
              </div>
            </div>

            {/* Les crédits qu'il reste ce mois-ci. */}
            <div className={`w-full space-y-2 rounded-3xl p-5 sm:w-64 ${VERRE_SUR_COULEUR}`}>
              <div className="flex items-center justify-between text-[12px] text-white/85">
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="size-3.5" /> Crédits IA
                </span>
                <span className="tabular-nums">{usagePercent} %</span>
              </div>
              <p className="text-3xl font-bold tabular-nums">{balance.toLocaleString("fr-FR")}</p>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/15">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${usagePercent}%` }}
                  transition={{ duration: 0.8, ease: "easeOut" }}
                  className="h-full rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.8)]"
                />
              </div>
              <p className="text-[11px] text-white/80">
                sur {initialData.credits.included.toLocaleString("fr-FR")} compris ce mois-ci
              </p>
            </div>
          </div>

          {/* ── Gérer / résilier ──────────────────────────────────────────────
              Toujours visible pour le Dirigeant, jamais enfoui dans un
              sous-écran : une résiliation doit être aussi accessible que la
              souscription. Le portail est hébergé par Stripe, donc aucune
              donnée bancaire ne passe par NØDE OS. */}
          {stripeConfigured && isManager && (
            <div className="relative mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-white/20 pt-4">
              <button
                type="button"
                onClick={handleOpenPortal}
                disabled={portalLoading}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-white/25 disabled:opacity-60 ${VERRE_SUR_COULEUR}`}
              >
                {portalLoading ? <Loader2 className="size-4 animate-spin" /> : <Settings2 className="size-4" />}
                {portalLoading ? "Ouverture…" : "Gérer l'abonnement"}
              </button>
              <span className="text-[12px] text-white/75">Carte, factures, résiliation</span>
            </div>
          )}
        </motion.section>
      )}

      {/* ── Le forfait du dessus : UNE proposition ──────────────────────────── */}
      {suivant && suivantCents !== null && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.08 }}
          className={`relative overflow-hidden rounded-[2rem] ${VERRE}`}
        >
          {haloSuivant ? (
            <span aria-hidden="true" className={`pointer-events-none absolute -right-24 -top-24 -z-10 size-72 rounded-full opacity-25 blur-3xl ${haloSuivant[0]}`} />
          ) : null}
          <div className="grid gap-6 p-6 sm:grid-cols-[1fr_auto] sm:items-center sm:p-8">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`grid size-11 place-items-center rounded-2xl bg-gradient-to-br ${DEGRADE_DU_FORFAIT[suivant]} text-white shadow-[0_1px_0_0_rgba(255,255,255,0.4)_inset,0_10px_20px_-10px_rgba(16,24,40,0.6)]`}
                >
                  <Sparkles className="size-5" />
                </span>
                <div>
                  <p className="text-[12px] font-medium text-ink-muted">Passez à la vitesse supérieure</p>
                  <h2 className="text-xl font-bold tracking-tight text-ink">{PLANS[suivant].labelFr}</h2>
                </div>
              </div>
              <ul className="grid gap-x-6 gap-y-2 text-[14px] text-ink sm:grid-cols-2">
                {ajoutsDuSuivant.map((a) => (
                  <li key={a} className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2.5} />
                    {a}
                  </li>
                ))}
                <li className="flex items-center gap-2">
                  <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2.5} />
                  {PLANS[suivant].monthlyCredits.toLocaleString("fr-FR")} crédits par mois
                </li>
                <li className="flex items-center gap-2">
                  <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2.5} />
                  Jusqu&apos;à {PLANS[suivant].maxSeats} personnes
                </li>
              </ul>
            </div>

            <div className="space-y-3 sm:w-64">
              {/* Le mensuel reste offert, et sans détour : une remise ne doit pas
                  se payer d'un chemin plus difficile pour qui n'en veut pas. Un
                  abonné à l'année le reste. Le montant annuel est affiché, jamais
                  un « équivalent mensuel » qui masquerait ce qui est prélevé. */}
              {!annuel && !planOf(suivant).mensuelSeulement && (
                <div role="radiogroup" aria-label="Périodicité" className="grid grid-cols-2 rounded-full bg-black/[0.06] p-1 text-[12px] font-medium ring-1 ring-inset ring-black/5">
                  {(["month", "year"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={periodeSuivant === p}
                      onClick={() => setPeriodeSuivant(p)}
                      className={`rounded-full px-2 py-1.5 transition-all ${
                        periodeSuivant === p
                          ? "bg-white text-ink shadow-[0_1px_3px_rgba(16,24,40,0.15)]"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {p === "month" ? "Au mois" : `À l'année −${REMISE_ANNUELLE_POURCENT} %`}
                    </button>
                  ))}
                </div>
              )}
              <div>
                <p className="text-3xl font-bold tabular-nums text-ink">{eurosDe(suivantCents)}</p>
                <p className="text-[12px] text-ink-muted">
                  par {periodeSuivant === "year" ? "an" : "mois"} {pourQui}
                  {periodeSuivant === "year" ? ` · ${MOIS_OFFERTS_ANNUEL} mois offerts` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleUpgradePlan(suivant, periodeSuivant)}
                disabled={!isManager || loadingPlanId !== null}
                className={`flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-br ${DEGRADE_DU_FORFAIT[suivant]} px-4 py-3 text-[14px] font-semibold text-white shadow-[0_1px_0_0_rgba(255,255,255,0.35)_inset,0_12px_24px_-12px_rgba(16,24,40,0.6)] transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60`}
              >
                {loadingPlanId === suivant ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <>
                    Passer à {PLANS[suivant].labelFr}
                    <ArrowRight className="size-4" />
                  </>
                )}
              </button>
              <p className="text-center text-[11px] text-ink-faint">
                {!isManager
                  ? "Seul le Dirigeant peut changer de forfait."
                  : initialData.subscription.active
                  ? "Vous ne payez que la différence, au prorata."
                  : "Sans engagement, résiliable à tout moment."}
              </p>
            </div>
          </div>
        </motion.section>
      )}

      {/* ── Passer à l'année ──────────────────────────────────────────────────
          Réservé au Dirigeant : c'est un engagement financier. Stripe porte au
          crédit les jours du mois déjà payés et facture l'année du solde — le
          client ne paie donc pas deux fois la période en cours. */}
      {peutPasserAnnuel && isManager && (
        <section className="flex flex-col gap-4 rounded-[1.75rem] border border-white/70 bg-gradient-to-br from-emerald-400/25 to-teal-400/20 p-5 shadow-[0_1px_0_0_rgba(255,255,255,0.8)_inset,0_20px_40px_-24px_rgba(5,150,105,0.45)] backdrop-blur-2xl backdrop-saturate-150 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-[15px] font-semibold text-emerald-950">
              {`${MOIS_OFFERTS_ANNUEL} mois offerts en passant à l'année`}
            </p>
            <p className="text-[12px] text-emerald-900/80">
              {eurosDe(annuelPourMesSiegesCents)} par an {pourQui}, soit{" "}
              {eurosDe(economieAnnuelleCents(plan, sieges))} économisés. Les jours déjà réglés vous sont rendus.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleUpgradePlan(initialData.tenant.plan, "year")}
            disabled={loadingPlanId !== null}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_1px_0_0_rgba(255,255,255,0.35)_inset,0_10px_20px_-10px_rgba(5,150,105,0.7)] transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
          >
            {loadingPlanId === initialData.tenant.plan ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                Passer à l&apos;année
                <ArrowRight className="size-4" />
              </>
            )}
          </button>
        </section>
      )}

      {/* ── Recharges : un chiffre par tuile ──────────────────────────────────
          Tarif de base : 1 000 crédits = 10 €. Pas de mention « HT » : NØDE OS
          est en franchise en base de TVA (art. 293 B du CGI), donc le prix
          affiché EST le prix payé. Rien à recharger pour un espace sans forfait. */}
      {!sansForfait && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold tracking-tight text-ink">Plus de crédits IA</h2>
            <p className="text-[12px] text-ink-muted">Ils n&apos;expirent jamais.</p>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Object.values(CREDIT_PACKS).map((pack) => (
              <motion.button
                key={pack.id}
                type="button"
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.15 }}
                onClick={() => handleBuyPack(pack)}
                disabled={loadingPackId !== null || !stripeConfigured}
                aria-label={`Acheter ${pack.credits.toLocaleString("fr-FR")} crédits pour ${pack.priceEur} €`}
                className={`group relative flex flex-col items-start gap-3 rounded-3xl p-4 text-left transition-shadow disabled:cursor-not-allowed disabled:opacity-60 ${VERRE} ${
                  pack.popular ? "ring-2 ring-[var(--color-accent)]/60" : "hover:shadow-[0_1px_0_0_rgba(255,255,255,0.9)_inset,0_28px_48px_-24px_rgba(16,24,40,0.35)]"
                }`}
              >
                {pack.savingsPercent ? (
                  <span className="absolute right-3 top-3 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-500/20">
                    −{Math.round(pack.savingsPercent)} %
                  </span>
                ) : null}
                <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white shadow-[0_1px_0_0_rgba(255,255,255,0.4)_inset,0_8px_16px_-8px_rgba(234,88,12,0.7)]">
                  <Zap className="size-4" />
                </span>
                <span>
                  <span className="block text-xl font-bold tabular-nums text-ink">
                    {pack.credits.toLocaleString("fr-FR")}
                  </span>
                  <span className="block text-[12px] text-ink-muted">crédits</span>
                </span>
                <span className="flex w-full items-center justify-between border-t border-black/5 pt-3 text-[14px] font-semibold text-ink">
                  {loadingPackId === pack.id ? (
                    <Loader2 className="size-4 animate-spin text-accent" />
                  ) : (
                    <>
                      {pack.priceEur} €
                      <ArrowRight className="size-4 text-ink-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                    </>
                  )}
                </span>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {/* ── L'historique, replié ──────────────────────────────────────────── */}
      {history.length > 0 && (
        <section className={`rounded-3xl px-5 py-4 ${VERRE}`}>
          <Repli titre="Historique des crédits">
            <ul className="divide-y divide-black/5">
              {history.map((tx, idx) => (
                <li key={idx} className="flex items-center justify-between gap-4 py-2.5 text-[13px]">
                  <div className="min-w-0">
                    <p className="truncate text-ink">
                      {/* Le motif, dit en français : la base porte « agent_crm_generate_plan ». */}
                      {tx.travail ? libelleDuTravail(tx.reason) : libelleDuMotif(tx.reason)}
                      {niveauLisible(tx.model) && (
                        <span className="ml-2 text-[11px] text-ink-faint">({niveauLisible(tx.model)})</span>
                      )}
                    </p>
                    {/* Un travail de l'agent : ses étapes, une ligne pour toutes. */}
                    {tx.travail ? (
                      <p className="text-[11px] text-ink-muted">{phraseDesEtapes(tx.travail)}</p>
                    ) : null}
                    <p className="text-[11px] text-ink-faint">
                      {new Date(tx.at).toLocaleDateString("fr-FR", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${tx.delta > 0 ? "text-emerald-600" : "text-ink"}`}
                  >
                    {tx.delta > 0 ? `+${tx.delta.toLocaleString("fr-FR")}` : tx.delta.toLocaleString("fr-FR")}
                  </span>
                </li>
              ))}
            </ul>
          </Repli>
        </section>
      )}

      {/* Mention obligatoire : l'éditeur est en franchise en base de TVA.
          Affichée ici ET portée sur les factures Stripe — le client doit
          comprendre pourquoi aucune taxe n'apparaît, d'autant qu'il ne pourra
          rien déduire s'il est lui-même assujetti. */}
      <footer className="flex flex-col items-center gap-1 text-center text-[11px] text-ink-faint">
        {stripeConfigured && (
          <span className="inline-flex items-center gap-1.5">
            <Lock className="size-3" /> Paiement sécurisé par Stripe
          </span>
        )}
        <span>{MENTION_FRANCHISE_TVA}</span>
      </footer>
    </div>
  );
}
