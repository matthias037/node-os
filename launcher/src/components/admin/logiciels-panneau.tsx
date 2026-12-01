"use client";

import { useState } from "react";
import { Boxes, Eye, Sparkles, Users } from "lucide-react";
import type { CompteCad, StatLogiciel, StatsLogiciels } from "@/lib/admin/logiciels";
import { LIBELLES_STATUT_NODE_IA, TARIF_NODE_IA, type StatutNodeIa } from "@/lib/admin/correspondance-logiciels";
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
import { GraphiqueBarres, MiniBarres } from "@/components/admin/graphiques";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";
import { MarqueNodeCad } from "@/components/vitrine/marque-node-cad";

/**
 * /admin/logiciels (25/10/2026) — demande de Matthias : « avoir accès aux
 * statistiques de mes différents logiciels, avec les comptes ».
 *
 * Une tuile par logiciel de NØDE OS : entreprises actives, écrans ouverts
 * (ou ce que le logiciel compte à la place), coût IA, visites de sa page.
 * Puis NØDE CAD, vendu à part : comptes, abonnés NØDE IA, essais, la
 * consommation du mois face au revenu, et la liste des comptes.
 *
 * ⚠️  NØDE OS : des entreprises, jamais des personnes (décision du
 *     01/09/2026). NØDE CAD : des adresses, parce que ce sont les clients
 *     directs de l'éditeur et qu'un essai s'accorde à la main.
 */

const TON_STATUT: Record<StatutNodeIa, string> = {
  abonne: "border-emerald-200 bg-emerald-50 text-emerald-700",
  essai: "border-sky-200 bg-sky-50 text-sky-700",
  "essai-demande": "border-amber-200 bg-amber-50 text-amber-800",
  "essai-termine": "border-line bg-surface-2 text-ink-muted",
  impaye: "border-red-200 bg-red-50 text-red-700",
  sans: "border-line bg-surface-2 text-ink-faint",
};

