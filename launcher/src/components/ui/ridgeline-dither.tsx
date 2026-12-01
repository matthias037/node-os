"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { creerScene, peindreScene, rdfHex, rdfPack, type Scene } from "@/lib/vitrine/cretes";

/**
 * Des chaînes de montagnes en tramage ordonné, dans la brume (23/10/2026).
 *
 * Demande de Matthias, devant le bandeau sombre d'une page métier : « change
 * ses fonds avec une animation dans ce style-là », le composant « Ridgeline
 * Dither Footer ». On en garde le moteur — six crêtes en bruit, tramées en
 * Bayer 8 × 8, une brume qui dérive, que le pointeur écarte comme une lanterne,
 * une légère parallaxe, un coup de vent au clic — et l'on jette le pied de
 * page : colonnes, liens, réseaux sociaux, altimètre.
 *
 * Écarts avec l'original, tous voulus :
 *   • le « papier » est TRANSPARENT (alpha 0) : la brume laisse voir le fond de
 *     nuit et son halo carmin, posés dessous ;
 *   • AUCUNE révélation : l'original faisait monter les crêtes et lever la
 *     brume pendant deux secondes. « Il y a toujours le fond d'avant qui charge
 *     au début » (Matthias, 23/10/2026) : la scène est là, telle quelle, dès le
 *     premier affichage — d'abord l'image fixe que le serveur envoie
 *     (`repli`, calculée par le même `peindreScene`), puis ce canvas, peint
 *     avant même que le navigateur n'affiche, qui la recouvre à l'identique ;
 *   • le pointeur ne s'arme qu'à la SOURIS (brief § 5 : au doigt, la scène
 *     bougerait pendant qu'on fait défiler), et il est lu sur la section
 *     parente — le texte posé par-dessus ne coupe pas l'effet ;
 *   • sous `prefers-reduced-motion`, une seule image, puis plus rien ne bouge.
 *
 * Décor seulement : caché aux technologies d'assistance, transparent au
 * pointeur, en pause hors de vue.
 *
 * ⚠️  Ce qu'il coûte, mesuré le 23/10/2026 sur un bandeau de 1 440 × 657 px :
 *     28 % d'un cœur au repos avec des points de 2 px à 30 images par seconde
 *     — trop pour un fond. Points de 3 px et 15 images par seconde quand seule
 *     la brume dérive (elle avance de quelques points par seconde : rien ne se
 *     voit) ; pleine cadence sous la souris.
 */

/** Une image toutes les … ms quand seule la brume dérive. */
const IMAGE_AU_REPOS = 66;

export type RidgelineDitherProps = {
  /** Les teintes, de la brume (transparente) à la crête la plus proche. Au moins deux. */
  tones: readonly string[];
  /** Quelle chaîne tirer. Un entier quelconque : une page, une chaîne. */
  seed?: number;
  /** Combien de crêtes s'enfoncent dans la brume, de 2 à 9. */
  ridges?: number;
  /** Taille d'un point de trame, en px CSS. */
  pixel?: number;
  /** Épaisseur de la brume, de 0 à 1. */
  mist?: number;
  /** Vitesse de la brume ; 0 la fige. */
  drift?: number;
  /** Rayon, en px, de la clairière que fait le pointeur. */
  radius?: number;
  /**
   * L'image fixe de la même scène, envoyée par le serveur : visible tant que le
   * canvas n'a pas peint, puis masquée.
   */
  repli?: React.ReactNode;
  className?: string;
};

