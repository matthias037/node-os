"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronUp, CircleDot, Mail, MapPin, MapPinOff, RefreshCw, TriangleAlert, X } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { Pastille } from "@/components/erp/liste-view";
import { Carte } from "@/components/carte/carte";
import { CarteVectorielle, type LienSurCarte } from "@/components/carte/carte-vectorielle";
import { epaisseurDuLien, liensDesPistes, lienVif, resumeDuLien, type EchangeAdresse, type LienDePiste } from "@/lib/crm/liens-carte";
import { CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_COULEUR, CHAMP_VILLE, COULEURS_PISTE } from "@/config/crm-champs";
import { FrappeError, estChampRefuse, listerDocuments } from "@/lib/erp/api";
import { champsMaisonPrets } from "@/lib/erp/champs-maison";
import { enNombre, lireParTranches, ordreStable } from "@/lib/erp/pages";
import {
  adresseDe,
  legendeDeCarte,
  pointsDeCarte,
  resumeDeCarte,
  titreDePiste,
  valeurDeFiltre,
  type ModeDeCarte,
  type PisteDeCarte,
} from "@/lib/crm/carte";
import { ADRESSES_PAR_APPEL, adresseEnTexte, situable, type PositionDAdresse } from "@/lib/crm/position";
import type { Marges } from "@/lib/carte/ronds";
import { useMedia } from "@/lib/use-media";

/**
 * La carte des pistes : chaque piste à son adresse, colorée par son état — ou
 * par la couleur que l'équipe lui a donnée.
 *
 * Demande du propriétaire, le 12/10/2026 : « une carte interactive où l'on voit
 * toutes nos entreprises avec leurs statuts ».
 *
 * ── D'où viennent les points ────────────────────────────────────────────────
 *
 * Les pistes sont lues chez Frappe avec les droits de la personne, en entier
 * (`lireParTranches`). Leurs ADRESSES — et rien d'autre, pas même un nom —
 * partent à `/api/crm/positions`, qui rend un point par adresse : ce qui est
 * déjà connu vient de notre base, le reste est demandé au service de l'IGN par
 * notre serveur, vingt-quatre adresses à la fois. L'écran redemande tant qu'il
 * en reste, et montre où il en est.
 *
 * ── Ce que la carte ne montre pas se compte ─────────────────────────────────
 *
 * Une piste sans ville n'a pas de point ; une adresse que le service ne
 * reconnaît pas non plus. Elles sont dites sur la carte, avec leur nombre et
 * la liste de celles qu'il suffit de compléter.
 *
 * ── L'écran (refait le 12/10/2026) ──────────────────────────────────────────
 *
 * Retour du propriétaire le jour de la première version : « pas du tout fluide
 * et pas belle du tout ». La carte prend désormais toute la hauteur de
 * l'écran — la page ne défile plus sous la molette, qui zoome — et ce qui
 * l'accompagne est POSÉ dessus : la légende en haut à gauche, la fiche choisie
 * à droite — en bas sur un téléphone, où il n'y a qu'un panneau à la fois.
 */

/**
 * Le cadre de la carte sur l'écran du CRM : tout ce que la fenêtre laisse.
 *
 * ⚠️  Ces hauteurs se déduisent du gabarit (`app/crm/layout.tsx`) : la barre du
 *     haut (3,5 rem) et celle du bas (4,5 rem) sous 1024 px, le titre de la
 *     page et les marges au-dessus. Un gabarit qui change les fait mentir :
 *     la carte dépasse alors de quelques pixels, et la page se remet à défiler.
 *
 *     Sur un téléphone le titre disparaît et la carte va d'un bord à l'autre :
 *     chaque ligne d'écran compte.
 */
const CADRE_DE_L_ECRAN =
  "-mx-4 -mt-6 h-[calc(100dvh-8rem-env(safe-area-inset-bottom,0px))] min-h-[22rem] " +
  "sm:mx-0 sm:mt-0 sm:h-[calc(100dvh-14.75rem-env(safe-area-inset-bottom,0px))] sm:min-h-[26rem] " +
  "lg:h-[calc(100dvh-8.25rem)]";

// `email` et `website` : de quoi reconnaître la piste dans le courrier (les liens, 19/10/2026).
const CHAMPS = ["lead_name", "organization", "status", "email", "website", CHAMP_COULEUR, CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE];

