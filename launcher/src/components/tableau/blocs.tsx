"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Clock, ExternalLink, Loader2 } from "lucide-react";
import { CreditsBlock } from "@/components/credits/credits-block";
import type { Bloc } from "@/lib/tableau/disposition";
import { adresseDIntegration } from "@/lib/tableau/disposition";
import { DEFINITIONS_SERIES, nombreDeTexte, type Serie } from "@/lib/tableau/series-calcul";
import { GraphiqueAnneau, GraphiqueTemps } from "@/components/tableau/graphiques";

/**
 * Le contenu de chaque bloc du tableau de bord (26/10/2026). Les cartes, les
 * barres de répartition et l'activité sont celles de l'écran d'avant, déplacées
 * ici sans changer leur logique : les trois états d'un indicateur (mesuré,
 * vide, injoignable) ne se ressemblent toujours pas.
 */

export interface Metric {
  key: string;
  groupe: string;
  label: string;
  value: string;
  hint?: string;
  etat: "mesure" | "vide" | "injoignable";
  href?: string;
  action?: { libelle: string; href: string };
}

export interface Repartition {
  libelle: string;
  valeur: number;
  part: number;
}

export interface Payload {
  role: "manager" | "employee";
  plan: string;
  planLabel: string;
  tenantName: string;
  metrics: Metric[];
  credits: { balance: number; included: number; spent30d: number; parLogiciel: Repartition[]; parPersonne: Repartition[] };
  activity: Array<{ id: string; app: string; title: string; subtitle?: string; at: string; href?: string }>;
  notMeasuredYet: string[];
}

const nombre = (v: number) => new Intl.NumberFormat("fr-FR").format(v);

/** `Intl` lève sur une date invalide ; un tiret vaut mieux qu'un écran cassé. */
function quand(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const minutes = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 60 * 24) return `il y a ${Math.round(minutes / 60)} h`;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(d);
}

function BarreRepartition({ ligne }: { ligne: Repartition }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="min-w-0 truncate text-ink">{ligne.libelle}</span>
        <span className="shrink-0 tabular-nums text-ink-muted">{nombre(ligne.valeur)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        {/* Un minimum visible : une part de 0,4 % rendrait une barre invisible. */}
        <div className="h-full rounded-full bg-accent-strong" style={{ width: `${Math.max(2, Math.round(ligne.part * 100))}%` }} />
      </div>
    </div>
  );
}

/** Une carte d'indicateur. Les trois états ne se ressemblent pas. */
export function Carte({ m, lien = true }: { m: Metric; lien?: boolean }) {
  const corps = (
    <div className="flex h-full flex-col gap-1.5 rounded-2xl border border-line bg-surface p-4 shadow-xs transition-colors hover:border-line-strong">
      <span className="text-xs font-medium text-ink-muted">{m.label}</span>
      <p className={`text-2xl font-bold tracking-tight ${m.etat === "mesure" ? "text-ink" : "text-ink-faint"}`}>{m.value}</p>
      {m.hint ? <p className={`text-[11px] ${m.etat === "injoignable" ? "text-amber-600" : "text-ink-faint"}`}>{m.hint}</p> : null}
      {m.action ? <span className="mt-auto inline-block text-[11px] font-medium text-accent-strong">{m.action.libelle} →</span> : null}
    </div>
  );
  const cible = m.action?.href ?? m.href;
  return lien && cible ? (
    <Link href={cible} className="block h-full">
      {corps}
    </Link>
  ) : (
    corps
  );
}

/** Le cadre commun : un titre, et le contenu qui remplit la hauteur. */
function Cadre({ titre, children, droite }: { titre?: string; children: React.ReactNode; droite?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-line bg-surface p-4 shadow-xs">
      {titre || droite ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          {titre ? <h3 className="min-w-0 truncate text-sm font-semibold text-ink">{titre}</h3> : <span />}
          {droite}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  );
}

/** Les séries déjà lues, partagées par les blocs : deux graphiques du même chiffre ne le lisent qu'une fois. */
const cacheSeries = new Map<string, Promise<Serie>>();
function lireSerie(cle: string): Promise<Serie> {
  if (!cacheSeries.has(cle)) {
    cacheSeries.set(
      cle,
      fetch(`/api/dashboard/series?cle=${cle}`, { cache: "no-store" }).then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as { serie?: Serie; error?: string };
        if (!r.ok || !d.serie) {
          cacheSeries.delete(cle);
          throw new Error(d.error ?? "Le graphique n'a pas pu être lu.");
        }
        return d.serie;
      }),
    );
  }
  return cacheSeries.get(cle)!;
}

