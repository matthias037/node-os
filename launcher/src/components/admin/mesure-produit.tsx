"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Filter, Loader2, TriangleAlert } from "lucide-react";

import type { Chemin, EtapeDeRefus, MesureProduit } from "@/lib/admin/mesure";

/**
 * Tunnel d'inscription et usage des écrans.
 *
 * ── Ce que cet écran doit faire lire d'un coup d'œil ────────────────────────
 *
 * Une seule chose : QUELLE étape coûte des clients. Le reste est du contexte.
 * C'est pourquoi l'étape la plus coûteuse est nommée en toutes lettres au lieu
 * d'être laissée à déduire d'une colonne de pourcentages.
 *
 * ── Pourquoi des barres et pas un graphique ─────────────────────────────────
 *
 * Un tunnel se lit par comparaison de longueurs successives. Une barre par
 * étape, à la même échelle, montre la chute là où elle est — sans bibliothèque
 * de graphiques, sans axe à interpréter, et lisible sur un téléphone.
 */

/**
 * Trois couleurs, trois sens — et pas la couleur de la marque, qui est rouge :
 * une barre « normale » rouge se lisait comme une alerte.
 *
 *   passage  ceux qui sont arrivés jusque-là (bleu, neutre) ;
 *   fuite    la marche qui perd trop de monde (rouge) ;
 *   arrivee  ceux qui ont créé leur espace (vert).
 */
const TONS = {
  passage: "bg-sky-500",
  fuite: "bg-[var(--color-danger)]",
  arrivee: "bg-[var(--color-ok)]",
} as const;

