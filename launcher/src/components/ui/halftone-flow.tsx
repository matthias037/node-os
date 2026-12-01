"use client";

import { useEffect, useRef, type CSSProperties } from "react";

/**
 * Flux en demi-teinte — un fond animé en WebGL, en trame de points.
 *
 * ── D'où il vient, et ce qu'on en a gardé ───────────────────────────────────
 *
 * Le composant d'origine (« Nexus unified halftone flow ») est une iframe qui
 * embarque une page entière : Tailwind, GSAP et Iconify chargés depuis trois
 * CDN, des avatars depuis un serveur tiers, un formulaire, un pied de page.
 * Trois tiers de plus recevraient l'adresse IP de chaque visiteur — sur un
 * site dont la page « confiance » nomme ses sous-traitants un par un.
 *
 * On garde ce qui fait l'animation : le shader. Sa mathématique est reprise
 * telle quelle ; seules les trois couleurs sont devenues des uniformes, pour
 * que la trame porte celles de la charte et non un orange sur noir.
 *
 * ── Ce qu'il ne coûte pas ───────────────────────────────────────────────────
 *
 *   • hors écran ou onglet masqué, la boucle s'arrête (observateur
 *     d'intersection et `visibilitychange`) ;
 *   • `prefers-reduced-motion` : une seule image est dessinée, puis plus rien ;
 *   • la densité de pixels est plafonnée à 1,5 — au-delà, le calcul par pixel
 *     double sans que l'œil y gagne ;
 *   • sans WebGL, le canevas reste vide et transparent : le fond de la
 *     section fait l'affaire. Rien ne casse, rien ne s'affiche à moitié.
 *
 * ⚠️  État par défaut = état d'arrivée, comme partout sur la page publique :
 *     ce composant n'est jamais la condition d'affichage d'un texte.
 */

export type HalftoneFlowProps = {
  /** Les trois couleurs de la trame, du fond aux points les plus vifs. */
  palette?: { sombre: string; moyen: string; clair: string };
  /** Pas de la trame, en pixels CSS. Plus petit = plus fin. */
  grille?: number;
  /** Multiplicateur du temps : 1 = le rythme d'origine. */
  vitesse?: number;
  /** Réglages hérités du composant d'origine, appliqués en filtre CSS. */
  hue?: number;
  saturation?: number;
  brightness?: number;
  className?: string;
  style?: CSSProperties;
};

const DPR_MAX = 1.5;

/** Instant figé pour l'image fixe : assez loin du départ pour que la trame soit formée. */
const INSTANT_FIXE = 9;

const VERTEX = `
attribute vec4 aVertexPosition;
void main() { gl_Position = aVertexPosition; }
`;

/* Le shader d'origine, aux couleurs près (uniformes) et au fond près : entre
   les points, l'original peignait du noir ; ici la couleur sombre, pour que le
   canevas se fonde dans la section qui le porte. */
const FRAGMENT = `
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_grid;
uniform vec3 u_sombre;
uniform vec3 u_moyen;
uniform vec3 u_clair;

mat2 rot(float a) {
  float s = sin(a), c = cos(a);
  return mat2(c, -s, s, c);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_resolution.x / u_resolution.y;

  vec2 flow_uv = p;
  float time = u_time * 0.4;

  for (float i = 1.0; i < 4.0; i++) {
    flow_uv *= rot(time * 0.1);
    flow_uv.x += sin(flow_uv.y * 2.0 * i + time) * 0.5;
    flow_uv.y += cos(flow_uv.x * 1.5 * i - time * 0.8) * 0.5;
  }

  float intensity = sin(flow_uv.x * 2.0 + flow_uv.y * 3.0) * 0.5 + 0.5;

  vec3 fluid = mix(u_sombre, u_moyen, smoothstep(0.2, 0.6, intensity));
  fluid = mix(fluid, u_clair, smoothstep(0.7, 1.0, intensity));

  vec2 grid_uv = gl_FragCoord.xy / u_grid;
  vec2 cell_uv = fract(grid_uv) - 0.5;

  float dist = length(cell_uv);
  float radius = intensity * 0.45;
  float dot_mask = smoothstep(radius, radius - 0.1, dist);

  vec3 final_color = mix(u_sombre, fluid, dot_mask);
  final_color += fluid * 0.15;

  gl_FragColor = vec4(final_color, 1.0);
}
`;

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