type Origine = { lat: number; lon: number; libelle: string };

/**
 * Où est l'entreprise de la personne : l'adresse de sa société chez ERPNext,
 * placée par le même service que les pistes. Introuvable : pas de liens, et
 * la carte le dit.
 */
async function lireOrigine(): Promise<Origine | null> {
  try {
    const [societe] = await listerDocuments("Company", { champs: ["name", "company_name"], limite: 1 });
    if (!societe) return null;
    const [a] = await listerDocuments("Address", {
      champs: ["address_line1", "pincode", "city"],
      filtres: [
        ["Dynamic Link", "link_doctype", "=", "Company"],
        ["Dynamic Link", "link_name", "=", String(societe.name)],
      ],
      limite: 1,
    });
    if (!a) return null;
    const adresse = { adresse: a.address_line1, codePostal: a.pincode, ville: a.city };
    if (!situable(adresse)) return null;
    const reponse = await fetch("/api/crm/positions", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adresses: [adresse] }),
    });
    if (!reponse.ok) return null;
    const { positions } = (await reponse.json()) as { positions: PositionDAdresse[] };
    const p = positions[0];
    return p?.etat === "trouvee" ? { lat: p.lat, lon: p.lon, libelle: String(societe.company_name || societe.name) } : null;
  } catch {
    return null;
  }
}

async function lireEchanges(): Promise<EchangeAdresse[]> {
  try {
    const r = await fetch("/api/crm/echanges", { credentials: "include" });
    if (!r.ok) return [];
    return ((await r.json()) as { echanges?: EchangeAdresse[] }).echanges ?? [];
  } catch {
    return [];
  }
}

type Etat =
  | { phase: "chargement" }
  | { phase: "indisponible" }
  | { phase: "erreur"; message: string }
  | { phase: "pret"; pistes: PisteDeCarte[]; tronquee: boolean };