function BlocGraphique({ bloc, data }: { bloc: Extract<Bloc, { type: "graphique" }>; data: Payload }) {
  const [serie, setSerie] = useState<Serie | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const locale = bloc.serie === "credits_logiciel";

  useEffect(() => {
    if (locale) return;
    let vivant = true;
    lireSerie(bloc.serie)
      .then((s) => vivant && setSerie(s))
      .catch((e: unknown) => vivant && setErreur(e instanceof Error ? e.message : "Graphique indisponible."));
    return () => {
      vivant = false;
    };
  }, [bloc.serie, locale]);

  const def = DEFINITIONS_SERIES.find((d) => d.cle === bloc.serie);
  const s: Serie | null = locale
    ? { cle: "credits_logiciel", titre: def?.titre ?? "", unite: "credits", points: data.credits.parLogiciel.map((p) => ({ libelle: p.libelle, valeur: p.valeur })) }
    : serie;

  return (
    <Cadre titre={bloc.titre || def?.titre}>
      {erreur ? (
        <p className="grid h-full place-items-center text-center text-sm text-ink-faint">{erreur}</p>
      ) : !s ? (
        <div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-ink-faint" /></div>
      ) : (
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1">
            {bloc.forme === "anneau" ? <GraphiqueAnneau points={s.points} unite={s.unite} /> : <GraphiqueTemps points={s.points} unite={s.unite} forme={bloc.forme} />}
          </div>
          {s.note ? <p className="pt-1 text-[11px] text-ink-faint">{s.note}</p> : null}
        </div>
      )}
    </Cadre>
  );
}

const COULEURS_NOTE = {
  jaune: "border-amber-200 bg-amber-50",
  bleu: "border-sky-200 bg-sky-50",
  vert: "border-emerald-200 bg-emerald-50",
  rose: "border-pink-200 bg-pink-50",
  gris: "border-line bg-surface-2",
} as const;

function BlocNote({ bloc, edition, onChange }: { bloc: Extract<Bloc, { type: "note" }>; edition: boolean; onChange: (b: Bloc) => void }) {
  return (
    <div className={`flex h-full flex-col rounded-2xl border p-4 ${COULEURS_NOTE[bloc.couleur]}`}>
      <input
        value={bloc.titre}
        onChange={(e) => onChange({ ...bloc, titre: e.target.value })}
        placeholder="Titre"
        className="w-full bg-transparent text-sm font-semibold text-ink outline-none placeholder:text-ink-faint"
        aria-label="Titre de la note"
      />
      <textarea
        value={bloc.texte}
        onChange={(e) => onChange({ ...bloc, texte: e.target.value })}
        placeholder={edition ? "Écrivez ici…" : "Écrivez ici…"}
        className="mt-1 min-h-0 w-full flex-1 resize-none bg-transparent text-sm leading-relaxed text-ink outline-none placeholder:text-ink-faint"
        aria-label="Texte de la note"
      />
    </div>
  );
}

