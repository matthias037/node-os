"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckSquare, Clock, GitBranch, Play, RotateCcw } from "lucide-react";
import { DocumentErp, type ContexteFiche } from "@/components/erp/document-view";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { formaterDate } from "@/components/erp/liste-view";
import { lignesEnfants, listerDocuments, mettreAJourDocument, type DocumentFrappe } from "@/lib/erp/api";
import { traduireTerme } from "@/lib/erp/lexique";
import {
  avancementParTaches,
  champsPourEtat,
  heuresTotales,
  libelleHeures,
  retardJours,
  transitionsTache,
} from "@/lib/gantt/fiche";

/**
 * La fiche d'un projet ou d'une tâche : la fiche générique, plus ce qu'un
 * chef de chantier y cherche.
 *
 * ── Le point de vue ─────────────────────────────────────────────────────────
 *
 * Un planning se vit sur le PROJET (Asana, Monday, Notion) : ses tâches et
 * leur état sous les yeux, le temps passé, une tâche de plus en un clic. Et
 * une tâche avance d'un geste — démarrer, terminer, rouvrir — sans ouvrir un
 * formulaire pour changer un menu déroulant.
 *
 *   Projet     avancement et retard en tête ; nouvelle tâche, saisir du temps ;
 *              ses tâches (état, échéance, avancement), le temps passé.
 *   Tâche      état, avancement et retard en tête ; démarrer / terminer / à
 *              relire / rouvrir (avec `completed_on`, qu'ERPNext attend) ;
 *              saisir du temps, sous-tâche ; son projet, ses sous-tâches, ses
 *              dépendances, le temps passé.
 *   Feuille    ses projets et tâches, en liens.
 *
 * ⚠️  Même kit, même DA : une seule action `primary` par fiche.
 */

const aujourdhui = () => new Date().toISOString().slice(0, 10);

