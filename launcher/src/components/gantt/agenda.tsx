"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CheckSquare,
  FileUp,
  HardHat,
  PhoneCall,
  TreePalm,
  UserX,
  X,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { Field } from "@/components/erp/field";
import type { Echeance, GenreEcheance } from "@/lib/agenda/echeances";
import { lireFichierIcs, phraseDesEcartes, type ResultatImport } from "@/lib/agenda/import-ics";
import { disposer, type Bloc } from "@/lib/agenda/disposition";
import { horodatageFrappe } from "@/lib/pointage/horloge";

/**
 * L'emploi du temps : la semaine heure par heure, et les gestes qui le
 * remplissent — un rendez-vous saisi, un fichier d'agenda importé.
 *
 * « Mets ça directement dans mon emploi du temps, de mon espace ; fais en sorte
 *  que cette app soit plus visuelle et fonctionne comme il faut avec les autres
 *  logiciels » — le propriétaire, 18/10/2026.
 *
 * ── Une couleur par logiciel ────────────────────────────────────────────────
 *
 * Le calendrier réunit quatre sources : les rendez-vous (NØDE Mail, saisie,
 * import), les relances (CRM), les tâches (Projets) et les congés (RH). Chacune
 * a sa couleur et son icône, les mêmes dans la semaine, le mois et la légende :
 * on reconnaît d'un coup d'œil ce qui est à soi, ce qui est commercial, ce qui
 * est un chantier.
 *
 * ⚠️  Toutes les heures sont celles de PARIS, en heure murale « HH:MM » : c'est
 *     ainsi que les rendez-vous sont enregistrés, et c'est ainsi que les
 *     échéances arrivent (`lib/agenda/echeances.ts`). Rien ici ne lit le fuseau
 *     du poste — un ordinateur réglé sur Londres décalerait toute la semaine.
 */

export const JOUR_MS = 86_400_000;

/** Un rendez-vous enregistré (`GET /api/agenda/rendez-vous`) — ceux de la personne, et d'elle seule. */
export interface RendezVousDuMois {
  id: string;
  titre: string;
  jour: string;
  dernierJour: string | null;
  debut: string | null;
  fin: string | null;
  lieu: string;
  visio: string | null;
  note: string;
  origine: string | null;
}

export interface TacheAgenda {
  name: string;
  subject?: string;
  project?: string;
  status?: string;
  exp_start_date?: string;
  exp_end_date?: string;
}

export type GenreAgenda = "rendezvous" | "tache" | GenreEcheance;

export const STYLES: Record<GenreAgenda, { libelle: string; icone: LucideIcon; fond: string; bord: string; texte: string }> = {
  planning: { libelle: "Mon planning", icone: HardHat, fond: "bg-indigo-500/15 hover:bg-indigo-500/25", bord: "border-indigo-500", texte: "text-indigo-700" },
  rendezvous: { libelle: "Rendez-vous", icone: CalendarClock, fond: "bg-amber-500/15 hover:bg-amber-500/25", bord: "border-amber-500", texte: "text-amber-700" },
  relance: { libelle: "Relances CRM", icone: PhoneCall, fond: "bg-sky-500/15 hover:bg-sky-500/25", bord: "border-sky-500", texte: "text-sky-700" },
  tache: { libelle: "Tâches", icone: CheckSquare, fond: "bg-violet-500/15 hover:bg-violet-500/25", bord: "border-violet-500", texte: "text-violet-700" },
  conge: { libelle: "Congés", icone: TreePalm, fond: "bg-emerald-500/15 hover:bg-emerald-500/25", bord: "border-emerald-500", texte: "text-emerald-700" },
  absence: { libelle: "Absences de l'équipe", icone: UserX, fond: "bg-slate-500/15 hover:bg-slate-500/25", bord: "border-slate-400", texte: "text-slate-600" },
};

/** « 2026-10-16 » pour le jour n° `j` (jours depuis 1970). */
export const isoDe = (j: number) => new Date(j * JOUR_MS).toISOString().slice(0, 10);

export function numeroDuJour(d: string | null | undefined): number | null {
  if (!d) return null;
  const t = Date.parse(d.slice(0, 10));
  return Number.isNaN(t) ? null : Math.floor(t / JOUR_MS);
}

