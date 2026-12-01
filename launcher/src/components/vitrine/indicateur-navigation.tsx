"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { NodeLogoThinking } from "@/components/ui/node-logo-thinking";

/**
 * L'animation de chargement entre deux pages publiques (23/10/2026).
 *
 * Demande de Matthias : « je n'ai aucune animation de chargement, fais-en une
 * qui donne envie de rester sur le site ». Les pages publiques sont rendues à
 * chaque requête (`force-dynamic`) : Next ne les précharge pas, et un clic
 * attendait la réponse du serveur sans RIEN montrer — sur un téléphone, une à
 * deux secondes d'écran figé, le moment où l'on repart.
 *
 * Deux temps :
 *   1. dès le clic, une fine barre carmin file en haut de l'écran ;
 *   2. au-delà de 400 ms, une pastille sous l'en-tête : la marque NØDE qui
 *      tourne, et le NOM de la page demandée — on sait que ça arrive, et où.
 *
 * ⚠️  Rien à la PREMIÈRE visite : un écran de chargement retarderait tout le
 *     monde, et Google compte ce délai (brief § 5 : l'état par défaut est
 *     l'état d'arrivée). L'indicateur ne s'arme qu'au clic.
 *
 * Le clic est lu en phase de CAPTURE : `<Link>` annule l'événement pour mener
 * la navigation lui-même, un écouteur ordinaire le verrait déjà « annulé ».
 * Fin de l'attente : quand le chemin change (`usePathname`), ou au bout de
 * dix secondes, par prudence. Sous `prefers-reduced-motion`, la barre et la
 * marque restent immobiles.
 */

/** Au-delà, la pastille paraît : en dessous, la barre suffit. */
const DELAI_PASTILLE = 400;
/** Filet : si la page n'arrive jamais, tout se retire. */
const ABANDON = 10_000;

type Etat = { phase: "repos" } | { phase: "attente"; destination: string; depuis: number } | { phase: "fin" };

/** Le nom à montrer : l'étiquette du lien, ou sa première ligne de texte. */
function nomDuLien(a: HTMLAnchorElement): string {
  const brut = a.getAttribute("aria-label") || a.innerText || a.textContent || "";
  const ligne = brut.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return ligne.length > 42 ? `${ligne.slice(0, 40)}…` : ligne;
}

export function IndicateurNavigation() {
  const chemin = usePathname();
  const [etat, setEtat] = useState<Etat>({ phase: "repos" });
  const [pastille, setPastille] = useState(false);
  // La largeur de la barre et sa transition, posées à la main : une animation
  // CSS remplacée par une transition repartirait de zéro au moment de finir.
  const [barre, setBarre] = useState({ largeur: 0, transition: "none" });
  const minuteurs = useRef<number[]>([]);
  const calme = useRef(false);

  const vider = () => {
    minuteurs.current.forEach((t) => window.clearTimeout(t));
    minuteurs.current = [];
  };

  // Le clic sur un lien interne vers une AUTRE page arme l'attente.
  useEffect(() => {
    calme.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function clic(e: MouseEvent) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Même page (une ancre, un rechargement de la page affichée) : rien à attendre.
      if (url.pathname === window.location.pathname) return;
      vider();
      setPastille(false);
      setEtat({ phase: "attente", destination: nomDuLien(a), depuis: performance.now() });
      if (calme.current) {
        setBarre({ largeur: 70, transition: "none" });
      } else {
        // Un premier bond tout de suite, puis une avance qui ralentit sans jamais finir seule.
        setBarre({ largeur: 14, transition: "width .18s ease-out" });
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setBarre({ largeur: 88, transition: "width 8s cubic-bezier(.08,.6,.2,1)" })),
        );
      }
      minuteurs.current.push(window.setTimeout(() => setPastille(true), DELAI_PASTILLE));
      minuteurs.current.push(window.setTimeout(() => setEtat({ phase: "repos" }), ABANDON));
    }
    document.addEventListener("click", clic, { capture: true });
    return () => {
      document.removeEventListener("click", clic, { capture: true });
      vider();
    };
  }, []);

  // La page est là : la barre file jusqu'au bout, puis tout s'efface.
  useEffect(() => {
    setEtat((e) => (e.phase === "attente" ? { phase: "fin" } : e));
    setBarre((b) => (b.largeur > 0 ? { largeur: 100, transition: calme.current ? "none" : "width .22s ease-out" } : b));
    setPastille(false);
    vider();
    const t = window.setTimeout(() => {
      setEtat((e) => (e.phase === "fin" ? { phase: "repos" } : e));
      setBarre({ largeur: 0, transition: "none" });
    }, 450);
    return () => window.clearTimeout(t);
  }, [chemin]);

  if (etat.phase === "repos") return null;
  const enAttente = etat.phase === "attente";

  return (
    <>
      {/* La barre : elle file vers 90 % pendant l'attente, puis jusqu'au bout. */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]">
        <div
          className={`h-full bg-accent ${enAttente ? "opacity-100" : "opacity-0"}`}
          style={{ width: `${barre.largeur}%`, transition: `${barre.transition}, opacity .3s ease ${enAttente ? "0s" : ".2s"}` }}
        />
      </div>

      {enAttente && pastille ? (
        <div
          role="status"
          aria-live="polite"
          className="nav-pastille pointer-events-none fixed left-1/2 top-[84px] z-[60] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2.5 rounded-full border border-line bg-surface/95 py-1.5 pl-1.5 pr-4 shadow-[0_12px_32px_-18px_rgba(16,24,40,0.45)] backdrop-blur-md"
        >
          <NodeLogoThinking size={26} variant="orbit" label="Chargement de la page" className="nav-marque shrink-0" />
          <span className="min-w-0 truncate text-[13px] font-medium text-ink">
            {etat.destination || "Chargement"}
          </span>
          <span aria-hidden className="nav-points flex gap-0.5">
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : null}
    </>
  );
}
