"use client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, Building2, Coins, CreditCard, Cpu, LifeBuoy, Users } from "lucide-react";
import type { AdminOverview } from "@/lib/admin/overview";
import type { Audience } from "@/lib/admin/audience";
import type { SeriesExploitation } from "@/lib/admin/series";
import type { StatsLogiciels } from "@/lib/admin/logiciels";
import { dateCourte, euros, nombre, pluriel } from "@/lib/admin/format";
import { libelleJour } from "@/lib/admin/jours";
import {
  BoutonActualiser,
  Carte,
  Chiffre,
  EnChargement,
  EnTetePage,
  Erreur,
  useLectureAdmin,
} from "@/components/admin/briques";
import { GraphiqueBarres } from "@/components/admin/graphiques";
import { RechargesVenduesCarte } from "@/components/admin/recharges-vendues";
import { BandeauEnDirect, CarteAbonnements, CartesTempsPasse } from "@/components/admin/en-direct";

/**
 * La vue d'ensemble : ce qui mérite un coup d'œil chaque matin, et rien de
 * plus. Chaque bloc renvoie à la page qui le détaille.
 *
 * ⚠️  Les chiffres gardent leur NATURE : le revenu est théorique (le tarif des
 *     abonnements en cours, aucun règlement constaté — un forfait accordé n'y
 *     compte pas), le coût IA est mesuré au jeton, et les recharges vendues
 *     sont mesurées sur les paiements aboutis.
 */

interface Ticket {
  statut: "ouvert" | "en_cours" | "resolu";
}

