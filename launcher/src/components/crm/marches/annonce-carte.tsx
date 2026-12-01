"use client";

import Link from "next/link";
import { ArrowRight, Building2, Handshake, MapPin, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Pastille } from "@/components/ia/connecteurs-kit";
import { echeance, familleCourte, jourCourt, lieuDeLaCarte, marquesDeLAnnonce, type Ton } from "@/lib/marches/affichage";
import { LIBELLES_DES_TYPES, type TypeDeMarche } from "@/lib/marches/profil";
import type { FicheDeMarche, Pertinence } from "@/lib/marches/fiche-type";
import type { ResumeDAvis } from "@/lib/marches/resume-type";
import type { AnnonceNotee } from "@/lib/marches/tri";

export interface AnnonceAffichee extends AnnonceNotee {
  suivi: { etat: "suivie" | "ecartee"; affaire: string | null } | null;
  /** Ce que l'assistant a écrit de ce marché, là où il est ouvert : `null` tant que ce n'est pas écrit, absent ailleurs. */
  fiche?: FicheDeMarche | null;
  /** « Votre métier ? » — `null` tant que ce n'est pas jugé, absent là où l'assistant n'est pas ouvert. */
  pertinence?: Pertinence | null;
}

/** Ce qui se passe sur UNE carte : un geste en cours, un refus, un résumé reçu. */
export interface EtatDeCarte {
  occupe?: "suivre" | "resumer" | "ecarter";
  refus?: string;
  resume?: ResumeDAvis;
  /** Vient d'être écartée : la carte se réduit à une ligne, avec de quoi revenir en arrière. */
  ecartee?: boolean;
}

const TEINTES: Record<Ton, string> = {
  ok: "bg-emerald-50 text-emerald-700",
  warn: "bg-amber-50 text-amber-800",
  danger: "bg-rose-50 text-rose-700",
  neutral: "bg-surface-2 text-ink-muted",
};

/** L'échéance, en gros : c'est la première chose qu'on regarde d'un appel d'offres. */
export function Echeance({ jours, jour }: { jours: number | null; jour: string | null }) {
  const e = echeance(jours);
  return (
    <div className={`flex w-[4.5rem] shrink-0 flex-col items-center justify-center self-start rounded-xl px-2 py-2.5 text-center ${TEINTES[e.ton]}`}>
      <span className="text-[15px] font-semibold leading-tight tabular-nums">{e.texte}</span>
      {jourCourt(jour) ? <span className="mt-0.5 text-[11px] leading-tight opacity-80">{jourCourt(jour)}</span> : null}
    </div>
  );
}

