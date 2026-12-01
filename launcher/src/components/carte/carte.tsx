"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";

import {
  FRANCE,
  TUILE,
  ZOOM_MAX,
  ZOOM_MIN,
  adresseTuile,
  cadrer,
  glisser,
  regrouper,
  surEcran,
  tuilesVisibles,
  zoomer,
  type Pixel,
  type Taille,
  type Vue,
} from "@/lib/carte/mercator";

/**
 * Une carte à tuiles, maison : le fond « Plan IGN », des points dessus.
 *
 * ⚠️  DEPUIS LE 12/10/2026, C'EST LA CARTE DE REPLI. L'écran ouvre d'abord
 *     `carte-vectorielle.tsx` — zoom continu, fond net — et ne revient ici que
 *     si elle ne peut pas s'ouvrir (pas de WebGL, fond qui n'arrive pas).
 *     Celle-ci ne demande que des images : elle s'ouvre partout.
 *
 * ── Ce qu'elle sait faire, et rien de plus ──────────────────────────────────
 *
 * Glisser (souris ou doigt), zoomer (molette, pincement, double-clic, boutons),
 * regrouper les points trop proches, et dire lequel a été touché. Toute la
 * géométrie est dans `lib/carte/mercator.ts`, éprouvée sans navigateur ; ce
 * composant ne fait que tenir la vue et écouter les gestes.
 *
 * ⚠️  Le fond vient de l'IGN, chargé PAR LE NAVIGATEUR : chaque image est une
 *     requête de la personne vers `data.geopf.fr`. C'est écrit dans la
 *     politique de confidentialité, et la mention « © IGN » reste à l'écran.
 *
 * ⚠️  `touch-action: none` sur le cadre : sans lui le navigateur garde pour
 *     lui le glissement et le pincement, et la carte ne bouge pas au doigt.
 *     La page, elle, ne défile donc pas quand le doigt part de la carte —
 *     c'est le comportement de toute carte.
 */

export interface PointDeCarte {
  id: string;
  lat: number;
  lon: number;
  /** La couleur du point, en hexadécimal. */
  teinte: string;
  /** Lu par les lecteurs d'écran, et montré au survol. */
  titre: string;
}

/** L'entreprise de la personne sur la carte du CRM : d'où partent les liens (19/10/2026). */
export interface OrigineSurCarte {
  lat: number;
  lon: number;
  libelle: string;
}

/** Un trait de l'origine vers un point relié — voir `lib/crm/liens-carte.ts`. */
export interface LienSurCarte {
  id: string;
  lat: number;
  lon: number;
  /** 2 à 6 : le nombre d'échanges. */
  epaisseur: number;
  /** Un « retour » récent : trait en couleur ; sinon gris. */
  vif: boolean;
  /** Montré au survol. */
  titre: string;
}

const SEUIL_GLISSEMENT = 4;