export function CartePistes() {
  const [etat, setEtat] = useState<Etat>({ phase: "chargement" });
  const [positions, setPositions] = useState<ReadonlyMap<string, PositionDAdresse>>(() => new Map());
  /** Où en est le placement : `null` quand il n'y a plus rien à demander. */
  const [placement, setPlacement] = useState<{ faites: number; total: number } | null>(null);
  const [avis, setAvis] = useState<string | null>(null);
  const [origine, setOrigine] = useState<Origine | null>(null);
  const [echanges, setEchanges] = useState<EchangeAdresse[]>([]);
  const tour = useRef(0);

  const charger = useCallback(async () => {
    const moi = (tour.current += 1);
    setEtat({ phase: "chargement" });
    setPositions(new Map());
    setPlacement(null);
    setAvis(null);

    // ── 1. Le site porte-t-il les champs d'adresse ? ────────────────────────
    if (!(await champsMaisonPrets("crm"))) {
      if (moi === tour.current) setEtat({ phase: "indisponible" });
      return;
    }

    // ── 2. Toutes les pistes ────────────────────────────────────────────────
    let pistes: PisteDeCarte[];
    let tronquee: boolean;
    try {
      const lues = await lireParTranches(
        (depart, limite) =>
          listerDocuments("CRM Lead", { champs: CHAMPS, ordre: ordreStable("modified", "desc"), limite, depart }),
        { surTranche: () => moi === tour.current },
      );
      if (!lues || moi !== tour.current) return;
      pistes = lues.documents;
      tronquee = !lues.complet;
    } catch (e) {
      if (moi !== tour.current) return;
      setEtat(
        estChampRefuse(e)
          ? { phase: "indisponible" }
          : { phase: "erreur", message: e instanceof FrappeError ? e.message : "Impossible de lire les pistes." },
      );
      return;
    }
    setEtat({ phase: "pret", pistes, tronquee });

    // Les liens : l'entreprise de la personne et son courrier, à côté du
    // placement des pistes. Ni l'un ni l'autre n'empêche la carte d'exister.
    void Promise.all([lireOrigine(), lireEchanges()]).then(([o, e]) => {
      if (moi !== tour.current) return;
      setOrigine(o);
      setEchanges(e);
    });

    // ── 3. Leurs positions, par paquets, tant qu'il en reste ────────────────
    const aSituer = pistes.filter((p) => situable(adresseDe(p)));
    if (aSituer.length === 0) return;
    const trouvees = new Map<string, PositionDAdresse>();
    let attente = aSituer;
    setPlacement({ faites: 0, total: aSituer.length });

    while (attente.length > 0) {
      const lot = attente.slice(0, ADRESSES_PAR_APPEL);
      let rendu: { positions: PositionDAdresse[]; reportees: number; plusTard: boolean };
      try {
        const reponse = await fetch("/api/crm/positions", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ adresses: lot.map(adresseDe) }),
        });
        if (!reponse.ok) throw new Error(String(reponse.status));
        rendu = (await reponse.json()) as typeof rendu;
      } catch {
        if (moi === tour.current) {
          setAvis("Les positions n'ont pas toutes pu être lues. Actualisez pour reprendre.");
          setPlacement(null);
        }
        return;
      }
      if (moi !== tour.current) return;

      const encore: PisteDeCarte[] = [];
      lot.forEach((piste, i) => {
        const p = rendu.positions[i] ?? { etat: "reportee" };
        if (p.etat === "reportee") encore.push(piste);
        else trouvees.set(piste.name, p);
      });
      setPositions(new Map(trouvees));
      setPlacement({ faites: trouvees.size, total: aSituer.length });

      // ⚠️  Rien n'a avancé : le service demande d'attendre, ou notre bride est
      //     atteinte. On s'arrête — reposer la même question en boucle ne
      //     ferait qu'aggraver les deux.
      if (rendu.plusTard || encore.length === lot.length) {
        if (encore.length > 0) {
          setAvis(
            `${enNombre(aSituer.length - trouvees.size)} pistes restent à placer : le service de cartographie demande une pause. Actualisez dans quelques minutes.`,
          );
        }
        setPlacement(null);
        return;
      }
      attente = [...encore, ...attente.slice(ADRESSES_PAR_APPEL)];
    }
    setPlacement(null);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture d'un système externe au montage
    void charger();
  }, [charger]);

  return (
    <div className="space-y-6">
      {/* Sur un téléphone, la barre du haut dit déjà où l'on est. */}
      <div className="hidden sm:block">
        <PageHeader title="Carte" description="Vos pistes, là où elles se trouvent." />
      </div>

      {etat.phase === "erreur" ? (
        <div className="animate-rise flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
          <p className="min-w-0 flex-1 text-[13px] text-ink">{etat.message}</p>
          <button type="button" onClick={() => void charger()} className="shrink-0 text-[13px] font-medium text-[var(--color-danger)] underline-offset-2 hover:underline">
            Réessayer
          </button>
        </div>
      ) : null}

      {etat.phase === "indisponible" ? (
        <Section delay={1}>
          <EmptyState
            icon={MapPinOff}
            title="La carte n'est pas encore prête sur cet espace"
            description="Les champs d'adresse des pistes n'ont pas pu être installés. Réessayez dans un instant ; si cela persiste, écrivez au support."
            action={
              <Button variant="secondary" icon={RefreshCw} onClick={() => void charger()}>
                Réessayer
              </Button>
            }
          />
        </Section>
      ) : null}

      {/* Le même cadre que la carte : rien ne saute quand elle arrive. */}
      {etat.phase === "chargement" ? (
        <div role="status" aria-label="Lecture des pistes" className={`skeleton sm:rounded-2xl ${CADRE_DE_L_ECRAN}`} />
      ) : null}

      {etat.phase === "pret" ? (
        <VueDeCarte
          pistes={etat.pistes}
          positions={positions}
          placement={placement}
          avis={avis}
          tronquee={etat.tronquee}
          onActualiser={() => void charger()}
          cadre={CADRE_DE_L_ECRAN}
          origine={origine}
          echanges={echanges}
        />
      ) : null}
    </div>
  );
}

/** Le verre des panneaux posés sur la carte : on devine le plan derrière, on lit devant. */
const VERRE = "border border-black/5 bg-white/90 shadow-[0_10px_30px_-10px_rgba(16,24,40,0.32)] backdrop-blur-md";

