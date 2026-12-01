"use client";

import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";
import type { Constat } from "@/lib/veille/types";
import type { Ton } from "@/components/ia/fil-agent";

/**
 * « Ce qui demande votre attention » — la veille, montrée.
 *
 * Chaque ligne est un compte exact, lu dans les données de la personne. Deux
 * gestes : VOIR l'écran concerné, ou faire PRÉPARER le travail par l'assistant.
 * Le second est le seul qui coûte des crédits, et il ne part qu'au clic.
 */
const TONS: Record<Ton, { carte: string; titre: string; discret: string; bouton: string; lien: string; entete: string }> = {
  atelier: {
    carte: "bg-white border-zinc-200",
    titre: "text-zinc-900",
    discret: "text-zinc-500",
    bouton: "bg-amber-500 hover:bg-amber-600 text-white",
    lien: "text-zinc-600 hover:text-zinc-900",
    entete: "text-zinc-500",
  },
  panneau: {
    carte: "bg-surface border-line",
    titre: "text-ink",
    discret: "text-ink-muted",
    bouton: "bg-accent hover:bg-accent-hover text-accent-ink",
    lien: "text-ink-muted hover:text-ink",
    entete: "text-ink-faint",
  },
};

export function Constats({
  constats,
  ton,
  occupe,
  onPreparer,
  onNaviguer,
}: {
  constats: readonly Constat[];
  ton: Ton;
  occupe: boolean;
  /** Lance le travail : la consigne part telle qu'elle est écrite côté serveur. */
  onPreparer: (consigne: string) => void;
  onNaviguer?: () => void;
}) {
  if (constats.length === 0) return null;
  const t = TONS[ton];

  return (
    <section className="space-y-2" aria-label="Ce qui demande votre attention">
      <p className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${t.entete}`}>
        <Sparkles className="size-3.5" />
        Ce qui demande votre attention
      </p>
      <ul className="space-y-2">
        {constats.map((c) => (
          <li key={c.cle} className={`rounded-xl border px-3 py-2.5 ${t.carte}`}>
            <p className={`text-[13px] font-semibold ${t.titre}`}>{c.titre}</p>
            {c.detail ? <p className={`mt-0.5 text-xs ${t.discret}`}>{c.detail}</p> : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <button
                type="button"
                disabled={occupe}
                onClick={() => onPreparer(c.consigne)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${t.bouton}`}
              >
                {c.action}
              </button>
              <Link
                href={c.lien.href}
                onClick={onNaviguer}
                className={`inline-flex items-center gap-1 text-xs font-medium ${t.lien}`}
              >
                <ArrowUpRight className="size-3.5" />
                {c.lien.libelle}
              </Link>
            </div>
          </li>
        ))}
      </ul>
      <p className={`text-[11px] ${t.discret}`}>
        Ces constats sont calculés dans vos données, sans intelligence artificielle : ils ne coûtent
        aucun crédit. Seul le travail que vous lancez en consomme.
      </p>
    </section>
  );
}