export function VueEnsemble() {
  const overview = useLectureAdmin<AdminOverview>("/api/admin/overview");
  const audience = useLectureAdmin<Audience>("/api/admin/audience?jours=30");
  const series = useLectureAdmin<SeriesExploitation>("/api/admin/series?jours=30");
  const support = useLectureAdmin<{ tickets: Ticket[] }>("/api/admin/support");
  // Pour les abonnés NØDE CAD, comptés à part de NØDE OS.
  const logiciels = useLectureAdmin<StatsLogiciels>("/api/admin/logiciels?jours=30");

  const enCours = overview.chargement || audience.chargement || series.chargement;
  const actualiser = () => {
    void overview.recharger();
    void audience.recharger();
    void series.recharger();
    void support.recharger();
    void logiciels.recharger();
  };

  if (overview.erreur || !overview.data) {
    return (
      <>
        <EnTetePage titre="Vue d'ensemble" description="Ce qui mérite un coup d'œil chaque matin. Chaque bloc renvoie à sa page.">
          <BoutonActualiser enCours={enCours} onClick={actualiser} />
        </EnTetePage>
        {overview.erreur ? <Erreur message={overview.erreur} onReessayer={actualiser} /> : <EnChargement />}
      </>
    );
  }

  const { entreprises, utilisateurs, revenus, recharges, couts, sante } = overview.data;
  const impayees = entreprises.liste.filter((e) => e.impayeDepuis).length;
  const inachevees = entreprises.liste.filter((e) => e.activeeLe === null).length;
  const ticketsOuverts = support.data?.tickets.filter((t) => t.statut !== "resolu").length ?? null;

  const dernier = <T,>(liste: readonly T[] | undefined): T | undefined =>
    liste && liste.length > 0 ? liste[liste.length - 1] : undefined;
  const visitesAujourdhui = dernier(audience.data?.parJour)?.visites ?? null;
  const inscriptionsAujourdhui = dernier(series.data?.inscriptions)?.valeur ?? null;
  const coutAujourdhui = dernier(series.data?.coutIa)?.valeur ?? null;

  const barres = (
    points: readonly { jour: string; valeur: number; secondaire?: number }[] | undefined,
    aujourdhui: string | undefined,
  ) =>
    (points ?? []).map((p) => ({
      cle: p.jour,
      libelle: libelleJour(p.jour),
      valeur: p.valeur,
      secondaire: p.secondaire,
      partiel: p.jour === aujourdhui,
    }));

  return (
    <>
      <EnTetePage
        titre="Vue d'ensemble"
        description={`Arrêté au ${dateCourte(overview.data.generatedAt)}. Chaque bloc renvoie à sa page.`}
      >
        <BoutonActualiser enCours={enCours} onClick={actualiser} />
      </EnTetePage>

      {/* ── En ce moment, relu toutes les quinze secondes ─────────────────── */}
      <BandeauEnDirect />

      {/* ── Aujourd'hui ────────────────────────────────────────────────────── */}
      <div className="animate-rise grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tuile
          libelle="Visites aujourd'hui"
          valeur={visitesAujourdhui === null ? "…" : nombre(visitesAujourdhui)}
          detail={
            audience.data?.visiteurs
              ? `${pluriel(audience.data.visiteurs.visiteurs, "visiteur différent", "visiteurs différents")} sur 30 jours`
              : "pages publiques, jour en cours"
          }
          href="/admin/audience"
        />
        <Tuile
          libelle="Inscriptions aujourd'hui"
          valeur={inscriptionsAujourdhui === null ? "…" : nombre(inscriptionsAujourdhui)}
          detail={`${pluriel(entreprises.nouvellesCeMois, "nouvelle entreprise", "nouvelles entreprises")} ce mois-ci`}
          href="/admin/entreprises"
        />
        <Tuile
          libelle="Demandes de support"
          valeur={ticketsOuverts === null ? "…" : nombre(ticketsOuverts)}
          detail="en attente ou en cours"
          href="/admin/support"
          ton={ticketsOuverts ? "warn" : undefined}
        />
        <Tuile
          libelle="Coût IA aujourd'hui"
          valeur={coutAujourdhui === null ? "…" : euros(coutAujourdhui)}
          detail="mesuré au jeton"
          href="/admin/usage"
        />
      </div>

      {/* ── Le parc, en quatre chiffres ─────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Carte titre="Entreprises" icone={<Building2 className="size-4" />} action={<Lien href="/admin/entreprises" />}>
          <Chiffre valeur={nombre(entreprises.total)} libelle={`dont ${entreprises.actives} opérationnelles`} />
        </Carte>
        <Carte titre="Utilisateurs" icone={<Users className="size-4" />} action={<Lien href="/admin/entreprises" />}>
          <Chiffre
            valeur={nombre(utilisateurs.dirigeants + utilisateurs.employes)}
            libelle={`${pluriel(utilisateurs.dirigeants, "dirigeant")}, ${pluriel(utilisateurs.employes, "employé")}`}
          />
        </Carte>
        <Carte titre="Revenu mensuel" icone={<CreditCard className="size-4" />} nature="théorique" action={<Lien href="/admin/revenus" />}>
          <Chiffre valeur={euros(revenus.mrrCents / 100)} libelle={pluriel(revenus.clientsPayants, "client payant", "clients payants")} />
        </Carte>
        <Carte titre="Coût IA (30 j)" icone={<Cpu className="size-4" />} nature="mesuré" action={<Lien href="/admin/usage" />}>
          <Chiffre valeur={euros(couts.trenteJoursEuros)} libelle={`${pluriel(couts.appels, "appel")} au total`} accent />
        </Carte>
      </div>

      {/* ── Le temps passé dans le logiciel, et les abonnements ────────────── */}
      <CartesTempsPasse series={series.data} />
      <CarteAbonnements overview={overview.data} cad={logiciels.data?.cad ?? null} />

      {/* ── Ce qui a été vendu, hors abonnement ─────────────────────────────── */}
      <RechargesVenduesCarte
        recharges={recharges}
        icone={<Coins className="size-4" />}
        action={<Lien href="/admin/revenus" />}
        resume
      />

      {/* ── Les deux courbes qu'on regarde tous les jours ───────────────────── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Carte titre="Visites, 30 derniers jours" action={<Lien href="/admin/audience" />}>
          {audience.erreur ? (
            <p className="text-[13px] text-ink-faint">{audience.erreur}</p>
          ) : !audience.data ? (
            <EnChargement texte="Chargement…" />
          ) : audience.data.vide ? (
            <p className="text-[13px] text-ink-faint">Aucune visite comptée pour l&apos;instant.</p>
          ) : (
            <GraphiqueBarres
              points={barres(
                audience.data.parJour.map((p) => ({ jour: p.jour, valeur: p.visites, secondaire: p.vues })),
                audience.data.aujourdhui,
              )}
              libelleValeur="visites"
              libelleSecondaire="pages vues"
              hauteur={120}
            />
          )}
        </Carte>
        <Carte titre="Inscriptions, 30 derniers jours" action={<Lien href="/admin/entreprises" />}>
          {series.erreur ? (
            <p className="text-[13px] text-ink-faint">{series.erreur}</p>
          ) : !series.data ? (
            <EnChargement texte="Chargement…" />
          ) : (
            <GraphiqueBarres
              points={barres(series.data.inscriptions, series.data.aujourdhui)}
              libelleValeur="inscriptions"
              hauteur={120}
            />
          )}
        </Carte>
      </div>

      {/* ── Ce qui demande une intervention ─────────────────────────────────── */}
      <Carte titre="Points de vigilance" icone={<AlertTriangle className="size-4" />}>
        <ul className="divide-y divide-line text-sm">
          <Vigilance
            libelle="Demandes de support en attente ou en cours"
            valeur={ticketsOuverts === null ? "…" : nombre(ticketsOuverts)}
            alerte={Boolean(ticketsOuverts)}
            href="/admin/support"
            icone={<LifeBuoy className="size-3.5" />}
          />
          <Vigilance
            libelle="Entreprises en impayé"
            valeur={nombre(impayees)}
            alerte={impayees > 0}
            href="/admin/revenus"
          />
          <Vigilance
            libelle="Provisionnements inachevés"
            valeur={nombre(inachevees)}
            alerte={inachevees > 0}
            href="/admin/entreprises"
          />
          <Vigilance
            libelle="Opérations de synchronisation abandonnées — intervention requise"
            valeur={nombre(sante.fileEnEchec)}
            alerte={sante.fileEnEchec > 0}
          />
          <Vigilance libelle="Opérations de synchronisation en attente" valeur={nombre(sante.fileEnAttente)} />
          <Vigilance
            libelle="Entreprises sans base dédiée (non cloisonnées)"
            valeur={nombre(sante.sansCloisonnement)}
            alerte={sante.sansCloisonnement > 0}
          />
          <Vigilance libelle="Dernière inscription" valeur={dateCourte(sante.derniereInscription)} />
        </ul>
      </Carte>
    </>
  );
}

