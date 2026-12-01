"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- a port of a small WebGL helper (minigl), typed loosely on purpose */

import { useEffect, useRef } from "react";

/**
 * GradientWave : un dégradé ondulant en WebGL (21/10/2026, composant fourni par
 * Matthias, d'après le « minigl » des dégradés animés). Adapté ici :
 *   • il prend la taille de son CONTENEUR (ResizeObserver), pas celle de la fenêtre ;
 *   • il s'arrête hors de l'écran (IntersectionObserver) ;
 *   • une seule image si le visiteur demande moins d'animations ;
 *   • il nettoie ses écouteurs ; sans WebGL, le conteneur garde sa couleur de fond.
 * Décor : aria-hidden.
 */

function normalizeColor(hexCode: number): number[] {
  return [((hexCode >> 16) & 255) / 255, ((hexCode >> 8) & 255) / 255, (255 & hexCode) / 255];
}

class MiniGl {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  meshes: any[] = [];
  commonUniforms: any;
  width?: number;
  height?: number;
  Material: any;
  Uniform: any;
  PlaneGeometry: any;
  Mesh: any;
  Attribute: any;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = this.canvas.getContext("webgl", { antialias: true });
    if (!gl) throw new Error("WebGL not supported");
    this.gl = gl;
    const context = this.gl;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the nested classes need the instance
    const _miniGl = this;

    this.Uniform = class {
      type = "float";
      value: any;
      typeFn: string;
      excludeFrom?: string;
      transpose?: boolean;
      constructor(e: any) {
        Object.assign(this, e);
        const typeMap: Record<string, string> = { float: "1f", int: "1i", vec2: "2fv", vec3: "3fv", vec4: "4fv", mat4: "Matrix4fv" };
        this.typeFn = typeMap[this.type] || "1f";
      }
      update(location: any): void {
        if (this.value === undefined || location === null) return;
        const fn = `uniform${this.typeFn}`;
        if (this.typeFn.indexOf("Matrix") === 0) (context as any)[fn](location, this.transpose || false, this.value);
        else (context as any)[fn](location, this.value);
      }
      getDeclaration(name: string, type: string, length?: number): string {
        if (this.excludeFrom === type) return "";
        if (this.type === "array") {
          return this.value[0].getDeclaration(name, type, this.value.length) + `\nconst int ${name}_length = ${this.value.length};`;
        }
        if (this.type === "struct") {
          let nameNoPrefix = name.replace("u_", "");
          nameNoPrefix = nameNoPrefix.charAt(0).toUpperCase() + nameNoPrefix.slice(1);
          const fields = Object.entries(this.value)
            .map(([n, u]: [string, any]) => u.getDeclaration(n, type).replace(/^uniform/, ""))
            .join("");
          return `uniform struct ${nameNoPrefix}\n{\n${fields}\n} ${name}${length ? `[${length}]` : ""};`;
        }
        return `uniform ${this.type} ${name}${length ? `[${length}]` : ""};`;
      }
    };

    this.Attribute = class {
      type: number = context.FLOAT;
      normalized = false;
      buffer: WebGLBuffer;
      target!: number;
      size!: number;
      values?: Float32Array | Uint16Array;
      constructor(e: any) {
        this.buffer = context.createBuffer()!;
        Object.assign(this, e);
      }
      update(): void {
        if (this.values) {
          context.bindBuffer(this.target, this.buffer);
          context.bufferData(this.target, this.values, context.STATIC_DRAW);
        }
      }
      attach(e: string, t: WebGLProgram): number {
        const n = context.getAttribLocation(t, e);
        if (this.target === context.ARRAY_BUFFER) {
          context.bindBuffer(this.target, this.buffer);
          context.enableVertexAttribArray(n);
          context.vertexAttribPointer(n, this.size, this.type, this.normalized, 0, 0);
        }
        return n;
      }
      use(e: number): void {
        context.bindBuffer(this.target, this.buffer);
        if (this.target === context.ARRAY_BUFFER) {
          context.enableVertexAttribArray(e);
          context.vertexAttribPointer(e, this.size, this.type, this.normalized, 0, 0);
        }
      }
    };

