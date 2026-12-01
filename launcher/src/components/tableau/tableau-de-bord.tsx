"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  Clock,
  Coins,
  FileSpreadsheet,
  Gauge,
  Globe,
  GripVertical,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  PieChart,
  Plus,
  RotateCcw,
  Settings2,
  StickyNote,
  Trash2,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  COLONNES,
  MODELES,
  RANGEES_MAX,
  adresseIntegrable,
  deplacer,
  dispositionDOrigine,
  normaliserDisposition,
  nouvelId,
  type Bloc,
  type CleSerie,
  type Disposition,
  type FormeGraphique,
} from "@/lib/tableau/disposition";
import { DEFINITIONS_SERIES } from "@/lib/tableau/series-calcul";
import { lireCsv, enTableau } from "@/lib/tableau/import";
import { ContenuBloc, type Payload } from "@/components/tableau/blocs";

/**
 * Le tableau de bord, composé par chacun (26/10/2026).
 *
 * Deux états : la LECTURE (les blocs, rien d'autre ; une note s'écrit quand
 * même directement), et la MODIFICATION (« Modifier le tableau ») : chaque bloc
 * porte sa poignée pour le déplacer, sa poignée d'angle pour l'agrandir, ses
 * réglages et sa corbeille ; « Ajouter un bloc » et « Modèles » s'ouvrent dans
 * un panneau. Chaque changement s'enregistre seul, une seconde après.
 *
 * ⚠️  La grille compte 4 colonnes sur grand écran, 2 sur tablette, 1 sur
 *     téléphone : un bloc de 3 colonnes en prend 2 sur tablette. La disposition
 *     garde la largeur voulue, l'écran la ramène à ce qu'il peut montrer.
 */

const HAUTEUR_RANGEE = 150;
const ECART = 16;

type Enregistrement = "rien" | "en_cours" | "fait" | "erreur";

