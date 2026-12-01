"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CloudOff, Compass, RefreshCw, SearchX, Trophy } from "lucide-react";

import { Resultat } from "@/components/crm/marches/acheteur-du-marche";
import { Button } from "@/components/erp/button";
import { Repli, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { EmptyState } from "@/components/ui/empty-state";
import { metiersEnClair, zoneEnClair } from "@/lib/marches/affichage";
import type { Gagnant, ResultatDeMarche } from "@/lib/marches/attribution";
import type { ProfilMarches } from "@/lib/marches/profil";

/** Ce que rend `GET /api/crm/marches/gagnants` quand le tri est réglé ou déduit. */
export interface DonneesDesGagnants {
  profil: ProfilMarches;
  /** Le jour depuis lequel on a cherché, « AAAA-MM-JJ ». */
  depuis: string;
  /** Ce que le BOAMP dit avoir sur la période. */
  total: number;
  /** Ce qu'on en a lu : le classement est compté là-dessus. */
  lus: number;
  nommes: number;
  muets: number;
  gagnants: Gagnant[];
  resultats: ResultatDeMarche[];
}

export type PhaseDesGagnants = { phase: "chargement" } | { phase: "panne"; sature: boolean } | { phase: "a-regler" } | { phase: "pret"; d: DonneesDesGagnants };

const moisEtAnnee = (jour: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(jour) ? new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${jour}T12:00:00Z`)) : "");
const pluriel = (n: number, mot: string, mots = `${mot}s`): string => `${n} ${n > 1 ? mots : mot}`;

/**
 * Qui gagne dans le métier de l'entreprise — sans ses appels : la planche de
 * charte le monte avec des données inventées, `QuiGagne` avec les vraies.
 */
export function VueDeQuiGagne({ etat, surRecharger }: { etat: PhaseDesGagnants; surRecharger: () => void }) {
  if (etat.phase === "chargement") {
    return (
      <div className="space-y-3" aria-hidden="true">
        <div className="h-64 animate-pulse rounded-2xl border border-line bg-surface" />
        <div className="h-32 animate-pulse rounded-2xl border border-line bg-surface" />
      </div>
    );
  }
  if (etat.phase === "panne") {
    return (
      <EmptyState
        icon={CloudOff}
        title="Le BOAMP ne répond pas"
        description={etat.sature ? "Le service public qui publie les marchés refuse les demandes pour l'instant. Réessayez dans quelques minutes." : "C'est le service public qui publie les résultats de marchés. Réessayez dans quelques minutes."}
        action={
          <Button icon={RefreshCw} onClick={surRecharger}>
            Réessayer
          </Button>
        }
      />
    );
  }
  if (etat.phase === "a-regler") {
    return <EmptyState icon={Compass} title="Dites-nous votre métier" description="Ce classement suit les métiers et la zone de votre tri : il se remplit dès qu'ils sont réglés." />;
  }

  const d = etat.d;
  if (d.lus === 0) {
    return <EmptyState icon={SearchX} title="Aucun résultat publié pour vos métiers" description="Rien au BOAMP depuis deux ans dans votre zone. Les petits marchés n'y publient pas toujours leur résultat." />;
  }

  const plusHaut = Math.max(1, ...d.gagnants.map((g) => g.marches));
  return (
    <div className="space-y-4">
      <section className="animate-rise rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3.5">
          <TuileDegrade degrade="bg-gradient-to-br from-amber-400 to-orange-600" icone={Trophy} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">Les entreprises le plus souvent retenues</p>
            <p className="truncate text-[13px] text-ink-muted">{`${metiersEnClair(d.profil.descripteurs)} · ${zoneEnClair(d.profil.departements)}`}</p>
          </div>
        </div>

        {d.gagnants.length === 0 ? (
          <p className="mt-4 text-[13px] leading-relaxed text-ink-muted">Aucun de ces résultats ne nomme l&apos;entreprise retenue. Le détail de chacun est plus bas.</p>
        ) : (
          <ol className="mt-4 space-y-2.5">
            {d.gagnants.map((g, i) => (
              // Sur un téléphone, le compte passe SOUS le nom : à côté, il le réduisait à trois lettres.
              <li key={`${g.nom}-${i}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 sm:grid-cols-[1.5rem_minmax(0,1fr)_auto]">
                <span className="text-right text-xs font-semibold tabular-nums text-ink-faint">{i + 1}</span>
                <span className="min-w-0 break-words text-[13px] font-medium text-ink">{g.nom}</span>
                <span className="col-start-2 text-xs tabular-nums text-ink-muted sm:col-start-3">{`${pluriel(g.marches, "marché")} · ${moisEtAnnee(g.dernier)}`}</span>
                {/* La barre dit le rapport entre les entreprises, pas une part de marché. */}
                <span aria-hidden="true" className="col-start-2 h-1.5 overflow-hidden rounded-full bg-surface-2 sm:col-end-4">
                  <span className="block h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${Math.round((g.marches / plusHaut) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ol>
        )}

        <p className="mt-4 text-xs leading-relaxed text-ink-faint">
          {`Compté sur ${d.lus === d.total ? `les ${pluriel(d.lus, "résultat")} publiés` : `les ${d.lus} résultats les plus récents (le BOAMP en a ${d.total})`} depuis ${moisEtAnnee(d.depuis)} ; ${d.nommes === d.lus ? "tous nomment" : `${d.nommes} nomment`} l'entreprise retenue. `}
          Ce sont des noms lus dans les avis, pas un registre — et un marché à plusieurs lots cite tous ses titulaires, même ceux d&apos;un autre métier.
        </p>
      </section>

      <section className="rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
        <Repli titre={`Les ${pluriel(d.resultats.length, "dernier résultat", "derniers résultats")}`} ouvert={d.gagnants.length === 0}>
          <ul className="divide-y divide-line">
            {d.resultats.map((r) => (
              <Resultat key={r.id} r={r} avecLAcheteur />
            ))}
          </ul>
        </Repli>
      </section>
    </div>
  );
}

const lire = async (reponse: Response): Promise<Record<string, unknown>> => ((await reponse.json().catch(() => ({}))) as Record<string, unknown>) ?? {};

/** « Qui gagne », branché : lu quand l'onglet s'ouvre — pas avant, il coûte jusqu'à trois appels au BOAMP. */
export function QuiGagne() {
  const [etat, setEtat] = useState<PhaseDesGagnants>({ phase: "chargement" });
  const tour = useRef(0);

  const charger = useCallback(async () => {
    const moi = (tour.current += 1);
    setEtat({ phase: "chargement" });
    try {
      const reponse = await fetch("/api/crm/marches/gagnants", { cache: "no-store" });
      const corps = await lire(reponse);
      if (moi !== tour.current) return;
      if (!reponse.ok) setEtat({ phase: "panne", sature: corps.sature === true });
      else if (corps.aRegler === true) setEtat({ phase: "a-regler" });
      else if (Array.isArray(corps.gagnants) && Array.isArray(corps.resultats)) setEtat({ phase: "pret", d: corps as unknown as DonneesDesGagnants });
      else setEtat({ phase: "panne", sature: false });
    } catch {
      if (moi === tour.current) setEtat({ phase: "panne", sature: false });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  return <VueDeQuiGagne etat={etat} surRecharger={() => void charger()} />;
}
