"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Révélation d'un bloc à son entrée dans l'écran.
 *
 * ── La règle qui gouverne ce composant ──────────────────────────────────────
 *
 * Une animation ne doit JAMAIS être la condition d'affichage d'un texte. Si le
 * script ne s'exécute pas — navigateur ancien, JavaScript coupé, erreur en
 * amont —, le contenu doit rester lisible. D'où TROIS garde-fous :
 *
 *   • le CSS ne masque RIEN : le masquage est armé par ce composant, et
 *     seulement une fois l'observateur créé avec succès ;
 *   • un bloc DÉJÀ VISIBLE n'est jamais masqué — pas de clignotement, et
 *     l'accroche reste lisible quoi qu'il arrive plus bas ;
 *   • `prefers-reduced-motion` ou observateur indisponible → on n'arme pas ;
 *   • filet de sécurité à quatre secondes : révélation inconditionnelle.
 *
 * ⚠️  La version précédente masquait par CSS (`opacity: 0`) et comptait sur le
 *     script pour révéler. Le jour où le script n'a pas fait son travail, la
 *     page entière était blanche. C'est arrivé.
 *
 * Le pire défaut d'une page animée est la page blanche chez celui dont
 * l'observateur n'a pas démarré. Il ne verra jamais qu'il manque quelque chose,
 * et nous non plus.
 *
 * ── Une seule fois ──────────────────────────────────────────────────────────
 *
 * On cesse d'observer après la première apparition. Rejouer l'animation à
 * chaque passage donne le mal de mer sur une page qu'on parcourt de haut en bas
 * puis de bas en haut.
 */
export function Reveal({
  children,
  delai = 0,
  className = "",
}: {
  children: ReactNode;
  /** Échelonnement, en millisecondes. Pour une grille : 0, 60, 120… */
  delai?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [arme, setArme] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const noeud = ref.current;
    if (!noeud) return;

    const sansMouvement = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (sansMouvement || typeof IntersectionObserver === "undefined") return;

    // ── On ne masque QUE ce qui est hors de l'écran ──────────────────────────
    //
    // Un bloc déjà visible ne doit jamais être caché puis ré-affiché : ce serait
    // un clignotement à chaque chargement. Et surtout, l'accroche resterait
    // lisible même si tout ce qui suit échouait.
    if (noeud.getBoundingClientRect().top < window.innerHeight) return;

    let observateur: IntersectionObserver;
    try {
      observateur = new IntersectionObserver(
        (entrees) => {
          for (const e of entrees) {
            if (!e.isIntersecting) continue;
            setVisible(true);
            observateur.disconnect();
          }
        },
        // `-12%` en bas : le bloc se révèle un peu AVANT d'être pleinement à
        // l'écran, sans quoi l'animation se joue déjà passée sous les yeux.
        { rootMargin: "0px 0px -12% 0px", threshold: 0.05 },
      );
    } catch {
      // L'observateur n'a pas pu être créé : on n'arme rien, le bloc reste
      // visible. Mieux vaut une page sans animation qu'une page sans contenu.
      return;
    }

    // L'armement n'a lieu qu'ICI : après que l'observateur existe et puisse
    // donc le révéler. Armer avant serait promettre une révélation qu'on n'est
    // pas encore sûr de pouvoir tenir.
    // Volontaire : l'armement doit avoir lieu APRÈS que l'observateur existe,
    // donc dans l'effet. Un rendu de plus est le prix d'un masquage qu'on est
    // sûr de pouvoir lever.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArme(true);
    observateur.observe(noeud);

    // ── Filet de sécurité ────────────────────────────────────────────────────
    //
    // Si l'observateur ne s'est pas déclenché au bout de quatre secondes — page
    // ouverte dans un onglet d'arrière-plan, rendu suspendu, cas non prévu — on
    // révèle sans condition. L'animation manquée ne coûte rien ; le texte
    // manquant, si.
    const filet = window.setTimeout(() => setVisible(true), 4000);

    return () => {
      observateur.disconnect();
      window.clearTimeout(filet);
    };
  }, []);

  return (
    // ⚠️  `min-w-0` : ce bloc est presque toujours l'enfant direct d'une grille,
    //     et un enfant de grille vaut par défaut `min-width: auto` — la largeur
    //     intrinsèque de son contenu. Un extrait d'écran de 640 px (tableau,
    //     kanban) élargissait donc la colonne, puis la page entière : sur un
    //     téléphone, le titre du héros sortait du cadre à droite. Avec `min-w-0`,
    //     la colonne garde sa largeur et l'extrait défile dans son propre cadre.
    <div
      ref={ref}
      className={`min-w-0 ${arme ? "reveal-arme" : ""} ${visible ? "reveal-on" : ""} ${className}`}
      style={{ ["--delay" as string]: `${delai}ms` }}
    >
      {children}
    </div>
  );
}

