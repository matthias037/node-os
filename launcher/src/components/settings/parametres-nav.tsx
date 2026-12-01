"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock, Settings, type LucideIcon } from "lucide-react";
import {
  IconeAbonnement,
  IconeAcces,
  IconeBoites,
  IconeBureau,
  IconeConsommation,
  IconeEntreprise,
  IconeEquipe,
  IconeFactureElectronique,
  IconeMetier,
  IconePointage,
  IconeProfil,
  IconeSeances,
  IconeSupport,
  IconeSuppression,
} from "@/components/icones-parametres";
import { entreeActive, type EntreeParametre, type IconeParametre, type ThemeParametres } from "@/config/parametres";

/** Dessinées pour NØDE OS (21/10/2026), comme celles des logiciels. */
const ICONES: Record<IconeParametre, LucideIcon> = {
  profil: IconeProfil,
  bureau: IconeBureau,
  equipe: IconeEquipe,
  acces: IconeAcces,
  consommation: IconeConsommation,
  pointage: IconePointage,
  abonnement: IconeAbonnement,
  entreprise: IconeEntreprise,
  metier: IconeMetier,
  facture: IconeFactureElectronique,
  mail: IconeBoites,
  seances: IconeSeances,
  suppression: IconeSuppression,
  support: IconeSupport,
};

/**
 * Un lien vers un réglage. `<a>` pour une page hors de la coquille (la
 * page de téléchargement) : `Link` y ferait une navigation qui n'aboutit pas.
 */
function Lien({ entree, className, children }: { entree: EntreeParametre; className: string; children: React.ReactNode }) {
  return entree.externe ? (
    <a href={entree.href} className={className}>
      {children}
    </a>
  ) : (
    <Link href={entree.href} className={className}>
      {children}
    </Link>
  );
}

/**
 * Le menu des paramètres, à gauche, sur grand écran : tous les thèmes d'un
 * coup d'œil, la page ouverte allumée. Ni sur téléphone ni sur le sommaire —
 * les tuiles en tiennent lieu.
 */
export function MenuParametres({ themes }: { themes: ThemeParametres[] }) {
  const chemin = usePathname() ?? "";
  const active = entreeActive(chemin, themes);
  // Sur le sommaire, les tuiles disent déjà tout : le menu ferait doublon.
  if (chemin === "/settings") return null;

  return (
    <aside className="hidden w-56 shrink-0 lg:sticky lg:top-6 lg:block">
    <nav aria-label="Paramètres" className="space-y-5">
      <Link
        href="/settings"
        className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:bg-surface-2"
      >
        <span className="grid size-6 place-items-center rounded-lg bg-[#475467] text-white">
          <Settings className="size-3.5" />
        </span>
        Paramètres
      </Link>

      {themes.map((t) => (
        <div key={t.id} className="space-y-1">
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-faint">{t.titre}</p>
          <ul className="space-y-0.5">
            {t.entrees.map((e) => {
              const Icone = ICONES[e.icone];
              const ici = active === e.href;
              return (
                <li key={e.href}>
                  <Lien
                    entree={e}
                    className={`flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[13px] transition-colors ${
                      ici ? "bg-surface font-medium text-ink shadow-xs ring-1 ring-line" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-lg text-white ${e.degrade}`}>
                      <Icone className="size-3.5" />
                    </span>
                    <span className="truncate" aria-current={ici ? "page" : undefined}>
                      {e.titre}
                    </span>
                  </Lien>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
    </aside>
  );
}

/**
 * Le sommaire : un thème = un groupe de tuiles, une tuile = une icône et un
 * titre, rien d'autre (« simplifier le plus possible », 19/10/2026).
 */
export function TuilesParametres({ themes, avecErp }: { themes: ThemeParametres[]; avecErp: boolean }) {
  return (
    <div className="space-y-7">
      {themes.map((t) => (
        <section key={t.id} className="space-y-3" aria-labelledby={`theme-${t.id}`}>
          <h2 id={`theme-${t.id}`} className="text-[12px] font-semibold uppercase tracking-wide text-ink-faint">
            {t.titre}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {t.entrees.map((e) => {
              const Icone = ICONES[e.icone];
              const ferme = e.erp && !avecErp;
              return (
                <Lien
                  key={e.href}
                  entree={e}
                  className="group relative flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-4 shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md"
                >
                  <span
                    aria-hidden="true"
                    className={`grid size-10 place-items-center rounded-xl text-white shadow-[0_8px_18px_-10px_rgba(16,24,40,0.55)] transition-transform duration-200 group-hover:scale-[1.06] ${e.degrade}`}
                  >
                    <Icone className="size-5" />
                  </span>
                  <span className="text-[14px] font-semibold leading-snug text-ink">{e.titre}</span>
                  {ferme ? (
                    <Lock aria-label="Avec l'ERP" className="absolute right-3 top-3 size-3.5 text-ink-faint" />
                  ) : null}
                </Lien>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