/**
 * Le tiroir : la fiche qu'on vient de choisir, ou ce que la carte ne montre
 * pas. À droite sous les boutons là où il y a la place ; en bas, sur toute la
 * largeur, sur un téléphone.
 *
 * ⚠️  Pas en bas à gauche, où il était d'abord : une liste de fiches y
 *     recouvrait la légende. Et jamais dans le coin en bas à droite : le bouton
 *     de l'assistant y flotte au-dessus de la page.
 */
const TIROIR =
  "animate-pop absolute inset-x-2 bottom-9 z-20 flex max-h-[55%] cursor-auto flex-col overflow-hidden rounded-2xl " +
  "sm:inset-x-auto sm:bottom-auto sm:right-3 sm:top-[9.5rem] sm:max-h-[calc(100%-13.5rem)] sm:w-80";

/** La place que prennent ces panneaux : un cadrage n'y met aucun point. */
const MARGES_LARGES: Marges = { haut: 72, droite: 84, bas: 72, gauche: 292 };
const MARGES_ETROITES: Marges = { haut: 76, droite: 60, bas: 76, gauche: 40 };

/**
 * La carte, une fois les pistes lues : ce qu'on voit, et rien de ce qui charge.
 *
 * Séparée du chargement pour être regardée sur la planche de design avec des
 * pistes inventées — le chargement, lui, demande une session et un vrai Frappe.
 */
