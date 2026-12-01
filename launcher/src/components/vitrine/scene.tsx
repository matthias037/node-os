"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Les deux effets de profondeur de la page.
 *
 * ── Pourquoi de la 3D ici, et pas ailleurs ──────────────────────────────────
 *
 * La 3D d'une page de vente est presque toujours décorative : une capture
 * inclinée à 9°, vue mille fois, qui ne dit rien. Les deux effets ci-dessous
 * portent au contraire une idée précise :
 *
 *   • `PileModules` montre cinq plans qui se séparent puis se rejoignent — cinq
 *     logiciels posés sur UNE base. C'est l'argument central du produit, dit
 *     par la forme plutôt que par une phrase ;
 *   • `Incline` fait suivre le pointeur à un écran, de quelques degrés. Il ne
 *     décore pas : il donne à la maquette le comportement d'un objet, ce qui la
 *     fait lire comme une fenêtre et non comme une image.
 *
 * ── Ce qu'ils ne font jamais ────────────────────────────────────────────────
 *
 * Bouger tout seuls en boucle, se déclencher au défilement continu (qui saccade
 * sur un portable), ni empêcher quoi que ce soit d'être lu. `prefers-reduced-
 * motion` les désactive entièrement, et sans script la scène est déjà dans son
 * état final.
 */

/** Vrai si l'utilisateur a demandé qu'on limite les animations. */
function sansMouvement(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)
  );
}

/**
 * Écran qui suit le pointeur, de quelques degrés.
 *
 * ⚠️  Le suivi n'est armé qu'au SURVOL, et relâché à la sortie. Écouter le
 *     pointeur sur toute la page ferait tourner un calcul à chaque mouvement de
 *     souris, pour un effet que personne ne regarde.
 */
export function Incline({
  children,
  intensite = 5,
}: {
  children: ReactNode;
  /** Amplitude maximale, en degrés. Au-delà de 8, l'écran devient illisible. */
  intensite?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [angle, setAngle] = useState({ x: 0, y: 0 });
  const [actif, setActif] = useState(false);

  useEffect(() => {
    if (!sansMouvement()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActif(false);
  }, []);

  function suivre(e: React.PointerEvent<HTMLDivElement>) {
    if (sansMouvement()) return;
    // ⚠️  SOURIS SEULEMENT. Au doigt, la maquette pivotait pendant qu'on faisait
    //     défiler la page : le geste de lecture devenait un geste d'inclinaison,
    //     et l'écran partait de travers sous le pouce.
    if (e.pointerType !== "mouse") return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    // Position du pointeur ramenée dans [-0,5 ; 0,5] sur chaque axe.
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    setAngle({ x: -py * intensite * 2, y: px * intensite * 2 });
    setActif(true);
  }

  return (
    <div className="[perspective:1400px]" ref={ref}>
      <div
        onPointerMove={suivre}
        onPointerLeave={() => {
          setAngle({ x: 0, y: 0 });
          setActif(false);
        }}
        style={{
          transform: `rotateX(${angle.x}deg) rotateY(${angle.y}deg)`,
          // Retour lent au repos, suivi immédiat pendant le survol : sinon
          // l'écran traîne derrière le pointeur et donne une impression de
          // lourdeur.
          transition: actif ? "none" : "transform 0.6s var(--ease-out)",
          transformStyle: "preserve-3d",
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Cinq plans empilés qui se séparent à l'entrée dans l'écran.
 *
 * ── L'argument, dit par la forme ────────────────────────────────────────────
 *
 * Les cinq logiciels sont cinq plans distincts, mais ils reposent sur une seule
 * base — et ils se déplacent ensemble. C'est exactement ce que le texte met un
 * paragraphe à expliquer : les mêmes données, partout.
 *
 * ⚠️  État par défaut = état d'arrivée, comme partout sur cette page. Sans
 *     script, la pile est déjà déployée et lisible.
 */
export function PileModules({ modules }: { modules: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [replie, setReplie] = useState(false);
  const [deploye, setDeploye] = useState(true);

  useEffect(() => {
    const noeud = ref.current;
    if (!noeud || sansMouvement()) return;
    if (typeof IntersectionObserver === "undefined") return;
    if (noeud.getBoundingClientRect().top < window.innerHeight) return;

    let observateur: IntersectionObserver;
    try {
      observateur = new IntersectionObserver(
        (entrees) => {
          for (const e of entrees) {
            if (!e.isIntersecting) continue;
            setDeploye(true);
            observateur.disconnect();
          }
        },
        { threshold: 0.3 },
      );
    } catch {
      return;
    }

    // On ne replie QU'APRÈS s'être assuré de pouvoir déployer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReplie(true);
    setDeploye(false);
    observateur.observe(noeud);
    const filet = window.setTimeout(() => setDeploye(true), 4000);
    return () => {
      observateur.disconnect();
      window.clearTimeout(filet);
    };
  }, []);

  const ecart = replie && !deploye ? 0 : 1;
  // L'écart entre deux plans se resserre avec leur nombre : dix logiciels à
  // 26 px sortiraient du cadre de 300 px, et la pile se lirait comme un
  // empilement de cartes tombées. La hauteur totale reste celle de cinq plans.
  const pas = Math.min(26, 104 / Math.max(modules.length - 1, 1));

  return (
    <div
      ref={ref}
      aria-hidden
      className="relative mx-auto h-[300px] w-full max-w-sm [perspective:1200px]"
    >
      <div className="absolute inset-0 [transform-style:preserve-3d] [transform:rotateX(52deg)_rotateZ(-38deg)]">
        {modules.map((m, i) => {
          const rang = modules.length - 1 - i;
          return (
            <div
              key={m}
              className="absolute left-1/2 top-1/2 h-36 w-56 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)]/85 shadow-[var(--shadow-ecran-nuit)]"
              style={{
                transform: `translateZ(${rang * pas * ecart}px)`,
                transition: `transform 0.9s var(--ease-out) ${i * 70}ms`,
              }}
            >
              <span className="absolute left-3 top-2.5 text-[11px] font-medium text-[var(--color-nuit-ink)]">
                {m}
              </span>
              {/* Une trame de lignes : elle évoque une liste sans prétendre
                  reproduire un écran précis — les vraies captures sont
                  ailleurs sur la page, et elles, sont fidèles. */}
              <div className="absolute inset-x-3 bottom-3 space-y-1.5">
                {[80, 62, 44].map((w) => (
                  <div
                    key={w}
                    className="h-1 rounded-full bg-[var(--color-nuit-line)]"
                    style={{ width: `${w}%` }}
                  />
                ))}
              </div>
              {/* Le liseré carmin sur le plan du dessus : la base commune. */}
              {rang === 0 ? (
                <span className="absolute inset-x-0 bottom-0 h-px bg-accent" />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
