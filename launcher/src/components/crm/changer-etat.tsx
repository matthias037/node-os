"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { StatusPill } from "@/components/erp/status-pill";
import { DialogueMotifPerte } from "@/components/erp/motif-perte";
import type { ContexteFiche } from "@/components/erp/document-view";
import { mettreAJourDocument } from "@/lib/erp/api";
import type { RessourceErp } from "@/config/erp";
import { ETATS_PISTE_AUTOMATIQUES } from "@/config/crm";

/**
 * L'état d'une fiche, et le geste pour le changer — au même endroit.
 *
 * ── Pourquoi sur la fiche, et pas seulement au tableau ──────────────────────
 *
 * Un commercial raccroche, ouvre la piste, et veut la passer « Contactée ». Le
 * tableau sait le faire par glisser-déposer ; la fiche ne savait rien, et il
 * fallait « Modifier », changer une liste déroulante, enregistrer. Pipedrive,
 * HubSpot et Attio mettent l'étape en tête de fiche, cliquable : c'est le
 * geste le plus fréquent d'un CRM.
 *
 * Les états proposés viennent du REGISTRE (les colonnes du tableau) — le même
 * processus, dans le même ordre, sur les deux écrans. Un état de perte demande
 * son motif ici aussi, par le même encart que le tableau.
 */
export function ChangerEtat({ ressource, ctx }: { ressource: RessourceErp; ctx: ContexteFiche }) {
  const [ouvert, setOuvert] = useState(false);
  const [perte, setPerte] = useState<string | null>(null);
  const conteneur = useRef<HTMLDivElement>(null);

  const etat = String(ctx.doc.status ?? "");
  const etats = (
    ressource.kanban?.colonnes ??
    ressource.champs.find((c) => c.nom === "status")?.choix ??
    []
  ).filter(
    (e) =>
      // « Convertie » se pose par la conversion, jamais à la main — mais reste
      // lisible si c'est l'état courant.
      !(ETATS_PISTE_AUTOMATIQUES as readonly string[]).includes(e.valeur) || e.valeur === etat,
  );

  useEffect(() => {
    if (!ouvert) return;
    function auClic(evenement: MouseEvent) {
      if (!conteneur.current?.contains(evenement.target as Node)) {
        setOuvert(false);
        setPerte(null);
      }
    }
    document.addEventListener("mousedown", auClic);
    return () => document.removeEventListener("mousedown", auClic);
  }, [ouvert]);

  function changer(vers: string, complement: Record<string, string> = {}) {
    setOuvert(false);
    setPerte(null);
    void ctx.executer("etat", async () => {
      await mettreAJourDocument(ressource.doctype, ctx.doc.name, { status: vers, ...complement });
    });
  }

  function choisir(vers: string) {
    if (vers === etat) {
      setOuvert(false);
      return;
    }
    if (ressource.motifDePerte?.etats.includes(vers)) {
      setPerte(vers);
      return;
    }
    changer(vers);
  }

  if (etats.length === 0) return <StatusPill status={etat} />;

  const libelleDe = (valeur: string) => etats.find((e) => e.valeur === valeur)?.libelle ?? valeur;
  const enCours = ctx.action === "etat";

  return (
    <div ref={conteneur} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        disabled={enCours}
        onClick={() => setOuvert((o) => !o)}
        title="Changer l'état"
        className="flex items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-2 transition-colors hover:border-line-strong hover:bg-surface-2 disabled:opacity-50"
      >
        <StatusPill status={etat} />
        <span className="text-xs text-ink-muted">{enCours ? "Enregistrement…" : "Changer"}</span>
        <ChevronDown className={`size-3.5 text-ink-faint transition-transform ${ouvert ? "rotate-180" : ""}`} />
      </button>

      {ouvert ? (
        <div className="animate-pop absolute left-0 z-20 mt-1.5 w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-2 shadow-[0_12px_32px_rgba(16,24,40,0.12)]">
          {perte && ressource.motifDePerte ? (
            <DialogueMotifPerte
              config={ressource.motifDePerte}
              libelleEtat={libelleDe(perte)}
              enCours={enCours}
              onAnnuler={() => setPerte(null)}
              onConfirmer={(valeurs) => changer(perte, valeurs)}
            />
          ) : (
            <div role="listbox" aria-label="Nouvel état" className="flex flex-wrap gap-1.5">
              {etats.map((e) => (
                <button
                  key={e.valeur}
                  type="button"
                  role="option"
                  aria-selected={e.valeur === etat}
                  onClick={() => choisir(e.valeur)}
                  className={`rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    e.valeur === etat
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface-2 text-ink hover:border-accent hover:text-accent"
                  }`}
                >
                  {e.valeur === etat ? e.libelle : `→ ${e.libelle}`}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