export function VueDeCarte({
  pistes,
  positions,
  placement,
  avis,
  tronquee,
  onActualiser,
  cadre = "h-[640px]",
  origine = null,
  echanges = [],
}: {
  pistes: PisteDeCarte[];
  positions: ReadonlyMap<string, PositionDAdresse>;
  placement: { faites: number; total: number } | null;
  avis: string | null;
  tronquee: boolean;
  onActualiser: () => void;
  /** La taille du cadre, en classes : l'écran lui donne toute sa hauteur. */
  cadre?: string;
  /** L'entreprise de la personne, d'où partent les liens. */
  origine?: Origine | null;
  /** Le courrier de la personne, par correspondant (`/api/crm/echanges`). */
  echanges?: readonly EchangeAdresse[];
}) {
  const [mode, setMode] = useState<ModeDeCarte>("etat");
  const [masques, setMasques] = useState<ReadonlySet<string>>(() => new Set());
  const [choisis, setChoisis] = useState<string[]>([]);
  /** La carte dessinée par le navigateur — jusqu'à ce qu'elle dise ne pas pouvoir s'ouvrir. */
  const [vectorielle, setVectorielle] = useState(true);
  // Le seuil `sm` de `globals.css` (600 points depuis le 25/10/2026).
  const large = useMedia("(min-width: 600px)");
  // La légende s'ouvre d'elle-même là où elle a la place ; sur un téléphone,
  // c'est une pastille qu'on déplie. Une fois touchée, elle reste où on l'a mise.
  const [legendeVoulue, setLegendeVoulue] = useState<boolean | null>(null);
  const [aCompleterOuvert, setACompleterOuvert] = useState(false);

  const points = useMemo(() => pointsDeCarte(pistes, positions, mode, masques), [pistes, positions, mode, masques]);
  const resume = useMemo(() => resumeDeCarte(pistes, positions), [pistes, positions]);
  const legende = useMemo(() => legendeDeCarte(pistes, positions, mode, COULEURS_PISTE), [pistes, positions, mode]);
  const parNom = useMemo(() => new Map(pistes.map((p) => [p.name, p])), [pistes]);
  const ouvertes = useMemo(() => new Set(choisis), [choisis]);
  const sansVille = useMemo(() => pistes.filter((p) => !situable(adresseDe(p))), [pistes]);

  // ── Les liens (19/10/2026) : une piste qui a échangé un e-mail avec vous ──
  const liensParPiste = useMemo(() => new Map(liensDesPistes(pistes, echanges).map((l) => [l.piste, l])), [pistes, echanges]);
  const liensSurCarte = useMemo<LienSurCarte[]>(() => {
    if (!origine) return [];
    const aujourdhui = new Date().toISOString().slice(0, 10);
    // Seulement les pistes DESSINÉES : une piste masquée par la légende perd son trait.
    return points.flatMap((pt) => {
      const l = liensParPiste.get(pt.id);
      if (!l) return [];
      const piste = parNom.get(pt.id);
      return [{
        id: pt.id,
        lat: pt.lat,
        lon: pt.lon,
        epaisseur: epaisseurDuLien(l),
        vif: lienVif(l, aujourdhui),
        titre: `${piste ? titreDePiste(piste) : pt.id} — ${resumeDuLien(l)}`,
      }];
    });
  }, [origine, points, liensParPiste, parNom]);

  function basculer(valeur: string) {
    setMasques((m) => {
      const suivant = new Set(m);
      if (suivant.has(valeur)) suivant.delete(valeur);
      else suivant.add(valeur);
      return suivant;
    });
    setChoisis([]);
  }

  // Le même rond touché deux fois se referme ; la carte nue (aucun point) aussi.
  const choisir = useCallback(
    (ids: string[]) => setChoisis((c) => (c.length === ids.length && c.every((x) => ids.includes(x)) ? [] : ids)),
    [],
  );

  const fiches = choisis.map((n) => parNom.get(n)).filter((p): p is PisteDeCarte => Boolean(p));
  const horsCarte = sansVille.length + resume.introuvables;
  // Sur un téléphone, UN panneau à la fois : le tiroir prend la moitié basse de
  // la carte, la légende dépliée la moitié haute — il ne resterait rien à voir.
  const tiroirOuvert = fiches.length > 0 || aCompleterOuvert;
  const legendeOuverte = (legendeVoulue ?? large) && (large || !tiroirOuvert);

  const poses = (
    <>
      {/* ── En haut à gauche : combien, et de quelle couleur ─────────────── */}
      <Legende
        ouverte={legendeOuverte}
        onBasculer={() => {
          setLegendeVoulue(!legendeOuverte);
          if (!legendeOuverte && !large) {
            setChoisis([]);
            setACompleterOuvert(false);
          }
        }}
        resume={resume}
        placement={placement}
        tronquee={tronquee}
        mode={mode}
        onMode={(m) => {
          setMode(m);
          setMasques(new Set());
          setChoisis([]);
        }}
        legende={legende}
        masques={masques}
        onMasquer={basculer}
        onToutMontrer={() => {
          setMasques(new Set());
          setChoisis([]);
        }}
        onActualiser={onActualiser}
      />

      {/* Entre la légende et les boutons ; sous la pastille, sur un téléphone. */}
      {avis ? (
        <Pose className="animate-pop absolute inset-x-3 top-16 z-10 sm:left-[18.5rem] sm:right-[4.5rem] sm:top-3">
          <p role="status" className={`mx-auto flex max-w-md items-start gap-2 rounded-xl px-3 py-2 text-[13px] text-ink ${VERRE}`}>
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            {avis}
          </p>
        </Pose>
      ) : null}

      {/* ── Le tiroir : la fiche choisie, sinon ce qui manque ────────────── */}
      {fiches.length > 0 ? (
        <FichesChoisies pistes={fiches} positions={positions} liens={liensParPiste} onFermer={() => setChoisis([])} />
      ) : aCompleterOuvert ? (
        <ACompleter sansVille={sansVille} resume={resume} onFermer={() => setACompleterOuvert(false)} />
      ) : null}

      {/* ── En bas à gauche : ce que la carte ne montre pas, toujours dit ── */}
      {!tiroirOuvert && (horsCarte > 0 || resume.aLaCommune > 0) ? (
        <Pose className="animate-fade absolute bottom-9 left-3 z-10">
          <button
            type="button"
            onClick={() => setACompleterOuvert(true)}
            className={`inline-flex items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3 text-[13px] font-medium text-ink transition-transform hover:-translate-y-0.5 active:translate-y-0 ${VERRE}`}
          >
            {horsCarte > 0 ? (
              <>
                <MapPinOff className="size-4 text-[var(--color-warn)]" />
                {enNombre(horsCarte)} pas sur la carte
              </>
            ) : (
              <>
                <CircleDot className="size-4 text-ink-muted" />
                {enNombre(resume.aLaCommune)} au centre de leur commune
              </>
            )}
          </button>
        </Pose>
      ) : null}

      {resume.situees === 0 && !placement ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
          <Pose className="pointer-events-auto">
            <p className={`max-w-sm rounded-2xl px-5 py-4 text-center text-[13px] text-ink ${VERRE}`}>
              <MapPin className="mx-auto mb-2 size-5 text-accent" />
              Aucune piste n&apos;a encore d&apos;adresse. Ajoutez une ville à une piste — dans sa fiche, sous « Modifier » — et elle apparaîtra ici.
            </p>
          </Pose>
        </div>
      ) : null}
    </>
  );

  return (
    <div className={`animate-fade relative overflow-hidden border-line bg-surface-2 sm:rounded-2xl sm:border ${cadre}`}>
      {vectorielle ? (
        <CarteVectorielle
          points={points}
          choisis={ouvertes}
          onChoisir={choisir}
          onIndisponible={() => setVectorielle(false)}
          enCours={placement !== null}
          marges={large ? MARGES_LARGES : MARGES_ETROITES}
          origine={origine}
          liens={liensSurCarte}
        >
          {poses}
        </CarteVectorielle>
      ) : (
        // Pas de WebGL, ou le fond vectoriel n'est pas arrivé : la première
        // carte, en images. Moins fluide, mais elle s'ouvre partout.
        <Carte points={points} choisis={ouvertes} onChoisir={choisir} hauteur="100%" origine={origine} liens={liensSurCarte}>
          {poses}
        </Carte>
      )}
    </div>
  );
}

