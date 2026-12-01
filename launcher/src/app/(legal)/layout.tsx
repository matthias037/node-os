import Link from "next/link";
import { DERNIERE_MISE_A_JOUR } from "@/config/legal";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * Gabarit des pages légales.
 *
 * ── Hors du gabarit `(shell)`, et c'est délibéré ────────────────────────────
 *
 * Ces pages doivent être lisibles SANS COMPTE : un visiteur qui hésite à
 * s'inscrire doit pouvoir lire la politique de confidentialité avant, pas après.
 * La barre latérale du produit suppose une session, un forfait et des logiciels
 * — rien de tout cela n'existe ici.
 *
 * Elles sont aussi inscrites dans `PUBLIC_PATHS` (proxy.ts) : sans quoi le
 * visiteur non connecté serait renvoyé vers /login, ce qui reviendrait à exiger
 * un compte pour lire ses propres droits.
 */

const PAGES = [
  { href: "/mentions-legales", libelle: "Mentions légales" },
  { href: "/politique-confidentialite", libelle: "Confidentialité" },
  { href: "/conditions-generales", libelle: "Conditions générales" },
  { href: "/cookies", libelle: "Cookies" },
  { href: "/sous-traitants", libelle: "Sous-traitants" },
];

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <Link href="/" className="text-sm font-bold tracking-tight text-ink">
            NØDE OS
          </Link>
          <nav className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {PAGES.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="text-ink-muted transition-colors hover:text-ink"
              >
                {p.libelle}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        {children}
        <p className="mt-10 border-t border-line pt-4 text-[12px] text-ink-faint">
          Dernière mise à jour : {DERNIERE_MISE_A_JOUR}.
        </p>
      </main>

      <PiedLegal />
    </div>
  );
}
