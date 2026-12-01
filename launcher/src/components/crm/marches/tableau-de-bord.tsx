"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Coins, ExternalLink, Handshake, Hourglass, ListTree, MailPlus, MapPin, RefreshCw, RotateCcw, Scale, Sparkles, TriangleAlert, Trophy, Users, X } from "lucide-react";

import type { PhaseDeLAcheteur } from "@/components/crm/marches/acheteur-du-marche";
import { Puce, Resume, type AnnonceAffichee, type EtatDeCarte } from "@/components/crm/marches/annonce-carte";
import { AvisDeLAssistant } from "@/components/crm/marches/carte-expliquee";
import { Button } from "@/components/erp/button";
import { StatTile } from "@/components/erp/stat-tile";
import { Pastille } from "@/components/ia/connecteurs-kit";
import { echeance as echeanceEnMots, familleCourte, jourCourt, lieuDeLaCarte, marquesDeLAnnonce, objetEntier } from "@/lib/marches/affichage";
import { montantEnTuile, type Dossier } from "@/lib/marches/dossier";
import type { FicheDeMarche, Pertinence } from "@/lib/marches/fiche-type";
import { LIBELLES_DES_TYPES, type TypeDeMarche } from "@/lib/marches/profil";
import { concurrenceEnTuile, jugementDuDossier, LOTS_POUR_UNE_HABITUDE, type Avancement } from "@/lib/marches/tableau";

/**
 * Le TABLEAU DE BORD d'un marché — ce qui se lit sans rien déplier.
 *
 * Demandé par le propriétaire le 13/10/2026 : « un vrai dashboard de suivi avec
 * les infos ext ». Quatre blocs, du plus urgent au plus riche :
 *
 *   1. l'EN-TÊTE : quand, quoi, pour qui — et, une fois le marché suivi, où en
 *      est la réponse et ce qu'il reste à faire en premier ;
 *   2. quatre TUILES : le montant (ou le prix d'un marché voisin), la durée, la
 *      concurrence habituelle chez cet acheteur, le critère qui pèse le plus ;
 *   3. L'ASSISTANT ;
 *   4. L'ACHETEUR ET LA CONCURRENCE : qui il est, ce qu'il a déjà attribué —
 *      dont un marché VOISIN, du même métier, avec son prix —, et qui gagne
 *      dans le métier de l'entreprise.
 *
 * Le détail (étapes à cocher, pièces, lots, règles, dates) reste en dessous,
 * replié — comme avant.
 *
 * ⚠️  Rien n'est estimé : une tuile sans donnée dit « Non écrit », et ce qui
 *     vient d'un AUTRE marché (le « voisin ») porte son nom.
 *
 * ⚠️  L'acheteur est lu APRÈS l'affichage de la page (trois appels à des
 *     services publics) : la page n'attend pas. « Qui gagne dans votre métier »
 *     n'est lu que si la personne le DEMANDE : soixante résultats avec leur
 *     corps, près d'un méga-octet, pour quatre noms qui ne dépendent pas du
 *     marché affiché — et que l'on ne garde jamais (`gagnantsDuProfil`).
 */

const TEINTES = {
  ok: "bg-emerald-50 text-emerald-700",
  warn: "bg-amber-50 text-amber-800",
  danger: "bg-rose-50 text-rose-700",
  neutral: "bg-surface-2 text-ink-muted",
} as const;

/** Ce que l'assistant a écrit de CE marché, là où il est ouvert. */
export interface AssistantDuDossier {
  /** `null` tant que la fiche n'est pas écrite ; ses textes sont vides quand elle a été refusée. */
  fiche: FicheDeMarche | null;
  pertinence: Pertinence | null;
  /** L'assistant est en train d'écrire ce qui manque. */
  enPreparation: boolean;
}