    this.Material = class {
      uniforms: any;
      uniformInstances: any[] = [];
      program!: WebGLProgram;
      constructor(vertexShaders: string, fragments: string, uniforms: any = {}) {
        const getShader = (type: number, source: string): WebGLShader => {
          const shader = context.createShader(type)!;
          context.shaderSource(shader, source);
          context.compileShader(shader);
          if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) throw new Error(`Shader: ${context.getShaderInfoLog(shader)}`);
          return shader;
        };
        const declarations = (u: any, type: string) =>
          Object.entries(u)
            .map(([name, value]: [string, any]) => value.getDeclaration(name, type))
            .join("\n");
        this.uniforms = uniforms;
        const prefix = "precision highp float;";
        const vertexSource = `${prefix}
attribute vec4 position;
attribute vec2 uv;
attribute vec2 uvNorm;
${declarations(_miniGl.commonUniforms, "vertex")}
${declarations(uniforms, "vertex")}
${vertexShaders}`;
        const fragmentSource = `${prefix}
${declarations(_miniGl.commonUniforms, "fragment")}
${declarations(uniforms, "fragment")}
${fragments}`;
        this.program = context.createProgram()!;
        context.attachShader(this.program, getShader(context.VERTEX_SHADER, vertexSource));
        context.attachShader(this.program, getShader(context.FRAGMENT_SHADER, fragmentSource));
        context.linkProgram(this.program);
        if (!context.getProgramParameter(this.program, context.LINK_STATUS)) throw new Error(`Program: ${context.getProgramInfoLog(this.program)}`);
        context.useProgram(this.program);
        this.attachUniforms(undefined, _miniGl.commonUniforms);
        this.attachUniforms(undefined, this.uniforms);
      }
      attachUniforms(name: string | undefined, uniforms: any): void {
        if (name === undefined) Object.entries(uniforms).forEach(([n, u]) => this.attachUniforms(n, u));
        else if (uniforms.type === "array") uniforms.value.forEach((u: any, i: number) => this.attachUniforms(`${name}[${i}]`, u));
        else if (uniforms.type === "struct") Object.entries(uniforms.value).forEach(([u, i]) => this.attachUniforms(`${name}.${u}`, i));
        else this.uniformInstances.push({ uniform: uniforms, location: context.getUniformLocation(this.program, name) });
      }
    };

    this.PlaneGeometry = class {
      width = 1;
      height = 1;
      attributes: any;
      vertexCount = 0;
      xSegCount = 0;
      ySegCount = 0;
      constructor() {
        this.attributes = {
          position: new _miniGl.Attribute({ target: context.ARRAY_BUFFER, size: 3 }),
          uv: new _miniGl.Attribute({ target: context.ARRAY_BUFFER, size: 2 }),
          uvNorm: new _miniGl.Attribute({ target: context.ARRAY_BUFFER, size: 2 }),
          index: new _miniGl.Attribute({ target: context.ELEMENT_ARRAY_BUFFER, size: 3, type: context.UNSIGNED_SHORT }),
        };
      }
      setTopology(xSegs = 1, ySegs = 1): void {
        this.xSegCount = xSegs;
        this.ySegCount = ySegs;
        this.vertexCount = (xSegs + 1) * (ySegs + 1);
        const quadCount = xSegs * ySegs * 2;
        this.attributes.uv.values = new Float32Array(2 * this.vertexCount);
        this.attributes.uvNorm.values = new Float32Array(2 * this.vertexCount);
        this.attributes.index.values = new Uint16Array(3 * quadCount);
        for (let y = 0; y <= ySegs; y++) {
          for (let x = 0; x <= xSegs; x++) {
            const i = y * (xSegs + 1) + x;
            this.attributes.uv.values[2 * i] = x / xSegs;
            this.attributes.uv.values[2 * i + 1] = 1 - y / ySegs;
            this.attributes.uvNorm.values[2 * i] = (x / xSegs) * 2 - 1;
            this.attributes.uvNorm.values[2 * i + 1] = 1 - (y / ySegs) * 2;
            if (x < xSegs && y < ySegs) {
              const s = y * xSegs + x;
              this.attributes.index.values[6 * s] = i;
              this.attributes.index.values[6 * s + 1] = i + 1 + xSegs;
              this.attributes.index.values[6 * s + 2] = i + 1;
              this.attributes.index.values[6 * s + 3] = i + 1;
              this.attributes.index.values[6 * s + 4] = i + 1 + xSegs;
              this.attributes.index.values[6 * s + 5] = i + 2 + xSegs;
            }
          }
        }
        this.attributes.uv.update();
        this.attributes.uvNorm.update();
        this.attributes.index.update();
      }
      setSize(width = 1, height = 1): void {
        this.width = width;
        this.height = height;
        this.attributes.position.values = new Float32Array(3 * this.vertexCount);
        const offsetX = width / -2;
        const offsetY = height / -2;
        const segWidth = width / this.xSegCount;
        const segHeight = height / this.ySegCount;
        for (let y = 0; y <= this.ySegCount; y++) {
          const posY = offsetY + y * segHeight;
          for (let x = 0; x <= this.xSegCount; x++) {
            const idx = y * (this.xSegCount + 1) + x;
            this.attributes.position.values[3 * idx] = offsetX + x * segWidth;
            this.attributes.position.values[3 * idx + 1] = -posY;
            this.attributes.position.values[3 * idx + 2] = 0;
          }
        }
        this.attributes.position.update();
      }
    };

    this.Mesh = class {
      geometry: any;
      material: any;
      attributeInstances: any[] = [];
      constructor(geometry: any, material: any) {
        this.geometry = geometry;
        this.material = material;
        Object.entries(this.geometry.attributes).forEach(([e, attribute]: [string, any]) => {
          this.attributeInstances.push({ attribute, location: attribute.attach(e, this.material.program) });
        });
        _miniGl.meshes.push(this);
      }
      draw(): void {
        context.useProgram(this.material.program);
        this.material.uniformInstances.forEach(({ uniform, location }: any) => uniform.update(location));
        this.attributeInstances.forEach(({ attribute, location }: any) => attribute.use(location));
        context.drawElements(context.TRIANGLES, this.geometry.attributes.index.values.length, context.UNSIGNED_SHORT, 0);
      }
    };

    const identityMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    this.commonUniforms = {
      projectionMatrix: new this.Uniform({ type: "mat4", value: identityMatrix }),
      modelViewMatrix: new this.Uniform({ type: "mat4", value: identityMatrix }),
      resolution: new this.Uniform({ type: "vec2", value: [1, 1] }),
      aspectRatio: new this.Uniform({ type: "float", value: 1 }),
    };
  }

  setSize(w = 640, h = 480): void {
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
    this.commonUniforms.resolution.value = [w, h];
    this.commonUniforms.aspectRatio.value = w / h;
  }

  setOrthographicCamera(): void {
    this.commonUniforms.projectionMatrix.value = [2 / this.width!, 0, 0, 0, 0, 2 / this.height!, 0, 0, 0, 0, -0.001, 0, 0, 0, 0, 1];
  }

  render(): void {
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clearDepth(1);
    this.meshes.forEach((m) => m.draw());
  }
}

