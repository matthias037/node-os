"use client";

import { useEffect } from "react";
import { Clock, CreditCard, Users } from "lucide-react";
import type { AdminOverview } from "@/lib/admin/overview";
import type { EnDirect } from "@/lib/admin/presence";
import { dureeEnHeures } from "@/lib/admin/presence";
import type { SeriesExploitation } from "@/lib/admin/series";
import type { StatsLogiciels } from "@/lib/admin/logiciels";
import { nombre, pluriel } from "@/lib/admin/format";
import { libelleJour } from "@/lib/admin/jours";
import { Carte, Chiffre, EnChargement, useLectureAdmin } from "@/components/admin/briques";
import { GraphiqueBarres } from "@/components/admin/graphiques";

/**
 * Trois blocs demandés le 29/10/2026 : « le nombre de visiteurs, d'utilisateurs
 * en direct, d'heures passées, d'abonnements » — puis « il faut bien faire la
 * distinction de NØDE OS et NØDE CAD ». Chaque chiffre dit de quel logiciel il
 * parle, et rien ne les additionne.
 *
 * ⚠️  Des TOTAUX, jamais des personnes (choix de l'éditeur) : on dit combien de
 *     gens sont en ligne et combien de temps ils ont passé, pas qui. Voir
 *     `lib/admin/presence.ts`.
 */

const RELECTURE_MS = 15_000;

function heure(ms: number): string {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }).format(
    new Date(ms),
  );
}

/** Ce qui se passe en ce moment, relu toutes les quinze secondes. */
export function BandeauEnDirect() {
  const direct = useLectureAdmin<EnDirect>("/api/admin/en-direct");
  const { recharger } = direct;

  useEffect(() => {
    const minuteur = window.setInterval(() => void recharger(), RELECTURE_MS);
    return () => window.clearInterval(minuteur);
  }, [recharger]);

  const note = direct.erreur
    ? direct.erreur
    : direct.data
      ? `Relu toutes les 15 s · compté en mémoire depuis le ${heure(direct.data.depuis)}`
      : "Lecture…";
  return <BandeauEnDirectVue d={direct.data} note={note} />;
}

/** Le bandeau sans sa lecture : la planche `/admin/design` le montre sur des chiffres fictifs. */
export function BandeauEnDirectVue({ d, note }: { d: EnDirect | null; note: string }) {
  const valeur = (v: number | undefined) => (v === undefined ? "…" : nombre(v));

  return (
    <section className="animate-rise rounded-2xl border border-line bg-surface p-4" aria-live="polite">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <span className="relative flex size-2.5" aria-hidden>
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--color-ok)] opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2.5 rounded-full bg-[var(--color-ok)]" />
          </span>
          En direct
        </h2>
        <p className="text-[11px] text-ink-faint">{note}</p>
      </header>
      {/* Trois mondes qui ne se mélangent pas : le logiciel de gestion, le
          logiciel de CAO, et les visiteurs du site. */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Groupe titre="NØDE OS" note="onglet ouvert et utilisé ces 2 dernières minutes">
          <Chiffre valeur={valeur(d?.personnes)} libelle="personnes en ligne" accent />
          <Chiffre valeur={valeur(d?.entreprises)} libelle="entreprises" />
        </Groupe>
        <Groupe titre="NØDE CAD" note="seuls les appels à NØDE IA se voient : dessiner sans l'IA ne laisse aucune trace">
          <Chiffre valeur={valeur(d?.comptesCad5min)} libelle="comptes actifs ces 5 dernières minutes" accent />
        </Groupe>
        <Groupe titre="Site node-os.fr" note="visiteurs, sans compte">
          <Chiffre valeur={valeur(d?.pagesSite5min)} libelle="pages lues en 5 min" />
          <Chiffre valeur={valeur(d?.visitesSite60min)} libelle="visites commencées dans l'heure" />
        </Groupe>
      </div>
    </section>
  );
}

function Groupe({ titre, note, children }: { titre: string; note: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{titre}</p>
      <div className="mt-2 grid grid-cols-2 gap-3">{children}</div>
      <p className="mt-2 text-[11px] text-ink-faint">{note}</p>
    </div>
  );
}

