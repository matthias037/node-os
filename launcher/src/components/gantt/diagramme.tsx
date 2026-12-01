"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Diamond,
  FileUp,
  GanttChartSquare,
  MapPin,
  Mail,
  Video,
  X,
} from "lucide-react";

import { Section } from "@/components/erp/section";
import { SkeletonTable } from "@/components/erp/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/erp/button";
import {
  ImportAgenda,
  LegendeAgenda,
  NouveauRendezVous,
  Puce,
  VueSemaine,
  isoDe,
  lundiDe,
  semaineParDefaut,
  semainesJusqua,
  type GenreAgenda,
  type RendezVousDuMois,
} from "@/components/gantt/agenda";
import type { Echeance } from "@/lib/agenda/echeances";
import { LIBELLES_GENRE, type Creneau } from "@/lib/planning/creneaux";
import { origineMail } from "@/lib/agenda/enregistres";
import { listerDocuments } from "@/lib/erp/api";
import { quandEnClair } from "@/lib/mail/rendez-vous-propose";

/**
 * Le planning : une chronologie, et un calendrier.
 *
 * ── Pourquoi il est écrit ici, et pas emprunté ──────────────────────────────
 *
 * `frappe-gantt` existe, et c'est ce qu'utilise le Desk. Mais il apporte son
 * propre CSS — polices, couleurs, rayons — qui ne ressemble à rien de la charte
 * NØDE OS, et qu'on passerait plus de temps à contredire qu'à écrire ce qui
 * suit. Un Gantt est un axe de temps et des barres positionnées dessus : cent
 * lignes suffisent, et elles obéissent aux jetons du produit.
 *
 * ── ⚠️  DEUX VUES, PARCE QU'ON NE CHERCHE PAS LA MÊME CHOSE ───────────────
 *
 * La CHRONOLOGIE répond à « qu'est-ce qui déborde, qu'est-ce qui se chevauche » :
 * des durées, côte à côte, sur un axe continu.
 *
 * Le CALENDRIER répond à « qu'est-ce que je fais jeudi » : une grille de mois,
 * où chaque jour est une case qu'on lit d'un coup d'œil. Un Gantt ne répond pas
 * bien à cette question-là — il faut suivre une barre du regard jusqu'à la
 * colonne du jour — et c'est pourquoi la vue mois existe plutôt que d'être
 * remplacée par un zoom.
 *
 * Il ne montre PAS les dépendances (`depends_on`). Les tracer demande un moteur
 * de liens et rend le diagramme illisible au-delà d'une dizaine de tâches, pour
 * un besoin qu'une PME de trois personnes n'a pas. Le champ reste saisi et
 * exploitable ; c'est l'affichage qui attend un usage réel.
 *
 * ⚠️  Une tâche SANS date n'apparaît sur aucune des deux vues : elle n'a pas de
 *     place sur un axe de temps. Leur nombre est affiché ET cliquable — les
 *     compter sans pouvoir les atteindre laissait le client devant un chiffre
 *     qu'il ne pouvait pas instruire.
 */

const JOUR_MS = 86_400_000;

/** Plafond de lecture. Dit à l'écran dès qu'il est atteint — voir plus bas. */
const PLAFOND = 200;

interface Tache {
  name: string;
  subject?: string;
  project?: string;
  status?: string;
  progress?: number;
  is_milestone?: number;
  exp_start_date?: string;
  exp_end_date?: string;
}

type Vue = "chronologie" | "semaine" | "mois";

/** Les rendez-vous de la personne entre deux jours, relus quand `version` change (un ajout, un import, un retrait). */
function useRendezVous(du: number, au: number, version: number, actif: boolean): RendezVousDuMois[] {
  const [rendezVous, setRendezVous] = useState<RendezVousDuMois[]>([]);
  useEffect(() => {
    if (!actif) return;
    let annule = false;
    fetch(`/api/agenda/rendez-vous?du=${isoDe(du)}&au=${isoDe(au)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ rendezVous?: RendezVousDuMois[] }>) : { rendezVous: [] }))
      .then((c) => {
        if (!annule) setRendezVous(c.rendezVous ?? []);
      })
      .catch(() => {
        if (!annule) setRendezVous([]);
      });
    return () => {
      annule = true;
    };
  }, [du, au, version, actif]);
  return rendezVous;
}

/**
 * Mes créneaux du planning d'équipe (`/api/planning/moi`), sous la forme des
 * échéances : un titre, un jour, des heures, et le chemin vers le planning.
 */
function useMesCreneaux(du: number, au: number, version: number, actif: boolean): Echeance[] {
  const [liste, setListe] = useState<Echeance[]>([]);
  useEffect(() => {
    if (!actif) return;
    let annule = false;
    fetch(`/api/planning/moi?du=${isoDe(du)}&au=${isoDe(au)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ creneaux?: Creneau[] }>) : { creneaux: [] }))
      .then((c) => {
        if (annule) return;
        setListe(
          (c.creneaux ?? []).map((x) => ({
            uid: `planning-${x.id}`,
            genre: "planning" as const,
            titre: `${x.titre || x.lienLibelle || LIBELLES_GENRE[x.genre]}${x.lieu ? ` · ${x.lieu}` : ""}`,
            lien: null,
            jour: x.jour,
            dernierJour: x.jour,
            debut: x.debut,
            fin: x.fin,
          })),
        );
      })
      .catch(() => {
        if (!annule) setListe([]);
      });
    return () => {
      annule = true;
    };
  }, [du, au, version, actif]);
  return liste;
}