const VERTEX = `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x*34.0)+1.0)*x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ *ns.x + ns.yyyy;
  vec4 y = y_ *ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0)*2.0 + 1.0;
  vec4 s1 = floor(b1)*2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
  vec3 p0 = vec3(a0.xy,h.x);
  vec3 p1 = vec3(a0.zw,h.y);
  vec3 p2 = vec3(a1.xy,h.z);
  vec3 p3 = vec3(a1.zw,h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
vec3 blendNormal(vec3 base, vec3 blend) { return blend; }
vec3 blendNormal(vec3 base, vec3 blend, float opacity) { return (blend * opacity + base * (1.0 - opacity)); }
varying vec3 v_color;
void main() {
  float time = u_time * u_global.noiseSpeed;
  vec2 noiseCoord = resolution * uvNorm * u_global.noiseFreq;
  float tilt = resolution.y / 2.0 * uvNorm.y;
  float incline = resolution.x * uvNorm.x / 2.0 * u_vertDeform.incline;
  float offset = resolution.x / 2.0 * u_vertDeform.incline * mix(u_vertDeform.offsetBottom, u_vertDeform.offsetTop, uv.y);
  float noise = snoise(vec3(
    noiseCoord.x * u_vertDeform.noiseFreq.x + time * u_vertDeform.noiseFlow,
    noiseCoord.y * u_vertDeform.noiseFreq.y,
    time * u_vertDeform.noiseSpeed + u_vertDeform.noiseSeed
  )) * u_vertDeform.noiseAmp;
  noise *= 1.0 - pow(abs(uvNorm.y), 2.0);
  noise = max(0.0, noise);
  vec3 pos = vec3(position.x, position.y + tilt + incline + noise - offset, position.z);
  v_color = u_baseColor;
  for (int i = 0; i < u_waveLayers_length; i++) {
    if (u_active_colors[i + 1] == 1.) {
      WaveLayers layer = u_waveLayers[i];
      float layerNoise = smoothstep(layer.noiseFloor, layer.noiseCeil,
        snoise(vec3(noiseCoord.x * layer.noiseFreq.x + time * layer.noiseFlow, noiseCoord.y * layer.noiseFreq.y, time * layer.noiseSpeed + layer.noiseSeed)) / 2.0 + 0.5);
      v_color = blendNormal(v_color, layer.color, pow(layerNoise, 4.));
    }
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`;

