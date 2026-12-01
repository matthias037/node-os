"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Une grille fine qui prend la couleur là où passe le pointeur, puis la rend
 * un instant plus tard (composant « grid pulse », 23/10/2026). Posée sous la
 * colonne « Le socle, pour tous » du menu Logiciels, à la demande de
 * Matthias : « ramener un petit peu de couleurs dans le sous-menu ».
 *
 * Décor seulement : caché aux technologies d'assistance, transparent au
 * pointeur, dessiné sur un seul canvas qui dort dès que rien n'est allumé,
 * en pause hors de vue, immobile pour qui demande moins de mouvement.
 *
 * Seul écart avec l'original : les jetons de couleur de NØDE (`--color-ink`)
 * au lieu de ceux de shadcn (`--color-foreground`), absents ici.
 */

export type GridPulseProps = Omit<React.ComponentPropsWithoutRef<"div">, "children"> & {
  /** Taille d'une case, en px. Les filets et les cases allumées la partagent. */
  cell?: number;
  /** Jusqu'où, en cases, le pointeur allume encore. */
  reach?: number;
  /** Combien de cases s'allument seules à chaque battement : la grille n'est jamais morte. */
  ambient?: number;
  /** Un plafond, pour qu'un geste rapide n'allume pas tout le champ. */
  maxLit?: number;
  /** Les éléments dont les lignes de texte restent à l'écart de la lumière, cherchés dans le parent. */
  avoid?: string;
};

/** Teinte en haut du champ, et combien elle tourne jusqu'en bas : du jaune au vert par l'orange, le rouge, le magenta et le bleu. */
const HUE_TOP = 60;
const HUE_SPAN = 270;
/** Chaque case prend l'une de ces clartés : un balayage se lit comme un nuancier, pas comme un aplat. */
const TINTS = [88, 80, 72, 64, 56];
const TINTS_DARK = [72, 65, 58, 51, 44];
/** Ce qui reste d'une case juste derrière une ligne de texte. */
const FAINT = 0.13;
/** En combien de cases elle retrouve toute sa force. */
const FADE = 2.2;
/** Marge gardée autour de chaque ligne de texte, en px. */
const PAD = 5;
const FADE_IN = 160;
const FADE_OUT = 750;

type Cell = {
  col: number;
  row: number;
  colour: string;
  /** La part de sa couleur qu'a le droit de prendre la case, de 0 à 1. */
  dim: number;
  born: number;
  /** Quand elle commence à s'éteindre. */
  until: number;
};

const easeOut = (t: number) => 1 - (1 - t) ** 2;
const easeIn = (t: number) => t * t;