type Panneau = { quoi: "nouveau"; jour: string; heure: string | null } | { quoi: "import" } | null;

/** Couleur de la barre selon l'état. Même nuancier que les pastilles. */
function couleurBarre(statut: string | undefined, enRetard: boolean): string {
  if (statut === "Completed") return "bg-[var(--color-ok)]";
  if (statut === "Cancelled") return "bg-ink-faint";
  if (enRetard) return "bg-[var(--color-danger)]";
  if (statut === "Working") return "bg-accent";
  return "bg-[var(--color-warn)]";
}

function jour(d: string | undefined): number | null {
  if (!d) return null;
  const t = Date.parse(d);
  return Number.isNaN(t) ? null : Math.floor(t / JOUR_MS);
}

/**
 * Samedi ou dimanche ?
 *
 * ⚠️  Un planning qui peint les week-ends comme des jours ouvrés ment sur les
 *     durées : une barre de sept jours ressemble à sept jours de travail alors
 *     qu'elle en vaut cinq. C'est la première chose qu'un chef de chantier
 *     regarde, et elle manquait.
 */
function estWeekEnd(j: number): boolean {
  const d = new Date(j * JOUR_MS).getUTCDay();
  return d === 0 || d === 6;
}

const MOIS_LONG = new Intl.DateTimeFormat("fr-FR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Le nombre de mois entre aujourd'hui et le mois d'un jour « AAAA-MM-JJ » — pour ouvrir le calendrier dessus. */
function moisJusqua(jourIso: string | undefined): number {
  if (!jourIso || !/^\d{4}-\d{2}-\d{2}$/.test(jourIso)) return 0;
  const maintenant = new Date();
  const [a, m] = jourIso.split("-").map(Number);
  const ecart = (a - maintenant.getUTCFullYear()) * 12 + (m - 1 - maintenant.getUTCMonth());
  // Borné : une adresse fabriquée ne doit pas envoyer à l'an 3000.
  return Math.max(-24, Math.min(24, ecart));
}

export function DiagrammeGantt({
  vueInitiale = "chronologie",
  jourInitial,
}: {
  /** `?vue=calendrier` : la carte « Ajouter à l'agenda » de NØDE Mail y mène, sur le mois du rendez-vous. `?vue=semaine` : l'emploi du temps. */
  vueInitiale?: Vue;
  jourInitial?: string;
} = {}) {
  const router = useRouter();
  const [taches, setTaches] = useState<Tache[] | null>(null);
  const [erreur, setErreur] = useState(false);
  const [vue, setVue] = useState<Vue>(vueInitiale);
  const [decalage, setDecalage] = useState(0); // en semaines (chronologie)
  const [decalageMois, setDecalageMois] = useState(() => moisJusqua(jourInitial));
  const [decalageSemaine, setDecalageSemaine] = useState(() =>
    jourInitial
      ? semainesJusqua(jourInitial, Math.floor(Date.now() / JOUR_MS))
      : semaineParDefaut(Math.floor(Date.now() / JOUR_MS)),
  );
  const [septJours, setSeptJours] = useState(false);
  const [semaines, setSemaines] = useState(8);
  const [projet, setProjet] = useState("tous");

  // ── L'agenda : rendez-vous, échéances des autres logiciels, gestes ──────
  const [version, setVersion] = useState(0);
  const [echeances, setEcheances] = useState<Echeance[]>([]);
  const [masques, setMasques] = useState<ReadonlySet<GenreAgenda>>(new Set());
  const [panneau, setPanneau] = useState<Panneau>(null);
  const [ouvert, setOuvert] = useState<RendezVousDuMois | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Les relances du CRM et les congés : lus une fois (un mois en arrière, treize
  // en avant). Une panne laisse le calendrier avec ses tâches et ses rendez-vous.
  useEffect(() => {
    let annule = false;
    fetch("/api/agenda/echeances", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ echeances?: Echeance[] }>) : { echeances: [] }))
      .then((c) => {
        if (!annule) setEcheances(c.echeances ?? []);
      })
      .catch(() => undefined);
    return () => {
      annule = true;
    };
  }, []);

  const ouvrirTache = useCallback((nom: string) => router.push(`/gantt/taches/${encodeURIComponent(nom)}`), [router]);
  const ouvrirLien = useCallback((lien: string) => router.push(lien), [router]);
  const ouvrirRendezVous = useCallback((r: RendezVousDuMois) => {
    setPanneau(null);
    setOuvert(r);
  }, []);
  const creer = useCallback((jour: string, heure: string | null) => {
    setOuvert(null);
    setMessage(null);
    setPanneau({ quoi: "nouveau", jour, heure });
  }, []);

  // ── Le jour courant est un ÉTAT, pas un calcul de rendu ─────────────────
  //
  // `Date.now()` appelé dans un `useMemo` est une fonction impure : React
  // l'interdit, et le repère du jour se serait figé à l'ouverture de l'onglet —
  // un planning laissé ouvert jusqu'au lendemain aurait montré la mauvaise
  // colonne. Il est donc posé une fois, puis rafraîchi chaque heure.
  const [aujourdhui, setAujourdhui] = useState(() => Math.floor(Date.now() / JOUR_MS));
  useEffect(() => {
    const minuteur = setInterval(
      () => setAujourdhui(Math.floor(Date.now() / JOUR_MS)),
      3_600_000,
    );
    return () => clearInterval(minuteur);
  }, []);

  useEffect(() => {
    let annule = false;
    listerDocuments("Task", {
      champs: [
        "subject",
        "project",
        "status",
        "progress",
        "is_milestone",
        "exp_start_date",
        "exp_end_date",
      ],
      triPar: "exp_start_date",
      sens: "asc",
      limite: PLAFOND,
    })
      .then((r) => {
        if (!annule) setTaches(r as Tache[]);
      })
      .catch(() => {
        if (!annule) {
          setErreur(true);
          setTaches([]);
        }
      });
    return () => {
      annule = true;
    };
  }, []);

  /** Les projets présents, pour le filtre. */
  const projets = useMemo(() => {
    const noms = new Set<string>();
    for (const t of taches ?? []) if (t.project) noms.add(t.project);
    return [...noms].sort((a, b) => a.localeCompare(b, "fr"));
  }, [taches]);

  const filtrees = useMemo(
    () => (projet === "tous" ? (taches ?? []) : (taches ?? []).filter((t) => t.project === projet)),
    [taches, projet],
  );

  const { datees, sansDate, avant, apres, debut, nbJours } = useMemo(() => {
    const avecDates = filtrees.filter(
      (t) => jour(t.exp_start_date) !== null || jour(t.exp_end_date) !== null,
    );

    // La fenêtre part du lundi de la semaine courante, décalée par la
    // navigation. Ancrer sur « aujourd'hui » ferait bouger toute la grille d'un
    // jour à chaque minuit — les colonnes ne correspondraient plus aux semaines.
    const jourSemaine = (new Date(aujourdhui * JOUR_MS).getUTCDay() + 6) % 7;
    const lundi = aujourdhui - jourSemaine + decalage * 7;
    const nb = semaines * 7;

    // ── Ne garder que ce qui CROISE la fenêtre ───────────────────────────
    //
    // Une tâche entièrement passée ou à venir occupait une ligne sans barre :
    // vu à l'écran, cela ressemble à une tâche cassée. On la retire — et on
    // compte séparément ce qui est AVANT et ce qui est APRÈS.
    //
    // ⚠️  Un total unique « 12 hors période » ne disait pas de quel côté
    //     naviguer : le client cliquait au hasard. Deux chiffres, deux flèches.
    const bornes = avecDates.map((t) => {
      const d = jour(t.exp_start_date) ?? jour(t.exp_end_date)!;
      return { t, d, f: Math.max(jour(t.exp_end_date) ?? d, d) };
    });

    return {
      datees: bornes.filter((b) => b.f >= lundi && b.d < lundi + nb).map((b) => b.t),
      avant: bornes.filter((b) => b.f < lundi).length,
      apres: bornes.filter((b) => b.d >= lundi + nb).length,
      sansDate: filtrees.length - avecDates.length,
      debut: lundi,
      nbJours: nb,
    };
  }, [filtrees, decalage, semaines, aujourdhui]);

  const lundi = lundiDe(aujourdhui, decalageSemaine);
  const rendezVousSemaine = useRendezVous(lundi, lundi + 6, version, vue === "semaine");

  // ── Mes créneaux du planning d'équipe ───────────────────────────────────
  //
  // Lus sur la fenêtre de la vue affichée (la semaine, ou les six semaines du
  // mois), et mêlés aux échéances : ils s'affichent comme elles, en indigo.
  const fenetre = useMemo(() => {
    if (vue === "semaine") return { du: lundi, au: lundi + 6 };
    const base = new Date(aujourdhui * JOUR_MS);
    const premier = Math.floor(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + decalageMois, 1) / JOUR_MS);
    const debutGrille = premier - ((new Date(premier * JOUR_MS).getUTCDay() + 6) % 7);
    return { du: debutGrille, au: debutGrille + 41 };
  }, [vue, lundi, aujourdhui, decalageMois]);
  const mesCreneaux = useMesCreneaux(fenetre.du, fenetre.au, version, vue !== "chronologie");
  const toutesEcheances = useMemo(() => [...echeances, ...mesCreneaux], [echeances, mesCreneaux]);

  /** Les sources présentes, dans l'ordre de la légende. */
  const genres = useMemo(() => {
    const g: GenreAgenda[] = ["rendezvous", "tache"];
    for (const e of ["planning", "relance", "conge", "absence"] as const) if (toutesEcheances.some((x) => x.genre === e)) g.push(e);
    return g;
  }, [toutesEcheances]);

  if (taches === null) {
    return (
      <Section title="Planning" flush>
        <SkeletonTable rows={6} />
      </Section>
    );
  }

  const barreOutils = (
    <div className="flex flex-wrap items-center gap-1.5">
      <div role="group" aria-label="Affichage" className="flex rounded-lg border border-line p-0.5">
        {/* La semaine d'abord : c'est l'emploi du temps, ce qu'on ouvre tous les
            jours. Le Gantt ne sert qu'aux projets découpés en tâches datées. */}
        <BoutonVue
          actif={vue === "semaine"}
          onClick={() => setVue("semaine")}
          icone={CalendarRange}
          libelle="Semaine"
        />
        <BoutonVue
          actif={vue === "mois"}
          onClick={() => setVue("mois")}
          icone={CalendarDays}
          libelle="Mois"
        />
        <BoutonVue
          actif={vue === "chronologie"}
          onClick={() => setVue("chronologie")}
          icone={GanttChartSquare}
          libelle="Gantt des projets"
        />
      </div>

      {/* ⚠️  LE FILTRE PAR PROJET MANQUAIT, et c'est ce qui rendait le planning
              inutilisable au-delà d'une dizaine de tâches : deux cents lignes
              de trois chantiers mélangés ne se lisent pas. */}
      {projets.length > 1 ? (
        <select
          value={projet}
          onChange={(e) => setProjet(e.target.value)}
          aria-label="Filtrer par projet"
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
        >
          <option value="tous">Tous les projets</option>
          {projets.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      ) : null}

      <span className="flex items-center gap-1">
        <Button
          variant="ghost"
          icon={ChevronLeft}
          onClick={() =>
            vue === "mois"
              ? setDecalageMois((d) => d - 1)
              : vue === "semaine"
                ? setDecalageSemaine((d) => d - 1)
                : // ⚠️  On avance d'une DEMI-FENÊTRE, pas de deux semaines fixes.
                  // À seize semaines affichées, un saut de deux ne bougeait
                  // presque rien et il fallait cliquer huit fois.
                  setDecalage((d) => d - Math.max(1, Math.floor(semaines / 2)))
          }
        >
          <span className="sr-only">Période précédente</span>
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setDecalage(0);
            setDecalageMois(0);
            setDecalageSemaine(semaineParDefaut(aujourdhui));
          }}
        >
          Aujourd&apos;hui
        </Button>
        <Button
          variant="ghost"
          icon={ChevronRight}
          onClick={() =>
            vue === "mois"
              ? setDecalageMois((d) => d + 1)
              : vue === "semaine"
                ? setDecalageSemaine((d) => d + 1)
                : setDecalage((d) => d + Math.max(1, Math.floor(semaines / 2)))
          }
        >
          <span className="sr-only">Période suivante</span>
        </Button>
        {vue === "semaine" ? (
          <select
            value={septJours ? "7" : "5"}
            onChange={(e) => setSeptJours(e.target.value === "7")}
            aria-label="Jours affichés"
            className="ml-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="5">Lun – ven</option>
            <option value="7">7 jours</option>
          </select>
        ) : null}
        {vue === "chronologie" ? (
          <select
            value={semaines}
            onChange={(e) => setSemaines(Number(e.target.value))}
            aria-label="Étendue affichée"
            className="ml-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value={4}>4 semaines</option>
            <option value={8}>8 semaines</option>
            <option value={16}>16 semaines</option>
          </select>
        ) : null}
      </span>

      {vue !== "chronologie" ? (
        <span className="flex items-center gap-1">
          <Button
            variant="secondary"
            icon={CalendarPlus}
            onClick={() => creer(isoDe(vue === "semaine" ? Math.max(lundi, aujourdhui) : aujourdhui), vue === "semaine" ? "09:00" : null)}
          >
            Rendez-vous
          </Button>
          <Button
            variant="ghost"
            icon={FileUp}
            onClick={() => {
              setOuvert(null);
              setMessage(null);
              setPanneau({ quoi: "import" });
            }}
          >
            Importer
          </Button>
        </span>
      ) : null}
    </div>
  );

  /** La semaine affichée, en clair : « Semaine du 19 au 23 octobre 2026 ». */
  const titreSemaine = (() => {
    const de = new Date(lundi * JOUR_MS);
    const a = new Date((lundi + (septJours ? 6 : 4)) * JOUR_MS);
    const mois = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" });
    const memeMois = de.getUTCMonth() === a.getUTCMonth();
    return `Semaine du ${de.getUTCDate()}${memeMois ? "" : ` ${mois.format(de)}`} au ${a.getUTCDate()} ${mois.format(a)} ${a.getUTCFullYear()}`;
  })();

  /**
   * Ce que le bandeau dit sous le titre.
   *
   * ⚠️  LE PLAFOND DE LECTURE DOIT SE DIRE. La liste s'arrête à deux cents
   *     tâches ; sans cette phrase, un planning tronqué ressemble à un planning
   *     complet — c'est le même défaut que celui corrigé sur les listes de
   *     l'ERP, où le plan comptable s'arrêtait à cent lignes en silence.
   */
  const legende =
    [
      vue === "chronologie"
        ? "Chaque tâche de vos projets est une barre, de sa date de début à sa date de fin : on voit ce qui se chevauche, et ce qui est en retard (en rouge)."
        : null,
      (taches?.length ?? 0) >= PLAFOND
        ? `Affichage limité aux ${PLAFOND} premières tâches`
        : null,
      sansDate > 0 ? `${sansDate} sans date` : null,
      vue === "chronologie" && avant > 0 ? `${avant} avant` : null,
      vue === "chronologie" && apres > 0 ? `${apres} après` : null,
    ]
      .filter(Boolean)
      .join(" · ") || undefined;

  if (erreur) {
    return (
      <Section title="Planning">
        <EmptyState
          icon={CheckSquare}
          title="Planning indisponible"
          description="Les tâches n'ont pas pu être lues. Votre rôle donne-t-il accès aux projets ?"
        />
      </Section>
    );
  }

  const basculer = (g: GenreAgenda) =>
    setMasques((m) => {
      const n = new Set(m);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      return n;
    });

  // Le panneau du moment — saisie, import, ou rendez-vous ouvert — sous la
  // légende : il pousse la grille plutôt que de la recouvrir.
  const panneauAgenda =
    vue === "chronologie" ? null : (
      <div className="space-y-3 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink first-letter:uppercase">
            {vue === "semaine" ? titreSemaine : null}
          </p>
          <LegendeAgenda genres={genres} masques={masques} onBasculer={basculer} />
        </div>
        {message ? (
          <p role="status" className="animate-rise rounded-xl bg-emerald-500/10 px-3 py-2 text-[13px] text-ink">
            {message}
          </p>
        ) : null}
        {panneau?.quoi === "nouveau" ? (
          <NouveauRendezVous
            key={`${panneau.jour}-${panneau.heure ?? ""}`}
            jour={panneau.jour}
            heure={panneau.heure}
            onFermer={() => setPanneau(null)}
            onCree={(r) => {
              setPanneau(null);
              setVersion((v) => v + 1);
              setMessage(`« ${r.titre} » est dans votre agenda.`);
            }}
          />
        ) : null}
        {panneau?.quoi === "import" ? (
          <ImportAgenda
            onFermer={() => setPanneau(null)}
            onImporte={(premierJour, texte) => {
              setPanneau(null);
              setVersion((v) => v + 1);
              setMessage(texte);
              // On mène à la semaine du premier rendez-vous importé : c'est là qu'on veut les voir.
              if (premierJour) {
                setVue("semaine");
                setDecalageSemaine(semainesJusqua(premierJour, aujourdhui));
              }
            }}
          />
        ) : null}
        {ouvert ? (
          <RendezVousOuvert
            key={ouvert.id}
            rendezVous={ouvert}
            annee={new Date(aujourdhui * JOUR_MS).getUTCFullYear()}
            onFermer={() => setOuvert(null)}
            onRetire={() => {
              setOuvert(null);
              setVersion((v) => v + 1);
            }}
          />
        ) : null}
      </div>
    );

  return (
    <Section flush>
      {/* L'en-tête est ici plutôt que dans `Section` : sa barre d'outils (vues,
          flèches, « Rendez-vous », « Importer ») doit passer SOUS le titre sur
          un écran étroit, au lieu de déborder et de faire défiler la page. */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">Planning</h2>
          {legende ? <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{legende}</p> : null}
        </div>
        {barreOutils}
      </div>
      {panneauAgenda}
      {vue === "semaine" ? (
        <VueSemaine
          lundi={lundi}
          septJours={septJours}
          taches={filtrees}
          rendezVous={rendezVousSemaine}
          echeances={toutesEcheances}
          masques={masques}
          onOuvrirTache={ouvrirTache}
          onOuvrirRendezVous={ouvrirRendezVous}
          onOuvrirLien={ouvrirLien}
          onCreer={creer}
        />
      ) : vue === "mois" ? (
        <VueMois
          taches={filtrees}
          aujourdhui={aujourdhui}
          decalageMois={decalageMois}
          version={version}
          echeances={toutesEcheances}
          masques={masques}
          onOuvrir={ouvrirTache}
          onOuvrirRendezVous={ouvrirRendezVous}
          onOuvrirLien={ouvrirLien}
          onCreer={creer}
        />
      ) : datees.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={CheckSquare}
            title={avant + apres > 0 ? "Rien sur cette période" : "Aucune tâche à planifier"}
            description={
              avant + apres > 0
                ? `${avant + apres} tâche${avant + apres > 1 ? "s" : ""} existe${avant + apres > 1 ? "nt" : ""} en dehors des semaines affichées : ${avant} avant, ${apres} après. Naviguez avec les flèches.`
                : "Une tâche n'apparaît sur le planning que si elle porte une date de début ou de fin."
            }
            action={
              <Button variant="primary" onClick={() => router.push("/gantt/taches/nouveau")}>
                Créer une tâche
              </Button>
            }
          />
        </div>
      ) : (
        <VueChronologie
          datees={datees}
          debut={debut}
          nbJours={nbJours}
          aujourdhui={aujourdhui}
          onOuvrir={(nom) => router.push(`/gantt/taches/${encodeURIComponent(nom)}`)}
        />
      )}

      {/* ⚠️  Les tâches sans date sont désormais ATTEIGNABLES. Les compter sans
              donner le moyen de les instruire laissait le client devant un
              chiffre inerte. */}
      {sansDate > 0 ? (
        <div className="border-t border-line px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => router.push("/gantt/taches")}
            className="text-[13px] text-ink-muted underline-offset-2 hover:text-ink hover:underline"
          >
            {sansDate} tâche{sansDate > 1 ? "s" : ""} sans date — les dater dans la liste
          </button>
        </div>
      ) : null}
    </Section>
  );
}