const FRAGMENT = `
varying vec3 v_color;
void main() {
  vec3 color = v_color;
  if (u_darken_top == 1.0) {
    vec2 st = gl_FragCoord.xy/resolution.xy;
    color.g -= pow(st.y + sin(-12.0) * st.x, u_shadow_power) * 0.4;
  }
  gl_FragColor = vec4(color, 1.0);
}`;

class Gradient {
  minigl: MiniGl;
  mesh: any;
  time = 0;
  last = 0;
  animationId?: number;
  isPlaying = false;

  constructor(
    private canvas: HTMLCanvasElement,
    colors: string[],
  ) {
    this.minigl = new MiniGl(canvas);
    const c = colors.map((hex) => normalizeColor(parseInt(hex.replace("#", "0x"), 16)));
    const U = this.minigl.Uniform;
    const uniforms = {
      u_time: new U({ value: 0 }),
      u_shadow_power: new U({ value: 5 }),
      u_darken_top: new U({ value: 0 }),
      u_active_colors: new U({ value: [1, 1, 1, 1], type: "vec4" }),
      u_global: new U({
        value: { noiseFreq: new U({ value: [0.00014, 0.00029], type: "vec2" }), noiseSpeed: new U({ value: 0.000005 }) },
        type: "struct",
      }),
      u_vertDeform: new U({
        value: {
          incline: new U({ value: 0 }),
          offsetTop: new U({ value: -0.5 }),
          offsetBottom: new U({ value: -0.5 }),
          noiseFreq: new U({ value: [3, 4], type: "vec2" }),
          noiseAmp: new U({ value: 320 }),
          noiseSpeed: new U({ value: 10 }),
          noiseFlow: new U({ value: 3 }),
          noiseSeed: new U({ value: 5 }),
        },
        type: "struct",
        excludeFrom: "fragment",
      }),
      u_baseColor: new U({ value: c[0], type: "vec3", excludeFrom: "fragment" }),
      u_waveLayers: new U({ value: [] as any[], excludeFrom: "fragment", type: "array" }),
    };
    for (let i = 1; i < c.length; i++) {
      uniforms.u_waveLayers.value.push(
        new U({
          value: {
            color: new U({ value: c[i], type: "vec3" }),
            noiseFreq: new U({ value: [2 + i / c.length, 3 + i / c.length], type: "vec2" }),
            noiseSpeed: new U({ value: 11 + 0.3 * i }),
            noiseFlow: new U({ value: 6.5 + 0.3 * i }),
            noiseSeed: new U({ value: 5 + 10 * i }),
            noiseFloor: new U({ value: 0.1 }),
            noiseCeil: new U({ value: 0.63 + 0.07 * i }),
          },
          type: "struct",
        }),
      );
    }
    const material = new this.minigl.Material(VERTEX, FRAGMENT, uniforms);
    this.mesh = new this.minigl.Mesh(new this.minigl.PlaneGeometry(), material);
  }

