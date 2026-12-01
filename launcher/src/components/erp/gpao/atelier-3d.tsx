"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, Box, Check, Dices, FastForward, Link2, Move, Pause, Play, Plus, Power, RotateCw, Save, SkipBack, Trash2, Wrench, X } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { inputClasses } from "@/components/erp/field";
import { CLASSE_LIEN_BOUTON } from "@/components/ia/connecteurs-kit";
import { CHAMP_MAINTENANCE, CHAMP_PLAN } from "@/config/erp-champs";
import { utilisateurConnecte, verifierPermission } from "@/lib/erp/api";
import { chargerAtelier, chargerPlanAtelier, changerCarnet, enregistrerPlanAtelier, type DonneesAtelier } from "@/lib/erp/gpao-api";
import { calculerAtelier, type Calcul } from "@/lib/erp/atelier-calcul";
import { lundiDe, niveauDeCharge, type Retard } from "@/lib/erp/gpao";
import { CAUSES_DE_PANNE, declarerPanne, echeances, indicateurs, lireCarnet, remettreEnService, tacheFaite, type CarnetDeMaintenance } from "@/lib/erp/maintenance";
import { heuresDepuisMarche } from "@/lib/erp/marche";
import { nombreLisible } from "@/lib/erp/fabrication";
import {
  BORNES,
  FORMES,
  TYPES_DE_LIEN,
  fluxDesGammes,
  lirePlace,
  lirePlanDAtelier,
  minutesDeTransport,
  nomAffiche,
  nouvelId,
  planComplet,
  type Cloison,
  type FicheMachine,
  type PlanDAtelier,
  type TypeDeLien,
} from "@/lib/erp/plan-atelier";
import { SCENARIO_DE_REFERENCE, comparer, etatDeLaPlace, jourEtHeure, ouEst, simuler, type Fiabilite, type Scenario, type Simulation } from "@/lib/erp/simulation-atelier";
import type { JetonDeScene, LienDeScene, MachineDeScene, Objet, SceneAtelier, Voyant } from "@/components/erp/gpao/scene-atelier";

/**
 * L'atelier en 3D (17/10/2026) — « une vraie simulation comme un jeu, mais
 * avec des données de la vraie vie » (Matthias).
 *
 *   SIMULER   les dix prochains jours ouvrés défilent : chaque ordre de
 *             fabrication est un bac qui va de machine en machine selon sa
 *             gamme, attend dans les files, part en sous-traitance ; les
 *             machines tournent, tombent en panne au rythme de leur MTBF
 *             réel, s'arrêtent pour l'entretien prévu. « Et si… » essaie des
 *             heures supplémentaires, une machine de plus, des aléas, et
 *             compare au déroulé de référence.
 *   AMÉNAGER  la pièce (dimensions, murs, cloisons), les zones, chaque machine
 *             (place, orientation, forme, nom, marque, modèle, année,
 *             caractéristiques) et les liens entre elles (flux, convoyeur,
 *             chariot, robot, pont roulant) avec leur temps de transport —
 *             qui compte dans la simulation.
 *
 * Le moteur : `lib/erp/simulation-atelier.ts` ; le plan :
 * `lib/erp/plan-atelier.ts` (en base, migration 086).
 */

const TEINTE_RETARD: Record<Retard, string> = {
  "en-retard": "#ef4444",
  "a-risque": "#f59e0b",
  "a-l-heure": "#0ea5e9",
  "sans-date": "#94a3b8",
  termine: "#22c55e",
};

const LIBELLE_RETARD: Record<Retard, string> = {
  "en-retard": "en retard",
  "a-risque": "à risque",
  "a-l-heure": "à l'heure",
  "sans-date": "sans date",
  termine: "terminé",
};

const VITESSES = [
  { libelle: "1 h/s", h: 1 },
  { libelle: "4 h/s", h: 4 },
  { libelle: "1 j/s", h: 24 },
];

const HORIZON_JOURS = 10;

type Maintenir = (texte: string, f: (c: CarnetDeMaintenance, par: string) => CarnetDeMaintenance, statut?: "Production" | "Problem") => void;