export function TableauDeBord() {
  const [data, setData] = useState<Payload | null>(null);
  const [disposition, setDisposition] = useState<Disposition | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [edition, setEdition] = useState(false);
  const [panneau, setPanneau] = useState<null | "ajouter" | "modeles">(null);
  const [reglage, setReglage] = useState<string | null>(null);
  const [etat, setEtat] = useState<Enregistrement>("rien");
  const [cols, setCols] = useState(COLONNES);
  const [glisse, setGlisse] = useState<number | null>(null);
  const grille = useRef<HTMLDivElement>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Chargement ─────────────────────────────────────────────────────────
  useEffect(() => {
    let vivant = true;
    (async () => {
      try {
        const [r1, r2] = await Promise.all([
          fetch("/api/dashboard", { cache: "no-store" }),
          fetch("/api/dashboard/disposition", { cache: "no-store" }),
        ]);
        if (!r1.ok) {
          const b = (await r1.json().catch(() => null)) as { message?: string } | null;
          throw new Error(b?.message ?? `Le serveur a répondu ${r1.status}.`);
        }
        const p = (await r1.json()) as Payload;
        const d = r2.ok ? ((await r2.json()) as { disposition: unknown }).disposition : null;
        if (!vivant) return;
        setData(p);
        const groupes = [...new Set(p.metrics.map((m) => m.groupe))];
        setDisposition(d ? normaliserDisposition(d) : dispositionDOrigine(groupes));
      } catch (e) {
        if (vivant) setErreur(e instanceof Error ? e.message : "Indicateurs indisponibles.");
      }
    })();
    return () => {
      vivant = false;
    };
  }, []);

  // ── Combien de colonnes l'écran peut montrer ──────────────────────────
  useEffect(() => {
    const el = grille.current;
    if (!el) return;
    const mesurer = () => {
      const w = el.clientWidth;
      setCols(w >= 900 ? 4 : w >= 560 ? 2 : 1);
    };
    mesurer();
    const ro = new ResizeObserver(mesurer);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  // ── Enregistrer, une seconde après le dernier geste ───────────────────
  const enregistrer = useCallback((d: Disposition) => {
    if (minuteur.current) clearTimeout(minuteur.current);
    setEtat("en_cours");
    minuteur.current = setTimeout(async () => {
      try {
        const r = await fetch("/api/dashboard/disposition", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ disposition: d }),
        });
        setEtat(r.ok ? "fait" : "erreur");
      } catch {
        setEtat("erreur");
      }
    }, 900);
  }, []);

  const changer = useCallback(
    (f: (d: Disposition) => Disposition) => {
      setDisposition((d) => {
        if (!d) return d;
        const n = f(d);
        enregistrer(n);
        return n;
      });
    },
    [enregistrer],
  );

  const majBloc = (b: Bloc) => changer((d) => ({ ...d, blocs: d.blocs.map((x) => (x.id === b.id ? b : x)) }));
  const retirer = (id: string) => changer((d) => ({ ...d, blocs: d.blocs.filter((x) => x.id !== id) }));
  const ajouter = (b: Bloc) => {
    changer((d) => ({ ...d, blocs: [...d.blocs, b] }));
    setPanneau(null);
    setEdition(true);
    requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
  };

  async function revenirALOrigine() {
    if (!data) return;
    await fetch("/api/dashboard/disposition", { method: "DELETE" }).catch(() => {});
    setDisposition(dispositionDOrigine([...new Set(data.metrics.map((m) => m.groupe))]));
    setPanneau(null);
    setEtat("fait");
  }

  // ── Redimensionner à la poignée d'angle ───────────────────────────────
  function commencerRedimension(e: React.PointerEvent, b: Bloc) {
    e.preventDefault();
    e.stopPropagation();
    const el = grille.current;
    if (!el) return;
    const colonne = (el.clientWidth - ECART * (cols - 1)) / cols + ECART;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const l0 = Math.min(b.l, cols);
    const h0 = b.h;
    const bouger = (ev: PointerEvent) => {
      const l = Math.max(1, Math.min(cols, Math.round(l0 + (ev.clientX - x0) / colonne)));
      const h = Math.max(1, Math.min(RANGEES_MAX, Math.round(h0 + (ev.clientY - y0) / (HAUTEUR_RANGEE + ECART))));
      setDisposition((d) => (d ? { ...d, blocs: d.blocs.map((x) => (x.id === b.id ? { ...x, l: cols < COLONNES && l === cols ? Math.max(x.l, l) : l, h } : x)) } : d));
    };
    const finir = () => {
      window.removeEventListener("pointermove", bouger);
      window.removeEventListener("pointerup", finir);
      setDisposition((d) => {
        if (d) enregistrer(d);
        return d;
      });
    };
    window.addEventListener("pointermove", bouger);
    window.addEventListener("pointerup", finir);
  }

  if (erreur) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-line bg-danger-soft p-4 text-sm text-danger">
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <p>{erreur}</p>
      </div>
    );
  }
  if (!data || !disposition) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" />
        Chargement de vos indicateurs…
      </div>
    );
  }

  const estDirigeant = data.role === "manager";
  // En lecture, un indicateur que la personne ne peut pas voir ne laisse pas de trou.
  const visibles = disposition.blocs.filter(
    (b) =>
      edition ||
      (b.type === "indicateur" ? data.metrics.some((m) => m.key === b.cle) : b.type === "groupe" ? data.metrics.some((m) => m.groupe === b.groupe) : true),
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">{estDirigeant ? "Tableau de bord" : "Mon activité"}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {data.tenantName} · {data.planLabel}
            {estDirigeant ? "" : " · vue collaborateur"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-ink-faint" aria-live="polite">
            {etat === "en_cours" ? "Enregistrement…" : etat === "fait" ? "Enregistré" : etat === "erreur" ? "Non enregistré : réessayez" : ""}
          </span>
          {edition ? (
            <>
              <BoutonOutil icone={Plus} onClick={() => setPanneau("ajouter")}>Ajouter un bloc</BoutonOutil>
              <BoutonOutil icone={LayoutTemplate} onClick={() => setPanneau("modeles")}>Modèles</BoutonOutil>
              <button
                type="button"
                onClick={() => {
                  setEdition(false);
                  setReglage(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-accent-hover"
              >
                <Check className="size-4" /> Terminé
              </button>
            </>
          ) : (
            <BoutonOutil icone={LayoutGrid} onClick={() => setEdition(true)}>Modifier le tableau</BoutonOutil>
          )}
        </div>
      </header>

      {edition ? (
        <p className="rounded-xl bg-surface-2 px-4 py-2.5 text-xs text-ink-muted">
          Faites glisser un bloc par sa poignée pour le déplacer, tirez son coin pour l&apos;agrandir. Tout s&apos;enregistre seul.
        </p>
      ) : null}

      <div
        ref={grille}
        className="grid gap-4"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: `${HAUTEUR_RANGEE}px`, gridAutoFlow: "row dense" }}
      >
        {visibles.map((b) => {
          const i = disposition.blocs.indexOf(b);
          return (
            <div
              key={b.id}
              className={`relative min-w-0 ${edition ? "rounded-2xl ring-2 ring-transparent transition-shadow hover:ring-accent/40" : ""} ${glisse === i ? "opacity-40" : ""}`}
              style={{ gridColumn: `span ${Math.min(b.l, cols)}`, gridRow: `span ${b.h}` }}
              onDragOver={(e) => {
                if (glisse !== null) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (glisse !== null && glisse !== i) changer((d) => ({ ...d, blocs: deplacer(d.blocs, glisse, i) }));
                setGlisse(null);
              }}
            >
              <ContenuBloc bloc={b} data={data} edition={edition} onChange={majBloc} />

              {edition ? (
                <>
                  <div className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-lg border border-line bg-surface/95 p-0.5 shadow-sm backdrop-blur">
                    <span
                      draggable
                      onDragStart={(e) => {
                        setGlisse(i);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => setGlisse(null)}
                      className="cursor-grab rounded-md p-1 text-ink-muted hover:bg-surface-2 active:cursor-grabbing"
                      title="Déplacer"
                      aria-label="Déplacer le bloc"
                    >
                      <GripVertical className="size-3.5" />
                    </span>
                    <IconeBouton icone={ArrowLeft} titre="Avancer" onClick={() => changer((d) => ({ ...d, blocs: deplacer(d.blocs, i, i - 1) }))} />
                    <IconeBouton icone={ArrowRight} titre="Reculer" onClick={() => changer((d) => ({ ...d, blocs: deplacer(d.blocs, i, i + 1) }))} />
                    {["graphique", "tableau", "integration", "note"].includes(b.type) ? (
                      <IconeBouton icone={Settings2} titre="Régler" onClick={() => setReglage(reglage === b.id ? null : b.id)} />
                    ) : null}
                    <IconeBouton icone={Trash2} titre="Retirer" onClick={() => retirer(b.id)} danger />
                  </div>
                  <div className="absolute bottom-2 left-2 z-10 flex gap-0.5 rounded-lg border border-line bg-surface/95 p-0.5 text-[10px] shadow-sm">
                    {[1, 2, 3, 4].slice(0, cols).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => majBloc({ ...b, l })}
                        className={`rounded-md px-1.5 py-0.5 font-medium ${Math.min(b.l, cols) === l ? "bg-accent text-white" : "text-ink-muted hover:bg-surface-2"}`}
                        title={`${l} colonne${l > 1 ? "s" : ""}`}
                      >
                        {l === cols ? "Plein" : `${l}/${cols}`}
                      </button>
                    ))}
                  </div>
                  <span
                    onPointerDown={(e) => commencerRedimension(e, b)}
                    className="absolute bottom-1 right-1 z-10 grid size-5 cursor-nwse-resize place-items-center rounded-md bg-accent text-white shadow"
                    title="Tirer pour agrandir"
                    aria-label="Agrandir le bloc"
                  >
                    <svg viewBox="0 0 10 10" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M9 3L3 9M9 6L6 9" /></svg>
                  </span>
                  {reglage === b.id ? <Reglages bloc={b} onChange={majBloc} onFermer={() => setReglage(null)} /> : null}
                </>
              ) : null}
            </div>
          );
        })}

        {edition ? (
          <button
            type="button"
            onClick={() => setPanneau("ajouter")}
            className="grid place-items-center rounded-2xl border-2 border-dashed border-line text-sm font-medium text-ink-muted transition-colors hover:border-accent hover:text-accent"
            style={{ gridColumn: "span 1", gridRow: "span 1" }}
          >
            <span className="inline-flex items-center gap-1.5"><Plus className="size-4" /> Ajouter un bloc</span>
          </button>
        ) : null}
      </div>

      {panneau === "ajouter" ? <PanneauAjout data={data} onAjouter={ajouter} onFermer={() => setPanneau(null)} /> : null}
      {panneau === "modeles" ? (
        <PanneauModeles
          actuel={disposition.modele}
          onChoisir={(cle) => {
            const m = MODELES.find((x) => x.cle === cle);
            if (!m) return;
            changer(() => ({ version: 1, modele: m.cle, blocs: m.blocs() }));
            setPanneau(null);
          }}
          onOrigine={() => void revenirALOrigine()}
          onFermer={() => setPanneau(null)}
        />
      ) : null}
    </div>
  );
}

