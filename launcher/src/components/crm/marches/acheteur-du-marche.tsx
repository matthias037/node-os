"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Check, CloudOff, ExternalLink, RefreshCw, Trophy, UserPlus } from "lucide-react";

import { Puce } from "@/components/crm/marches/annonce-carte";
import { Button } from "@/components/erp/button";
import { Repli } from "@/components/ia/connecteurs-kit";
import type { LotAttribue, ResultatDeMarche } from "@/lib/marches/attribution";
import { inscrireAuCarnet, phraseDuCarnet, type ContactInscrit } from "@/lib/marches/carnet";
import type { ContactDuDossier } from "@/lib/marches/dossier";
import type { SyntheseDeLAcheteur } from "@/lib/marches/tableau";
import type { FicheDEntreprise } from "@/lib/registre/fiche";

/** Ce que rend `GET /api/crm/marches/avis/<id>/acheteur`. */
export interface DonneesDeLAcheteur {
  /** Le nom sous lequel l'acheteur publie au BOAMP. */
  acheteur: string;
  /** Faux quand l'avis ne donnait pas de SIRET lisible : pas de fiche à chercher. */
  sirenLu: boolean;
  /** `null` : le registre ne connaît pas ce SIREN, ou n'a pas répondu. */
  fiche: FicheDEntreprise | null;
  /** `null` : le BOAMP n'a pas répondu. */
  attributions: { total: number; resultats: ResultatDeMarche[]; depuis: string } | null;
  /** Ce que ces résultats disent de lui pour CE marché (tableau de bord). Absent d'un serveur d'avant le 13/10/2026. */
  synthese?: SyntheseDeLAcheteur | null;
}

export type PhaseDeLAcheteur = { phase: "chargement" } | { phase: "panne" } | { phase: "pret"; d: DonneesDeLAcheteur };

