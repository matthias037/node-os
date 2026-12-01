"use client";

import { useState } from "react";
import { Check, Sparkles } from "lucide-react";

import { Button } from "@/components/erp/button";
import { LONGUEUR_DU_METIER_AFFICHEE } from "@/lib/marches/fiche-type";

/**
 * « Votre métier, en une phrase » — ce que l'assistant lit pour dire d'un
 * marché s'il est le vôtre.
 *
 * Les métiers cochés pour le tri sont ceux du BOAMP : larges (« Informatique,
 * prestations de services » couvre un logiciel de billetterie, une veille de
 * presse et une formation à la bureautique). Une phrase dite avec ses mots —
 * et ce qu'on ne fait PAS — départage ce que ces cases confondent.
 *
 * Enregistrée à part du tri : son propre bouton, sa propre confirmation. Vide,
 * l'assistant juge d'après les métiers cochés.
 */
export function MetierEnClair({ initial, surEnregistre }: { initial: string; surEnregistre: (phrase: string) => Promise<string | null> }) {
  const [phrase, setPhrase] = useState(initial);
  const [garde, setGarde] = useState(initial);
  const [occupe, setOccupe] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const change = phrase.trim() !== garde.trim();

  async function enregistrer() {
    setOccupe(true);
    setRefus(null);
    const erreur = await surEnregistre(phrase.trim());
    setOccupe(false);
    if (erreur) setRefus(erreur);
    else setGarde(phrase.trim());
  }

  return (
    <section aria-label="Le métier de votre entreprise" className="animate-rise rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Sparkles className="size-4 text-accent" />
        Votre métier, en une phrase
      </h3>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">L&apos;assistant la lit pour dire de chaque marché s&apos;il est le vôtre. Dites aussi ce que vous ne faites pas.</p>
      <label htmlFor="metier-en-clair" className="sr-only">
        Votre métier, en une phrase
      </label>
      <textarea
        id="metier-en-clair"
        value={phrase}
        onChange={(e) => setPhrase(e.target.value.slice(0, LONGUEUR_DU_METIER_AFFICHEE))}
        rows={3}
        maxLength={LONGUEUR_DU_METIER_AFFICHEE}
        placeholder="Exemple : Menuiserie — fabrication et pose de fenêtres, portes et agencements en bois. Pas de gros œuvre, pas de couverture."
        className="mt-3 w-full resize-y rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-3">
        <Button disabled={occupe || !change} onClick={() => void enregistrer()}>
          {occupe ? "Enregistrement…" : "Enregistrer la phrase"}
        </Button>
        {!change && garde ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-700">
            <Check className="size-4" />
            Enregistrée : les marchés sont rejugés à la prochaine ouverture de la liste.
          </span>
        ) : null}
        <span className="ml-auto text-xs tabular-nums text-ink-faint">{`${phrase.length} / ${LONGUEUR_DU_METIER_AFFICHEE}`}</span>
      </div>
      {refus ? (
        <p role="alert" className="mt-2 text-[13px] text-[var(--color-danger)]">
          {refus}
        </p>
      ) : null}
    </section>
  );
}
