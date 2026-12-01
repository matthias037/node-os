"use client";

import type { ContexteFiche } from "@/components/erp/document-view";
import type { RessourceErp } from "@/config/erp";
import { COULEURS_PISTE } from "@/config/crm-champs";
import { mettreAJourDocument } from "@/lib/erp/api";

/**
 * La couleur d'une fiche, et le geste pour la changer — en tête, à côté de
 * l'état.
 *
 * Six pastilles. Celle de la fiche est cerclée ; la recliquer la retire. Un
 * clic, et c'est enregistré : une couleur est un repère qu'on pose en passant,
 * pas un champ qu'on va chercher sous « Modifier ».
 *
 * Elle n'a pas de sens imposé : c'est l'équipe qui décide que le rouge veut
 * dire « à rappeler ». Toute l'équipe la voit, en liste, au tableau et sur la
 * carte.
 *
 * Rien ne s'affiche sur un site qui ne porte pas le champ
 * (`ressource.champCouleur` est alors absent — voir `lib/erp/champs-maison`).
 */
export function ChoisirCouleur({ ressource, ctx }: { ressource: RessourceErp; ctx: ContexteFiche }) {
  const champ = ressource.champCouleur;
  if (!champ) return null;

  const actuelle = String(ctx.doc[champ] ?? "");
  const enCours = ctx.action !== null;

  function poser(valeur: string) {
    void ctx.executer("couleur", async () => {
      await mettreAJourDocument(ressource.doctype, ctx.doc.name, { [champ!]: valeur });
    });
  }

  return (
    <div role="group" aria-label="Couleur de la fiche" className="flex items-center">
      {COULEURS_PISTE.map((c) => {
        const active = c.valeur === actuelle;
        return (
          <button
            key={c.valeur}
            type="button"
            aria-pressed={active}
            aria-label={active ? `${c.libelle} — retirer la couleur` : c.libelle}
            title={active ? `${c.libelle} — cliquer pour la retirer` : c.libelle}
            disabled={enCours}
            onClick={() => poser(active ? "" : c.valeur)}
            className="grid size-7 place-items-center rounded-full transition-colors hover:bg-surface-2 disabled:opacity-50"
          >
            <span
              className={`rounded-full transition-all ${active ? "size-4 ring-2 ring-offset-2 ring-offset-surface" : "size-3"}`}
              style={{ backgroundColor: c.teinte, ...(active ? { ["--tw-ring-color" as string]: c.teinte } : {}) }}
            />
          </button>
        );
      })}
    </div>
  );
}
