"use client";

import { useEffect, useRef, useState } from "react";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";
import { EcranParcours, type IdParcours } from "@/components/vitrine/ecrans-parcours";

/**
 * « Le système », en schéma interactif (23/10/2026).
 *
 * ── Pourquoi ────────────────────────────────────────────────────────────────
 *
 * Demande de Matthias : « un vrai schéma interactif » pour la section qui
 * disait « 12 logiciels, une base » avec, l'un sous l'autre, un chemin de devis
 * en pastilles, douze tuiles et deux écrans inclinés. La section affirmait que
 * tout partage la même base ; le schéma le MONTRE : la base au centre, ses cinq
 * familles de données, les douze logiciels autour, reliés à ce qu'ils utilisent.
 * On survole un logiciel, ses liens s'allument ; on survole une donnée, on voit
 * qui s'en sert. Trois parcours rejouent le chemin d'un devis, une heure pointée
 * et une facture en retard, chacun avec son vrai écran.
 *
 * ── Ce qui est vrai, et d'où ça vient ───────────────────────────────────────
 *
 * Chaque lien et chaque phrase reprend le catalogue relu de `config/vitrine.ts`
 * (`LOGICIELS[].detail` et `points`) : un lien qui n'y est pas écrit ne se
 * dessine pas. La Conversation IA n'a AUCUN lien, et le dit : elle ne lit pas
 * les dossiers de l'entreprise (note du 16/10/2026 dans le catalogue).
 *
 * ── Le mouvement ────────────────────────────────────────────────────────────
 *
 * L'état d'arrivée est complet et lisible : la base, les douze logiciels, le
 * premier parcours à sa première étape. Les parcours ne défilent seuls que
 * visibles à l'écran ; une barre sous l'étape dit que ça avance. Un clic
 * arrête le défilement, qui reprend seul quinze secondes plus tard — il n'y a
 * plus de bouton lecture (23/10/2026 : « le bouton play ne sert à rien », il
 * ne faisait bouger que le schéma, hors de l'écran). Chaque étape a son écran,
 * dans l'état du logiciel à ce moment-là (`ecrans-parcours.tsx`).
 * `prefers-reduced-motion` : ni défilement, ni point qui court sur le lien,
 * et les écrans s'affichent directement dans leur état final.
 */

type IdDonnee = "clients" | "devis" | "messages" | "salaries" | "projets";

const DONNEES: Array<{ id: IdDonnee; libelle: string }> = [
  { id: "clients", libelle: "Clients et interlocuteurs" },
  { id: "devis", libelle: "Devis, factures, écritures" },
  { id: "messages", libelle: "E-mails rattachés" },
  { id: "salaries", libelle: "Salariés et présences" },
  { id: "projets", libelle: "Projets, tâches et temps" },
];

interface Noeud {
  id: string;
  cote: "g" | "d";
  rang: number;
  liens: IdDonnee[];
  /** Ce qu'il fait dans la base, en une phrase — reprise du catalogue. */
  phrase: string;
}

const NOEUDS: Noeud[] = [
  { id: "crm", cote: "g", rang: 0, liens: ["clients"], phrase: "Crée les entreprises et leurs interlocuteurs : la facturation les connaît déjà." },
  { id: "marketseek", cote: "g", rang: 1, liens: ["clients", "devis"], phrase: "Confronte l'étude de marché à ce que disent vos ventes, dans le CRM et l'ERP." },
  { id: "erp", cote: "g", rang: 2, liens: ["clients", "devis", "messages"], phrase: "Fait du devis une facture sans rien retaper, l'envoie de votre adresse, et tient l'export FEC." },
  { id: "growth", cote: "g", rang: 3, liens: ["clients", "devis", "messages"], phrase: "Relance les devis sans réponse depuis votre boîte ; un devis accepté arrête la séquence." },
  { id: "mail", cote: "g", rang: 4, liens: ["messages", "clients", "devis"], phrase: "Range chaque échange avec le client et le document qu'il concerne." },
  { id: "conversation", cote: "g", rang: 5, liens: [], phrase: "Ne lit pas vos dossiers : elle répond à vos questions, le web seulement si vous le demandez." },
  { id: "autopilot", cote: "d", rang: 0, liens: ["devis", "messages"], phrase: "Trouve les factures en retard dans vos vraies factures, et prévient depuis une boîte de l'entreprise." },
  { id: "rh", cote: "d", rang: 1, liens: ["salaries"], phrase: "Tient les fiches salariés ; les présences y arrivent chaque nuit depuis la borne." },
  { id: "pointage", cote: "d", rang: 2, liens: ["salaries", "projets"], phrase: "Envoie les présences aux RH, et les temps de production dans la feuille de temps du projet." },
  { id: "projets", cote: "d", rang: 3, liens: ["projets", "salaries"], phrase: "Tient les projets, les tâches et les feuilles de temps de chaque salarié." },
  { id: "sessions", cote: "d", rang: 4, liens: ["projets"], phrase: "Une action décidée en réunion devient une tâche du projet, d'un clic." },
  { id: "discussions", cote: "d", rang: 5, liens: ["projets"], phrase: "Chaque discussion se rattache à un projet, avec les personnes choisies." },
];

