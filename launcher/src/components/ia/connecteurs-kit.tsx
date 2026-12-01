"use client";

import { useRef, useState } from "react";
import { AlertCircle, Check, ChevronDown, Copy, Lock, Minus, type LucideIcon } from "lucide-react";

import { Button } from "@/components/erp/button";
import type { TonDeBranchement } from "@/lib/connecteurs/vue-densemble";

/**
 * Les pièces communes à l'écran des connecteurs.
 *
 * ── Le vocabulaire visuel de l'écran, depuis sa refonte du 07/10/2026 ───────
 *
 * « Plus jolie et surtout beaucoup plus simple à comprendre », a demandé
 * Matthias. L'écran parle désormais avec peu de signes, toujours les mêmes :
 *
 *   • une TUILE en dégradé par branchement — sa couleur le suit partout ;
 *   • une PASTILLE qui dit son état en un mot (vert : branché ; ambre : à
 *     vérifier ; bleu : quelque chose vous attend ; gris : rien encore) ;
 *   • un ROND qui se remplit pour tout ce qui se coche — plus facile à viser
 *     qu'une case de formulaire, et il répond au doigt ;
 *   • un REPLI « En savoir plus » pour ce qu'il faut pouvoir lire sans que
 *     cela encombre : les explications n'ont pas disparu, elles attendent.
 *
 * ⚠️  Les couleurs disent un ÉTAT ou une IDENTITÉ, jamais une décoration : le
 *     vert veut toujours dire « constaté », et l'accent reste réservé à
 *     l'action principale et à ce qui est sélectionné.
 */

export type Retour = { ton: "ok" | "erreur"; texte: string };

export const CLASSE_CHAMP =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent";

export const CLASSE_LIEN_BOUTON =
  "inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover";

/** L'anneau de focus d'un élément qui enveloppe une case cachée : la case reçoit le clavier, c'est l'enveloppe qui le montre. */
export const CLASSE_FOCUS_DEDANS =
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-accent)]";

/** Les dégradés des sept branchements. Écrits en entier : Tailwind ne produit que les classes qu'il lit. */
export const DEGRADES = {
  agenda: "bg-gradient-to-br from-amber-400 to-orange-500",
  rendezvous: "bg-gradient-to-br from-fuchsia-500 to-purple-600",
  contacts: "bg-gradient-to-br from-sky-400 to-blue-600",
  dossiers: "bg-gradient-to-br from-lime-400 to-green-600",
  salons: "bg-gradient-to-br from-violet-500 to-indigo-600",
  automatisations: "bg-gradient-to-br from-emerald-400 to-teal-600",
  documents: "bg-gradient-to-br from-rose-400 to-pink-600",
} as const;

export function Message({ retour }: { retour: Retour | undefined }) {
  if (!retour) return null;
  const ok = retour.ton === "ok";
  return (
    <p
      role={ok ? "status" : "alert"}
      className={`animate-rise flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm leading-relaxed text-ink ${
        ok ? "border-emerald-200 bg-emerald-50" : "border-[var(--color-danger)]/25 bg-[var(--color-danger-soft)]"
      }`}
    >
      {ok ? (
        <Check className="animate-rebond mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" strokeWidth={3} />
      ) : (
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
      )}
      <span>{retour.texte}</span>
    </p>
  );
}

/** Un lien à copier : le champ se sélectionne d'un clic, et le bouton copie quand le navigateur le permet. */
export function ChampACopier({ valeur, libelle }: { valeur: string; libelle: string }) {
  const champ = useRef<HTMLInputElement>(null);
  const [copie, setCopie] = useState(false);

  const copier = async () => {
    try {
      // ⚠️  Le presse-papiers n'existe que sur une page servie en https (ou en
      //     local). Ailleurs, on sélectionne le texte : la personne copie
      //     elle-même, et rien n'échoue en silence.
      await navigator.clipboard.writeText(valeur);
      setCopie(true);
      window.setTimeout(() => setCopie(false), 2500);
    } catch {
      champ.current?.select();
    }
  };

  return (
    <div className="flex gap-2">
      <input
        ref={champ}
        readOnly
        value={valeur}
        aria-label={libelle}
        onFocus={(e) => e.currentTarget.select()}
        className={`${CLASSE_CHAMP} min-w-0 font-mono text-[12px] text-ink-muted`}
      />
      <Button icon={copie ? Check : Copy} onClick={copier}>
        {copie ? "Copié" : "Copier"}
      </Button>
    </div>
  );
}

