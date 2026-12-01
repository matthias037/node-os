"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import type { Audience, PointJourPage } from "@/lib/admin/audience";
import { nombre, signePct } from "@/lib/admin/format";
import {
  JOURS_SEMAINE,
  grouperParMois,
  grouperParSemaine,
  libelleGroupe,
  libelleJour,
  moyennesParJourDeSemaine,
  variationPct,
  type PointSerie,
} from "@/lib/admin/jours";
import { enCsv } from "@/lib/erp/actions-groupees";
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
import { CarteVisiteurs } from "@/components/admin/visiteurs";
import { Button } from "@/components/erp/button";

/**
 * L'audience des pages publiques, jour par jour.
 *
 * ── Ce que cet écran doit faire comprendre d'un coup d'œil ──────────────────
 *
 * Combien de gens viennent, si c'est plus ou moins qu'avant, et par où ils
 * entrent. La page d'entrée est la plus actionnable : c'est elle qu'on
 * optimise, et c'est elle qui dit si le trafic arrive sur l'accueil ou
 * directement sur l'inscription.
 *
 * ── Vues et visites ne sont pas la même chose ───────────────────────────────
 *
 * Une visite = une personne, une journée. Une vue = une page affichée. Les
 * confondre fait passer un visiteur qui recharge dix fois pour dix visiteurs,
 * et c'est l'erreur la plus courante des tableaux de bord d'audience.
 *
 * ── Le détail par jour (16/09/2026) ─────────────────────────────────────────
 *
 * Chaque jour de la fenêtre a sa ligne, jours vides compris, avec son entrée
 * principale ; la ligne du jour en cours le dit. Le tableau s'exporte pour
 * Excel, dans les mêmes colonnes.
 */

type Groupe = "jour" | "semaine" | "mois";
type Mesure = "visites" | "vues";

const LIGNES_REPLIEES = 31;

