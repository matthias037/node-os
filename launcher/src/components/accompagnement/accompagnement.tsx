"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleDashed,
  ListChecks,
  Loader2,
  Minus,
  MousePointerClick,
  Play,
  Upload,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { annoncerDisponible, surOuverture } from "@/components/accompagnement/signal";
import { CHAPITRES, etapeParId, chapitreDe, type EtapeAccompagnement } from "@/config/accompagnement";
import { guideDe } from "@/config/accompagnement-guides";
import type { Visite } from "@/config/visites";
import { MoteurDeVisite } from "@/components/visite/visite-guidee";
import type { Constatation } from "@/lib/accompagnement/constats";
import {
  appliquer,
  etapeAMontrer,
  etapeSuivante,
  progression,
  statutDe,
  type ActionAccompagnement,
  type Avancee,
} from "@/lib/accompagnement/parcours";
import { DONNEES_MODIFIEES } from "@/lib/donnees-modifiees";

/**
 * L'accompagnement de la mise en route : une fenêtre en bas à droite, une étape
 * à la fois (sa demande du 19/10/2026).
 *
 * ── Monté une fois, à la racine ─────────────────────────────────────────────
 *
 * Comme les visites guidées : il survit au passage d'un logiciel à l'autre, et
 * suit la personne de l'accueil à la fiche client qu'elle est en train de
 * créer. Il se tait hors du produit (site public, borne de pointage).
 *
 * ── Où il se pose ───────────────────────────────────────────────────────────
 *
 * En bas à droite — mais le bouton de l'assistant IA y est déjà, dans sept
 * logiciels. La fenêtre se pose donc AU-DESSUS de lui, et sous son panneau
 * quand on l'ouvre (z-40 contre z-50). Pendant une visite guidée, elle
 * s'efface : la visite montre un bouton précis, rien ne doit la couvrir.
 *
 * ── Ce qui est fait se CONSTATE ─────────────────────────────────────────────
 *
 * La personne crée son premier client — par la fiche, par un fichier, par
 * l'assistant : en revenant, l'étape dit « Fait · 1 client ». La fenêtre relit
 * l'étape à l'écran à chaque changement de page et quand l'assistant a écrit.
 */

/** Le produit : ailleurs (site public, borne de pointage, administration), rien. */
const PRODUIT = [
  "/dashboard",
  "/apps",
  "/ia",
  "/settings",
  "/onboarding",
  "/crm",
  "/erp",
  "/rh",
  "/gantt",
  "/mail",
  "/sessions",
  "/growth",
  "/marketseek",
  "/autopilot",
  "/conversation",
  "/discussions",
];
/** Les logiciels où le bouton de l'assistant occupe le coin. */
const AVEC_COPILOTE = ["/crm", "/erp", "/gantt", "/rh", "/sessions", "/mail", "/growth"];
/** Les pages des formations : la fenêtre s'y replie, pour laisser lire le cours. */
const EN_FORMATION = ["/ia/cours"];
/** Les espaces de travail dont la zone de saisie occupe le bas de l'écran. */
const ESPACE_DE_SAISIE = ["/conversation", "/autopilot", "/discussions"];

function sous(chemin: string, prefixes: readonly string[]): boolean {
  return prefixes.some((p) => chemin === p || chemin.startsWith(`${p}/`));
}

export interface Donnees {
  avancee: Avancee;
  ids: string[];
  constats: Record<string, Constatation>;
}

