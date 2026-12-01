"use client";

import { ArrowRight, Check, Clock, Hash, type LucideIcon } from "lucide-react";

import { Plaque } from "@/components/erp/carrosserie/plaque";
import {
  INFOS_ETAPE,
  LIBELLES_GENRE,
  chassisEnRetard,
  enRetard,
  etapesDe,
  joursSurParc,
  prochainGeste,
  titreDuDossier,
  type DossierCarrosserie,
  type Etape,
} from "@/lib/erp/carrosserie";
import type { DossierLu } from "@/lib/erp/carrosserie-api";

/**
 * Les pièces de l'écran des dossiers (17/10/2026, deuxième passe).
 *
 * « améliore encore l'interface fait pas très pro » (Matthias). La première
 * version empilait des tuiles de même poids — natures, six étapes, bandeau —
 * et ouvrait un dossier sur cinq pavés en dégradé : rien ne disait où regarder.
 * Ici, une HIÉRARCHIE : un sélecteur compact, une barre d'étapes où un zéro
 * s'efface, une liste en tableau au bureau ; pour un dossier, une frise
 * d'étapes, quatre chiffres clés et des onglets soulignés. La couleur ne dit
 * plus que l'étape (un point, une barre) et l'alerte (rouge).
 */

/** La couleur d'une étape, en point et en barre. Écrite en entier : Tailwind ne produit que les classes qu'il lit. */
export const TEINTE_ETAPE: Record<Etape, { point: string; texte: string; anneau: string }> = {
  reception: { point: "bg-sky-500", texte: "text-sky-700 dark:text-sky-300", anneau: "ring-sky-500/20" },
  expertise: { point: "bg-amber-500", texte: "text-amber-700 dark:text-amber-300", anneau: "ring-amber-500/20" },
  reparation: { point: "bg-violet-500", texte: "text-violet-700 dark:text-violet-300", anneau: "ring-violet-500/20" },
  pret: { point: "bg-emerald-500", texte: "text-emerald-700 dark:text-emerald-300", anneau: "ring-emerald-500/20" },
  restitue: { point: "bg-slate-400", texte: "text-slate-600 dark:text-slate-300", anneau: "ring-slate-400/20" },
  commande: { point: "bg-sky-500", texte: "text-sky-700 dark:text-sky-300", anneau: "ring-sky-500/20" },
  "attente-chassis": { point: "bg-amber-500", texte: "text-amber-700 dark:text-amber-300", anneau: "ring-amber-500/20" },
  fabrication: { point: "bg-violet-500", texte: "text-violet-700 dark:text-violet-300", anneau: "ring-violet-500/20" },
  controle: { point: "bg-emerald-500", texte: "text-emerald-700 dark:text-emerald-300", anneau: "ring-emerald-500/20" },
  livre: { point: "bg-slate-400", texte: "text-slate-600 dark:text-slate-300", anneau: "ring-slate-400/20" },
};

export function jourCourt(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00`)) : "—";
}

/** L'étape en pastille sobre : un point de couleur et le mot. */
export function PastilleEtape({ etape }: { etape: Etape }) {
  const t = TEINTE_ETAPE[etape];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold ${t.texte}`}>
      <span className={`size-1.5 rounded-full ${t.point}`} />
      {INFOS_ETAPE[etape].libelle}
    </span>
  );
}