/** « 10 h », « 9 h 30 ». */
export const heureCourte = (hhmm: string) => {
  const [h, m] = hhmm.split(":");
  return m === "00" ? `${Number(h)} h` : `${Number(h)} h ${m}`;
};

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

const deMinutes = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Le lundi de la semaine du jour `j`, décalée de `decalage` semaines. */
export function lundiDe(j: number, decalage = 0): number {
  return j - ((new Date(j * JOUR_MS).getUTCDay() + 6) % 7) + decalage * 7;
}

/**
 * La semaine qu'on ouvre quand aucun jour n'est demandé : celle-ci — ou la
 * suivante un samedi ou un dimanche, où celle qui s'achève n'apprend plus rien
 * (vu un dimanche 18/10/2026 : la vue « Lun – ven » montrait le 12 au 16).
 */
export const semaineParDefaut = (aujourdhui: number) => (new Date(aujourdhui * JOUR_MS).getUTCDay() % 6 === 0 ? 1 : 0);

/** Le nombre de semaines entre la semaine courante et celle d'un jour « AAAA-MM-JJ ». */
export function semainesJusqua(jourIso: string | undefined, aujourdhui: number): number {
  const j = numeroDuJour(jourIso);
  if (j === null) return 0;
  return Math.max(-104, Math.min(104, Math.round((lundiDe(j) - lundiDe(aujourdhui)) / 7)));
}

/* ─────────────────────────────── La semaine ──────────────────────────────── */

const HAUTEUR_HEURE = 52;
const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

/** L'heure qu'il est à Paris, « HH:MM », relue chaque minute. */
function useHeureDeParis(): { jour: string; heure: string } {
  const lire = () => {
    const h = horodatageFrappe(new Date());
    return { jour: h.slice(0, 10), heure: h.slice(11, 16) };
  };
  const [maintenant, setMaintenant] = useState(lire);
  useEffect(() => {
    const t = setInterval(() => setMaintenant(lire()), 60_000);
    return () => clearInterval(t);
  }, []);
  return maintenant;
}