/** La tuile d'un branchement : son icône sur son dégradé. */
export function TuileDegrade({ degrade, icone: Icone, taille = "size-11" }: { degrade: string; icone: LucideIcon; taille?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid ${taille} shrink-0 place-items-center rounded-xl text-white shadow-[0_8px_18px_-10px_rgba(16,24,40,0.55)] transition-transform duration-200 ease-out group-hover:scale-[1.06] ${degrade}`}
    >
      <Icone className="size-5" />
    </span>
  );
}

const TONS: Record<TonDeBranchement, { fond: string; point: string }> = {
  ok: { fond: "bg-emerald-50 text-emerald-700", point: "bg-emerald-500" },
  info: { fond: "bg-blue-50 text-blue-700", point: "bg-blue-500" },
  attention: { fond: "bg-amber-50 text-amber-800", point: "bg-amber-500" },
  neutre: { fond: "bg-surface-2 text-ink-muted", point: "bg-ink-faint" },
  verrou: { fond: "bg-surface-2 text-ink-muted", point: "" },
};

/** Un état, en un mot et une couleur. */
export function Pastille({ ton, children }: { ton: TonDeBranchement; children: React.ReactNode }) {
  const t = TONS[ton];
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${t.fond}`}>
      {ton === "verrou" ? <Lock className="size-3 shrink-0" /> : <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${t.point}`} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

/**
 * Le rond d'une chose qui se coche. Il vit dans un parent `group` : survolé, il
 * prend la couleur de l'accent avant même d'être coché.
 */
export function CaseRonde({ etat }: { etat: "vide" | "coche" | "partiel" }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-150 ${
        etat === "vide" ? "border-line-strong bg-surface group-hover:border-[var(--color-accent)]" : "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
      }`}
    >
      {etat === "coche" ? <Check className="animate-rebond size-3.5" strokeWidth={3} /> : etat === "partiel" ? <Minus className="size-3.5" strokeWidth={3} /> : null}
    </span>
  );
}

/** La coche d'une réussite : un anneau qui s'élargit, un disque qui rebondit, un trait qui se dessine. Une fois. */
export function CocheAnimee() {
  return (
    <span className="relative grid size-10 shrink-0 place-items-center" aria-hidden="true">
      <span className="animate-onde absolute inset-0 rounded-full bg-[var(--color-ok)]/40" />
      <span className="animate-rebond relative grid size-10 place-items-center rounded-full bg-[var(--color-ok)] text-white">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" className="animate-trace" style={{ "--longueur": 20 } as React.CSSProperties} />
        </svg>
      </span>
    </span>
  );
}

/**
 * Ce qu'il faut pouvoir lire, sans que cela encombre : replié, un clic l'ouvre.
 *
 * Un `<details>` natif : il s'ouvre au clavier, se retrouve à la recherche dans
 * la page sur les navigateurs qui le permettent, et ne demande aucun état.
 */
export function Repli({ titre, children, ouvert = false }: { titre: string; children: React.ReactNode; ouvert?: boolean }) {
  return (
    <details className="group/repli" open={ouvert || undefined}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md text-[13px] font-medium text-ink-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
        {titre}
        <ChevronDown className="size-3.5 transition-transform duration-200 group-open/repli:rotate-180" />
      </summary>
      <div className="animate-fade mt-2.5">{children}</div>
    </details>
  );
}

/**
 * Une chose à cocher, présentée comme une carte qu'on touche n'importe où :
 * la case est là, mais cachée — c'est elle que le clavier et les lecteurs
 * d'écran rencontrent.
 */
export function CarteACocher({
  coche,
  surChangement,
  titre,
  detail,
  inactif = false,
}: {
  coche: boolean;
  surChangement: (coche: boolean) => void;
  titre: string;
  detail?: string;
  inactif?: boolean;
}) {
  return (
    <label
      className={`group flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150 ${CLASSE_FOCUS_DEDANS} ${
        inactif ? "cursor-not-allowed opacity-60" : "cursor-pointer"
      } ${coche ? "border-[var(--color-accent)]/40 bg-accent-soft/60" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2"}`}
    >
      <input type="checkbox" className="sr-only" checked={coche} disabled={inactif} onChange={(e) => surChangement(e.target.checked)} />
      <CaseRonde etat={coche ? "coche" : "vide"} />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{titre}</span>
        {detail ? <span className="block text-xs leading-relaxed text-ink-muted">{detail}</span> : null}
      </span>
    </label>
  );
}

/**
 * Une question posée EN PLACE avant un geste qui ne se défait pas — à la place
 * de la boîte de dialogue du navigateur, qui masque ce qu'on est en train de
 * confirmer et ne ressemble à rien du produit.
 */
export function QuestionEnPlace({
  question,
  precision,
  libelleOui,
  danger = false,
  occupe = false,
  surOui,
  surNon,
}: {
  question: string;
  precision?: string;
  libelleOui: string;
  danger?: boolean;
  occupe?: boolean;
  surOui: () => void;
  surNon: () => void;
}) {
  return (
    <div role="group" aria-label={question} className="animate-rise space-y-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3.5">
      <p className="text-sm font-semibold text-ink">{question}</p>
      {precision ? <p className="text-[13px] leading-relaxed text-ink-muted">{precision}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant={danger ? "danger" : "secondary"} disabled={occupe} onClick={surOui}>
          {libelleOui}
        </Button>
        <Button variant="ghost" disabled={occupe} onClick={surNon}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
