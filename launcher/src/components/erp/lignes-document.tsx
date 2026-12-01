"use client";

import { heureLisible } from "@/lib/erp/lexique";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/erp/button";
import { LinkField } from "@/components/erp/link-field";
import { formaterEuros } from "@/components/erp/line-items";
import type { ColonneLigne, LignesErp } from "@/config/erp";
import { identifiantLocal } from "@/lib/navigateur";

/**
 * Lignes d'un document ERP — articles d'une facture, comptes d'une écriture,
 * composants d'une nomenclature.
 *
 * ── Pourquoi ce composant ne ressemble pas à `LineItems` ────────────────────
 *
 * `LineItems` (page témoin) saisit une désignation libre. Ici, une ligne pointe
 * un document RÉEL : un article du catalogue, un compte du plan comptable. La
 * colonne devient donc un `LinkField`, et c'est toute la différence entre une
 * maquette et un écran qui enregistre.
 *
 * ── Le total affiché n'engage rien ──────────────────────────────────────────
 *
 * Il se met à jour pendant la saisie pour que le client voie son montant se
 * former. Le montant qui fait foi est celui que renvoie ERPNext après
 * enregistrement : lui seul applique la TVA, les remises et les arrondis de la
 * fiche client. On envoie les lignes, on lit le total.
 */

export type LigneDocument = { _id: string } & Record<string, unknown>;

export function nouvelleLigne(colonnes: ColonneLigne[]): LigneDocument {
  const ligne: LigneDocument = { _id: identifiantLocal() };
  for (const c of colonnes) {
    ligne[c.nom] = c.defaut ?? (c.type === "nombre" || c.type === "montant" || c.type === "case" ? 0 : "");
  }
  return ligne;
}