async function lire(): Promise<Donnees | null> {
  const r = await fetch("/api/accompagnement", { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  const c = (await r.json().catch(() => null)) as (Donnees & { ferme?: boolean }) | null;
  if (!c || c.ferme || !c.avancee || !Array.isArray(c.ids)) return null;
  return { avancee: c.avancee, ids: c.ids, constats: c.constats ?? {} };
}

export function Accompagnement() {
  const { status } = useAuth();
  const chemin = usePathname() ?? "/";
  const dansLeProduit = sous(chemin, PRODUIT);

  const [donnees, setDonnees] = useState<Donnees | null>(null);
  /** Une visite guidée est à l'écran : la fenêtre s'efface. */
  const [visiteEnCours, setVisiteEnCours] = useState(false);
  const [enCours, setEnCours] = useState(false);
  /** Le guide de l'étape, pendant qu'il se montre sur l'écran. */
  const [guide, setGuide] = useState<Visite | null>(null);
  /** La page de formation où la personne a déplié la fenêtre (`EN_FORMATION`). */
  const [depliee, setDepliee] = useState<string | null>(null);
  const charge = useRef(false);

  // ── Première lecture, une fois connecté et dans le produit ────────────────
  //
  // Une fois la page servie : la fenêtre n'est pas ce que la personne vient
  // chercher, et ses comptes ne doivent pas passer devant la liste qu'elle
  // ouvre (ils interrogent le même logiciel de gestion).
  useEffect(() => {
    if (status !== "authenticated" || !dansLeProduit || charge.current) return;
    charge.current = true;
    let annule = false;
    const partir = () =>
      void lire().then((d) => {
        if (annule) return;
        setDonnees(d);
        annoncerDisponible(d !== null);
      });
    const inactif = typeof window.requestIdleCallback === "function";
    const t = inactif ? window.requestIdleCallback(partir, { timeout: 1500 }) : window.setTimeout(partir, 600);
    return () => {
      annule = true;
      charge.current = false;
      if (inactif) window.cancelIdleCallback(t);
      else window.clearTimeout(t);
    };
  }, [status, dansLeProduit]);

  useEffect(() => {
    if (status !== "unauthenticated") return;
    annoncerDisponible(false);
    const t = window.setTimeout(() => setDonnees(null), 0);
    return () => window.clearTimeout(t);
  }, [status]);

  const ids = useMemo(() => donnees?.ids ?? [], [donnees]);
  const constatees = useMemo(
    () => new Set(Object.entries(donnees?.constats ?? {}).filter(([, c]) => c.fait === true).map(([id]) => id)),
    [donnees],
  );
  const lectures = useMemo(() => new Set(ids.filter((id) => etapeParId(id)?.lecture)), [ids]);
  const courante = useMemo(() => (donnees ? etapeAMontrer(ids, donnees.avancee, constatees) : null), [donnees, ids, constatees]);

  // ── Un bouton : l'écran change tout de suite, le serveur suit ──────────────
  //
  // Plusieurs actions d'un clic (« Passer » puis aller à la suivante) : elles
  // s'appliquent dans l'ordre, chacune sur le résultat de la précédente, et
  // partent dans le même ordre.
  const agir = useCallback(
    async (...actions: ActionAccompagnement[]) => {
      if (!donnees) return;
      const avant = donnees;
      let apres: Avancee | null = avant.avancee;
      for (const a of actions) apres = apres && appliquer(apres, a, avant.ids, lectures);
      if (!apres) return;
      setDonnees({ ...avant, avancee: apres });
      setEnCours(true);
      try {
        let refuse = false;
        for (const action of actions) {
          const r = await fetch("/api/accompagnement", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(action),
          });
          if (!r.ok) {
            refuse = true;
            break;
          }
        }
        // Rouverte (après une pause ou « terminé ») : rien ne s'était compté
        // pendant ce temps. Refusé : la base fait foi. Dans les deux cas, on
        // relit tout.
        if (refuse || (avant.avancee.etat !== "ouvert" && apres.etat === "ouvert")) {
          const d = await lire();
          if (d) setDonnees(d);
        }
      } catch {
        /* hors ligne : l'écran garde le geste, la prochaine lecture tranchera */
      } finally {
        setEnCours(false);
      }
    },
    [donnees, lectures],
  );

  // ── Le menu le rouvre ─────────────────────────────────────────────────────
  useEffect(
    () =>
      surOuverture(() => {
        // Demandée explicitement (le menu, la carte des Formations) : dépliée,
        // même sur une page où elle se replie d'elle-même.
        setDepliee(window.location.pathname);
        void agir({ type: "reprendre" });
      }),
    [agir],
  );

  // ── Relire l'étape à l'écran : un changement de page, une écriture de l'assistant ─
  //
  // Une étape déjà constatée faite ne se relit pas : c'est acquis. (Un booléen,
  // pas l'ensemble : celui-ci est recréé à chaque lecture, et relancerait la
  // relecture qui l'a recréé.)
  const couranteConstatee = courante !== null && constatees.has(courante);
  const relire = useCallback(async () => {
    if (!courante || !etapeParId(courante)?.constat || couranteConstatee) return;
    const r = await fetch(`/api/accompagnement?constat=${encodeURIComponent(courante)}`, { cache: "no-store" }).catch(() => null);
    const c = r?.ok ? ((await r.json().catch(() => null)) as { constats?: Record<string, Constatation> } | null) : null;
    if (!c?.constats) return;
    // Le métier vient d'être choisi : il retire des écrans, et leurs étapes
    // avec eux. On relit le parcours entier, pas seulement l'étape.
    if (c.constats[courante]?.fait === true && etapeParId(courante)?.refaitLeParcours) {
      const d = await lire();
      if (d) return setDonnees(d);
    }
    setDonnees((d) => (d ? { ...d, constats: { ...d.constats, ...c.constats } } : d));
  }, [courante, couranteConstatee]);

  const etat = donnees?.avancee.etat;
  useEffect(() => {
    if (etat !== "ouvert") return;
    const t = window.setTimeout(() => void relire(), 400);
    return () => window.clearTimeout(t);
  }, [chemin, etat, relire]);

  useEffect(() => {
    const surEcriture = () => void relire();
    window.addEventListener(DONNEES_MODIFIEES, surEcriture);
    return () => window.removeEventListener(DONNEES_MODIFIEES, surEcriture);
  }, [relire]);

  // ── Une visite guidée à l'écran : on s'efface ─────────────────────────────
  useEffect(() => {
    const voir = () => setVisiteEnCours(document.body.querySelector(":scope > [data-visite-en-cours]") !== null);
    const t = window.setTimeout(voir, 0);
    const observateur = new MutationObserver(voir);
    observateur.observe(document.body, { childList: true });
    return () => {
      window.clearTimeout(t);
      observateur.disconnect();
    };
  }, []);

  // ── « Montrez-moi » : le guide, sur l'écran ────────────────────────────────
  //
  // Le moteur des visites guidées, son voile flouté et sa bulle. Il est rendu
  // ICI, hors de la fenêtre : celle-ci s'efface pendant qu'il montre (il porte
  // `data-visite-en-cours`), et le démonter avec elle couperait le guide.
  const guideEnCours = guide ? (
    <MoteurDeVisite
      visite={guide}
      directe
      surIssue={() => undefined}
      surFermeture={() => {
        setGuide(null);
        void relire();
      }}
    />
  ) : null;

  if (!donnees || !dansLeProduit || donnees.avancee.etat === "termine") return guideEnCours;

  // ── Pendant une formation, repliée ────────────────────────────────────────
  //
  // Dépliée, la fenêtre couvrait le texte du cours et ses exercices (vu sur un
  // vrai écran, le 19/10/2026). Sur les Formations, elle se montre en pastille ;
  // un clic la déplie, pour cette page seulement. Rien n'est enregistré : la
  // personne la retrouve ouverte ailleurs.
  const repliee = donnees.avancee.etat === "ouvert" && sous(chemin, EN_FORMATION) && depliee !== chemin;
  const affichees: Donnees = repliee ? { ...donnees, avancee: { ...donnees.avancee, etat: "pause" } } : donnees;

  return (
    <>
      {guideEnCours}
      {visiteEnCours ? null : (
        <FenetreAccompagnement
          donnees={affichees}
          position={sous(chemin, AVEC_COPILOTE) ? "copilote" : sous(chemin, ESPACE_DE_SAISIE) ? "saisie" : "coin"}
          enCours={enCours}
          onAgir={(...actions) => {
            if (repliee && actions.length === 1 && actions[0].type === "reprendre") setDepliee(chemin);
            else void agir(...actions);
          }}
          onGuide={(id) => setGuide(guideDe(id) ?? null)}
        />
      )}
    </>
  );
}

/**
 * Où la fenêtre se pose.
 *
 *   • `copilote` — au-dessus du bouton de l'assistant, qui occupe le coin ;
 *   • `saisie` — au-dessus d'une zone de saisie en bas d'écran ;
 *   • `coin` — dans le coin, rien n'y est ;
 *   • `statique` — à sa place dans la page : la planche de design.
 */
export type PositionFenetre = "copilote" | "saisie" | "coin" | "statique";

const POSITION: Record<PositionFenetre, string> = {
  copilote: "fixed z-40 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-20",
  saisie: "fixed z-40 bottom-28",
  coin: "fixed z-40 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-4",
  statique: "relative",
};

const POSITION_PASTILLE: Record<PositionFenetre, string> = {
  copilote: "fixed z-40 right-4 bottom-[calc(8.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-20",
  saisie: "fixed z-40 right-4 bottom-28",
  coin: "fixed z-40 right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-4",
  statique: "relative",
};

/**
 * La fenêtre elle-même : elle reçoit l'avancée et ce qui est constaté, et rend
 * chaque bouton à `onAgir`. Rien n'y est lu ni écrit — c'est ce qui permet de la
 * poser sur la planche de design, sans session.
 */
export function FenetreAccompagnement({
  donnees,
  position,
  enCours = false,
  onAgir,
  onGuide,
}: {
  donnees: Donnees;
  position: PositionFenetre;
  enCours?: boolean;
  onAgir: (...actions: ActionAccompagnement[]) => void;
  /** « Montrez-moi » : le guide de cette étape, sur l'écran. */
  onGuide: (etape: string) => void;
}) {
  const [vue, setVue] = useState<"etape" | "sommaire">("etape");
  const corps = useRef<HTMLDivElement>(null);
  const { avancee, ids, constats } = donnees;
  const constatees = useMemo(
    () => new Set(Object.entries(constats).filter(([, c]) => c.fait === true).map(([id]) => id)),
    [constats],
  );
  const courante = etapeAMontrer(ids, avancee, constatees);
  const etape = courante ? etapeParId(courante) : undefined;

  // Une nouvelle étape se lit depuis le haut.
  useEffect(() => {
    corps.current?.scrollTo({ top: 0 });
  }, [courante, vue]);

  if (!etape || !courante) return null;
  const agir = onAgir;
  const statique = position === "statique";
  const compte = progression(ids, avancee, constatees);
  const rang = ids.indexOf(courante);

  // ── En pause : une pastille, au-dessus du bouton de l'assistant ───────────
  if (avancee.etat === "pause") {
    return (
      <button
        type="button"
        onClick={() => agir({ type: "reprendre" })}
        aria-label={`Reprendre l'accompagnement — ${compte.faites} étapes faites sur ${compte.total}`}
        className={`${POSITION_PASTILLE[position]} flex items-center gap-2 rounded-full border border-line bg-surface py-2 pl-2.5 pr-3.5 text-xs font-semibold text-ink shadow-[0_8px_24px_rgba(16,24,40,0.16)] transition-colors hover:border-line-strong hover:bg-surface-2 print:hidden`}
      >
        <span className="grid size-6 place-items-center rounded-full bg-accent text-accent-ink">
          <Play className="size-3 fill-current" />
        </span>
        Reprendre l&apos;accompagnement
        <span className="font-mono text-[11px] text-ink-muted">
          {compte.faites}/{compte.total}
        </span>
      </button>
    );
  }

  const statut = statutDe(courante, avancee, constatees);
  const constat = constats[courante];
  const chapitre = chapitreDe(courante);
  const precedente = rang > 0 ? ids[rang - 1] : null;
  const suivante = etapeSuivante(ids, courante, avancee, constatees);
  const derniere = rang === ids.length - 1;

  return (
    <section
      role="dialog"
      aria-label="Accompagnement de la mise en route"
      className={`${POSITION[position]} flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_16px_48px_rgba(16,24,40,0.18)] animate-rise print:hidden ${
        statique ? "w-full max-w-[25rem] max-h-[36rem]" : "inset-x-2 max-h-[min(72dvh,36rem)] lg:inset-x-auto lg:right-4 lg:w-[25rem] lg:max-h-[calc(100dvh-7rem)]"
      }`}
    >
      {/* ── L'en-tête : où l'on en est, le sommaire, la pause ─────────────── */}
      <header className="border-b border-line px-4 pb-3 pt-3.5">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[11px] font-bold uppercase tracking-wider text-accent-strong">Accompagnement</p>
          <button
            type="button"
            onClick={() => setVue((v) => (v === "sommaire" ? "etape" : "sommaire"))}
            aria-pressed={vue === "sommaire"}
            title="Toutes les étapes"
            aria-label="Toutes les étapes"
            className={`grid size-8 place-items-center rounded-lg transition-colors ${
              vue === "sommaire" ? "bg-accent-soft text-accent-strong" : "text-ink-faint hover:bg-surface-hover hover:text-ink"
            }`}
          >
            <ListChecks className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => agir({ type: "pause" })}
            title="Mettre en pause — vous reprendrez où vous en êtes"
            aria-label="Mettre en pause"
            className="grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <Minus className="size-4" />
          </button>
        </div>
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={compte.total}
          aria-valuenow={compte.faites}
          aria-label={`${compte.faites} étapes faites sur ${compte.total}`}
        >
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(compte.faites / Math.max(1, compte.total)) * 100}%` }} />
        </div>
        <p className="mt-1.5 text-[11px] text-ink-muted">
          <span className="font-semibold text-ink">
            Étape {rang + 1} sur {ids.length}
          </span>{" "}
          · {compte.faites} faite{compte.faites > 1 ? "s" : ""}
          {compte.passees ? ` · ${compte.passees} passée${compte.passees > 1 ? "s" : ""}` : ""} · {compte.total - compte.faites - compte.passees} à faire
        </p>
      </header>

      <div ref={corps} className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
        {vue === "sommaire" ? (
          <Sommaire
            ids={ids}
            courante={courante}
            statut={(id) => statutDe(id, avancee, constatees)}
            onAller={(id) => {
              setVue("etape");
              agir({ type: "aller", etape: id });
            }}
          />
        ) : (
          <FicheDEtape
            etape={etape}
            chapitre={chapitre?.titre}
            statut={statut}
            constat={constat}
            manuelle={avancee.faites.includes(courante) && !constatees.has(courante)}
            onDefaire={() => agir({ type: "defaire", etape: courante })}
            guide={guideDe(courante) !== undefined}
            onGuide={() => onGuide(courante)}
          />
        )}
      </div>

      {/* ── Le pied : avancer, reculer, cocher ─────────────────────────────── */}
      {vue === "sommaire" ? (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={() => {
              setVue("etape");
              agir({ type: "recommencer" });
            }}
            className="text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
          >
            Recommencer depuis le début
          </button>
          <button
            type="button"
            onClick={() => agir({ type: "terminer" })}
            title="Il se rouvre depuis le menu, en haut à droite"
            className="text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
          >
            Je n&apos;en ai plus besoin
          </button>
        </footer>
      ) : (
        <footer className="flex items-center gap-1.5 border-t border-line px-3 py-2.5">
          <button
            type="button"
            disabled={!precedente || enCours}
            onClick={() => precedente && agir({ type: "aller", etape: precedente })}
            aria-label="Étape précédente"
            className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-30"
          >
            <ChevronLeft className="size-4" />
          </button>
          {statut === "a-faire" && !etape.lecture ? (
            <button
              type="button"
              disabled={enCours}
              onClick={() =>
                agir({ type: "passer", etape: courante }, ...(suivante ? [{ type: "aller" as const, etape: suivante }] : []))
              }
              className="rounded-lg px-2.5 py-2 text-xs font-semibold text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-40"
            >
              Passer
            </button>
          ) : null}
          <span className="flex-1" />
          {statut === "a-faire" && !etape.lecture ? (
            <button
              type="button"
              disabled={enCours}
              onClick={() =>
                agir({ type: "fait", etape: courante }, ...(suivante ? [{ type: "aller" as const, etape: suivante }] : []))
              }
              title="Pour ce que le logiciel ne peut pas vérifier seul"
              className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-line-strong hover:bg-surface-2 disabled:opacity-40"
            >
              <Check className="size-3.5" /> C&apos;est fait
            </button>
          ) : null}
          {derniere ? (
            <button
              type="button"
              disabled={enCours}
              onClick={() => agir({ type: "terminer" })}
              className="flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              Terminer
            </button>
          ) : (
            <button
              type="button"
              disabled={enCours || !suivante}
              onClick={() => suivante && agir({ type: "aller", etape: suivante })}
              className="flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-xs font-bold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
            >
              {enCours ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {rang === 0 && statut === "a-faire" ? "Commencer" : "Suivant"}
              <ChevronRight className="size-3.5" />
            </button>
          )}
        </footer>
      )}
    </section>
  );
}

function FicheDEtape({
  etape,
  chapitre,
  statut,
  constat,
  manuelle,
  onDefaire,
  guide,
  onGuide,
}: {
  etape: EtapeAccompagnement;
  chapitre?: string;
  statut: "faite" | "passee" | "a-faire";
  constat?: Constatation;
  manuelle: boolean;
  onDefaire: () => void;
  /** Un guide sur l'écran existe pour cette étape (`accompagnement-guides.ts`). */
  guide: boolean;
  onGuide: () => void;
}) {
  // Le détail se lit à la demande : la fenêtre montre ce qu'il faut faire, le
  // guide le fait faire sur l'écran (sa demande : « pas trop de texte »).
  const [details, setDetails] = useState(false);
  return (
    <article className="space-y-3">
      <div>
        {chapitre ? <p className="text-[11px] font-semibold text-ink-muted">{chapitre}</p> : null}
        <h2 className="mt-0.5 text-base font-bold leading-snug text-ink">{etape.titre}</h2>
        <EtatDeLEtape etape={etape} statut={statut} constat={constat} manuelle={manuelle} onDefaire={onDefaire} />
      </div>

      <p className="text-[13px] leading-relaxed text-ink">{etape.pourquoi}</p>

      {/* ── Le geste : « Montrez-moi » d'abord ─────────────────────────────── */}
      {guide ? (
        <button
          type="button"
          onClick={onGuide}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-ink transition-colors hover:bg-accent-hover"
        >
          <MousePointerClick className="size-4" /> Montrez-moi
        </button>
      ) : etape.ecran ? (
        <Link
          href={etape.ecran.href}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-ink transition-colors hover:bg-accent-hover"
        >
          <ArrowUpRight className="size-4" /> {etape.ecran.libelle}
        </Link>
      ) : null}

      {(guide && etape.ecran) || etape.importer ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {guide && etape.ecran ? (
            <Link href={etape.ecran.href} className="inline-flex items-center gap-1 text-xs font-semibold text-accent-strong hover:underline">
              <ArrowUpRight className="size-3.5" /> {etape.ecran.libelle}
            </Link>
          ) : null}
          {etape.importer ? (
            <Link
              href="/onboarding"
              title="Déposez un tableur ou un PDF : l'assistant en tire les fiches, vous validez"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-strong hover:underline"
            >
              <Upload className="size-3.5" /> Importer un fichier
            </Link>
          ) : null}
        </div>
      ) : null}

      {/* ── Le détail, replié ──────────────────────────────────────────────── */}
      {etape.gestes.length || etape.details?.length ? (
        <div className="border-t border-line pt-2.5">
          <button
            type="button"
            onClick={() => setDetails((d) => !d)}
            aria-expanded={details}
            className="inline-flex items-center gap-1 text-xs font-semibold text-ink-muted hover:text-ink"
          >
            <ChevronDown className={`size-3.5 transition-transform ${details ? "rotate-180" : ""}`} />
            {details ? "Moins de détails" : etape.lecture ? "Ce qu'il faut savoir" : "Plus de détails"}
          </button>
          {details ? (
            <div className="mt-2.5 space-y-3">
              <ol className="space-y-1.5">
                {etape.gestes.map((g, i) => (
                  <li key={i} className="flex gap-2.5 text-[12.5px] leading-relaxed text-ink">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-bold text-accent-strong">
                      {i + 1}
                    </span>
                    <span className="min-w-0">{g}</span>
                  </li>
                ))}
              </ol>
              {etape.details?.length ? (
                <ul className="space-y-1.5 rounded-xl border border-line bg-surface-2 px-3 py-2.5">
                  {etape.details.map((d, i) => (
                    <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-ink-muted">
                      <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-ink-faint" />
                      <span className="min-w-0">{d}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function EtatDeLEtape({
  etape,
  statut,
  constat,
  manuelle,
  onDefaire,
}: {
  etape: EtapeAccompagnement;
  statut: "faite" | "passee" | "a-faire";
  constat?: Constatation;
  manuelle: boolean;
  onDefaire: () => void;
}) {
  if (etape.lecture) return null;
  const annuler = (
    <button type="button" onClick={onDefaire} className="ml-1.5 font-semibold underline-offset-2 hover:underline">
      Annuler
    </button>
  );
  if (statut === "faite") {
    return (
      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-800" aria-live="polite">
        <CircleCheck className="size-3.5" />
        {manuelle ? <>Marquée comme faite{annuler}</> : <>Fait{constat?.detail ? ` · ${constat.detail}` : ""}</>}
      </p>
    );
  }
  if (statut === "passee") {
    return (
      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] font-semibold text-ink-muted">
        <CircleDashed className="size-3.5" /> Passée{annuler}
      </p>
    );
  }
  if (etape.constat && constat?.fait === null) {
    return <p className="mt-1.5 text-[11.5px] text-ink-faint">Impossible de vérifier pour le moment.</p>;
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800">
        <Circle className="size-3.5" /> À faire
      </span>
      {etape.constat ? <span className="text-[11.5px] text-ink-faint">Elle se cochera toute seule une fois faite.</span> : null}
    </div>
  );
}

function Sommaire({
  ids,
  courante,
  statut,
  onAller,
}: {
  ids: readonly string[];
  courante: string;
  statut: (id: string) => "faite" | "passee" | "a-faire";
  onAller: (id: string) => void;
}) {
  const presentes = new Set(ids);
  return (
    <nav aria-label="Toutes les étapes" className="space-y-4">
      {CHAPITRES.map((c) => {
        const etapes = c.etapes.filter((e) => presentes.has(e.id));
        if (etapes.length === 0) return null;
        return (
          <div key={c.id}>
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">{c.titre}</h3>
            <ul className="mt-1.5 space-y-0.5">
              {etapes.map((e) => {
                const s = statut(e.id);
                const ici = e.id === courante;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => onAller(e.id)}
                      aria-current={ici ? "step" : undefined}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors ${
                        ici ? "bg-accent-soft font-semibold text-accent-strong" : "text-ink hover:bg-surface-hover"
                      }`}
                    >
                      {s === "faite" ? (
                        <CircleCheck className="size-4 shrink-0 text-emerald-600" aria-label="Faite" />
                      ) : s === "passee" ? (
                        <CircleDashed className="size-4 shrink-0 text-ink-faint" aria-label="Passée" />
                      ) : (
                        <Circle className="size-4 shrink-0 text-ink-faint" aria-label="À faire" />
                      )}
                      <span className={`min-w-0 flex-1 ${s === "passee" ? "text-ink-muted" : ""}`}>{e.titre}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