export function Puce({ children, forte = false }: { children: React.ReactNode; forte?: boolean }) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-xs font-medium ${
        forte ? "bg-accent-soft text-accent-strong" : "border border-line bg-surface text-ink-muted"
      }`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

function Rubrique({ titre, lignes, ton = "neutre" }: { titre: string; lignes: string[]; ton?: "neutre" | "attention" }) {
  if (lignes.length === 0) return null;
  return (
    <div>
      <h4 className={`text-[11px] font-semibold uppercase tracking-wider ${ton === "attention" ? "text-amber-800" : "text-ink-faint"}`}>{titre}</h4>
      <ul className="mt-1 space-y-1">
        {lignes.map((l, i) => (
          <li key={i} className="text-[13px] leading-relaxed text-ink">
            {l}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Le résumé rendu par l'assistant : six rubriques, et seulement celles que l'avis remplit. */
export function Resume({ resume }: { resume: ResumeDAvis }) {
  return (
    <div className="animate-rise mt-3 space-y-3 rounded-xl bg-surface-2 px-4 py-3.5">
      <p className="text-sm leading-relaxed text-ink">{resume.enBref}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Rubrique titre="Lots" lignes={resume.lots} />
        <Rubrique titre="Comment l'offre est jugée" lignes={resume.criteres} />
        <Rubrique titre="À remettre" lignes={resume.aRemettre} />
        <Rubrique titre="Dates" lignes={resume.dates} />
        <Rubrique titre="Montant" lignes={resume.montant ? [resume.montant] : []} />
        <Rubrique titre="Durée" lignes={resume.duree ? [resume.duree] : []} />
      </div>
      <Rubrique titre="À surveiller" lignes={resume.aSurveiller} ton="attention" />
      <p className="text-[11px] leading-relaxed text-ink-faint">Résumé par l&apos;assistant. Seul l&apos;avis officiel fait foi.</p>
    </div>
  );
}

export function CarteDAnnonce({
  annonce,
  etat,
  vue,
  nouveau = false,
  coutDuResume,
  surSuivre,
  surResumer,
  surEcarter,
  surRetablir,
}: {
  annonce: AnnonceAffichee;
  etat: EtatDeCarte;
  vue: "pour-vous" | "suivies" | "ecartees";
  /** Paru depuis la dernière visite de la personne : la carte le dit. */
  nouveau?: boolean;
  coutDuResume: number;
  surSuivre: () => void;
  surResumer: () => void;
  surEcarter: () => void;
  surRetablir: () => void;
}) {
  // Écartée à l'instant : une ligne, et de quoi revenir en arrière sans chercher.
  if (etat.ecartee) {
    return (
      <div className="animate-fade flex items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-surface/60 px-4 py-3">
        <p className="min-w-0 truncate text-[13px] text-ink-muted">
          <span className="font-medium text-ink">Écarté</span>
          {` — ${annonce.objet}`}
        </p>
        <Button variant="ghost" icon={RotateCcw} onClick={surRetablir}>
          Annuler
        </Button>
      </div>
    );
  }

  const suivie = annonce.suivi?.etat === "suivie";
  const autres = annonce.descripteurs.length - annonce.metiersReconnus.length;
  const lieu = lieuDeLaCarte(annonce.lieux, annonce.departements.length);
  const occupe = Boolean(etat.occupe);

  return (
    <article className="animate-rise rounded-2xl border border-line bg-surface p-4 transition-colors duration-150 hover:border-line-strong sm:p-5">
      <div className="flex gap-3.5 sm:gap-4">
        <Echeance jours={annonce.joursRestants} jour={annonce.jourLimite} />
        <div className="min-w-0 flex-1">
          {/* Le titre mène au dossier : tout ce que l'avis dit, et les étapes de la réponse. */}
          <h3 className="line-clamp-3 text-sm font-semibold leading-snug text-ink sm:line-clamp-2">
            <Link href={`/crm/marches/${encodeURIComponent(annonce.id)}`} className="rounded-sm underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]">
              {annonce.objet}
            </Link>
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-ink-muted">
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
          <div className="mt-2 flex flex-wrap gap-1.5">
            {nouveau ? <Pastille ton="info">Nouveau</Pastille> : null}
            {annonce.metiersReconnus.map((m) => (
              <Puce key={m} forte>
                {m}
              </Puce>
            ))}
            {autres > 0 ? <Puce>{`+ ${autres} autre${autres > 1 ? "s" : ""} métier${autres > 1 ? "s" : ""}`}</Puce> : null}
            {annonce.types.map((t) => (
              <Puce key={t}>{LIBELLES_DES_TYPES[t as TypeDeMarche] ?? t}</Puce>
            ))}
            {annonce.famille ? <Puce>{familleCourte(annonce.famille)}</Puce> : null}
            {/* Ce que l'acheteur a publié depuis : l'échéance à gauche est déjà celle en vigueur. */}
            {marquesDeLAnnonce(annonce).map((m) => (
              <Pastille key={m.texte} ton={m.ton}>
                {m.texte}
              </Pastille>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {suivie ? (
          <>
            <Pastille ton="ok">Suivi</Pastille>
            {annonce.suivi?.affaire ? (
              <Link
                href={`/crm/affaires/${encodeURIComponent(annonce.suivi.affaire)}`}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <Handshake className="size-4" />
                Ouvrir l&apos;affaire
              </Link>
            ) : null}
          </>
        ) : vue === "ecartees" ? (
          <Button icon={RotateCcw} disabled={occupe} onClick={surRetablir}>
            Remettre dans la liste
          </Button>
        ) : (
          <Button icon={Handshake} disabled={occupe} onClick={surSuivre} visite="marches-suivre">
            {etat.occupe === "suivre" ? "Création de l'affaire…" : "Suivre"}
          </Button>
        )}
        {etat.resume ? null : (
          <Button variant="ghost" icon={Sparkles} disabled={occupe} onClick={surResumer}>
            {etat.occupe === "resumer" ? "Lecture de l'avis…" : `Résumer · ${coutDuResume} crédits`}
          </Button>
        )}
        {vue === "pour-vous" && !suivie ? (
          <Button variant="ghost" icon={X} disabled={occupe} onClick={surEcarter}>
            Écarter
          </Button>
        ) : null}
        <Link
          href={`/crm/marches/${encodeURIComponent(annonce.id)}`}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium text-accent transition-colors hover:bg-accent-soft"
        >
          Ouvrir le dossier
          <ArrowRight className="size-3.5" />
        </Link>
      </div>

      {/* Mesuré sur le vrai modèle : vingt à quarante secondes. Un bouton grisé sans un mot se lit comme une panne. */}
      {etat.occupe === "resumer" ? (
        <p role="status" className="animate-fade mt-3 text-[13px] leading-relaxed text-ink-muted">
          L&apos;assistant lit l&apos;avis en entier : comptez jusqu&apos;à une minute.
        </p>
      ) : null}
      {etat.refus ? (
        <p role="alert" className="animate-fade mt-3 flex items-start gap-2 rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--color-danger)]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {etat.refus}
        </p>
      ) : null}
      {etat.resume ? <Resume resume={etat.resume} /> : null}
    </article>
  );
}