export function RidgelineDither({
  tones,
  seed = 7,
  ridges = 6,
  pixel = 3,
  mist = 0.75,
  drift = 1,
  radius = 140,
  repli,
  className,
}: RidgelineDitherProps) {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const layers = Math.max(2, Math.min(9, Math.round(ridges)));
  const opts = React.useRef({ mist, drift, radius });
  opts.current = { mist, drift, radius };
  const key = [seed, layers, pixel, tones.join(",")].join("|");

  // Avant l'affichage : la première image est peinte avant que le navigateur
  // ne montre quoi que ce soit du composant hydraté.
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const zone = root?.parentElement;
    if (!root || !canvas || !zone) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // La première teinte est le papier : transparente.
    const pal = new Uint32Array(tones.map((t, i) => rdfPack(rdfHex(t) ?? [128, 128, 128], i === 0 ? 0 : 255)));
    const nTones = pal.length;
    // La brume part de zéro au montage, comme dans l'image du serveur.
    const t0 = performance.now();

    let p = 3;
    let scene: Scene | null = null;
    let img: ImageData | null = null;
    let buf = new Uint32Array(0);
    let idx = new Uint8Array(0);

    let raf = 0;
    let visible = true;
    let lastDraw = 0;
    let lastTick = t0;
    // Le pointeur, en cases : la cible, et sa valeur adoucie.
    let tx = 0;
    let ty = 0;
    let ex = 0;
    let ey = 0;
    let inside = false;
    let clear = 0;
    // La parallaxe, de -1 à 1 : cible et valeur adoucie.
    let pt = 0;
    let pe = 0;
    let windV = 0;
    let windX = 0;

    const layout = () => {
      const rect = root.getBoundingClientRect();
      p = Math.max(1, Math.round(pixel));
      const cols = Math.max(8, Math.ceil(rect.width / p));
      const rows = Math.max(8, Math.ceil(rect.height / p));
      canvas.width = cols;
      canvas.height = rows;
      canvas.style.width = `${cols * p}px`;
      canvas.style.height = `${rows * p}px`;
      img = ctx.createImageData(cols, rows);
      buf = new Uint32Array(img.data.buffer);
      idx = new Uint8Array(cols * rows);
      scene = creerScene(cols, rows, layers, seed, p);
    };

    const draw = (now: number) => {
      if (!img || !scene) return;
      const o = opts.current;
      const dt = Math.min(64, now - lastTick);
      lastTick = now;
      const ease = 1 - Math.pow(0.82, dt / 16.7);
      const slow = 1 - Math.pow(0.93, dt / 16.7);
      ex += (tx - ex) * ease;
      ey += (ty - ey) * ease;
      clear += ((inside ? 1 : 0) - clear) * slow;
      pe += ((reduced ? 0 : pt) - pe) * slow;
      windV *= Math.pow(0.965, dt / 16.7);
      windX += (windV * dt) / 1000;
      peindreScene(
        scene,
        {
          brume: (reduced ? 0 : ((now - t0) / 1000) * 0.045 * Math.max(0, o.drift)) + windX,
          parallaxe: pe,
          epaisseur: o.mist,
          clairiere: clear,
          x: ex,
          y: ey,
          rayon: o.radius / p,
        },
        nTones,
        idx,
      );
      for (let i = 0; i < idx.length; i++) buf[i] = pal[idx[i]];
      ctx.putImageData(img, 0, 0);
      // Le canvas a peint : l'image du serveur peut s'effacer.
      root.dataset.pret = "";
    };

    // Pleine cadence sous le pointeur ou dans un coup de vent ; la seule dérive
    // de la brume se contente de quinze images par seconde.
    const busy = () => inside || Math.abs(windV) > 0.002 || Math.abs(pt - pe) > 0.001 || clear > 0.005;

    const loop = (now: number) => {
      raf = 0;
      if (!visible) return;
      if (busy() || now - lastDraw > IMAGE_AU_REPOS) {
        draw(now);
        lastDraw = now;
      }
      if (opts.current.drift > 0 || busy()) raf = requestAnimationFrame(loop);
    };
    const wake = () => {
      if (!raf && visible && !reduced) raf = requestAnimationFrame(loop);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduced || !scene) return;
      const b = zone.getBoundingClientRect();
      pt = b.width > 0 ? ((e.clientX - b.left) / b.width) * 2 - 1 : 0;
      const s = root.getBoundingClientRect();
      const lx = (e.clientX - s.left) / p;
      const ly = (e.clientY - s.top) / p;
      const was = inside;
      inside = lx >= 0 && ly >= 0 && lx < scene.cols && ly < scene.rows;
      tx = lx;
      ty = ly;
      if (inside && !was) {
        ex = tx;
        ey = ty;
      }
      wake();
    };
    const onLeave = () => {
      pt = 0;
      inside = false;
      wake();
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduced || !inside || !scene) return;
      if ((e.target as HTMLElement).closest("a,button")) return;
      // Un coup de vent chasse la brume, loin du côté cliqué.
      windV += tx < scene.cols / 2 ? 1.4 : -1.4;
      wake();
    };

    layout();
    draw(t0);
    lastDraw = t0;
    wake();

    zone.addEventListener("pointermove", onMove);
    zone.addEventListener("pointerleave", onLeave);
    zone.addEventListener("pointerdown", onDown);
    const ro = new ResizeObserver(() => {
      layout();
      draw(performance.now());
      wake();
    });
    ro.observe(root);
    const io = new IntersectionObserver((entries) => {
      visible = entries[0] ? entries[0].isIntersecting : true;
      if (visible) {
        lastTick = performance.now();
        wake();
      }
    });
    io.observe(root);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      zone.removeEventListener("pointermove", onMove);
      zone.removeEventListener("pointerleave", onLeave);
      zone.removeEventListener("pointerdown", onDown);
    };
    // `tones` et les réglages passent par `key` et `opts` : le dessin ne se refait que s'ils changent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div ref={rootRef} aria-hidden className={cn("group/cretes pointer-events-none absolute overflow-hidden", className)}>
      {repli ? <div className="absolute inset-0 group-data-[pret]/cretes:invisible">{repli}</div> : null}
      <canvas ref={canvasRef} className="absolute bottom-0 left-0 block max-w-none [image-rendering:pixelated]" />
    </div>
  );
}