export function LignesDocument({
  config,
  lignes,
  onChange,
}: {
  config: LignesErp;
  lignes: LigneDocument[];
  onChange: (lignes: LigneDocument[]) => void;
}) {
  function modifier(id: string, champ: string, valeur: unknown) {
    onChange(lignes.map((l) => (l._id === id ? { ...l, [champ]: valeur } : l)));
  }

  function supprimer(id: string) {
    onChange(lignes.filter((l) => l._id !== id));
  }

  /** Montant d'une ligne : quantité × prix, remise déduite. */
  function totalLigne(ligne: LigneDocument): number {
    if (!config.total) return 0;
    const q = Number(ligne[config.total.quantite]) || 0;
    const p = Number(ligne[config.total.prix]) || 0;
    const remise = config.total.remise
      ? Math.min(Math.max(Number(ligne[config.total.remise]) || 0, 0), 100)
      : 0;
    return q * p * (1 - remise / 100);
  }

  const total = config.total
    ? lignes.reduce((somme, l) => somme + totalLigne(l), 0)
    : null;

  const champBase =
    "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink transition-colors placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";

  function rendreChamp(colonne: ColonneLigne, ligne: LigneDocument) {
    if (colonne.type === "lien") {
      return (
        <LinkField
          doctype={colonne.lien ?? "DocType"}
          valeur={String(ligne[colonne.nom] ?? "")}
          onChange={(v) => modifier(ligne._id, colonne.nom, v)}
          placeholder={colonne.libelle}
          creation={colonne.creationRapide}
        />
      );
    }

    if (colonne.type === "case") {
      return (
        <label className="flex h-9 items-center gap-2 text-[13px] text-ink-muted" title={colonne.aide}>
          <input
            type="checkbox"
            checked={Number(ligne[colonne.nom]) === 1}
            aria-label={colonne.libelle}
            onChange={(e) => modifier(ligne._id, colonne.nom, e.target.checked ? 1 : 0)}
            className="size-4 accent-[var(--color-accent)]"
          />
          <span className="lg:sr-only">{colonne.libelle}</span>
        </label>
      );
    }

    const numerique = colonne.type === "nombre" || colonne.type === "montant";
    return (
      <input
        type={numerique ? "number" : "text"}
        min={numerique ? 0 : undefined}
        step={numerique ? "any" : undefined}
        // « 08:00 » et non « 8:00:00 », la forme où Frappe rend une heure.
        value={numerique ? String(ligne[colonne.nom] ?? "") : heureLisible(String(ligne[colonne.nom] ?? ""))}
        aria-label={colonne.libelle}
        placeholder={colonne.libelle}
        onChange={(e) =>
          modifier(
            ligne._id,
            colonne.nom,
            numerique ? Number(e.target.value) || 0 : e.target.value,
          )
        }
        className={`${champBase} ${numerique ? "text-right tabular-nums" : ""}`}
      />
    );
  }

  return (
    // Le repère de l'accompagnement : les lignes d'un devis ou d'une facture.
    <div className="space-y-3" data-visite="document-lignes">
      {/* Mobile : une fiche par ligne. Un tableau de quatre colonnes à 375px
          réduit les champs de saisie à quelques pixels — vérifié, on y lisait
          « 34 » pour 340. */}
      <div className="space-y-3 lg:hidden">
        {lignes.map((ligne, index) => (
          <div key={ligne._id} className="rounded-xl border border-line p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                Ligne {index + 1}
              </span>
              <button
                type="button"
                onClick={() => supprimer(ligne._id)}
                aria-label={`Supprimer la ligne ${index + 1}`}
                className="grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
              >
                <Trash2 className="size-4" />
              </button>
            </div>

            <div className="space-y-2">
              {config.colonnes.map((c) => (
                <label key={c.nom} className="block space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                    {c.libelle}
                  </span>
                  {rendreChamp(c, ligne)}
                </label>
              ))}
            </div>

            {config.total ? (
              <p className="mt-2 border-t border-line pt-2 text-right text-[13px] font-medium tabular-nums text-ink">
                {formaterEuros(totalLigne(ligne))}
              </p>
            ) : null}
          </div>
        ))}
      </div>

      {/* À partir de 1024px : le tableau, plus dense. Le seuil est plus haut
          que pour `LineItems` car ces lignes portent jusqu'à quatre colonnes,
          dont deux champs de recherche. */}
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line">
              {config.colonnes.map((c) => (
                <th
                  key={c.nom}
                  scope="col"
                  title={c.aide}
                  // Un champ de recherche sans largeur garde de quoi lire son
                  // contenu : la désignation d'un article, le nom d'une
                  // opération, tronqués à 8 lettres sinon (17/10/2026).
                  className={`whitespace-nowrap px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-faint ${c.largeur ?? (c.type === "lien" ? "min-w-52" : "")}`}
                >
                  {c.libelle}
                </th>
              ))}
              {config.total ? (
                <th
                  scope="col"
                  className="w-32 whitespace-nowrap px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint"
                >
                  Total
                </th>
              ) : null}
              <th className="w-10" />
            </tr>
          </thead>

          <tbody>
            {lignes.map((ligne, index) => (
              <tr key={ligne._id} className="border-b border-line last:border-0">
                {config.colonnes.map((c) => (
                  <td key={c.nom} className="px-2 py-2 align-top">
                    {rendreChamp(c, ligne)}
                  </td>
                ))}
                {config.total ? (
                  <td className="px-2 py-2 text-right align-middle tabular-nums text-ink">
                    {formaterEuros(totalLigne(ligne))}
                  </td>
                ) : null}
                <td className="px-2 py-2 align-middle">
                  <button
                    type="button"
                    onClick={() => supprimer(ligne._id)}
                    aria-label={`Supprimer la ligne ${index + 1}`}
                    className="grid size-7 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          icon={Plus}
          onClick={() => onChange([...lignes, nouvelleLigne(config.colonnes)])}
        >
          Ajouter une ligne
        </Button>

        {total !== null ? (
          <div className="flex items-baseline gap-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              Total HT
            </span>
            <span className="text-lg font-semibold tabular-nums text-ink">
              {formaterEuros(total)}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