function Tuile({
  libelle,
  valeur,
  detail,
  href,
  ton,
}: {
  libelle: string;
  valeur: string;
  detail: string;
  href: string;
  ton?: "warn";
}) {
  return (
    <Link
      href={href}
      className="group rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-surface-2"
    >
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{libelle}</p>
      <p className={`mt-2 text-lg font-semibold tabular-nums sm:text-2xl ${ton === "warn" ? "text-[var(--color-warn)]" : "text-ink"}`}>
        {valeur}
      </p>
      <p className="mt-1 text-xs text-ink-muted">{detail}</p>
    </Link>
  );
}

function Lien({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 text-[12px] font-medium text-ink-muted transition-colors hover:text-accent-strong"
    >
      Détail
      <ArrowRight className="size-3.5" />
    </Link>
  );
}

function Vigilance({
  libelle,
  valeur,
  alerte = false,
  href,
  icone,
}: {
  libelle: string;
  valeur: string;
  alerte?: boolean;
  href?: string;
  icone?: React.ReactNode;
}) {
  const contenu = (
    <>
      <span className="flex items-center gap-2 text-ink-muted">
        {icone}
        {libelle}
      </span>
      <span className={`font-semibold tabular-nums ${alerte ? "text-[var(--color-danger)]" : "text-ink"}`}>{valeur}</span>
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="flex items-center justify-between gap-3 py-2 transition-colors hover:text-ink">
          {contenu}
        </Link>
      ) : (
        <div className="flex items-center justify-between gap-3 py-2">{contenu}</div>
      )}
    </li>
  );
}
