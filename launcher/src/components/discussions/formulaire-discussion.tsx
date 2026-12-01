"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Archive, Check, FolderKanban, Search, Users } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { appeler } from "@/lib/discussions/client";
import type { Membre, ProjetVerifie, Salon } from "@/lib/discussions/depot";
import { LONGUEUR_TITRE_MAX } from "@/lib/discussions/participants";

/**
 * Ouvrir ou régler une discussion : un nom, un projet, des personnes.
 *
 * « Avec une interface simple » (Matthias, 23/10/2026) : trois champs, rien
 * d'autre. Les rôles et les droits fins de la version façon Discord ne sont
 * plus montrés : une discussion est à toute l'équipe, ou aux personnes cochées.
 */

export function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  return ((mots[0]?.[0] ?? "?") + (mots.length > 1 ? mots[mots.length - 1][0] : "")).toUpperCase();
}

export function teinte(texte: string): number {
  let h = 0;
  for (const c of texte) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function Pastille({ nom, taille = "size-8" }: { nom: string; taille?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid ${taille} shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white ring-2 ring-surface`}
      style={{ background: `hsl(${teinte(nom)} 55% 48%)` }}
    >
      {initiales(nom)}
    </span>
  );
}

export function FormulaireDiscussion({
  membres,
  moi,
  salon,
  onFermer,
  onEnregistre,
  onArchive,
}: {
  membres: Membre[];
  moi: string;
  /** Absent : une nouvelle discussion. */
  salon?: Salon;
  onFermer: () => void;
  onEnregistre: (salon: Salon) => void;
  onArchive?: () => void;
}) {
  const [titre, setTitre] = useState(salon?.titre ?? "");
  const [projet, setProjet] = useState<string>(salon?.projet?.id ?? "");
  const [projets, setProjets] = useState<ProjetVerifie[] | null>(null);
  const [touteLEquipe, setTouteLEquipe] = useState(salon ? salon.participants === null : false);
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set(salon?.participants ?? [moi]));
  const [recherche, setRecherche] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [confirmerArchive, setConfirmerArchive] = useState(false);

  useEffect(() => {
    let vivant = true;
    appeler<{ projets: ProjetVerifie[] }>("/api/discussions/projets")
      .then((r) => vivant && setProjets(r.projets))
      .catch(() => vivant && setProjets([]));
    return () => {
      vivant = false;
    };
  }, []);

  // Le projet déjà posé reste choisissable, même s'il a été clos depuis.
  const options = useMemo(() => {
    const liste = projets ?? [];
    return salon?.projet && !liste.some((p) => p.id === salon.projet!.id) ? [salon.projet, ...liste] : liste;
  }, [projets, salon]);

  const visibles = membres.filter((m) => m.nom.toLowerCase().includes(recherche.trim().toLowerCase()));

  function basculer(id: string) {
    if (id === moi && !salon) return; // On est toujours dans sa propre discussion.
    setChoisis((avant) => {
      const apres = new Set(avant);
      if (apres.has(id)) apres.delete(id);
      else apres.add(id);
      return apres;
    });
  }

  async function enregistrer(e: FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const corps = { titre, projet: projet || null, participants: touteLEquipe ? null : [...choisis] };
    try {
      const { salon: enregistre } = salon
        ? await appeler<{ salon: Salon }>(`/api/discussions/salons/${salon.id}`, { method: "PATCH", corps })
        : await appeler<{ salon: Salon }>("/api/discussions/salons", { method: "POST", corps });
      onEnregistre(enregistre);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "La discussion n'a pas pu être enregistrée.");
    } finally {
      setEnvoi(false);
    }
  }

  async function archiver() {
    if (!salon) return;
    setEnvoi(true);
    try {
      await appeler(`/api/discussions/salons/${salon.id}`, { method: "DELETE" });
      onArchive?.();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "La discussion n'a pas pu être archivée.");
      setEnvoi(false);
    }
  }

  const pret = titre.trim().length > 0 && (touteLEquipe || choisis.size > 0);

  return (
    <Sheet open onClose={onFermer} title={salon ? "Régler la discussion" : "Nouvelle discussion"}>
      <form onSubmit={(e) => void enregistrer(e)} className="space-y-5">
        <div>
          <label htmlFor="discussion-titre" className="block text-[13px] font-medium text-ink">
            Nom
          </label>
          <input
            id="discussion-titre"
            value={titre}
            autoFocus={!salon}
            onChange={(e) => setTitre(e.target.value)}
            maxLength={LONGUEUR_TITRE_MAX}
            placeholder="Chantier Dupont — toiture"
            className="mt-1 w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[14px] text-ink outline-none focus:border-accent"
          />
        </div>

        {options.length > 0 ? (
          <div>
            <label htmlFor="discussion-projet" className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
              <FolderKanban className="size-3.5 text-ink-muted" />
              Projet <span className="font-normal text-ink-muted">(facultatif)</span>
            </label>
            <select
              id="discussion-projet"
              value={projet}
              onChange={(e) => setProjet(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[14px] text-ink outline-none focus:border-accent"
            >
              <option value="">Aucun projet</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.libelle}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Users className="size-3.5 text-ink-muted" />
            Personnes
          </p>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
            {[
              { valeur: false, libelle: "Je choisis" },
              { valeur: true, libelle: "Toute l'équipe" },
            ].map((o) => (
              <button
                key={o.libelle}
                type="button"
                onClick={() => setTouteLEquipe(o.valeur)}
                aria-pressed={touteLEquipe === o.valeur}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  touteLEquipe === o.valeur ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"
                }`}
              >
                {o.libelle}
              </button>
            ))}
          </div>

          {!touteLEquipe ? (
            <div className="rounded-xl border border-line">
              {membres.length > 6 ? (
                <div className="flex items-center gap-2 border-b border-line px-3 py-2">
                  <Search className="size-3.5 text-ink-faint" />
                  <input
                    value={recherche}
                    onChange={(e) => setRecherche(e.target.value)}
                    placeholder="Chercher une personne"
                    aria-label="Chercher une personne"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-faint"
                  />
                </div>
              ) : null}
              <ul className="max-h-64 overflow-y-auto p-1">
                {visibles.map((m) => {
                  const coche = choisis.has(m.id);
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => basculer(m.id)}
                        aria-pressed={coche}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
                      >
                        <Pastille nom={m.nom} />
                        <span className="min-w-0 flex-1 truncate text-[14px] text-ink">
                          {m.nom}
                          {m.id === moi ? <span className="text-ink-muted"> (vous)</span> : null}
                        </span>
                        <span
                          className={`grid size-5 place-items-center rounded-full border transition-colors ${
                            coche ? "border-accent bg-accent text-white" : "border-line-strong"
                          }`}
                        >
                          {coche ? <Check className="size-3" strokeWidth={3} /> : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          <p className="text-[12px] text-ink-muted">Le Dirigeant voit toutes les discussions de l&apos;entreprise.</p>
        </div>

        {erreur ? (
          <p role="alert" className="text-[13px] text-danger">
            {erreur}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={envoi || !pret}
          className="w-full rounded-xl bg-accent px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
        >
          {envoi ? "Enregistrement…" : salon ? "Enregistrer" : "Ouvrir la discussion"}
        </button>

        {salon && onArchive ? (
          confirmerArchive ? (
            <div role="alert" className="flex flex-wrap items-center justify-center gap-3 text-[13px]">
              <span className="text-ink">Archiver ? Elle disparaît de la liste, ses messages restent gardés.</span>
              <button type="button" onClick={() => void archiver()} className="font-semibold text-danger hover:underline">
                Archiver
              </button>
              <button type="button" onClick={() => setConfirmerArchive(false)} className="text-ink-muted hover:underline">
                Annuler
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmerArchive(true)}
              className="mx-auto flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-danger"
            >
              <Archive className="size-3.5" />
              Archiver la discussion
            </button>
          )
        ) : null}
      </form>
    </Sheet>
  );
}
