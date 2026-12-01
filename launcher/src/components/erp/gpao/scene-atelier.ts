import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";

import { EMPRISE, type Forme, type PlanDAtelier } from "@/lib/erp/plan-atelier";

/**
 * La scène 3D de l'atelier, hors de React (17/10/2026) : React dit QUOI
 * montrer — la pièce, les machines et leur état, les liens, les bacs —, la
 * scène dessine 60 fois par seconde, anime les machines (la broche tourne en
 * production, le voyant clignote en panne) et amène les bacs à leur place.
 * Rien ici ne lit l'ERP.
 *
 * En AMÉNAGEMENT, trois choses se glissent au sol : les machines, les
 * cloisons, les zones. La scène rend la nouvelle position ; React l'écrit dans
 * le plan.
 */

export type Voyant = "production" | "reglage" | "attente" | "arret" | "panne" | "maintenance";
export type NiveauDeCharge = "libre" | "normal" | "tendu" | "surcharge";
export type Objet = "machine" | "cloison" | "zone";

export interface MachineDeScene {
  nom: string;
  libelle: string;
  forme: Forme;
  x: number;
  z: number;
  rot: number;
  voyant: Voyant;
  charge: NiveauDeCharge;
  /** Le texte sous le nom : « Tournage · OF-0141 », « en panne »… */
  detail: string;
  /** Un entretien est dû : une clé flotte au-dessus. */
  entretienDu: boolean;
}

export interface LienDeScene {
  id: string;
  de: string;
  vers: string;
  couleur: string;
  /** Épaisseur du trait, en mètres. */
  epaisseur: number;
  /** Un flux déduit des gammes (non dessiné par la personne) : plus discret. */
  deduit: boolean;
  libelle: string;
}

export interface JetonDeScene {
  ordre: string;
  libelle: string;
  couleur: string;
  x: number;
  z: number;
  y: number;
}

export interface Rappels {
  onChoisir: (nom: string | null) => void;
  onDeplacer: (objet: Objet, id: string, x: number, z: number) => void;
}

const VOYANTS: Record<Voyant, number> = {
  production: 0x22c55e,
  reglage: 0x38bdf8,
  attente: 0xf59e0b,
  arret: 0x94a3b8,
  panne: 0xef4444,
  maintenance: 0x8b5cf6,
};

/** Quelle lampe de la colonne s'allume : 0 rouge (haut), 1 orange, 2 vert. */
const LAMPE: Record<Voyant, number> = { panne: 0, attente: 1, maintenance: 1, reglage: 2, production: 2, arret: -1 };

const CHARGES: Record<NiveauDeCharge, number> = {
  libre: 0x94a3b8,
  normal: 0x22c55e,
  tendu: 0xf59e0b,
  surcharge: 0xef4444,
};

const COULEUR_FORME: Record<Forme, number> = {
  tour: 0x3b82f6,
  centre: 0x6366f1,
  rectifieuse: 0x0ea5e9,
  controle: 0x14b8a6,
  presse: 0xf97316,
  scie: 0xeab308,
  etabli: 0x84cc16,
  autre: 0x64748b,
};

const ZONES: Record<string, { libelle: string; couleur: number }> = {
  stock: { libelle: "Stock matière", couleur: 0x0ea5e9 },
  expedition: { libelle: "Expédition", couleur: 0x22c55e },
  sousTraitance: { libelle: "Sous-traitance", couleur: 0x64748b },
};

function mat(couleur: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.55, metalness: 0.25, ...opts });
}

function boite(l: number, h: number, p: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(l, h, p), m);
  b.position.set(x, y + h / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

function cylindre(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), m);
  c.position.set(x, y, z);
  c.castShadow = true;
  return c;
}