/** Temps passé et personnes actives, aujourd'hui et sur sept jours. */
export function CartesTempsPasse({ series }: { series: SeriesExploitation | null }) {
  if (!series) {
    return (
      <Carte titre="Temps passé dans NØDE OS" icone={<Clock className="size-4" />}>
        <EnChargement texte="Chargement…" />
      </Carte>
    );
  }
  if (!series.tempsDisponible) {
    return (
      <Carte titre="Temps passé dans NØDE OS" icone={<Clock className="size-4" />}>
        <p className="text-[13px] text-ink-faint">
          Le comptage commence une fois la migration 101 passée sur le serveur.
        </p>
      </Carte>
    );
  }

  const points = series.temps;
  const aujourdhui = points.find((p) => p.jour === series.aujourdhui);
  const semaine = points.slice(-7);
  const minutesSemaine = semaine.reduce((s, p) => s + p.valeur, 0);
  const minutesFenetre = points.reduce((s, p) => s + p.valeur, 0);
  const personnesMaxSemaine = Math.max(0, ...semaine.map((p) => p.secondaire ?? 0));
  const premierJour = points.find((p) => p.valeur > 0)?.jour ?? null;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Carte titre="Temps passé dans NØDE OS" icone={<Clock className="size-4" />} nature="mesuré">
        <div className="grid grid-cols-2 gap-3">
          <Chiffre valeur={dureeEnHeures(aujourdhui?.valeur ?? 0)} libelle="aujourd'hui" accent />
          <Chiffre valeur={dureeEnHeures(minutesSemaine)} libelle="sur 7 jours" />
        </div>
        <p className="mt-3 text-[11px] text-ink-faint">
          {`Minutes où un onglet était ouvert, visible, et utilisé. ${dureeEnHeures(minutesFenetre)} sur ${series.jours} jours. NØDE CAD n'est pas compté ici : l'application de bureau ne donne pas son temps d'utilisation.`}
        </p>
      </Carte>
      <Carte titre="Personnes actives dans NØDE OS" icone={<Users className="size-4" />} nature="au moins">
        <div className="grid grid-cols-2 gap-3">
          <Chiffre valeur={nombre(aujourdhui?.secondaire ?? 0)} libelle="aujourd'hui" />
          <Chiffre valeur={nombre(personnesMaxSemaine)} libelle="le meilleur jour de la semaine" />
        </div>
        <p className="mt-3 text-[11px] text-ink-faint">
          Personnes distinctes par jour, sans nom. Un redémarrage du serveur peut en faire oublier.
        </p>
      </Carte>
      <Carte titre="NØDE OS : heures par jour" nature="mesuré">
        <GraphiqueBarres
          points={points.map((p) => ({
            cle: p.jour,
            libelle: libelleJour(p.jour),
            valeur: Math.round((p.valeur / 60) * 10) / 10,
            secondaire: p.secondaire,
            partiel: p.jour === series.aujourdhui,
          }))}
          format={(v) => `${nombre(v)} h`}
          libelleValeur="passées"
          libelleSecondaire="personnes"
          hauteur={90}
        />
        {premierJour === null ? (
          <p className="mt-2 text-[11px] text-ink-faint">Rien de compté pour l&apos;instant.</p>
        ) : null}
      </Carte>
    </div>
  );
}