export function Carte({
  points,
  choisis,
  onChoisir,
  hauteur = "min(70vh, 640px)",
  origine = null,
  liens = [],
  children,
}: {
  points: readonly PointDeCarte[];
  /** L'entreprise de la personne : un repère à part, d'où partent les liens. */
  origine?: OrigineSurCarte | null;
  liens?: readonly LienSurCarte[];
  /** Les points du rond ouvert, s'il y en a un — il est cerclé. */
  choisis?: ReadonlySet<string>;
  /** Un rond a été touché : ses points (un seul, ou tous ceux d'un groupe). */
  onChoisir?: (ids: string[], ancre: Pixel) => void;
  hauteur?: string;
  /** Posé par-dessus la carte — une fiche ouverte, par exemple. */
  children?: React.ReactNode;
}) {
  const cadre = useRef<HTMLDivElement>(null);
  const [taille, setTaille] = useState<Taille | null>(null);
  const [vue, setVue] = useState<Vue>(FRANCE);
  // Le premier cadrage se fait une fois les points ET la taille connus ;
  // ensuite la vue appartient à la personne — un filtre ne la déplace pas.
  const cadree = useRef(false);

  // ── La taille du cadre ───────────────────────────────────────────────────
  useEffect(() => {
    const element = cadre.current;
    if (!element) return;
    const mesurer = () => {
      const r = element.getBoundingClientRect();
      setTaille((t) => (t && t.largeur === r.width && t.hauteur === r.height ? t : { largeur: r.width, hauteur: r.height }));
    };
    mesurer();
    const observateur = new ResizeObserver(mesurer);
    observateur.observe(element);
    return () => observateur.disconnect();
  }, []);

  const toutVoir = useCallback(() => {
    if (!taille) return;
    setVue(cadrer(points, taille) ?? FRANCE);
  }, [points, taille]);

  useEffect(() => {
    if (cadree.current || !taille || points.length === 0) return;
    cadree.current = true;
    setVue(cadrer(points, taille) ?? FRANCE);
  }, [points, taille]);

  // ── Les gestes ───────────────────────────────────────────────────────────
  //
  // Un ou deux doigts (ou la souris) : on garde où chacun se trouve. Un seul →
  // la carte glisse ; deux → on compare leur écart à celui du départ.
  const doigts = useRef(new Map<number, Pixel>());
  const geste = useRef<{ depart: Pixel; vue: Vue; bouge: boolean; ecart: number } | null>(null);
  /** Vrai le temps du clic qui suit un glissement : il ne doit pas ouvrir un point. */
  const vientDeGlisser = useRef(false);

  const local = (e: { clientX: number; clientY: number }): Pixel => {
    const r = cadre.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const ecartDesDoigts = () => {
    const [a, b] = [...doigts.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const milieuDesDoigts = (): Pixel => {
    const [a, b] = [...doigts.current.values()];
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : (a ?? { x: 0, y: 0 });
  };

  function auContact(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    doigts.current.set(e.pointerId, local(e));
    geste.current = { depart: milieuDesDoigts(), vue, bouge: false, ecart: ecartDesDoigts() };
    vientDeGlisser.current = false;
  }

  function auMouvement(e: React.PointerEvent<HTMLDivElement>) {
    if (!doigts.current.has(e.pointerId) || !geste.current || !taille) return;
    doigts.current.set(e.pointerId, local(e));
    const g = geste.current;
    const ici = milieuDesDoigts();

    if (doigts.current.size >= 2) {
      // Pincement : un cran de zoom dès que l'écart a presque doublé (ou fondu
      // de près de moitié), puis on repart de là.
      const ecart = ecartDesDoigts();
      if (g.ecart > 0 && (ecart / g.ecart > 1.6 || ecart / g.ecart < 0.625)) {
        const suivante = zoomer(vue, vue.zoom + (ecart > g.ecart ? 1 : -1), ici, taille);
        setVue(suivante);
        geste.current = { depart: ici, vue: suivante, bouge: true, ecart };
        vientDeGlisser.current = true;
      }
      return;
    }

    const dx = ici.x - g.depart.x;
    const dy = ici.y - g.depart.y;
    if (!g.bouge && Math.hypot(dx, dy) < SEUIL_GLISSEMENT) return;
    if (!g.bouge) {
      g.bouge = true;
      vientDeGlisser.current = true;
      // La capture n'est prise qu'une fois le glissement engagé : prise au
      // contact, elle volerait le clic du rond qu'on vient de toucher.
      //
      // ⚠️  Elle peut ÉCHOUER (« No active pointer with the given id ») quand le
      //     doigt s'est déjà levé entre deux événements. Ce n'est pas une raison
      //     de casser l'écran : sans capture, la carte glisse quand même tant
      //     que le pointeur reste au-dessus d'elle.
      try {
        cadre.current?.setPointerCapture(e.pointerId);
      } catch {
        /* le glissement continue sans capture */
      }
    }
    setVue(glisser(g.vue, dx, dy));
  }

  function auRelachement(e: React.PointerEvent<HTMLDivElement>) {
    doigts.current.delete(e.pointerId);
    if (cadre.current?.hasPointerCapture(e.pointerId)) cadre.current.releasePointerCapture(e.pointerId);
    // Il reste un doigt après un pincement : le glissement repart de lui.
    geste.current = doigts.current.size > 0 ? { depart: milieuDesDoigts(), vue, bouge: true, ecart: 0 } : null;
  }

  // ── La molette ───────────────────────────────────────────────────────────
  //
  // Écoutée à la main : React pose ses écouteurs de molette en mode « passif »,
  // où `preventDefault` est ignoré — la page défilerait en même temps que la
  // carte zoome. Un pavé tactile envoie des dizaines de petits pas : on les
  // cumule, et on ne change de niveau qu'au plus quatre fois par seconde.
  const cumul = useRef(0);
  const dernierCran = useRef(0);
  const vueCourante = useRef(vue);
  const tailleCourante = useRef(taille);
  useEffect(() => {
    vueCourante.current = vue;
    tailleCourante.current = taille;
  });
  useEffect(() => {
    const element = cadre.current;
    if (!element) return;
    const surMolette = (e: WheelEvent) => {
      // Au-dessus d'un panneau posé sur la carte, la molette fait défiler le
      // panneau : sans cela une liste de fiches ne se lisait pas jusqu'au bout.
      if (e.target instanceof Element && e.target.closest("[data-hors-carte]")) return;
      e.preventDefault();
      const t = tailleCourante.current;
      if (!t) return;
      cumul.current += e.deltaY;
      const maintenant = performance.now();
      if (Math.abs(cumul.current) < 40 || maintenant - dernierCran.current < 250) return;
      const sens = cumul.current < 0 ? 1 : -1;
      cumul.current = 0;
      dernierCran.current = maintenant;
      const r = element.getBoundingClientRect();
      setVue(zoomer(vueCourante.current, vueCourante.current.zoom + sens, { x: e.clientX - r.left, y: e.clientY - r.top }, t));
    };
    element.addEventListener("wheel", surMolette, { passive: false });
    return () => element.removeEventListener("wheel", surMolette);
  }, []);

  const auCentre = (delta: number) => {
    if (taille) setVue((v) => zoomer(v, v.zoom + delta, { x: taille.largeur / 2, y: taille.hauteur / 2 }, taille));
  };

  // ── Ce qu'on dessine ─────────────────────────────────────────────────────
  const tuiles = useMemo(() => (taille ? tuilesVisibles(vue, taille) : []), [vue, taille]);
  // Les groupes ne dépendent que du zoom : on ne les recalcule pas à chaque
  // pixel de glissement.
  const groupes = useMemo(() => regrouper(points, (p) => ({ lat: p.lat, lon: p.lon }), vue.zoom), [points, vue.zoom]);

  return (
    <div
      ref={cadre}
      role="application"
      aria-label="Carte"
      onPointerDown={auContact}
      onPointerMove={auMouvement}
      onPointerUp={auRelachement}
      onPointerCancel={auRelachement}
      onDoubleClick={(e) => {
        if (taille) setVue((v) => zoomer(v, v.zoom + 1, local(e), taille));
      }}
      className="relative w-full cursor-grab touch-none select-none overflow-hidden bg-surface-2 active:cursor-grabbing"
      style={{ height: hauteur }}
    >
      {/* Le fond. Une image par tuile ; sa clé est son adresse dans la grille,
          pour qu'un glissement déplace les images au lieu de les recharger. */}
      {tuiles.map((t) => (
        // eslint-disable-next-line @next/next/no-img-element -- des tuiles de carte : ni dimension d'origine, ni optimisation possible
        <img
          key={t.cle}
          src={adresseTuile(t)}
          alt=""
          draggable={false}
          // L'IGN n'a pas à savoir de quel espace vient la demande.
          referrerPolicy="no-referrer"
          width={TUILE}
          height={TUILE}
          className="pointer-events-none absolute max-w-none"
          style={{ left: t.gauche, top: t.haut, width: TUILE, height: TUILE }}
        />
      ))}

      {/* Les liens (19/10/2026) : sous les points, qui restent cliquables. La
          carte de repli trace les mêmes traits que la vectorielle. */}
      {taille && origine && liens.length > 0 ? (
        <svg className="pointer-events-none absolute inset-0" width={taille.largeur} height={taille.hauteur} aria-hidden>
          {liens.map((l) => {
            const a = surEcran({ lat: origine.lat, lon: origine.lon }, vue, taille);
            const b = surEcran({ lat: l.lat, lon: l.lon }, vue, taille);
            return (
              <line
                key={l.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={l.vif ? "#e11d48" : "#98a2b3"}
                strokeOpacity={l.vif ? 0.85 : 0.5}
                strokeWidth={l.epaisseur}
                strokeLinecap="round"
              >
                <title>{l.titre}</title>
              </line>
            );
          })}
        </svg>
      ) : null}
      {taille && origine
        ? (() => {
            const o = surEcran({ lat: origine.lat, lon: origine.lon }, vue, taille);
            return (
              <div
                title={origine.libelle}
                aria-label={`Votre entreprise : ${origine.libelle}`}
                className="pointer-events-none absolute z-[1] grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#e11d48] text-[11px] font-bold text-white shadow-lg ring-4 ring-white"
                style={{ left: o.x, top: o.y }}
              >
                Moi
              </div>
            );
          })()
        : null}

      {/* Les points. */}
      {taille
        ? groupes.map((g) => {
            const p = surEcran(g.position, vue, taille);
            if (p.x < -30 || p.y < -30 || p.x > taille.largeur + 30 || p.y > taille.hauteur + 30) return null;
            const seul = g.membres.length === 1;
            const teintes = new Set(g.membres.map((m) => m.teinte));
            // Un groupe d'une seule couleur la garde ; un groupe mêlé est neutre.
            const teinte = teintes.size === 1 ? g.membres[0].teinte : "#475467";
            const ouvert = choisis ? g.membres.some((m) => choisis.has(m.id)) : false;
            const cote = seul ? 16 : g.membres.length < 10 ? 28 : g.membres.length < 100 ? 34 : 40;
            return (
              <button
                key={g.membres[0].id}
                type="button"
                title={seul ? g.membres[0].titre : `${g.membres.length} fiches ici`}
                aria-label={seul ? g.membres[0].titre : `${g.membres.length} fiches ici`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (vientDeGlisser.current) return;
                  onChoisir?.(g.membres.map((m) => m.id), p);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className={`absolute grid -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-2 border-white text-[11px] font-bold tabular-nums text-white shadow-[0_1px_4px_rgba(16,24,40,0.35)] transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                  ouvert ? "z-10 scale-125 ring-2 ring-ink" : ""
                }`}
                style={{ left: p.x, top: p.y, width: cote, height: cote, backgroundColor: teinte }}
              >
                {seul ? null : g.membres.length}
              </button>
            );
          })
        : null}

      {children}

      {/* Les boutons. `onPointerDown` arrêté : appuyer dessus ne doit pas
          commencer un glissement de la carte. */}
      <div
        className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-[0_2px_8px_rgba(16,24,40,0.12)]"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <BoutonDeCarte libelle="Zoomer" onClick={() => auCentre(1)} inactif={vue.zoom >= ZOOM_MAX}>
          <Plus className="size-4" />
        </BoutonDeCarte>
        <BoutonDeCarte libelle="Dézoomer" onClick={() => auCentre(-1)} inactif={vue.zoom <= ZOOM_MIN}>
          <Minus className="size-4" />
        </BoutonDeCarte>
        <BoutonDeCarte libelle="Tout voir" onClick={toutVoir} inactif={points.length === 0}>
          <Maximize2 className="size-4" />
        </BoutonDeCarte>
      </div>

      <a
        href="https://cartes.gouv.fr"
        target="_blank"
        rel="noopener noreferrer"
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-1 right-1 rounded bg-white/85 px-1.5 py-0.5 text-[10px] text-[#344054] hover:underline"
      >
        © IGN — Géoplateforme
      </a>
    </div>
  );
}

function BoutonDeCarte({
  libelle,
  onClick,
  inactif,
  children,
}: {
  libelle: string;
  onClick: () => void;
  inactif?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={libelle}
      title={libelle}
      disabled={inactif}
      onClick={onClick}
      className="grid size-9 place-items-center border-b border-line text-ink transition-colors last:border-b-0 hover:bg-surface-2 disabled:text-ink-faint"
    >
      {children}
    </button>
  );
}