/** Les volumes d'une machine, et la pièce qui TOURNE quand elle produit (mandrin, broche, meule, lame). */
function volumes(forme: Forme): { groupe: THREE.Group; rotor: THREE.Object3D | null; axe: "x" | "y" | "z" } {
  const g = new THREE.Group();
  const corps = mat(0xe2e8f0, { metalness: 0.35 });
  const accent = mat(COULEUR_FORME[forme], { metalness: 0.3 });
  const sombre = mat(0x334155, { metalness: 0.6, roughness: 0.4 });
  const vitre = mat(0x7dd3fc, { transparent: true, opacity: 0.35, metalness: 0.1, roughness: 0.1 });
  const { l, p } = EMPRISE[forme];
  let rotor: THREE.Object3D | null = null;
  let axe: "x" | "y" | "z" = "y";
  switch (forme) {
    case "tour": {
      g.add(boite(l, 0.85, p * 0.8, corps));
      g.add(boite(l * 0.92, 0.9, p * 0.62, accent, 0, 0.85, -0.05));
      g.add(boite(l * 0.88, 0.5, 0.04, vitre, 0, 0.95, p * 0.27));
      const mandrin = new THREE.Group();
      const c = cylindre(0.24, 0.25, sombre);
      c.rotation.z = Math.PI / 2;
      mandrin.add(c);
      for (let i = 0; i < 3; i += 1) {
        const mors = boite(0.06, 0.1, 0.05, mat(0xf8fafc));
        mors.position.set(0.13, Math.cos((i * 2 * Math.PI) / 3) * 0.2, Math.sin((i * 2 * Math.PI) / 3) * 0.2);
        mandrin.add(mors);
      }
      mandrin.position.set(-l * 0.28, 1.3, 0);
      g.add(mandrin);
      rotor = mandrin;
      axe = "x";
      g.add(boite(0.5, 0.45, 0.5, sombre, l * 0.3, 0.85, 0));
      g.add(boite(0.5, 1.3, 0.45, accent, l / 2 - 0.3, 0, p / 2 - 0.2));
      break;
    }
    case "centre": {
      g.add(boite(l, 2.1, p * 0.9, accent));
      g.add(boite(l * 0.6, 1.0, 0.04, vitre, -l * 0.08, 0.7, p * 0.45));
      g.add(boite(0.55, 1.5, 0.4, corps, l / 2 - 0.35, 0.3, p * 0.45));
      g.add(boite(l * 0.98, 0.12, p * 0.88, corps, 0, 2.1, 0));
      const broche = cylindre(0.09, 0.5, sombre, -l * 0.08, 1.35, p * 0.2);
      g.add(broche);
      rotor = broche;
      break;
    }
    case "rectifieuse": {
      g.add(boite(l, 0.95, p * 0.85, corps));
      g.add(boite(l * 0.7, 0.18, p * 0.5, sombre, 0, 0.95, 0));
      g.add(boite(0.7, 0.9, 0.7, accent, 0, 0.95, -p * 0.2));
      const meule = cylindre(0.32, 0.12, mat(0xcbd5e1), 0, 1.35, 0.05);
      meule.rotation.x = Math.PI / 2;
      g.add(meule);
      rotor = meule;
      break;
    }
    case "controle": {
      g.add(boite(l, 0.8, p, sombre));
      g.add(boite(0.12, 1.1, 0.12, accent, -l * 0.38, 0.8, 0));
      g.add(boite(0.12, 1.1, 0.12, accent, l * 0.38, 0.8, 0));
      g.add(boite(l * 0.85, 0.14, 0.18, accent, 0, 1.9, 0));
      const palpeur = boite(0.14, 0.55, 0.14, corps, 0.2, 1.35, 0);
      g.add(palpeur);
      rotor = palpeur;
      break;
    }
    case "presse": {
      g.add(boite(l, 0.8, p, corps));
      g.add(boite(l * 0.9, 1.8, 0.45, accent, 0, 0.8, -p * 0.25));
      g.add(boite(l * 0.8, 0.3, 0.5, sombre, 0, 1.6, 0.1));
      break;
    }
    case "scie": {
      g.add(boite(l, 0.85, p * 0.6, corps));
      g.add(boite(0.7, 0.8, 0.6, accent, -l * 0.15, 0.85, 0));
      const lame = cylindre(0.28, 0.03, mat(0xcbd5e1), -l * 0.15, 1.2, p * 0.32);
      lame.rotation.x = Math.PI / 2;
      g.add(lame);
      rotor = lame;
      break;
    }
    case "etabli": {
      g.add(boite(l, 0.08, p, mat(0xa16207), 0, 0.82));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(boite(0.07, 0.82, 0.07, sombre, sx * (l / 2 - 0.1), 0, sz * (p / 2 - 0.1)));
      g.add(boite(l * 0.9, 0.7, 0.05, accent, 0, 0.9, -p / 2 + 0.05));
      break;
    }
    default:
      g.add(boite(l, 1.4, p, accent));
  }
  return { groupe: g, rotor, axe };
}

