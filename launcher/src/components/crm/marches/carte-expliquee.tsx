"use client";

import Link from "next/link";
import { ArrowRight, Building2, Handshake, MapPin, RotateCcw, TriangleAlert, X } from "lucide-react";

import { Echeance, Puce, type AnnonceAffichee, type EtatDeCarte } from "@/components/crm/marches/annonce-carte";
import { Button } from "@/components/erp/button";
import { Pastille } from "@/components/ia/connecteurs-kit";
import { echeance as echeanceEnMots, jourCourt, lieuDeLaCarte, marquesDeLAnnonce } from "@/lib/marches/affichage";
import { LIBELLES_DE_L_AVIS, faitsEnPuces, lotVise, type AvisPourVous, type Pertinence } from "@/lib/marches/fiche-type";

/**
 * La carte d'un marché EXPLIQUÉ — là où l'assistant est ouvert.
 *
 * Demandé par le propriétaire le 13/10/2026 : « il y a des projets mais je ne
 * comprends pas le but ». La carte d'avant titrait sur l'objet de l'avis, écrit
 * pour un juriste. Celle-ci dit, dans l'ordre où l'on décide :
 *
 *   1. est-ce MON métier ? (l'avis de l'assistant, et pourquoi) ;
 *   2. qu'est-ce qui s'achète ? (son titre, une phrase) ;
 *   3. combien, combien de temps, jugé sur quoi ? (lus de l'avis par le code) ;
 *   4. l'objet officiel, en petit : c'est lui qui fait foi.
 *
 * Tant que la fiche n'est pas écrite, la carte montre l'objet de l'avis — comme
 * avant — et les faits s'ils sont déjà lus. Elle ne propose pas « Résumer » :
 * l'explication est là ; le résumé détaillé reste dans le dossier.
 */

const TON_DE_L_AVIS: Record<AvisPourVous, "ok" | "info" | "neutre"> = { oui: "ok", "peut-etre": "info", non: "neutre" };

const TEINTES = {
  ok: "bg-emerald-50 text-emerald-700",
  warn: "bg-amber-50 text-amber-800",
  danger: "bg-rose-50 text-rose-700",
  neutral: "bg-surface-2 text-ink-muted",
} as const;

/** L'échéance en une ligne, pour un téléphone : en bloc à gauche, elle ne laissait qu'une demi-largeur à l'explication. */
function EcheanceEnBandeau({ jours, jour }: { jours: number | null; jour: string | null }) {
  const e = echeanceEnMots(jours);
  return (
    <span className={`inline-flex shrink-0 items-baseline gap-1.5 rounded-lg px-2.5 py-1 ${TEINTES[e.ton]}`}>
      <span className="text-sm font-semibold leading-tight tabular-nums">{e.texte}</span>
      {jourCourt(jour) ? <span className="text-[11px] leading-tight opacity-80">{jourCourt(jour)}</span> : null}
    </span>
  );
}

/** « Votre métier », et pourquoi en quelques mots. */
export function AvisDeLAssistant({ pertinence }: { pertinence: Pertinence }) {
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      <Pastille ton={TON_DE_L_AVIS[pertinence.avis]}>{LIBELLES_DE_L_AVIS[pertinence.avis]}</Pastille>
      {pertinence.raison ? <span className="min-w-0 text-xs leading-snug text-ink-muted">{pertinence.raison}</span> : null}
    </span>
  );
}