/**
 * Ce qui est posé sur la carte ne la pilote pas : un appui n'y commence pas un
 * glissement, un double-clic n'y zoome pas, et la molette y fait défiler le
 * panneau (`data-hors-carte`, que la carte en images lit).
 */
function Pose({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div data-hors-carte="" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} className={className}>
      {children}
    </div>
  );
}

/**
 * La légende : combien de pistes sont sur la carte, ce que disent les
 * couleurs — et chaque ligne se touche pour masquer ou montrer les siennes.
 *
 * Repliée, c'est une pastille : sur un téléphone, la carte passe d'abord.
 */
function Legende({
  ouverte,
  onBasculer,
  resume,
  placement,
  tronquee,
  mode,
  onMode,
  legende,
  masques,
  onMasquer,
  onToutMontrer,
  onActualiser,
}: {
  ouverte: boolean;
  onBasculer: () => void;
  resume: ReturnType<typeof resumeDeCarte>;
  placement: { faites: number; total: number } | null;
  tronquee: boolean;
  mode: ModeDeCarte;
  onMode: (mode: ModeDeCarte) => void;
  legende: ReturnType<typeof legendeDeCarte>;
  masques: ReadonlySet<string>;
  onMasquer: (valeur: string) => void;
  onToutMontrer: () => void;
  onActualiser: () => void;
}) {
  const titre = `${enNombre(resume.situees)} ${resume.situees > 1 ? "pistes" : "piste"}`;

  if (!ouverte) {
    return (
      <Pose className="animate-fade absolute left-3 top-3 z-10">
        <button
          type="button"
          onClick={onBasculer}
          aria-expanded={false}
          aria-label={`${titre} sur la carte — ouvrir la légende`}
          className={`inline-flex h-10 items-center gap-2 rounded-full pl-3 pr-2.5 text-[13px] font-semibold text-ink ${VERRE}`}
        >
          <span className="flex -space-x-1">
            {legende.slice(0, 4).map((l) => (
              <span key={l.valeur || "aucune"} className="size-3 rounded-full border-2 border-white" style={{ backgroundColor: l.teinte }} />
            ))}
          </span>
          {titre}
          <ChevronDown className="size-4 text-ink-muted" />
        </button>
      </Pose>
    );
  }

  const part = placement && placement.total > 0 ? Math.min(1, placement.faites / placement.total) : null;
  return (
    <Pose className={`animate-pop absolute left-3 top-3 z-10 w-[min(16.5rem,calc(100%-4.75rem))] rounded-2xl ${VERRE}`}>
      <div className="flex items-start gap-1 px-3.5 pt-3">
        <p className="min-w-0 flex-1">
          <span className="block text-xl font-semibold leading-6 tracking-tight tabular-nums text-ink">{titre}</span>
          <span className="block text-xs text-ink-muted">
            {placement
              ? `Placement : ${enNombre(placement.faites)} sur ${enNombre(placement.total)}…`
              : resume.pistes > resume.situees
                ? `sur la carte, parmi ${enNombre(resume.pistes)}`
                : "sur la carte"}
          </span>
        </p>
        <button
          type="button"
          onClick={onActualiser}
          aria-label="Actualiser"
          title="Actualiser"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-black/5 hover:text-ink"
        >
          <RefreshCw className="size-4" />
        </button>
        <button
          type="button"
          onClick={onBasculer}
          aria-expanded
          aria-label="Replier la légende"
          title="Replier"
          className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-black/5 hover:text-ink"
        >
          <ChevronUp className="size-4" />
        </button>
      </div>

      {part !== null ? (
        <div className="mx-3.5 mt-2 h-1.5 overflow-hidden rounded-full bg-black/5" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
          <div className="barre-avance h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(4, part * 100)}%` }} />
        </div>
      ) : null}

      {tronquee ? (
        <p className="mx-3.5 mt-2 text-xs text-[var(--color-warn)]">La liste dépasse 5 000 pistes : seules les 5 000 premières sont sur la carte.</p>
      ) : null}

      <div role="group" aria-label="Colorer par" className="mx-3 mt-3 flex rounded-xl bg-black/5 p-0.5">
        {(["etat", "couleur"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => onMode(m)}
            className={`flex-1 rounded-[0.625rem] px-2 py-1.5 text-[13px] font-medium transition-colors ${
              mode === m ? "bg-white text-ink shadow-[0_1px_2px_rgba(16,24,40,0.12)]" : "text-ink-muted hover:text-ink"
            }`}
          >
            {m === "etat" ? "Par état" : "Par couleur"}
          </button>
        ))}
      </div>

      {legende.length > 0 ? (
        <>
          {/* La répartition, d'un regard. */}
          <div aria-hidden className="mx-3.5 mt-3 flex h-1.5 gap-px overflow-hidden rounded-full">
            {legende.map((l) => (
              <span
                key={l.valeur || "aucune"}
                className="transition-opacity duration-200"
                style={{ flexGrow: l.nombre, backgroundColor: l.teinte, opacity: masques.has(l.valeur) ? 0.2 : 1 }}
              />
            ))}
          </div>
          <div role="group" aria-label="Montrer ou masquer" className="max-h-[min(15.5rem,34vh)] overflow-y-auto overscroll-contain p-1.5">
            {legende.map((l) => {
              const montre = !masques.has(l.valeur);
              return (
                <button
                  key={l.valeur || "aucune"}
                  type="button"
                  aria-pressed={montre}
                  title={montre ? `Masquer : ${l.libelle}` : `Montrer : ${l.libelle}`}
                  onClick={() => onMasquer(l.valeur)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-black/5"
                >
                  <span
                    className="size-3 shrink-0 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(16,24,40,0.08)] transition-opacity duration-200"
                    style={{ backgroundColor: l.teinte, opacity: montre ? 1 : 0.3 }}
                  />
                  <span className={`min-w-0 flex-1 truncate font-medium ${montre ? "text-ink" : "text-ink-faint line-through"}`}>{l.libelle}</span>
                  <span className={`tabular-nums ${montre ? "text-ink-muted" : "text-ink-faint"}`}>{enNombre(l.nombre)}</span>
                </button>
              );
            })}
          </div>
          {masques.size > 0 ? (
            <button
              type="button"
              onClick={onToutMontrer}
              className="mb-2 ml-3.5 text-xs font-medium text-accent-strong underline-offset-2 hover:underline"
            >
              Tout montrer
            </button>
          ) : null}
        </>
      ) : (
        <div className="h-3" />
      )}
    </Pose>
  );
}

