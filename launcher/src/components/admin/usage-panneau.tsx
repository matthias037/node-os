"use client";

import { useState } from "react";
import { Coins, Cpu } from "lucide-react";
import type { AdminOverview } from "@/lib/admin/overview";
import type { SeriesExploitation } from "@/lib/admin/series";
import { CartesTempsPasse, TempsParEntreprise } from "@/components/admin/en-direct";
import { centimes, dateCourte, dollars, euros, nombre, pluriel } from "@/lib/admin/format";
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
import { GraphiqueBarres } from "@/components/admin/graphiques";
import { MesureProduitPanneau } from "@/components/admin/mesure-produit";

/**
 * Ce qui sert dans le produit, et ce que l'IA coûte.
 *
 * Les coûts sont MESURÉS au jeton près (`llm_usage`), les écrans ouverts
 * comptent des ENTREPRISES actives, jamais des personnes — décision du
 * 01/09/2026, ne pas y revenir sans décision RGPD explicite.
 */
export function UsagePanneau() {
  const [jours, setJours] = useState<Fenetre>(30);
  const overview = useLectureAdmin<AdminOverview>("/api/admin/overview");
  const series = useLectureAdmin<SeriesExploitation>(`/api/admin/series?jours=${jours}`);

  const entete = (
    <EnTetePage titre="Usage & IA" description="Ce que l'IA coûte jour par jour, quelles entreprises l'utilisent, et ce qui sert vraiment dans le produit.">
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

  const { couts, marge, credits, plusGrosConsommateurs } = overview.data;
  const ecrans = series.data?.ecrans ?? [];
  const septDerniers = ecrans.slice(-7);
  const activesSemaine = Math.max(0, ...septDerniers.map((p) => p.secondaire ?? 0));

  return (
    <>
      {entete}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Carte titre="Coût IA (30 j)" icone={<Cpu className="size-4" />} nature="mesuré">
          <Chiffre valeur={euros(couts.trenteJoursEuros)} libelle={`${pluriel(couts.appels, "appel")} au total`} accent />
          <p className="mt-3 text-xs text-ink-faint">Marge indicative : {euros(marge.trenteJoursEuros)}</p>
        </Carte>
        <Carte titre="Ce mois-ci" nature="mesuré">
          <Chiffre valeur={euros(couts.moisEnCoursEuros)} libelle="depuis le 1er du mois" />
          <p className="mt-3 text-xs text-ink-faint">{euros(couts.totalEuros)} depuis l&apos;origine</p>
        </Carte>
        <Carte titre="Crédits" icone={<Coins className="size-4" />} nature="mesuré">
          <Chiffre valeur={nombre(credits.consommes30j)} libelle="consommés sur 30 jours" />
          <p className="mt-3 text-xs text-ink-faint">{nombre(credits.soldeRestant)} encore au solde des clients</p>
        </Carte>
        <Carte titre="Entreprises actives">
          <Chiffre valeur={series.data ? nombre(activesSemaine) : "…"} libelle="au plus, un jour de la semaine passée" />
          <p className="mt-3 text-xs text-ink-faint">une entreprise est active le jour où elle ouvre un écran</p>
        </Carte>
      </div>

      {couts.coverageStart === null ? (
        <p className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-xs text-ink-muted">
          <strong className="font-medium text-ink">Aucun appel encore compté.</strong> La mesure des jetons a été mise
          en place avec la migration 011 ; les appels antérieurs ne sont pas reconstituables.
        </p>
      ) : (
        <p className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-xs text-ink-muted">
          Coûts comptés depuis le <strong className="font-medium text-ink">{dateCourte(couts.coverageStart)}</strong> —
          rien avant cette date n&apos;est reconstituable. Tarifs relevés le {dateCourte(couts.tarifsReleveLe)} : à
          rapprocher d&apos;une facture réelle avant de piloter sur cette marge.
          {couts.appelsSansTarif > 0 ? (
            <>
              {" "}
              <strong className="font-medium text-danger">{pluriel(couts.appelsSansTarif, "appel")} sans tarif connu</strong>{" "}
              — le coût total est donc sous-estimé.
            </>
          ) : null}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Carte titre="Coût IA par jour" nature="mesuré" action={<ChoixFenetre valeur={jours} onChange={setJours} />}>
          {series.erreur ? (
            <p className="text-[13px] text-ink-faint">{series.erreur}</p>
          ) : !series.data ? (
            <EnChargement texte="Chargement…" />
          ) : (
            <GraphiqueBarres
              points={series.data.coutIa.map((p) => ({
                cle: p.jour,
                libelle: libelleJour(p.jour, jours >= 365),
                valeur: p.valeur,
                secondaire: p.secondaire,
                partiel: p.jour === series.data!.aujourdhui,
              }))}
              format={(v) => euros(v)}
              libelleValeur=""
              libelleSecondaire="appels"
              hauteur={160}
            />
          )}
        </Carte>
        <Carte titre="Entreprises actives par jour" nature="mesuré">
          {series.erreur ? (
            <p className="text-[13px] text-ink-faint">{series.erreur}</p>
          ) : !series.data ? (
            <EnChargement texte="Chargement…" />
          ) : (
            <GraphiqueBarres
              points={ecrans.map((p) => ({
                cle: p.jour,
                libelle: libelleJour(p.jour, jours >= 365),
                valeur: p.secondaire ?? 0,
                secondaire: p.valeur,
                partiel: p.jour === series.data!.aujourdhui,
              }))}
              libelleValeur="entreprises"
              libelleSecondaire="écrans ouverts"
              hauteur={160}
            />
          )}
        </Carte>
      </div>

      {/* ── Le temps passé dans le logiciel (migration 101), sur la fenêtre choisie ── */}
      <CartesTempsPasse series={series.data} />
      {series.data ? <TempsParEntreprise series={series.data} /> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Carte titre="Coût par modèle" icone={<Cpu className="size-4" />} nature="mesuré">
          {couts.parModele.length === 0 ? (
            <p className="text-sm text-ink-faint">Aucun appel compté.</p>
          ) : (
            <ul className="space-y-2">
              {couts.parModele.map((m) => (
                <li key={m.modele} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate font-mono text-xs text-ink-muted">{m.modele}</span>
                  <span className="shrink-0 text-ink">
                    <span className="text-ink-faint">{pluriel(m.appels, "appel")} · </span>
                    <span className="font-semibold">{euros(m.euros)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 border-t border-line pt-3 text-xs text-ink-faint">
            {nombre(couts.jetonsEntree)} jetons en entrée · {nombre(couts.jetonsSortie)} en sortie · total {euros(couts.totalEuros)}
          </p>
        </Carte>

        <Carte titre="Entreprises les plus coûteuses (30 jours)" nature="mesuré">
          {plusGrosConsommateurs.length === 0 ? (
            <p className="text-sm text-ink-faint">Aucun appel compté.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-faint">
                  <th className="pb-2 font-medium">Entreprise</th>
                  <th className="pb-2 font-medium">Forfait</th>
                  <th className="pb-2 text-right font-medium">Appels</th>
                  <th className="pb-2 text-right font-medium">Coût</th>
                </tr>
              </thead>
              <tbody>
                {plusGrosConsommateurs.map((e) => (
                  <tr key={e.entreprise} className="border-b border-line last:border-0">
                    <td className="py-2 text-ink">{e.entreprise}</td>
                    <td className="py-2 text-ink-muted">{e.plan}</td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">{nombre(e.appels)}</td>
                    <td className="py-2 text-right font-semibold tabular-nums text-ink">{euros(e.euros)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-4 border-t border-line pt-3 text-xs text-ink-faint">
            {nombre(credits.inclusParLesForfaits)} crédits inclus par les forfaits en cours, {nombre(credits.consommesTotal)}{" "}
            consommés depuis l&apos;origine.
          </p>
        </Carte>
      </div>

      {/* ── Ce que coûte un tour d'agent, et ce qu'il rapporte ──────────────────
          Deux tableaux décident de la marge : les tarifs du fournisseur et le
          prix d'un tour en crédits. Les croiser ICI, à la vue, évite de décider
          d'un ordre de modèles de tête — c'est arrivé, sur un tarif périmé. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Carte titre="Un tour d'agent : coût et prix, par niveau" icone={<Coins className="size-4" />} nature="estimé">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-faint">
                <th className="pb-2 font-medium">Niveau · modèle</th>
                <th className="pb-2 text-right font-medium">Coût</th>
                <th className="pb-2 text-right font-medium">Vendu</th>
                <th className="pb-2 text-right font-medium">Marge</th>
              </tr>
            </thead>
            <tbody>
              {couts.niveaux.map((l) => {
                const aPerte = l.margePctMin !== null && l.margePctMin < 0;
                return (
                  <tr key={`${l.niveau}-${l.modele}`} className="border-b border-line last:border-0">
                    <td className="py-2">
                      <span className="text-ink">{l.libelle}</span>
                      {l.tete ? null : <span className="ml-1.5 text-[11px] text-ink-faint">sur demande</span>}
                      <span className="block font-mono text-[11px] text-ink-muted">{l.modele}</span>
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">
                      {l.coutCentimes === null ? "tarif inconnu" : centimes(l.coutCentimes)}
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">
                      {pluriel(l.credits, "crédit")}
                      <span className="block text-[11px] text-ink-faint">
                        {centimes(l.venteCentimesMin)} à {centimes(l.venteCentimesMax)}
                      </span>
                    </td>
                    <td className={`py-2 text-right font-semibold tabular-nums ${aPerte ? "text-danger" : "text-ink"}`}>
                      {l.margePctMin === null || l.margePctMax === null ? "—" : `${l.margePctMin} à ${l.margePctMax} %`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-4 border-t border-line pt-3 text-xs text-ink-faint">
            Sur un tour type — treize mille jetons envoyés, cinq cents reçus. Le prix de vente va de la plus grosse recharge
            à la plus petite ; les crédits compris dans un forfait, eux, ne rapportent rien de plus. Un modèle « sur
            demande » ne sert que nommé : la ligne dit ce que le niveau coûterait s&apos;il lui était confié.
          </p>
        </Carte>

        <Carte titre="Tarifs appliqués" icone={<Cpu className="size-4" />} nature="relevé">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-faint">
                <th className="pb-2 font-medium">Famille de modèles</th>
                <th className="pb-2 text-right font-medium">Entrée</th>
                <th className="pb-2 text-right font-medium">Sortie</th>
              </tr>
            </thead>
            <tbody>
              {couts.tarifs.map((t) => (
                <tr key={t.modele} className="border-b border-line last:border-0">
                  <td className="py-2 font-mono text-xs text-ink-muted">{t.modele}</td>
                  <td className="py-2 text-right tabular-nums text-ink">{dollars(t.entreeUsd)}</td>
                  <td className="py-2 text-right tabular-nums text-ink">{dollars(t.sortieUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 border-t border-line pt-3 text-xs text-ink-faint">
            Par million de jetons, relevés le {dateCourte(couts.tarifsReleveLe)} sur la grille publique du fournisseur.
            Une version datée prend le tarif de sa famille. La transcription d&apos;une réunion se compte à la minute, la
            lecture d&apos;un PDF à la page : elles figurent dans le coût par modèle.
          </p>
        </Carte>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">Conversion et usage des écrans</h2>
        <MesureProduitPanneau />
      </div>
    </>
  );
}
