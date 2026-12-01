"use client";

import { useState } from "react";
import { AlertTriangle, Coins, CreditCard } from "lucide-react";
import type { AdminOverview } from "@/lib/admin/overview";
import type { SeriesExploitation } from "@/lib/admin/series";
import { dateCourte, euros, nombre, pluriel } from "@/lib/admin/format";
import { libelleJour } from "@/lib/admin/jours";
import {
  BoutonActualiser,
  Carte,
  Chiffre,
  ChoixFenetre,
  EnChargement,
  EnTetePage,
  Erreur,
  useLectureAdmin,
  type Fenetre,
} from "@/components/admin/briques";
import { GraphiqueLigne } from "@/components/admin/graphiques";
import { MouvementsMrrPanneau } from "@/components/admin/mouvements-mrr";
import { RechargesVenduesCarte } from "@/components/admin/recharges-vendues";

/**
 * Les revenus.
 *
 * ⚠️  LE REVENU DES ABONNEMENTS EST THÉORIQUE, et l'écran le dit à chaque
 *     bloc : le tarif du forfait de chaque entreprise ABONNÉE, sans qu'aucun
 *     règlement n'ait été constaté. L'encaissé réel est chez Stripe. La courbe
 *     vient de l'instantané quotidien, figé au jour le jour depuis le
 *     01/09/2026 — rien avant n'est reconstituable.
 *
 * ⚠️  LES RECHARGES VENDUES, ELLES, SONT MESURÉES (12/10/2026) : chaque montant
 *     est lu sur un paiement abouti. Elles ont leur carte à elles et ne
 *     s'ajoutent pas au revenu mensuel — une vente d'un jour n'est pas un
 *     abonnement. Avant cette date la page n'en montrait rien.
 *
 * ⚠️  Un forfait ACCORDÉ par l'exploitant n'est pas un revenu : il est dit à
 *     part, sous les cartes. Jusqu'au 04/10/2026 il était compté — la page
 *     annonçait plus de 600 € par mois sans un seul abonnement.
 */