/**
 * Segment du FIL, et son point d'accroche.
 *
 * ── Le seul ornement de la page, et il porte un sens ────────────────────────
 *
 * Il coud les cinq logiciels entre eux : c'est ce qui fait comprendre, sans
 * l'écrire, qu'il s'agit d'un seul produit et non d'une suite d'applications
 * vendues ensemble. Un ornement qui ne dit rien n'a pas sa place ici.
 *
 * ⚠️  Même règle que `Reveal`, et pour la même raison : l'état PAR DÉFAUT est
 *     l'état d'arrivée. Sans script, le fil est tracé sur toute sa longueur ;
 *     il n'est escamoté que si l'observateur existe pour le révéler.
 */
export function FilSegment({
  className = "",
  point = true,
}: {
  className?: string;
  /** Le point d'accroche à la jonction. Absent sur le dernier segment. */
  point?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [arme, setArme] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const noeud = ref.current;
    if (!noeud) return;

    const sansMouvement = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (sansMouvement || typeof IntersectionObserver === "undefined") return;
    if (noeud.getBoundingClientRect().top < window.innerHeight) return;

    let observateur: IntersectionObserver;
    try {
      observateur = new IntersectionObserver(
        (entrees) => {
          for (const e of entrees) {
            if (!e.isIntersecting) continue;
            setVisible(true);
            observateur.disconnect();
          }
        },
        { rootMargin: "0px 0px -20% 0px", threshold: 0.01 },
      );
    } catch {
      return;
    }

    // Volontaire : l'armement doit avoir lieu APRÈS que l'observateur existe,
    // donc dans l'effet. Un rendu de plus est le prix d'un masquage qu'on est
    // sûr de pouvoir lever.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArme(true);
    observateur.observe(noeud);
    const filet = window.setTimeout(() => setVisible(true), 4000);
    return () => {
      observateur.disconnect();
      window.clearTimeout(filet);
    };
  }, []);

  return (
    // ⚠️  PAS de `relative` ici : l'appelant passe `absolute` dans `className`,
    //     et les deux classes se contredisaient — le conteneur retombait en
    //     `relative`, donc sans hauteur, et le fil était INVISIBLE partout.
    //     C'était l'ornement présenté comme la signature de la page.
    <div ref={ref} aria-hidden className={className}>
      <div
        className={`relative h-full w-px bg-[var(--color-fil)] ${arme ? "fil-arme" : ""} ${
          visible ? "fil-on" : ""
        }`}
      />
      {point ? (
        <span
          className={`absolute -bottom-1 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-accent ${
            arme ? "fil-point-arme" : ""
          } ${visible ? "fil-point-on" : ""}`}
        />
      ) : null}
    </div>
  );
}

/**
 * Nombre qui s'incrémente à l'apparition.
 *
 * ⚠️  La valeur finale est écrite dans le DOM dès le départ (`suffixe` compris)
 *     et seulement REMPLACÉE pendant l'animation. Un moteur de recherche, un
 *     lecteur d'écran ou un navigateur sans JavaScript lisent donc le vrai
 *     chiffre, jamais un « 0 » figé.
 */
export function Compteur({
  valeur,
  suffixe = "",
  duree = 1100,
}: {
  valeur: number;
  suffixe?: string;
  duree?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [affiche, setAffiche] = useState(valeur);

  useEffect(() => {
    const noeud = ref.current;
    if (!noeud) return;

    const sansMouvement = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (sansMouvement || typeof IntersectionObserver === "undefined") return;

    const observateur = new IntersectionObserver(
      (entrees) => {
        for (const e of entrees) {
          if (!e.isIntersecting) continue;
          observateur.disconnect();

          const depart = performance.now();
          const pas = (maintenant: number) => {
            const t = Math.min((maintenant - depart) / duree, 1);
            // Sortie cubique : rapide au début, posée à la fin. Un compteur
            // linéaire paraît mécanique.
            const adouci = 1 - Math.pow(1 - t, 3);
            setAffiche(Math.round(valeur * adouci));
            if (t < 1) requestAnimationFrame(pas);
          };
          setAffiche(0);
          requestAnimationFrame(pas);
        }
      },
      { threshold: 0.4 },
    );

    observateur.observe(noeud);
    return () => observateur.disconnect();
  }, [valeur, duree]);

  return (
    <span ref={ref} className="tabular-nums">
      {affiche.toLocaleString("fr-FR")}
      {suffixe}
    </span>
  );
}