/** Les entreprises qui passent le plus de temps dans le logiciel. */
export function TempsParEntreprise({ series }: { series: SeriesExploitation }) {
  if (!series.tempsDisponible) return null;
  return (
    <Carte titre={`Temps passé dans NØDE OS, par entreprise (${series.jours} jours)`} icone={<Clock className="size-4" />} nature="mesuré">
      {series.tempsParEntreprise.length === 0 ? (
        <p className="text-[13px] text-ink-faint">Rien de compté sur cette période.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-ink-faint">
                <th className="py-2 font-medium">Entreprise</th>
                <th className="py-2 text-right font-medium">Temps passé</th>
                <th className="py-2 text-right font-medium">Jours actifs</th>
                <th className="py-2 text-right font-medium">Personnes, au plus un jour</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {series.tempsParEntreprise.map((e) => (
                <tr key={e.entreprise}>
                  <td className="py-2 text-ink">{e.entreprise}</td>
                  <td className="py-2 text-right tabular-nums text-ink">{dureeEnHeures(e.minutes)}</td>
                  <td className="py-2 text-right tabular-nums text-ink-muted">{nombre(e.joursActifs)}</td>
                  <td className="py-2 text-right tabular-nums text-ink-muted">{nombre(e.personnesMax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Carte>
  );
}

/**
 * Les abonnements, en deux colonnes qui ne s'additionnent pas : NØDE OS (des
 * ENTREPRISES abonnées à un forfait, chez Stripe) et NØDE CAD (des COMPTES
 * abonnés à NØDE IA, 29 € HT par mois). Ni les mêmes clients, ni le même prix.
 *
 * `cad` vient de `/api/admin/logiciels` : `null` tant qu'il n'est pas lu.
 */
export function CarteAbonnements({ overview, cad }: { overview: AdminOverview; cad: StatsLogiciels["cad"] | null }) {
  const { entreprises, revenus } = overview;
  const payantes = entreprises.liste.filter((e) => e.payante);
  const parForfait = new Map<string, number>();
  for (const e of payantes) parForfait.set(e.planLabel, (parForfait.get(e.planLabel) ?? 0) + 1);
  const impayes = entreprises.liste.filter((e) => e.impayeDepuis).length;
  const gratuites = entreprises.liste.filter((e) => e.plan === "freemium").length;
  const mensuels = revenus.clientsPayants - revenus.clientsAnnuels;
  const impayesCad = cad ? cad.liste.filter((c) => c.statut === "impaye").length : null;

  return (
    <Carte titre="Abonnements" icone={<CreditCard className="size-4" />} nature="mesuré">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">NØDE OS · entreprises</p>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Chiffre
              valeur={nombre(revenus.abonnementsStripe)}
              libelle="abonnements payants en cours"
              accent={revenus.abonnementsStripe > 0}
            />
            <Chiffre valeur={`${nombre(mensuels)} / ${nombre(revenus.clientsAnnuels)}`} libelle="au mois / à l'année" />
            <Chiffre valeur={nombre(impayes)} libelle="en impayé" ton={impayes > 0 ? "danger" : undefined} />
            <Chiffre valeur={nombre(revenus.forfaitsDemandesNonPayes)} libelle="forfaits demandés, jamais réglés" />
          </div>
          <ul className="mt-3 flex flex-wrap gap-2 text-[12px]">
            {[...parForfait.entries()].map(([forfait, n]) => (
              <li key={forfait} className="rounded-full border border-line bg-surface px-2.5 py-1 text-ink">
                {forfait} : {nombre(n)}
              </li>
            ))}
            <li className="rounded-full border border-line px-2.5 py-1 text-ink-muted">
              {pluriel(revenus.accordes.entreprises, "forfait accordé", "forfaits accordés")} (non payés)
            </li>
            <li className="rounded-full border border-line px-2.5 py-1 text-ink-muted">
              {pluriel(gratuites, "entreprise gratuite", "entreprises gratuites")}
            </li>
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">NØDE CAD · comptes NØDE IA</p>
          {!cad ? (
            <p className="mt-2 text-[13px] text-ink-faint">Lecture…</p>
          ) : (
            <>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <Chiffre valeur={nombre(cad.abonnes)} libelle="abonnés NØDE IA" accent={cad.abonnes > 0} />
                <Chiffre valeur={nombre(cad.essais)} libelle="essais en cours" />
                <Chiffre
                  valeur={nombre(impayesCad ?? 0)}
                  libelle="en impayé"
                  ton={impayesCad ? "danger" : undefined}
                />
                <Chiffre valeur={nombre(cad.essaisDemandes)} libelle="essais demandés, à accorder" ton={cad.essaisDemandes > 0 ? "warn" : undefined} />
              </div>
              <ul className="mt-3 flex flex-wrap gap-2 text-[12px]">
                <li className="rounded-full border border-line px-2.5 py-1 text-ink-muted">
                  {pluriel(cad.comptes, "compte", "comptes")} au total
                </li>
                <li className="rounded-full border border-line px-2.5 py-1 text-ink-muted">
                  {pluriel(cad.telechargements, "téléchargement")}
                </li>
              </ul>
            </>
          )}
        </div>
      </div>
    </Carte>
  );
}