function BoutonOutil({ icone: Icone, children, onClick }: { icone: LucideIcon; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover"
    >
      <Icone className="size-4" />
      {children}
    </button>
  );
}

function IconeBouton({ icone: Icone, titre, onClick, danger }: { icone: LucideIcon; titre: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titre}
      aria-label={titre}
      className={`rounded-md p-1 ${danger ? "text-ink-muted hover:bg-danger-soft hover:text-danger" : "text-ink-muted hover:bg-surface-2 hover:text-ink"}`}
    >
      <Icone className="size-3.5" />
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Les réglages d'un bloc
// ═══════════════════════════════════════════════════════════════════════════

const CHAMP = "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent";

function Reglages({ bloc, onChange, onFermer }: { bloc: Bloc; onChange: (b: Bloc) => void; onFermer: () => void }) {
  return (
    <div className="absolute right-2 top-11 z-20 w-64 space-y-2 rounded-xl border border-line bg-surface p-3 shadow-lg">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-ink">Réglages du bloc</p>
        <IconeBouton icone={X} titre="Fermer" onClick={onFermer} />
      </div>
      {"titre" in bloc ? (
        <label className="block space-y-1">
          <span className="text-[11px] text-ink-muted">Titre</span>
          <input className={CHAMP} value={bloc.titre} onChange={(e) => onChange({ ...bloc, titre: e.target.value } as Bloc)} />
        </label>
      ) : null}
      {bloc.type === "graphique" ? (
        <>
          <label className="block space-y-1">
            <span className="text-[11px] text-ink-muted">Ce qu&apos;il montre</span>
            <select className={CHAMP} value={bloc.serie} onChange={(e) => onChange({ ...bloc, serie: e.target.value as CleSerie })}>
              {DEFINITIONS_SERIES.map((s) => <option key={s.cle} value={s.cle}>{s.titre}</option>)}
            </select>
          </label>
          <ChoixForme valeur={bloc.forme} formes={DEFINITIONS_SERIES.find((s) => s.cle === bloc.serie)?.formes ?? ["barres"]} onChange={(forme) => onChange({ ...bloc, forme })} />
        </>
      ) : null}
      {bloc.type === "tableau" ? (
        <>
          <ChoixForme valeur={bloc.forme} formes={["tableau", "barres", "courbe"]} onChange={(forme) => onChange({ ...bloc, forme: forme as "tableau" | "barres" | "courbe" })} />
          {bloc.forme !== "tableau" ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-ink-muted">Libellés</span>
                <select className={CHAMP} value={bloc.colX} onChange={(e) => onChange({ ...bloc, colX: Number(e.target.value) })}>
                  {bloc.colonnes.map((c, i) => <option key={i} value={i}>{c}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-ink-muted">Valeurs</span>
                <select className={CHAMP} value={bloc.colY} onChange={(e) => onChange({ ...bloc, colY: Number(e.target.value) })}>
                  {bloc.colonnes.map((c, i) => <option key={i} value={i}>{c}</option>)}
                </select>
              </label>
            </div>
          ) : null}
        </>
      ) : null}
      {bloc.type === "integration" ? (
        <label className="block space-y-1">
          <span className="text-[11px] text-ink-muted">Adresse (https)</span>
          <input
            className={CHAMP}
            defaultValue={bloc.url}
            onBlur={(e) => {
              const url = adresseIntegrable(e.target.value);
              if (url) onChange({ ...bloc, url });
            }}
          />
        </label>
      ) : null}
      {bloc.type === "note" ? (
        <div className="flex gap-1.5">
          {(["jaune", "bleu", "vert", "rose", "gris"] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onChange({ ...bloc, couleur: c })}
              title={c}
              className={`size-6 rounded-full border-2 ${bloc.couleur === c ? "border-ink" : "border-transparent"} ${{ jaune: "bg-amber-200", bleu: "bg-sky-200", vert: "bg-emerald-200", rose: "bg-pink-200", gris: "bg-zinc-200" }[c]}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

const NOMS_FORMES: Record<string, string> = { barres: "Barres", courbe: "Courbe", anneau: "Anneau", tableau: "Tableau" };

function ChoixForme({ valeur, formes, onChange }: { valeur: string; formes: string[]; onChange: (f: FormeGraphique) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {formes.map((f) => (
        <button
          key={f}
          type="button"
          onClick={() => onChange(f as FormeGraphique)}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${valeur === f ? "bg-accent text-white" : "bg-surface-2 text-ink-muted hover:text-ink"}`}
        >
          {NOMS_FORMES[f] ?? f}
        </button>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Ajouter un bloc
// ═══════════════════════════════════════════════════════════════════════════

function Panneau({ titre, children, onFermer }: { titre: string; children: React.ReactNode; onFermer: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-0 sm:items-center sm:p-6" onClick={onFermer}>
      <div
        className="animate-rise max-h-[88dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={titre}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink">{titre}</h2>
          <IconeBouton icone={X} titre="Fermer" onClick={onFermer} />
        </div>
        {children}
      </div>
    </div>
  );
}

type Choix = "indicateur" | "groupe" | "graphique" | "note" | "integration" | "import" | null;

function PanneauAjout({ data, onAjouter, onFermer }: { data: Payload; onAjouter: (b: Bloc) => void; onFermer: () => void }) {
  const [choix, setChoix] = useState<Choix>(null);
  const [serie, setSerie] = useState<CleSerie>("ca_mois");
  const [url, setUrl] = useState("");
  const [titre, setTitre] = useState("");
  const [refus, setRefus] = useState<string | null>(null);
  const [lecture, setLecture] = useState(false);
  const groupes = [...new Set(data.metrics.map((m) => m.groupe))];

  const tuiles: { cle: Choix | "activite" | "credits" | "consommation"; titre: string; texte: string; icone: LucideIcon; degrade: string }[] = [
    { cle: "indicateur", titre: "Un chiffre", texte: "Un indicateur seul : impayés, devis, pistes…", icone: Gauge, degrade: "from-sky-500 to-blue-600" },
    { cle: "graphique", titre: "Un graphique", texte: "Chiffre d'affaires, devis, pistes, affaires par étape.", icone: BarChart3, degrade: "from-indigo-500 to-violet-600" },
    { cle: "groupe", titre: "Un logiciel entier", texte: "Tous les chiffres du CRM, de la gestion…", icone: LayoutGrid, degrade: "from-teal-500 to-emerald-600" },
    { cle: "note", titre: "Une note", texte: "Vos priorités, un rappel, une consigne.", icone: StickyNote, degrade: "from-amber-400 to-orange-500" },
    { cle: "import", titre: "Importer un fichier", texte: "Un tableau Excel ou CSV, en tableau ou en graphique.", icone: FileSpreadsheet, degrade: "from-green-500 to-lime-600" },
    { cle: "integration", titre: "Intégrer une page", texte: "Un tableur Google, une vidéo, un rapport en ligne…", icone: Globe, degrade: "from-pink-500 to-rose-600" },
    { cle: "activite", titre: "L'activité récente", texte: "Ce qui s'est passé dans vos logiciels.", icone: Clock, degrade: "from-slate-500 to-slate-700" },
    { cle: "credits", titre: "Crédits IA", texte: "Votre solde de crédits.", icone: Coins, degrade: "from-yellow-400 to-amber-500" },
    { cle: "consommation", titre: "Consommation", texte: "Où passent les crédits, sur 30 jours.", icone: Wallet, degrade: "from-fuchsia-500 to-purple-600" },
  ];

  async function importer(f: File) {
    setRefus(null);
    setLecture(true);
    try {
      let tableau;
      let nom = f.name.replace(/\.[^.]+$/, "");
      if (/\.(csv|txt)$/i.test(f.name)) {
        tableau = enTableau(lireCsv(await f.text()));
      } else {
        const form = new FormData();
        form.append("fichier", f);
        const r = await fetch("/api/dashboard/import", { method: "POST", body: form });
        const d = (await r.json().catch(() => ({}))) as { tableau?: ReturnType<typeof enTableau>; nom?: string; error?: string };
        if (!r.ok) throw new Error(d.error ?? "Ce fichier n'a pas pu être lu.");
        tableau = d.tableau ?? null;
        nom = d.nom ?? nom;
      }
      if (!tableau) throw new Error("Ce fichier est vide.");
      onAjouter({
        id: nouvelId(), type: "tableau", titre: nom, colonnes: tableau.colonnes, lignes: tableau.lignes,
        forme: "tableau", colX: 0, colY: Math.min(1, tableau.colonnes.length - 1), l: 2, h: 2,
      });
    } catch (e) {
      setRefus(e instanceof Error ? e.message : "Ce fichier n'a pas pu être lu.");
    } finally {
      setLecture(false);
    }
  }

  return (
    <Panneau titre="Ajouter un bloc" onFermer={onFermer}>
      {!choix ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {tuiles.map((t) => (
            <button
              key={t.titre}
              type="button"
              onClick={() => {
                if (t.cle === "activite" || t.cle === "credits" || t.cle === "consommation") {
                  onAjouter({ id: nouvelId(), type: t.cle, l: t.cle === "activite" ? 2 : 1, h: 2 } as Bloc);
                } else setChoix(t.cle);
              }}
              className="group flex flex-col items-start gap-2 rounded-2xl border border-line p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md"
            >
              <span className={`grid size-9 place-items-center rounded-xl bg-gradient-to-br text-white ${t.degrade}`}><t.icone className="size-4.5" /></span>
              <span className="text-sm font-semibold text-ink">{t.titre}</span>
              <span className="text-xs leading-relaxed text-ink-muted">{t.texte}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <button type="button" onClick={() => setChoix(null)} className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink">
            <ArrowLeft className="size-3.5" /> Tous les blocs
          </button>

          {choix === "indicateur" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {data.metrics.map((m) => (
                <button key={m.key} type="button" onClick={() => onAjouter({ id: nouvelId(), type: "indicateur", cle: m.key, l: 1, h: 1 })} className="rounded-xl border border-line p-3 text-left hover:border-accent">
                  <span className="block text-[11px] text-ink-faint">{m.groupe}</span>
                  <span className="block text-sm font-medium text-ink">{m.label}</span>
                  <span className="block text-xs text-ink-muted">{m.value}</span>
                </button>
              ))}
            </div>
          ) : null}

          {choix === "groupe" ? (
            <div className="grid gap-2 sm:grid-cols-3">
              {groupes.map((g) => (
                <button key={g} type="button" onClick={() => onAjouter({ id: nouvelId(), type: "groupe", groupe: g, l: 4, h: 1 })} className="rounded-xl border border-line p-3 text-left text-sm font-medium text-ink hover:border-accent">
                  {g}
                </button>
              ))}
            </div>
          ) : null}

          {choix === "graphique" ? (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {DEFINITIONS_SERIES.map((s) => (
                  <button
                    key={s.cle}
                    type="button"
                    onClick={() => setSerie(s.cle)}
                    className={`flex items-center gap-2 rounded-xl border p-3 text-left text-sm ${serie === s.cle ? "border-accent bg-accent/5 font-medium text-ink" : "border-line text-ink hover:border-line-strong"}`}
                  >
                    {s.formes[0] === "anneau" ? <PieChart className="size-4 shrink-0 text-accent" /> : <BarChart3 className="size-4 shrink-0 text-accent" />}
                    {s.titre}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  const def = DEFINITIONS_SERIES.find((s) => s.cle === serie)!;
                  onAjouter({ id: nouvelId(), type: "graphique", titre: def.titre, serie, forme: def.formes[0], l: 2, h: 2 });
                }}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
              >
                Ajouter ce graphique
              </button>
            </div>
          ) : null}

          {choix === "note" ? (
            <div className="space-y-3">
              <input className={CHAMP} placeholder="Titre (facultatif)" value={titre} onChange={(e) => setTitre(e.target.value)} />
              <button type="button" onClick={() => onAjouter({ id: nouvelId(), type: "note", titre, texte: "", couleur: "jaune", l: 1, h: 2 })} className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover">
                Ajouter la note
              </button>
            </div>
          ) : null}

          {choix === "integration" ? (
            <div className="space-y-3">
              <input className={CHAMP} placeholder="https://docs.google.com/spreadsheets/…" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
              <input className={CHAMP} placeholder="Titre (facultatif)" value={titre} onChange={(e) => setTitre(e.target.value)} />
              <p className="text-xs text-ink-faint">Un tableur ou un document Google partagé, une vidéo YouTube, un rapport Looker Studio… Certains sites refusent d&apos;être intégrés : le lien « Ouvrir » reste alors disponible.</p>
              <button
                type="button"
                onClick={() => {
                  const propre = adresseIntegrable(url);
                  if (!propre) {
                    setRefus("Donnez une adresse complète, qui commence par https://");
                    return;
                  }
                  onAjouter({ id: nouvelId(), type: "integration", titre, url: propre, l: 2, h: 3 });
                }}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
              >
                Intégrer cette page
              </button>
            </div>
          ) : null}

          {choix === "import" ? (
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line p-8 text-center hover:border-accent">
              {lecture ? <Loader2 className="size-6 animate-spin text-accent" /> : <FileSpreadsheet className="size-6 text-accent" />}
              <span className="text-sm font-medium text-ink">Choisir un fichier Excel (.xlsx) ou CSV</span>
              <span className="text-xs text-ink-faint">La première ligne donne les colonnes. 500 lignes au plus ; le fichier est copié dans votre tableau de bord.</span>
              <input
                type="file"
                accept=".xlsx,.csv,.txt"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importer(f);
                }}
              />
            </label>
          ) : null}

          {refus ? <p className="text-sm text-danger">{refus}</p> : null}
        </div>
      )}
    </Panneau>
  );
}

function PanneauModeles({ actuel, onChoisir, onOrigine, onFermer }: { actuel: string | null; onChoisir: (cle: string) => void; onOrigine: () => void; onFermer: () => void }) {
  return (
    <Panneau titre="Partir d'un modèle" onFermer={onFermer}>
      <p className="mb-3 text-sm text-ink-muted">Le modèle remplace la disposition actuelle ; vous pourrez ensuite tout déplacer, agrandir et compléter.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {MODELES.map((m) => (
          <button
            key={m.cle}
            type="button"
            onClick={() => onChoisir(m.cle)}
            className={`flex flex-col gap-2 rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${actuel === m.cle ? "border-accent ring-1 ring-accent" : "border-line"}`}
          >
            <Miniature blocs={m.blocs()} />
            <span className="text-sm font-semibold text-ink">{m.titre}</span>
            <span className="text-xs leading-relaxed text-ink-muted">{m.description}</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={onOrigine} className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink">
        <RotateCcw className="size-3.5" /> Revenir au tableau de bord d&apos;origine
      </button>
    </Panneau>
  );
}

/** Le plan d'un modèle, en petits rectangles : on voit ce qu'on choisit. */
function Miniature({ blocs }: { blocs: Bloc[] }) {
  const teinte: Partial<Record<Bloc["type"], string>> = {
    graphique: "bg-indigo-300", indicateur: "bg-sky-200", groupe: "bg-teal-200", note: "bg-amber-200",
    activite: "bg-zinc-200", credits: "bg-yellow-200", consommation: "bg-fuchsia-200",
  };
  return (
    <div className="grid gap-1 rounded-xl bg-surface-2 p-2" style={{ gridTemplateColumns: "repeat(4, 1fr)", gridAutoRows: "12px", gridAutoFlow: "row dense" }}>
      {blocs.map((b) => (
        <span key={b.id} className={`rounded ${teinte[b.type] ?? "bg-zinc-200"}`} style={{ gridColumn: `span ${b.l}`, gridRow: `span ${b.h}` }} />
      ))}
    </div>
  );
}