/** `#rrggbb` → composantes dans [0, 1]. Une couleur illisible rend du noir, jamais une erreur. */
function versVec3(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compiler(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function HalftoneFlow({
  palette = { sombre: "#000000", moyen: "#cc1a0d", clair: "#ff9933" },
  grille = 6,
  vitesse = 1,
  hue = 0,
  saturation = 1,
  brightness = 1,
  className,
  style,
}: HalftoneFlowProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
    if (!gl) return;

    const vs = compiler(gl, gl.VERTEX_SHADER, VERTEX);
    const fs = compiler(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const positions = new Float32Array([-1, 1, 1, 1, -1, -1, 1, -1]);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "aVertexPosition");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const uResolution = gl.getUniformLocation(program, "u_resolution");
    const uTime = gl.getUniformLocation(program, "u_time");
    const uGrid = gl.getUniformLocation(program, "u_grid");
    gl.uniform3fv(gl.getUniformLocation(program, "u_sombre"), versVec3(palette.sombre));
    gl.uniform3fv(gl.getUniformLocation(program, "u_moyen"), versVec3(palette.moyen));
    gl.uniform3fv(gl.getUniformLocation(program, "u_clair"), versVec3(palette.clair));

    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);

    function dimensionner() {
      if (!canvas || !gl) return;
      const largeur = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const hauteur = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== largeur || canvas.height !== hauteur) {
        canvas.width = largeur;
        canvas.height = hauteur;
      }
      gl.viewport(0, 0, largeur, hauteur);
      gl.uniform2f(uResolution, largeur, hauteur);
      // La trame suit la densité de pixels : même finesse à l'œil sur tout écran.
      gl.uniform1f(uGrid, grille * dpr);
    }

    function dessiner(secondes: number) {
      if (!gl) return;
      gl.uniform1f(uTime, secondes * vitesse);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    const sansMouvement = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const observateurTaille = new ResizeObserver(() => {
      dimensionner();
      if (sansMouvement) dessiner(INSTANT_FIXE);
    });
    observateurTaille.observe(canvas);
    dimensionner();

    // ── Une image, puis le silence ──────────────────────────────────────────
    if (sansMouvement) {
      dessiner(INSTANT_FIXE);
      return () => {
        observateurTaille.disconnect();
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      };
    }

    // ── La boucle, seulement quand on la regarde ────────────────────────────
    let visible = true;
    let cadre = 0;
    const depart = performance.now();

    function boucle(maintenant: number) {
      cadre = 0;
      if (!visible || document.hidden) return;
      dessiner((maintenant - depart) / 1000);
      cadre = requestAnimationFrame(boucle);
    }
    function relancer() {
      if (cadre === 0 && visible && !document.hidden) cadre = requestAnimationFrame(boucle);
    }

    const observateurVue = new IntersectionObserver(
      (entrees) => {
        visible = entrees.some((e) => e.isIntersecting);
        relancer();
      },
      { threshold: 0 },
    );
    observateurVue.observe(canvas);
    document.addEventListener("visibilitychange", relancer);
    relancer();

    return () => {
      if (cadre) cancelAnimationFrame(cadre);
      observateurVue.disconnect();
      observateurTaille.disconnect();
      document.removeEventListener("visibilitychange", relancer);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [palette.sombre, palette.moyen, palette.clair, grille, vitesse]);

  const safeHue = clamp(hue, -180, 180);
  const safeSaturation = clamp(saturation, 0, 2);
  const safeBrightness = clamp(brightness, 0.35, 1.65);
  const filter =
    safeHue === 0 && safeSaturation === 1 && safeBrightness === 1
      ? undefined
      : `hue-rotate(${safeHue}deg) saturate(${safeSaturation}) brightness(${safeBrightness})`;

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={className}
      // ⚠️  `width`/`height` sont ici des DÉFAUTS, et `style` est étalé après :
      //     un appelant les redéfinit par `style`, jamais par une classe —
      //     un style en ligne l'emporte toujours sur une règle de feuille.
      //     Une classe `h-[44rem]` posée sur ce composant reste sans effet.
      style={{ display: "block", width: "100%", height: "100%", filter, ...style }}
    />
  );
}

export default HalftoneFlow;