export function FicheGantt({ slug, nom }: { slug: string; nom: string }) {
  const router = useRouter();
  const nouveau = (cible: string, params: Record<string, string>) =>
    router.push(`/gantt/${cible}/nouveau?${new URLSearchParams(params).toString()}`);

  switch (slug) {
    case "projets":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => {
            const retard = retardJours(ctx.doc, "expected_end_date", aujourdhui());
            const pct = Math.round(Number(ctx.doc.percent_complete) || 0);
            return (
              <>
                <StatusPill status={String(ctx.doc.status ?? "Open")} />
                <span className="flex items-center gap-2 text-[13px] text-ink-muted">
                  <span className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-2">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="tabular-nums">{pct} %</span>
                  {ctx.doc.expected_end_date ? <span>· fin prévue le {formaterDate(ctx.doc.expected_end_date)}</span> : null}
                  {retard > 0 ? <span className="font-medium text-[var(--color-danger)]">· {retard} jour{retard > 1 ? "s" : ""} de retard</span> : null}
                </span>
              </>
            );
          }}
          actions={(ctx) => {
            const statut = String(ctx.doc.status ?? "Open");
            return (
              <>
                <Button variant="primary" icon={CheckSquare} disabled={ctx.action !== null} onClick={() => nouveau("taches", { project: nom })}>
                  Nouvelle tâche
                </Button>
                <Button variant="secondary" icon={Clock} disabled={ctx.action !== null} onClick={() => nouveau("feuilles-temps", { parent_project: nom, "ligne.project": nom })}>
                  Saisir du temps
                </Button>
                {statut === "Open" || statut === "On hold" ? (
                  <Button variant="secondary" icon={CheckSquare} disabled={ctx.action !== null} onClick={() => void ctx.executer("terminer", async () => { await mettreAJourDocument("Project", nom, { status: "Completed", percent_complete: 100 }); })}>
                    {ctx.action === "terminer" ? "Clôture…" : "Terminer le projet"}
                  </Button>
                ) : (
                  <Button variant="secondary" icon={RotateCcw} disabled={ctx.action !== null} onClick={() => void ctx.executer("rouvrir", async () => { await mettreAJourDocument("Project", nom, { status: "Open" }); })}>
                    {ctx.action === "rouvrir" ? "Réouverture…" : "Rouvrir"}
                  </Button>
                )}
              </>
            );
          }}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauTaches filtres={{ project: nom }} titre="Tâches du projet" vide="Aucune tâche : créez la première depuis le bouton ci-dessus." delay={2} />
              <PanneauTemps filtres={{ project: nom, docstatus: 1 }} delay={3} />
              {typeof ctx.doc.customer === "string" && ctx.doc.customer ? (
                <Section title="Client" delay={4}>
                  <Link href={`/erp/clients/${encodeURIComponent(ctx.doc.customer)}`} className="text-sm font-medium text-ink underline-offset-2 hover:text-accent-strong hover:underline">
                    {ctx.doc.customer}
                  </Link>
                </Section>
              ) : null}
            </div>
          )}
        />
      );

    case "taches":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => {
            const retard = retardJours(ctx.doc, "exp_end_date", aujourdhui());
            const pct = Math.round(Number(ctx.doc.progress) || 0);
            return (
              <>
                <StatusPill status={String(ctx.doc.status ?? "Open")} />
                <span className="flex items-center gap-2 text-[13px] text-ink-muted">
                  <span className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-2">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="tabular-nums">{pct} %</span>
                  {ctx.doc.exp_end_date ? <span>· pour le {formaterDate(ctx.doc.exp_end_date)}</span> : null}
                  {retard > 0 ? <span className="font-medium text-[var(--color-danger)]">· {retard} jour{retard > 1 ? "s" : ""} de retard</span> : null}
                  {ctx.doc.priority && ctx.doc.priority !== "Medium" ? <span>· priorité {traduireTerme(String(ctx.doc.priority)).toLowerCase()}</span> : null}
                </span>
              </>
            );
          }}
          actions={(ctx) => {
            const projet = typeof ctx.doc.project === "string" ? ctx.doc.project : "";
            return (
              <>
                {transitionsTache(String(ctx.doc.status ?? "Open")).map((t) => (
                  <Button
                    key={t.vers}
                    variant={t.principale ? "primary" : "secondary"}
                    icon={t.vers === "Working" ? Play : t.vers === "Open" ? RotateCcw : CheckSquare}
                    disabled={ctx.action !== null}
                    onClick={() => void ctx.executer(t.vers, async () => { await mettreAJourDocument("Task", nom, champsPourEtat(t.vers, aujourdhui())); })}
                  >
                    {ctx.action === t.vers ? "…" : t.libelle}
                  </Button>
                ))}
                <Button variant="secondary" icon={Clock} disabled={ctx.action !== null} onClick={() => nouveau("feuilles-temps", { ...(projet ? { parent_project: projet, "ligne.project": projet } : {}), "ligne.task": nom })}>
                  Saisir du temps
                </Button>
                <Button variant="secondary" icon={GitBranch} disabled={ctx.action !== null} onClick={() => nouveau("taches", { parent_task: nom, ...(projet ? { project: projet } : {}) })}>
                  Sous-tâche
                </Button>
              </>
            );
          }}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              {typeof ctx.doc.project === "string" && ctx.doc.project ? (
                <Section title="Projet" delay={2}>
                  <Link href={`/gantt/projets/${encodeURIComponent(ctx.doc.project)}`} className="text-sm font-medium text-ink underline-offset-2 hover:text-accent-strong hover:underline">
                    {ctx.doc.project}
                  </Link>
                  {typeof ctx.doc.parent_task === "string" && ctx.doc.parent_task ? (
                    <p className="mt-1 text-[13px] text-ink-muted">
                      Sous-tâche de{" "}
                      <Link href={`/gantt/taches/${encodeURIComponent(ctx.doc.parent_task)}`} className="underline-offset-2 hover:text-accent-strong hover:underline">
                        {ctx.doc.parent_task}
                      </Link>
                    </p>
                  ) : null}
                </Section>
              ) : null}
              <PanneauTaches filtres={{ parent_task: nom }} titre="Sous-tâches" vide="Aucune sous-tâche." delay={3} />
              <PanneauTemps filtres={{ task: nom, docstatus: 1 }} delay={4} />
              <PanneauDependances doc={ctx.doc} delay={5} />
            </div>
          )}
        />
      );

    case "feuilles-temps":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <>
              <StatusPill status={String(ctx.doc.docstatus === 2 ? "Cancelled" : ctx.doc.status ?? "Draft")} />
              <span className="text-[13px] text-ink-muted">
                {libelleHeures(Number(ctx.doc.total_hours) || 0)}
                {ctx.doc.start_date ? ` · ${formaterDate(ctx.doc.start_date)}${ctx.doc.end_date && ctx.doc.end_date !== ctx.doc.start_date ? ` → ${formaterDate(ctx.doc.end_date)}` : ""}` : ""}
              </span>
            </>
          )}
          apres={(ctx) => {
            const lignes = Array.isArray(ctx.doc.time_logs) ? (ctx.doc.time_logs as Record<string, unknown>[]) : [];
            const cibles = new Map<string, { projet: string | null; tache: string | null; heures: number }>();
            for (const l of lignes) {
              const projet = typeof l.project === "string" && l.project ? l.project : null;
              const tache = typeof l.task === "string" && l.task ? l.task : null;
              const cle = `${projet ?? ""}|${tache ?? ""}`;
              const c = cibles.get(cle) ?? { projet, tache, heures: 0 };
              c.heures += Number(l.hours) || 0;
              cibles.set(cle, c);
            }
            const liste = [...cibles.values()].filter((c) => c.projet || c.tache);
            return (
              <Section title="Projets et tâches de cette feuille" delay={2}>
                {liste.length === 0 ? (
                  <p className="text-[13px] text-ink-muted">Aucune ligne ne vise un projet ou une tâche.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {liste.map((c, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13px]">
                        {c.projet ? (
                          <Link href={`/gantt/projets/${encodeURIComponent(c.projet)}`} className="font-medium text-ink underline-offset-2 hover:text-accent-strong hover:underline">
                            {c.projet}
                          </Link>
                        ) : null}
                        {c.tache ? (
                          <Link href={`/gantt/taches/${encodeURIComponent(c.tache)}`} className="text-ink-muted underline-offset-2 hover:text-accent-strong hover:underline">
                            {c.tache}
                          </Link>
                        ) : null}
                        <span className="ml-auto tabular-nums text-ink-muted">{libelleHeures(c.heures)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            );
          }}
        />
      );

    default:
      return <DocumentErp slug={slug} nom={nom} />;
  }
}

/** Les tâches d'un projet (ou les sous-tâches d'une tâche), avec leur état. */
function PanneauTaches({ filtres, titre, vide, delay }: { filtres: Record<string, unknown>; titre: string; vide: string; delay: number }) {
  const [taches, setTaches] = useState<DocumentFrappe[] | null>(null);
  useEffect(() => {
    let vivant = true;
    listerDocuments("Task", { champs: ["subject", "status", "progress", "exp_end_date", "priority"], filtres, triPar: "exp_end_date", sens: "asc", limite: 50 })
      .then((l) => {
        if (vivant) setTaches(l);
      })
      .catch(() => {
        if (vivant) setTaches([]);
      });
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(filtres)]);
  const avancement = taches ? avancementParTaches(taches) : null;
  return (
    <Section title={titre} description={avancement && avancement.total > 0 ? `${avancement.faites} terminée${avancement.faites > 1 ? "s" : ""} sur ${avancement.total} · ${avancement.pct} %` : undefined} delay={delay}>
      {taches === null ? (
        <p className="text-[13px] text-ink-faint">Chargement…</p>
      ) : taches.length === 0 ? (
        <p className="text-[13px] text-ink-muted">{vide}</p>
      ) : (
        <ul className="divide-y divide-line">
          {taches.map((t) => {
            const retard = retardJours(t, "exp_end_date", aujourdhui());
            return (
              <li key={t.name}>
                <Link href={`/gantt/taches/${encodeURIComponent(t.name)}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13px] transition-colors hover:text-accent-strong">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{String(t.subject ?? t.name)}</span>
                  <StatusPill status={String(t.status ?? "")} />
                  <span className="tabular-nums text-ink-muted">{Math.round(Number(t.progress) || 0)} %</span>
                  {t.exp_end_date ? <span className={`tabular-nums ${retard > 0 ? "text-[var(--color-danger)]" : "text-ink-faint"}`}>{formaterDate(t.exp_end_date)}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** Le temps passé, lu dans les lignes des feuilles validées. */
function PanneauTemps({ filtres, delay }: { filtres: Record<string, unknown>; delay: number }) {
  const [lignes, setLignes] = useState<DocumentFrappe[] | null>(null);
  useEffect(() => {
    let vivant = true;
    lignesEnfants("Timesheet Detail", "Timesheet", filtres, ["hours", "activity_type", "task", "project", "from_time"])
      .then((l) => {
        if (vivant) setLignes(l);
      })
      .catch(() => {
        if (vivant) setLignes([]);
      });
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(filtres)]);
  const total = lignes ? heuresTotales(lignes) : 0;
  const parActivite = new Map<string, number>();
  for (const l of lignes ?? []) {
    const a = String(l.activity_type ?? "Sans activité");
    parActivite.set(a, (parActivite.get(a) ?? 0) + (Number(l.hours) || 0));
  }
  return (
    <Section title="Temps passé" description={lignes && lignes.length > 0 ? `${libelleHeures(total)} sur ${lignes.length} ligne${lignes.length > 1 ? "s" : ""} de feuilles validées` : undefined} delay={delay}>
      {lignes === null ? (
        <p className="text-[13px] text-ink-faint">Chargement…</p>
      ) : lignes.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Aucun temps validé. « Saisir du temps » ouvre une feuille prête à remplir.</p>
      ) : (
        <ul className="divide-y divide-line">
          {[...parActivite.entries()].sort((a, b) => b[1] - a[1]).map(([activite, heures]) => (
            <li key={activite} className="flex items-center justify-between gap-3 py-2 text-[13px]">
              <span className="text-ink">{traduireTerme(activite)}</span>
              <span className="tabular-nums text-ink-muted">{libelleHeures(heures)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Ce dont la tâche dépend (`depends_on`). */
function PanneauDependances({ doc, delay }: { doc: DocumentFrappe; delay: number }) {
  const deps = Array.isArray(doc.depends_on) ? (doc.depends_on as Record<string, unknown>[]) : [];
  if (deps.length === 0) return null;
  return (
    <Section title="Dépend de" delay={delay}>
      <ul className="divide-y divide-line">
        {deps.map((d, i) => (
          <li key={i} className="py-2 text-[13px]">
            <Link href={`/gantt/taches/${encodeURIComponent(String(d.task ?? ""))}`} className="font-medium text-ink underline-offset-2 hover:text-accent-strong hover:underline">
              {String(d.subject ?? d.task ?? "")}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export type { ContexteFiche };