/* ─────────────────────────── La chronologie ─────────────────────────────── */

function VueChronologie({
  datees,
  debut,
  nbJours,
  aujourdhui,
  onOuvrir,
}: {
  datees: Tache[];
  debut: number;
  nbJours: number;
  aujourdhui: number;
  onOuvrir: (nom: string) => void;
}) {
  const colonnes = useMemo(() => {
    const cols: { jour: number; label: string; premierDuMois: boolean; weekEnd: boolean }[] = [];
    for (let i = 0; i < nbJours; i += 1) {
      const j = debut + i;
      const d = new Date(j * JOUR_MS);
      cols.push({
        jour: j,
        label: String(d.getUTCDate()),
        premierDuMois: d.getUTCDate() === 1,
        weekEnd: estWeekEnd(j),
      });
    }
    return cols;
  }, [debut, nbJours]);

  const moisAffiches = useMemo(() => {
    const mois: { label: string; largeur: number }[] = [];
    for (const c of colonnes) {
      const label = MOIS_LONG.format(new Date(c.jour * JOUR_MS));
      const dernier = mois[mois.length - 1];
      if (dernier && dernier.label === label) dernier.largeur += 1;
      else mois.push({ label, largeur: 1 });
    }
    return mois;
  }, [colonnes]);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[900px]">
        {/* ── Bandeau des mois ─────────────────────────────────────────── */}
        <div className="flex border-b border-line pl-56">
          {moisAffiches.map((m, i) => (
            <div
              key={i}
              style={{ flex: `${m.largeur} 0 0%` }}
              className="border-l border-line px-2 py-1.5 text-[11px] font-semibold tracking-wider text-ink-faint uppercase first:border-l-0"
            >
              {m.label}
            </div>
          ))}
        </div>

        {/* ── Bandeau des jours ────────────────────────────────────────── */}
        <div className="flex border-b border-line pl-56">
          {colonnes.map((c) => (
            <div
              key={c.jour}
              className={`flex-1 py-1 text-center text-[10px] ${
                c.jour === aujourdhui
                  ? "bg-accent-soft font-semibold text-accent"
                  : c.weekEnd
                    ? "bg-surface-2 text-ink-faint"
                    : "text-ink-faint"
              } ${c.premierDuMois ? "border-l border-line-strong" : ""}`}
            >
              {c.label}
            </div>
          ))}
        </div>

        {/* ── Lignes ───────────────────────────────────────────────────── */}
        <ul className="divide-y divide-line">
          {datees.map((t) => {
            const d = jour(t.exp_start_date) ?? jour(t.exp_end_date)!;
            const f = jour(t.exp_end_date) ?? d;
            const fin = Math.max(f, d);

            // Position dans la fenêtre, bornée : une tâche qui déborde à gauche
            // ou à droite reste visible, tronquée, plutôt que de disparaître.
            const gauche = Math.max(0, d - debut);
            const droite = Math.min(nbJours, fin - debut + 1);
            const visible = droite > 0 && gauche < nbJours;
            const largeur = Math.max(1, droite - gauche);

            const enRetard =
              fin < aujourdhui && t.status !== "Completed" && t.status !== "Cancelled";
            const jalon = Boolean(t.is_milestone);
            const avancement = Math.max(0, Math.min(100, Number(t.progress) || 0));

            return (
              <li key={t.name} className="flex items-center transition-colors hover:bg-surface-2">
                <button
                  type="button"
                  onClick={() => onOuvrir(t.name)}
                  className="w-56 shrink-0 truncate px-4 py-2 text-left text-[13px] text-ink"
                  title={t.subject ?? t.name}
                >
                  {t.subject ?? t.name}
                  {t.project ? (
                    <span className="block truncate text-[11px] text-ink-muted">{t.project}</span>
                  ) : null}
                </button>

                <div className="relative flex h-10 flex-1 items-center">
                  {/* Week-ends grisés, sur toute la hauteur de la ligne. */}
                  <div className="absolute inset-0 flex">
                    {colonnes.map((c) => (
                      <div
                        key={c.jour}
                        className={`flex-1 ${c.weekEnd ? "bg-surface-2/70" : ""}`}
                      />
                    ))}
                  </div>

                  {/* Repère du jour courant, sur toute la hauteur. */}
                  {aujourdhui >= debut && aujourdhui < debut + nbJours ? (
                    <div
                      className="absolute top-0 h-full w-px bg-accent/40"
                      style={{ left: `${((aujourdhui - debut + 0.5) / nbJours) * 100}%` }}
                    />
                  ) : null}

                  {visible ? (
                    jalon ? (
                      <span
                        className="absolute -translate-x-1/2 text-accent"
                        style={{ left: `${((gauche + 0.5) / nbJours) * 100}%` }}
                        title="Jalon"
                      >
                        <Diamond className="size-3.5 fill-current" />
                      </span>
                    ) : (
                      <div
                        className={`absolute h-4 overflow-hidden rounded-full ${couleurBarre(t.status, enRetard)}`}
                        style={{
                          left: `${(gauche / nbJours) * 100}%`,
                          width: `${(largeur / nbJours) * 100}%`,
                        }}
                        title={`${t.subject ?? t.name} — ${avancement} %`}
                      >
                        {avancement > 0 ? (
                          <div className="h-full bg-ink/25" style={{ width: `${avancement}%` }} />
                        ) : null}
                      </div>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/* ───────────────────────────── Le calendrier ────────────────────────────── */

const JOURS_COURTS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"];

/**
 * La grille du mois.
 *
 * ⚠️  UNE TÂCHE OCCUPE TOUS SES JOURS, pas seulement son échéance. Ne la poser
 *     que sur sa date de fin ferait disparaître du calendrier une tâche de trois
 *     semaines pendant vingt jours — celui qui regarde « suis-je pris jeudi ? »
 *     verrait un jeudi libre alors qu'il est occupé.
 *
 * ⚠️  Les jours débordants du mois précédent et suivant sont GRISÉS mais
 *     PORTENT leurs tâches. Les vider ferait apparaître un lundi vide en tête
 *     de mois alors qu'un chantier commence ce jour-là.
 */
function VueMois({
  taches,
  aujourdhui,
  decalageMois,
  version,
  echeances,
  masques,
  onOuvrir,
  onOuvrirRendezVous,
  onOuvrirLien,
  onCreer,
}: {
  taches: Tache[];
  aujourdhui: number;
  decalageMois: number;
  version: number;
  echeances: Echeance[];
  masques: ReadonlySet<GenreAgenda>;
  onOuvrir: (nom: string) => void;
  onOuvrirRendezVous: (r: RendezVousDuMois) => void;
  onOuvrirLien: (lien: string) => void;
  onCreer: (jour: string, heure: string | null) => void;
}) {
  const { premierAffiche, moisCible, titre } = useMemo(() => {
    const base = new Date(aujourdhui * JOUR_MS);
    const cible = new Date(
      Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + decalageMois, 1),
    );
    // Lundi de la semaine contenant le 1er.
    const decalageLundi = (cible.getUTCDay() + 6) % 7;
    return {
      premierAffiche: Math.floor(cible.getTime() / JOUR_MS) - decalageLundi,
      moisCible: cible.getUTCMonth(),
      titre: MOIS_LONG.format(cible),
    };
  }, [aujourdhui, decalageMois]);

  // ── Les rendez-vous enregistrés du mois affiché ─────────────────────────
  //
  // Lus à chaque changement de mois, sur les six semaines de la grille (les
  // jours débordants portent les leurs, comme les tâches), et relus après un
  // ajout, un import ou un retrait (`version`). Une lecture qui échoue laisse
  // le calendrier des tâches tel quel : ce sont deux sources.
  const rendezVous = useRendezVous(premierAffiche, premierAffiche + 41, version, true);

  /** Tout ce qui tombe un jour — rendez-vous, échéances des autres logiciels, tâches —, déjà dans l'ordre d'affichage. */
  const parJour = useMemo(() => {
    type Ligne = { cle: string; genre: GenreAgenda; titre: string; heure: string | null; enRetard?: boolean; ouvrir: () => void };
    const carte = new Map<number, Ligne[]>();
    const poser = (de: number, a: number, l: Ligne) => {
      for (let j = de; j <= a; j += 1) {
        if (!carte.has(j)) carte.set(j, []);
        carte.get(j)!.push(l);
      }
    };
    // Les rendez-vous d'abord : ils ont une heure, et c'est ce qu'on vient chercher un jeudi matin.
    if (!masques.has("rendezvous")) {
      for (const r of rendezVous) {
        const d = jour(r.jour);
        if (d === null) continue;
        const f = Math.min(jour(r.dernierJour ?? r.jour) ?? d, d + 14);
        poser(d, f, { cle: `r-${r.id}`, genre: "rendezvous", titre: r.titre, heure: r.debut, ouvrir: () => onOuvrirRendezVous(r) });
      }
    }
    for (const e of echeances) {
      if (masques.has(e.genre)) continue;
      const d = jour(e.jour);
      if (d === null) continue;
      const f = Math.min(jour(e.dernierJour) ?? d, d + 31);
      poser(d, f, { cle: e.uid, genre: e.genre, titre: e.titre, heure: e.debut, ouvrir: () => (e.lien ? onOuvrirLien(e.lien) : undefined) });
    }
    if (!masques.has("tache")) {
      for (const t of taches) {
        const d = jour(t.exp_start_date) ?? jour(t.exp_end_date);
        if (d === null) continue;
        const f = Math.max(jour(t.exp_end_date) ?? d, d);
        const enRetard = f < aujourdhui && t.status !== "Completed" && t.status !== "Cancelled";
        // ⚠️  Borné à 366 jours : une tâche mal datée (2026 → 2126) remplirait
        //     la mémoire avant d'atteindre le rendu.
        poser(d, Math.min(f, d + 366), { cle: `t-${t.name}`, genre: "tache", titre: t.subject ?? t.name, heure: null, enRetard, ouvrir: () => onOuvrir(t.name) });
      }
    }
    // Dans une journée : ce qui a une heure, dans l'ordre des heures, puis le reste.
    for (const liste of carte.values()) {
      liste.sort((a, b) => (a.heure === null ? 1 : 0) - (b.heure === null ? 1 : 0) || (a.heure ?? "").localeCompare(b.heure ?? ""));
    }
    return carte;
  }, [rendezVous, echeances, taches, masques, aujourdhui, onOuvrir, onOuvrirRendezVous, onOuvrirLien]);

  const semaines = useMemo(() => {
    const lignes: number[][] = [];
    for (let s = 0; s < 6; s += 1) {
      const ligne: number[] = [];
      for (let j = 0; j < 7; j += 1) ligne.push(premierAffiche + s * 7 + j);
      lignes.push(ligne);
    }
    // Une sixième semaine entièrement hors du mois ne sert à rien.
    return lignes.filter((l) =>
      l.some((j) => new Date(j * JOUR_MS).getUTCMonth() === moisCible),
    );
  }, [premierAffiche, moisCible]);

  return (
    <div className="p-4 sm:p-5">
      <p className="mb-3 text-[13px] font-semibold text-ink first-letter:uppercase">{titre}</p>

      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-line bg-line">
        {JOURS_COURTS.map((j) => (
          <div
            key={j}
            className="bg-surface-2 py-1.5 text-center text-[11px] font-semibold tracking-wider text-ink-faint uppercase"
          >
            {j}
          </div>
        ))}

        {semaines.flat().map((j) => {
          const d = new Date(j * JOUR_MS);
          const horsMois = d.getUTCMonth() !== moisCible;
          const cejour = j === aujourdhui;
          const liste = parJour.get(j) ?? [];
          return (
            <div
              key={j}
              // Une case se clique là où elle est vide : un rendez-vous pour ce jour-là.
              onClick={(ev) => {
                if (ev.target === ev.currentTarget) onCreer(isoDe(j), null);
              }}
              className={`min-h-24 cursor-pointer p-1.5 transition-colors hover:bg-accent-soft/30 ${
                horsMois ? "bg-surface-2/60" : estWeekEnd(j) ? "bg-surface-2/40" : "bg-surface"
              }`}
            >
              <span
                className={`mb-1 inline-grid size-5 place-items-center rounded-full text-[11px] tabular-nums ${
                  cejour
                    ? "bg-accent font-semibold text-accent-ink"
                    : horsMois
                      ? "text-ink-faint"
                      : "text-ink-muted"
                }`}
              >
                {d.getUTCDate()}
              </span>

              <div className="space-y-0.5">
                {/* ⚠️  Trois puces au plus, puis un compteur. Une case de
                        calendrier qui s'allonge sans fin casse la grille et
                        rend le mois illisible — c'est justement ce qu'on vient
                        y chercher. */}
                {liste.slice(0, 3).map((l) => (
                  <Puce key={l.cle} genre={l.genre} titre={l.titre} heure={l.heure} enRetard={l.enRetard} onClick={l.ouvrir} />
                ))}
                {liste.length > 3 ? (
                  <p className="px-1 text-[11px] text-ink-faint">+ {liste.length - 3} autres</p>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Le rendez-vous qu'on vient de toucher dans le calendrier : ce qu'il est, d'où
 * il vient, et le geste pour le retirer.
 *
 * Retirer le SUPPRIME (rien n'est gardé « annulé ») — et l'agenda « NØDE OS »
 * relié chez Google ou Microsoft le perd dans la minute. D'où la question en
 * place avant d'agir.
 */
function RendezVousOuvert({
  rendezVous: r,
  annee,
  onFermer,
  onRetire,
}: {
  rendezVous: RendezVousDuMois;
  annee: number;
  onFermer: () => void;
  onRetire: (id: string) => void;
}) {
  const [etape, setEtape] = useState<"vue" | "question" | "envoi">("vue");
  const [erreur, setErreur] = useState<string | null>(null);

  async function retirer() {
    setEtape("envoi");
    setErreur(null);
    try {
      const reponse = await fetch(`/api/agenda/rendez-vous/${encodeURIComponent(r.id)}`, { method: "DELETE" });
      // Déjà parti (retiré depuis un autre onglet) : le résultat voulu est atteint.
      if (!reponse.ok && reponse.status !== 404) throw new Error(String(reponse.status));
      onRetire(r.id);
    } catch {
      setErreur("Le rendez-vous n'a pas pu être retiré. Réessayez.");
      setEtape("question");
    }
  }

  // Les gestes passent sous le texte quand le panneau est étroit (`@container`) : sur un
  // téléphone, ils lui laissaient une colonne de quelques mots.
  return (
    <div className="@container animate-rise mt-3">
      <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-line bg-surface-2 p-3 @lg:flex-nowrap">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white">
          <CalendarClock className="size-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[13px] font-semibold text-ink">{r.titre}</p>
          <p className="text-[13px] font-medium text-ink/80">{quandEnClair(r, annee)}</p>
          {r.lieu ? (
            <p className="flex items-center gap-1 text-[12px] text-ink-muted">
              <MapPin className="size-3.5 shrink-0" />
              {r.lieu}
            </p>
          ) : null}
          {r.note ? <p className="text-[12px] text-ink-muted">{r.note}</p> : null}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[12px]">
            {r.visio ? (
              <a href={r.visio} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
                <Video className="size-3.5" />
                Rejoindre la visio
              </a>
            ) : null}
            {origineMail(r.origine) ? (
              <Link href={`/mail?message=${encodeURIComponent(r.origine!)}`} className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
                <Mail className="size-3.5" />
                Voir l&apos;e-mail
              </Link>
            ) : null}
          </div>
          {erreur ? <p role="alert" className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}
        </div>
        <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-2 @lg:w-auto">
          {etape === "vue" ? (
            <Button variant="secondary" onClick={() => setEtape("question")}>
              Retirer
            </Button>
          ) : (
            <>
              <span className="text-[12px] text-ink-muted">Le retirer de votre agenda ?</span>
              <Button variant="secondary" onClick={() => setEtape("vue")} disabled={etape === "envoi"}>
                Non
              </Button>
              <Button variant="danger" onClick={retirer} disabled={etape === "envoi"}>
                Oui, retirer
              </Button>
            </>
          )}
          <button type="button" onClick={onFermer} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-hover">
            <X className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Un bouton du sélecteur d'affichage. */
function BoutonVue({
  actif,
  onClick,
  icone: Icone,
  libelle,
}: {
  actif: boolean;
  onClick: () => void;
  icone: React.ComponentType<{ className?: string }>;
  libelle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={actif}
      title={libelle}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
        actif ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:bg-surface-2"
      }`}
    >
      <Icone className="size-4" />
      <span className="hidden sm:inline">{libelle}</span>
    </button>
  );
}
