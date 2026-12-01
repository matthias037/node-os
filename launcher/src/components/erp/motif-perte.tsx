"use client";

import { useEffect, useId, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/erp/button";
import { Select, inputClasses } from "@/components/erp/field";
import { listerDocuments } from "@/lib/erp/api";
import { traduireTerme } from "@/lib/erp/lexique";
import type { MotifDePerteErp } from "@/config/erp";

/**
 * Le motif d'une perte, demandé AVANT d'écrire l'état.
 *
 * ── Ce que Frappe faisait sans lui ──────────────────────────────────────────
 *
 * Glisser une affaire vers « Perdue », ou une piste vers « Sans suite »,
 * revenait au serveur avec « Please specify a reason for losing the deal. » —
 * la carte revenait à sa place et la personne ne savait pas quoi faire. Le
 * motif est pourtant la donnée la plus utile d'une affaire perdue : c'est lui
 * que l'on relit à la fin du trimestre.
 *
 * Même carte que la confirmation de suppression : un encart dans la page, pas
 * une fenêtre par-dessus. Deux boutons, un choix, une note si « Autre ».
 */
export function DialogueMotifPerte({
  config,
  libelleEtat,
  enCours = false,
  onConfirmer,
  onAnnuler,
}: {
  config: MotifDePerteErp;
  /** L'état visé, dans les mots du client — « Perdue », « Sans suite ». */
  libelleEtat: string;
  enCours?: boolean;
  onConfirmer: (valeurs: Record<string, string>) => void;
  onAnnuler: () => void;
}) {
  const id = useId();
  const [motifs, setMotifs] = useState<string[] | null>(null);
  const [motif, setMotif] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let annule = false;
    listerDocuments(config.doctype, { champs: ["name"], limite: 50 })
      .then((liste) => {
        if (annule) return;
        const noms = liste.map((d) => d.name);
        setMotifs(noms);
        // Le premier motif présélectionné : un choix obligatoire ne doit pas
        // commencer vide, sinon le bouton semble ne rien faire.
        setMotif((m) => m || noms[0] || "");
      })
      .catch(() => {
        if (!annule) setMotifs([]);
      });
    return () => {
      annule = true;
    };
  }, [config.doctype]);

  const autre = motif === "Other";
  const pret = Boolean(motif) && (!autre || notes.trim().length > 0);

  return (
    <div className="animate-rise space-y-3 rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3">
      <p className="flex items-start gap-2 text-[13px] text-ink">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
        <span>
          Passer en <span className="font-medium">{libelleEtat}</span> : indiquez pourquoi. Le motif
          reste sur la fiche, c&apos;est lui que l&apos;on relit ensuite.
        </span>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          id={`${id}-motif`}
          invalid={false}
          aria-label="Motif"
          value={motif}
          onChange={(e) => setMotif(e.target.value)}
          disabled={motifs === null}
        >
          {motifs === null ? <option value="">Chargement…</option> : null}
          {(motifs ?? []).map((m) => (
            <option key={m} value={m}>
              {traduireTerme(m)}
            </option>
          ))}
        </Select>
        {autre ? (
          <input
            aria-label="Précision du motif"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Précisez le motif"
            className={inputClasses(false)}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={onAnnuler} disabled={enCours}>
          Annuler
        </Button>
        <Button
          variant="danger"
          disabled={!pret || enCours}
          onClick={() =>
            onConfirmer({ [config.champ]: motif, [config.champNotes]: notes.trim() })
          }
        >
          {enCours ? "Enregistrement…" : `Confirmer : ${libelleEtat}`}
        </Button>
      </div>
    </div>
  );
}
