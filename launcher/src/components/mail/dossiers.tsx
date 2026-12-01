"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, FolderPlus, Pencil, Trash2, X } from "lucide-react";

/**
 * Les dossiers de la messagerie, à l'écran (18/10/2026).
 *
 * Trois morceaux : créer un dossier (dans le rail), l'en-tête d'un dossier
 * ouvert (renommer, supprimer), et le menu « Ranger dans un dossier » de la
 * barre de sélection. Les droits sont vérifiés par le serveur
 * (`lib/mail/dossiers.ts`) : l'écran ne fait que proposer.
 */

export interface DossierAffiche {
  id: string;
  nom: string;
  boiteId: string;
  boiteLibelle: string;
}

async function envoyer(corps: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch("/api/mail/dossiers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(typeof d.error === "string" ? d.error : "Le serveur a refusé.");
  return d;
}

const champ =
  "w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent";

/** « + Nouveau dossier », dans le rail. */
export function NouveauDossier({
  boites,
  boiteParDefaut,
}: {
  boites: { id: string; libelle: string }[];
  boiteParDefaut: string | null;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("");
  const [boite, setBoite] = useState(boiteParDefaut ?? boites[0]?.id ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [, demarrer] = useTransition();

  if (boites.length === 0) return null;

  if (!ouvert) {
    return (
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-ink/75 transition-colors hover:bg-surface hover:text-ink"
      >
        <FolderPlus className="size-4 shrink-0" />
        Nouveau dossier
      </button>
    );
  }

  async function creer() {
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      const d = (await envoyer({ geste: "creer", boite, nom })) as { dossier?: { id: string } };
      setOuvert(false);
      setNom("");
      if (d.dossier) demarrer(() => router.push(`/mail?vue=dossier&dossier=${encodeURIComponent(d.dossier!.id)}`));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "La création a échoué.");
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void creer();
      }}
      className="space-y-1.5 rounded-lg bg-surface p-2 ring-1 ring-line-strong"
    >
      <input
        autoFocus
        value={nom}
        onChange={(e) => setNom(e.target.value)}
        maxLength={60}
        placeholder="Nom du dossier"
        aria-label="Nom du nouveau dossier"
        className={champ}
      />
      {boites.length > 1 ? (
        <select value={boite} onChange={(e) => setBoite(e.target.value)} aria-label="Boîte du dossier" className={champ}>
          {boites.map((b) => (
            <option key={b.id} value={b.id}>
              Dans {b.libelle}
            </option>
          ))}
        </select>
      ) : null}
      {erreur ? <p className="text-[11px] text-[var(--color-danger)]">{erreur}</p> : null}
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => {
            setOuvert(false);
            setErreur(null);
          }}
          className="rounded-md px-2 py-1 text-[12px] text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          Annuler
        </button>
        <button
          type="submit"
          disabled={enCours || !nom.trim()}
          className="rounded-md bg-accent px-2.5 py-1 text-[12px] font-semibold text-accent-ink disabled:opacity-50"
        >
          {enCours ? "Création…" : "Créer"}
        </button>
      </div>
      <p className="text-[10.5px] leading-snug text-ink-muted">
        Partagé avec ceux qui lisent cette boîte. Visible dans NØDE OS seulement, pas dans Gmail ni Outlook.
      </p>
    </form>
  );
}