export function LogicielsPanneau() {
  const [jours, setJours] = useState<Fenetre>(30);
  const lecture = useLectureAdmin<StatsLogiciels>(`/api/admin/logiciels?jours=${jours}`);

  const entete = (
    <EnTetePage
      titre="Logiciels"
      description="Qui utilise chaque logiciel, ce que coûte son IA, qui regarde sa page — et NØDE CAD avec ses comptes."
    >
      <ChoixFenetre valeur={jours} onChange={setJours} choix={[7, 30, 90]} />
      <BoutonActualiser enCours={lecture.chargement} onClick={() => void lecture.recharger()} />
    </EnTetePage>
  );

  if (lecture.erreur) {
    return (
      <>
        {entete}
        <Erreur message={lecture.erreur} onReessayer={() => void lecture.recharger()} />
      </>
    );
  }
  if (!lecture.data) {
    return (
      <>
        {entete}
        <EnChargement />
      </>
    );
  }

  const { os, cad } = lecture.data;
  const coutIaOs = os.logiciels.reduce((s, l) => s + l.ia.coutEuros, 0) + os.iaHorsLogiciel.coutEuros;
  const periode = `sur ${jours} jours`;

  return (
    <>
      {entete}

      {/* ══ NØDE OS ═══════════════════════════════════════════════════════ */}
      <Carte titre="NØDE OS" icone={<Boxes className="size-4" />} nature="Entreprises, jamais des personnes">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Chiffre valeur={nombre(os.entreprises)} libelle="Entreprises inscrites" />
          <Chiffre valeur={nombre(os.entreprisesActives)} libelle={`Actives ${periode}`} accent />
          <Chiffre valeur={os.utilisateurs === null ? "—" : nombre(os.utilisateurs)} libelle="Comptes utilisateurs" />
          <Chiffre valeur={euros(coutIaOs)} libelle={`Coût IA mesuré ${periode}`} />
        </div>

        <ul className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {os.logiciels.map((l) => (
            <TuileLogiciel key={l.id} l={l} />
          ))}
        </ul>

        {os.iaHorsLogiciel.appels > 0 ? (
          <p className="mt-4 text-[12px] text-ink-faint">
            {`IA rattachée à aucun logiciel : ${pluriel(os.iaHorsLogiciel.appels, "appel")}, ${euros(os.iaHorsLogiciel.coutEuros)}.`}
          </p>
        ) : null}
      </Carte>

      {/* ══ NØDE CAD ══════════════════════════════════════════════════════ */}
      <Carte
        titre="NØDE CAD"
        icone={<MarqueNodeCad taille={18} id="marque-cad-admin" />}
        nature="Vendu à part"
        className="mt-6"
      >
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Chiffre valeur={nombre(cad.comptes)} libelle={`Comptes · ${pluriel(cad.nouveaux, "nouveau", "nouveaux")} ${periode}`} />
          <Chiffre valeur={nombre(cad.abonnes)} libelle="Abonnés NØDE IA" accent />
          <Chiffre valeur={euros(cad.revenuMensuelCents / 100)} libelle="Revenu mensuel théorique (HT)" ton={cad.revenuMensuelCents > 0 ? "ok" : undefined} />
          <Chiffre
            valeur={nombre(cad.essaisDemandes)}
            libelle={`Essais à accorder · ${pluriel(cad.essais, "en cours", "en cours")}`}
            ton={cad.essaisDemandes > 0 ? "warn" : undefined}
          />
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <div className="rounded-xl border border-line bg-canvas p-4">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <Sparkles className="size-4 text-[var(--color-accent-strong)]" />
              {`NØDE IA en ${cad.mois.libelle}`}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
              <Ligne libelle="Questions posées" valeur={nombre(cad.mois.demandes)} />
              <Ligne libelle="Jetons lus" valeur={nombre(cad.mois.jetonsEntree)} />
              <Ligne libelle="Jetons écrits" valeur={nombre(cad.mois.jetonsSortie)} />
              <Ligne libelle="Pages de plans lues" valeur={nombre(cad.mois.pagesOcr)} />
              <Ligne libelle="Coût Mistral estimé" valeur={euros(cad.mois.coutEuros)} />
              <Ligne libelle="Revenu du mois (théorique)" valeur={euros(cad.revenuMensuelCents / 100)} />
            </dl>
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
              {`Estimé au tarif de Mistral Large relevé le ${dateCourte(TARIF_NODE_IA.releveLe)} : ${TARIF_NODE_IA.entreeParMillion.toLocaleString("fr-FR")} € le million de jetons lus, ${TARIF_NODE_IA.sortieParMillion.toLocaleString("fr-FR")} € écrits. Les pages de plans ne sont pas chiffrées.`}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-canvas p-4">
            <p className="flex items-center justify-between gap-3 text-[13px] font-semibold text-ink">
              Comptes créés par jour
              <span className="inline-flex items-center gap-1.5 text-[12px] font-normal text-ink-muted">
                <Eye className="size-3.5" />
                {`/cad vue ${pluriel(cad.visitesPage, "fois", "fois")} ${periode}`}
              </span>
            </p>
            <div className="mt-3">
              <GraphiqueBarres
                points={cad.inscriptions.map((p) => ({
                  cle: p.jour,
                  libelle: libelleJour(p.jour),
                  valeur: p.valeur,
                  partiel: p.jour === lecture.data?.aujourdhui,
                }))}
                libelleValeur="comptes créés"
                hauteur={140}
              />
            </div>
          </div>
        </div>

        <ListeComptes liste={cad.liste} telechargements={cad.telechargements} />
      </Carte>

      <p className="mt-4 text-[12px] leading-relaxed text-ink-faint">
        Entreprises actives : celles qui ont ouvert au moins un écran du logiciel sur la période (ou, sans écrans
        mesurés, eu une conversation, une tâche exécutée, une borne active). Visites : la fréquentation maison du
        site, cookies refusés compris. La version web de NØDE CAD est servie à part : ses ouvertures ne sont pas
        comptées.
      </p>
    </>
  );
}

function Ligne({ libelle, valeur }: { libelle: string; valeur: string }) {
  return (
    <div className="contents">
      <dt className="text-ink-muted">{libelle}</dt>
      <dd className="text-right font-medium tabular-nums text-ink">{valeur}</dd>
    </div>
  );
}