interface Parcours {
  id: IdParcours;
  titre: string;
  etapes: Array<{ noeud: string; donnee: IdDonnee; texte: string }>;
}

const PARCOURS: Parcours[] = [
  {
    id: "devis",
    titre: "Le chemin d'un devis",
    etapes: [
      { noeud: "crm", donnee: "clients", texte: "Atelier du Pont est créé une fois, dans le CRM." },
      { noeud: "erp", donnee: "clients", texte: "Le devis SAL-QTN-2026-00014 reprend le client, sans rien retaper." },
      { noeud: "erp", donnee: "devis", texte: "Accepté, il devient une facture d'un clic." },
      { noeud: "erp", donnee: "messages", texte: "La facture part de votre propre adresse, PDF joint." },
      { noeud: "erp", donnee: "devis", texte: "Les écritures sont passées ; l'export FEC les reprend telles quelles." },
    ],
  },
  {
    id: "borne",
    titre: "Une heure pointée",
    etapes: [
      { noeud: "pointage", donnee: "salaries", texte: "À la borne, un code de 2 à 6 chiffres — ni clavier, ni session." },
      { noeud: "rh", donnee: "salaries", texte: "La présence arrive dans les RH, chaque nuit." },
      { noeud: "pointage", donnee: "projets", texte: "Le temps de production va dans la feuille de temps du projet." },
    ],
  },
  {
    id: "relance",
    titre: "Une facture en retard",
    etapes: [
      { noeud: "erp", donnee: "devis", texte: "Une facture dépasse son échéance." },
      { noeud: "autopilot", donnee: "devis", texte: "Le lundi à 8 h, l'alerte la trouve dans vos vraies factures." },
      { noeud: "autopilot", donnee: "messages", texte: "Le message part d'une boîte de l'entreprise, avec vos droits — jamais un de plus." },
    ],
  },
];

// ── La géométrie du schéma, dans un repère de 1080 × 600 ──────────────────
const L = 1080;
const H = 600;
const NOEUD_L = 212;
const NOEUD_H = 48;
const X_GAUCHE = 28;
const X_DROITE = L - 28 - NOEUD_L;
const yNoeud = (rang: number) => 75 + rang * 90;
const BASE = { x: 382, y: 118, l: 316, h: 386 };
const PUCE = { x: 402, l: 276, h: 42 };
const yPuce = (i: number) => 196 + i * 58;
const indexDonnee = (id: IdDonnee) => DONNEES.findIndex((d) => d.id === id);

