"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, Scan } from "lucide-react";
import type { Map as CarteGL, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import type { LienSurCarte, OrigineSurCarte, PointDeCarte } from "@/components/carte/carte";
import {
  PROTOCOLE_DU_PLAN,
  STYLE_DU_PLAN,
  TuileRefusee,
  chargerLaTuile,
  niveauDuZoom,
  preparerLeStyle,
  zoomDuNiveau,
} from "@/lib/carte/fond";
import { FRANCE, ZOOM_MAX, ZOOM_MIN } from "@/lib/carte/mercator";
import {
  coteDuRond,
  dans,
  emprise,
  fenetreSur,
  margesTenables,
  niveauDeRegroupement,
  partsDAnneau,
  rassembler,
  separables,
  zoomDOuverture,
  type Emprise,
  type Marges,
  type Rond,
} from "@/lib/carte/ronds";

/**
 * La carte, dessinée par le navigateur : le « Plan IGN » en tracés, des points
 * dessus.
 *
 * ── Pourquoi une seconde carte (12/10/2026) ─────────────────────────────────
 *
 * La première (`carte.tsx`) pose des images et change de niveau par crans.
 * Retour du propriétaire le jour même : « pas du tout fluide et pas belle du
 * tout ». Celle-ci confie le fond à MapLibre GL — la bibliothèque libre que
 * l'IGN emploie sur cartes.gouv.fr : zoom continu, élan au lâcher, texte net à
 * toute échelle. Ce que nous gardons à nous, c'est ce qui se pose dessus : les
 * ronds (`lib/carte/ronds.ts`, éprouvé sans navigateur) et leur dessin.
 *
 * ⚠️  ELLE PEUT NE PAS S'OUVRIR — pas de WebGL (vieux poste, bureau à
 *     distance), bibliothèque ou style qui n'arrivent pas. Elle le dit alors
 *     par `onIndisponible`, et l'écran repasse à la première carte : moins
 *     belle, mais qui ne demande que des images. Jamais un cadre vide.
 *
 * ⚠️  Le fond vient de l'IGN, chargé PAR LE NAVIGATEUR, comme les images de la
 *     première carte : c'est écrit dans la politique de confidentialité, et la
 *     mention « © IGN » reste à l'écran. Ces demandes partent sans l'adresse
 *     de la page (`no-referrer`) : l'IGN n'a pas à savoir de quel espace elles
 *     viennent.
 *
 * ── Comment les ronds suivent la carte ──────────────────────────────────────
 *
 * Ce sont de vrais boutons, posés dans un calque au-dessus du dessin : ils se
 * touchent, se lisent au clavier et à la synthèse vocale. React ne les rend
 * que lorsque leur LISTE change (un niveau franchi, une vue sortie de sa
 * fenêtre). Entre-temps, à chaque image :
 *   • la carte glisse → c'est le calque entier qui se déplace, d'un bloc ;
 *   • la carte zoome → chaque rond est replacé, sans passer par React.
 */

const ZOOM_PLANCHER = zoomDuNiveau(ZOOM_MIN);
const ZOOM_PLAFOND = zoomDuNiveau(ZOOM_MAX);
/** Un seul point, ou plusieurs au même endroit : le niveau d'une ville, pas d'un toit. */
const ZOOM_SEUL = zoomDuNiveau(13);
/** « Tout voir » ne s'approche pas plus qu'un quartier. */
const ZOOM_DE_CADRAGE = zoomDuNiveau(17);
/** Passé ce délai sans fond, on n'attend plus : l'écran repasse aux images. */
const DELAI_DU_FOND = 12_000;

const MARGES: Marges = { haut: 64, droite: 64, bas: 64, gauche: 64 };

/** Le calque des liens de la carte du CRM (et sa source) : un seul nom pour les deux. */
const SOURCE_LIENS = "nodeos-liens";

export type { LienSurCarte, OrigineSurCarte } from "@/components/carte/carte";

type Bibliotheque = typeof import("maplibre-gl");

/**
 * Le fil de calcul de la carte (maplibre 6, 22/10/2026). La bibliothèque le
 * charge depuis un fichier à part, que l'assembleur de Next ne publie pas : on
 * le sert nous-mêmes depuis `public/`. Le numéro de version dans le nom évite
 * qu'un navigateur garde l'ancien après une mise à jour —
 * `tests/carte-fil.test.mts` vérifie qu'il reste celui de la bibliothèque.
 */
export const FIL_DE_LA_CARTE = "/carte/maplibre-gl-worker-6.15.0.mjs";

/**
 * La bibliothèque n'est chargée que par qui ouvre une carte : elle pèse autant
 * que le reste de l'écran.
 */
async function chargerLaBibliotheque(): Promise<Bibliotheque> {
  const recu = (await import("maplibre-gl")) as Bibliotheque & { default?: Bibliotheque };
  // Selon l'outil qui assemble l'application, elle arrive nommée ou sous `default`.
  const bibliotheque = typeof recu.Map === "function" ? recu : recu.default;
  if (!bibliotheque || typeof bibliotheque.Map !== "function") throw new Error("bibliothèque de carte illisible");
  bibliotheque.setWorkerUrl(FIL_DE_LA_CARTE);
  return bibliotheque;
}

/**
 * Les tuiles passent par notre chargeur, qui insiste quand le service se
 * trompe (`lib/carte/fond.ts`). Un refus définitif est rendu à la carte dans
 * SA forme d'erreur : elle y lit le 404 — « rien ici » — et montre alors, sans
 * bruit, le niveau au-dessus.
 */
function confierLesTuiles(bibliotheque: Bibliotheque) {
  bibliotheque.addProtocol(PROTOCOLE_DU_PLAN, async (demande, avorteur) => {
    try {
      return await chargerLaTuile(demande.url, { signal: avorteur.signal });
    } catch (erreur) {
      if (erreur instanceof TuileRefusee) throw new bibliotheque.AJAXError(erreur.code, "", erreur.adresse, new Blob());
      throw erreur;
    }
  });
}

function vueDe(carte: CarteGL): Emprise {
  const b = carte.getBounds();
  return { ouest: b.getWest(), sud: b.getSouth(), est: b.getEast(), nord: b.getNorth() };
}

/** Un point seul garde son identité d'un niveau à l'autre : il ne « réapparaît » pas à chaque cran. */
function cleDe(rond: Rond<PointDeCarte>): string {
  return rond.membres.length === 1 ? `p:${rond.membres[0].id}` : rond.cle;
}

export function CarteVectorielle({
  points,
  choisis,
  onChoisir,
  onIndisponible,
  enCours = false,
  marges = MARGES,
  origine = null,
  liens = [],
  children,
}: {
  points: readonly PointDeCarte[];
  /**
   * L'entreprise de la personne (19/10/2026) : un repère à part, d'où partent
   * les liens. `null` : ni repère ni lien.
   */
  origine?: OrigineSurCarte | null;
  /** Un trait de l'origine vers chaque point relié — voir `lib/crm/liens-carte.ts`. */
  liens?: readonly LienSurCarte[];
  /** Les points du rond ouvert, s'il y en a un — il est cerclé. */
  choisis?: ReadonlySet<string>;
  /** Un rond a été touché : ses points. Vide : on a touché la carte nue, plus rien n'est choisi. */
  onChoisir?: (ids: string[]) => void;
  /** La carte ne peut pas s'ouvrir ici : à l'appelant de montrer autre chose. */
  onIndisponible?: () => void;
  /** D'autres points arrivent encore : la carte continue de se cadrer sur eux. */
  enCours?: boolean;
  /** La place prise par ce qui est posé sur la carte : un cadrage n'y met aucun point. */
  marges?: Marges;
  /** Posé par-dessus la carte — une légende, une fiche ouverte. */
  children?: React.ReactNode;
}) {
  const cadre = useRef<HTMLDivElement>(null);
  const [carte, setCarte] = useState<CarteGL | null>(null);
  const bibliothequeChargee = useRef<Bibliotheque | null>(null);
  // Le calque des ronds, deux fois : en état, pour que React y rende les ronds ;
  // en référence, pour le déplacer à chaque image sans passer par React.
  const [calque, setCalque] = useState<HTMLDivElement | null>(null);
  const calqueMobile = useRef<HTMLDivElement | null>(null);
  const [niveau, setNiveau] = useState(FRANCE.zoom);
  const [fenetre, setFenetre] = useState<Emprise | null>(null);
  const [butee, setButee] = useState<"plancher" | "plafond" | null>(null);

  // Ce que les écouteurs posés une fois doivent lire À JOUR.
  const dernier = useRef({ onChoisir, onIndisponible, marges });
  useEffect(() => {
    dernier.current = { onChoisir, onIndisponible, marges };
  });

  // ── Ouvrir la carte ──────────────────────────────────────────────────────
  useEffect(() => {
    const element = cadre.current;
    if (!element) return;
    let abandonnee = false;
    let instance: CarteGL | null = null;
    const avorteur = new AbortController();
    const delai = window.setTimeout(() => avorteur.abort(), DELAI_DU_FOND);

    void (async () => {
      try {
        const [bibliotheque, reponse] = await Promise.all([
          chargerLaBibliotheque(),
          fetch(STYLE_DU_PLAN, { signal: avorteur.signal, referrerPolicy: "no-referrer" }),
        ]);
        if (!reponse.ok) throw new Error(`style du plan : ${reponse.status}`);
        const style = preparerLeStyle(await reponse.json());
        if (!style) throw new Error("style du plan illisible");
        if (abandonnee) return;

        bibliothequeChargee.current = bibliotheque;
        confierLesTuiles(bibliotheque);
        instance = new bibliotheque.Map({
          container: element,
          style: style as unknown as StyleSpecification,
          center: [FRANCE.centre.lon, FRANCE.centre.lat],
          zoom: zoomDuNiveau(FRANCE.zoom),
          minZoom: ZOOM_PLANCHER,
          maxZoom: ZOOM_PLAFOND,
          // Un plan se lit le nord en haut, et à plat : ni rotation, ni inclinaison.
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          maxPitch: 0,
          // Un seul monde : un point n'a qu'une place à l'écran.
          renderWorldCopies: false,
          // La mention de l'IGN est la nôtre, plus bas : toujours lisible, jamais repliée.
          attributionControl: false,
          locale: { "Map.Title": "Carte" },
          transformRequest: (url) => ({ url, referrerPolicy: "no-referrer" }),
        });
        instance.touchZoomRotate.disableRotation();
        instance.keyboard.disableRotation();
        // Une tuile, une police ou un pictogramme qui n'arrive pas n'est pas une
        // panne : la carte dessine ce qu'elle a. Sans écouteur, la bibliothèque
        // l'écrirait en rouge dans la console, à chaque fois.
        instance.on("error", () => {});

        // Le calque des ronds, DANS le conteneur du dessin : un glissement qui
        // commence sur un rond déplace la carte, et la molette y zoome.
        const sur = document.createElement("div");
        sur.className = "pointer-events-none absolute inset-0 font-sans";
        // Deux clics rapides sur un rond ne sont pas un double-clic sur la carte.
        sur.addEventListener("dblclick", (e) => e.stopPropagation());
        instance.getCanvasContainer().appendChild(sur);

        calqueMobile.current = sur;
        setCarte(instance);
        setCalque(sur);
        setFenetre(fenetreSur(vueDe(instance), null));
      } catch {
        if (!abandonnee) dernier.current.onIndisponible?.();
      } finally {
        window.clearTimeout(delai);
      }
    })();

    return () => {
      abandonnee = true;
      window.clearTimeout(delai);
      avorteur.abort();
      instance?.remove();
    };
  }, []);

  // ── Ce qu'on dessine ─────────────────────────────────────────────────────
  //
  // Les ronds ne dépendent que du niveau ; ceux qu'on rend, que de la fenêtre.
  const ronds = useMemo(() => rassembler(points, (p) => ({ lat: p.lat, lon: p.lon }), niveau), [points, niveau]);
  const visibles = useMemo(() => (fenetre ? ronds.filter((r) => dans(fenetre, r.position)) : []), [ronds, fenetre]);

  // ── Les placer, et les faire suivre ──────────────────────────────────────
  const elements = useRef(new Map<string, HTMLElement>());
  const aPlacer = useRef<readonly Rond<PointDeCarte>[]>([]);
  /** Où était la carte au dernier placement complet : de là se mesure un glissement. */
  const repere = useRef<{ zoom: number; lon: number; lat: number; x: number; y: number } | null>(null);

  const placer = useCallback(() => {
    const calque = calqueMobile.current;
    if (!carte || !calque) return;
    calque.style.transform = "";
    for (const rond of aPlacer.current) {
      const element = elements.current.get(cleDe(rond));
      if (!element) continue;
      const p = carte.project([rond.position.lon, rond.position.lat]);
      element.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px)`;
    }
    const centre = carte.getCenter();
    const p = carte.project(centre);
    repere.current = { zoom: carte.getZoom(), lon: centre.lng, lat: centre.lat, x: p.x, y: p.y };
  }, [carte]);

  const suivreLaCarte = useCallback(() => {
    const calque = calqueMobile.current;
    if (!carte || !calque) return;
    const r = repere.current;
    // Le zoom a bougé : l'écart entre deux ronds aussi, chacun est replacé.
    if (!r || carte.getZoom() !== r.zoom) {
      placer();
      return;
    }
    // Sinon tout a glissé du même pas : on déplace le calque, d'un bloc.
    const p = carte.project([r.lon, r.lat]);
    calque.style.transform = `translate(${Math.round(p.x - r.x)}px,${Math.round(p.y - r.y)}px)`;
  }, [carte, placer]);

  // Avant que le navigateur ne peigne : un rond qui vient d'être rendu n'a pas
  // encore de place, et s'afficherait une image durant dans le coin du cadre.
  useLayoutEffect(() => {
    aPlacer.current = visibles;
    placer();
  }, [visibles, placer]);

  // ── Suivre ce que fait la personne ───────────────────────────────────────
  /** Tant que la personne n'a pas pris la main, la carte se cadre sur ce qui arrive. */
  const cadrageAuto = useRef(true);
  /** Vrai le temps du clic qui suit un glissement : il ne doit pas ouvrir un rond. */
  const vientDeGlisser = useRef(false);

  useEffect(() => {
    if (!carte) return;
    const surMouvement = () => {
      suivreLaCarte();
      const zoom = carte.getZoom();
      setNiveau(niveauDeRegroupement(niveauDuZoom(zoom)));
      setFenetre((f) => fenetreSur(vueDe(carte), f));
      setButee(zoom <= ZOOM_PLANCHER + 0.01 ? "plancher" : zoom >= ZOOM_PLAFOND - 0.01 ? "plafond" : null);
    };
    // Un mouvement qui porte un geste (souris, doigt, clavier) vient de la
    // personne ; un cadrage que nous lançons n'en porte pas.
    const surDepart = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) cadrageAuto.current = false;
    };
    const surGlissement = () => {
      vientDeGlisser.current = true;
    };
    // Le clic qui suit le lâcher arrive juste après : on ne relâche qu'ensuite.
    const apresGlissement = () => {
      window.setTimeout(() => {
        vientDeGlisser.current = false;
      }, 0);
    };
    const surClic = (e: { originalEvent: MouseEvent }) => {
      // Le clic d'un rond remonte jusqu'ici : seul celui de la carte nue referme.
      if (e.originalEvent.target === carte.getCanvas()) dernier.current.onChoisir?.([]);
    };
    carte.on("move", surMouvement);
    carte.on("movestart", surDepart);
    carte.on("dragstart", surGlissement);
    carte.on("dragend", apresGlissement);
    carte.on("click", surClic);
    return () => {
      carte.off("move", surMouvement);
      carte.off("movestart", surDepart);
      carte.off("dragstart", surGlissement);
      carte.off("dragend", apresGlissement);
      carte.off("click", surClic);
    };
  }, [carte, suivreLaCarte]);

  // ── Les liens et l'origine (19/10/2026) ──────────────────────────────────
  //
  // Des traits DESSINÉS par MapLibre (un calque « line »), sous les ronds qui
  // sont du HTML posé par-dessus : un rond reste cliquable même traversé.
  useEffect(() => {
    if (!carte) return;
    let annule = false;
    let repere: { remove: () => void } | null = null;
    const dessiner = () => {
      if (annule) return;
      const donnees = {
        type: "FeatureCollection" as const,
        features: origine
          ? liens.map((l) => ({
              type: "Feature" as const,
              properties: { epaisseur: l.epaisseur, vif: l.vif, titre: l.titre },
              geometry: { type: "LineString" as const, coordinates: [[origine.lon, origine.lat], [l.lon, l.lat]] },
            }))
          : [],
      };
      const source = carte.getSource(SOURCE_LIENS) as { setData?: (d: unknown) => void } | undefined;
      if (source?.setData) source.setData(donnees);
      else {
        carte.addSource(SOURCE_LIENS, { type: "geojson", data: donnees });
        carte.addLayer({
          id: SOURCE_LIENS,
          type: "line",
          source: SOURCE_LIENS,
          layout: { "line-cap": "round" },
          paint: {
            "line-color": ["case", ["get", "vif"], "#e11d48", "#98a2b3"],
            "line-width": ["get", "epaisseur"],
            "line-opacity": ["case", ["get", "vif"], 0.85, 0.5],
          },
        });
      }
      const bib = bibliothequeChargee.current;
      if (origine && bib) {
        const el = document.createElement("div");
        el.className = "grid size-9 place-items-center rounded-full bg-[#e11d48] text-[11px] font-bold text-white shadow-lg ring-4 ring-white";
        el.textContent = "Moi";
        el.title = origine.libelle;
        el.setAttribute("aria-label", `Votre entreprise : ${origine.libelle}`);
        repere = new bib.Marker({ element: el }).setLngLat([origine.lon, origine.lat]).addTo(carte);
      }
    };
    // ⚠️  Ni `once("load")` ni `once("idle")` (19/10/2026) : la carte a souvent
    //     DÉJÀ émis « load » quand les liens arrivent, et « idle » n'arrive
    //     jamais tant que des tuiles chargent ou que l'onglet est en
    //     arrière-plan — aucun trait, sans erreur. Une source et un calque
    //     s'ajoutent dès que le STYLE est lu, tuiles ou pas : on essaie tout
    //     de suite, et l'on réessaie tant que le style n'est pas prêt.
    let essais = 0;
    let minuteur: number | undefined;
    const tenter = () => {
      if (annule) return;
      try {
        repere?.remove();
        repere = null;
        dessiner();
      } catch (erreur) {
        if (++essais < 60) minuteur = window.setTimeout(tenter, 300);
        else console.warn("[carte] liens non dessinés", erreur);
      }
    };
    tenter();
    return () => {
      annule = true;
      window.clearTimeout(minuteur);
      repere?.remove();
    };
  }, [carte, origine, liens]);

  // Au survol d'un trait, ce qu'il représente : « 3 reçus, 1 envoyé… ».
  useEffect(() => {
    if (!carte) return;
    const toile = carte.getCanvas();
    const sur = (e: { features?: { properties?: Record<string, unknown> }[] }) => {
      toile.title = String(e.features?.[0]?.properties?.titre ?? "");
      toile.style.cursor = "help";
    };
    const hors = () => {
      toile.title = "";
      toile.style.cursor = "";
    };
    carte.on("mousemove", SOURCE_LIENS, sur);
    carte.on("mouseleave", SOURCE_LIENS, hors);
    return () => {
      carte.off("mousemove", SOURCE_LIENS, sur);
      carte.off("mouseleave", SOURCE_LIENS, hors);
    };
  }, [carte]);

  // ── Cadrer ───────────────────────────────────────────────────────────────
  const cadrerSur = useCallback(
    (positions: readonly { lat: number; lon: number }[], mouvement: { duree: number; vol?: boolean }) => {
      const e = emprise(positions);
      if (!carte || !e) return;
      const conteneur = carte.getContainer();
      const m = margesTenables(dernier.current.marges, { largeur: conteneur.clientWidth, hauteur: conteneur.clientHeight });
      const memeEndroit = e.ouest === e.est && e.sud === e.nord;
      carte.fitBounds(
        [
          [e.ouest, e.sud],
          [e.est, e.nord],
        ],
        {
          padding: { top: m.haut, right: m.droite, bottom: m.bas, left: m.gauche },
          maxZoom: memeEndroit ? ZOOM_SEUL : ZOOM_DE_CADRAGE,
          duration: mouvement.duree,
          linear: !mouvement.vol,
        },
      );
    },
    [carte],
  );

  // Le premier cadrage arrive en vol depuis la France entière ; les suivants —
  // les positions viennent par paquets — attendent que le flot se calme. Une
  // fois tout arrivé, la vue appartient à la personne : un filtre ne la
  // déplace pas.
  const dejaCadree = useRef(false);
  useEffect(() => {
    if (!carte || !cadrageAuto.current || points.length === 0) return;
    const attente = window.setTimeout(
      () => {
        if (!cadrageAuto.current) return;
        cadrerSur(points, dejaCadree.current ? { duree: 600 } : { duree: 1400, vol: true });
        dejaCadree.current = true;
        if (!enCours) cadrageAuto.current = false;
      },
      dejaCadree.current ? 450 : 0,
    );
    return () => window.clearTimeout(attente);
  }, [carte, points, enCours, cadrerSur]);

  // ── Les gestes ───────────────────────────────────────────────────────────
  function toucher(rond: Rond<PointDeCarte>) {
    if (!carte || vientDeGlisser.current) return;
    const positions = rond.membres.map((m) => ({ lat: m.lat, lon: m.lon }));
    const zoom = carte.getZoom();
    // Un rond qui peut encore s'ouvrir s'ouvre : on s'approche jusqu'à voir ses
    // points. Sinon — tous au même endroit — c'est leur liste qu'on montre.
    if (rond.membres.length > 1 && zoom < ZOOM_PLAFOND - 0.01 && separables(positions)) {
      const e = emprise(positions)!;
      const conteneur = carte.getContainer();
      const m = margesTenables(dernier.current.marges, { largeur: conteneur.clientWidth, hauteur: conteneur.clientHeight });
      const camera = carte.cameraForBounds(
        [
          [e.ouest, e.sud],
          [e.est, e.nord],
        ],
        { padding: { top: m.haut, right: m.droite, bottom: m.bas, left: m.gauche } },
      );
      cadrageAuto.current = false;
      onChoisir?.([]);
      carte.easeTo({
        center: camera?.center ?? [rond.position.lon, rond.position.lat],
        zoom: zoomDOuverture(zoom, camera?.zoom ?? NaN, ZOOM_PLAFOND),
        duration: 550,
      });
      return;
    }
    onChoisir?.(rond.membres.map((m) => m.id));
  }

  function zoomer(sens: 1 | -1) {
    if (!carte) return;
    cadrageAuto.current = false;
    if (sens > 0) carte.zoomIn({ duration: 280 });
    else carte.zoomOut({ duration: 280 });
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#f7f7f5]">
      {/* Le dessin. MapLibre y pose son canevas ; React n'y rend rien lui-même.
          `isolate` : un rond choisi passe devant ses voisins, jamais devant la
          légende ni le tiroir posés sur la carte. */}
      <div ref={cadre} className="isolate h-full w-full" />

      {/* En attendant la bibliothèque et le style : le cadre vit déjà. */}
      {carte ? null : <div aria-hidden className="skeleton absolute inset-0" />}

      {calque
        ? createPortal(
            visibles.map((rond) => {
              const cle = cleDe(rond);
              const ouvert = choisis ? rond.membres.some((m) => choisis.has(m.id)) : false;
              return (
                <div
                  key={cle}
                  ref={(element) => {
                    if (element) elements.current.set(cle, element);
                    else elements.current.delete(cle);
                  }}
                  className={`absolute left-0 top-0 hover:z-30 focus-within:z-30 ${ouvert ? "z-20" : ""}`}
                >
                  <RondSurCarte rond={rond} ouvert={ouvert} onToucher={() => toucher(rond)} />
                </div>
              );
            }),
            calque,
          )
        : null}

      {children}

      {/* Les boutons — hors du conteneur du dessin : y appuyer ne déplace rien. */}
      {carte ? (
        <div className="animate-fade absolute right-3 top-3 flex flex-col overflow-hidden rounded-2xl border border-black/5 bg-white/90 shadow-[0_6px_20px_-6px_rgba(16,24,40,0.28)] backdrop-blur-md">
          <BoutonDeCarte libelle="Zoomer" onClick={() => zoomer(1)} inactif={butee === "plafond"}>
            <Plus className="size-4" />
          </BoutonDeCarte>
          <BoutonDeCarte libelle="Dézoomer" onClick={() => zoomer(-1)} inactif={butee === "plancher"}>
            <Minus className="size-4" />
          </BoutonDeCarte>
          <BoutonDeCarte
            libelle="Tout voir"
            onClick={() => {
              cadrageAuto.current = false;
              cadrerSur(points, { duree: 900, vol: true });
            }}
            inactif={points.length === 0}
          >
            <Scan className="size-4" />
          </BoutonDeCarte>
        </div>
      ) : null}

      <a
        href="https://cartes.gouv.fr"
        target="_blank"
        rel="noopener noreferrer"
        className="absolute bottom-1.5 left-1.5 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] text-[#344054] backdrop-blur-sm hover:underline"
      >
        © IGN — Géoplateforme
      </a>
    </div>
  );
}

/**
 * Un rond : un point seul, ou plusieurs rassemblés.
 *
 * Le point seul est une pastille de sa couleur ; à plusieurs, c'est un anneau
 * qui dit de quoi le groupe est fait — d'un regard, « surtout des pistes
 * qualifiées » — avec leur nombre au centre.
 *
 * ⚠️  Le bouton est plus large que ce qu'on voit (36 px pour une pastille de
 *     18) : c'est la cible du doigt. Les ronds sont rassemblés pour ne jamais
 *     être plus proches que cela.
 */
function RondSurCarte({
  rond,
  ouvert,
  onToucher,
}: {
  rond: Rond<PointDeCarte>;
  ouvert: boolean;
  onToucher: () => void;
}) {
  const nombre = rond.membres.length;
  const seul = nombre === 1;
  const cote = coteDuRond(nombre);
  const cible = Math.max(36, cote);
  return (
    <button
      type="button"
      aria-label={seul ? rond.membres[0].titre : `${nombre} fiches ici`}
      // Un point seul se choisit ; un groupe s'ouvre, et n'est « choisi » que
      // lorsqu'il a donné sa liste.
      aria-pressed={seul || ouvert ? ouvert : undefined}
      onClick={onToucher}
      className="group pointer-events-auto absolute grid -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full outline-none"
      style={{ width: cible, height: cible }}
    >
      {seul ? (
        <>
          <span
            className={`animate-eclore block size-[18px] rounded-full border-[2.5px] border-white transition-[scale,box-shadow] duration-150 group-hover:scale-125 group-focus-visible:scale-125 group-active:scale-110 ${
              ouvert
                ? "scale-[1.35] shadow-[0_0_0_2.5px_#101828,0_3px_8px_rgba(16,24,40,0.4)]"
                : "shadow-[0_1px_4px_rgba(16,24,40,0.45)] group-focus-visible:shadow-[0_0_0_2.5px_#101828]"
            }`}
            style={{ backgroundColor: rond.membres[0].teinte }}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full left-1/2 mb-0.5 max-w-56 -translate-x-1/2 truncate rounded-lg bg-[#101828] px-2 py-1 text-[11px] font-medium leading-4 text-white opacity-0 shadow-[0_4px_12px_rgba(16,24,40,0.25)] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
          >
            {rond.membres[0].titre}
          </span>
        </>
      ) : (
        <span
          className={`animate-eclore relative grid place-items-center rounded-full bg-white transition-[scale,box-shadow] duration-150 group-hover:scale-110 group-focus-visible:scale-110 group-active:scale-95 ${
            ouvert
              ? "shadow-[0_0_0_2.5px_#101828,0_4px_12px_rgba(16,24,40,0.35)]"
              : "shadow-[0_2px_8px_rgba(16,24,40,0.3)] group-focus-visible:shadow-[0_0_0_2.5px_#101828]"
          }`}
          style={{ width: cote, height: cote }}
        >
          <Anneau teintes={rond.membres.map((m) => m.teinte)} cote={cote} />
          <span className={`relative font-bold tabular-nums leading-none text-[#101828] ${nombre >= 1000 ? "text-[10px]" : "text-[12px]"}`}>
            {nombre}
          </span>
        </span>
      )}
    </button>
  );
}

/** L'anneau d'un groupe : un arc par couleur, la plus nombreuse d'abord, depuis le haut. */
function Anneau({ teintes, cote }: { teintes: readonly string[]; cote: number }) {
  const parts = partsDAnneau(teintes);
  const epaisseur = cote >= 48 ? 6 : 5;
  // Deux pixels de blanc autour : l'anneau ne touche pas le plan.
  const rayon = cote / 2 - 2 - epaisseur / 2;
  const tour = 2 * Math.PI * rayon;
  // Un filet blanc entre deux couleurs — sauf quand il n'y en a qu'une.
  const filet = parts.length > 1 ? 1.5 : 0;
  return (
    <svg aria-hidden width={cote} height={cote} viewBox={`0 0 ${cote} ${cote}`} className="absolute inset-0">
      {parts.map((p) => {
        const longueur = Math.max(0.5, p.part * tour - filet);
        return (
          <circle
            key={p.teinte}
            cx={cote / 2}
            cy={cote / 2}
            r={rayon}
            fill="none"
            stroke={p.teinte}
            strokeWidth={epaisseur}
            strokeDasharray={`${longueur} ${tour - longueur}`}
            strokeDashoffset={-p.debut * tour}
            transform={`rotate(-90 ${cote / 2} ${cote / 2})`}
          />
        );
      })}
    </svg>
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
      className="grid size-10 place-items-center border-b border-black/5 text-[#101828] transition-colors last:border-b-0 hover:bg-black/5 active:bg-black/10 disabled:text-[#98a2b3] disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
