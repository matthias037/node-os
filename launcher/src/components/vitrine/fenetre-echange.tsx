"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

import { BoutonPrincipal } from "@/components/vitrine/gabarit";

/**
 * La proposition d'échange (21/10/2026, demande de Matthias) : une fenêtre qui
 * arrive au DEUXIÈME clic sur le site public.
 *
 * Pas au chargement : un visiteur qui n'a encore rien regardé la ferme sans la
 * lire. Au deuxième clic, il cherche quelque chose — c'est le moment où
 * « examiner votre première priorité » a un sens.
 *
 * Les règles, pour qu'elle ne devienne pas une gêne :
 *   • une seule fois par visiteur (refermée = plus jamais, dans ce navigateur) ;
 *   • les clics dans le choix des cookies ne comptent pas, et la fenêtre attend
 *     qu'il soit fait — deux fenêtres l'une sur l'autre, c'est une de trop ;
 *   • jamais sur la page de réservation elle-même ;
 *   • les clics se comptent d'une page à l'autre (le deuxième est souvent un
 *     lien : la fenêtre s'ouvre alors sur la page suivante).
 * Tout passe par le stockage du navigateur, enveloppé : s'il est refusé
 * (navigation privée), la fenêtre ne s'ouvre simplement pas.
 */

const CLE_CLICS = "nodeos.fenetre-echange.clics";
const CLE_VUE = "nodeos.fenetre-echange.vue";
const SEUIL = 2;

function lire(stockage: () => Storage, cle: string): string | null {
  try {
    return stockage().getItem(cle);
  } catch {
    return null;
  }
}

function ecrire(stockage: () => Storage, cle: string, valeur: string): boolean {
  try {
    stockage().setItem(cle, valeur);
    return true;
  } catch {
    return false;
  }
}

const session = () => window.sessionStorage;
const local = () => window.localStorage;

/** Le choix des cookies est-il encore à l'écran ? */
function banniereOuverte(): boolean {
  return Boolean(document.querySelector('[aria-label="Choix relatifs aux cookies"]'));
}

export function FenetreEchange() {
  const chemin = usePathname();
  const [ouverte, setOuverte] = useState(false);
  const fermer = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (chemin?.startsWith("/demo")) return;
    if (lire(local, CLE_VUE)) return;

    let minuteur: number | undefined;
    const tenter = () => {
      if (Number(lire(session, CLE_CLICS)) < SEUIL || banniereOuverte() || lire(local, CLE_VUE)) return;
      // Marquée vue AVANT de s'ouvrir : sans stockage, elle ne s'ouvre pas, plutôt
      // que de revenir à chaque page.
      if (!ecrire(local, CLE_VUE, new Date().toISOString())) return;
      setOuverte(true);
    };

    const auClic = (e: MouseEvent) => {
      const cible = e.target as Element | null;
      if (cible?.closest('[aria-label="Choix relatifs aux cookies"], [data-fenetre-echange]')) return;
      const n = Number(lire(session, CLE_CLICS)) + 1;
      if (!ecrire(session, CLE_CLICS, String(n))) return;
      // Un temps, pour que le clic finisse ce qu'il faisait (menu, ancre, lien).
      window.clearTimeout(minuteur);
      minuteur = window.setTimeout(tenter, 700);
    };

    // Le deuxième clic était un lien : on arrive ici déjà au seuil.
    minuteur = window.setTimeout(tenter, 900);
    // Le choix des cookies vient d'être fait : la fenêtre peut venir.
    const apresCookies = window.setInterval(() => {
      if (!banniereOuverte()) {
        window.clearInterval(apresCookies);
        tenter();
      }
    }, 1500);

    document.addEventListener("click", auClic, true);
    return () => {
      document.removeEventListener("click", auClic, true);
      window.clearTimeout(minuteur);
      window.clearInterval(apresCookies);
    };
  }, [chemin]);

  useEffect(() => {
    if (!ouverte) return;
    fermer.current?.focus();
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOuverte(false);
    };
    document.addEventListener("keydown", echap);
    return () => document.removeEventListener("keydown", echap);
  }, [ouverte]);

  if (!ouverte) return null;

  return (
    <div data-fenetre-echange className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Fermer"
        tabIndex={-1}
        onClick={() => setOuverte(false)}
        className="fenetre-echange-voile absolute inset-0 cursor-default bg-[rgba(16,24,40,0.32)] backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="fenetre-echange-titre"
        className="fenetre-echange-carte relative w-full max-w-md overflow-hidden rounded-[26px] border border-line bg-surface p-7 shadow-[0_30px_80px_-30px_rgba(16,24,40,0.45)] sm:p-8"
      >
        <button
          ref={fermer}
          type="button"
          aria-label="Fermer"
          onClick={() => setOuverte(false)}
          className="absolute right-3.5 top-3.5 grid size-11 place-items-center rounded-full text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <X className="size-[18px]" />
        </button>

        <h2 id="fenetre-echange-titre" className="titre-romain pr-8 text-balance text-[27px] leading-[1.12] text-ink">
          Trente minutes pour examiner votre première priorité
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
          On examine votre besoin, les outils concernés et les points à approfondir. Sans engagement.
        </p>

        <div className="mt-7" onClick={() => setOuverte(false)}>
          <BoutonPrincipal href="/demo?depuis=fenetre-echange">Demander un échange gratuit</BoutonPrincipal>
        </div>
        <p className="mt-3 text-[13px] text-ink-faint">30 minutes en visio · sans engagement</p>
      </div>
    </div>
  );
}