/**
 * Ce que la carte ne montre pas, ou pas exactement : les pistes sans ville —
 * avec le lien pour les compléter —, les adresses que le service n'a pas
 * reconnues, et celles posées au centre de leur commune.
 */
function ACompleter({
  sansVille,
  resume,
  onFermer,
}: {
  sansVille: PisteDeCarte[];
  resume: ReturnType<typeof resumeDeCarte>;
  onFermer: () => void;
}) {
  return (
    <Pose className={`${TIROIR} ${VERRE}`}>
      <div className="flex items-center justify-between border-b border-black/5 px-3.5 py-2.5">
        <p className="text-[13px] font-semibold text-ink">Pas sur la carte</p>
        <button
          type="button"
          onClick={onFermer}
          aria-label="Fermer"
          className="grid size-7 place-items-center rounded-lg text-ink-faint hover:bg-black/5 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3.5 py-3 text-[13px] text-ink">
        {sansVille.length > 0 ? (
          <div>
            <p className="font-medium">
              {enNombre(sansVille.length)} sans ville ni code postal
            </p>
            <ul className="-mx-2 mt-1">
              {sansVille.slice(0, 60).map((p) => (
                <li key={p.name}>
                  <Link
                    href={`/crm/pistes/${encodeURIComponent(p.name)}/modifier`}
                    className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-black/5"
                  >
                    <span className="min-w-0 flex-1 truncate">{titreDePiste(p)}</span>
                    <span className="shrink-0 text-xs font-medium text-accent-strong">Compléter</span>
                  </Link>
                </li>
              ))}
            </ul>
            {sansVille.length > 60 ? (
              <p className="mt-1 text-xs text-ink-muted">
                Et {enNombre(sansVille.length - 60)} autres. La colonne « Ville » de la liste des pistes les montre toutes.
              </p>
            ) : null}
          </div>
        ) : null}
        {resume.introuvables > 0 ? (
          <p>
            <span className="font-medium">{enNombre(resume.introuvables)}</span>
            {" dont l'adresse n'a pas été reconnue."}
          </p>
        ) : null}
        {resume.aLaCommune > 0 ? (
          <p className="text-ink-muted">
            {`${enNombre(resume.aLaCommune)} ${resume.aLaCommune > 1 ? "sont placées" : "est placée"} au centre de leur commune : leur rue n'a pas été reconnue, ou n'est pas renseignée.`}
          </p>
        ) : null}
      </div>
    </Pose>
  );
}