function TuileLogiciel({ l }: { l: StatLogiciel }) {
  const Icone = ICONES_LOGICIELS[l.id];
  const sansMesure = l.mesure === null;
  return (
    <li className="flex flex-col rounded-xl border border-line bg-canvas p-4">
      <div className="flex items-center gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-lg text-white ${degradeDe(l.id)}`}>
          {Icone ? <Icone className="size-[18px]" strokeWidth={2} /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-ink">{l.nom}</span>
          <span className="text-[11px] text-ink-faint">{l.forfait}</span>
        </span>
        <span className="text-right">
          <span className="block text-xl font-bold tabular-nums text-ink">{l.entreprises === null ? "—" : nombre(l.entreprises)}</span>
          <span className="text-[10.5px] text-ink-faint">
            {l.entreprises === null ? "non mesuré" : l.entreprises > 1 ? "entreprises" : "entreprise"}
          </span>
        </span>
      </div>

      <div className="mt-3 min-h-9">
        {l.mesure === "ecrans" ? (
          <MiniBarres valeurs={l.parJour} hauteur={36} />
        ) : (
          <p className="text-[12px] text-ink-muted">
            {l.activite ? `${l.activite.libelle} : ${nombre(l.activite.valeur)}` : "Ce logiciel n'enregistre pas d'activité lisible ici."}
          </p>
        )}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-[11.5px]">
        <div>
          <dt className="text-ink-faint">Écrans</dt>
          <dd className="font-medium tabular-nums text-ink">{l.vues === null ? "—" : nombre(l.vues)}</dd>
        </div>
        <div>
          <dt className="text-ink-faint">IA</dt>
          <dd className="font-medium tabular-nums text-ink" title={pluriel(l.ia.appels, "appel")}>
            {l.ia.appels > 0 ? euros(l.ia.coutEuros) : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-ink-faint">Page vue</dt>
          <dd className="font-medium tabular-nums text-ink">{nombre(l.visitesPage)}</dd>
        </div>
      </dl>
      {sansMesure ? <span className="sr-only">Aucune mesure d&apos;usage pour ce logiciel.</span> : null}
    </li>
  );
}

function ListeComptes({ liste, telechargements }: { liste: CompteCad[]; telechargements: number }) {
  const aAccorder = liste.filter((c) => c.statut === "essai-demande");
  return (
    <div className="mt-6">
      <p className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold text-ink">
        <span className="inline-flex items-center gap-2">
          <Users className="size-4 text-ink-muted" />
          {`Les comptes (${liste.length})`}
        </span>
        <span className="text-[12px] font-normal text-ink-muted">{`${pluriel(telechargements, "téléchargement")} de l'installateur`}</span>
      </p>

      {aAccorder.length > 0 ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] leading-relaxed text-amber-900">
          {`${pluriel(aAccorder.length, "essai demandé")} : à accorder depuis le Mac avec `}
          <code className="rounded bg-white/70 px-1 font-mono text-[11.5px]">ops/node-cad/accorder-essai.sh &lt;adresse&gt;</code>
          {` (${aAccorder.map((c) => c.email).join(", ")}).`}
        </p>
      ) : null}

      {liste.length === 0 ? (
        <p className="mt-3 text-[13px] text-ink-faint">Aucun compte pour l&apos;instant.</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[720px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-line bg-surface-2 text-[10.5px] uppercase tracking-wider text-ink-faint">
                <th className="px-3 py-2 font-semibold">Adresse</th>
                <th className="px-3 py-2 font-semibold">Créé le</th>
                <th className="px-3 py-2 font-semibold">NØDE IA</th>
                <th className="px-3 py-2 text-right font-semibold">Questions ce mois</th>
                <th className="px-3 py-2 text-right font-semibold">Jetons</th>
                <th className="px-3 py-2 text-right font-semibold">Coût estimé</th>
                <th className="px-3 py-2 text-right font-semibold">Téléch.</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((c) => (
                <tr key={c.email} className="border-b border-line last:border-0">
                  <td className="max-w-[16rem] truncate px-3 py-2.5 font-medium text-ink">{c.email}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">{dateCourte(c.creeLe)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${TON_STATUT[c.statut]}`}>
                      {LIBELLES_STATUT_NODE_IA[c.statut]}
                    </span>
                    {c.jusquAu && c.statut !== "sans" ? (
                      <span className="ml-2 text-[11px] text-ink-faint">{`jusqu'au ${dateCourte(c.jusquAu)}`}</span>
                    ) : c.statut === "essai-demande" && c.essaiDemandeLe ? (
                      <span className="ml-2 text-[11px] text-ink-faint">{`le ${dateCourte(c.essaiDemandeLe)}`}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink">{nombre(c.mois.demandes)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-muted">{nombre(c.mois.jetons)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-muted">{c.mois.demandes > 0 ? euros(c.mois.coutEuros) : "—"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-muted">{nombre(c.telechargements)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