function Barre({ part, ton }: { part: number; ton: keyof typeof TONS }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${TONS[ton]}`}
        style={{ width: `${Math.max(part, 1)}%` }}
      />
    </div>
  );
}

/** L'écran où le refus est tombé, dit en un mot. */
const ECRANS_DE_REFUS: Record<EtapeDeRefus, string> = {
  adresse: "à l'adresse",
  code: "au code",
  espace: "à la création",
  fournisseur: "chez Google ou Microsoft",
};

/** « 2026-10-11 » → « 11 octobre 2026 ». */
function dateLisible(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

/**
 * Un chemin d'inscription : ceux qui l'ont engagé, chaque marche, et l'arrivée.
 *
 * La marche qui perd plus de 40 % de ceux qui y arrivent est en rouge : c'est
 * elle qu'il faut regarder, et il n'y a rien d'autre à déduire.
 */
function CheminInscription({
  titre,
  premiere,
  chemin,
  base,
}: {
  titre: string;
  premiere: string;
  chemin: Chemin;
  base: number;
}) {
  const marches = [
    { libelle: premiere, atteint: chemin.engages },
    ...chemin.marches,
    { libelle: "Espace créé", atteint: chemin.aboutis },
  ];
  return (
    <div className="space-y-3">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-ink-faint">{titre}</p>
      {chemin.engages === 0 ? (
        <p className="text-[13px] text-ink-muted">Personne sur la période.</p>
      ) : (
        marches.map((m, i) => {
          const avant = i > 0 ? marches[i - 1].atteint : m.atteint;
          const perdus = avant > 0 ? Math.round(((avant - m.atteint) / avant) * 100) : 0;
          const alerte = i > 0 && perdus >= 40;
          return (
            <div key={m.libelle} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-4">
                <p className="text-[13px] text-ink">{m.libelle}</p>
                <p className="shrink-0 text-[13px] tabular-nums text-ink-muted">
                  {m.atteint.toLocaleString("fr-FR")}
                  {i > 0 && perdus > 0 ? (
                    <span className={alerte ? "ml-2 font-semibold text-[var(--color-danger)]" : "ml-2 text-ink-faint"}>
                      −{perdus} %
                    </span>
                  ) : null}
                </p>
              </div>
              <Barre
                part={Math.round((m.atteint / base) * 100)}
                ton={alerte ? "fuite" : i === marches.length - 1 ? "arrivee" : "passage"}
              />
            </div>
          );
        })
      )}
    </div>
  );
}

/**
 * Le parcours d'inscription, tel qu'il se lit : trois chiffres, deux chemins,
 * les refus, les provenances.
 *
 * Séparée du panneau qui va chercher les chiffres : c'est ce qui permet de la
 * montrer sur la planche de dessin (`/admin/design`) avec des chiffres
 * d'exemple, là où aucune base n'est branchée.
 */
export function VueDuParcours({ funnel }: { funnel: MesureProduit["funnel"] }) {
  // Une seule échelle pour les deux chemins : leurs barres se comparent.
  const baseChemins = Math.max(funnel.parEmail.engages, funnel.parFournisseur.engages, 1);
  return (
    <>
        {/* ── Les trois chiffres qui se lisent ensemble ──────────────────────
            « Pages ouvertes » seul ne dit rien : il compte les curieux. C'est
            l'écart entre « ont essayé » et « inscriptions » qui juge le
            formulaire, et l'écart entre les deux premiers qui juge la page. */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              Pages ouvertes
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
              {funnel.visiteurs.toLocaleString("fr-FR")}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted">la page d&apos;inscription a été affichée</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              Ont essayé
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
              {funnel.essais.toLocaleString("fr-FR")}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted">une adresse envoyée, ou un bouton Google / Microsoft</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              Inscriptions
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
              {funnel.aboutis.toLocaleString("fr-FR")}
            </p>
            <p className="mt-1 text-[12px] text-ink-muted">
              {funnel.essais > 0
                ? `${funnel.tauxDesEssaisPct} % de ceux qui essaient vont au bout`
                : "personne n'a encore essayé sur la période"}
            </p>
          </div>
        </div>

        {/* Dire depuis quand ces chiffres valent : avant, ils mélangeaient tout. */}
        {funnel.avantFiabilite ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10 px-4 py-3">
            <Activity className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            <p className="text-[13px] text-ink">
              Cette période remonte avant le{" "}
              <span className="font-semibold">{dateLisible(funnel.fiableDepuis)}</span>. Jusque-là, nos
              propres visites et les robots étaient comptés, et « ont essayé » n&apos;était connu que de
              ceux arrivés à l&apos;écran suivant.
            </p>
          </div>
        ) : null}

        {/* ── Les deux chemins, côte à côte ──────────────────────────────────
            Un retour de Google saute l'écran du code : fondus en un seul
            entonnoir, les deux chemins se faussaient l'un l'autre. */}
        <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">Parcours d&apos;inscription</h3>
          {funnel.essais === 0 ? (
            <p className="text-[13px] text-ink-muted">
              Personne n&apos;a encore envoyé d&apos;adresse ni choisi Google ou Microsoft sur la période.
            </p>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2">
              <CheminInscription titre="Par e-mail" premiere="Adresse envoyée" chemin={funnel.parEmail} base={baseChemins} />
              <CheminInscription
                titre="Par Google ou Microsoft"
                premiere="Bouton cliqué"
                chemin={funnel.parFournisseur}
                base={baseChemins}
              />
            </div>
          )}
        </div>

        {/* ── Ce que le parcours a REFUSÉ ─────────────────────────────────── */}
        <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">Refus rencontrés</h3>
          {funnel.refus.length === 0 ? (
            <p className="text-[13px] text-ink-muted">Aucun refus sur la période.</p>
          ) : (
            <div className="space-y-1.5 pt-1">
              {funnel.refus.map((r) => (
                <div key={`${r.etape}/${r.motif}`} className="flex items-baseline justify-between gap-4">
                  <span className="text-[13px] text-ink">
                    {r.libelle} <span className="text-ink-faint">· {ECRANS_DE_REFUS[r.etape]}</span>
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">
                    {r.n.toLocaleString("fr-FR")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── D'où l'on vient, et ce que cela devient ─────────────────────── */}
        <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">D&apos;où viennent les visiteurs</h3>
          {funnel.sources.length === 0 ? (
            <p className="text-[13px] text-ink-muted">
              Aucune provenance relevée sur la période. Elle est comptée depuis le{" "}
              {dateLisible(funnel.fiableDepuis)}.
            </p>
          ) : (
            <div className="overflow-x-auto pt-1">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className="py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      Provenance
                    </th>
                    <th className="py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      Visites
                    </th>
                    <th className="py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      Inscription ouverte
                    </th>
                    <th className="py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      Inscrits
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {funnel.sources.map((s) => (
                    <tr key={s.source} className="border-b border-line last:border-0">
                      <td className="py-2 text-ink">{s.libelle}</td>
                      <td className="py-2 text-right tabular-nums text-ink">{s.visites.toLocaleString("fr-FR")}</td>
                      <td className="py-2 text-right tabular-nums text-ink-muted">
                        {s.ouvertures.toLocaleString("fr-FR")}
                      </td>
                      <td
                        className={`py-2 text-right tabular-nums ${
                          s.inscriptions > 0 ? "font-semibold text-[var(--color-ok)]" : "text-ink-muted"
                        }`}
                      >
                        {s.inscriptions.toLocaleString("fr-FR")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="pt-1 text-[12px] text-ink-muted">
            Pour suivre un lien que vous diffusez, ajoutez <span className="font-medium text-ink">?s=un-nom</span> à
            l&apos;adresse — par exemple <span className="font-medium text-ink">node-os.fr/?s=capeb-71</span>.
          </p>
        </div>
    </>
  );
}

export function MesureProduitPanneau() {
  const [data, setData] = useState<MesureProduit | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [jours, setJours] = useState<7 | 30 | 90>(30);

  const charger = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/mesure?jours=${jours}`, { cache: "no-store" });
      if (!r.ok) {
        const corps = (await r.json().catch(() => ({}))) as { message?: string };
        throw new Error(corps.message ?? "Mesure indisponible.");
      }
      setData((await r.json()) as MesureProduit);
      setErreur(null);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Mesure indisponible.");
    }
  }, [jours]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  if (erreur) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
        <p className="text-[13px] text-ink">{erreur}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-ink-muted">
        <Loader2 className="size-4 animate-spin" />
        Chargement de la mesure…
      </p>
    );
  }

  const { funnel, ecrans } = data;

  return (
    <div className="space-y-6">
      {/* ── Fenêtre ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="size-4 text-ink-faint" />
        {([7, 30, 90] as const).map((j) => (
          <button
            key={j}
            type="button"
            onClick={() => setJours(j)}
            className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
              j === jours
                ? "bg-accent text-white"
                : "text-ink-muted hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {j} jours
          </button>
        ))}
      </div>

      <VueDuParcours funnel={funnel} />

      {/* ── Par forfait ─────────────────────────────────────────────────── */}
      {funnel.parPlan.length > 0 ? (
        <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-semibold text-ink">Conversion par forfait</h3>
          <p className="text-[12px] text-ink-muted">
            Un forfait qui attire et ne convertit pas désigne un problème de prix,
            pas de parcours.
          </p>
          <div className="space-y-1.5 pt-1">
            {funnel.parPlan.map((p) => (
              <div key={p.plan} className="flex items-baseline justify-between gap-4">
                <span className="text-[13px] text-ink">{p.plan}</span>
                <span className="text-[13px] tabular-nums text-ink-muted">
                  {p.aboutis} / {p.visiteurs} —{" "}
                  {p.visiteurs > 0 ? Math.round((p.aboutis / p.visiteurs) * 100) : 0} %
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* ── Écrans ──────────────────────────────────────────────────────── */}
      <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <h3 className="text-sm font-semibold text-ink">Écrans les plus ouverts</h3>
        <p className="text-[12px] text-ink-muted">
          Compté par entreprise et par jour, jamais par personne. La colonne
          « entreprises » distingue un écran très utilisé par un seul client d&apos;un
          écran utilisé par tous.
        </p>

        {ecrans.top.length === 0 ? (
          <p className="pt-1 text-[13px] text-ink-muted">
            Aucune vue enregistrée sur la période.
          </p>
        ) : (
          <div className="overflow-x-auto pt-1">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th className="py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                    Écran
                  </th>
                  <th className="py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                    Vues
                  </th>
                  <th className="py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                    Entreprises
                  </th>
                </tr>
              </thead>
              <tbody>
                {ecrans.top.map((e) => (
                  <tr
                    key={`${e.application}/${e.ecran}`}
                    className="border-b border-line last:border-0"
                  >
                    <td className="py-2 text-ink">
                      <span className="text-ink-faint">{e.application}</span> / {e.ecran}
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink">
                      {e.vues.toLocaleString("fr-FR")}
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">
                      {e.entreprises}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Un module vendu que personne n'ouvre est une décision à prendre :
            l'améliorer, le retirer du forfait, ou cesser de le vendre. */}
        {ecrans.jamaisOuvertes.length > 0 ? (
          <p className="pt-2 text-[13px] text-ink">
            <span className="font-semibold">Jamais ouvert sur la période :</span>{" "}
            {ecrans.jamaisOuvertes.join(", ")}.
          </p>
        ) : null}
      </div>
    </div>
  );
}
