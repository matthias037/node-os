"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/erp/button";
import { identifiantLocal } from "@/lib/navigateur";

/**
 * Lignes d'un document commercial — facture, devis, commande, bon de livraison.
 *
 * ── Pourquoi ce composant existe séparément ─────────────────────────────────
 *
 * C'est la seule zone de saisie vraiment complexe des écrans métier, et la
 * seule qui se répète à l'identique d'un document à l'autre. Écrite une fois,
 * elle garantit qu'ajouter une ligne à un devis se fait du même geste qu'à une
 * facture.
 *
 * ── Le total est calculé ici, et il ne fait pas foi ─────────────────────────
 *
 * Il sert à ce que le client voie son montant se former pendant qu'il saisit.
 * Le montant qui compte est celui que renvoie ERPNext après enregistrement :
 * lui seul applique les taxes, les remises et les arrondis de la fiche client.
 * Ne jamais envoyer ce total au serveur comme une vérité — on envoie les
 * lignes, on lit le total.
 */

export interface LineItem {
  /** Identifiant local de la ligne, pas la clé ERPNext. */
  id: string;
  description: string;
  quantite: number;
  prix: number;
}

export function LineItems({
  items,
  onChange,
}: {
  items: LineItem[];
  onChange: (items: LineItem[]) => void;
}) {
  function modifier(id: string, champ: Partial<LineItem>) {
    onChange(items.map((it) => (it.id === id ? { ...it, ...champ } : it)));
  }

  function ajouter() {
    onChange([
      ...items,
      {
        id: identifiantLocal(),
        description: "",
        quantite: 1,
        prix: 0,
      },
    ]);
  }

  function supprimer(id: string) {
    onChange(items.filter((it) => it.id !== id));
  }

  const total = items.reduce((s, it) => s + it.quantite * it.prix, 0);

  const cellule =
    "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink transition-colors placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";

  return (
    <div className="space-y-3">
      {/* ── Mobile : une fiche par ligne ────────────────────────────────────
          Le tableau ne tient pas à 375px. Vérifié dans le navigateur : les
          colonnes Qté et Prix se réduisaient à une dizaine de pixels, où l'on
          lisait « 34 » pour 340 et « 9( » pour 90. Un défilement horizontal
          n'aurait pas mieux valu — on ne saisit pas une facture en balayant.

          Chaque ligne devient donc un bloc : désignation en pleine largeur,
          puis quantité et prix côte à côte, total et suppression en pied. */}
      <div className="space-y-3 sm:hidden">
        {items.map((it) => (
          <div key={it.id} className="rounded-xl border border-line p-3">
            <input
              value={it.description}
              onChange={(e) => modifier(it.id, { description: e.target.value })}
              placeholder="Prestation ou article"
              aria-label="Désignation"
              className={cellule}
            />

            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                  Quantité
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={it.quantite}
                  onChange={(e) =>
                    modifier(it.id, { quantite: Number(e.target.value) || 0 })
                  }
                  className={`${cellule} text-right tabular-nums`}
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                  Prix unitaire
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={it.prix}
                  onChange={(e) =>
                    modifier(it.id, { prix: Number(e.target.value) || 0 })
                  }
                  className={`${cellule} text-right tabular-nums`}
                />
              </label>
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
              <span className="text-[13px] font-medium tabular-nums text-ink">
                {formaterEuros(it.quantite * it.prix)}
              </span>
              <button
                type="button"
                onClick={() => supprimer(it.id)}
                aria-label="Supprimer la ligne"
                className="grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* ── À partir de 640px : le tableau, plus dense et plus lisible ────── */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line">
              <th className="px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                Désignation
              </th>
              <th className="w-20 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                Qté
              </th>
              <th className="w-28 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                Prix unit.
              </th>
              <th className="w-28 px-2 py-2 text-right text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                Total
              </th>
              <th className="w-10" />
            </tr>
          </thead>

          <tbody>
            {items.map((it) => (
              <tr key={it.id} className="border-b border-line last:border-0">
                <td className="px-2 py-2">
                  <input
                    value={it.description}
                    onChange={(e) =>
                      modifier(it.id, { description: e.target.value })
                    }
                    placeholder="Prestation ou article"
                    aria-label="Désignation"
                    className={cellule}
                  />
                </td>
                <td className="px-2 py-2">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={it.quantite}
                    onChange={(e) =>
                      modifier(it.id, { quantite: Number(e.target.value) || 0 })
                    }
                    aria-label="Quantité"
                    className={`${cellule} text-right tabular-nums`}
                  />
                </td>
                <td className="px-2 py-2">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={it.prix}
                    onChange={(e) =>
                      modifier(it.id, { prix: Number(e.target.value) || 0 })
                    }
                    aria-label="Prix unitaire"
                    className={`${cellule} text-right tabular-nums`}
                  />
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-ink">
                  {formaterEuros(it.quantite * it.prix)}
                </td>
                <td className="px-2 py-2">
                  <button
                    type="button"
                    onClick={() => supprimer(it.id)}
                    aria-label="Supprimer la ligne"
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
        <Button variant="ghost" icon={Plus} onClick={ajouter}>
          Ajouter une ligne
        </Button>

        <div className="flex items-baseline gap-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Total HT
          </span>
          <span className="text-lg font-semibold tabular-nums text-ink">
            {formaterEuros(total)}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Format monétaire français.
 *
 * `fr-FR` + `EUR` produit « 1 234,50 € » — espace insécable fine, virgule
 * décimale, symbole après. C'est ce qu'attend une PME française, et c'est ce
 * qui manquait quand le site affichait des roupies.
 */
export function formaterEuros(montant: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
  }).format(montant);
}