/** L'en-tête d'un dossier ouvert : son nom, le renommer, le supprimer. */
export function EnteteDossier({ dossier }: { dossier: { id: string; nom: string; boiteLibelle: string } }) {
  const router = useRouter();
  const [mode, setMode] = useState<"repos" | "renommer" | "supprimer">("repos");
  const [nom, setNom] = useState(dossier.nom);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [, demarrer] = useTransition();

  async function agir(corps: Record<string, unknown>, apres: () => void) {
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      await envoyer(corps);
      apres();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Le geste a échoué.");
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="border-b border-line px-3 py-2">
      {mode === "renommer" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void agir({ geste: "renommer", id: dossier.id, nom }, () => {
              setMode("repos");
              demarrer(() => router.refresh());
            });
          }}
          className="flex items-center gap-1.5"
        >
          <input
            autoFocus
            // Le nom actuel est sélectionné d'office : on tape le nouveau
            // par-dessus, sans avoir à l'effacer.
            onFocus={(e) => e.currentTarget.select()}
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            maxLength={60}
            aria-label="Nouveau nom"
            className={champ}
          />
          <button type="submit" disabled={enCours || !nom.trim()} aria-label="Enregistrer le nom" className="grid size-7 shrink-0 place-items-center rounded-md bg-accent text-accent-ink disabled:opacity-50">
            <Check className="size-3.5" />
          </button>
          <button type="button" onClick={() => setMode("repos")} aria-label="Annuler" className="grid size-7 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-surface-2">
            <X className="size-3.5" />
          </button>
        </form>
      ) : mode === "supprimer" ? (
        <div className="space-y-1.5">
          <p className="text-[12px] text-ink">
            {`Supprimer « ${dossier.nom} » ? Ses messages reviennent dans la boîte de réception ; aucun n'est effacé.`}
          </p>
          <div className="flex justify-end gap-1">
            <button type="button" onClick={() => setMode("repos")} className="rounded-md px-2 py-1 text-[12px] text-ink-muted hover:bg-surface-2">
              Annuler
            </button>
            <button
              type="button"
              disabled={enCours}
              onClick={() =>
                void agir({ geste: "supprimer", id: dossier.id }, () => demarrer(() => router.push("/mail")))
              }
              className="rounded-md bg-[var(--color-danger)] px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-50"
            >
              {enCours ? "Suppression…" : "Supprimer le dossier"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-ink">{dossier.nom}</p>
            <p className="truncate text-[11px] text-ink-muted">Dossier de {dossier.boiteLibelle}</p>
          </div>
          <button type="button" onClick={() => setMode("renommer")} title="Renommer le dossier" aria-label="Renommer le dossier" className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink">
            <Pencil className="size-3.5" />
          </button>
          <button type="button" onClick={() => setMode("supprimer")} title="Supprimer le dossier" aria-label="Supprimer le dossier" className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]">
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )}
      {erreur ? <p className="mt-1 text-[11px] text-[var(--color-danger)]">{erreur}</p> : null}
    </div>
  );
}

/**
 * Le choix du dossier, sous la barre de sélection. Un message n'entre que dans
 * un dossier de SA boîte : le serveur écarte les autres et le dit.
 */
export function ChoixDossier({
  dossiers,
  dansUnDossier,
  enCours,
  onChoisir,
}: {
  dossiers: DossierAffiche[];
  /** Dans un dossier ouvert : on propose aussi d'en SORTIR. */
  dansUnDossier: boolean;
  enCours: boolean;
  onChoisir: (dossier: DossierAffiche | null) => void;
}) {
  const plusieursBoites = new Set(dossiers.map((d) => d.boiteId)).size > 1;
  return (
    <div className="flex flex-wrap gap-1 border-b border-line px-3 py-2">
      {dossiers.length === 0 ? (
        <p className="text-[11px] text-ink-muted">Aucun dossier : créez-en un dans la colonne de gauche.</p>
      ) : (
        dossiers.map((d) => (
          <button
            key={d.id}
            type="button"
            disabled={enCours}
            onClick={() => onChoisir(d)}
            className="max-w-full rounded-full border border-line-strong bg-surface px-2.5 py-1 text-left text-[12px] font-medium text-ink transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
          >
            <span className="block truncate">
              {d.nom}
              {plusieursBoites ? <span className="font-normal text-ink-muted"> · {d.boiteLibelle}</span> : null}
            </span>
          </button>
        ))
      )}
      {dansUnDossier ? (
        <button
          type="button"
          disabled={enCours}
          onClick={() => onChoisir(null)}
          className="rounded-full px-2.5 py-1 text-[12px] font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
        >
          Retirer du dossier
        </button>
      ) : null}
    </div>
  );
}
