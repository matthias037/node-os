"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  HardHat,
  Link2,
  Plus,
  Repeat,
  Search,
  TreePalm,
  Users,
  X,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { Field } from "@/components/erp/field";
import { Section } from "@/components/erp/section";
import { SkeletonTable } from "@/components/erp/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  GENRES_CRENEAU,
  HORAIRES_TYPES,
  LIBELLES_GENRE,
  SEMAINE_LEGALE_MIN,
  SEMAINE_MAX_MIN,
  alertesDuPlanning,
  cheminDuLien,
  dureeTravaillee,
  enHeures,
  phraseAlerte,
  type Absence,
  type Creneau,
  type GenreCreneau,
  type TypeLien,
} from "@/lib/planning/creneaux";

/**
 * Le planning d'équipe : une ligne par salarié, une colonne par jour.
 *
 * ── Ce qu'on vient y faire, dans l'ordre ────────────────────────────────────
 *
 *   1. VOIR la semaine : qui est où, qui est en congé, qui n'a rien ;
 *   2. POSER un créneau d'un clic dans une case, avec un horaire type ;
 *   3. le DÉPLACER à la souris (vers un autre jour, un autre salarié) — ou le
 *      dupliquer en tenant la touche Alt (⌥) ;
 *   4. recopier la semaine précédente d'un geste, et la retoucher ;
 *   5. comparer ce qui était prévu à ce qui a été POINTÉ à la borne.
 *
 * ⚠️  Les alertes (chevauchement, congé, repos de moins de 11 h, semaine de plus
 *     de 48 h) se montrent, elles n'empêchent rien : le Dirigeant décide.
 *
 * ⚠️  Un panneau à la fois : la saisie s'ouvre sous la grille, jamais par-dessus.
 */

const JOUR_MS = 86_400_000;
const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

/** Une couleur par genre de créneau, la même partout (case, légende, panneau). */
export const COULEURS_GENRE: Record<GenreCreneau, { fond: string; bord: string; point: string }> = {
  chantier: { fond: "bg-orange-500/15 hover:bg-orange-500/25", bord: "border-orange-500", point: "bg-orange-500" },
  atelier: { fond: "bg-sky-500/15 hover:bg-sky-500/25", bord: "border-sky-500", point: "bg-sky-500" },
  bureau: { fond: "bg-slate-500/15 hover:bg-slate-500/25", bord: "border-slate-500", point: "bg-slate-500" },
  deplacement: { fond: "bg-violet-500/15 hover:bg-violet-500/25", bord: "border-violet-500", point: "bg-violet-500" },
  formation: { fond: "bg-emerald-500/15 hover:bg-emerald-500/25", bord: "border-emerald-500", point: "bg-emerald-500" },
  astreinte: { fond: "bg-rose-500/15 hover:bg-rose-500/25", bord: "border-rose-500", point: "bg-rose-500" },
  autre: { fond: "bg-stone-500/15 hover:bg-stone-500/25", bord: "border-stone-400", point: "bg-stone-400" },
};

interface Salarie {
  id: string;
  nom: string;
  fonction: string;
  service: string;
  courriel: string | null;
}

interface Pointe {
  salarie: string;
  jour: string;
  minutes: number;
  incomplet: boolean;
}

interface Donnees {
  salaries: Salarie[];
  creneaux: Creneau[];
  absences: Absence[];
  pointes: Pointe[];
}

const isoDe = (j: number) => new Date(j * JOUR_MS).toISOString().slice(0, 10);
const numero = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / JOUR_MS);
const lundiDe = (j: number) => j - ((new Date(j * JOUR_MS).getUTCDay() + 6) % 7);
const heureCourte = (hhmm: string) => {
  const [h, m] = hhmm.split(":");
  return m === "00" ? `${Number(h)} h` : `${Number(h)} h ${m}`;
};
const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" });

/** « Semaine du 19 au 25 octobre 2026 ». */
function titreSemaine(lundi: number, nb: number): string {
  const de = new Date(lundi * JOUR_MS);
  const a = new Date((lundi + nb - 1) * JOUR_MS);
  const meme = de.getUTCMonth() === a.getUTCMonth();
  return `Semaine du ${de.getUTCDate()}${meme ? "" : ` ${MOIS.format(de)}`} au ${a.getUTCDate()} ${MOIS.format(a)} ${a.getUTCFullYear()}`;
}

type Panneau =
  | { quoi: "creneau"; creneau: Partial<Creneau> & { salarie: string; jour: string } }
  | { quoi: "copier" }
  | null;