const moisEtAnnee = (jour: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(jour) ? new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${jour}T12:00:00Z`)) : "");
const pluriel = (n: number, mot: string, mots = `${mot}s`): string => `${n} ${n > 1 ? mots : mot}`;

/** Un lot d'un marché attribué : à qui, combien, contre combien d'offres. */
function Lot({ lot }: { lot: LotAttribue }) {
  const offres = lot.offres === null ? "" : `${pluriel(lot.offres, "offre")}${lot.offresEnLigne ? " en ligne" : ""}`;
  return (
    <li className="text-[13px] leading-relaxed">
      {lot.titre ? <span className="block break-words text-ink-muted">{lot.titre}</span> : null}
      {lot.issue === "sans-suite" ? (
        <span className="text-ink-muted">Sans suite{offres ? ` · ${offres}` : ""}</span>
      ) : (
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="min-w-0 break-words font-medium text-ink">{lot.titulaires.join(", ") || "Titulaire non écrit"}</span>
          {lot.montant ? <Puce forte>{lot.montant}</Puce> : null}
          {offres ? <Puce>{offres}</Puce> : null}
        </span>
      )}
    </li>
  );
}

/** Trois lots visibles ; les suivants se déplient. */
const LOTS_VISIBLES = 3;

/** Un marché attribué : de quoi il s'agissait, quand, et ce que l'avis dit de son issue. `avecLAcheteur` : hors du dossier d'un acheteur, on dit qui achetait. */
export function Resultat({ r, avecLAcheteur = false }: { r: ResultatDeMarche; avecLAcheteur?: boolean }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-xs font-medium tabular-nums text-ink-muted">{moisEtAnnee(r.date)}</span>
        <span className="min-w-0 flex-1">
          <a href={r.url} target="_blank" rel="noopener noreferrer" className="group break-words text-[13px] font-medium leading-snug text-ink hover:underline">
            {r.objet}
            <ExternalLink className="ml-1 inline size-3 text-ink-faint group-hover:text-ink" />
          </a>
          {avecLAcheteur && r.acheteur ? <span className="block break-words text-xs text-ink-muted">{r.acheteur}</span> : null}
        </span>
      </div>
      {r.lots.length > 0 ? (
        <div className="mt-2 pl-1">
          <ul className="space-y-1.5 border-l-2 border-line pl-3">
            {r.lots.slice(0, LOTS_VISIBLES).map((lot, i) => (
              <Lot key={i} lot={lot} />
            ))}
          </ul>
          {r.lots.length > LOTS_VISIBLES ? (
            <div className="mt-2 pl-3">
              <Repli titre={`${pluriel(r.lots.length - LOTS_VISIBLES, "autre lot", "autres lots")}`}>
                <ul className="space-y-1.5 border-l-2 border-line pl-3">
                  {r.lots.slice(LOTS_VISIBLES).map((lot, i) => (
                    <Lot key={i} lot={lot} />
                  ))}
                </ul>
              </Repli>
            </div>
          ) : null}
        </div>
      ) : r.texte ? (
        <div className="mt-2 pl-1">
          <Repli titre="Ce que l'acheteur a écrit">
            {/* Un texte libre, tel quel : ses retours à la ligne sont son seul rangement. */}
            <p className="whitespace-pre-line break-words border-l-2 border-line pl-3 text-[13px] leading-relaxed text-ink-muted">{r.texte}</p>
          </Repli>
        </div>
      ) : (
        <p className="mt-1.5 pl-1 text-[13px] text-ink-muted">L&apos;avis ne dit pas à qui.</p>
      )}
    </li>
  );
}

/**
 * À qui l'on a affaire : la fiche de l'acheteur au registre, et ce qu'il a déjà
 * attribué. Sans ses appels — la planche de charte la monte avec des données
 * inventées, `AcheteurDuMarche` avec les vraies.
 */
export function VueDeLAcheteur({ etat, surRecharger }: { etat: PhaseDeLAcheteur; surRecharger: () => void }) {
  if (etat.phase === "chargement") {
    return (
      <div className="mt-4 space-y-2.5" aria-hidden="true">
        <div className="h-16 animate-pulse rounded-xl bg-surface-2" />
        <div className="h-28 animate-pulse rounded-xl bg-surface-2" />
      </div>
    );
  }
  if (etat.phase === "panne") {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
        <CloudOff className="size-4 shrink-0 text-ink-faint" />
        <p className="min-w-0 flex-1 text-[13px] text-ink-muted">Le BOAMP ne répond pas : ses marchés attribués ne peuvent pas être lus pour l&apos;instant.</p>
        <Button icon={RefreshCw} onClick={surRecharger}>
          Réessayer
        </Button>
      </div>
    );
  }

  const { fiche, attributions, acheteur, sirenLu } = etat.d;
  const identite = fiche ? [fiche.effectif ? `${fiche.effectif}${fiche.anneeDeLEffectif ? ` (${fiche.anneeDeLEffectif})` : ""}` : "", fiche.creation ? `depuis ${fiche.creation}` : "", fiche.etablissements && fiche.etablissements > 1 ? pluriel(fiche.etablissements, "établissement") : ""].filter(Boolean) : [];
  return (
    <div className="mt-4 space-y-4">
      {fiche ? (
        <div className="animate-rise flex items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3">
          <BadgeCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <p className="break-words text-[13px] font-medium text-ink">{fiche.forme || fiche.nom || "Inscrit au registre"}</p>
            {identite.length > 0 ? <p className="break-words text-[13px] text-ink-muted">{identite.join(" · ")}</p> : null}
            {fiche.cessee ? <p className="mt-1 text-[13px] font-medium text-[var(--color-danger)]">Le registre le dit cessé.</p> : null}
            <p className="mt-1 text-xs text-ink-faint">Registre des entreprises (État) · SIREN {fiche.siren}</p>
          </div>
        </div>
      ) : (
        <p className="text-[13px] text-ink-muted">{sirenLu ? "Le registre des entreprises n'a pas rendu sa fiche." : "L'avis ne donne pas son SIRET : sa fiche au registre n'a pas pu être cherchée."}</p>
      )}

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-faint">
            <Trophy className="size-3.5" />
            Ses marchés attribués
          </p>
          {attributions && attributions.total > 0 ? <p className="text-xs tabular-nums text-ink-muted">{pluriel(attributions.total, "résultat")} depuis {attributions.depuis.slice(0, 4)}</p> : null}
        </div>
        {attributions === null ? (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-[13px] text-ink-muted">Le BOAMP n&apos;a pas répondu.</p>
            <Button icon={RefreshCw} onClick={surRecharger}>
              Réessayer
            </Button>
          </div>
        ) : attributions.resultats.length === 0 ? (
          <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">Aucun résultat publié au BOAMP sous ce nom depuis trois ans. Les petits marchés n&apos;y paraissent pas toujours.</p>
        ) : (
          <>
            <ul className="mt-2.5 divide-y divide-line">
              {attributions.resultats.map((r) => (
                <Resultat key={r.id} r={r} />
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-ink-faint">
              {attributions.total > attributions.resultats.length ? `Les ${attributions.resultats.length} plus récents. ` : ""}Publiés sous le nom « {acheteur} » : s&apos;il en a utilisé un autre, ces marchés-là n&apos;y sont pas.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

const lire = async (reponse: Response): Promise<Record<string, unknown>> => ((await reponse.json().catch(() => ({}))) as Record<string, unknown>) ?? {};

/**
 * L'acheteur, lu UNE fois pour la page : le tableau de bord en tire ses tuiles
 * (concurrence, marché voisin) et le volet « L'acheteur » son détail. Sans cela,
 * ouvrir le volet relirait le registre et le BOAMP une seconde fois.
 *
 * `actif` : faux tant qu'il n'y a pas lieu de lire (page d'avant, sans tableau
 * de bord : l'acheteur n'y est lu que quand son volet s'ouvre).
 */
export function useAcheteurDuMarche(id: string, actif: boolean): { etat: PhaseDeLAcheteur; recharger: () => void } {
  const [etat, setEtat] = useState<PhaseDeLAcheteur>({ phase: "chargement" });
  const tour = useRef(0);

  const charger = useCallback(async () => {
    const moi = (tour.current += 1);
    setEtat({ phase: "chargement" });
    try {
      const reponse = await fetch(`/api/crm/marches/avis/${encodeURIComponent(id)}/acheteur`, { cache: "no-store" });
      const corps = await lire(reponse);
      if (moi !== tour.current) return;
      setEtat(reponse.ok && typeof corps.acheteur === "string" ? { phase: "pret", d: corps as unknown as DonneesDeLAcheteur } : { phase: "panne" });
    } catch {
      if (moi === tour.current) setEtat({ phase: "panne" });
    }
  }, [id]);

  useEffect(() => {
    if (!actif) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [actif, charger]);

  return { etat, recharger: () => void charger() };
}

/** L'acheteur, branché sur sa propre lecture : pour la page d'avant, où il n'est lu que quand son volet s'ouvre — il coûte trois appels. */
export function AcheteurDuMarche({ id }: { id: string }) {
  const { etat, recharger } = useAcheteurDuMarche(id, true);
  return <VueDeLAcheteur etat={etat} surRecharger={recharger} />;
}

export type EtatDuCarnet = { phase: "repos" } | { phase: "envoi" } | { phase: "fait"; inscrit: ContactInscrit } | { phase: "refus"; message: string };

/** Le bouton, sans son geste : ce que la planche de charte monte. */
export function VueDuCarnet({ etat, surAjouter }: { etat: EtatDuCarnet; surAjouter: () => void }) {
  if (etat.phase === "fait") {
    return (
      <p className="animate-fade inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-emerald-700">
        <Check className="size-4 shrink-0" />
        {phraseDuCarnet(etat.inscrit)}
        <Link href={`/crm/interlocuteurs/${encodeURIComponent(etat.inscrit.contact)}`} className="font-medium underline-offset-2 hover:underline">
          Voir sa fiche
        </Link>
      </p>
    );
  }
  return (
    <>
      <Button icon={UserPlus} onClick={surAjouter} disabled={etat.phase === "envoi"}>
        {etat.phase === "envoi" ? "Ajout…" : "Ajouter à mes interlocuteurs"}
      </Button>
      {etat.phase === "refus" ? (
        <p role="alert" className="basis-full text-[13px] text-[var(--color-danger)]">
          {etat.message}
        </p>
      ) : null}
    </>
  );
}

/**
 * « Ajouter à mes interlocuteurs » : la personne recopie le contact de l'avis
 * dans SON carnet, et il est rattaché à l'affaire si le marché est suivi.
 */
export function ContactAuCarnet({ contact, acheteur, affaire }: { contact: ContactDuDossier; acheteur: string; affaire: string | null }) {
  const [etat, setEtat] = useState<EtatDuCarnet>({ phase: "repos" });

  async function ajouter() {
    setEtat({ phase: "envoi" });
    try {
      setEtat({ phase: "fait", inscrit: await inscrireAuCarnet(contact, acheteur, affaire) });
    } catch (err) {
      setEtat({ phase: "refus", message: err instanceof Error && err.message ? err.message : "Ce contact n'a pas pu être ajouté." });
    }
  }

  return <VueDuCarnet etat={etat} surAjouter={() => void ajouter()} />;
}