function chemin(n: Noeud, d: IdDonnee): string {
  const y1 = yNoeud(n.rang);
  const y2 = yPuce(indexDonnee(d));
  if (n.cote === "g") {
    const x1 = X_GAUCHE + NOEUD_L;
    const x2 = PUCE.x;
    const m = (x1 + x2) / 2;
    return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`;
  }
  const x1 = X_DROITE;
  const x2 = PUCE.x + PUCE.l;
  const m = (x1 + x2) / 2;
  return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`;
}

const pc = (v: number, sur: number) => `${(v / sur) * 100}%`;

/** L'icône du logiciel, à la couleur du produit. */
function Pastille({ n }: { n: Noeud }) {
  const Icone = ICONES_LOGICIELS[n.id];
  return (
    <span className={`grid size-7 shrink-0 place-items-center rounded-lg text-white ${degradeDe(n.id)}`}>
      {Icone ? <Icone className="size-3.5" strokeWidth={2.2} /> : null}
    </span>
  );
}

type Survol = { type: "noeud"; id: string } | { type: "donnee"; id: IdDonnee } | null;

/** Le temps de lire une étape et de voir son geste se jouer à l'écran. */
const DUREE_ETAPE_MS = 5200;
/** Après un clic, le défilement reprend seul au bout de ce délai. */
const REPRISE_MS = 15_000;

export function SystemeInteractif({
  noms,
}: {
  /** Les noms courts des logiciels, lus dans le catalogue côté serveur. */
  noms: Record<string, string>;
}) {
  const [survol, setSurvol] = useState<Survol>(null);
  const [parcours, setParcours] = useState(0);
  const [etape, setEtape] = useState(0);
  const [lecture, setLecture] = useState(true);
  const [calme, setCalme] = useState(false);
  // Ce qu'on observe, c'est le bloc des parcours : c'est là que l'écran bouge.
  const boite = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const reprise = useRef(0);

  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const lire = () => setCalme(m.matches);
    lire();
    m.addEventListener("change", lire);
    const el = boite.current;
    if (!el) return () => m.removeEventListener("change", lire);
    const vue = new IntersectionObserver(([e]) => setVisible(e?.isIntersecting ?? false), { threshold: 0.4 });
    vue.observe(el);
    return () => {
      m.removeEventListener("change", lire);
      vue.disconnect();
      window.clearTimeout(reprise.current);
    };
  }, []);

  // Les parcours défilent seuls : visibles, sans survol, sans demande de calme.
  useEffect(() => {
    if (!lecture || calme || !visible || survol) return;
    const t = window.setTimeout(() => {
      const p = PARCOURS[parcours];
      if (etape < p.etapes.length - 1) setEtape(etape + 1);
      else {
        setParcours((parcours + 1) % PARCOURS.length);
        setEtape(0);
      }
    }, DUREE_ETAPE_MS);
    return () => window.clearTimeout(t);
  }, [lecture, calme, visible, survol, parcours, etape]);

  /** Un clic arrête le défilement, qui reprend seul un peu plus tard. */
  const interrompre = () => {
    setLecture(false);
    window.clearTimeout(reprise.current);
    reprise.current = window.setTimeout(() => setLecture(true), REPRISE_MS);
  };
  const defile = lecture && !calme && visible && !survol;

  const pas = PARCOURS[parcours].etapes[etape];

  // Ce qui s'allume : le survol d'abord, l'étape du parcours sinon.
  const lienActif = (n: Noeud, d: IdDonnee) => {
    if (survol?.type === "noeud") return survol.id === n.id;
    if (survol?.type === "donnee") return survol.id === d;
    return pas.noeud === n.id && pas.donnee === d;
  };
  const noeudActif = (n: Noeud) => {
    if (survol?.type === "noeud") return survol.id === n.id;
    if (survol?.type === "donnee") return n.liens.includes(survol.id);
    return pas.noeud === n.id;
  };
  const donneeActive = (d: IdDonnee) => {
    if (survol?.type === "noeud") return NOEUDS.find((n) => n.id === survol.id)?.liens.includes(d) ?? false;
    if (survol?.type === "donnee") return survol.id === d;
    return pas.donnee === d;
  };

  const legende = (() => {
    if (survol?.type === "noeud") {
      const n = NOEUDS.find((x) => x.id === survol.id);
      return n ? { titre: noms[n.id] ?? n.id, texte: n.phrase } : null;
    }
    if (survol?.type === "donnee") {
      const d = DONNEES.find((x) => x.id === survol.id);
      const qui = NOEUDS.filter((n) => n.liens.includes(survol.id)).map((n) => noms[n.id] ?? n.id);
      const liste = qui.length > 1 ? `${qui.slice(0, -1).join(", ")} et ${qui[qui.length - 1]}` : qui.join("");
      return d ? { titre: d.libelle, texte: `Une seule fois dans la base, pour ${liste}.` } : null;
    }
    return { titre: PARCOURS[parcours].titre, texte: pas.texte };
  })();

  const choisirParcours = (i: number) => {
    interrompre();
    setParcours(i);
    setEtape(0);
  };
  const choisirEtape = (i: number) => {
    interrompre();
    setEtape(i);
  };

  return (
    <div>
      {/* ── Le schéma, sur ordinateur ──────────────────────────────────────── */}
      <div
        role="group"
        aria-label="Schéma : les douze logiciels autour d'une base commune. Survolez ou sélectionnez un logiciel ou une donnée."
        className="relative mx-auto hidden w-full max-w-[1080px] lg:block"
        style={{ aspectRatio: `${L} / ${H}` }}
        onMouseLeave={() => setSurvol(null)}
      >
        <svg viewBox={`0 0 ${L} ${H}`} className="absolute inset-0 size-full" aria-hidden>
          {NOEUDS.flatMap((n) =>
            n.liens.map((d) => {
              const actif = lienActif(n, d);
              return (
                <path
                  key={`${n.id}-${d}`}
                  d={chemin(n, d)}
                  fill="none"
                  stroke={actif ? "var(--color-accent)" : "var(--color-line-strong)"}
                  strokeWidth={actif ? 1.8 : 1}
                  strokeDasharray={actif ? undefined : "4 4"}
                  opacity={actif ? 1 : 0.55}
                  className="transition-[stroke,opacity] duration-300"
                />
              );
            }),
          )}
          {/* Le point qui court sur le lien de l'étape en cours. */}
          {!calme && !survol
            ? (() => {
                const n = NOEUDS.find((x) => x.id === pas.noeud);
                if (!n) return null;
                return (
                  <circle key={`${parcours}-${etape}`} r="4.5" fill="var(--color-accent)">
                    <animateMotion dur="1.6s" repeatCount="indefinite" path={chemin(n, pas.donnee)} />
                  </circle>
                );
              })()
            : null}
        </svg>

        {/* La base */}
        <div
          className="absolute rounded-3xl border border-line-strong bg-surface shadow-[var(--shadow-carte)]"
          style={{ left: pc(BASE.x, L), top: pc(BASE.y, H), width: pc(BASE.l, L), height: pc(BASE.h, H) }}
        >
          <div className="px-5 pt-4">
            <p className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint">UNE BASE</p>
            <p className="mt-1 text-[13px] leading-snug text-ink-muted">Ce qui est saisi ici sert partout.</p>
          </div>
        </div>
        {DONNEES.map((d, i) => {
          const actif = donneeActive(d.id);
          return (
            <button
              key={d.id}
              type="button"
              aria-pressed={survol?.type === "donnee" && survol.id === d.id}
              onMouseEnter={() => setSurvol({ type: "donnee", id: d.id })}
              onFocus={() => setSurvol({ type: "donnee", id: d.id })}
              onBlur={() => setSurvol(null)}
              onClick={interrompre}
              className={`absolute flex items-center gap-2.5 rounded-xl border px-3 text-left text-[13px] transition-colors duration-300 ${
                actif
                  ? "border-[var(--color-accent)] bg-[color-mix(in_oklab,var(--color-accent)_7%,var(--color-surface))] text-ink"
                  : "border-line bg-canvas text-ink-muted hover:text-ink"
              }`}
              style={{ left: pc(PUCE.x, L), top: pc(yPuce(i) - PUCE.h / 2, H), width: pc(PUCE.l, L), height: pc(PUCE.h, H) }}
            >
              <span
                className={`size-2 shrink-0 rounded-full transition-colors ${actif ? "bg-[var(--color-accent)]" : "bg-line-strong"}`}
              />
              {d.libelle}
            </button>
          );
        })}

        {/* Les douze logiciels */}
        {NOEUDS.map((n) => {
          const actif = noeudActif(n);
          const quelqueChose = survol !== null;
          return (
            <button
              key={n.id}
              type="button"
              aria-pressed={survol?.type === "noeud" && survol.id === n.id}
              aria-label={`${noms[n.id] ?? n.id} : ${n.phrase}`}
              onMouseEnter={() => setSurvol({ type: "noeud", id: n.id })}
              onFocus={() => setSurvol({ type: "noeud", id: n.id })}
              onBlur={() => setSurvol(null)}
              onClick={interrompre}
              className={`absolute flex items-center gap-2.5 rounded-2xl border bg-surface px-2.5 text-left text-[13.5px] font-medium text-ink transition-[opacity,border-color,box-shadow] duration-300 ${
                actif
                  ? "border-[var(--color-accent)] shadow-[var(--shadow-carte-hover)]"
                  : `border-line ${quelqueChose ? "opacity-45" : ""}`
              } ${n.liens.length === 0 ? "border-dashed" : ""}`}
              style={{
                left: pc(n.cote === "g" ? X_GAUCHE : X_DROITE, L),
                top: pc(yNoeud(n.rang) - NOEUD_H / 2, H),
                width: pc(NOEUD_L, L),
                height: pc(NOEUD_H, H),
              }}
            >
              <Pastille n={n} />
              <span className="min-w-0 truncate">{noms[n.id] ?? n.id}</span>
            </button>
          );
        })}
      </div>

      {/* ── Le schéma, au téléphone : la base, puis les logiciels en pastilles ── */}
      <div className="lg:hidden">
        <div className="rounded-3xl border border-line-strong bg-surface p-4">
          <p className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint">UNE BASE</p>
          <ul className="mt-3 grid gap-2">
            {DONNEES.map((d) => {
              const actif = donneeActive(d.id);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    aria-pressed={survol?.type === "donnee" && survol.id === d.id}
                    onClick={() => {
                      interrompre();
                      setSurvol(survol?.type === "donnee" && survol.id === d.id ? null : { type: "donnee", id: d.id });
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13.5px] transition-colors ${
                      actif
                        ? "border-[var(--color-accent)] bg-[color-mix(in_oklab,var(--color-accent)_7%,var(--color-surface))] text-ink"
                        : "border-line bg-canvas text-ink-muted"
                    }`}
                  >
                    <span className={`size-2 shrink-0 rounded-full ${actif ? "bg-[var(--color-accent)]" : "bg-line-strong"}`} />
                    {d.libelle}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {NOEUDS.map((n) => {
            const actif = noeudActif(n);
            return (
              <li key={n.id}>
                <button
                  type="button"
                  aria-pressed={survol?.type === "noeud" && survol.id === n.id}
                  onClick={() => {
                    interrompre();
                    setSurvol(survol?.type === "noeud" && survol.id === n.id ? null : { type: "noeud", id: n.id });
                  }}
                  className={`flex w-full items-center gap-2 rounded-xl border bg-surface p-2 text-left text-[12.5px] font-medium text-ink transition-[opacity,border-color] ${
                    actif ? "border-[var(--color-accent)]" : `border-line ${survol ? "opacity-45" : ""}`
                  }`}
                >
                  <Pastille n={n} />
                  <span className="min-w-0 truncate">{noms[n.id] ?? n.id}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* ── La phrase de ce qui est allumé ─────────────────────────────────── */}
      <p aria-live="polite" className="mx-auto mt-6 min-h-[3rem] max-w-2xl text-center text-[15px] leading-relaxed text-ink-muted">
        {legende ? (
          <>
            <span className="font-medium text-ink">{legende.titre}</span>
            <span className="mx-2 text-ink-faint">—</span>
            {legende.texte}
          </>
        ) : null}
      </p>

      {/* ── Les trois parcours, et l'écran qui va avec ─────────────────────── */}
      <div ref={boite} className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-10">
        <div>
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Parcours">
            {PARCOURS.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={i === parcours}
                onClick={() => choisirParcours(i)}
                className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                  i === parcours ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink-muted hover:text-ink"
                }`}
              >
                {p.titre}
              </button>
            ))}
          </div>
          <p className="mt-5 px-3 text-[12.5px] tabular-nums text-ink-faint">
            Étape {etape + 1} sur {PARCOURS[parcours].etapes.length}
            <span className="text-ink-faint/80"> · cliquez une étape pour la revoir</span>
          </p>
          <ol className="mt-2 space-y-1.5">
            {PARCOURS[parcours].etapes.map((e, i) => {
              const ici = i === etape && !survol;
              const fait = i < etape;
              return (
                <li key={`${PARCOURS[parcours].id}-${i}`}>
                  <button
                    type="button"
                    onClick={() => choisirEtape(i)}
                    aria-current={i === etape ? "step" : undefined}
                    className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      ici ? "bg-surface shadow-[var(--shadow-carte)]" : "hover:bg-surface/60"
                    }`}
                  >
                    <span
                      className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border text-[10.5px] font-medium tabular-nums ${
                        ici
                          ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
                          : fait
                            ? "border-[var(--color-accent)] text-[var(--color-accent-strong)]"
                            : "border-line-strong text-ink-faint"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[14px] leading-snug ${ici ? "text-ink" : "text-ink-muted"}`}>
                        {e.texte}
                      </span>
                      {/* L'avancement de l'étape : il dit que ça défile, et quand ça change. */}
                      {ici && defile ? (
                        <span className="mt-2 block h-0.5 overflow-hidden rounded-full bg-line">
                          <span
                            key={`${parcours}-${etape}`}
                            className="systeme-progression block h-full rounded-full bg-[var(--color-accent)]"
                            style={{ animationDuration: `${DUREE_ETAPE_MS}ms` }}
                          />
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="hidden min-w-0 sm:block sm:min-h-[420px]">
          <div key={`${parcours}-${etape}`} className="systeme-ecran">
            <EcranParcours parcours={PARCOURS[parcours].id} etape={etape} />
          </div>
        </div>
      </div>
    </div>
  );
}