export function GridPulse({
  cell = 24,
  reach = 2.6,
  ambient = 2,
  maxLit = 180,
  avoid = "[data-grid-avoid]",
  className,
  style,
  ...props
}: GridPulseProps) {
  const box = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const el = box.current;
    const paper = canvas.current;
    const ctx = paper?.getContext("2d");
    if (!el || !paper || !ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cols = 1;
    let rows = 1;
    let width = 0;
    let height = 0;
    let clear: DOMRect[] = [];
    let tints = TINTS;
    const cells = new Map<string, Cell>();

    // Fond clair ou sombre, lu sur la couleur du texte héritée : la grille suit
    // tout changement de thème. Résolu par un pixel, les couleurs calculées
    // pouvant être en oklch.
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const readTheme = () => {
      if (!probe) return;
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = getComputedStyle(el).color;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
      const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5;
      tints = light ? TINTS_DARK : TINTS;
    };

    // On protège les LIGNES de texte, pas les boîtes qui les portent : un
    // paragraphe garde sa largeur sur sa dernière ligne courte, et la boîte
    // tiendrait éteinte une bande où il n'y a rien à lire.
    const measureText = () => {
      const bounds = el.getBoundingClientRect();
      const scope = el.parentElement ?? document;
      clear = [...scope.querySelectorAll(avoid)].flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        const boxes = lines.length > 0 ? lines : [node.getBoundingClientRect()];
        return boxes.map(
          (r) =>
            new DOMRect(
              r.left - bounds.left - PAD,
              r.top - bounds.top - PAD,
              r.width + PAD * 2,
              r.height + PAD * 2,
            ),
        );
      });
    };

    const measure = () => {
      width = el.clientWidth;
      height = el.clientHeight;
      cols = Math.max(1, Math.ceil(width / cell));
      rows = Math.max(1, Math.ceil(height / cell));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      paper.width = Math.round(width * dpr);
      paper.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      readTheme();
      measureText();
      wake();
    };

    /** L'éclat permis à une case, selon sa distance à la ligne de texte la plus proche. */
    const brightness = (col: number, row: number) => {
      const x = col * cell + cell / 2;
      const y = row * cell + cell / 2;
      let nearest = Number.POSITIVE_INFINITY;
      for (const r of clear) {
        const dx = Math.max(r.left - x, 0, x - r.right);
        const dy = Math.max(r.top - y, 0, y - r.bottom);
        nearest = Math.min(nearest, Math.hypot(dx, dy));
        if (nearest === 0) break;
      }
      if (nearest === Number.POSITIVE_INFINITY) return 1;
      return FAINT + (1 - FAINT) * Math.min(1, nearest / (FADE * cell));
    };

    const ink = (row: number) => {
      const t = rows > 1 ? Math.min(1, row / (rows - 1)) : 0;
      const hue = (((HUE_TOP - t * HUE_SPAN) % 360) + 360) % 360;
      const tint = tints[Math.floor(Math.random() * tints.length)];
      return `hsl(${Math.round(hue)} 94% ${tint}%)`;
    };

    // Une seule boucle dessine toutes les cases ; elle ne tourne que si quelque chose est allumé.
    let frame = 0;
    const draw = (now: number) => {
      frame = 0;
      ctx.clearRect(0, 0, width, height);
      for (const [key, c] of cells) {
        let alpha: number;
        if (now < c.until) {
          alpha = easeOut(Math.min(1, (now - c.born) / FADE_IN));
        } else {
          const t = (now - c.until) / FADE_OUT;
          if (t >= 1) {
            cells.delete(key);
            continue;
          }
          alpha = 1 - easeIn(t);
        }
        ctx.globalAlpha = alpha * c.dim;
        ctx.fillStyle = c.colour;
        // Rentrée d'un filet : la grille se voit encore entre deux cases allumées.
        ctx.fillRect(c.col * cell + 1, c.row * cell + 1, cell - 1, cell - 1);
      }
      ctx.globalAlpha = 1;
      if (cells.size > 0) frame = requestAnimationFrame(draw);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    /** Allume une case, sauf hors de la grille ou déjà allumée. */
    const light = (col: number, row: number, hold: number) => {
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      if (cells.size >= maxLit) return;
      const key = `${col},${row}`;
      const now = performance.now();
      const lit = cells.get(key);
      if (lit && now < lit.until) return;
      // Reprise pendant qu'elle s'éteint, elle repart d'où elle en était au lieu de clignoter.
      let born = now;
      if (lit) {
        const faded = 1 - easeIn(Math.min(1, (now - lit.until) / FADE_OUT));
        born = now - (1 - Math.sqrt(1 - faded)) * FADE_IN;
      }
      cells.set(key, {
        col,
        row,
        colour: lit?.colour ?? ink(row),
        dim: brightness(col, row),
        born,
        until: now + hold,
      });
      wake();
    };

    // Le pointeur peint. Plus une case en est loin, moins elle s'allume souvent :
    // le bord de la traînée s'effrite au lieu d'avancer d'un bloc.
    let pending = 0;
    let at: { x: number; y: number } | null = null;
    const paint = () => {
      pending = 0;
      if (!at) return;
      const cx = Math.floor(at.x / cell);
      const cy = Math.floor(at.y / cell);
      const span = Math.ceil(reach);
      for (let dy = -span; dy <= span; dy++) {
        for (let dx = -span; dx <= span; dx++) {
          const away = Math.hypot(dx, dy);
          if (away > reach) continue;
          if (Math.random() > 1 - away / (reach + 0.6)) continue;
          light(cx + dx, cy + dy, 260 + Math.random() * 900);
        }
      }
    };
    // Écouté sur la fenêtre : la grille est sous le contenu et ne reçoit jamais le pointeur.
    const onMove = (event: PointerEvent) => {
      const bounds = el.getBoundingClientRect();
      at = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      if (!pending) pending = requestAnimationFrame(paint);
    };

    // Quelques cases s'allument seules : la grille vit dès l'ouverture, et sur
    // un écran sans pointeur. En pause hors de vue.
    let visible = true;
    let beat = 0;
    const drift = () => {
      beat = window.setTimeout(drift, 1400 + Math.random() * 1800);
      if (!visible || document.hidden) return;
      for (let i = 0; i < ambient; i++) {
        light(Math.floor(Math.random() * cols), Math.floor(Math.random() * rows), 900 + Math.random() * 1600);
      }
    };
    beat = window.setTimeout(drift, 500);

    const sight = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
    });
    sight.observe(el);
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    // Un texte ajouté, retiré ou réécrit déplace les lignes à protéger.
    let recheck = 0;
    const copy = new MutationObserver(() => {
      if (!recheck) {
        recheck = requestAnimationFrame(() => {
          recheck = 0;
          measureText();
        });
      }
    });
    copy.observe(el.parentElement ?? document.body, { childList: true, subtree: true, characterData: true });
    const theme = new MutationObserver(readTheme);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", readTheme);
    measure();
    // Les lignes bougent une fois les polices arrivées.
    document.fonts?.ready.then(measureText).catch(() => {});
    window.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      sight.disconnect();
      resize.disconnect();
      copy.disconnect();
      cancelAnimationFrame(recheck);
      theme.disconnect();
      scheme.removeEventListener("change", readTheme);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
      clearTimeout(beat);
      window.removeEventListener("pointermove", onMove);
    };
  }, [cell, reach, ambient, maxLit, avoid]);

  return (
    <div
      ref={box}
      aria-hidden
      data-slot="grid-pulse"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden",
        // Les filets, discrets seuls, pour que les cases allumées gardent toute leur encre.
        "[--grid-pulse-line:color-mix(in_oklab,var(--color-ink)_7%,transparent)]",
        // S'efface en bas, pour que ce qui suit puisse passer dessus.
        "[mask-image:linear-gradient(to_bottom,#000_92%,transparent)]",
        className,
      )}
      style={
        {
          "--grid-pulse-cell": `${cell}px`,
          backgroundImage:
            "linear-gradient(to right, var(--grid-pulse-line) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-pulse-line) 1px, transparent 1px)",
          backgroundSize: "var(--grid-pulse-cell) var(--grid-pulse-cell)",
          ...style,
        } as React.CSSProperties
      }
      {...props}
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  );
}