interface MachineObjet {
  groupe: THREE.Group;
  lampes: THREE.Mesh[];
  anneau: THREE.Mesh;
  selection: THREE.Mesh;
  etiquette: HTMLDivElement;
  cle: CSS2DObject;
  rotor: THREE.Object3D | null;
  axe: "x" | "y" | "z";
  forme: Forme;
  voyant: Voyant;
}

interface JetonObjet {
  mesh: THREE.Mesh;
  etiquette: HTMLDivElement;
  cible: THREE.Vector3;
}

export class SceneAtelier {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private machines = new Map<string, MachineObjet>();
  private jetons = new Map<string, JetonObjet>();
  private piece = new THREE.Group();
  private objetsDeplacables = new THREE.Group();
  private liens = new THREE.Group();
  private sol: THREE.Mesh;
  private raycaster = new THREE.Raycaster();
  private pointeur = new THREE.Vector2();
  private amenagement = false;
  private glisse: { objet: Objet; id: string; cible: THREE.Object3D; decalage: THREE.Vector3 } | null = null;
  private enfonce: { x: number; y: number } | null = null;
  private image = 0;
  private horloge = new THREE.Clock();
  private observateur: ResizeObserver;
  private dimensions = { largeur: 0, profondeur: 0 };
  private selectionnee: string | null = null;
  private vitesseAnimation = 1;

  constructor(
    private conteneur: HTMLElement,
    private rappels: Rappels,
    sombre: boolean,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = "none";
    conteneur.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.style.position = "absolute";
    this.labels.domElement.style.inset = "0";
    this.labels.domElement.style.pointerEvents = "none";
    conteneur.appendChild(this.labels.domElement);

    this.scene.background = new THREE.Color(sombre ? 0x0b1220 : 0xeef2f7);
    this.scene.fog = new THREE.Fog(sombre ? 0x0b1220 : 0xeef2f7, 60, 160);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 140;

    this.scene.add(new THREE.HemisphereLight(0xffffff, sombre ? 0x1e293b : 0xcbd5e1, sombre ? 0.9 : 1.2));
    const soleil = new THREE.DirectionalLight(0xffffff, sombre ? 1.1 : 1.5);
    soleil.position.set(30, 40, 20);
    soleil.castShadow = true;
    soleil.shadow.mapSize.set(2048, 2048);
    Object.assign(soleil.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60 });
    this.scene.add(soleil);