export function AudiencePubliquePanneau() {
  const [jours, setJours] = useState<Fenetre>(30);
  const [groupe, setGroupe] = useState<Groupe>("jour");
  const [mesure, setMesure] = useState<Mesure>("visites");
  const [toutLeTableau, setToutLeTableau] = useState(false);
  const { data, erreur, chargement, recharger } = useLectureAdmin<Audience>(`/api/admin/audience?jours=${jours}`);

  const entete = (
    <EnTetePage
      titre="Audience"
      description="La fréquentation des pages publiques, comptée par nos soins : tous les visiteurs, y compris ceux qui refusent les cookies."
    >
      <ChoixFenetre valeur={jours} onChange={setJours} />
      <BoutonActualiser enCours={chargement} onClick={() => void recharger()} />
    </EnTetePage>
  );

  if (erreur) {
    return (
      <>
        {entete}
        <Erreur message={erreur} onReessayer={() => void recharger()} />
      </>
    );
  }
  if (!data) {
    return (
      <>
        {entete}
        <EnChargement texte="Lecture de la fréquentation…" />
      </>
    );
  }
  if (data.vide) {
    return (
      <>
        {entete}
        <Carte titre="Fréquentation">
          <p className="text-[13px] text-ink-muted">
            Aucune visite enregistrée pour l&apos;instant. Les chiffres apparaîtront dès la
            première visite d&apos;une page publique.
          </p>
        </Carte>
      </>
    );
  }

  // ── Les séries, dans la granularité choisie ───────────────────────────────
  const serieJour: PointSerie[] = data.parJour.map((p) => ({
    jour: p.jour,
    valeur: mesure === "visites" ? p.visites : p.vues,
    secondaire: mesure === "visites" ? p.vues : p.visites,
  }));
  const serie =
    groupe === "semaine" ? grouperParSemaine(serieJour) : groupe === "mois" ? grouperParMois(serieJour) : serieJour;
  const points = serie.map((p) => ({
    cle: p.jour,
    libelle: libelleGroupe(p.jour, groupe),
    valeur: p.valeur,
    secondaire: p.secondaire,
    // Un regroupement qui contient le jour en cours est lui aussi partiel.
    partiel:
      groupe === "jour"
        ? p.jour === data.aujourdhui
        : serieJour.some((j) => j.jour === data.aujourdhui) && p.jour === serie[serie.length - 1]?.jour,
  }));

  const variation = data.precedent ? variationPct(data.visites, data.precedent.visites) : null;
  const pagesParVisite = data.visites > 0 ? (data.vues / data.visites).toFixed(1) : "—";
  const maxVues = Math.max(...data.parPage.map((p) => p.vues), 1);

  // L'entrée principale de chaque jour : la page par laquelle le plus de
  // visites ont commencé.
  const entreesParJour = new Map<string, PointJourPage>();
  for (const p of data.parJourPage) {
    const actuel = entreesParJour.get(p.jour);
    if (!actuel || p.entrees > actuel.entrees) entreesParJour.set(p.jour, p);
  }
  const lignes = [...data.parJour].reverse();
  const lignesVisibles = toutLeTableau ? lignes : lignes.slice(0, LIGNES_REPLIEES);

  const parJourSemaine = moyennesParJourDeSemaine(
    data.parJour.filter((p) => p.jour !== data.aujourdhui).map((p) => ({ jour: p.jour, valeur: p.visites })),
  );
  const maxSemaine = Math.max(...parJourSemaine, 1);

  function exporter() {
    const contenu = enCsv(
      [
        { nom: "name", libelle: "Jour", type: "texte" },
        { nom: "visites", libelle: "Visites", type: "nombre" },
        { nom: "vues", libelle: "Pages vues", type: "nombre" },
        { nom: "pages_par_visite", libelle: "Pages par visite", type: "nombre" },
        { nom: "entree", libelle: "Entrée principale", type: "texte" },
        { nom: "entrees", libelle: "Visites entrées par cette page", type: "nombre" },
      ],
      lignes.map((p) => {
        const entree = entreesParJour.get(p.jour);
        return {
          name: p.jour,
          visites: p.visites,
          vues: p.vues,
          pages_par_visite: p.visites > 0 ? Math.round((p.vues / p.visites) * 10) / 10 : 0,
          entree: entree?.libelle ?? "",
          entrees: entree?.entrees ?? 0,
        };
      }),
    );
    const url = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `audience-${jours}-jours-${data!.aujourdhui}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {entete}

      <div className="animate-rise grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <Chiffre valeur={nombre(data.visites)} libelle="visites sur la période" />
          <p className={`mt-2 text-xs ${variation === null ? "text-ink-faint" : variation >= 0 ? "text-[var(--color-ok)]" : "text-[var(--color-danger)]"}`}>
            {variation === null
              ? "pas de période précédente comparable"
              : `${signePct(variation)} par rapport aux ${jours} jours d'avant (${nombre(data.precedent!.visites)})`}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <Chiffre valeur={nombre(data.vues)} libelle="pages vues" />
          <p className="mt-2 text-xs text-ink-faint">{pagesParVisite} page(s) par visite</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <Chiffre valeur={nombre(data.moyenneJour)} libelle="visites par jour en moyenne" />
          <p className="mt-2 text-xs text-ink-faint">
            {data.depuis ? `comptage depuis le ${libelleJour(data.depuis, true)}` : ""}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <Chiffre valeur={data.meilleurJour ? nombre(data.meilleurJour.visites) : "—"} libelle="visites le meilleur jour" />
          <p className="mt-2 text-xs text-ink-faint">{data.meilleurJour ? libelleJour(data.meilleurJour.jour, true) : "aucune donnée"}</p>
        </div>
      </div>

      {/* Visites ≠ visiteurs : qui vient, et qui revient (29/10/2026). */}
      <CarteVisiteurs visiteurs={data.visiteurs} jours={jours} />

      <Carte
        titre={mesure === "visites" ? "Visites" : "Pages vues"}
        nature="mesuré"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Bascule
              valeur={mesure}
              choix={[
                ["visites", "Visites"],
                ["vues", "Pages vues"],
              ]}
              onChange={setMesure}
            />
            {jours >= 30 ? (
              <Bascule
                valeur={groupe}
                choix={[
                  ["jour", "Jour"],
                  ["semaine", "Semaine"],
                  ...(jours >= 90 ? ([["mois", "Mois"]] as [Groupe, string][]) : []),
                ]}
                onChange={setGroupe}
              />
            ) : null}
          </div>
        }
      >
        <GraphiqueBarres
          points={points}
          libelleValeur={mesure === "visites" ? "visites" : "pages vues"}
          libelleSecondaire={mesure === "visites" ? "pages vues" : "visites"}
          hauteur={200}
        />
      </Carte>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Carte
          titre="Le détail par jour"
          action={
            <Button variant="ghost" icon={Download} onClick={exporter}>
              Exporter
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-ink-faint">
                  <th className="pb-2 font-semibold">Jour</th>
                  <th className="pb-2 text-right font-semibold">Visites</th>
                  <th className="pb-2 text-right font-semibold">Pages vues</th>
                  <th className="hidden pb-2 text-right font-semibold sm:table-cell">Pages / visite</th>
                  <th className="hidden pb-2 font-semibold md:table-cell">Entrée principale</th>
                </tr>
              </thead>
              <tbody>
                {lignesVisibles.map((p) => {
                  const entree = entreesParJour.get(p.jour);
                  const enCours = p.jour === data.aujourdhui;
                  return (
                    <tr key={p.jour} className={`border-b border-line last:border-0 ${p.visites === 0 && !enCours ? "text-ink-faint" : ""}`}>
                      <td className="py-2 whitespace-nowrap text-ink">
                        {libelleJour(p.jour, jours >= 365)}
                        {enCours ? <span className="ml-2 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent-strong">en cours</span> : null}
                      </td>
                      <td className="py-2 text-right font-medium tabular-nums text-ink">{nombre(p.visites)}</td>
                      <td className="py-2 text-right tabular-nums text-ink-muted">{nombre(p.vues)}</td>
                      <td className="hidden py-2 text-right tabular-nums text-ink-muted sm:table-cell">
                        {p.visites > 0 ? (p.vues / p.visites).toFixed(1) : "—"}
                      </td>
                      <td className="hidden py-2 text-ink-muted md:table-cell">
                        {entree ? (
                          <>
                            {entree.libelle}
                            <span className="ml-1.5 text-ink-faint">{nombre(entree.entrees)}</span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="text-[13px] font-semibold text-ink">
                  <td className="pt-2">Total</td>
                  <td className="pt-2 text-right tabular-nums">{nombre(data.visites)}</td>
                  <td className="pt-2 text-right tabular-nums">{nombre(data.vues)}</td>
                  <td className="hidden pt-2 text-right tabular-nums sm:table-cell">{pagesParVisite}</td>
                  <td className="hidden pt-2 md:table-cell" />
                </tr>
              </tfoot>
            </table>
          </div>
          {lignes.length > LIGNES_REPLIEES ? (
            <button
              type="button"
              onClick={() => setToutLeTableau((v) => !v)}
              className="mt-3 text-[13px] font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline"
            >
              {toutLeTableau ? "Replier" : `Afficher les ${lignes.length} jours`}
            </button>
          ) : null}
        </Carte>

        <div className="space-y-4">
          <Carte titre="Pages">
            <p className="mb-3 text-[12px] text-ink-muted">
              « Entrées » compte les visites dont cette page est la première : la porte d&apos;entrée réelle du site.
            </p>
            <div className="space-y-2.5">
              {data.parPage.map((p) => (
                <div key={p.chemin} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[13px] text-ink">{p.libelle}</span>
                    <span className="shrink-0 text-[12px] tabular-nums text-ink-muted">
                      {nombre(p.vues)} vues
                      <span className="ml-1.5 text-ink-faint">{nombre(p.visitesEntrantes)} entrées</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(Math.round((p.vues / maxVues) * 100), 1)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </Carte>

          <Carte titre="Selon le jour de la semaine">
            <p className="mb-3 text-[12px] text-ink-muted">Visites moyennes par jour, hors jour en cours.</p>
            <ul className="space-y-1.5">
              {JOURS_SEMAINE.map((j, i) => (
                <li key={j} className="flex items-center gap-3 text-[13px]">
                  <span className="w-8 text-ink-muted">{j}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max((parJourSemaine[i] / maxSemaine) * 100, parJourSemaine[i] > 0 ? 2 : 0)}%` }} />
                  </div>
                  <span className="w-10 text-right tabular-nums text-ink">{nombre(parJourSemaine[i])}</span>
                </li>
              ))}
            </ul>
          </Carte>
        </div>
      </div>

      <p className="text-[12px] text-ink-faint">
        Comptage interne, sans identifiant de visiteur : une visite est une personne, une journée. Il voit tous les
        visiteurs, y compris ceux qui refusent les cookies. Pour l&apos;origine du trafic (moteur, réseau social,
        campagne), l&apos;interface de Google reste l&apos;outil.
      </p>
    </>
  );
}

function Bascule<T extends string>({
  valeur,
  choix,
  onChange,
}: {
  valeur: T;
  choix: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" className="flex rounded-lg border border-line p-0.5">
      {choix.map(([v, libelle]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === valeur}
          onClick={() => onChange(v)}
          className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
            v === valeur ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
          }`}
        >
          {libelle}
        </button>
      ))}
    </div>
  );
}