function BlocTableau({ bloc }: { bloc: Extract<Bloc, { type: "tableau" }> }) {
  if (bloc.forme !== "tableau") {
    const points = bloc.lignes
      .map((l) => ({ libelle: l[bloc.colX] ?? "", valeur: nombreDeTexte(l[bloc.colY] ?? "") }))
      .filter((p): p is { libelle: string; valeur: number } => p.valeur !== null)
      .slice(0, 60);
    return (
      <Cadre titre={bloc.titre || "Tableau importé"}>
        {points.length === 0 ? (
          <p className="grid h-full place-items-center text-center text-sm text-ink-faint">La colonne « {bloc.colonnes[bloc.colY]} » ne contient pas de nombres.</p>
        ) : (
          <GraphiqueTemps points={points} unite="nombre" forme={bloc.forme} />
        )}
      </Cadre>
    );
  }
  return (
    <Cadre titre={bloc.titre || "Tableau importé"} droite={<span className="text-[11px] text-ink-faint">{nombre(bloc.lignes.length)} lignes</span>}>
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-surface">
          <tr>{bloc.colonnes.map((c, i) => <th key={i} className="whitespace-nowrap border-b border-line px-2 py-1.5 font-semibold text-ink-muted">{c}</th>)}</tr>
        </thead>
        <tbody>
          {bloc.lignes.slice(0, 200).map((l, i) => (
            <tr key={i} className="border-b border-line/60">
              {l.map((c, j) => <td key={j} className="whitespace-nowrap px-2 py-1 text-ink">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Cadre>
  );
}

function BlocIntegration({ bloc }: { bloc: Extract<Bloc, { type: "integration" }> }) {
  const hote = (() => {
    try {
      return new URL(bloc.url).hostname.replace(/^www\./, "");
    } catch {
      return bloc.url;
    }
  })();
  return (
    <Cadre
      titre={bloc.titre || hote}
      droite={
        <a href={bloc.url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-faint hover:text-ink">
          Ouvrir <ExternalLink className="size-3" />
        </a>
      }
    >
      <iframe
        src={adresseDIntegration(bloc.url)}
        title={bloc.titre || hote}
        className="h-full min-h-32 w-full rounded-lg border border-line bg-surface-2"
        sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    </Cadre>
  );
}

export function ContenuBloc({
  bloc,
  data,
  edition,
  onChange,
}: {
  bloc: Bloc;
  data: Payload;
  edition: boolean;
  onChange: (b: Bloc) => void;
}) {
  switch (bloc.type) {
    case "indicateur": {
      const m = data.metrics.find((x) => x.key === bloc.cle);
      return m ? <Carte m={m} lien={!edition} /> : <Indisponible texte="Cet indicateur n'existe pas avec votre forfait ou votre rôle." />;
    }
    case "groupe": {
      const cartes = data.metrics.filter((x) => x.groupe === bloc.groupe);
      if (cartes.length === 0) return <Indisponible texte={`« ${bloc.groupe} » n'est pas compris dans votre forfait.`} />;
      return (
        <div className="flex h-full flex-col">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">{bloc.groupe}</h3>
          <div className="grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(170px, 1fr))` }}>
            {cartes.map((m) => <Carte key={m.key} m={m} lien={!edition} />)}
          </div>
        </div>
      );
    }
    case "activite":
      return (
        <Cadre titre="Activité récente">
          {data.activity.length === 0 ? (
            <div className="grid h-full place-items-center text-center">
              <div>
                <Clock className="mx-auto size-5 text-ink-faint" />
                <p className="mt-2 text-sm text-ink-muted">Vos prochaines actions dans le CRM apparaîtront ici.</p>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {data.activity.map((a) => (
                <li key={a.id} className="flex items-start gap-3 py-2.5">
                  <span className="mt-0.5 shrink-0 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">{a.app}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{a.title}</p>
                    {a.subtitle ? <p className="truncate text-xs text-ink-muted">{a.subtitle}</p> : null}
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-faint">{quand(a.at)}</span>
                  {a.href && !edition ? (
                    <Link href={a.href} className="shrink-0 text-ink-faint hover:text-ink">
                      <ArrowUpRight className="size-4" />
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Cadre>
      );
    case "credits":
      return (
        <Cadre titre="Crédits IA">
          <CreditsBlock />
        </Cadre>
      );
    case "consommation":
      return (
        <Cadre titre={data.role === "manager" ? "Consommation de l'entreprise" : "Ma consommation"}>
          <p className="text-2xl font-bold tracking-tight text-ink">{nombre(data.credits.spent30d)}</p>
          <p className="text-xs text-ink-muted">crédits sur 30 jours</p>
          {data.credits.parLogiciel.length > 0 ? (
            <div className="mt-3 space-y-2 border-t border-line pt-3">
              <p className="text-[11px] font-medium text-ink-muted">Par logiciel</p>
              {data.credits.parLogiciel.map((l) => <BarreRepartition key={l.libelle} ligne={l} />)}
            </div>
          ) : null}
          {/* ⚠️  DIRIGEANT UNIQUEMENT, et la liste est VIDE côté serveur pour un salarié. */}
          {data.role === "manager" && data.credits.parPersonne.length > 0 ? (
            <div className="mt-3 space-y-2 border-t border-line pt-3">
              <p className="text-[11px] font-medium text-ink-muted">Qui utilise l&apos;IA</p>
              {data.credits.parPersonne.map((l) => <BarreRepartition key={l.libelle} ligne={l} />)}
            </div>
          ) : null}
        </Cadre>
      );
    case "graphique":
      return <BlocGraphique bloc={bloc} data={data} />;
    case "note":
      return <BlocNote bloc={bloc} edition={edition} onChange={onChange} />;
    case "integration":
      return <BlocIntegration bloc={bloc} />;
    case "tableau":
      return <BlocTableau bloc={bloc} />;
  }
}

function Indisponible({ texte }: { texte: string }) {
  return <div className="grid h-full place-items-center rounded-2xl border border-dashed border-line bg-surface-2 p-4 text-center text-xs text-ink-faint">{texte}</div>;
}