const moisEtAnnee = (jour: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(jour) ? new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${jour}T12:00:00Z`)) : "");
const pluriel = (n: number, mot: string, mots = `${mot}s`): string => `${n} ${n > 1 ? mots : mot}`;

/** Qui gagne dans le métier de l'entreprise : les premiers noms, lus quand la personne les demande. */
export type PhaseDesGagnantsCourts =
  | { phase: "repos" }
  | { phase: "chargement" }
  | { phase: "indisponible" }
  /** Ni métiers réglés ni métier déduit : il n'y a pas de quoi chercher. */
  | { phase: "a-regler" }
  | { phase: "pret"; noms: { nom: string; marches: number }[] };

const GAGNANTS_MONTRES = 4;

/**
 * Les entreprises le plus souvent retenues sur les marchés du métier — la même
 * lecture que l'onglet « Qui gagne », réduite à quatre noms. `demander` la
 * lance : rien n'est lu tant qu'elle n'est pas appelée.
 */
export function useGagnantsDuMetier(): { etat: PhaseDesGagnantsCourts; demander: () => void } {
  const [etat, setEtat] = useState<PhaseDesGagnantsCourts>({ phase: "repos" });
  const tour = useRef(0);
  // La page est quittée pendant la lecture : sa réponse ne s'écrit nulle part.
  useEffect(() => () => void (tour.current += 1), []);

  const demander = useCallback(() => {
    const moi = (tour.current += 1);
    setEtat({ phase: "chargement" });
    fetch("/api/crm/marches/gagnants", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { aRegler?: unknown; gagnants?: { nom?: unknown; marches?: unknown }[] }) : null))
      .then((corps) => {
        if (moi !== tour.current) return;
        if (!corps) return setEtat({ phase: "indisponible" });
        if (corps.aRegler === true) return setEtat({ phase: "a-regler" });
        const noms = (corps.gagnants ?? []).flatMap((g) => (typeof g.nom === "string" && typeof g.marches === "number" ? [{ nom: g.nom, marches: g.marches }] : []));
        setEtat({ phase: "pret", noms: noms.slice(0, GAGNANTS_MONTRES) });
      })
      .catch(() => {
        if (moi === tour.current) setEtat({ phase: "indisponible" });
      });
  }, []);

  return { etat, demander };
}

/* ───────────────────────────── L'en-tête ───────────────────────────── */

/** Un refus, là où le geste a été fait. */
function Refus({ texte }: { texte: string }) {
  return (
    <p role="alert" className="animate-fade mt-3 flex items-start gap-2 rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--color-danger)]">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      {texte}
    </p>
  );
}

export function EnTeteDuTableau({
  annonce: a,
  dossier: d,
  jour,
  heure,
  suivie,
  ecartee,
  carte,
  refus,
  dejaDit = false,
  assistant = null,
  avancement,
  surSuivre,
  surEcarter,
  surRetablir,
}: {
  annonce: AnnonceAffichee;
  dossier: Dossier;
  /** Le titre en clair, la phrase et l'avis « votre métier ? » — quand l'assistant les a écrits. */
  assistant?: AssistantDuDossier | null;
  /** La date limite EN VIGUEUR, telle que le dossier l'affiche. */
  jour: string | null;
  heure: string | null;
  suivie: boolean;
  ecartee: boolean;
  carte: EtatDeCarte;
  /** Le refus d'un geste de CET en-tête (suivre, écarter) ; celui de l'assistant se dit dans sa carte. */
  refus?: string;
  /** Le bandeau du haut dit déjà ce qui a changé, avec ses dates : les marques ne le répètent pas. */
  dejaDit?: boolean;
  /** Où en est la réponse ; `null` tant que les relances ne sont pas lues, ou pour un marché non suivi. */
  avancement: Avancement | null;
  surSuivre: () => void;
  surEcarter: () => void;
  surRetablir: () => void;
}) {
  const delai = echeanceEnMots(a.joursRestants);
  const lieu = d.lieu || lieuDeLaCarte(a.lieux, a.departements.length);
  const occupe = Boolean(carte.occupe);
  const marques = dejaDit ? [] : marquesDeLAnnonce(a);
  const autres = a.descripteurs.length - a.metiersReconnus.length;
  const part = avancement && avancement.total > 0 ? Math.round((avancement.faites / avancement.total) * 100) : 0;
  const fiche = assistant?.fiche?.titre ? assistant.fiche : null;

  const statut = suivie ? <Pastille ton="ok">Suivi</Pastille> : ecartee ? <Pastille ton="neutre">Écarté</Pastille> : <Pastille ton="info">À étudier</Pastille>;
  const quand = [jourCourt(jour), heure ? `à ${heure}` : ""].filter(Boolean).join(" ");

  return (
    <div className="animate-rise rounded-2xl border border-line bg-surface p-4 sm:p-5">
      {/* Téléphone : l'échéance en bandeau, pour que le titre ait toute la largeur. Écran large : en bloc, à gauche. */}
      <div className="mb-3 flex items-center justify-between gap-2 sm:hidden">
        <span className={`inline-flex min-w-0 items-baseline gap-2 rounded-xl px-3 py-1.5 ${TEINTES[delai.ton]}`}>
          <span className="text-base font-semibold leading-tight tabular-nums">{delai.texte}</span>
          {quand ? <span className="truncate text-xs leading-tight opacity-80">{quand}</span> : null}
        </span>
        <span className="shrink-0">{statut}</span>
      </div>
      <div className="flex gap-5">
        <div className={`hidden w-[5.5rem] shrink-0 flex-col items-center justify-center self-start rounded-2xl px-2 py-3 text-center sm:flex ${TEINTES[delai.ton]}`}>
          <span className="text-lg font-semibold leading-tight tabular-nums">{delai.texte}</span>
          {jourCourt(jour) ? <span className="mt-0.5 text-xs leading-tight opacity-80">{jourCourt(jour)}</span> : null}
          {heure ? <span className="text-xs leading-tight opacity-80">{`à ${heure}`}</span> : null}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-base font-semibold leading-snug text-ink sm:text-lg">{fiche ? fiche.titre : a.objet}</h2>
            <span className="hidden shrink-0 sm:block">{statut}</span>
          </div>
          {/* L'explication est de l'assistant ; l'objet officiel reste dessous, en petit : c'est lui qui fait foi. */}
          {fiche ? <p className="mt-1 text-sm leading-relaxed text-ink">{fiche.enClair}</p> : null}
          {/* L'intitulé ENTIER, lu dans l'avis : la liste du BOAMP le coupe en plein mot (`objetEntier`). */}
          {fiche ? <p className="mt-1 text-xs leading-relaxed text-ink-faint">{`L'avis dit : ${objetEntier(a.objet, d.intitule)}`}</p> : null}
          {assistant?.pertinence ? (
            <p className="mt-2">
              <AvisDeLAssistant pertinence={assistant.pertinence} />
            </p>
          ) : null}
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-ink-muted">
            <span className="inline-flex min-w-0 items-center gap-1">
              <Building2 className="size-3.5 shrink-0 text-ink-faint" />
              <span className="truncate">{d.acheteur.nom || a.acheteur || "Acheteur non précisé"}</span>
            </span>
            {lieu ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="size-3.5 shrink-0 text-ink-faint" />
                <span className="truncate">{lieu}</span>
              </span>
            ) : null}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {a.metiersReconnus.map((m) => (
              <Puce key={m} forte>
                {m}
              </Puce>
            ))}
            {autres > 0 ? <Puce>{`+ ${pluriel(autres, "autre métier", "autres métiers")}`}</Puce> : null}
            {a.types.map((t) => (
              <Puce key={t}>{LIBELLES_DES_TYPES[t as TypeDeMarche] ?? t}</Puce>
            ))}
            {a.famille ? <Puce>{familleCourte(a.famille)}</Puce> : null}
            {d.lots.length > 0 ? <Puce>{pluriel(d.lots.length, "lot")}</Puce> : null}
            {marques.map((m) => (
              <Pastille key={m.texte} ton={m.ton}>
                {m.texte}
              </Pastille>
            ))}
          </div>
        </div>
      </div>

      {/* ── Suivi : où en est la réponse. Sinon : les deux gestes qui décident de ce marché. ── */}
      {suivie ? (
        <div className="mt-4 border-t border-line pt-3.5">
          {avancement && avancement.total > 0 ? (
            <>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="font-medium text-ink">Votre réponse</span>
                <span className="tabular-nums text-ink-muted">{`${pluriel(avancement.faites, "étape faite", "étapes faites")} sur ${avancement.total}`}</span>
              </div>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={avancement.total} aria-valuenow={avancement.faites} aria-label="Avancement de la réponse" className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-[var(--color-ok)] transition-[width] duration-500" style={{ width: `${part}%` }} />
              </div>
              {avancement.prochaine ? (
                <p className="mt-2.5 flex items-start gap-2 text-[13px] leading-relaxed text-ink">
                  <ArrowRight className="mt-[0.3em] size-3.5 shrink-0 text-ink-faint" />
                  <span className="min-w-0">
                    <span className="text-ink-muted">À faire : </span>
                    <span className="font-medium">{avancement.prochaine.titre}</span>
                    {avancement.prochaine.jour ? (
                      <span className={`ml-2 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums ${avancement.prochaine.enRetard ? "bg-rose-50 text-rose-700" : "bg-surface-2 text-ink-muted"}`}>
                        {avancement.prochaine.enRetard ? `en retard · ${jourCourt(avancement.prochaine.jour)}` : jourCourt(avancement.prochaine.jour)}
                      </span>
                    ) : null}
                  </span>
                </p>
              ) : (
                <p className="mt-2.5 text-[13px] font-medium text-[var(--color-ok)]">Toutes les étapes sont faites.</p>
              )}
            </>
          ) : (
            <p className="text-[13px] text-ink-muted">{avancement ? "Aucune étape de réponse n'est dans les relances de l'affaire." : "Lecture des étapes de l'affaire…"}</p>
          )}
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {a.suivi?.affaire ? (
              <Link
                href={`/crm/affaires/${encodeURIComponent(a.suivi.affaire)}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-medium text-white transition-colors hover:bg-accent-strong"
              >
                <Handshake className="size-4" />
                Ouvrir l&apos;affaire
              </Link>
            ) : null}
            <LienOfficiel href={a.url} />
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
          {ecartee ? (
            <Button icon={RotateCcw} disabled={occupe} onClick={surRetablir}>
              Remettre dans la liste
            </Button>
          ) : (
            <>
              <Button variant="primary" icon={Handshake} disabled={occupe} onClick={surSuivre}>
                {carte.occupe === "suivre" ? "Création de l'affaire…" : "Suivre ce marché"}
              </Button>
              <Button variant="ghost" icon={X} disabled={occupe} onClick={surEcarter}>
                Écarter
              </Button>
            </>
          )}
          <span className="ml-auto">
            <LienOfficiel href={a.url} />
          </span>
        </div>
      )}

      {carte.occupe === "suivre" ? (
        <p role="status" className="animate-fade mt-3 text-[13px] leading-relaxed text-ink-muted">
          L&apos;affaire s&apos;ouvre dans le CRM, avec ses étapes dans vos relances.
        </p>
      ) : null}
      {refus ? <Refus texte={refus} /> : null}
    </div>
  );
}

function LienOfficiel({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover"
    >
      Avis officiel
      <ExternalLink className="size-3.5 text-ink-faint" />
    </a>
  );
}

/* ───────────────────────────── Les tuiles ───────────────────────────── */

export function TuilesDuTableau({ dossier: d, acheteur }: { dossier: Dossier; acheteur: PhaseDeLAcheteur }) {
  const montant = montantEnTuile(d.montant);
  const synthese = acheteur.phase === "pret" ? (acheteur.d.synthese ?? null) : null;
  const jugement = jugementDuDossier(d);
  const offres = concurrenceEnTuile(synthese);

  // Le montant n'est pas écrit : le prix d'un marché VOISIN du même acheteur, quand on en connaît un — nommé comme tel.
  const sousLeMontant = d.montant ? montant.precision || undefined : synthese?.voisin ? `voisin : ${synthese.voisin.montant}` : d.lots.some((l) => l.montant) ? "Donné lot par lot" : "Voir le règlement";
  // Le registre a pu répondre sans le BOAMP : ses marchés attribués manquent alors, et « aucun résultat » serait faux.
  const sansReponse = acheteur.phase === "panne" || (acheteur.phase === "pret" && acheteur.d.attributions === null);
  const concurrence =
    acheteur.phase === "chargement"
      ? { valeur: "…", sous: "lecture de ses marchés" }
      : offres.valeur
        ? { valeur: offres.valeur, sous: offres.precision }
        : { valeur: "Inconnue", sous: sansReponse ? "le BOAMP n'a pas répondu" : "aucun résultat ne la dit" };

  return (
    // Chaque tuile dans une grille d'une case : elle prend la hauteur de sa voisine, même sans sous-titre.
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="grid">
        <StatTile label="Montant" value={montant.valeur || "Non écrit"} icon={Coins} hint={sousLeMontant} />
      </div>
      <div className="grid">
        <StatTile label="Durée" value={d.duree || "Non écrite"} icon={Hourglass} hint={d.duree ? undefined : d.lots.some((l) => l.duree) ? "Donnée lot par lot" : "Voir le règlement"} />
      </div>
      <div className="grid">
        <StatTile label="Concurrence" value={concurrence.valeur} icon={Users} hint={concurrence.sous} />
      </div>
      <div className="grid">
        <StatTile label="Jugement" value={jugement.valeur || "Non écrit"} icon={Scale} hint={jugement.precision || "Voir le règlement"} />
      </div>
    </div>
  );
}

/* ───────────────────────────── L'assistant ───────────────────────────── */

export function CarteDeLAssistant({
  carte,
  refus,
  assistant = null,
  coutDuResume,
  surResumer,
  surEcrire,
}: {
  carte: EtatDeCarte;
  /** Ce qu'il a écrit d'avance de ce marché : pour qui il est, ou qu'il est en train de l'écrire. */
  assistant?: AssistantDuDossier | null;
  /** Le refus du résumé (crédits épuisés, assistant indisponible) : dit ici, sous le bouton qui l'a demandé. */
  refus?: string;
  coutDuResume: number;
  surResumer: () => void;
  /** Ouvre le volet « Écrire » ; absent quand il n'existe pas sur cette page. */
  surEcrire?: () => void;
}) {
  const occupe = Boolean(carte.occupe);
  return (
    <section aria-label="L'assistant" className="animate-rise rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Sparkles className="size-4 text-accent" />
            L&apos;assistant
          </h3>
          <p role={carte.occupe === "resumer" ? "status" : undefined} className="mt-1 text-[13px] leading-relaxed text-ink-muted">
            {carte.occupe === "resumer"
              ? "Il lit l'avis en entier : comptez jusqu'à une minute."
              : carte.resume
                ? "Il a lu l'avis pour vous."
                : assistant?.fiche?.titre
                  ? `${assistant.fiche.pourQui ? `${assistant.fiche.pourQui}. ` : ""}Il peut aussi lire l'avis en entier : les lots, les pièces, les dates.`
                  : assistant?.enPreparation
                    ? "Il prépare l'explication de ce marché : elle s'affiche en haut dans un instant."
                    : "Il lit l'avis pour vous : de quoi il s'agit, comment l'offre est jugée, ce qu'il faut remettre."}
          </p>
          {assistant?.fiche?.titre ? <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">Le titre et l&apos;explication du haut sont de l&apos;assistant. Seul l&apos;avis officiel fait foi.</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {carte.resume ? null : (
            <Button icon={Sparkles} disabled={occupe} onClick={surResumer}>
              {carte.occupe === "resumer" ? "Lecture de l'avis…" : `Résumer · ${coutDuResume} crédits`}
            </Button>
          )}
          {surEcrire ? (
            <Button variant="ghost" icon={MailPlus} onClick={surEcrire}>
              Écrire à l&apos;acheteur
            </Button>
          ) : null}
        </div>
      </div>
      {refus ? <Refus texte={refus} /> : null}
      {carte.resume ? <Resume resume={carte.resume} /> : null}
    </section>
  );
}

/* ─────────────────────── L'acheteur et la concurrence ─────────────────────── */

/** Une ligne de chiffre : ce qu'on compte, et combien. */
function Compte({ quoi, combien }: { quoi: string; combien: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-muted">{quoi}</dt>
      <dd className="font-medium tabular-nums text-ink">{combien}</dd>
    </div>
  );
}

export function CarteDeLAcheteur({
  acheteur,
  gagnants,
  surGagnants,
  surDetail,
}: {
  acheteur: PhaseDeLAcheteur;
  gagnants: PhaseDesGagnantsCourts;
  /** La personne demande qui gagne dans son métier : c'est seulement alors qu'on le lit. */
  surGagnants: () => void;
  /** Ouvre le volet « L'acheteur », où tout est détaillé. */
  surDetail: () => void;
}) {
  const d = acheteur.phase === "pret" ? acheteur.d : null;
  const synthese = d?.synthese ?? null;
  const voisin = synthese?.voisin ?? null;
  const fiche = d?.fiche ?? null;
  const identite = fiche ? [fiche.forme, fiche.effectif, fiche.creation ? `depuis ${fiche.creation}` : ""].filter(Boolean).join(" · ") : "";
  // « D'habitude » ne se dit pas sur un ou deux lots : en dessous, la ligne se tait.
  const habitude = synthese?.offres && synthese.offres.sur >= LOTS_POUR_UNE_HABITUDE ? synthese.offres.mediane : null;

  return (
    <section aria-label="L'acheteur et la concurrence" className="animate-rise rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Building2 className="size-4 text-ink-muted" />
          L&apos;acheteur et la concurrence
        </h3>
        <Button variant="ghost" icon={ListTree} onClick={surDetail}>
          Tous ses marchés
        </Button>
      </div>

      {acheteur.phase === "chargement" ? (
        <div className="mt-3 grid gap-3 lg:grid-cols-2" aria-hidden="true">
          <div className="h-20 animate-pulse rounded-xl bg-surface-2" />
          <div className="h-20 animate-pulse rounded-xl bg-surface-2" />
        </div>
      ) : acheteur.phase === "panne" || !d ? (
        <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">Ses marchés passés n&apos;ont pas pu être lus pour l&apos;instant.</p>
      ) : (
        <div className="mt-2 grid gap-x-6 gap-y-3 lg:grid-cols-2">
          <div className="min-w-0">
            <p className="text-[13px] leading-relaxed text-ink">
              <span className="font-medium">{d.acheteur}</span>
              {identite ? <span className="text-ink-muted">{` — ${identite}`}</span> : null}
            </p>
            {synthese ? (
              <dl className="mt-2.5 space-y-1.5 text-[13px]">
                <Compte quoi="Marchés attribués en 3 ans" combien={String(synthese.total)} />
                {synthese.duMetier ? <Compte quoi="Dont du même métier que celui-ci" combien={String(synthese.duMetier.total)} /> : null}
                {habitude ? <Compte quoi="Offres reçues, d'habitude" combien={String(habitude)} /> : null}
              </dl>
            ) : (
              <p className="mt-2 text-[13px] text-ink-muted">Ses marchés attribués n&apos;ont pas pu être lus.</p>
            )}
          </div>
          {voisin ? (
            <a
              href={voisin.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block min-w-0 self-start rounded-xl bg-surface-2 px-3.5 py-2.5 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
            >
              <span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                {`Un marché voisin${moisEtAnnee(voisin.date) ? ` · ${moisEtAnnee(voisin.date)}` : ""}`}
                <ExternalLink className="size-3 shrink-0" />
              </span>
              <span className="mt-1 line-clamp-2 block text-[13px] leading-snug text-ink">{voisin.objet}</span>
              {voisin.lot ? <span className="mt-0.5 block truncate text-xs text-ink-muted">{`Lot : ${voisin.lot}`}</span> : null}
              <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px]">
                <span className="font-semibold tabular-nums text-ink">{voisin.montant}</span>
                <span className="inline-flex min-w-0 items-center gap-1 text-ink-muted">
                  <Trophy className="size-3.5 shrink-0 text-ink-faint" />
                  <span className="truncate">{voisin.titulaire}</span>
                </span>
                {voisin.offres ? <span className="text-ink-muted">{pluriel(voisin.offres, "offre")}</span> : null}
              </span>
            </a>
          ) : synthese ? (
            <p className="self-start rounded-xl bg-surface-2 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-muted">
              {synthese.duMetier === null ? "Ses marchés du même métier n'ont pas pu être lus." : "Aucun de ses marchés récents ne ressemble à celui-ci."}
            </p>
          ) : null}
        </div>
      )}

      {/* Qui gagne : la même lecture que l'onglet de la liste, en quatre noms — à la demande. */}
      <div className="mt-3.5 border-t border-line pt-3">
        {gagnants.phase === "repos" ? (
          <Button variant="ghost" icon={Trophy} onClick={surGagnants}>
            Qui gagne dans votre métier ?
          </Button>
        ) : (
          <>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Qui gagne dans votre métier</p>
            {gagnants.phase === "chargement" ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="status" aria-label="Lecture des résultats de marchés">
                {[7, 9, 6, 8].map((l, i) => (
                  <span key={i} className="h-6 animate-pulse rounded-full bg-surface-2" style={{ width: `${l}rem` }} />
                ))}
              </div>
            ) : gagnants.phase === "pret" && gagnants.noms.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {gagnants.noms.map((g) => (
                  <span key={g.nom} className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs text-ink-muted">
                    <span className="truncate">{g.nom}</span>
                    <span className="shrink-0 tabular-nums text-ink-faint">{`· ${pluriel(g.marches, "marché")}`}</span>
                  </span>
                ))}
              </div>
            ) : gagnants.phase === "indisponible" ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 text-[13px] text-ink-muted">Le BOAMP n&apos;a pas répondu.</p>
                <Button icon={RefreshCw} onClick={surGagnants}>
                  Réessayer
                </Button>
              </div>
            ) : (
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
                {gagnants.phase === "a-regler" ? "Réglez d'abord vos métiers et votre zone, dans la liste des marchés." : "Aucun résultat publié pour vos métiers depuis deux ans."}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