    this.sol = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(sombre ? 0x1f2937 : 0xd6dbe1, { roughness: 0.95, metalness: 0 }));
    this.sol.rotation.x = -Math.PI / 2;
    this.sol.receiveShadow = true;
    this.scene.add(this.sol, this.piece, this.objetsDeplacables, this.liens);

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.surEnfonce);
    el.addEventListener("pointermove", this.surBouge);
    el.addEventListener("pointerup", this.surRelache);
    el.addEventListener("pointercancel", this.surRelache);

    this.observateur = new ResizeObserver(() => this.redimensionner());
    this.observateur.observe(conteneur);
    this.redimensionner();
    this.boucle();
  }

  // ── La pièce : sol, murs, cloisons, zones ────────────────────────────────

  definirPiece(plan: PlanDAtelier, cadrer: boolean): void {
    const { largeur, profondeur, hauteurMurs, murs } = plan;
    const change = largeur !== this.dimensions.largeur || profondeur !== this.dimensions.profondeur;
    this.dimensions = { largeur, profondeur };
    this.sol.scale.set(largeur, profondeur, 1);
    this.sol.position.set(largeur / 2, 0, profondeur / 2);
    this.vider(this.piece);
    // Le quadrillage au mètre, dans la pièce seulement.
    const pas: number[] = [];
    for (let x = 0; x <= largeur; x += 1) pas.push(x, 0.004, 0, x, 0.004, profondeur);
    for (let z = 0; z <= profondeur; z += 1) pas.push(0, 0.004, z, largeur, 0.004, z);
    const grille = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pas, 3)),
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.22 }),
    );
    this.piece.add(grille);
    if (hauteurMurs > 0) {
      const mur = mat(0x94a3b8, { transparent: true, opacity: 0.25, roughness: 1, metalness: 0 });
      if (murs.nord) this.piece.add(boite(largeur, hauteurMurs, 0.15, mur, largeur / 2, 0, 0));
      if (murs.sud) this.piece.add(boite(largeur, hauteurMurs, 0.15, mur, largeur / 2, 0, profondeur));
      if (murs.ouest) this.piece.add(boite(0.15, hauteurMurs, profondeur, mur, 0, 0, profondeur / 2));
      if (murs.est) this.piece.add(boite(0.15, hauteurMurs, profondeur, mur, largeur, 0, profondeur / 2));
    }
    // Cloisons et zones : déplaçables, donc dans leur groupe.
    for (const o of [...this.objetsDeplacables.children]) {
      if (o.userData.objet === "cloison" || o.userData.objet === "zone") {
        this.objetsDeplacables.remove(o);
        o.traverse((x) => {
          if (x instanceof CSS2DObject) x.element.remove();
        });
      }
    }
    for (const c of plan.cloisons) {
      const longueur = Math.max(0.2, Math.hypot(c.x2 - c.x1, c.z2 - c.z1));
      const h = Math.max(1, hauteurMurs || 2.5);
      const g = new THREE.Group();
      g.add(boite(longueur, h, 0.12, mat(0x64748b, { transparent: true, opacity: 0.55 })));
      g.position.set((c.x1 + c.x2) / 2, 0, (c.z1 + c.z2) / 2);
      g.rotation.y = -Math.atan2(c.z2 - c.z1, c.x2 - c.x1);
      g.traverse((o) => (o.userData = { objet: "cloison", id: c.id }));
      this.objetsDeplacables.add(g);
    }
    for (const [cle, z] of Object.entries(plan.zones)) {
      const def = ZONES[cle];
      if (!def) continue;
      const g = new THREE.Group();
      const dalle = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.8), new THREE.MeshBasicMaterial({ color: def.couleur, transparent: true, opacity: 0.2 }));
      dalle.rotation.x = -Math.PI / 2;
      dalle.position.y = 0.01;
      const bord = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(2.2, 1.8)), new THREE.LineBasicMaterial({ color: def.couleur }));
      bord.rotation.x = -Math.PI / 2;
      bord.position.y = 0.015;
      g.add(dalle, bord);
      const div = document.createElement("div");
      div.className = "rounded-md bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted";
      div.textContent = def.libelle;
      const e = new CSS2DObject(div);
      e.position.set(0, 0.1, 1.1);
      g.add(e);
      g.position.set(z.x, 0, z.z);
      g.traverse((o) => (o.userData = { objet: "zone", id: cle }));
      this.objetsDeplacables.add(g);
    }
    if (cadrer || change) this.cadrer();
  }

  private vider(g: THREE.Group): void {
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((x) => {
        if (x instanceof THREE.Mesh || x instanceof THREE.LineSegments) {
          x.geometry.dispose();
          const m = x.material as THREE.Material | THREE.Material[];
          (Array.isArray(m) ? m : [m]).forEach((y) => y.dispose());
        }
        if (x instanceof CSS2DObject) x.element.remove();
      });
    }
  }

  /** Une zone, pour y poser les bacs. */
  zone(cle: "stock" | "expedition" | "sousTraitance"): THREE.Vector3 {
    const g = this.objetsDeplacables.children.find((o) => o.userData.objet === "zone" && o.userData.id === cle);
    return g ? g.position.clone() : new THREE.Vector3(1, 0, 1);
  }

  cadrer(): void {
    const { largeur, profondeur } = this.dimensions;
    const centre = new THREE.Vector3(largeur / 2, 0, profondeur / 2);
    // La distance qui fait tenir TOUT l'atelier dans le cadre, en largeur
    // comme en profondeur — un téléphone en hauteur voit moins large.
    const aspect = Math.max(0.3, this.camera.aspect);
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const distance = Math.max(largeur / 2 / Math.tan(hfov / 2), profondeur / 2 / Math.tan(vfov / 2)) * 1.15;
    const direction = (aspect < 1 ? new THREE.Vector3(0, 1, 0.45) : new THREE.Vector3(-0.1, 0.62, 0.78)).normalize();
    this.camera.position.copy(centre).addScaledVector(direction, distance);
    this.controls.target.copy(centre);
    this.controls.update();
  }

  // ── Les machines ─────────────────────────────────────────────────────────

  definirMachines(liste: readonly MachineDeScene[]): void {
    const vues = new Set(liste.map((m) => m.nom));
    for (const [nom, m] of this.machines) {
      if (!vues.has(nom)) {
        this.objetsDeplacables.remove(m.groupe);
        m.etiquette.remove();
        this.machines.delete(nom);
      }
    }
    for (const m of liste) {
      let o = this.machines.get(m.nom);
      if (!o || o.forme !== m.forme) {
        if (o) {
          this.objetsDeplacables.remove(o.groupe);
          o.etiquette.remove();
          o.cle.element.remove();
        }
        o = this.creerMachine(m);
        this.machines.set(m.nom, o);
      }
      if (!this.glisse || this.glisse.id !== m.nom) {
        o.groupe.position.set(m.x, 0, m.z);
        o.groupe.rotation.y = (-m.rot * Math.PI) / 180;
      }
      o.voyant = m.voyant;
      const c = VOYANTS[m.voyant];
      o.lampes.forEach((l, i) => {
        const allume = LAMPE[m.voyant] === i;
        const mm = l.material as THREE.MeshStandardMaterial;
        mm.color.setHex(allume ? c : 0x475569);
        mm.emissive.setHex(allume ? c : 0x000000);
        mm.emissiveIntensity = allume ? 1.6 : 0;
      });
      (o.anneau.material as THREE.MeshBasicMaterial).color.setHex(CHARGES[m.charge]);
      o.cle.visible = m.entretienDu || m.voyant === "maintenance";
      o.etiquette.innerHTML = "";
      const nom = document.createElement("div");
      nom.className = "whitespace-nowrap text-[10px] font-semibold text-ink";
      nom.textContent = m.libelle;
      const det = document.createElement("div");
      det.className = "whitespace-nowrap text-[9px] text-ink-muted max-sm:hidden";
      det.textContent = m.detail;
      o.etiquette.append(nom, det);
      o.etiquette.style.borderColor = `#${c.toString(16).padStart(6, "0")}`;
    }
    this.appliquerSelection();
  }

  private creerMachine(m: MachineDeScene): MachineObjet {
    const groupe = new THREE.Group();
    const v = volumes(m.forme);
    groupe.add(v.groupe);
    const { l, p } = EMPRISE[m.forme];
    const marquage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(l + 0.8, p + 0.8)), new THREE.LineBasicMaterial({ color: 0xfacc15 }));
    marquage.rotation.x = -Math.PI / 2;
    marquage.position.y = 0.012;
    groupe.add(marquage);
    const anneau = new THREE.Mesh(new THREE.PlaneGeometry(l + 0.6, p + 0.6), new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.28 }));
    anneau.rotation.x = -Math.PI / 2;
    anneau.position.y = 0.008;
    groupe.add(anneau);
    const selection = new THREE.Mesh(new THREE.PlaneGeometry(l + 1.1, p + 1.1), new THREE.MeshBasicMaterial({ color: 0xe11d48, transparent: true, opacity: 0 }));
    selection.rotation.x = -Math.PI / 2;
    selection.position.y = 0.004;
    groupe.add(selection);
    const hauteur = new THREE.Box3().setFromObject(v.groupe).max.y;
    const lampes: THREE.Mesh[] = [];
    groupe.add(cylindre(0.03, 0.35, mat(0x334155), l / 2 - 0.2, hauteur + 0.17, -p / 2 + 0.2));
    for (let i = 0; i < 3; i += 1) {
      const lampe = cylindre(0.09, 0.14, mat(0x475569, { emissive: 0x000000 }), l / 2 - 0.2, hauteur + 0.72 - i * 0.15, -p / 2 + 0.2);
      lampes.push(lampe);
      groupe.add(lampe);
    }
    const etiquette = document.createElement("div");
    etiquette.className = "rounded-md border-l-[3px] bg-surface/90 px-1.5 py-0.5 leading-tight shadow-sm backdrop-blur-sm";
    const e = new CSS2DObject(etiquette);
    e.position.set(0, hauteur + 1.25, 0);
    groupe.add(e);
    // ⚠️  L'animation va sur un ENFANT : le rendu 2D place l'élément par sa
    //     propriété `transform`, qu'une animation CSS écraserait (le badge
    //     filait au coin de l'écran, vu le 17/10/2026).
    const badge = document.createElement("div");
    const pastille = document.createElement("div");
    pastille.className = "animate-bounce rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow";
    pastille.textContent = "🔧";
    badge.append(pastille);
    const cle = new CSS2DObject(badge);
    cle.position.set(-l / 2 + 0.2, hauteur + 0.6, 0);
    cle.visible = false;
    groupe.add(cle);
    groupe.traverse((o) => (o.userData = { objet: "machine", id: m.nom }));
    this.objetsDeplacables.add(groupe);
    return { groupe, lampes, anneau, selection, etiquette, cle, rotor: v.rotor, axe: v.axe, forme: m.forme, voyant: m.voyant };
  }

  /** L'avant d'une machine, et la file devant elle : où poser un bac. */
  emplacement(nom: string, role: "travail" | "file", rang: number): THREE.Vector3 | null {
    const o = this.machines.get(nom);
    if (!o) return null;
    const { l, p } = EMPRISE[o.forme];
    o.groupe.updateMatrixWorld();
    const local = role === "travail" ? new THREE.Vector3(-l / 2 + 0.5 + rang * 0.6, 0, p / 2 + 0.45) : new THREE.Vector3(-l / 2 - 0.55, 0, p / 2 - 0.3 - rang * 0.55);
    return local.applyMatrix4(o.groupe.matrixWorld);
  }

  // ── Les liens ────────────────────────────────────────────────────────────

  definirLiens(liste: readonly LienDeScene[]): void {
    this.vider(this.liens);
    for (const l of liste) {
      const a = this.machines.get(l.de)?.groupe.position.clone();
      const b = this.machines.get(l.vers)?.groupe.position.clone();
      if (!a || !b || a.distanceTo(b) < 0.1) continue;
      // Une courbe au ras du sol, un peu bombée, pour qu'aller et retour ne se couvrent pas.
      const milieu = a.clone().add(b).multiplyScalar(0.5);
      const normale = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x).normalize().multiplyScalar(Math.min(2, a.distanceTo(b) * 0.15));
      const courbe = new THREE.QuadraticBezierCurve3(a.clone().setY(0.06), milieu.add(normale).setY(l.deduit ? 0.06 : 0.6), b.clone().setY(0.06));
      const couleur = new THREE.Color(l.couleur);
      this.liens.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(courbe, 40, l.epaisseur, 6, false),
          new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: l.deduit ? 0.35 : 0.85 }),
        ),
      );
      // La flèche, aux deux tiers.
      const fleche = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(0.12, l.epaisseur * 3), 0.4, 12),
        new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: l.deduit ? 0.5 : 1 }),
      );
      fleche.position.copy(courbe.getPoint(0.66));
      fleche.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), courbe.getTangent(0.66));
      this.liens.add(fleche);
      if (l.libelle && !l.deduit) {
        const div = document.createElement("div");
        div.className = "rounded bg-surface/85 px-1 text-[9px] font-medium text-ink-muted";
        div.textContent = l.libelle;
        const e = new CSS2DObject(div);
        e.position.copy(courbe.getPoint(0.5)).setY(0.8);
        this.liens.add(e);
      }
    }
  }

  // ── Les bacs ─────────────────────────────────────────────────────────────

  definirJetons(liste: readonly JetonDeScene[]): void {
    const vus = new Set(liste.map((j) => j.ordre));
    for (const [nom, j] of this.jetons) {
      if (!vus.has(nom)) {
        this.scene.remove(j.mesh);
        j.etiquette.remove();
        this.jetons.delete(nom);
      }
    }
    for (const j of liste) {
      let o = this.jetons.get(j.ordre);
      if (!o) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.38), mat(0xffffff, { roughness: 0.7, metalness: 0 }));
        mesh.castShadow = true;
        mesh.position.set(j.x, j.y + 0.15, j.z);
        const div = document.createElement("div");
        div.className = "rounded bg-ink/80 px-1 text-[9px] font-semibold text-white";
        const e = new CSS2DObject(div);
        e.position.set(0, 0.35, 0);
        mesh.add(e);
        this.scene.add(mesh);
        o = { mesh, etiquette: div, cible: new THREE.Vector3() };
        this.jetons.set(j.ordre, o);
      }
      (o.mesh.material as THREE.MeshStandardMaterial).color.set(j.couleur);
      o.etiquette.textContent = j.libelle;
      o.etiquette.style.display = j.libelle ? "" : "none";
      o.cible.set(j.x, j.y + 0.15, j.z);
    }
  }

  /** Vitesse des animations des machines (suit celle de la simulation). */
  definirVitesse(v: number): void {
    this.vitesseAnimation = v;
  }

  definirAmenagement(actif: boolean): void {
    this.amenagement = actif;
    this.renderer.domElement.style.cursor = actif ? "grab" : "default";
  }

  choisir(nom: string | null): void {
    this.selectionnee = nom;
    this.appliquerSelection();
  }

  private appliquerSelection(): void {
    for (const [nom, o] of this.machines) (o.selection.material as THREE.MeshBasicMaterial).opacity = nom === this.selectionnee ? 0.45 : 0;
  }

  // ── Les gestes ───────────────────────────────────────────────────────────

  private viser(ev: PointerEvent): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointeur.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointeur, this.camera);
  }

  private objetSous(ev: PointerEvent, seulement?: Objet): { objet: Objet; id: string; racine: THREE.Object3D } | null {
    this.viser(ev);
    for (const t of this.raycaster.intersectObjects(this.objetsDeplacables.children, true)) {
      const d = t.object.userData as { objet?: Objet; id?: string };
      if (!d.objet || !d.id || (seulement && d.objet !== seulement)) continue;
      let racine: THREE.Object3D = t.object;
      while (racine.parent && racine.parent !== this.objetsDeplacables) racine = racine.parent;
      return { objet: d.objet, id: d.id, racine };
    }
    return null;
  }

  private pointAuSol(ev: PointerEvent): THREE.Vector3 | null {
    this.viser(ev);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }

  private surEnfonce = (ev: PointerEvent) => {
    this.enfonce = { x: ev.clientX, y: ev.clientY };
    if (!this.amenagement) return;
    const cible = this.objetSous(ev);
    const sol = this.pointAuSol(ev);
    if (!cible || !sol) return;
    this.glisse = { objet: cible.objet, id: cible.id, cible: cible.racine, decalage: cible.racine.position.clone().sub(sol) };
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(ev.pointerId);
    this.renderer.domElement.style.cursor = "grabbing";
    if (cible.objet === "machine") this.rappels.onChoisir(cible.id);
  };

  private surBouge = (ev: PointerEvent) => {
    if (!this.glisse) return;
    const sol = this.pointAuSol(ev);
    if (!sol) return;
    const p = sol.add(this.glisse.decalage);
    // Au demi-mètre, et dans la pièce.
    this.glisse.cible.position.set(
      Math.min(this.dimensions.largeur, Math.max(0, Math.round(p.x * 2) / 2)),
      0,
      Math.min(this.dimensions.profondeur, Math.max(0, Math.round(p.z * 2) / 2)),
    );
  };

  private surRelache = (ev: PointerEvent) => {
    if (this.glisse) {
      const g = this.glisse;
      this.glisse = null;
      this.controls.enabled = true;
      this.renderer.domElement.style.cursor = this.amenagement ? "grab" : "default";
      this.rappels.onDeplacer(g.objet, g.id, g.cible.position.x, g.cible.position.z);
      return;
    }
    // Un clic (pas une rotation de la caméra) choisit une machine — ou aucune.
    if (this.enfonce && Math.hypot(ev.clientX - this.enfonce.x, ev.clientY - this.enfonce.y) < 6) {
      const m = this.objetSous(ev, "machine");
      this.rappels.onChoisir(m ? m.id : null);
    }
    this.enfonce = null;
  };

  private redimensionner(): void {
    const { clientWidth: l, clientHeight: h } = this.conteneur;
    if (l === 0 || h === 0) return;
    this.renderer.setSize(l, h);
    this.labels.setSize(l, h);
    this.camera.aspect = l / h;
    this.camera.updateProjectionMatrix();
  }

  private boucle = () => {
    this.image = requestAnimationFrame(this.boucle);
    const dt = Math.min(0.1, this.horloge.getDelta());
    const t = this.horloge.elapsedTime;
    for (const o of this.machines.values()) {
      // La broche tourne quand la machine produit ; doucement en réglage.
      if (o.rotor && (o.voyant === "production" || o.voyant === "reglage")) {
        if (o.forme === "controle") o.rotor.position.x = 0.2 + Math.sin(t * 2) * 0.5;
        else o.rotor.rotation[o.axe] += (o.voyant === "production" ? 9 : 2) * Math.min(4, Math.max(1, this.vitesseAnimation)) * dt;
      }
      // Le voyant rouge clignote en panne.
      if (o.voyant === "panne") (o.lampes[0].material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(t * 8) > 0 ? 2.2 : 0.2;
    }
    for (const j of this.jetons.values()) j.mesh.position.lerp(j.cible, 0.15);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  detruire(): void {
    cancelAnimationFrame(this.image);
    this.observateur.disconnect();
    this.controls.dispose();
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.surEnfonce);
    el.removeEventListener("pointermove", this.surBouge);
    el.removeEventListener("pointerup", this.surRelache);
    el.removeEventListener("pointercancel", this.surRelache);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
      }
    });
    this.renderer.dispose();
    el.remove();
    this.labels.domElement.remove();
  }
}
