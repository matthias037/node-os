"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/erp/button";
import {
  executerEnSerie,
  resumerBilan,
  type BilanGroupe,
  type NomGroupe,
} from "@/lib/selection";

/**
 * Les briques d'une sélection multiple, partagées par toutes les listes du
 * produit : la case d'une ligne, la barre qui apparaît dès qu'une ligne est
 * cochée, la confirmation en place, et le geste qui s'exécute élément par
 * élément en annonçant « 7/20 ».
 *
 * ── Pourquoi une barre, et pas des boutons permanents ───────────────────────
 *
 * La barre n'existe QUE s'il y a une sélection. Présente en permanence, elle
 * occuperait une ligne sur l'écran de tous les jours pour ne rien dire — c'est
 * la convention de Gmail, de Notion et de Linear, et celle de notre messagerie.
 *
 * ── Pas de modale ───────────────────────────────────────────────────────────
 *
 * La confirmation s'ouvre EN PLACE, sous la barre : le client voit encore les
 * lignes cochées pendant qu'il confirme. Une modale les masquerait au moment
 * précis où il veut les vérifier.
 */

/** La case d'une ligne ou d'un en-tête : 36 px de cible, Maj+clic transmis. */
export function CaseSelection({
  coche,
  partiel = false,
  libelle,
  onChange,
}: {
  coche: boolean;
  /** L'en-tête quand une partie seulement des lignes visibles est cochée. */
  partiel?: boolean;
  libelle: string;
  /** Reçoit `true` si Maj était enfoncée : la sélection s'étend. */
  onChange: (etendre: boolean) => void;
}) {
  return (
    <label
      className="grid size-9 shrink-0 cursor-pointer select-none place-items-center"
      // La ligne qui porte cette case navigue au clic : cocher ne doit pas
      // ouvrir la fiche.
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={coche}
        aria-label={libelle}
        ref={(el) => {
          if (el) el.indeterminate = partiel && !coche;
        }}
        // `onClick` plutôt que `onChange` : lui seul porte la touche Maj.
        onChange={() => undefined}
        onClick={(e) => onChange(e.shiftKey)}
        className="size-4 cursor-pointer rounded border-line accent-[var(--color-accent)]"
      />
    </label>
  );
}

export interface AvancementGroupe {
  verbe: string;
  fait: number;
  total: number;
}

/**
 * L'état d'un geste groupé : l'avancement pendant, le bilan après.
 *
 * `lancer` exécute en série et rend le bilan, pour que l'appelant garde cochés
 * les refusés et recharge sa liste.
 */
export function useActionGroupee() {
  const [avancement, setAvancement] = useState<AvancementGroupe | null>(null);
  const [avis, setAvis] = useState<string | null>(null);

  async function lancer(
    ids: readonly string[],
    operation: (id: string) => Promise<void>,
    mots: { verbe: string; nom: NomGroupe; participe: string; suite?: string },
  ): Promise<BilanGroupe> {
    setAvis(null);
    setAvancement({ verbe: mots.verbe, fait: 0, total: ids.length });
    try {
      const bilan = await executerEnSerie(ids, operation, (fait, total) =>
        setAvancement({ verbe: mots.verbe, fait, total }),
      );
      setAvis(resumerBilan(bilan, mots.nom, mots.participe, mots.suite));
      return bilan;
    } finally {
      setAvancement(null);
    }
  }

  return { avancement, avis, poserAvis: setAvis, fermerAvis: () => setAvis(null), lancer };
}

/** « 3 pistes sélectionnées ». */
export function libelleSelection(nombre: number, nom: NomGroupe): string {
  const accord = `sélectionné${nom.feminin ? "e" : ""}${nombre > 1 ? "s" : ""}`;
  return `${nombre} ${nombre > 1 ? nom.des : nom.un} ${accord}`;
}

export function BarreSelection({
  nombre,
  nom,
  onVider,
  avancement,
  avis,
  onFermerAvis,
  actions,
  panneau,
}: {
  nombre: number;
  nom: NomGroupe;
  onVider: () => void;
  avancement: AvancementGroupe | null;
  avis: string | null;
  onFermerAvis: () => void;
  /** Les boutons du geste — masqués pendant l'exécution. */
  actions?: React.ReactNode;
  /** La confirmation ou les paramètres du geste en cours de préparation. */
  panneau?: React.ReactNode;
}) {
  if (nombre === 0 && !avis) return null;
  return (
    <div
      role="region"
      aria-label="Actions sur la sélection"
      className="animate-rise border-b border-line bg-accent-soft/40"
    >
      {nombre > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5">
          <span className="text-[13px] font-medium tabular-nums text-ink">
            {libelleSelection(nombre, nom)}
          </span>
          <button
            type="button"
            onClick={onVider}
            disabled={Boolean(avancement)}
            className="text-[13px] text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
          >
            Tout désélectionner
          </button>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {avancement ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 text-[13px] tabular-nums text-ink-muted"
              >
                <Loader2 className="size-4 animate-spin" />
                {avancement.verbe} {avancement.fait}/{avancement.total}…
              </span>
            ) : (
              actions
            )}
          </div>
        </div>
      ) : null}
      {panneau && nombre > 0 ? (
        <div className="border-t border-line px-4 py-3 sm:px-5">{panneau}</div>
      ) : null}
      {avis ? (
        <p
          role="status"
          className="flex items-start gap-2 border-t border-line px-4 py-2 text-[13px] text-ink sm:px-5"
        >
          <span className="min-w-0 flex-1">{avis}</span>
          <button
            type="button"
            onClick={onFermerAvis}
            aria-label="Fermer ce message"
            className="shrink-0 rounded-md p-0.5 text-ink-faint hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </p>
      ) : null}
    </div>
  );
}

/** La question posée en place avant un geste qui ne se défait pas. */
export function ConfirmationGroupee({
  question,
  precision,
  libelleConfirmer,
  danger = false,
  enCours = false,
  pret = true,
  onConfirmer,
  onRenoncer,
  children,
}: {
  question: string;
  precision?: string;
  libelleConfirmer: string;
  danger?: boolean;
  enCours?: boolean;
  /** Faux tant qu'un paramètre du geste manque. */
  pret?: boolean;
  onConfirmer: () => void;
  onRenoncer: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[13px] font-medium text-ink">{question}</p>
      {precision ? <p className="text-[13px] leading-relaxed text-ink-muted">{precision}</p> : null}
      {children}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={danger ? "danger" : "secondary"}
          disabled={enCours || !pret}
          onClick={onConfirmer}
        >
          {libelleConfirmer}
        </Button>
        <Button variant="ghost" disabled={enCours} onClick={onRenoncer}>
          Renoncer
        </Button>
      </div>
    </div>
  );
}