  resize(width: number, height: number): void {
    if (width < 2 || height < 2) return;
    this.minigl.setSize(width, height);
    this.minigl.setOrthographicCamera();
    this.mesh.geometry.setTopology(Math.ceil(width * 0.02), Math.ceil(height * 0.05));
    this.mesh.geometry.setSize(width, height);
  }

  frame(): void {
    this.mesh.material.uniforms.u_time.value = this.time;
    this.minigl.render();
  }

  animate = (timestamp: number): void => {
    if (!this.isPlaying) return;
    this.time += Math.min(timestamp - this.last, 1000 / 15);
    this.last = timestamp;
    this.frame();
    this.animationId = requestAnimationFrame(this.animate);
  };

  start(): void {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.last = performance.now();
    this.animationId = requestAnimationFrame(this.animate);
  }

  stop(): void {
    this.isPlaying = false;
    if (this.animationId) cancelAnimationFrame(this.animationId);
  }
}

interface GradientWaveProps {
  colors?: string[];
  isPlaying?: boolean;
  className?: string;
  shadowPower?: number;
  darkenTop?: boolean;
  noiseSpeed?: number;
  noiseFrequency?: [number, number];
  deform?: {
    incline?: number;
    offsetTop?: number;
    offsetBottom?: number;
    noiseFreq?: [number, number];
    noiseAmp?: number;
    noiseSpeed?: number;
    noiseFlow?: number;
    noiseSeed?: number;
  };
}

const COULEURS = ["#38bdf8", "#ffffff", "#38bdf8", "#ffffff", "#38bdf8", "#ffffff"];
const FREQUENCE: [number, number] = [0.0001, 0.0009];
const DEFORMATION = { incline: 0.5, noiseAmp: 250, noiseFlow: 5 };

/** Built once per mount: pass stable (module-level) values; a prop change is not re-applied. */
export function GradientWave({
  colors = COULEURS,
  isPlaying = true,
  className = "",
  shadowPower = 8,
  darkenTop = false,
  noiseSpeed = 0.00001,
  noiseFrequency = FREQUENCE,
  deform = DEFORMATION,
}: GradientWaveProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const canvas = document.createElement("canvas");
    Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block" });
    container.appendChild(canvas);

    let gradient: Gradient | null = null;
    try {
      gradient = new Gradient(canvas, colors);
      const u = gradient.mesh.material.uniforms;
      u.u_shadow_power.value = shadowPower;
      u.u_darken_top.value = darkenTop ? 1 : 0;
      u.u_global.value.noiseFreq.value = noiseFrequency;
      u.u_global.value.noiseSpeed.value = noiseSpeed;
      for (const [k, v] of Object.entries(deform)) if (u.u_vertDeform.value[k]) u.u_vertDeform.value[k].value = v;
    } catch {
      container.removeChild(canvas); // no WebGL: the container's own background shows
      return;
    }
    const g = gradient;
    const reduit = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const taille = () => {
      g.resize(container.clientWidth, container.clientHeight);
      g.time = reduit ? 4000 : g.time;
      g.frame();
    };
    taille();
    const ro = new ResizeObserver(taille);
    ro.observe(container);
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting && isPlaying && !reduit) g.start();
      else g.stop();
    });
    io.observe(container);
    return () => {
      g.stop();
      ro.disconnect();
      io.disconnect();
      if (container.contains(canvas)) container.removeChild(canvas);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once per mount (see above)
  }, []);

  return <div ref={containerRef} aria-hidden className={`pointer-events-none absolute inset-0 z-0 h-full w-full overflow-hidden ${className}`} />;
}