export function VueSemaine({
  lundi,
  septJours,
  taches,
  rendezVous,
  echeances,
  masques,
  onOuvrirTache,
  onOuvrirRendezVous,
  onOuvrirLien,
  onCreer,
}: {
  lundi: number;
  septJours: boolean;
  taches: TacheAgenda[];
  rendezVous: RendezVousDuMois[];
  echeances: Echeance[];
  masques: ReadonlySet<GenreAgenda>;
  onOuvrirTache: (nom: string) => void;
  onOuvrirRendezVous: (r: RendezVousDuMois) => void;
  onOuvrirLien: (lien: string) => void;
  onCreer: (jour: string, heure: string | null) => void;
}) {
  const maintenant = useHeureDeParis();
  const defile = useRef<HTMLDivElement>(null);
  const jours = useMemo(() => Array.from({ length: septJours ? 7 : 5 }, (_, i) => lundi + i), [lundi, septJours]);

  // ── Ce qui a une heure, et ce qui prend la journée ─────────────────────────
  const { blocsParJour, journeeParJour, premiere, derniere } = useMemo(() => {
    const blocs = new Map<number, Bloc<GenreAgenda>[]>();
    const journee = new Map<number, Array<{ cle: string; genre: GenreAgenda; titre: string; onClick: () => void }>>();
    const ajouterBloc = (j: number, b: Bloc<GenreAgenda>) => {
      if (!blocs.has(j)) blocs.set(j, []);
      blocs.get(j)!.push(b);
    };
    const ajouterJournee = (de: number, a: number, e: { cle: string; genre: GenreAgenda; titre: string; onClick: () => void }) => {
      for (let j = Math.max(de, jours[0]); j <= Math.min(a, jours[jours.length - 1]); j += 1) {
        if (!journee.has(j)) journee.set(j, []);
        journee.get(j)!.push(e);
      }
    };

    if (!masques.has("rendezvous")) {
      for (const r of rendezVous) {
        const j = numeroDuJour(r.jour);
        if (j === null) continue;
        if (r.debut) {
          const d = minutes(r.debut);
          ajouterBloc(j, {
            cle: `r-${r.id}`,
            genre: "rendezvous",
            titre: r.titre,
            debut: d,
            fin: r.fin ? Math.max(minutes(r.fin), d + 15) : d + 60,
            sousTitre: r.lieu || undefined,
            onClick: () => onOuvrirRendezVous(r),
          });
        } else {
          ajouterJournee(j, numeroDuJour(r.dernierJour) ?? j, { cle: `r-${r.id}`, genre: "rendezvous", titre: r.titre, onClick: () => onOuvrirRendezVous(r) });
        }
      }
    }

    for (const e of echeances) {
      if (masques.has(e.genre)) continue;
      const j = numeroDuJour(e.jour);
      if (j === null) continue;
      const ouvrir = () => (e.lien ? onOuvrirLien(e.lien) : undefined);
      if (e.debut) {
        const d = minutes(e.debut);
        ajouterBloc(j, { cle: e.uid, genre: e.genre, titre: e.titre, debut: d, fin: e.fin ? Math.max(minutes(e.fin), d + 15) : d + 30, onClick: ouvrir });
      } else {
        ajouterJournee(j, numeroDuJour(e.dernierJour) ?? j, { cle: e.uid, genre: e.genre, titre: e.titre, onClick: ouvrir });
      }
    }

    if (!masques.has("tache")) {
      for (const t of taches) {
        const d = numeroDuJour(t.exp_start_date) ?? numeroDuJour(t.exp_end_date);
        if (d === null) continue;
        const f = Math.max(numeroDuJour(t.exp_end_date) ?? d, d);
        if (t.status === "Completed" || t.status === "Cancelled") continue;
        ajouterJournee(d, Math.min(f, d + 366), { cle: `t-${t.name}`, genre: "tache", titre: t.subject ?? t.name, onClick: () => onOuvrirTache(t.name) });
      }
    }

    // La grille couvre 7 h – 20 h, et s'étend si un rendez-vous déborde.
    let premiere = 7 * 60;
    let derniere = 20 * 60;
    for (const j of jours) {
      for (const b of blocs.get(j) ?? []) {
        premiere = Math.min(premiere, Math.floor(b.debut / 60) * 60);
        derniere = Math.max(derniere, Math.min(24 * 60, Math.ceil(b.fin / 60) * 60));
      }
    }
    return { blocsParJour: blocs, journeeParJour: journee, premiere, derniere };
  }, [jours, rendezVous, echeances, taches, masques, onOuvrirRendezVous, onOuvrirLien, onOuvrirTache]);

  // À l'ouverture, la grille se place sur 7 h (ou sur l'heure courante si elle est plus tard).
  useEffect(() => {
    if (!defile.current) return;
    defile.current.scrollTop = 0;
  }, [lundi]);

  const heures = useMemo(() => {
    const h: number[] = [];
    for (let m = premiere; m < derniere; m += 60) h.push(m);
    return h;
  }, [premiere, derniere]);

  const hauteur = ((derniere - premiere) / 60) * HAUTEUR_HEURE;
  const aujourdhui = numeroDuJour(maintenant.jour);
  const minuteMaintenant = minutes(maintenant.heure);
  const colonnes = `3.5rem repeat(${jours.length}, minmax(0, 1fr))`;

  return (
    <div className="overflow-x-auto">
      <div className={septJours ? "min-w-[760px]" : "min-w-[600px]"}>
        {/* ── En-tête des jours ─────────────────────────────────────────── */}
        <div className="grid border-b border-line" style={{ gridTemplateColumns: colonnes }}>
          <div />
          {jours.map((j, i) => {
            const d = new Date(j * JOUR_MS);
            const cejour = j === aujourdhui;
            return (
              <div key={j} className={`px-2 py-2 text-center ${i >= 5 ? "bg-surface-2/60" : ""}`}>
                <span className="block text-[11px] font-semibold tracking-wider text-ink-faint uppercase">{JOURS[i]}</span>
                <span
                  className={`mt-0.5 inline-grid size-7 place-items-center rounded-full text-[15px] font-semibold tabular-nums ${
                    cejour ? "bg-accent text-accent-ink" : "text-ink"
                  }`}
                >
                  {d.getUTCDate()}
                </span>
              </div>
            );
          })}
        </div>

        {/* ── La journée entière : tâches, congés, relances sans heure ───── */}
        <div className="grid border-b border-line bg-surface-2/30" style={{ gridTemplateColumns: colonnes }}>
          <div className="px-1 py-1.5 text-right text-[10px] leading-tight text-ink-faint">Journée</div>
          {jours.map((j) => {
            const liste = journeeParJour.get(j) ?? [];
            return (
              <div key={j} className="min-h-9 space-y-0.5 border-l border-line p-1">
                {liste.slice(0, 4).map((e) => (
                  <Puce key={e.cle} genre={e.genre} titre={e.titre} onClick={e.onClick} />
                ))}
                {liste.length > 4 ? <p className="px-1 text-[10px] text-ink-faint">+ {liste.length - 4} autres</p> : null}
              </div>
            );
          })}
        </div>

        {/* ── Les heures ─────────────────────────────────────────────────── */}
        <div ref={defile} className="max-h-[640px] overflow-y-auto">
          <div className="grid" style={{ gridTemplateColumns: colonnes }}>
            <div className="relative" style={{ height: hauteur }}>
              {heures.map((m) => (
                <span
                  key={m}
                  className="absolute right-1.5 -translate-y-1/2 text-[10px] text-ink-faint tabular-nums"
                  style={{ top: ((m - premiere) / 60) * HAUTEUR_HEURE }}
                >
                  {m === premiere ? "" : heureCourte(deMinutes(m))}
                </span>
              ))}
            </div>
            {jours.map((j, i) => {
              const places = disposer(blocsParJour.get(j) ?? []);
              const cejour = j === aujourdhui;
              return (
                <div key={j} className={`relative border-l border-line ${i >= 5 ? "bg-surface-2/40" : ""}`} style={{ height: hauteur }}>
                  {/* Un créneau vide se clique : il ouvre un rendez-vous à cette heure-là. */}
                  {heures.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onCreer(isoDe(j), deMinutes(m))}
                      aria-label={`Nouveau rendez-vous le ${isoDe(j)} à ${heureCourte(deMinutes(m))}`}
                      className="absolute inset-x-0 border-t border-line/70 transition-colors hover:bg-accent-soft/40 focus-visible:bg-accent-soft/60 focus-visible:outline-none"
                      style={{ top: ((m - premiere) / 60) * HAUTEUR_HEURE, height: HAUTEUR_HEURE }}
                    />
                  ))}

                  {places.map((b) => {
                    const s = STYLES[b.genre];
                    const Icone = s.icone;
                    const haut = Math.max(20, ((b.fin - b.debut) / 60) * HAUTEUR_HEURE - 2);
                    return (
                      <button
                        key={b.cle}
                        type="button"
                        onClick={b.onClick}
                        title={`${heureCourte(deMinutes(b.debut))} – ${heureCourte(deMinutes(b.fin))} · ${b.titre}`}
                        className={`absolute overflow-hidden rounded-md border-l-[3px] px-1.5 py-1 text-left shadow-xs transition-colors ${s.fond} ${s.bord}`}
                        style={{
                          top: ((b.debut - premiere) / 60) * HAUTEUR_HEURE + 1,
                          height: haut,
                          left: `calc(${(b.colonne / b.colonnes) * 100}% + 2px)`,
                          width: `calc(${100 / b.colonnes}% - 4px)`,
                        }}
                      >
                        {haut < 44 ? (
                          // Une demi-heure : une seule ligne, l'heure puis le titre — deux lignes s'y couperaient.
                          <span className="flex items-center gap-1 text-[11px] leading-tight">
                            <Icone className={`size-3 shrink-0 ${s.texte}`} />
                            <span className="shrink-0 text-ink-muted tabular-nums">{heureCourte(deMinutes(b.debut))}</span>
                            <span className="truncate font-medium text-ink">{b.titre}</span>
                          </span>
                        ) : (
                          <>
                            <span className="flex items-center gap-1 text-[10px] font-medium text-ink-muted tabular-nums">
                              <Icone className={`size-3 shrink-0 ${s.texte}`} />
                              {heureCourte(deMinutes(b.debut))}
                            </span>
                            <span className="block text-[12px] leading-tight font-medium text-ink">{b.titre}</span>
                            {b.sousTitre && haut > 56 ? <span className="block truncate text-[11px] text-ink-muted">{b.sousTitre}</span> : null}
                          </>
                        )}
                      </button>
                    );
                  })}

                  {/* L'heure qu'il est, sur la colonne du jour. */}
                  {cejour && minuteMaintenant >= premiere && minuteMaintenant <= derniere ? (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                      style={{ top: ((minuteMaintenant - premiere) / 60) * HAUTEUR_HEURE }}
                    >
                      <span className="-ml-1 size-2 rounded-full bg-[var(--color-danger)]" />
                      <span className="h-px flex-1 bg-[var(--color-danger)]" />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Une ligne colorée dans une case : le genre se lit à la couleur et à l'icône. */
export function Puce({
  genre,
  titre,
  heure,
  onClick,
  enRetard = false,
}: {
  genre: GenreAgenda;
  titre: string;
  heure?: string | null;
  onClick: () => void;
  enRetard?: boolean;
}) {
  const s = STYLES[genre];
  const Icone = s.icone;
  return (
    <button
      type="button"
      onClick={(ev) => {
        ev.stopPropagation();
        onClick();
      }}
      title={`${heure ? `${heureCourte(heure)} · ` : ""}${titre}`}
      className={`flex w-full items-center gap-1 rounded border-l-2 px-1 py-0.5 text-left text-[11px] text-ink transition-colors ${s.fond} ${
        enRetard ? "border-[var(--color-danger)]" : s.bord
      }`}
    >
      <Icone className={`size-3 shrink-0 ${s.texte}`} />
      {heure ? <span className="shrink-0 tabular-nums text-ink-muted">{heureCourte(heure)}</span> : null}
      <span className="truncate">{titre}</span>
    </button>
  );
}

/** La légende, qui sert aussi de filtre : un clic masque ou remontre une source. */
export function LegendeAgenda({
  genres,
  masques,
  onBasculer,
}: {
  genres: GenreAgenda[];
  masques: ReadonlySet<GenreAgenda>;
  onBasculer: (g: GenreAgenda) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ce qui s'affiche">
      {genres.map((g) => {
        const s = STYLES[g];
        const Icone = s.icone;
        const visible = !masques.has(g);
        return (
          <button
            key={g}
            type="button"
            aria-pressed={visible}
            onClick={() => onBasculer(g)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors ${
              visible ? `${s.fond} ${s.bord} text-ink` : "border-line bg-surface text-ink-faint line-through"
            }`}
          >
            <Icone className={`size-3.5 ${visible ? s.texte : ""}`} />
            {s.libelle}
          </button>
        );
      })}
    </div>
  );
}

/* ─────────────────────────── Un rendez-vous saisi ────────────────────────── */

const champ =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink focus:border-accent focus:outline-none";

export function NouveauRendezVous({
  jour,
  heure,
  onFermer,
  onCree,
}: {
  jour: string;
  heure: string | null;
  onFermer: () => void;
  onCree: (r: RendezVousDuMois) => void;
}) {
  const [titre, setTitre] = useState("");
  const [date, setDate] = useState(jour);
  const [journee, setJournee] = useState(heure === null);
  const [debut, setDebut] = useState(heure ?? "09:00");
  const [fin, setFin] = useState(() => deMinutes(Math.min(23 * 60 + 45, minutes(heure ?? "09:00") + 60)));
  const [lieu, setLieu] = useState("");
  const [note, setNote] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function enregistrer(ev: React.FormEvent) {
    ev.preventDefault();
    if (!titre.trim()) {
      setErreur("Donnez un titre au rendez-vous.");
      return;
    }
    if (!journee && fin <= debut) {
      setErreur("L'heure de fin doit venir après l'heure de début.");
      return;
    }
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/agenda/rendez-vous", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titre,
          jour: date,
          dernierJour: null,
          debut: journee ? null : debut,
          fin: journee ? null : fin,
          lieu,
          visio: null,
          note,
          origine: null,
        }),
      });
      const corps = (await reponse.json().catch(() => ({}))) as { rendezVous?: RendezVousDuMois; message?: string };
      if (!reponse.ok || !corps.rendezVous) throw new Error(corps.message ?? "Le rendez-vous n'a pas pu être enregistré. Réessayez.");
      onCree(corps.rendezVous);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Le rendez-vous n'a pas pu être enregistré. Réessayez.");
      setEnvoi(false);
    }
  }

  return (
    <form onSubmit={enregistrer} className="animate-rise space-y-3 rounded-2xl border border-line bg-surface-2 p-4">
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-amber-500/20 text-amber-700">
          <CalendarClock className="size-4" />
        </span>
        <p className="flex-1 text-[14px] font-semibold text-ink">Nouveau rendez-vous</p>
        <button type="button" onClick={onFermer} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-hover">
          <X className="size-4" />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Titre" required>
          {({ id }) => <input id={id} value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={200} autoFocus className={champ} placeholder="Démo chez SPGI" />}
        </Field>
        <Field label="Jour" required>
          {({ id }) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} required className={champ} />}
        </Field>
        <div className="flex items-end gap-2 sm:col-span-2">
          <label className="flex items-center gap-2 pb-2 text-[13px] text-ink">
            <input type="checkbox" checked={journee} onChange={(e) => setJournee(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            Toute la journée
          </label>
          {!journee ? (
            <>
              <Field label="De">
                {({ id }) => <input id={id} type="time" step={900} value={debut} onChange={(e) => setDebut(e.target.value)} className={champ} />}
              </Field>
              <Field label="À">
                {({ id }) => <input id={id} type="time" step={900} value={fin} onChange={(e) => setFin(e.target.value)} className={champ} />}
              </Field>
            </>
          ) : null}
        </div>
        <Field label="Lieu">
          {({ id }) => <input id={id} value={lieu} onChange={(e) => setLieu(e.target.value)} maxLength={200} className={champ} placeholder="Adresse, ou « au téléphone »" />}
        </Field>
        <Field label="Note">
          {({ id }) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} className={champ} placeholder="Ce qu'il faut préparer" />}
        </Field>
      </div>
      {erreur ? <p role="alert" className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onFermer} disabled={envoi}>
          Annuler
        </Button>
        <Button variant="primary" type="submit" disabled={envoi}>
          {envoi ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </form>
  );
}

/* ─────────────────────────── Un fichier importé ──────────────────────────── */

const JOUR_LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Au-delà, ce n'est pas un agenda mais autre chose : on ne le lit pas dans le navigateur. */
const TAILLE_MAX = 3 * 1024 * 1024;

export function ImportAgenda({
  onFermer,
  onImporte,
}: {
  onFermer: () => void;
  /** Appelé après l'import, avec le premier jour importé pour y mener le calendrier. */
  onImporte: (premierJour: string | null, message: string) => void;
}) {
  const [lu, setLu] = useState<ResultatImport | null>(null);
  const [nom, setNom] = useState("");
  const [retenus, setRetenus] = useState<Set<number>>(new Set());
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function lire(fichier: File | undefined) {
    setErreur(null);
    setLu(null);
    if (!fichier) return;
    if (fichier.size > TAILLE_MAX) {
      setErreur("Ce fichier dépasse 3 Mo : exportez une période plus courte depuis votre agenda.");
      return;
    }
    const texte = await fichier.text();
    if (!/BEGIN:VCALENDAR/i.test(texte)) {
      setErreur("Ce fichier n'est pas un agenda au format .ics. Exportez votre agenda depuis Google Agenda, Outlook ou le Calendrier, puis réessayez.");
      return;
    }
    const r = lireFichierIcs(texte);
    setNom(fichier.name);
    setLu(r);
    setRetenus(new Set(r.rendezVous.map((_, i) => i)));
  }

  async function importer() {
    if (!lu) return;
    const choisis = lu.rendezVous.filter((_, i) => retenus.has(i));
    if (choisis.length === 0) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/agenda/rendez-vous/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rendezVous: choisis }),
      });
      const corps = (await reponse.json().catch(() => ({}))) as { ajoutes?: number; deja?: number; refuses?: number; message?: string };
      if (!reponse.ok) throw new Error(corps.message ?? "L'import n'a pas abouti. Réessayez.");
      const a = corps.ajoutes ?? 0;
      const d = corps.deja ?? 0;
      const message = [
        `${a} rendez-vous ajouté${a > 1 ? "s" : ""} à votre agenda`,
        d ? `${d} déjà présent${d > 1 ? "s" : ""}` : null,
        corps.refuses ? `${corps.refuses} refusé${corps.refuses > 1 ? "s" : ""}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      onImporte(choisis[0]?.jour ?? null, `${message}.`);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "L'import n'a pas abouti. Réessayez.");
      setEnvoi(false);
    }
  }

  const ecartes = lu ? phraseDesEcartes(lu.ecartes) : null;
  const choisis = lu ? lu.rendezVous.filter((_, i) => retenus.has(i)).length : 0;

  return (
    <div className="animate-rise space-y-3 rounded-2xl border border-line bg-surface-2 p-4">
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-accent-soft text-accent">
          <FileUp className="size-4" />
        </span>
        <p className="flex-1 text-[14px] font-semibold text-ink">Importer un agenda (.ics)</p>
        <button type="button" onClick={onFermer} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-hover">
          <X className="size-4" />
        </button>
      </div>
      <p className="text-[13px] text-ink-muted">
        Google Agenda, Outlook et le Calendrier exportent un fichier .ics. Choisissez-le : vous verrez ses rendez-vous avant de les ajouter. Importer deux fois le même fichier ne crée pas de doublon.
      </p>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-surface px-4 py-5 text-[13px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent-soft/30">
        <FileUp className="size-4 text-accent" />
        {nom || "Choisir un fichier .ics"}
        <input
          type="file"
          accept=".ics,text/calendar"
          className="sr-only"
          onChange={(e) => {
            void lire(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>

      {lu ? (
        lu.rendezVous.length === 0 ? (
          <p className="text-[13px] text-ink">Aucun rendez-vous à importer dans ce fichier.{ecartes ? ` ${ecartes}` : ""}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="font-medium text-ink">
                {lu.rendezVous.length} rendez-vous trouvé{lu.rendezVous.length > 1 ? "s" : ""}
              </span>
              <button
                type="button"
                onClick={() => setRetenus(choisis === lu.rendezVous.length ? new Set() : new Set(lu.rendezVous.map((_, i) => i)))}
                className="text-[12px] font-medium text-accent hover:underline"
              >
                {choisis === lu.rendezVous.length ? "Tout décocher" : "Tout cocher"}
              </button>
            </div>
            <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface">
              {lu.rendezVous.map((r, i) => (
                <li key={`${r.origine}-${r.jour}-${r.debut ?? ""}`}>
                  <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-surface-hover">
                    <input
                      type="checkbox"
                      checked={retenus.has(i)}
                      onChange={() =>
                        setRetenus((s) => {
                          const n = new Set(s);
                          if (n.has(i)) n.delete(i);
                          else n.add(i);
                          return n;
                        })
                      }
                      className="mt-0.5 size-4 accent-[var(--color-accent)]"
                    />
                    <span className="w-28 shrink-0 text-[12px] text-ink-muted tabular-nums first-letter:uppercase">
                      {JOUR_LONG.format(new Date(`${r.jour}T00:00:00Z`))}
                      {r.debut ? ` · ${heureCourte(r.debut)}` : ""}
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] text-ink">{r.titre}</span>
                  </label>
                </li>
              ))}
            </ul>
            {ecartes ? <p className="text-[12px] text-ink-muted">{ecartes}</p> : null}
          </>
        )
      ) : null}

      {erreur ? <p role="alert" className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onFermer} disabled={envoi}>
          Annuler
        </Button>
        <Button variant="primary" onClick={importer} disabled={envoi || choisis === 0}>
          {envoi ? "Import en cours…" : `Ajouter ${choisis || ""} rendez-vous`.replace("  ", " ")}
        </Button>
      </div>
    </div>
  );
}