export function RevenusPanneau() {
  const [jours, setJours] = useState<Fenetre>(90);
  const overview = useLectureAdmin<AdminOverview>("/api/admin/overview");
  const series = useLectureAdmin<SeriesExploitation>(`/api/admin/series?jours=${jours}`);

  const entete = (
    <EnTetePage titre="Revenus" description="Le revenu récurrent théorique, sa courbe jour par jour, sa dynamique, et les impayés à relancer.">
      <BoutonActualiser
        enCours={overview.chargement || series.chargement}
        onClick={() => {
          void overview.recharger();
          void series.recharger();
        }}
      />
    </EnTetePage>
  );

  if (overview.erreur) {
    return (
      <>
        {entete}
        <Erreur message={overview.erreur} onReessayer={() => void overview.recharger()} />
      </>
    );
  }
  if (!overview.data) {
    return (
      <>
        {entete}
        <EnChargement />
      </>
    );
  }

  const { revenus, entreprises, recharges } = overview.data;
  const impayees = entreprises.liste.filter((e) => e.impayeDepuis);
  const revenu = series.data?.revenu ?? [];
  const premier = revenu[0];
  const dernierPoint = revenu[revenu.length - 1];

  return (
    <>
      {entete}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Carte titre="Revenu mensuel" icone={<CreditCard className="size-4" />} nature="théorique">
          <Chiffre valeur={euros(revenus.mrrCents / 100)} libelle="des abonnements en cours, par mois" />
        </Carte>
        <Carte titre="Revenu annuel" nature="théorique">
          <Chiffre valeur={euros((revenus.mrrCents * 12) / 100)} libelle="le mensuel × 12" />
        </Carte>
        <Carte titre="Clients payants">
          <Chiffre
            valeur={nombre(revenus.clientsPayants)}
            libelle={
              revenus.clientsAnnuels > 0
                ? `${pluriel(revenus.abonnementsStripe, "abonnement Stripe", "abonnements Stripe")}, dont ${nombre(revenus.clientsAnnuels)} à l'année`
                : pluriel(revenus.abonnementsStripe, "abonnement Stripe enregistré", "abonnements Stripe enregistrés")
            }
          />
        </Carte>
        <Carte titre="À relancer">
          <Chiffre
            valeur={nombre(impayees.length + revenus.forfaitsDemandesNonPayes)}
            libelle={`${pluriel(impayees.length, "impayé")}, ${pluriel(revenus.forfaitsDemandesNonPayes, "forfait demandé jamais réglé", "forfaits demandés jamais réglés")}`}
            ton={impayees.length + revenus.forfaitsDemandesNonPayes > 0 ? "warn" : undefined}
          />
        </Carte>
      </div>

      {revenus.accordes.entreprises > 0 || revenus.surDevis > 0 ? (
        <p className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-xs text-ink-muted">
          {revenus.accordes.entreprises > 0 ? (
            <>
              <strong className="font-medium text-ink">
                {pluriel(revenus.accordes.entreprises, "forfait payant accordé", "forfaits payants accordés")} sans abonnement
              </strong>{" "}
              — {euros(revenus.accordes.valeurCents / 100)} par mois au tarif public, que personne ne règle : ils ne
              comptent pas dans le revenu.
            </>
          ) : null}
          {revenus.surDevis > 0 ? (
            <>
              {revenus.accordes.entreprises > 0 ? " " : ""}
              {pluriel(revenus.surDevis, "entreprise")} sur un forfait sans prix public : non chiffrée
              {revenus.surDevis > 1 ? "s" : ""} ici.
            </>
          ) : null}
        </p>
      ) : null}

      <RechargesVenduesCarte recharges={recharges} icone={<Coins className="size-4" />} />

      <Carte
        titre="Revenu mensuel récurrent, jour par jour"
        nature="théorique"
        action={<ChoixFenetre valeur={jours} onChange={setJours} choix={[30, 90, 365]} />}
      >
        {series.erreur ? (
          <p className="text-[13px] text-ink-faint">{series.erreur}</p>
        ) : !series.data ? (
          <EnChargement texte="Chargement…" />
        ) : revenu.length === 0 ? (
          <p className="text-[13px] text-ink-muted">
            Aucune photo du parc sur cette période. L&apos;instantané quotidien a commencé le 1er septembre 2026 ;
            il tourne toutes les six heures.
          </p>
        ) : (
          <>
            <GraphiqueLigne
              points={revenu.map((p) => ({
                cle: p.jour,
                libelle: libelleJour(p.jour, jours >= 365),
                valeur: p.mrrCents / 100,
              }))}
              format={(v) => euros(v)}
              libelleValeur="par mois"
              hauteur={180}
            />
            {premier && dernierPoint ? (
              <p className="mt-3 text-[12px] text-ink-muted">
                Du {libelleJour(premier.jour, true)} au {libelleJour(dernierPoint.jour, true)} :{" "}
                {euros(premier.mrrCents / 100)} → {euros(dernierPoint.mrrCents / 100)},{" "}
                {nombre(dernierPoint.entreprises)} entreprise{dernierPoint.entreprises > 1 ? "s" : ""} photographiée
                {dernierPoint.entreprises > 1 ? "s" : ""} dont {nombre(dernierPoint.abonnees)} avec abonnement,{" "}
                {nombre(dernierPoint.sieges)} sièges.
                {revenu.length < jours ? ` ${revenu.length} jour${revenu.length > 1 ? "s" : ""} photographié${revenu.length > 1 ? "s" : ""} sur ${jours}.` : ""}
              </p>
            ) : null}
          </>
        )}
      </Carte>

      <MouvementsMrrPanneau />

      <Carte titre="Impayés" icone={<AlertTriangle className="size-4" />} nature="mesuré">
        {impayees.length === 0 ? (
          <p className="text-sm text-ink-faint">Aucune entreprise en impayé.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {impayees.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="text-ink">{e.nom}</span>
                  {e.site ? <span className="ml-2 font-mono text-[11px] text-ink-faint">{e.site}</span> : null}
                </span>
                <span className="text-danger">
                  {e.planLabel} · impayé depuis le {dateCourte(e.impayeDepuis)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {revenus.forfaitsDemandesNonPayes > 0 ? (
          <p className="mt-4 border-t border-line pt-3 text-xs text-warn">
            {pluriel(revenus.forfaitsDemandesNonPayes, "entreprise")}{" "}
            a demandé un forfait payant à l&apos;inscription sans qu&apos;il soit réglé.
          </p>
        ) : null}
      </Carte>
    </>
  );
}