/** Ce qui identifie le véhicule d'un coup d'œil : la plaque, à défaut le n° de série (machine, châssis neuf). */
export function Identite({ d, grande = false }: { d: DossierCarrosserie; grande?: boolean }) {
  if (d.vehicule.immatriculation || (!d.vehicule.vin && !d.fabrication.numeroSerie)) {
    return <Plaque immatriculation={d.vehicule.immatriculation} taille={grande ? "grande" : "normale"} />;
  }
  const n = d.nature === "fabrication" && d.fabrication.numeroSerie ? d.fabrication.numeroSerie : d.vehicule.vin;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface-2 font-mono font-semibold tracking-wide text-ink ${
        grande ? "px-2.5 py-1 text-base" : "px-1.5 py-px text-[12px]"
      }`}
    >
      <Hash className={grande ? "size-4 text-ink-faint" : "size-3 text-ink-faint"} />
      {n}
    </span>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LE PARC
// ════════════════════════════════════════════════════════════════════════════

/** Un sélecteur à deux ou trois choix, compact, comme ceux d'un système d'exploitation. */
export function Segments<T extends string>({
  valeur,
  choix,
  onChange,
  libelle,
}: {
  valeur: T;
  choix: readonly { id: T; libelle: string; nombre?: number; icone?: LucideIcon }[];
  onChange: (v: T) => void;
  libelle: string;
}) {
  return (
    <div role="tablist" aria-label={libelle} className="inline-flex max-w-full rounded-xl border border-line bg-surface-2 p-1">
      {choix.map((c) => {
        const actif = c.id === valeur;
        const Icone = c.icone;
        return (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={actif}
            onClick={() => onChange(c.id)}
            className={`inline-flex min-w-0 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-all duration-150 ${
              actif ? "bg-surface text-ink shadow-xs ring-1 ring-line" : "text-ink-muted hover:text-ink"
            }`}
          >
            {Icone ? <Icone className="size-4 shrink-0" /> : null}
            <span className="truncate">{c.libelle}</span>
            {c.nombre !== undefined ? (
              <span className={`rounded-md px-1.5 text-[11px] tabular-nums ${actif ? "bg-accent/10 text-accent" : "bg-line/60 text-ink-muted"}`}>{c.nombre}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export type FiltreParc = "parc" | Etape | "tous";

/**
 * La barre des étapes : « En cours » puis chaque étape, comptées. Un zéro
 * s'efface ; l'étape choisie se souligne de sa couleur. Elle défile à
 * l'horizontale au téléphone plutôt que de s'empiler sur trois lignes.
 */
export function BarreDesEtapes({
  nature,
  compte,
  enCours,
  enRetard: retards,
  filtre,
  onFiltre,
}: {
  nature: "reparation" | "fabrication";
  compte: Record<Etape, number>;
  enCours: number;
  enRetard: number;
  filtre: FiltreParc;
  onFiltre: (f: FiltreParc) => void;
}) {
  const segment = (id: FiltreParc, contenu: React.ReactNode, barre: string, vide: boolean) => {
    const actif = filtre === id;
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={actif}
        onClick={() => onFiltre(id)}
        className={`relative flex min-w-[7.5rem] flex-1 flex-col gap-0.5 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
          actif ? "bg-surface-2" : "hover:bg-surface-2/60"
        } ${vide && !actif ? "opacity-55" : ""}`}
      >
        {contenu}
        <span className={`absolute inset-x-3.5 bottom-0 h-0.5 rounded-full transition-opacity ${barre} ${actif ? "opacity-100" : "opacity-0"}`} />
      </button>
    );
  };
  return (
    <div role="tablist" aria-label="Étapes" className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 [scrollbar-width:none]">
      {segment(
        "parc",
        <>
          <span className="text-[12px] font-medium text-ink-muted">En cours</span>
          <span className="flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums text-ink">{enCours}</span>
            {retards > 0 ? <span className="text-[11px] font-semibold text-[var(--color-danger)]">{retards} en retard</span> : null}
          </span>
        </>,
        "bg-accent",
        false,
      )}
      <span aria-hidden="true" className="my-2 w-px shrink-0 bg-line" />
      {etapesDe(nature).map((e) =>
        segment(
          e,
          <>
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-muted">
              <span className={`size-1.5 rounded-full ${TEINTE_ETAPE[e].point}`} />
              <span className="truncate">{INFOS_ETAPE[e].libelle}</span>
            </span>
            <span className="text-xl font-semibold tabular-nums text-ink">{compte[e]}</span>
          </>,
          TEINTE_ETAPE[e].point,
          compte[e] === 0,
        ),
      )}
    </div>
  );
}

/** Où en est le dossier, en petits traits : un par étape de sa nature. */
function Avancement({ d }: { d: DossierCarrosserie }) {
  const etapes = etapesDe(d.nature);
  const i = etapes.indexOf(d.etape);
  return (
    <span className="flex gap-0.5" aria-hidden="true">
      {etapes.map((e, k) => (
        <span key={e} className={`h-1 w-3 rounded-full ${k < i ? "bg-ink/30" : k === i ? TEINTE_ETAPE[d.etape].point : "bg-line"}`} />
      ))}
    </span>
  );
}

function Delai({ d, aujourdhui }: { d: DossierCarrosserie; aujourdhui: string }) {
  const chassis = chassisEnRetard(d, aujourdhui);
  const retard = enRetard(d, aujourdhui);
  const jours = joursSurParc(d, aujourdhui);
  if (chassis) return <span className="font-semibold text-[var(--color-danger)]">Châssis {jourCourt(d.fabrication.chassisAttenduLe)}</span>;
  if (retard) return <span className="font-semibold text-[var(--color-danger)]">Promis {jourCourt(d.restitutionPrevue)}</span>;
  if (d.restitutionPrevue && jours !== null) {
    return (
      <span className="text-ink-muted">
        <span className="font-medium text-ink">{jours} j</span> · {jourCourt(d.restitutionPrevue)}
      </span>
    );
  }
  return <span className="text-ink-muted">{jours === null ? "—" : `${jours} j`}</span>;
}

function geste(d: DossierCarrosserie, aujourdhui: string): string {
  return chassisEnRetard(d, aujourdhui) ? "Relancer le fournisseur du châssis" : prochainGeste(d);
}

function sousTitre(lu: DossierLu): string {
  const d = lu.dossier;
  const plus = d.assurance.priseEnCharge && d.assurance.assureur ? d.assurance.assureur : d.nature === "reparation" && d.vehicule.genre !== "vl" ? LIBELLES_GENRE[d.vehicule.genre] : "";
  return plus;
}

/**
 * La liste du parc : un TABLEAU au bureau (on compare des lignes), des cartes
 * au téléphone (on touche un dossier). Une ligne en retard porte un liseré rouge.
 */
export function ListeDuParc({ dossiers, aujourdhui, onOuvrir }: { dossiers: readonly DossierLu[]; aujourdhui: string; onOuvrir: (nom: string) => void }) {
  return (
    <>
      <div className="hidden lg:block">
        <div className="grid grid-cols-[minmax(0,2.6fr)_minmax(0,1.3fr)_9.5rem_minmax(0,1.6fr)_8rem] gap-4 border-b border-line px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          <span>Véhicule</span>
          <span>Client</span>
          <span>Étape</span>
          <span>À faire</span>
          <span className="text-right">Délai</span>
        </div>
        <ul className="divide-y divide-line">
          {dossiers.map((lu) => {
            const d = lu.dossier;
            const retard = enRetard(d, aujourdhui);
            return (
              <li key={lu.nom}>
                <button
                  type="button"
                  onClick={() => onOuvrir(lu.nom)}
                  className={`group grid w-full grid-cols-[minmax(0,2.6fr)_minmax(0,1.3fr)_9.5rem_minmax(0,1.6fr)_8rem] items-center gap-4 border-l-2 px-5 py-3 text-left text-[13px] transition-colors hover:bg-surface-2/70 ${
                    retard ? "border-l-[var(--color-danger)]" : "border-l-transparent"
                  }`}
                >
                  <span className="flex min-w-0 flex-col items-start gap-1">
                    <span className="w-full truncate font-medium text-ink">{titreDuDossier(d)}</span>
                    <Identite d={d} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-ink">{lu.nomClient || "Sans client"}</span>
                    {sousTitre(lu) ? <span className="block truncate text-[12px] text-ink-muted">{sousTitre(lu)}</span> : null}
                  </span>
                  <span className="flex flex-col items-start gap-1.5">
                    <PastilleEtape etape={d.etape} />
                    <Avancement d={d} />
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-ink">
                    <ArrowRight className="size-3.5 shrink-0 text-ink-faint transition-colors group-hover:text-accent" />
                    <span className="truncate">{geste(d, aujourdhui)}</span>
                  </span>
                  <span className="text-right tabular-nums">
                    <Delai d={d} aujourdhui={aujourdhui} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <ul className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 lg:hidden">
        {dossiers.map((lu) => {
          const d = lu.dossier;
          const retard = enRetard(d, aujourdhui);
          return (
            // `min-w-0` : sans lui, un enfant de grille s'élargit à la longueur de son titre et la page déborde au téléphone.
            <li key={lu.nom} className="min-w-0">
              <button
                type="button"
                onClick={() => onOuvrir(lu.nom)}
                className={`flex h-full w-full flex-col gap-2.5 rounded-xl border bg-surface p-3.5 text-left transition-colors active:bg-surface-2 ${
                  retard ? "border-[var(--color-danger)]/50 border-l-4 border-l-[var(--color-danger)]" : "border-line"
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <Identite d={d} />
                  <PastilleEtape etape={d.etape} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">{titreDuDossier(d)}</span>
                  <span className="block truncate text-[12px] text-ink-muted">{[lu.nomClient || "Sans client", sousTitre(lu)].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-2.5 text-[12px]">
                  <span className="flex min-w-0 items-center gap-1.5 text-ink">
                    <ArrowRight className="size-3.5 shrink-0 text-accent" />
                    <span className="truncate">{geste(d, aujourdhui)}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 tabular-nums">
                    <Clock className="size-3.5 text-ink-faint" />
                    <Delai d={d} aujourdhui={aujourdhui} />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// UN DOSSIER
// ════════════════════════════════════════════════════════════════════════════

/**
 * La frise des étapes d'un dossier : des pastilles numérotées reliées par un
 * trait. Faite = coche ; en cours = la couleur de l'étape et un halo ; sautée
 * (l'expertise sans assurance) = barrée.
 */
export function Frise({ d }: { d: DossierCarrosserie }) {
  const etapes = etapesDe(d.nature);
  const ici = etapes.indexOf(d.etape);
  return (
    <ol className="flex items-start" aria-label="Étapes du dossier">
      {etapes.map((e, i) => {
        const faite = i < ici;
        const courante = i === ici;
        const sautee = e === "expertise" && !d.assurance.priseEnCharge;
        const t = TEINTE_ETAPE[e];
        return (
          <li key={e} className="relative flex min-w-0 flex-1 flex-col items-center" aria-current={courante ? "step" : undefined}>
            {i > 0 ? <span aria-hidden="true" className={`absolute top-3.5 right-1/2 h-0.5 w-full ${i <= ici ? "bg-ink/25" : "bg-line"}`} /> : null}
            <span
              className={`relative z-10 grid size-7 place-items-center rounded-full text-[12px] font-semibold transition-all ${
                faite
                  ? "bg-ink text-surface"
                  : courante
                    ? `${t.point} text-white ring-4 ${t.anneau}`
                    : sautee
                      ? "border-2 border-dashed border-line bg-surface text-ink-faint"
                      : "border-2 border-line bg-surface text-ink-faint"
              }`}
            >
              {faite ? <Check className="size-3.5" /> : i + 1}
            </span>
            <span
              className={`mt-1.5 w-full truncate px-0.5 text-center text-[11px] ${courante ? "font-semibold text-ink" : faite ? "text-ink-muted" : "text-ink-faint"} ${
                sautee ? "line-through" : ""
              }`}
            >
              {INFOS_ETAPE[e].libelle}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Des onglets soulignés, qui défilent au téléphone. */
export function Onglets<T extends string>({
  valeur,
  onglets,
  onChange,
}: {
  valeur: T;
  onglets: readonly { id: T; libelle: string; icone: LucideIcon; alerte?: boolean }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" aria-label="Parties du dossier" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1 [scrollbar-width:none]">
      {onglets.map((o) => {
        const actif = o.id === valeur;
        const Icone = o.icone;
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={actif}
            onClick={() => onChange(o.id)}
            className={`relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors ${
              actif ? "border-accent text-ink" : "border-transparent text-ink-muted hover:border-line-strong hover:text-ink"
            }`}
          >
            <Icone className={`size-4 ${actif ? "text-accent" : ""}`} />
            {o.libelle}
            {o.alerte ? <span className="size-1.5 rounded-full bg-[var(--color-warn)]" aria-label="à compléter" /> : null}
          </button>
        );
      })}
    </div>
  );
}
