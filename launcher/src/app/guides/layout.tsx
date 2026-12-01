import Link from "next/link";
import { GUIDES } from "@/config/guides";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * Gabarit des guides.
 *
 * Même parti que les pages légales : HORS du gabarit `(shell)`, qui suppose une
 * session, un forfait et des logiciels. Un guide s'adresse à quelqu'un qui ne
 * nous connaît pas encore — et il doit rester lisible par un client déjà
 * connecté, d'où son inscription dans `OUVERTES_A_TOUS` (`proxy.ts`) et non
 * dans `PUBLIC_PATHS`, qui renvoie les connectés vers /apps.
 */
export default function GuidesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <Link href="/" className="text-sm font-bold tracking-tight text-ink">
            NØDE OS
          </Link>
          <nav className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            <Link href="/guides" className="text-ink-muted transition-colors hover:text-ink">
              Guides
            </Link>
            {GUIDES.map((g) => (
              <Link
                key={g.slug}
                href={`/guides/${g.slug}`}
                className="text-ink-muted transition-colors hover:text-ink"
              >
                {g.h1}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">{children}</main>
      <PiedLegal />
    </div>
  );
}
