"use client";

import { useEffect, useRef, useState } from "react";
import { ClipboardCheck, ClipboardList, PackageOpen, Printer } from "lucide-react";

import { Button } from "@/components/erp/button";
import type { DocumentFrappe } from "@/lib/erp/api";
import { FEUILLES, type FeuilleId } from "@/lib/erp/feuilles";
import { composerFeuille } from "@/lib/erp/feuilles-api";

/**
 * « Imprimer » : les feuilles d'atelier en un clic, depuis un ordre de
 * fabrication ou une fiche de travail (26/10/2026, `lib/erp/feuilles.ts`).
 *
 * ⚠️  La fenêtre d'impression s'ouvre DANS le clic, avant de lire ERPNext :
 *     ouverte après une attente, elle serait bloquée par le navigateur comme
 *     une fenêtre surgissante.
 */

const ICONES: Record<FeuilleId, typeof Printer> = {
  suivi: ClipboardList,
  preparation: PackageOpen,
  controle: ClipboardCheck,
};

export function ImprimerFeuilles({ doctype, doc }: { doctype: string; doc: DocumentFrappe }) {
  const [ouvert, setOuvert] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const cadre = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => {
      if (cadre.current && !cadre.current.contains(e.target as Node)) setOuvert(false);
    };
    document.addEventListener("mousedown", fermer);
    return () => document.removeEventListener("mousedown", fermer);
  }, [ouvert]);

  const imprimer = (feuille: FeuilleId) => {
    setOuvert(false);
    setErreur(null);
    const fenetre = window.open("", "_blank");
    if (!fenetre) {
      setErreur("Le navigateur a bloqué la fenêtre d'impression : autorisez-la pour ce site.");
      return;
    }
    fenetre.document.write('<p style="font-family:sans-serif;padding:24px;color:#6b7280">Préparation de la feuille…</p>');
    composerFeuille(feuille, doctype, doc)
      .then((html) => {
        fenetre.document.open();
        fenetre.document.write(html);
        fenetre.document.close();
        fenetre.focus();
        // Laisser la page se mettre en forme avant d'ouvrir l'impression.
        fenetre.setTimeout(() => fenetre.print(), 250);
      })
      .catch((e: unknown) => {
        fenetre.close();
        setErreur(e instanceof Error ? e.message : "La feuille n'a pas pu être préparée.");
      });
  };

  const feuilles = FEUILLES.filter((f) => f.pour.includes(doctype));
  if (feuilles.length === 0) return null;

  return (
    <div ref={cadre} className="relative inline-flex h-fit flex-col">
      <Button variant="ghost" icon={Printer} onClick={() => setOuvert((v) => !v)}>
        Imprimer
      </Button>
      {ouvert && (
        <div className="absolute right-0 top-full z-30 mt-1 w-72 rounded-2xl border border-line bg-surface p-1.5 shadow-ecran">
          {feuilles.map((f) => {
            const Icone = ICONES[f.id];
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => imprimer(f.id)}
                className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-surface-hover"
              >
                <Icone className="mt-0.5 size-4 shrink-0 text-accent" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{f.libelle}</span>
                  <span className="block text-xs text-ink-muted">{f.detail}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {erreur && <p className="absolute right-0 top-full mt-1 w-72 text-xs text-[var(--color-danger)]">{erreur}</p>}
    </div>
  );
}