export function PlanningEquipe({ jourInitial }: { jourInitial?: string }) {
  // Sans jour demandé : cette semaine, ou la suivante un samedi ou un dimanche.
  const semaineDuJour = (j: number) => lundiDe(j) + (new Date(j * JOUR_MS).getUTCDay() % 6 === 0 ? 7 : 0);
  const [lundi, setLundi] = useState(() =>
    jourInitial && /^\d{4}-\d{2}-\d{2}$/.test(jourInitial) ? lundiDe(numero(jourInitial)) : semaineDuJour(Math.floor(Date.now() / JOUR_MS)),
  );
  const [septJours, setSeptJours] = useState(false);
  const [donnees, setDonnees] = useState<Donnees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [panneau, setPanneau] = useState<Panneau>(null);
  const [message, setMessage] = useState<{ texte: string; grave?: boolean } | null>(null);
  const [service, setService] = useState("tous");
  const [recherche, setRecherche] = useState("");
  const [aujourdhui] = useState(() => isoDe(Math.floor(Date.now() / JOUR_MS)));

  const nb = septJours ? 7 : 5;
  const jours = useMemo(() => Array.from({ length: nb }, (_, i) => isoDe(lundi + i)), [lundi, nb]);

  useEffect(() => {
    let annule = false;
    fetch(`/api/planning?du=${isoDe(lundi)}&au=${isoDe(lundi + 6)}`, { cache: "no-store" })
      .then(async (r) => {
        const corps = (await r.json().catch(() => ({}))) as Partial<Donnees> & { message?: string };
        if (!r.ok) throw new Error(corps.message ?? "Le planning n'a pas pu être lu.");
        return corps as Donnees;
      })
      .then((d) => {
        if (annule) return;
        setDonnees(d);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(e instanceof Error ? e.message : "Le planning n'a pas pu être lu.");
      });
    return () => {
      annule = true;
    };
  }, [lundi, version]);

  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  const alertes = useMemo(() => (donnees ? alertesDuPlanning(donnees.creneaux, donnees.absences) : new Map()), [donnees]);

  const services = useMemo(() => [...new Set((donnees?.salaries ?? []).map((s) => s.service).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), [donnees]);

  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return (donnees?.salaries ?? []).filter(
      (s) => (service === "tous" || s.service === service) && (!q || `${s.nom} ${s.fonction} ${s.service}`.toLowerCase().includes(q)),
    );
  }, [donnees, service, recherche]);

  /** Les créneaux par salarié et par jour, triés par heure. */
  const parCase = useMemo(() => {
    const carte = new Map<string, Creneau[]>();
    for (const c of donnees?.creneaux ?? []) {
      const cle = `${c.salarie}|${c.jour}`;
      if (!carte.has(cle)) carte.set(cle, []);
      carte.get(cle)!.push(c);
    }
    for (const l of carte.values()) l.sort((a, b) => a.debut.localeCompare(b.debut));
    return carte;
  }, [donnees]);

  const conge = useCallback(
    (salarie: string, jour: string) => (donnees?.absences ?? []).find((a) => a.salarie === salarie && jour >= a.du && jour <= a.au) ?? null,
    [donnees],
  );
  const pointe = useMemo(() => new Map((donnees?.pointes ?? []).map((p) => [`${p.salarie}|${p.jour}`, p])), [donnees]);

  // ── Les chiffres de la semaine ───────────────────────────────────────────
  const chiffres = useMemo(() => {
    const semaine = new Set(jours);
    const dansLaSemaine = (donnees?.creneaux ?? []).filter((c) => semaine.has(c.jour));
    const prevu = dansLaSemaine.reduce((t, c) => t + dureeTravaillee(c), 0);
    const pointees = (donnees?.pointes ?? []).filter((p) => semaine.has(p.jour)).reduce((t, p) => t + p.minutes, 0);
    const planifies = new Set(dansLaSemaine.map((c) => c.salarie)).size;
    let nbAlertes = 0;
    for (const c of dansLaSemaine) if (alertes.get(c.id)?.length) nbAlertes += 1;
    return { prevu, pointees, planifies, nbAlertes };
  }, [donnees, jours, alertes]);

  // ── Glisser-déposer ──────────────────────────────────────────────────────
  const glisse = useRef<{ creneau: Creneau } | null>(null);
  const [survol, setSurvol] = useState<string | null>(null);

  async function deposer(salarie: string, jour: string, copier: boolean) {
    const g = glisse.current;
    glisse.current = null;
    setSurvol(null);
    if (!g) return;
    const c = g.creneau;
    if (!copier && c.salarie === salarie && c.jour === jour) return;
    const corps = { ...c, salarie, jour };
    setMessage(null);
    const reponse = await fetch(copier ? "/api/planning" : `/api/planning/${encodeURIComponent(c.id)}`, {
      method: copier ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(copier ? { creneau: corps } : { creneau: corps, ancienSalarie: c.salarie }),
    }).catch(() => null);
    if (!reponse || !reponse.ok) {
      const m = ((await reponse?.json().catch(() => ({}))) as { message?: string } | undefined)?.message;
      setMessage({ texte: m ?? "Le créneau n'a pas pu être déplacé. Réessayez.", grave: true });
    }
    recharger();
  }

  if (!donnees && !erreur) {
    return (
      <Section title="Planning d'équipe" flush>
        <SkeletonTable rows={6} />
      </Section>
    );
  }

  if (erreur && !donnees) {
    return (
      <Section title="Planning d'équipe">
        <EmptyState icon={Users} title="Planning indisponible" description={erreur} action={<Button onClick={recharger}>Réessayer</Button>} />
      </Section>
    );
  }

  const d = donnees!;

  const outils = (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="flex items-center gap-1">
        <Button variant="ghost" icon={ChevronLeft} onClick={() => setLundi((l) => l - 7)}>
          <span className="sr-only">Semaine précédente</span>
        </Button>
        <Button variant="ghost" onClick={() => setLundi(semaineDuJour(numero(aujourdhui)))}>
          Cette semaine
        </Button>
        <Button variant="ghost" icon={ChevronRight} onClick={() => setLundi((l) => l + 7)}>
          <span className="sr-only">Semaine suivante</span>
        </Button>
      </span>
      <select
        value={septJours ? "7" : "5"}
        onChange={(e) => setSeptJours(e.target.value === "7")}
        aria-label="Jours affichés"
        className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
      >
        <option value="5">Lun – ven</option>
        <option value="7">7 jours</option>
      </select>
      <Button variant="secondary" icon={Copy} onClick={() => setPanneau({ quoi: "copier" })}>
        Copier une semaine
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* ── Quatre chiffres, d'un coup d'œil ─────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tuile icone={Users} libelle="Salariés planifiés" valeur={`${chiffres.planifies} / ${d.salaries.length}`} />
        <Tuile icone={Clock} libelle="Heures prévues" valeur={enHeures(chiffres.prevu)} />
        <Tuile icone={HardHat} libelle="Heures pointées" valeur={enHeures(chiffres.pointees)} detail="à la borne" />
        <Tuile
          icone={AlertTriangle}
          libelle="À vérifier"
          valeur={String(chiffres.nbAlertes)}
          ton={chiffres.nbAlertes > 0 ? "alerte" : "calme"}
          detail={chiffres.nbAlertes > 0 ? "chevauchement, congé ou repos" : "rien à signaler"}
        />
      </div>

      <Section flush>
        {/* L'en-tête est ici plutôt que dans `Section` : sur un téléphone, la barre
            d'outils doit passer SOUS le titre, pas l'écraser. */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-ink">{titreSemaine(lundi, nb)}</h2>
          {outils}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
          <label className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Chercher un salarié"
              aria-label="Chercher un salarié"
              className="w-full rounded-lg border border-line bg-surface py-1.5 pr-3 pl-8 text-[13px] text-ink focus:border-accent focus:outline-none"
            />
          </label>
          {services.length > 1 ? (
            <select
              value={service}
              onChange={(e) => setService(e.target.value)}
              aria-label="Filtrer par service"
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="tous">Tous les services</option>
              {services.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {GENRES_CRENEAU.map((g) => (
              <span key={g} className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                <span className={`size-2 rounded-full ${COULEURS_GENRE[g].point}`} />
                {LIBELLES_GENRE[g]}
              </span>
            ))}
          </div>
        </div>

        {message ? (
          <p
            role={message.grave ? "alert" : "status"}
            className={`mx-4 mt-3 rounded-xl px-3 py-2 text-[13px] text-ink sm:mx-5 ${message.grave ? "bg-[var(--color-danger-soft)]" : "bg-emerald-500/10"}`}
          >
            {message.texte}
          </p>
        ) : null}

        {d.salaries.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Users}
              title="Aucun salarié actif"
              description="Le planning se remplit avec les fiches de votre équipe, dans le module RH."
              action={
                <Link href="/rh/salaries/nouveau" className="text-[13px] font-medium text-accent hover:underline">
                  Ajouter un salarié
                </Link>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line">
                  <th className="sticky left-0 z-10 w-40 bg-surface sm:w-56 px-4 py-2 text-[11px] font-semibold tracking-wider text-ink-faint uppercase">
                    Salarié
                  </th>
                  {jours.map((j, i) => (
                    <th
                      key={j}
                      className={`px-2 py-2 text-center text-[11px] font-semibold tracking-wider uppercase ${
                        j === aujourdhui ? "text-accent" : "text-ink-faint"
                      } ${i >= 5 ? "bg-surface-2/60" : ""}`}
                    >
                      {JOURS[i]} {new Date(`${j}T00:00:00Z`).getUTCDate()}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visibles.map((s) => {
                  const semaine = jours.flatMap((j) => parCase.get(`${s.id}|${j}`) ?? []);
                  const prevu = semaine.reduce((t, c) => t + dureeTravaillee(c), 0);
                  const fait = jours.reduce((t, j) => t + (pointe.get(`${s.id}|${j}`)?.minutes ?? 0), 0);
                  const part = Math.min(100, Math.round((prevu / SEMAINE_LEGALE_MIN) * 100));
                  return (
                    <tr key={s.id} className="align-top">
                      <th scope="row" className="sticky left-0 z-10 w-40 bg-surface sm:w-56 px-4 py-2.5 text-left font-normal">
                        <span className="block truncate text-[13px] font-medium text-ink">{s.nom}</span>
                        <span className="block truncate text-[11px] text-ink-muted">{[s.fonction, s.service].filter(Boolean).join(" · ") || "—"}</span>
                        <span className="mt-1.5 flex items-center gap-2 text-[11px] text-ink-muted tabular-nums">
                          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
                            <span
                              className={`block h-full rounded-full ${prevu > SEMAINE_MAX_MIN ? "bg-[var(--color-danger)]" : prevu > SEMAINE_LEGALE_MIN ? "bg-[var(--color-warn)]" : "bg-[var(--color-ok)]"}`}
                              style={{ width: `${part}%` }}
                            />
                          </span>
                          {enHeures(prevu)}
                          {fait > 0 ? <span title="Pointé à la borne">· {enHeures(fait)} pointées</span> : null}
                        </span>
                        {!s.courriel ? (
                          <span className="mt-1 block text-[10px] text-ink-faint" title="Sans compte NØDE OS relié à sa fiche, il ne voit pas son planning dans son agenda.">
                            sans compte NØDE OS
                          </span>
                        ) : null}
                      </th>
                      {jours.map((j, i) => {
                        const cle = `${s.id}|${j}`;
                        const liste = parCase.get(cle) ?? [];
                        const absent = conge(s.id, j);
                        const p = pointe.get(cle);
                        return (
                          <td
                            key={j}
                            onDragOver={(e) => {
                              if (!glisse.current) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = e.altKey ? "copy" : "move";
                              if (survol !== cle) setSurvol(cle);
                            }}
                            onDragLeave={() => setSurvol((v) => (v === cle ? null : v))}
                            onDrop={(e) => {
                              e.preventDefault();
                              void deposer(s.id, j, e.altKey);
                            }}
                            className={`group relative min-w-[120px] border-l border-line p-1.5 transition-colors ${
                              survol === cle ? "bg-accent-soft/60" : absent ? "bg-emerald-500/10" : i >= 5 ? "bg-surface-2/40" : ""
                            }`}
                          >
                            {absent ? (
                              <span className="mb-1 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                                <TreePalm className="size-3" />
                                {absent.demiJournee ? "Congé (demi-journée)" : "Congé"}
                              </span>
                            ) : null}
                            <div className="space-y-1">
                              {liste.map((c) => (
                                <Pastille
                                  key={c.id}
                                  creneau={c}
                                  alertes={(alertes.get(c.id) ?? []).map(phraseAlerte)}
                                  onOuvrir={() => {
                                    setMessage(null);
                                    setPanneau({ quoi: "creneau", creneau: c });
                                  }}
                                  onGlisser={() => {
                                    glisse.current = { creneau: c };
                                  }}
                                />
                              ))}
                            </div>
                            {p ? (
                              <span
                                className={`mt-1 block text-[10px] tabular-nums ${p.incomplet ? "text-[var(--color-warn)]" : "text-ink-faint"}`}
                                title={p.incomplet ? "Une arrivée sans départ : la journée n'est pas comptée en entier." : "Pointé à la borne"}
                              >
                                pointé {enHeures(p.minutes)}
                                {p.incomplet ? " · départ manquant" : ""}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                setMessage(null);
                                setPanneau({ quoi: "creneau", creneau: { salarie: s.id, jour: j } });
                              }}
                              aria-label={`Ajouter un créneau à ${s.nom} le ${j}`}
                              // Le repère de l'accompagnement : le « + » d'une case
                              // libre, un jour de semaine — le premier visible.
                              data-visite={liste.length === 0 && !absent && i < 5 ? "planning-ajouter" : undefined}
                              className={`mt-1 flex w-full items-center justify-center rounded-md border border-dashed border-line py-1 text-ink-faint transition-opacity hover:border-accent hover:text-accent focus-visible:opacity-100 ${
                                liste.length === 0 ? "opacity-60" : "opacity-0 group-hover:opacity-100"
                              }`}
                            >
                              <Plus className="size-3.5" />
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="px-4 py-2 text-[11px] text-ink-faint sm:px-5">
              Glissez un créneau vers une autre case pour le déplacer ; tenez Alt (⌥) en le lâchant pour le dupliquer.
            </p>
          </div>
        )}
      </Section>

      {panneau?.quoi === "creneau" ? (
        <PanneauCreneau
          key={panneau.creneau.id ?? `${panneau.creneau.salarie}-${panneau.creneau.jour}`}
          initial={panneau.creneau}
          salaries={d.salaries}
          onFermer={() => setPanneau(null)}
          onFait={(texte) => {
            setPanneau(null);
            setMessage({ texte });
            recharger();
          }}
        />
      ) : null}
      {panneau?.quoi === "copier" ? (
        <PanneauCopie
          lundi={lundi}
          onFermer={() => setPanneau(null)}
          onFait={(texte) => {
            setPanneau(null);
            setMessage({ texte });
            recharger();
          }}
        />
      ) : null}
    </div>
  );
}

function Tuile({
  icone: Icone,
  libelle,
  valeur,
  detail,
  ton = "calme",
}: {
  icone: React.ComponentType<{ className?: string }>;
  libelle: string;
  valeur: string;
  detail?: string;
  ton?: "calme" | "alerte";
}) {
  return (
    <div className={`rounded-2xl border p-4 ${ton === "alerte" ? "border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)]" : "border-line bg-surface"}`}>
      <span className={`flex items-center gap-1.5 text-[12px] font-medium ${ton === "alerte" ? "text-[var(--color-danger)]" : "text-ink-muted"}`}>
        <Icone className="size-4" />
        {libelle}
      </span>
      <span className="mt-1 block text-[22px] font-semibold text-ink tabular-nums">{valeur}</span>
      {detail ? <span className="block text-[11px] text-ink-faint">{detail}</span> : null}
    </div>
  );
}

function Pastille({
  creneau: c,
  alertes,
  onOuvrir,
  onGlisser,
}: {
  creneau: Creneau;
  alertes: string[];
  onOuvrir: () => void;
  onGlisser: () => void;
}) {
  const couleur = COULEURS_GENRE[c.genre];
  const titre = c.titre || c.lienLibelle || LIBELLES_GENRE[c.genre];
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "copyMove";
        e.dataTransfer.setData("text/plain", c.id);
        onGlisser();
      }}
      onClick={onOuvrir}
      title={[`${heureCourte(c.debut)} – ${heureCourte(c.fin)} · ${titre}`, c.lieu, ...alertes].filter(Boolean).join("\n")}
      className={`block w-full cursor-grab rounded-md border-l-[3px] px-1.5 py-1 text-left transition-colors active:cursor-grabbing ${couleur.fond} ${
        alertes.length > 0 ? "border-[var(--color-danger)] ring-1 ring-[var(--color-danger)]/40" : couleur.bord
      }`}
    >
      <span className="flex items-center gap-1 text-[10px] font-medium text-ink-muted tabular-nums">
        {heureCourte(c.debut)} – {heureCourte(c.fin)}
        {c.serie ? <Repeat className="size-2.5" aria-label="Répété" /> : null}
        {alertes.length > 0 ? <AlertTriangle className="ml-auto size-3 text-[var(--color-danger)]" aria-label={alertes.join(". ")} /> : null}
      </span>
      <span className="block truncate text-[12px] leading-tight font-medium text-ink">{titre}</span>
      {c.lienLibelle && c.titre ? <span className="block truncate text-[10px] text-ink-muted">{c.lienLibelle}</span> : null}
    </button>
  );
}

/* ────────────────────────── Poser ou modifier un créneau ────────────────── */

const champ = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink focus:border-accent focus:outline-none";
const LETTRES = ["L", "M", "M", "J", "V", "S", "D"];

interface DocumentTrouve {
  type: TypeLien;
  ref: string;
  libelle: string;
  detail: string;
}

function PanneauCreneau({
  initial,
  salaries,
  onFermer,
  onFait,
}: {
  initial: Partial<Creneau> & { salarie: string; jour: string };
  salaries: Salarie[];
  onFermer: () => void;
  onFait: (message: string) => void;
}) {
  const existe = Boolean(initial.id);
  const [salarie, setSalarie] = useState(initial.salarie);
  const [jour, setJour] = useState(initial.jour);
  const [debut, setDebut] = useState(initial.debut ?? "08:00");
  const [fin, setFin] = useState(initial.fin ?? "17:00");
  const [pause, setPause] = useState(initial.pauseMinutes ?? 60);
  const [genre, setGenre] = useState<GenreCreneau>(initial.genre ?? "chantier");
  const [titre, setTitre] = useState(initial.titre ?? "");
  const [lieu, setLieu] = useState(initial.lieu ?? "");
  const [note, setNote] = useState(initial.note ?? "");
  const [lien, setLien] = useState<DocumentTrouve | null>(
    initial.lienType && initial.lienRef ? { type: initial.lienType, ref: initial.lienRef, libelle: initial.lienLibelle ?? initial.lienRef, detail: "" } : null,
  );
  const [repeter, setRepeter] = useState(false);
  const [joursRepetes, setJoursRepetes] = useState<number[]>([1, 2, 3, 4, 5]);
  const [jusqua, setJusqua] = useState(() => new Date(Date.parse(`${initial.jour}T00:00:00Z`) + 4 * JOUR_MS).toISOString().slice(0, 10));
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [question, setQuestion] = useState(false);

  // ── La recherche d'un document à servir ──────────────────────────────────
  const [mot, setMot] = useState("");
  const [trouves, setTrouves] = useState<DocumentTrouve[]>([]);
  useEffect(() => {
    if (mot.trim().length < 2) return;
    const minuteur = setTimeout(() => {
      fetch(`/api/planning/documents?q=${encodeURIComponent(mot.trim())}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ documents?: DocumentTrouve[] }>) : { documents: [] }))
        .then((c) => setTrouves(c.documents ?? []))
        .catch(() => setTrouves([]));
    }, 250);
    return () => clearTimeout(minuteur);
  }, [mot]);

  const duree = Math.max(0, (Number(fin.slice(0, 2)) * 60 + Number(fin.slice(3))) - (Number(debut.slice(0, 2)) * 60 + Number(debut.slice(3))) - pause);

  async function enregistrer(ev: React.FormEvent) {
    ev.preventDefault();
    if (fin <= debut) {
      setErreur("L'heure de fin doit venir après l'heure de début.");
      return;
    }
    setEnvoi(true);
    setErreur(null);
    const creneau = {
      salarie,
      jour,
      debut,
      fin,
      pauseMinutes: pause,
      genre,
      titre,
      lieu,
      note,
      lienType: lien?.type ?? null,
      lienRef: lien?.ref ?? null,
      lienLibelle: lien?.libelle ?? "",
    };
    try {
      const reponse = await fetch(existe ? `/api/planning/${encodeURIComponent(initial.id!)}` : "/api/planning", {
        method: existe ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          existe
            ? { creneau, ancienSalarie: initial.salarie }
            : { creneau, repetition: repeter ? { jours: joursRepetes, jusqua } : null },
        ),
      });
      const corps = (await reponse.json().catch(() => ({}))) as { creneaux?: unknown[]; message?: string };
      if (!reponse.ok) throw new Error(corps.message ?? "Le créneau n'a pas pu être enregistré. Réessayez.");
      const nom = salaries.find((s) => s.id === salarie)?.nom ?? "le salarié";
      const n = corps.creneaux?.length ?? 1;
      onFait(existe ? `Créneau de ${nom} modifié.` : n > 1 ? `${n} créneaux posés pour ${nom}.` : `Créneau posé pour ${nom}.`);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Le créneau n'a pas pu être enregistré. Réessayez.");
      setEnvoi(false);
    }
  }

  async function retirer(serie: boolean) {
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch(`/api/planning/${encodeURIComponent(initial.id!)}${serie ? "?serie=1" : ""}`, { method: "DELETE" });
      const corps = (await reponse.json().catch(() => ({}))) as { retires?: number };
      if (!reponse.ok) throw new Error();
      onFait(`${corps.retires ?? 1} créneau${(corps.retires ?? 1) > 1 ? "x" : ""} retiré${(corps.retires ?? 1) > 1 ? "s" : ""}.`);
    } catch {
      setErreur("Le créneau n'a pas pu être retiré. Réessayez.");
      setEnvoi(false);
    }
  }

  return (
    <form onSubmit={enregistrer} data-visite="planning-creneau" className="animate-rise space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className={`size-3 rounded-full ${COULEURS_GENRE[genre].point}`} />
        <p className="flex-1 text-[15px] font-semibold text-ink">{existe ? "Modifier le créneau" : "Nouveau créneau"}</p>
        <button type="button" onClick={onFermer} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-hover">
          <X className="size-4" />
        </button>
      </div>

      {/* Ce qu'il fait : un clic, une couleur. */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Genre de créneau">
        {GENRES_CRENEAU.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={genre === g}
            onClick={() => setGenre(g)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
              genre === g ? `${COULEURS_GENRE[g].fond} ${COULEURS_GENRE[g].bord} text-ink` : "border-line text-ink-muted hover:bg-surface-hover"
            }`}
          >
            <span className={`size-2 rounded-full ${COULEURS_GENRE[g].point}`} />
            {LIBELLES_GENRE[g]}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Salarié" required>
          {({ id }) => (
            <select id={id} value={salarie} onChange={(e) => setSalarie(e.target.value)} className={champ}>
              {salaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nom}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Jour" required>
          {({ id }) => <input id={id} type="date" value={jour} onChange={(e) => setJour(e.target.value)} required className={champ} />}
        </Field>
        <Field label="De">
          {({ id }) => <input id={id} type="time" step={900} value={debut} onChange={(e) => setDebut(e.target.value)} className={champ} />}
        </Field>
        <Field label="À">
          {({ id }) => <input id={id} type="time" step={900} value={fin} onChange={(e) => setFin(e.target.value)} className={champ} />}
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {HORAIRES_TYPES.map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => {
              setDebut(h.debut);
              setFin(h.fin);
              setPause(h.pause);
            }}
            className={`rounded-lg border px-2.5 py-1 text-[12px] transition-colors ${
              debut === h.debut && fin === h.fin ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-muted hover:bg-surface-hover"
            }`}
          >
            {h.libelle}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-ink-muted">
          Pause
          <select value={pause} onChange={(e) => setPause(Number(e.target.value))} className="rounded-lg border border-line bg-surface px-2 py-1 text-[12px] text-ink">
            {[0, 15, 20, 30, 45, 60, 90].map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
        <span className="text-[12px] font-medium text-ink tabular-nums">= {enHeures(duree)} de travail</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Titre">
          {({ id }) => <input id={id} value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={200} className={champ} placeholder="Pose des menuiseries (vide : le document lié)" />}
        </Field>
        <Field label="Lieu">
          {({ id }) => <input id={id} value={lieu} onChange={(e) => setLieu(e.target.value)} maxLength={200} className={champ} placeholder="12 rue des Lilas, Bayeux" />}
        </Field>
      </div>

      {/* Le document servi : une affaire, un projet, un ordre de fabrication. */}
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-ink">Pour</p>
        {lien ? (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px]">
            <Link2 className="size-4 text-accent" />
            <Link href={cheminDuLien(lien.type, lien.ref)} className="min-w-0 flex-1 truncate font-medium text-ink hover:underline">
              {lien.libelle}
            </Link>
            <span className="shrink-0 text-[11px] text-ink-muted">{{ affaire: "Affaire", projet: "Projet", ordre: "Ordre de fabrication" }[lien.type]}</span>
            <button type="button" onClick={() => setLien(null)} aria-label="Retirer le lien" className="grid size-6 place-items-center rounded text-ink-muted hover:bg-surface-hover">
              <X className="size-3.5" />
            </button>
          </div>
        ) : (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={mot}
              onChange={(e) => setMot(e.target.value)}
              placeholder="Une affaire, un projet, un ordre de fabrication…"
              aria-label="Chercher le document servi"
              className={`${champ} pl-8`}
            />
            {mot.trim().length >= 2 && trouves.length > 0 ? (
              <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-line bg-surface shadow-lg">
                {trouves.map((t) => (
                  <li key={`${t.type}-${t.ref}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setLien(t);
                        setMot("");
                        setTrouves([]);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-hover"
                    >
                      <span className="min-w-0 flex-1 truncate text-ink">{t.libelle}</span>
                      <span className="shrink-0 text-[11px] text-ink-muted">{t.detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>

      {!existe ? (
        <div className="space-y-2 rounded-xl border border-line bg-surface-2/50 p-3">
          <label className="flex items-center gap-2 text-[13px] font-medium text-ink">
            <input type="checkbox" checked={repeter} onChange={(e) => setRepeter(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            <Repeat className="size-4 text-ink-muted" />
            Répéter
          </label>
          {repeter ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-1" role="group" aria-label="Jours répétés">
                {LETTRES.map((l, i) => {
                  const n = i + 1;
                  const actif = joursRepetes.includes(n);
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={actif}
                      aria-label={JOURS[i]}
                      onClick={() => setJoursRepetes((js) => (actif ? js.filter((x) => x !== n) : [...js, n]))}
                      className={`grid size-8 place-items-center rounded-full text-[12px] font-semibold transition-colors ${
                        actif ? "bg-accent text-accent-ink" : "border border-line text-ink-muted hover:bg-surface-hover"
                      }`}
                    >
                      {l}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-1.5 text-[13px] text-ink-muted">
                jusqu&apos;au
                <input type="date" value={jusqua} min={jour} onChange={(e) => setJusqua(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1 text-[13px] text-ink" />
              </label>
            </div>
          ) : null}
        </div>
      ) : null}

      <Field label="Note" hint="Pour vous : elle n'apparaît pas dans l'agenda du salarié.">
        {({ id }) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} className={champ} />}
      </Field>

      {erreur ? <p role="alert" className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {existe ? (
          question ? (
            <>
              <span className="mr-auto text-[12px] text-ink-muted">Retirer ce créneau{initial.serie ? " ou toute la série à partir de ce jour" : ""} ?</span>
              <Button variant="secondary" onClick={() => setQuestion(false)} disabled={envoi}>
                Non
              </Button>
              <Button variant="danger" onClick={() => void retirer(false)} disabled={envoi}>
                Ce créneau
              </Button>
              {initial.serie ? (
                <Button variant="danger" onClick={() => void retirer(true)} disabled={envoi}>
                  Toute la série
                </Button>
              ) : null}
            </>
          ) : (
            <span className="mr-auto">
              <Button variant="ghost" onClick={() => setQuestion(true)} disabled={envoi}>
                Retirer
              </Button>
            </span>
          )
        ) : null}
        {!question ? (
          <>
            <Button variant="ghost" onClick={onFermer} disabled={envoi}>
              Annuler
            </Button>
            <Button variant="primary" type="submit" visite="planning-poser" disabled={envoi}>
              {envoi ? "Enregistrement…" : existe ? "Enregistrer" : "Poser le créneau"}
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}

/* ───────────────────────────── Copier une semaine ───────────────────────── */

function PanneauCopie({ lundi, onFermer, onFait }: { lundi: number; onFermer: () => void; onFait: (message: string) => void }) {
  const [source, setSource] = useState(isoDe(lundi - 7));
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const cible = isoDe(lundi);

  async function copier() {
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/planning/copier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ de: source, vers: cible }),
      });
      const corps = (await reponse.json().catch(() => ({}))) as { copies?: number; conges?: number; partis?: number; message?: string };
      if (!reponse.ok) throw new Error(corps.message ?? "La copie n'a pas abouti. Réessayez.");
      const morceaux = [
        `${corps.copies ?? 0} créneau${(corps.copies ?? 0) > 1 ? "x" : ""} copié${(corps.copies ?? 0) > 1 ? "s" : ""}`,
        corps.conges ? `${corps.conges} laissé${corps.conges > 1 ? "s" : ""} de côté (congé)` : null,
        corps.partis ? `${corps.partis} d'un salarié parti` : null,
      ].filter(Boolean);
      onFait(`${morceaux.join(", ")}.`);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "La copie n'a pas abouti. Réessayez.");
      setEnvoi(false);
    }
  }

  const lundis = [-1, -2, -3, -4].map((k) => isoDe(lundi + k * 7));

  return (
    <div className="animate-rise space-y-3 rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <Copy className="size-4 text-accent" />
        <p className="flex-1 text-[15px] font-semibold text-ink">Copier une semaine dans celle-ci</p>
        <button type="button" onClick={onFermer} aria-label="Fermer" className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-hover">
          <X className="size-4" />
        </button>
      </div>
      <p className="text-[13px] text-ink-muted">
        Chaque créneau est reposé le même jour de la semaine, aux mêmes heures. Un salarié en congé ou parti n&apos;est pas replanifié. La semaine affichée doit être vide.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {lundis.map((l, i) => (
          <button
            key={l}
            type="button"
            aria-pressed={source === l}
            onClick={() => setSource(l)}
            className={`rounded-lg border px-3 py-1.5 text-[13px] transition-colors ${source === l ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-muted hover:bg-surface-hover"}`}
          >
            {i === 0 ? "La semaine précédente" : `Il y a ${i + 1} semaines`} · {titreSemaine(numero(l), 5).replace("Semaine ", "")}
          </button>
        ))}
      </div>
      {erreur ? <p role="alert" className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onFermer} disabled={envoi}>
          Annuler
        </Button>
        <Button variant="primary" onClick={copier} disabled={envoi}>
          {envoi ? "Copie…" : "Copier"}
        </Button>
      </div>
    </div>
  );
}