/**
 * Les fiches du rond qu'on vient de toucher — une seule, ou toutes celles d'un
 * groupe au même endroit.
 */
function FichesChoisies({
  pistes,
  positions,
  liens,
  onFermer,
}: {
  pistes: PisteDeCarte[];
  positions: ReadonlyMap<string, PositionDAdresse>;
  /** Les échanges de chaque piste avec l'entreprise, s'il y en a. */
  liens?: ReadonlyMap<string, LienDePiste>;
  onFermer: () => void;
}) {
  const montrees = pistes.slice(0, 40);
  return (
    <Pose className={`${TIROIR} ${VERRE}`}>
      <div className="flex items-center justify-between border-b border-black/5 px-3.5 py-2.5">
        <p className="text-[13px] font-semibold text-ink">
          {pistes.length > 1 ? `${enNombre(pistes.length)} pistes ici` : "Piste"}
        </p>
        <button
          type="button"
          onClick={onFermer}
          aria-label="Fermer"
          className="grid size-7 place-items-center rounded-lg text-ink-faint hover:bg-black/5 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-black/5 overflow-y-auto overscroll-contain">
        {montrees.map((p) => {
          const position = positions.get(p.name);
          const adresse = adresseEnTexte(adresseDe(p));
          return (
            <li key={p.name}>
              <Link
                href={`/crm/pistes/${encodeURIComponent(p.name)}`}
                className="group flex items-start gap-2 px-3.5 py-2.5 hover:bg-black/5"
              >
                <span className="mt-1.5">
                  <Pastille valeur={p[CHAMP_COULEUR]} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{titreDePiste(p)}</span>
                  <span className="mt-0.5 block truncate text-xs text-ink-muted">
                    {adresse}
                    {position?.etat === "trouvee" && position.precision === "commune" ? " · au centre de la commune" : ""}
                  </span>
                  <span className="mt-1 inline-block">
                    <StatusPill status={valeurDeFiltre(p, "etat")} />
                  </span>
                  {liens?.get(p.name) ? (
                    <span className="mt-1 flex items-center gap-1 text-xs text-ink-muted">
                      <Mail className="size-3.5 shrink-0 text-[#e11d48]" />
                      <span className="truncate">{resumeDuLien(liens.get(p.name)!)}</span>
                    </span>
                  ) : null}
                </span>
                <ArrowRight className="mt-1 size-4 shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
              </Link>
            </li>
          );
        })}
      </ul>
      {pistes.length > montrees.length ? (
        <p className="border-t border-black/5 px-3.5 py-2 text-xs text-ink-muted">
          Et {enNombre(pistes.length - montrees.length)} autres au même endroit. Cherchez-les dans la liste des pistes.
        </p>
      ) : null}
    </Pose>
  );
}