export function CarteExpliquee({
  annonce,
  etat,
  vue,
  nouveau = false,
  surSuivre,
  surEcarter,
  surRetablir,
}: {
  annonce: AnnonceAffichee;
  etat: EtatDeCarte;
  vue: "pour-vous" | "suivies" | "ecartees";
  /** Paru depuis la dernière visite de la personne : la carte le dit. */
  nouveau?: boolean;
  surSuivre: () => void;
  surEcarter: () => void;
  surRetablir: () => void;
}) {
  const fiche = annonce.fiche ?? null;
  const expliquee = Boolean(fiche?.titre);
  const titre = expliquee ? fiche!.titre : annonce.objet;

  // Écartée à l'instant : une ligne, et de quoi revenir en arrière sans chercher.
  if (etat.ecartee) {
    return (
      <div className="animate-fade flex items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-surface/60 px-4 py-3">
        <p className="min-w-0 truncate text-[13px] text-ink-muted">
          <span className="font-medium text-ink">Écarté</span>
          {` — ${titre}`}
        </p>
        <Button variant="ghost" icon={RotateCcw} onClick={surRetablir}>
          Annuler
        </Button>
      </div>
    );
  }

  const suivie = annonce.suivi?.etat === "suivie";
  const lieu = lieuDeLaCarte(annonce.lieux, annonce.departements.length);
  const occupe = Boolean(etat.occupe);
  const puces = fiche ? faitsEnPuces(fiche.faits) : [];
  // Lu dans l'objet par le code : l'explication de l'assistant décrit volontiers le projet entier, pour un avis qui
  // n'en relance qu'un lot. Dit seulement là où son titre a remplacé l'objet.
  const lot = expliquee ? lotVise(annonce.objet) : "";
  const marques = marquesDeLAnnonce(annonce);
  const dossier = `/crm/marches/${encodeURIComponent(annonce.id)}`;

  return (
    <article className="animate-rise rounded-2xl border border-line bg-surface p-4 transition-colors duration-150 hover:border-line-strong sm:p-5">
      <div className="flex gap-4">
        <div className="hidden sm:block">
          <Echeance jours={annonce.joursRestants} jour={annonce.jourLimite} />
        </div>
        <div className="min-w-0 flex-1">
          {/* Une seule rangée : sur un téléphone l'échéance y prend place (le bloc de gauche n'y est pas), puis l'avis de
              l'assistant et ce qui est arrivé à l'avis. Sans rien à y dire, elle n'existe que sur un téléphone. */}
          <div className={`mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 ${annonce.pertinence || nouveau || suivie || marques.length > 0 ? "" : "sm:hidden"}`}>
            <span className="sm:hidden">
              <EcheanceEnBandeau jours={annonce.joursRestants} jour={annonce.jourLimite} />
            </span>
            {annonce.pertinence ? <AvisDeLAssistant pertinence={annonce.pertinence} /> : null}
            {suivie ? <Pastille ton="ok">Suivi</Pastille> : null}
            {nouveau ? <Pastille ton="info">Nouveau</Pastille> : null}
            {/* Ce que l'acheteur a publié depuis : l'échéance affichée est déjà celle en vigueur. */}
            {marques.map((m) => (
              <Pastille key={m.texte} ton={m.ton}>
                {m.texte}
              </Pastille>
            ))}
          </div>
          {/* Le titre mène au dossier : tout ce que l'avis dit, et les étapes de la réponse. */}
          <h3 className="line-clamp-3 text-[15px] font-semibold leading-snug text-ink sm:line-clamp-2">
            <Link href={dossier} className="rounded-sm underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]">
              {titre}
            </Link>
          </h3>
          {expliquee && fiche!.enClair ? <p className="mt-1 text-[13px] leading-relaxed text-ink">{fiche!.enClair}</p> : null}
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-ink-muted">
            <span className="inline-flex min-w-0 items-center gap-1">
              <Building2 className="size-3.5 shrink-0 text-ink-faint" />
              <span className="truncate">{annonce.acheteur || "Acheteur non précisé"}</span>
            </span>
            {lieu ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 shrink-0 text-ink-faint" />
                {lieu}
              </span>
            ) : null}
          </p>
          {puces.length > 0 || lot ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {lot ? <Pastille ton="attention">{lot}</Pastille> : null}
              {puces.map((p, i) => (
                <Puce key={p} forte={i === 0 && Boolean(fiche?.faits.montant)}>
                  {p}
                </Puce>
              ))}
            </div>
          ) : null}
          {/* L'objet officiel, en petit : l'explication est de l'assistant, c'est l'avis qui fait foi. */}
          {expliquee ? <p className="mt-2 line-clamp-1 text-xs leading-relaxed text-ink-faint">{`L'avis dit : ${annonce.objet}`}</p> : null}
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {suivie ? (
          annonce.suivi?.affaire ? (
            <Link
              href={`/crm/affaires/${encodeURIComponent(annonce.suivi.affaire)}`}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Handshake className="size-4" />
              Ouvrir l&apos;affaire
            </Link>
          ) : null
        ) : vue === "ecartees" ? (
          <Button icon={RotateCcw} disabled={occupe} onClick={surRetablir}>
            Remettre dans la liste
          </Button>
        ) : (
          <Button icon={Handshake} disabled={occupe} onClick={surSuivre}>
            {etat.occupe === "suivre" ? "Création de l'affaire…" : "Suivre"}
          </Button>
        )}
        {vue === "pour-vous" && !suivie ? (
          <Button variant="ghost" icon={X} disabled={occupe} onClick={surEcarter}>
            Écarter
          </Button>
        ) : null}
        <Link href={dossier} className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium text-accent transition-colors hover:bg-accent-soft">
          Ouvrir le dossier
          <ArrowRight className="size-3.5" />
        </Link>
      </div>

      {etat.refus ? (
        <p role="alert" className="animate-fade mt-3 flex items-start gap-2 rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--color-danger)]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {etat.refus}
        </p>
      ) : null}
    </article>
  );
}