function aujourdhuiIci(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function jourLong(jour: string): string {
  const t = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`));
  return t.replace(/^./, (c) => c.toUpperCase());
}

function heureLisible(h: number): string {
  const total = Math.round(h * 60);
  return `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, "0")}`;
}

/** Tourne une cloison d'un quart de tour autour de son milieu. */
function tourner(c: Cloison): Cloison {
  const cx = (c.x1 + c.x2) / 2;
  const cz = (c.z1 + c.z2) / 2;
  return { ...c, x1: cx - (c.z1 - cz), z1: cz + (c.x1 - cx), x2: cx - (c.z2 - cz), z2: cz + (c.x2 - cx) };
}

export function AtelierEn3D() {
  const [donnees, setDonnees] = useState<DonneesAtelier | null>(null);
  const [stocke, setStocke] = useState<{ plan: PlanDAtelier | null; version: number } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const aujourdhui = useMemo(() => aujourdhuiIci(), []);

  useEffect(() => {
    let annule = false;
    Promise.all([chargerAtelier(), chargerPlanAtelier().catch(() => ({ plan: null, version: 0 }))])
      .then(([d, p]) => {
        if (annule) return;
        setDonnees(d);
        setStocke(p);
        setErreur(null);
      })
      .catch((e: unknown) => !annule && setErreur(e instanceof Error ? e.message : "Lecture impossible."));
    return () => {
      annule = true;
    };
  }, [version]);

  const calcul = useMemo(() => (donnees ? calculerAtelier(donnees, aujourdhui) : null), [donnees, aujourdhui]);

  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <PageHeader
        title="L'atelier en 3D"
        description="Votre atelier à l'échelle, ses machines en direct, et dix jours de production simulés avec vos vraies données."
        action={
          <span className="flex flex-wrap gap-2">
            <Link href="/erp/atelier" className={`${CLASSE_LIEN_BOUTON} max-sm:!hidden`}>
              Pilotage
            </Link>
            <Link href="/erp/maintenance" className={CLASSE_LIEN_BOUTON}>
              Maintenance
            </Link>
          </span>
        }
      />
      {erreur ? (
        <Section>
          <EmptyState icon={AlertTriangle} title="Lecture impossible" description={erreur} />
        </Section>
      ) : !donnees || !calcul || !stocke ? (
        <div className="h-[60vh] animate-pulse rounded-2xl border border-line bg-surface" />
      ) : calcul.postes.filter((p) => !p.sousTraite).length === 0 ? (
        <Section>
          <EmptyState
            icon={Box}
            title="Aucune machine à placer"
            description="Décrivez vos machines comme postes de travail : elles apparaîtront ici, en 3D, à leur place dans l'atelier."
            action={
              <Link href="/erp/postes-travail/nouveau" className={CLASSE_LIEN_BOUTON}>
                Nouveau poste
              </Link>
            }
          />
        </Section>
      ) : (
        <Atelier donnees={donnees} calcul={calcul} stocke={stocke} aujourdhui={aujourdhui} onRecharger={() => setVersion((v) => v + 1)} />
      )}
    </div>
  );
}

function Atelier({
  donnees,
  calcul,
  stocke,
  aujourdhui,
  onRecharger,
}: {
  donnees: DonneesAtelier;
  calcul: Calcul;
  stocke: { plan: PlanDAtelier | null; version: number };
  aujourdhui: string;
  onRecharger: () => void;
}) {
  const conteneur = useRef<HTMLDivElement>(null);
  const scene = useRef<SceneAtelier | null>(null);
  const [pret, setPret] = useState(false);
  const [sansWebGl, setSansWebGl] = useState(false);
  const [choisie, setChoisie] = useState<string | null>(null);
  const [mode, setMode] = useState<"simuler" | "amenager">("simuler");
  // `false` : on ne relie rien ; `null` : on attend la machine de départ ; un nom : celle d'arrivée.
  const [relierDepuis, setRelierDepuis] = useState<string | null | false>(false);
  const [message, setMessage] = useState<{ ton: "ok" | "erreur" | "attente"; texte: string } | null>(null);
  const [t, setT] = useState(8);
  const [lecture, setLecture] = useState(false);
  const [vitesse, setVitesse] = useState(1);
  const [scenario, setScenario] = useState<Scenario>(SCENARIO_DE_REFERENCE);
  const [afficherFlux, setAfficherFlux] = useState(true);
  const [peutMaintenir, setPeutMaintenir] = useState(false);

  const machines = useMemo(() => calcul.postes.filter((p) => !p.sousTraite), [calcul.postes]);

  // Le plan de travail : celui enregistré, complété des postes nouveaux.
  const planInitial = useMemo(
    () =>
      planComplet(
        stocke.plan,
        machines.map((p) => {
          const doc = donnees.postes.find((d) => d.name === p.nom);
          return { nom: p.nom, type: String(doc?.workstation_type ?? ""), ancienne: lirePlace(doc?.[CHAMP_PLAN]) };
        }),
      ),
    [stocke.plan, machines, donnees.postes],
  );
  const [plan, setPlan] = useState<PlanDAtelier>(planInitial);
  const [modifie, setModifie] = useState(false);
  const [versionPlan, setVersionPlan] = useState(stocke.version);
  const [planCharge, setPlanCharge] = useState(planInitial);
  if (planCharge !== planInitial) {
    // Un rechargement (après une maintenance, un conflit) : le plan relu remplace la copie, sauf changements en cours.
    setPlanCharge(planInitial);
    if (!modifie) {
      setPlan(planInitial);
      setVersionPlan(stocke.version);
    }
  }

  const changerPlan = useCallback((f: (p: PlanDAtelier) => PlanDAtelier) => {
    setPlan((p) => lirePlanDAtelier(f(p)) ?? p);
    setModifie(true);
  }, []);
  const changerFiche = useCallback(
    (nom: string, f: (m: FicheMachine) => FicheMachine) => changerPlan((p) => ({ ...p, machines: { ...p.machines, [nom]: f(p.machines[nom]) } })),
    [changerPlan],
  );

  useEffect(() => {
    void verifierPermission("Workstation", "write").then(setPeutMaintenir).catch(() => setPeutMaintenir(false));
  }, []);

  // ── Les données de la vraie vie, pour la simulation ─────────────────────
  const carnets = useMemo(() => new Map(donnees.postes.map((d) => [d.name, lireCarnet(d[CHAMP_MAINTENANCE])])), [donnees.postes]);
  const fiabilite = useMemo(() => {
    const m = new Map<string, Fiabilite>();
    const maintenant = new Date();
    for (const p of machines) {
      const i = indicateurs(carnets.get(p.nom) ?? { taches: [], journal: [] }, p.heuresParJour, maintenant);
      m.set(p.nom, { mtbf: i.pannes > 0 ? i.mtbf : null, mttr: i.mttr });
    }
    return m;
  }, [machines, carnets]);
  const enPanne = useMemo(() => new Set([...calcul.etats].filter(([, e]) => e.etat === "en-panne").map(([n]) => n)), [calcul.etats]);

  const lancer = useCallback(
    (s: Scenario): Simulation =>
      simuler({
        ordres: calcul.ordres,
        postes: calcul.parNom,
        aujourdhui,
        horizonJours: HORIZON_JOURS,
        transport: (de, vers) => minutesDeTransport(plan, de, vers),
        maintenances: calcul.indisponibilites,
        enPanne,
        fiabilite,
        scenario: s,
      }),
    [calcul, aujourdhui, plan, enPanne, fiabilite],
  );
  const sim = useMemo(() => lancer(scenario), [lancer, scenario]);
  const essaiEnCours = Object.keys(scenario.heuresSup).length > 0 || Object.keys(scenario.placesEnPlus).length > 0;
  const reference = useMemo(
    () => (essaiEnCours ? lancer({ ...SCENARIO_DE_REFERENCE, aleas: scenario.aleas, graine: scenario.graine }) : null),
    [essaiEnCours, lancer, scenario.aleas, scenario.graine],
  );
  const comparaison = reference ? comparer(reference, sim) : null;

  // ── La scène : créée une fois, chargée à la demande ──────────────────────
  // Ses rappels lisent l'état à jour par ces références : la scène ne se recrée pas.
  const planActuel = useRef(plan);
  const relierActuel = useRef(relierDepuis);
  useEffect(() => {
    planActuel.current = plan;
    relierActuel.current = relierDepuis;
  }, [plan, relierDepuis]);

  const choisirDansLaScene = useCallback(
    (nom: string | null) => {
      const r = relierActuel.current;
      if (r !== false && nom) {
        if (r === null) {
          setRelierDepuis(nom);
          setChoisie(nom);
          return;
        }
        if (r !== nom) {
          changerPlan((p) => ({ ...p, liens: [...p.liens, { id: nouvelId(), de: r, vers: nom, type: "flux", minutes: 5 }] }));
          setMessage({ ton: "ok", texte: `Lien ajouté : ${nomAffiche(planActuel.current, r)} → ${nomAffiche(planActuel.current, nom)}. Réglez son type et son temps dans le panneau.` });
          setRelierDepuis(false);
          setChoisie(nom);
          return;
        }
      }
      setChoisie(nom);
    },
    [changerPlan],
  );
  const deplacerDansLaScene = useCallback(
    (objet: Objet, id: string, x: number, z: number) => {
      if (objet === "machine") changerFiche(id, (m) => ({ ...m, x, z }));
      else if (objet === "zone") changerPlan((p) => ({ ...p, zones: { ...p.zones, [id]: { x, z } } }));
      else
        changerPlan((p) => ({
          ...p,
          cloisons: p.cloisons.map((c) => {
            if (c.id !== id) return c;
            const dx = x - (c.x1 + c.x2) / 2;
            const dz = z - (c.z1 + c.z2) / 2;
            return { ...c, x1: c.x1 + dx, x2: c.x2 + dx, z1: c.z1 + dz, z2: c.z2 + dz };
          }),
        }));
    },
    [changerFiche, changerPlan],
  );
  const rappels = useRef({ choisirDansLaScene, deplacerDansLaScene });
  useEffect(() => {
    rappels.current = { choisirDansLaScene, deplacerDansLaScene };
  }, [choisirDansLaScene, deplacerDansLaScene]);

  useEffect(() => {
    let detruite = false;
    let instance: SceneAtelier | null = null;
    void import("@/components/erp/gpao/scene-atelier").then(({ SceneAtelier: Scene }) => {
      if (detruite || !conteneur.current) return;
      try {
        const sombre = document.documentElement.classList.contains("dark") || window.matchMedia("(prefers-color-scheme: dark)").matches;
        instance = new Scene(
          conteneur.current,
          {
            onChoisir: (n) => rappels.current.choisirDansLaScene(n),
            onDeplacer: (o, id, x, z) => rappels.current.deplacerDansLaScene(o, id, x, z),
          },
          sombre,
        );
        scene.current = instance;
        setPret(true);
      } catch {
        setSansWebGl(true);
      }
    });
    return () => {
      detruite = true;
      instance?.detruire();
      scene.current = null;
    };
  }, []);

  const premiere = useRef(true);
  useEffect(() => {
    if (!pret) return;
    scene.current?.definirPiece(plan, premiere.current);
    premiere.current = false;
  }, [pret, plan]);
  useEffect(() => {
    scene.current?.definirAmenagement(mode === "amenager" && relierDepuis === false);
  }, [mode, relierDepuis, pret]);
  useEffect(() => {
    scene.current?.choisir(choisie);
  }, [choisie, pret]);
  useEffect(() => {
    scene.current?.definirVitesse(lecture ? vitesse : 1);
  }, [lecture, vitesse, pret]);

  // ── L'instant simulé ─────────────────────────────────────────────────────
  const instantane = useMemo(() => {
    const positions = [...sim.resultats.keys()].map((ordre) => ({ ordre, ou: ouEst(sim.parOrdre.get(ordre) ?? [], t, sim.resultats.get(ordre)?.fin ?? null) }));
    const files = new Map<string, string[]>();
    for (const p of positions) if (p.ou.etat === "en-attente") files.set(p.ou.poste, [...(files.get(p.ou.poste) ?? []), p.ordre]);
    const etats = new Map(machines.map((p) => [p.nom, etatDeLaPlace(sim, p.nom, t)]));
    return { positions, files, etats };
  }, [sim, t, machines]);

  const lundi = lundiDe(jourEtHeure(sim.jours, t).jour || aujourdhui);

  useEffect(() => {
    if (!pret || !scene.current) return;
    const s = scene.current;
    s.definirMachines(
      machines.map((p): MachineDeScene => {
        const f = plan.machines[p.nom];
        const e = instantane.etats.get(p.nom);
        const file = instantane.files.get(p.nom) ?? [];
        const voyant: Voyant =
          e?.etat === "panne" ? "panne" : e?.etat === "maintenance" ? "maintenance" : e?.etat === "production" ? "production" : e?.etat === "reglage" ? "reglage" : file.length > 0 ? "attente" : "arret";
        const semaine = calcul.charge.find((c) => c.poste === p.nom)?.semaines.find((x) => x.lundi === lundi);
        return {
          nom: p.nom,
          libelle: f.libelle || p.nom,
          forme: f.forme,
          x: f.x,
          z: f.z,
          rot: f.rot,
          voyant,
          charge: semaine ? niveauDeCharge(semaine.taux) : "libre",
          detail:
            voyant === "panne"
              ? "en panne"
              : voyant === "maintenance"
                ? (e?.motif ?? "maintenance")
                : e?.ordre
                  ? `${voyant === "reglage" ? "Réglage" : "Production"} · ${e.ordre}${file.length ? ` · ${file.length} en file` : ""}`
                  : file.length
                    ? `${file.length} en file`
                    : "libre",
          entretienDu: (calcul.etats.get(p.nom)?.aEntretenir ?? 0) > 0,
        };
      }),
    );

    const liens: LienDeScene[] = plan.liens.map((l) => {
      const type = TYPES_DE_LIEN.find((x) => x.id === l.type)!;
      return { id: l.id, de: l.de, vers: l.vers, couleur: type.couleur, epaisseur: 0.07, deduit: false, libelle: `${type.libelle} · ${l.minutes} min` };
    });
    if (afficherFlux) {
      const flux = fluxDesGammes(calcul.ordres);
      const max = Math.max(1, ...flux.map((f) => f.ordres));
      for (const f of flux) {
        if (plan.liens.some((l) => (l.de === f.de && l.vers === f.vers) || (l.de === f.vers && l.vers === f.de))) continue;
        liens.push({ id: `${f.de}>${f.vers}`, de: f.de, vers: f.vers, couleur: "#64748b", epaisseur: 0.03 + (0.1 * f.ordres) / max, deduit: true, libelle: "" });
      }
    }
    s.definirLiens(liens);

    const rangs = new Map<string, number>();
    const rang = (cle: string) => {
      const r = rangs.get(cle) ?? 0;
      rangs.set(cle, r + 1);
      return r;
    };
    const jetons: JetonDeScene[] = [];
    for (const { ordre, ou } of instantane.positions) {
      const couleur = TEINTE_RETARD[sim.resultats.get(ordre)?.retard ?? "a-l-heure"];
      const court = ordre.replace(/^.*?-0*/, "");
      let point: { x: number; z: number } | null = null;
      let y = 0;
      let libelle = "";
      if (ou.etat === "sur-machine") {
        point = s.emplacement(ou.poste, "travail", ou.place);
        libelle = court;
      } else if (ou.etat === "en-attente") {
        const r = rang(`f${ou.poste}`);
        point = s.emplacement(ou.poste, "file", r % 4);
        y = Math.floor(r / 4) * 0.32;
        libelle = court;
      } else if (ou.etat === "en-transport") {
        const a = s.emplacement(ou.depuis, "travail", 0);
        const b = s.emplacement(ou.vers, "file", 0);
        if (a && b) point = { x: a.x + (b.x - a.x) * ou.avancement, z: a.z + (b.z - a.z) * ou.avancement };
        y = 0.3;
        libelle = court;
      } else {
        // Dans les zones, les bacs s'empilent : leurs numéros se couvriraient.
        const z = s.zone(ou.etat === "a-venir" ? "stock" : ou.etat === "fini" ? "expedition" : "sousTraitance");
        const r = rang(ou.etat);
        point = { x: z.x - 0.7 + (r % 3) * 0.6, z: z.z - 0.5 + (Math.floor(r / 3) % 3) * 0.5 };
        y = Math.floor(r / 9) * 0.32;
      }
      if (point) jetons.push({ ordre, libelle, couleur, x: point.x, z: point.z, y });
    }
    s.definirJetons(jetons);
  }, [pret, machines, plan, calcul, instantane, sim, lundi, afficherFlux]);

  // ── L'horloge : elle avance, en sautant les nuits et les week-ends ───────
  useEffect(() => {
    if (!lecture) return;
    const pas = 0.1;
    const fin = sim.jours.length * 24 - 4;
    const minuterie = window.setInterval(() => {
      setT((avant) => {
        let suivant = avant + vitesse * pas;
        if (suivant % 24 > 20) suivant = Math.floor(suivant / 24) * 24 + 24 + 8;
        if (suivant >= fin) {
          setLecture(false);
          return fin;
        }
        return suivant;
      });
    }, pas * 1000);
    return () => window.clearInterval(minuterie);
  }, [lecture, vitesse, sim.jours.length]);

  const { jour, heure } = jourEtHeure(sim.jours, t);
  const occupees = [...instantane.etats.values()].filter((e) => e.etat === "production" || e.etat === "reglage").length;
  const enFile = [...instantane.files.values()].reduce((s, f) => s + f.length, 0);
  const finis = instantane.positions.filter((p) => p.ou.etat === "fini").length;
  const retardsPrevus = [...sim.resultats.values()].filter((r) => r.retard === "en-retard").length;
  const pannesJusquIci = sim.arrets.filter((a) => a.type === "panne" && a.debut <= t).length;
  const fil = sim.journal.filter((j) => j.t <= t).slice(-5).reverse();

  const enregistrer = async () => {
    setMessage({ ton: "attente", texte: "Enregistrement du plan…" });
    try {
      const r = await enregistrerPlanAtelier(plan, versionPlan);
      if ("conflit" in r) {
        setMessage({ ton: "erreur", texte: "Quelqu'un a enregistré le plan entre-temps : il a été rechargé, refaites vos changements." });
        setModifie(false);
        onRecharger();
        return;
      }
      setVersionPlan(r.version);
      setModifie(false);
      setMessage({ ton: "ok", texte: "Plan enregistré." });
    } catch (e) {
      setMessage({ ton: "erreur", texte: e instanceof Error ? e.message : "Enregistrement refusé." });
    }
  };

  const maintenir = (nom: string): Maintenir => (texte, f, statut) => {
    setMessage({ ton: "attente", texte: "Enregistrement…" });
    void (async () => {
      try {
        const par = await utilisateurConnecte().catch(() => "");
        await changerCarnet(nom, (c) => f(c, par), statut);
        setMessage({ ton: "ok", texte });
        onRecharger();
      } catch (e) {
        setMessage({ ton: "erreur", texte: e instanceof Error ? e.message : "Enregistrement refusé." });
      }
    })();
  };

  if (sansWebGl) {
    return (
      <Section>
        <EmptyState
          icon={Box}
          title="La 3D n'est pas disponible sur cet appareil"
          description="Votre navigateur n'a pas pu ouvrir l'affichage 3D (WebGL). Le pilotage de l'atelier montre les mêmes informations en planning."
          action={
            <Link href="/erp/atelier" className={CLASSE_LIEN_BOUTON}>
              Ouvrir le pilotage
            </Link>
          }
        />
      </Section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Le mode, et l'horloge de la partie */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3">
        <span className="flex rounded-xl border border-line p-0.5">
          {(
            [
              ["simuler", "Simuler", Play],
              ["amenager", "Aménager", Move],
            ] as const
          ).map(([cle, libelle, Icone]) => (
            <button
              key={cle}
              type="button"
              onClick={() => {
                setMode(cle);
                setRelierDepuis(false);
                if (cle === "amenager") setLecture(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium ${mode === cle ? "bg-ink text-surface" : "text-ink-muted hover:text-ink"}`}
            >
              <Icone className="size-3.5" /> {libelle}
            </button>
          ))}
        </span>
        {mode === "simuler" ? (
          <>
            <Button variant={lecture ? "secondary" : "primary"} icon={lecture ? Pause : Play} onClick={() => setLecture((v) => !v)}>
              {lecture ? "Pause" : "Lancer"}
            </Button>
            <button
              type="button"
              onClick={() => {
                setLecture(false);
                setT(8);
              }}
              className="rounded-xl p-2 text-ink-muted hover:bg-surface-hover hover:text-ink"
              aria-label="Revenir au début"
              title="Revenir au début"
            >
              <SkipBack className="size-4" />
            </button>
            <span className="flex items-center gap-1 rounded-xl border border-line p-0.5">
              <FastForward className="ml-1.5 size-3.5 text-ink-faint" />
              {VITESSES.map((v) => (
                <button
                  key={v.h}
                  type="button"
                  onClick={() => setVitesse(v.h)}
                  className={`rounded-lg px-2 py-1 text-[12px] font-medium ${vitesse === v.h ? "bg-ink text-surface" : "text-ink-muted hover:text-ink"}`}
                >
                  {v.libelle}
                </button>
              ))}
            </span>
            <span className="min-w-[200px] flex-1">
              <span className="block text-[13px] font-semibold text-ink">
                {jour ? jourLong(jour) : "—"} · {heureLisible(heure)}
              </span>
              <input
                type="range"
                min={8}
                max={Math.max(9, sim.jours.length * 24 - 4)}
                step={0.25}
                value={t}
                onChange={(e) => {
                  setLecture(false);
                  setT(Number(e.target.value));
                }}
                className="w-full accent-[var(--color-accent,#e11d48)]"
                aria-label="Instant simulé"
              />
            </span>
          </>
        ) : (
          <span className="flex flex-1 flex-wrap items-center gap-2 text-[12px] text-ink-muted">
            {relierDepuis === false ? (
              <>
                Glissez machines, cloisons et zones ; touchez une machine pour sa fiche.
                <Button icon={Link2} onClick={() => setRelierDepuis(null)}>
                  Relier deux machines
                </Button>
              </>
            ) : (
              <span className="flex items-center gap-2 rounded-lg bg-accent/10 px-2 py-1 font-medium text-accent">
                <Link2 className="size-3.5" />
                {relierDepuis === null ? "Touchez la machine de départ…" : `De ${nomAffiche(plan, relierDepuis)} : touchez la machine d'arrivée…`}
                <button type="button" onClick={() => setRelierDepuis(false)} className="rounded p-0.5 hover:bg-accent/10" aria-label="Annuler">
                  <X className="size-3.5" />
                </button>
              </span>
            )}
          </span>
        )}
        {modifie ? (
          <Button variant={mode === "amenager" ? "primary" : "secondary"} icon={Save} onClick={() => void enregistrer()} disabled={message?.ton === "attente"}>
            Enregistrer le plan
          </Button>
        ) : null}
      </div>

      {mode === "simuler" ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {(
            [
              ["Machines occupées", `${occupees}/${machines.length}`, "neutre"],
              ["Ordres en file", String(enFile), enFile > 3 ? "alerte" : "neutre"],
              ["Ordres finis", String(finis), "neutre"],
              ["Pannes", String(pannesJusquIci), pannesJusquIci > 0 ? "alerte" : "neutre"],
              ["Retards à la fin", String(retardsPrevus), retardsPrevus > 0 ? "danger" : "ok"],
            ] as const
          ).map(([l, v, ton]) => (
            <div key={l} className="rounded-xl border border-line bg-surface px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">{l}</p>
              <p
                className={`text-lg font-semibold tabular-nums ${ton === "danger" ? "text-[var(--color-danger)]" : ton === "alerte" ? "text-[var(--color-warn)]" : ton === "ok" ? "text-[var(--color-ok)]" : "text-ink"}`}
              >
                {v}
              </p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-2xl border border-line">
            <div ref={conteneur} className="relative h-[52vh] min-h-[340px] w-full sm:h-[62vh]" />
            <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5 text-[11px]">
              {(
                [
                  ["#22c55e", "Production"],
                  ["#38bdf8", "Réglage"],
                  ["#f59e0b", "Attente"],
                  ["#ef4444", "Panne"],
                  ["#8b5cf6", "Maintenance"],
                ] as const
              ).map(([c, l]) => (
                <span key={l} className="inline-flex items-center gap-1 rounded-full bg-surface/85 px-2 py-0.5 text-ink-muted backdrop-blur-sm">
                  <span className="size-2 rounded-full" style={{ background: c }} /> {l}
                </span>
              ))}
            </div>
            <label className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-lg bg-surface/90 px-2 py-1 text-[11px] text-ink-muted backdrop-blur-sm">
              <input type="checkbox" checked={afficherFlux} onChange={(e) => setAfficherFlux(e.target.checked)} />
              Flux des gammes
            </label>
            {message ? (
              <p
                role="status"
                className={`absolute bottom-3 left-3 max-w-[65%] rounded-lg px-3 py-1.5 text-[12px] ${message.ton === "erreur" ? "bg-[var(--color-danger-soft)] text-[var(--color-danger)]" : "bg-surface/90 text-ink"}`}
              >
                {message.texte}
              </p>
            ) : null}
          </div>
          {mode === "simuler" ? <FilDeLaPartie fil={fil} jours={sim.jours} /> : null}
        </div>

        <div className="space-y-4">
          {choisie && plan.machines[choisie] ? (
            <PanneauMachine
              key={choisie}
              nom={choisie}
              plan={plan}
              mode={mode}
              calcul={calcul}
              donnees={donnees}
              sim={sim}
              t={t}
              lundi={lundi}
              aujourdhui={aujourdhui}
              file={instantane.files.get(choisie) ?? []}
              peutMaintenir={peutMaintenir}
              onFermer={() => setChoisie(null)}
              onFiche={(f) => changerFiche(choisie, f)}
              onLiens={(f) => changerPlan((p) => ({ ...p, liens: f(p.liens) }))}
              onMaintenir={maintenir(choisie)}
            />
          ) : mode === "amenager" ? (
            <PanneauPiece plan={plan} onPlan={changerPlan} />
          ) : (
            <PanneauScenario
              scenario={scenario}
              onScenario={setScenario}
              machines={machines.map((p) => ({ nom: p.nom, libelle: nomAffiche(plan, p.nom) }))}
              fiabilite={fiabilite}
              comparaison={comparaison}
              sim={sim}
            />
          )}
        </div>
      </div>
      <p className="text-[12px] text-ink-faint">
        {`Simulation de ${HORIZON_JOURS} jours ouvrés avec vos ordres, vos gammes, les horaires de vos machines, l'entretien prévu et les temps de transport de vos liens. Les pannes aléatoires suivent le MTBF et le MTTR relevés dans chaque carnet sur 30 jours. Elle ne tient compte ni des opérateurs, ni des ruptures de matière, ni des rebuts.`}
      </p>
    </div>
  );
}

// ── Le fil de la partie ──────────────────────────────────────────────────────

function FilDeLaPartie({ fil, jours }: { fil: Simulation["journal"]; jours: string[] }) {
  if (fil.length === 0) {
    return <p className="rounded-xl border border-line bg-surface px-3 py-2 text-[12px] text-ink-faint">Lancez la simulation : les événements s&apos;afficheront ici.</p>;
  }
  return (
    <ul className="space-y-1 rounded-xl border border-line bg-surface px-3 py-2">
      {fil.map((e, i) => {
        const { jour, heure } = jourEtHeure(jours, e.t);
        return (
          <li key={`${e.t}${i}`} className="flex gap-2 text-[12px]">
            <span className="shrink-0 tabular-nums text-ink-faint">
              {jour.slice(8, 10)}/{jour.slice(5, 7)} {heureLisible(heure)}
            </span>
            <span className={e.ton === "alerte" ? "text-[var(--color-warn)]" : e.ton === "succes" ? "text-[var(--color-ok)]" : "text-ink"}>{e.texte}</span>
          </li>
        );
      })}
    </ul>
  );
}

// ── Le scénario « Et si » ─────────────────────────────────────────────────────

function PanneauScenario({
  scenario,
  onScenario,
  machines,
  fiabilite,
  comparaison,
  sim,
}: {
  scenario: Scenario;
  onScenario: (s: Scenario) => void;
  machines: { nom: string; libelle: string }[];
  fiabilite: Map<string, Fiabilite>;
  comparaison: ReturnType<typeof comparer> | null;
  sim: Simulation;
}) {
  const [machine, setMachine] = useState(machines[0]?.nom ?? "");
  const nomDe = (n: string) => machines.find((m) => m.nom === n)?.libelle ?? n;
  const fragiles = [...fiabilite.entries()].filter(([, f]) => f.mtbf !== null);
  const goulot = [...sim.utilisation.entries()].map(([nom, u]) => ({ nom, taux: u.ouvertes > 0 ? u.travaillees / u.ouvertes : 0 })).sort((a, b) => b.taux - a.taux)[0];
  const sans = <T,>(o: Record<string, T>, cle: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== cle));
  const essais = [
    ...Object.entries(scenario.heuresSup).map(([n, h]) => ({ cle: `h${n}`, texte: `+${h} h/jour sur ${nomDe(n)}`, retirer: () => onScenario({ ...scenario, heuresSup: sans(scenario.heuresSup, n) }) })),
    ...Object.entries(scenario.placesEnPlus).map(([n, k]) => ({
      cle: `p${n}`,
      texte: `${k} machine${k > 1 ? "s" : ""} de plus comme ${nomDe(n)}`,
      retirer: () => onScenario({ ...scenario, placesEnPlus: sans(scenario.placesEnPlus, n) }),
    })),
  ];
  return (
    <Section title="Et si…" description="Essayez un changement : la simulation se rejoue et se compare au déroulé de référence.">
      <div className="space-y-4 text-[13px]">
        {goulot ? (
          <p className="flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2">
            <Activity className="mt-0.5 size-4 shrink-0 text-accent" />
            <span>
              Machine la plus occupée : <strong>{nomDe(goulot.nom)}</strong>, <strong>{Math.round(goulot.taux * 100)} %</strong> de ses heures ouvertes sur la période.
            </span>
          </p>
        ) : null}

        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={scenario.aleas} onChange={(e) => onScenario({ ...scenario, aleas: e.target.checked })} />
          <span>
            <span className="font-medium text-ink">Pannes aléatoires</span>
            <span className="block text-[12px] text-ink-muted">
              {fragiles.length > 0
                ? `Au rythme réel de ${fragiles.length} machine${fragiles.length > 1 ? "s" : ""} qui ont eu des pannes ces 30 jours (MTBF et MTTR du carnet).`
                : "Aucune panne relevée dans les carnets ces 30 jours : rien ne tombera en panne."}
            </span>
          </span>
        </label>
        {scenario.aleas ? (
          <Button icon={Dices} onClick={() => onScenario({ ...scenario, graine: Math.floor(Math.random() * 1e9) })}>
            Rejouer d&apos;autres aléas
          </Button>
        ) : null}

        <div className="space-y-2">
          <select value={machine} onChange={(e) => setMachine(e.target.value)} className={inputClasses(false)} aria-label="Machine">
            {machines.map((m) => (
              <option key={m.nom} value={m.nom}>
                {m.libelle}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <Button icon={Plus} onClick={() => onScenario({ ...scenario, heuresSup: { ...scenario.heuresSup, [machine]: Math.min(8, (scenario.heuresSup[machine] ?? 0) + 1) } })}>
              1 h de plus par jour
            </Button>
            <Button icon={Plus} onClick={() => onScenario({ ...scenario, placesEnPlus: { ...scenario.placesEnPlus, [machine]: Math.min(3, (scenario.placesEnPlus[machine] ?? 0) + 1) } })}>
              Une machine de plus
            </Button>
          </div>
        </div>

        {essais.length > 0 ? (
          <ul className="space-y-1">
            {essais.map((e) => (
              <li key={e.cle} className="flex items-center justify-between gap-2 rounded-lg bg-accent/5 px-2 py-1 text-[12px]">
                <span className="text-ink">{e.texte}</span>
                <button type="button" onClick={e.retirer} className="rounded p-0.5 text-ink-muted hover:text-ink" aria-label="Retirer">
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {comparaison ? (
          <div className="rounded-xl border border-accent/30 bg-accent/5 p-3">
            <p className="font-semibold text-ink">Résultat de l&apos;essai</p>
            <p className="mt-1 text-ink-muted">
              Retards à la fin : <strong className="text-ink">{comparaison.retardsAvant}</strong> →{" "}
              <strong
                className={
                  comparaison.retardsApres < comparaison.retardsAvant
                    ? "text-[var(--color-ok)]"
                    : comparaison.retardsApres > comparaison.retardsAvant
                      ? "text-[var(--color-danger)]"
                      : "text-ink"
                }
              >
                {comparaison.retardsApres}
              </strong>
              {" · "}ordres finis : {comparaison.finisAvant} → {comparaison.finisApres}
            </p>
            {comparaison.changes.length > 0 ? (
              <ul className="mt-1.5 space-y-0.5 text-[12px]">
                {comparaison.changes.slice(0, 6).map((c) => (
                  <li key={c.ordre}>
                    {c.ordre} : {LIBELLE_RETARD[c.avant]} → <strong>{LIBELLE_RETARD[c.apres]}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[12px] text-ink-faint">Aucun ordre ne change d&apos;état : ce changement ne sert pas sur ces dix jours.</p>
            )}
          </div>
        ) : null}
      </div>
    </Section>
  );
}

// ── La pièce, en aménagement ─────────────────────────────────────────────────

function Nombre({ libelle, valeur, onChange, min, max, pas = 0.5 }: { libelle: string; valeur: number; onChange: (v: number) => void; min: number; max: number; pas?: number }) {
  return (
    <label className="block text-[12px] text-ink-muted">
      {libelle}
      <input
        type="number"
        min={min}
        max={max}
        step={pas}
        value={valeur}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && e.target.value !== "") onChange(Math.min(max, Math.max(min, v)));
        }}
        className={`${inputClasses(false)} mt-1 tabular-nums`}
      />
    </label>
  );
}

function PanneauPiece({ plan, onPlan }: { plan: PlanDAtelier; onPlan: (f: (p: PlanDAtelier) => PlanDAtelier) => void }) {
  return (
    <Section title="La pièce" description="Ses dimensions, ses murs et ses cloisons. Les zones et les machines se glissent dans la vue.">
      <div className="space-y-4 text-[13px]">
        <div className="grid grid-cols-3 gap-2">
          <Nombre libelle="Largeur (m)" valeur={plan.largeur} min={BORNES.largeur[0]} max={BORNES.largeur[1]} onChange={(v) => onPlan((p) => ({ ...p, largeur: v }))} />
          <Nombre libelle="Profondeur (m)" valeur={plan.profondeur} min={BORNES.profondeur[0]} max={BORNES.profondeur[1]} onChange={(v) => onPlan((p) => ({ ...p, profondeur: v }))} />
          <Nombre libelle="Murs (m)" valeur={plan.hauteurMurs} min={BORNES.hauteurMurs[0]} max={BORNES.hauteurMurs[1]} onChange={(v) => onPlan((p) => ({ ...p, hauteurMurs: v }))} />
        </div>
        <div>
          <p className="mb-1.5 text-[12px] text-ink-muted">Murs affichés</p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["nord", "Fond"],
                ["ouest", "Gauche"],
                ["est", "Droite"],
                ["sud", "Devant"],
              ] as const
            ).map(([cle, libelle]) => (
              <button
                key={cle}
                type="button"
                onClick={() => onPlan((p) => ({ ...p, murs: { ...p.murs, [cle]: !p.murs[cle] } }))}
                className={`rounded-lg border px-2.5 py-1 text-[12px] ${plan.murs[cle] ? "border-accent bg-accent text-white" : "border-line text-ink-muted hover:bg-surface-2"}`}
              >
                {libelle}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[12px] text-ink-muted">Cloisons ({plan.cloisons.length})</p>
            <Button
              icon={Plus}
              onClick={() =>
                onPlan((p) => ({ ...p, cloisons: [...p.cloisons, { id: nouvelId(), x1: p.largeur / 2 - 2, z1: p.profondeur / 2, x2: p.largeur / 2 + 2, z2: p.profondeur / 2 }] }))
              }
            >
              Cloison
            </Button>
          </div>
          <ul className="space-y-1.5">
            {plan.cloisons.map((c, i) => {
              const longueur = Math.round(Math.hypot(c.x2 - c.x1, c.z2 - c.z1) * 10) / 10;
              const changer = (f: (x: Cloison) => Cloison) => onPlan((p) => ({ ...p, cloisons: p.cloisons.map((y) => (y.id === c.id ? f(y) : y)) }));
              return (
                <li key={c.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2 py-1.5 text-[12px]">
                  <span className="text-ink">Cloison {i + 1}</span>
                  <input
                    type="number"
                    min={0.5}
                    max={200}
                    step={0.5}
                    value={longueur}
                    aria-label="Longueur en mètres"
                    onChange={(e) => {
                      const l = Math.max(0.5, Number(e.target.value) || longueur);
                      changer((y) => {
                        const cx = (y.x1 + y.x2) / 2;
                        const cz = (y.z1 + y.z2) / 2;
                        const a = Math.atan2(y.z2 - y.z1, y.x2 - y.x1);
                        return { ...y, x1: cx - (Math.cos(a) * l) / 2, x2: cx + (Math.cos(a) * l) / 2, z1: cz - (Math.sin(a) * l) / 2, z2: cz + (Math.sin(a) * l) / 2 };
                      });
                    }}
                    className={`${inputClasses(false)} !w-20 !py-1 text-right`}
                  />
                  m
                  <button type="button" title="Tourner d'un quart" aria-label="Tourner" onClick={() => changer(tourner)} className="ml-auto rounded p-1 text-ink-muted hover:bg-surface hover:text-ink">
                    <RotateCw className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Retirer la cloison"
                    onClick={() => onPlan((p) => ({ ...p, cloisons: p.cloisons.filter((y) => y.id !== c.id) }))}
                    className="rounded p-1 text-ink-muted hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <ListeDesLiens plan={plan} onLiens={(f) => onPlan((p) => ({ ...p, liens: f(p.liens) }))} />
      </div>
    </Section>
  );
}

function ListeDesLiens({ plan, onLiens, poste }: { plan: PlanDAtelier; onLiens: (f: (l: PlanDAtelier["liens"]) => PlanDAtelier["liens"]) => void; poste?: string }) {
  const liens = plan.liens.filter((l) => !poste || l.de === poste || l.vers === poste);
  return (
    <div>
      <p className="mb-1.5 text-[12px] text-ink-muted">Liens ({liens.length}) — leur temps de transport compte dans la simulation</p>
      {liens.length === 0 ? (
        <p className="text-[12px] text-ink-faint">Aucun. En mode Aménager, « Relier deux machines », puis touchez-les l&apos;une après l&apos;autre.</p>
      ) : (
        <ul className="space-y-1.5">
          {liens.map((l) => (
            <li key={l.id} className="space-y-1 rounded-lg bg-surface-2 px-2 py-1.5 text-[12px]">
              <span className="block truncate font-medium text-ink">
                {nomAffiche(plan, l.de)} → {nomAffiche(plan, l.vers)}
              </span>
              <span className="flex items-center gap-1.5">
                <select
                  value={l.type}
                  onChange={(e) => onLiens((ls) => ls.map((x) => (x.id === l.id ? { ...x, type: e.target.value as TypeDeLien } : x)))}
                  className={`${inputClasses(false)} !w-auto !py-1`}
                  aria-label="Type de lien"
                >
                  {TYPES_DE_LIEN.map((ty) => (
                    <option key={ty.id} value={ty.id}>
                      {ty.libelle}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  max={BORNES.minutes[1]}
                  value={l.minutes}
                  aria-label="Minutes de transport"
                  onChange={(e) => onLiens((ls) => ls.map((x) => (x.id === l.id ? { ...x, minutes: Math.max(0, Number(e.target.value) || 0) } : x)))}
                  className={`${inputClasses(false)} !w-16 !py-1 text-right`}
                />
                min
                <button type="button" aria-label="Retirer le lien" onClick={() => onLiens((ls) => ls.filter((x) => x.id !== l.id))} className="ml-auto rounded p-1 text-ink-muted hover:text-[var(--color-danger)]">
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Une machine ──────────────────────────────────────────────────────────────

function PanneauMachine({
  nom,
  plan,
  mode,
  calcul,
  donnees,
  sim,
  t,
  lundi,
  aujourdhui,
  file,
  peutMaintenir,
  onFermer,
  onFiche,
  onLiens,
  onMaintenir,
}: {
  nom: string;
  plan: PlanDAtelier;
  mode: "simuler" | "amenager";
  calcul: Calcul;
  donnees: DonneesAtelier;
  sim: Simulation;
  t: number;
  lundi: string;
  aujourdhui: string;
  file: string[];
  peutMaintenir: boolean;
  onFermer: () => void;
  onFiche: (f: (m: FicheMachine) => FicheMachine) => void;
  onLiens: (f: (l: PlanDAtelier["liens"]) => PlanDAtelier["liens"]) => void;
  onMaintenir: Maintenir;
}) {
  const fiche = plan.machines[nom];
  const [carac, setCarac] = useState("");
  const [cause, setCause] = useState<string>(CAUSES_DE_PANNE[0]);
  const etat = calcul.etats.get(nom);
  const doc = donnees.postes.find((d) => d.name === nom);
  const carnet = lireCarnet(doc?.[CHAMP_MAINTENANCE]);
  const ech = echeances(carnet.taches, new Map(carnet.taches.map((x) => [x.id, heuresDepuisMarche(donnees.marche, nom, x.derniereFois)])), aujourdhui);
  const ind = indicateurs(carnet, calcul.parNom.get(nom)?.heuresParJour ?? 7, new Date());
  const u = sim.utilisation.get(nom);
  const ici = etatDeLaPlace(sim, nom, t);
  const charge = calcul.charge.find((c) => c.poste === nom);
  const designations = new Map(calcul.ordres.map((o) => [o.nom, o.designation]));
  const enPanne = etat?.etat === "en-panne";
  const identite = [fiche.marque, fiche.modele, fiche.annee].filter(Boolean).join(" · ");

  return (
    <Section
      title={fiche.libelle || nom}
      description={[fiche.libelle ? `Poste ${nom}` : "", identite].filter(Boolean).join(" — ") || undefined}
      action={
        <button type="button" onClick={onFermer} aria-label="Fermer" className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-hover">
          <X className="size-4" />
        </button>
      }
    >
      <div className="space-y-4 text-[13px]">
        {mode === "amenager" ? (
          <div className="space-y-3">
            <label className="block text-[12px] text-ink-muted">
              Nom affiché
              <input value={fiche.libelle} placeholder={nom} maxLength={60} onChange={(e) => onFiche((m) => ({ ...m, libelle: e.target.value }))} className={`${inputClasses(false)} mt-1`} />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block text-[12px] text-ink-muted">
                Marque
                <input value={fiche.marque} maxLength={40} onChange={(e) => onFiche((m) => ({ ...m, marque: e.target.value }))} className={`${inputClasses(false)} mt-1`} />
              </label>
              <label className="block text-[12px] text-ink-muted">
                Modèle
                <input value={fiche.modele} maxLength={40} onChange={(e) => onFiche((m) => ({ ...m, modele: e.target.value }))} className={`${inputClasses(false)} mt-1`} />
              </label>
              <label className="block text-[12px] text-ink-muted">
                Année
                <input inputMode="numeric" value={fiche.annee ?? ""} onChange={(e) => onFiche((m) => ({ ...m, annee: Number(e.target.value) || null }))} className={`${inputClasses(false)} mt-1`} />
              </label>
            </div>
            <div>
              <p className="mb-1.5 text-[12px] text-ink-muted">Forme</p>
              <div className="flex flex-wrap gap-1.5">
                {FORMES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onFiche((m) => ({ ...m, forme: f.id }))}
                    className={`rounded-lg border px-2 py-1 text-[11px] ${fiche.forme === f.id ? "border-accent bg-accent text-white" : "border-line text-ink-muted hover:bg-surface-2"}`}
                  >
                    {f.libelle}
                  </button>
                ))}
              </div>
            </div>
            <Button icon={RotateCw} onClick={() => onFiche((m) => ({ ...m, rot: (m.rot + 90) % 360 }))}>
              Tourner d&apos;un quart
            </Button>
          </div>
        ) : (
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">À l&apos;instant simulé</p>
            <p className="text-ink">
              {ici.etat === "production" || ici.etat === "reglage" ? (
                <>
                  {ici.etat === "reglage" ? "Réglage" : "Production"} :{" "}
                  <Link href={`/erp/ordres-fabrication/${encodeURIComponent(ici.ordre ?? "")}`} className="font-medium hover:text-accent">
                    {ici.ordre}
                  </Link>{" "}
                  <span className="text-ink-muted">{designations.get(ici.ordre ?? "")}</span>
                </>
              ) : ici.etat === "panne" ? (
                <span className="text-[var(--color-danger)]">En panne — {ici.motif}</span>
              ) : ici.etat === "maintenance" ? (
                <span className="text-violet-600 dark:text-violet-400">{ici.motif}</span>
              ) : (
                <span className="text-ink-muted">Rien sur la machine.</span>
              )}
            </p>
            {file.length > 0 ? <p className="mt-1 text-[12px] text-[var(--color-warn)]">En file : {file.join(", ")}</p> : null}
            {u ? (
              <p className="mt-1 text-[12px] text-ink-muted">
                Occupée {u.ouvertes > 0 ? Math.round((u.travaillees / u.ouvertes) * 100) : 0} % de ses heures sur les dix jours simulés
                {u.enPanne > 0 ? ` · ${nombreLisible(Math.round(u.enPanne * 10) / 10)} h en panne` : ""}.
              </p>
            ) : null}
          </div>
        )}

        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Caractéristiques</p>
          <div className="flex flex-wrap gap-1.5">
            {fiche.caracteristiques.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[12px] text-ink">
                {c}
                {mode === "amenager" ? (
                  <button
                    type="button"
                    aria-label={`Retirer ${c}`}
                    onClick={() => onFiche((m) => ({ ...m, caracteristiques: m.caracteristiques.filter((x) => x !== c) }))}
                    className="text-ink-faint hover:text-ink"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </span>
            ))}
            {fiche.caracteristiques.length === 0 && mode !== "amenager" ? <span className="text-[12px] text-ink-faint">Aucune : ajoutez-en en mode Aménager.</span> : null}
          </div>
          {mode === "amenager" && fiche.caracteristiques.length < BORNES.caracteristiques ? (
            <form
              className="mt-2 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                const v = carac.trim().slice(0, 40);
                if (v && !fiche.caracteristiques.includes(v)) onFiche((m) => ({ ...m, caracteristiques: [...m.caracteristiques, v] }));
                setCarac("");
              }}
            >
              <input value={carac} onChange={(e) => setCarac(e.target.value)} placeholder="« 5 axes », « Ø 300 max »…" className={`${inputClasses(false)} !py-1`} />
              <Button type="submit" icon={Plus}>
                Ajouter
              </Button>
            </form>
          ) : null}
        </div>

        {charge ? (
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Charge</p>
            <div className="flex gap-1.5">
              {charge.semaines.slice(0, 4).map((s) => {
                const n = niveauDeCharge(s.taux);
                return (
                  <span
                    key={s.lundi}
                    className={`flex-1 rounded-lg px-1.5 py-1 text-center text-[11px] tabular-nums ${s.lundi === lundi ? "ring-1 ring-ink/30 " : ""}${
                      n === "surcharge"
                        ? "bg-[var(--color-danger-soft)] font-semibold text-[var(--color-danger)]"
                        : n === "tendu"
                          ? "bg-amber-500/20 text-[var(--color-warn)]"
                          : n === "normal"
                            ? "bg-emerald-500/15 text-[var(--color-ok)]"
                            : "bg-surface-2 text-ink-faint"
                    }`}
                  >
                    S{s.numero}
                    <span className="block">{s.capacite > 0 ? `${Math.round(s.taux * 100)} %` : "—"}</span>
                  </span>
                );
              })}
            </div>
          </div>
        ) : null}

        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Maintenance</p>
          <p className="text-[12px] text-ink-muted">
            {ind.pannes} panne{ind.pannes > 1 ? "s" : ""} en 30 jours · disponibilité {ind.disponibilite === null ? "—" : `${Math.round(ind.disponibilite * 100)} %`}
            {ind.mttr !== null ? ` · réparation moyenne ${nombreLisible(Math.round(ind.mttr * 10) / 10)} h` : ""}
          </p>
          {ech.length > 0 ? (
            <ul className="mt-1.5 space-y-1">
              {ech.slice(0, 3).map((e) => (
                <li key={e.tache.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-ink">{e.tache.libelle}</span>
                  <span className={`shrink-0 text-[12px] ${e.etat === "en-retard" ? "text-[var(--color-danger)]" : e.etat === "bientot" ? "text-[var(--color-warn)]" : "text-ink-muted"}`}>
                    {e.phrase}
                  </span>
                  {peutMaintenir && e.etat !== "a-jour" ? (
                    <button
                      type="button"
                      onClick={() => onMaintenir(`« ${e.tache.libelle} » noté comme fait.`, (c, par) => tacheFaite(c, e.tache.id, e.tache.dureeMinutes, "", par, new Date()))}
                      className="shrink-0 rounded-lg border border-line px-1.5 py-0.5 text-[11px] font-medium hover:bg-surface-2"
                    >
                      <Check className="inline size-3" /> Fait
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[12px] text-ink-faint">Aucun entretien au carnet.</p>
          )}
          {peutMaintenir ? (
            enPanne ? (
              <div className="mt-2">
                <Button variant="primary" icon={Power} onClick={() => onMaintenir(`${nom} est remise en service.`, (c) => remettreEnService(c, "", new Date()), "Production")}>
                  Remettre en service
                </Button>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <select value={cause} onChange={(e) => setCause(e.target.value)} className={`${inputClasses(false)} !w-auto !py-1 text-[12px]`} aria-label="Cause de la panne">
                  {CAUSES_DE_PANNE.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <Button variant="danger" icon={AlertTriangle} onClick={() => onMaintenir(`Panne déclarée sur ${nom}.`, (c, par) => declarerPanne(c, cause, "", par, new Date()), "Problem")}>
                  Déclarer une panne
                </Button>
              </div>
            )
          ) : null}
          <Link href={`/erp/maintenance?poste=${encodeURIComponent(nom)}`} className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline">
            <Wrench className="size-3.5" /> Carnet complet
          </Link>
        </div>

        <ListeDesLiens plan={plan} poste={nom} onLiens={onLiens} />
      </div>
    </Section>
  );
}
