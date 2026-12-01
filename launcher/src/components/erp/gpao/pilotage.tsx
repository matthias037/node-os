"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Box,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Factory,
  Gauge,
  Lightbulb,
  Loader2,
  Radio,
  User,
  Wrench,
  X,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { StatusPill } from "@/components/erp/status-pill";
import { Button } from "@/components/erp/button";
import { CLASSE_LIEN_BOUTON } from "@/components/ia/connecteurs-kit";
import { verifierPermission } from "@/lib/erp/api";
import { chargerAtelier, deplacerOrdre, travailEnCours, type DonneesAtelier, type TravailEnCours } from "@/lib/erp/gpao-api";
import {
  ajouterJours,
  datesDeplacees,
  estOuvre,
  ferieDu,
  joursEntre,
  lundiDe,
  niveauDeCharge,
  numeroDeSemaine,
  ouvreAPartirDe,
  retardDe,
  type Retard,
} from "@/lib/erp/gpao";
import {
  differences,
  ordonnancer,
  suggestionsPourRetard,
  type Indisponibilite,
  type PlacementFini,
  type Suggestion,
} from "@/lib/erp/ordonnancement";
import type { EtatDeMachine } from "@/lib/erp/maintenance";
import { nombreLisible } from "@/lib/erp/fabrication";
import { calculerAtelier as calculer, SEMAINES_DE_PILOTAGE as SEMAINES, type Calcul, type Ligne } from "@/lib/erp/atelier-calcul";

/**
 * Le pilotage de l'atelier — ce que le chef d'atelier ouvre le matin.
 *
 * ── Cinq vues, un panneau à la fois ─────────────────────────────────────────
 *
 *   Planning     quels ordres, quand, et lesquels ne tiendront pas leur date ?
 *                Un ordre se DÉPLACE en glissant sa barre : l'effet sur tout
 *                l'atelier s'affiche AVANT d'être écrit.
 *   Machines     la même chose vue poste par poste : qui passe après qui.
 *   Charge       quels postes débordent, quelle semaine, à cause de quoi ?
 *   Retards      pourquoi, et quoi faire — une suggestion qui n'ajoute aucun
 *                retard ailleurs, appliquée d'un geste.
 *   En direct    quelle machine tourne, sur quoi, avec qui.
 *
 * ── Deux placements, et pourquoi (17/10/2026) ──────────────────────────────
 *
 * Les DATES et les RETARDS viennent de l'ordonnancement à capacité finie
 * (`lib/erp/ordonnancement.ts`) : un tour ne fait qu'une série à la fois. La
 * CHARGE reste la demande brute (`placerOrdre`) : elle dit où l'atelier
 * déborde, ce que la capacité finie, par construction, ne montre jamais.
 */

type Onglet = "planning" | "machines" | "charge" | "retards" | "direct";

const ONGLETS: { cle: Onglet; libelle: string }[] = [
  { cle: "planning", libelle: "Planning" },
  { cle: "machines", libelle: "Machines" },
  { cle: "charge", libelle: "Charge" },
  { cle: "retards", libelle: "Retards" },
  { cle: "direct", libelle: "En direct" },
];

const LARGEUR_JOUR = 34;

/**
 * La colonne des ordres : 220 px, 132 sur un téléphone — à 375 px de large,
 * 220 ne laissait voir que trois jours de planning.
 */
// Le seuil `sm` de `globals.css` (600 points depuis le 25/10/2026).
const REQUETE_ETROITE = "(max-width: 599px)";
function useEtroit(): boolean {
  return useSyncExternalStore(
    (rappel) => {
      const m = window.matchMedia(REQUETE_ETROITE);
      m.addEventListener("change", rappel);
      return () => m.removeEventListener("change", rappel);
    },
    () => window.matchMedia(REQUETE_ETROITE).matches,
    () => false,
  );
}

function aujourdhuiIci(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function jourCourt(jour: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`));
}

function heures(h: number): string {
  return `${nombreLisible(Math.round(h * 10) / 10)} h`;
}

const TEINTE_RETARD: Record<Retard, { barre: string; libelle: string; pastille: string }> = {
  "en-retard": { barre: "bg-[var(--color-danger)]", libelle: "En retard", pastille: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]" },
  "a-risque": { barre: "bg-[var(--color-warn)]", libelle: "À risque", pastille: "bg-amber-500/15 text-[var(--color-warn)]" },
  "a-l-heure": { barre: "bg-sky-500", libelle: "À l'heure", pastille: "bg-sky-500/15 text-sky-600 dark:text-sky-400" },
  "sans-date": { barre: "bg-slate-400", libelle: "Sans date", pastille: "bg-surface-2 text-ink-muted" },
  termine: { barre: "bg-[var(--color-ok)]", libelle: "Terminé", pastille: "bg-emerald-500/15 text-[var(--color-ok)]" },
};

export function PilotageAtelier() {
  const [donnees, setDonnees] = useState<DonneesAtelier | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const etroit = useEtroit();
  const [choix, setChoix] = useState<Onglet | null>(null);
  const [peutDeplacer, setPeutDeplacer] = useState(false);
  const aujourdhui = useMemo(() => aujourdhuiIci(), []);
  // Relire = changer de version : l'effet relit, et seul son résultat écrit.
  const [version, setVersion] = useState(0);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let annule = false;
    chargerAtelier()
      .then((d) => {
        if (annule) return;
        setDonnees(d);
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(e instanceof Error ? e.message : "Lecture impossible.");
      });
    return () => {
      annule = true;
    };
  }, [version]);

  useEffect(() => {
    void verifierPermission("Work Order", "write").then(setPeutDeplacer).catch(() => setPeutDeplacer(false));
  }, []);

  const calcul = useMemo(() => (donnees ? calculer(donnees, aujourdhui) : null), [donnees, aujourdhui]);

  // Au téléphone, on vient voir ce qui brûle, pas un diagramme de six semaines.
  const aTraiter = calcul ? calcul.synthese.enRetard + calcul.synthese.aRisque : 0;
  const onglet: Onglet = choix ?? (etroit ? (aTraiter > 0 ? "retards" : "direct") : "planning");
  const surcharges = calcul ? calcul.charge.filter((c) => c.semaines.slice(0, 2).some((s) => s.taux > 1 + 1e-9)).map((c) => c.poste) : [];
  const enPanne = calcul ? [...calcul.etats].filter(([, e]) => e.etat === "en-panne").map(([n]) => n) : [];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Pilotage de l'atelier"
        description="Qui passe quand sur chaque machine, ce qui ne tiendra pas sa date, et quoi faire."
        action={
          <span className="flex flex-wrap gap-2">
            {/* Au téléphone, le menu les porte déjà : un seul lien ici. */}
            <Link href="/erp/maintenance" className={`${CLASSE_LIEN_BOUTON} max-sm:!hidden`}>
              Maintenance
            </Link>
            <Link href="/erp/atelier-3d" className={`${CLASSE_LIEN_BOUTON} max-sm:!hidden`}>
              Atelier 3D
            </Link>
            <Link href="/erp/besoins" className={CLASSE_LIEN_BOUTON}>
              Calcul des besoins
            </Link>
          </span>
        }
      />

      {erreur ? (
        <Section>
          <EmptyState icon={AlertTriangle} title="Lecture impossible" description={erreur} />
        </Section>
      ) : !calcul ? (
        <>
          <SkeletonStats />
          <Section flush>
            <SkeletonTable rows={6} />
          </Section>
        </>
      ) : (
        <>
          <StatRow>
            <StatTile
              label="En retard"
              value={String(calcul.synthese.enRetard)}
              hint={calcul.synthese.aRisque > 0 ? `et ${calcul.synthese.aRisque} à risque` : "ordres ouverts"}
              icon={Clock}
              tone={calcul.synthese.enRetard > 0 ? "danger" : calcul.synthese.aRisque > 0 ? "warn" : "ok"}
              onClick={() => setChoix("retards")}
            />
            <StatTile
              label="En cours"
              value={String(calcul.synthese.enCours)}
              hint={`${calcul.synthese.aLancer} à lancer`}
              icon={Factory}
              onClick={() => setChoix("direct")}
            />
            <StatTile
              label="Machine goulot"
              value={calcul.goulot ? `${Math.round(calcul.goulot.taux * 100)} %` : "—"}
              hint={calcul.goulot ? `${calcul.goulot.poste} · S${calcul.goulot.numero}` : "aucune charge"}
              icon={Gauge}
              tone={calcul.goulot && calcul.goulot.taux > 1 ? "warn" : "neutral"}
              onClick={() => setChoix("charge")}
            />
            <StatTile
              label={enPanne.length > 0 ? "En panne" : "Postes surchargés"}
              value={String(enPanne.length > 0 ? enPanne.length : surcharges.length)}
              hint={(enPanne.length > 0 ? enPanne : surcharges).slice(0, 2).join(", ") || "cette semaine ou la suivante"}
              icon={enPanne.length > 0 ? Wrench : Gauge}
              tone={enPanne.length > 0 ? "danger" : surcharges.length > 0 ? "warn" : "neutral"}
              onClick={() => setChoix(enPanne.length > 0 ? "machines" : "charge")}
            />
          </StatRow>

          {donnees?.tronque ? (
            <p className="text-[13px] text-[var(--color-warn)]">Plus de 300 ordres ouverts : seuls les 300 premiers sont pris en compte.</p>
          ) : null}

          <Section flush delay={1}>
            <div role="tablist" aria-label="Vue" className="flex gap-1.5 overflow-x-auto border-b border-line px-4 py-3 sm:px-5">
              {ONGLETS.map((o) => (
                <button
                  key={o.cle}
                  type="button"
                  role="tab"
                  aria-selected={onglet === o.cle}
                  onClick={() => setChoix(o.cle)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                    onglet === o.cle ? "bg-accent text-white" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  {o.libelle}
                  {o.cle === "retards" && aTraiter > 0 ? <span className="ml-1.5 rounded-full bg-white/25 px-1.5 text-[11px]">{aTraiter}</span> : null}
                </button>
              ))}
            </div>

            {calcul.lignes.length === 0 && onglet !== "direct" ? (
              <div className="p-5">
                <EmptyState
                  icon={CalendarRange}
                  title="Aucun ordre ouvert"
                  description="Lancez des fabrications depuis le calcul des besoins ou une nomenclature : elles apparaîtront ici, datées, avec la charge de vos postes."
                  action={
                    <Link href="/erp/besoins" className={CLASSE_LIEN_BOUTON}>
                      Calculer les besoins
                    </Link>
                  }
                />
              </div>
            ) : onglet === "planning" ? (
              <Planning calcul={calcul} aujourdhui={aujourdhui} peutDeplacer={peutDeplacer} onDeplace={recharger} />
            ) : onglet === "machines" ? (
              <ParMachine calcul={calcul} aujourdhui={aujourdhui} />
            ) : onglet === "charge" ? (
              <Charge calcul={calcul} />
            ) : onglet === "retards" ? (
              <Retards calcul={calcul} aujourdhui={aujourdhui} peutDeplacer={peutDeplacer} onDeplace={recharger} />
            ) : (
              <EnDirect calcul={calcul} />
            )}
          </Section>

          <details className="rounded-2xl border border-line bg-surface px-5 py-4 text-[13px] text-ink-muted">
            <summary className="cursor-pointer font-medium text-ink">Comment ces dates sont calculées</summary>
            <ul className="mt-3 list-disc space-y-1.5 pl-5">
              <li>Chaque machine fait ses opérations l&apos;une après l&apos;autre : les ordres en cours d&apos;abord, puis par début prévu, puis par date promise.</li>
              <li>Une machine donne ses heures du jour (7 h si ses horaires ne sont pas saisis), moins la maintenance prévue ; une machine en panne ne produit rien aujourd&apos;hui.</li>
              <li>Le temps se compte en heures dans la journée, sans horaires précis ; une opération attend que la précédente soit finie.</li>
              <li>La charge, elle, est la demande brute : ce que chaque poste devrait faire si tout démarrait à la date prévue.</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

// ── Le planning : une barre par ordre, découpée par opération ───────────────

/** Une teinte par poste, stable d'un écran à l'autre (ordre alphabétique). */
const TEINTES_POSTES = ["#0ea5e9", "#8b5cf6", "#f59e0b", "#10b981", "#ec4899", "#6366f1", "#14b8a6", "#f97316", "#84cc16", "#06b6d4"];
function teintesDesPostes(postes: readonly string[]): Map<string, string> {
  return new Map([...postes].sort((a, b) => a.localeCompare(b, "fr")).map((p, i) => [p, TEINTES_POSTES[i % TEINTES_POSTES.length]]));
}

function Planning({
  calcul,
  aujourdhui,
  peutDeplacer,
  onDeplace,
}: {
  calcul: Calcul;
  aujourdhui: string;
  peutDeplacer: boolean;
  onDeplace: () => void;
}) {
  const debut = lundiDe(aujourdhui);
  const nbJours = SEMAINES * 7;
  const jours = Array.from({ length: nbJours }, (_, i) => ajouterJours(debut, i));
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<{ ton: "ok" | "erreur"; texte: string } | null>(null);
  // Un déplacement ESSAYÉ : l'atelier recalculé s'affiche, rien n'est écrit tant qu'on ne valide pas.
  const [essai, setEssai] = useState<{ nom: string; decalage: number } | null>(null);
  const etroit = useEtroit();
  const libelle = etroit ? 132 : 220;
  const defilement = useRef<HTMLDivElement>(null);
  const decalageAujourdhui = joursEntre(debut, aujourdhui);
  useEffect(() => {
    if (defilement.current) defilement.current.scrollLeft = Math.max(0, (decalageAujourdhui - 1) * LARGEUR_JOUR);
  }, [decalageAujourdhui]);

  const teintes = useMemo(() => teintesDesPostes(calcul.postes.map((p) => p.nom)), [calcul.postes]);

  const simulation = useMemo(() => {
    if (!essai || essai.decalage === 0) return null;
    const ligne = calcul.lignes.find((l) => l.ordre.nom === essai.nom);
    if (!ligne) return null;
    const nouveauDebut = ouvreAPartirDe(ajouterJours(ligne.placement.debut, essai.decalage));
    const simule = ordonnancer(calcul.ordres, calcul.parNom, {
      aujourdhui,
      indisponibilites: calcul.indisponibilites,
      debuts: new Map([[essai.nom, nouveauDebut]]),
    });
    const changes = differences(calcul.ordres, calcul.fini, simule, aujourdhui);
    const compte = (m: ReadonlyMap<string, PlacementFini>) =>
      calcul.ordres.filter((o) => {
        const p = m.get(o.nom);
        return p && retardDe(o, p, aujourdhui) === "en-retard";
      }).length;
    return { ligne, nouveauDebut, simule, changes, avant: compte(calcul.fini), apres: compte(simule) };
  }, [essai, calcul, aujourdhui]);

  const valider = async () => {
    if (!simulation || !essai) return;
    const l = simulation.ligne;
    const dates = datesDeplacees(l.placement.debut, essai.decalage, joursEntre(l.placement.debut, l.placement.fin));
    setEnCours(true);
    setMessage(null);
    try {
      await deplacerOrdre(l.ordre.nom, dates);
      setEssai(null);
      onDeplace();
      setMessage({ ton: "ok", texte: `${l.ordre.nom} commence désormais le ${jourCourt(dates.planned_start_date.slice(0, 10))}` });
    } catch (e) {
      setMessage({ ton: "erreur", texte: e instanceof Error ? e.message : "Déplacement refusé." });
    } finally {
      setEnCours(false);
    }
  };

  const ouverts = calcul.lignes.filter((l) => l.retard !== "termine");
  const affiche = (l: Ligne): { placement: PlacementFini; retard: Retard } => {
    const p = simulation?.simule.get(l.ordre.nom);
    return p ? { placement: p, retard: retardDe(l.ordre, p, aujourdhui) } : { placement: l.placement, retard: l.retard };
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[12px] text-ink-muted sm:px-5">
        {(["en-retard", "a-risque", "a-l-heure"] as const).map((r) => (
          <span key={r} className="inline-flex items-center gap-1.5">
            <span className={`size-2.5 rounded-full ${TEINTE_RETARD[r].barre}`} />
            {TEINTE_RETARD[r].libelle}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rotate-45 bg-ink" />
          Livraison promise
        </span>
        {peutDeplacer ? <span className="text-ink-faint">Glissez une barre : l&apos;effet s&apos;affiche avant d&apos;être enregistré.</span> : null}
      </div>

      {simulation ? (
        <div role="status" className="mx-4 mb-3 rounded-xl border border-accent/30 bg-accent/5 p-3 text-[13px] sm:mx-5">
          <p className="font-medium text-ink">
            {simulation.ligne.ordre.nom} commencerait le {jourCourt(simulation.simule.get(simulation.ligne.ordre.nom)?.debut ?? simulation.nouveauDebut)} et finirait le{" "}
            {jourCourt(simulation.simule.get(simulation.ligne.ordre.nom)?.fin ?? simulation.nouveauDebut)}
          </p>
          <p className="mt-1 text-ink-muted">
            Retards dans l&apos;atelier : <strong className="text-ink">{simulation.avant}</strong> → <strong className={simulation.apres > simulation.avant ? "text-[var(--color-danger)]" : simulation.apres < simulation.avant ? "text-[var(--color-ok)]" : "text-ink"}>{simulation.apres}</strong>
            {simulation.changes.filter((c) => c.de !== c.vers).length > 0
              ? ` · ${simulation.changes
                  .filter((c) => c.de !== c.vers)
                  .slice(0, 4)
                  .map((c) => `${c.ordre} : ${TEINTE_RETARD[c.de].libelle.toLowerCase()} → ${TEINTE_RETARD[c.vers].libelle.toLowerCase()}`)
                  .join(" · ")}`
              : " · aucun ordre ne change d'état"}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" icon={Check} onClick={() => void valider()} disabled={enCours}>
              {enCours ? "Enregistrement…" : "Valider le déplacement"}
            </Button>
            <Button variant="ghost" icon={X} onClick={() => setEssai(null)} disabled={enCours}>
              Annuler
            </Button>
          </div>
        </div>
      ) : message ? (
        <p
          role="status"
          className={`mx-4 mb-3 rounded-lg px-3 py-2 text-[13px] sm:mx-5 ${
            message.ton === "ok" ? "bg-emerald-500/10 text-[var(--color-ok)]" : "bg-[var(--color-danger-soft)] text-[var(--color-danger)]"
          }`}
        >
          {message.texte}
        </p>
      ) : null}

      <div ref={defilement} className="overflow-x-auto border-t border-line">
        <div style={{ width: libelle + nbJours * LARGEUR_JOUR }} className="relative">
          <EnteteDesJours jours={jours} aujourdhui={aujourdhui} libelle={libelle} titre="Ordre" />
          {ouverts.map((l) => {
            const a = affiche(l);
            return (
              <LigneDePlanning
                key={l.ordre.nom}
                ligne={l}
                placement={a.placement}
                retard={a.retard}
                teintes={teintes}
                libelle={libelle}
                debut={debut}
                nbJours={nbJours}
                aujourdhui={aujourdhui}
                deplacable={peutDeplacer && !enCours && (essai === null || essai.nom === l.ordre.nom)}
                essaye={essai?.nom === l.ordre.nom}
                onGlisse={(n) => setEssai(n === 0 ? null : { nom: l.ordre.nom, decalage: n })}
                decalageEssai={essai?.nom === l.ordre.nom ? essai.decalage : 0}
              />
            );
          })}
          <div aria-hidden className="pointer-events-none absolute bottom-0 top-0 w-px bg-accent/60" style={{ left: libelle + (decalageAujourdhui + 0.5) * LARGEUR_JOUR }} />
        </div>
      </div>
      <p className="px-4 py-3 text-[12px] text-ink-faint sm:px-5">
        Chaque segment est une opération, de la couleur de sa machine. Survolez-le pour lire l&apos;opération, la machine et l&apos;attente.
      </p>
    </div>
  );
}

function EnteteDesJours({ jours, aujourdhui, libelle, titre }: { jours: string[]; aujourdhui: string; libelle: number; titre: string }) {
  return (
    <div className="sticky top-0 z-10 flex border-b border-line bg-surface">
      <div style={{ width: libelle }} className="sticky left-0 z-20 shrink-0 border-r border-line bg-surface px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint sm:px-4">
        {titre}
      </div>
      {jours.map((j) => {
        const lundi = new Date(`${j}T00:00:00Z`).getUTCDay() === 1;
        const weekend = !estOuvre(j);
        return (
          <div
            key={j}
            title={ferieDu(j) ?? undefined}
            style={{ width: LARGEUR_JOUR }}
            className={`shrink-0 py-1 text-center text-[10px] leading-tight ${weekend ? "bg-surface-2 text-ink-faint" : "text-ink-muted"} ${lundi ? "border-l border-line" : ""} ${j === aujourdhui ? "font-bold text-accent" : ""}`}
          >
            {lundi ? <div className="font-semibold text-ink">S{numeroDeSemaine(j)}</div> : <div>&nbsp;</div>}
            {Number(j.slice(8, 10))}
          </div>
        );
      })}
    </div>
  );
}

function LigneDePlanning({
  ligne,
  placement,
  retard,
  teintes,
  libelle,
  debut,
  nbJours,
  aujourdhui,
  deplacable,
  essaye,
  decalageEssai,
  onGlisse,
}: {
  ligne: Ligne;
  placement: PlacementFini;
  retard: Retard;
  teintes: Map<string, string>;
  libelle: number;
  debut: string;
  nbJours: number;
  aujourdhui: string;
  deplacable: boolean;
  essaye: boolean;
  decalageEssai: number;
  onGlisse: (jours: number) => void;
}) {
  const { ordre, client } = ligne;
  const glisse = useRef<{ x: number; base: number } | null>(null);
  const [visuel, setVisuel] = useState(0);
  const de = Math.max(0, joursEntre(debut, placement.debut));
  const a = Math.min(nbJours - 1, joursEntre(debut, placement.fin));
  const visible = a >= 0 && de < nbJours;
  const livraison = ordre.livraison ? joursEntre(debut, ordre.livraison) : null;
  const avancement = ordre.quantite > 0 ? Math.min(1, ordre.produit / ordre.quantite) : 0;
  const enCoursOp = placement.operations.find((o) => !o.sousTraite) ?? placement.operations[0];
  const borneMin = joursEntre(ligne.placement.debut, aujourdhui);

  return (
    <div className={`group flex border-b border-line last:border-b-0 ${essaye ? "bg-accent/5" : "hover:bg-surface-2/60"}`}>
      <Link
        href={`/erp/ordres-fabrication/${encodeURIComponent(ordre.nom)}`}
        style={{ width: libelle }}
        className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface px-3 py-2 group-hover:bg-surface-2 sm:px-4"
      >
        <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <span className={`size-2 shrink-0 rounded-full ${TEINTE_RETARD[retard].barre}`} />
          <span className="truncate">{ordre.designation}</span>
          <span className="shrink-0 text-ink-faint">× {nombreLisible(ordre.quantite)}</span>
        </span>
        <span className="block truncate text-[11px] text-ink-muted">
          {ordre.nom}
          {client ? ` · ${client}` : ""}
        </span>
      </Link>
      <div className="relative h-[56px] shrink-0" style={{ width: nbJours * LARGEUR_JOUR }}>
        {visible ? (
          <button
            type="button"
            disabled={!deplacable}
            aria-label={`${ordre.nom}, du ${jourCourt(placement.debut)} au ${jourCourt(placement.fin)} — flèches gauche et droite pour essayer un déplacement`}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") onGlisse(Math.max(borneMin, decalageEssai - 1));
              if (e.key === "ArrowRight") onGlisse(decalageEssai + 1);
              if (e.key === "Escape") onGlisse(0);
            }}
            onPointerDown={(e) => {
              if (!deplacable) return;
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              glisse.current = { x: e.clientX, base: decalageEssai };
            }}
            onPointerMove={(e) => {
              if (!glisse.current) return;
              setVisuel(Math.round((e.clientX - glisse.current.x) / LARGEUR_JOUR));
            }}
            onPointerUp={() => {
              if (!glisse.current) return;
              const total = Math.max(borneMin, glisse.current.base + visuel);
              glisse.current = null;
              setVisuel(0);
              // Un clic sans glisser ne lance rien.
              if (total !== decalageEssai) onGlisse(total);
            }}
            onPointerCancel={() => {
              glisse.current = null;
              setVisuel(0);
            }}
            style={{
              left: (de + visuel) * LARGEUR_JOUR + 2,
              width: Math.max(1, a - de + 1) * LARGEUR_JOUR - 4,
              touchAction: "pan-y",
            }}
            className={`absolute top-1/2 flex h-8 -translate-y-1/2 overflow-hidden rounded-lg text-left text-[11px] font-medium text-white ${
              deplacable ? "cursor-grab active:cursor-grabbing" : "cursor-default"
            } ${essaye || visuel !== 0 ? "ring-2 ring-accent ring-offset-1" : ""}`}
          >
            {/* Une bande par opération, de la couleur de sa machine. */}
            {placement.operations.map((op) => {
              const s = Math.max(de, joursEntre(debut, op.debut));
              const f = Math.min(a, joursEntre(debut, op.fin));
              if (f < de || s > a) return null;
              return (
                <span
                  key={`${op.operation}-${op.debut}`}
                  title={`${op.operation} · ${op.poste}${op.sousTraite ? " (sous-traité)" : ` · ${heures(op.heures)}`}${op.attenteJours > 0 ? ` · attend sa machine ${op.attenteJours} j` : ""}`}
                  className="absolute inset-y-0 border-r border-white/60"
                  style={{
                    left: (s - de) * LARGEUR_JOUR,
                    width: (f - s + 1) * LARGEUR_JOUR,
                    background: op.sousTraite ? "repeating-linear-gradient(45deg,#64748b,#64748b 4px,#94a3b8 4px,#94a3b8 8px)" : (teintes.get(op.poste) ?? "#64748b"),
                    opacity: 0.85,
                  }}
                />
              );
            })}
            <span className={`absolute inset-x-0 bottom-0 h-1.5 ${TEINTE_RETARD[retard].barre}`} />
            <span className="absolute left-0 top-0 h-1 bg-white/80" style={{ width: `${avancement * 100}%` }} />
            <span className="relative flex h-full min-w-0 items-center gap-1 px-2 pb-1 drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]">
              <span className="truncate">{enCoursOp ? `${enCoursOp.operation} · ${enCoursOp.poste}` : heures(placement.heuresRestantes)}</span>
            </span>
          </button>
        ) : null}
        {livraison !== null && livraison >= 0 && livraison < nbJours ? (
          <span
            aria-label={`Livraison promise le ${jourCourt(ordre.livraison!)}`}
            className="pointer-events-none absolute top-1/2 z-[1] size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-ink"
            style={{ left: (livraison + 0.5) * LARGEUR_JOUR }}
          />
        ) : null}
        {deplacable && visible ? (
          <span className="absolute right-1 top-0.5 hidden gap-0.5 group-hover:flex">
            <button type="button" aria-label="Essayer un jour plus tôt" onClick={() => onGlisse(Math.max(borneMin, decalageEssai - 1))} className="rounded bg-surface p-0.5 text-ink-muted shadow-xs hover:text-ink">
              <ChevronLeft className="size-3.5" />
            </button>
            <button type="button" aria-label="Essayer un jour plus tard" onClick={() => onGlisse(decalageEssai + 1)} className="rounded bg-surface p-0.5 text-ink-muted shadow-xs hover:text-ink">
              <ChevronRight className="size-3.5" />
            </button>
          </span>
        ) : null}
      </div>
    </div>
  );
}

// ── Les machines : qui passe après qui, sur chaque poste ─────────────────────

const TEINTE_ETAT: Record<EtatDeMachine, { libelle: string; classe: string }> = {
  "en-panne": { libelle: "En panne", classe: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]" },
  "en-maintenance": { libelle: "En maintenance", classe: "bg-violet-500/15 text-violet-600 dark:text-violet-400" },
  arretee: { libelle: "Arrêtée", classe: "bg-surface-2 text-ink-muted" },
  "a-entretenir": { libelle: "Entretien dû", classe: "bg-amber-500/15 text-[var(--color-warn)]" },
  "en-service": { libelle: "En service", classe: "bg-emerald-500/15 text-[var(--color-ok)]" },
};

function ParMachine({ calcul, aujourdhui }: { calcul: Calcul; aujourdhui: string }) {
  const debut = lundiDe(aujourdhui);
  const nbJours = SEMAINES * 7;
  const jours = Array.from({ length: nbJours }, (_, i) => ajouterJours(debut, i));
  const etroit = useEtroit();
  const libelle = etroit ? 132 : 220;
  const defilement = useRef<HTMLDivElement>(null);
  const decalageAujourdhui = joursEntre(debut, aujourdhui);
  useEffect(() => {
    if (defilement.current) defilement.current.scrollLeft = Math.max(0, (decalageAujourdhui - 1) * LARGEUR_JOUR);
  }, [decalageAujourdhui]);

  const retards = new Map(calcul.lignes.map((l) => [l.ordre.nom, l.retard]));

  // Les blocs de chaque poste, dans l'ordre où l'ordonnancement les a posés :
  // c'est l'ordre de passage dans la journée.
  const blocs = useMemo(() => {
    const curseur = new Map<string, number>();
    const parPoste = new Map<string, { ordre: string; operation: string; jour: string; debut: number; heures: number; cap: number }[]>();
    for (const p of calcul.fini.values()) {
      for (const oc of p.occupations) {
        if (oc.sousTraite || oc.heures <= 0) continue;
        const poste = calcul.parNom.get(oc.poste);
        const cap = poste ? poste.heuresParJour * poste.enParallele : 7;
        const cle = `${oc.poste}\u0000${oc.jour}`;
        const d = curseur.get(cle) ?? 0;
        curseur.set(cle, d + oc.heures);
        parPoste.set(oc.poste, [...(parPoste.get(oc.poste) ?? []), { ordre: p.ordre, operation: oc.operation, jour: oc.jour, debut: d, heures: oc.heures, cap }]);
      }
    }
    return parPoste;
  }, [calcul]);

  const indispo = new Map<string, Indisponibilite[]>();
  for (const i of calcul.indisponibilites) indispo.set(i.poste, [...(indispo.get(i.poste) ?? []), i]);
  const postes = calcul.postes.filter((p) => !p.sousTraite).map((p) => p.nom);
  for (const n of blocs.keys()) if (!postes.includes(n)) postes.push(n);

  return (
    <div>
      <div ref={defilement} className="overflow-x-auto">
        <div style={{ width: libelle + nbJours * LARGEUR_JOUR }} className="relative">
          <EnteteDesJours jours={jours} aujourdhui={aujourdhui} libelle={libelle} titre="Machine" />
          {postes.map((nom) => {
            const etat = calcul.etats.get(nom);
            return (
              <div key={nom} className="flex border-b border-line last:border-b-0">
                <Link
                  href={`/erp/maintenance?poste=${encodeURIComponent(nom)}`}
                  style={{ width: libelle }}
                  className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface px-3 py-2 hover:bg-surface-2 sm:px-4"
                >
                  <span className="block truncate text-[13px] font-medium text-ink">{nom}</span>
                  {etat ? <span className={`mt-0.5 inline-block rounded-full px-1.5 text-[10px] font-semibold ${TEINTE_ETAT[etat.etat].classe}`}>{TEINTE_ETAT[etat.etat].libelle}</span> : null}
                </Link>
                <div className="relative h-[52px] shrink-0" style={{ width: nbJours * LARGEUR_JOUR }}>
                  {(indispo.get(nom) ?? []).map((i) => {
                    const x = joursEntre(debut, i.jour);
                    if (x < 0 || x >= nbJours) return null;
                    return (
                      <span
                        key={`${i.jour}${i.motif}`}
                        title={`${i.motif} · ${heures(i.heures)}`}
                        className="absolute bottom-1 flex h-3 items-center justify-center rounded bg-violet-500/80 text-white"
                        style={{ left: x * LARGEUR_JOUR + 2, width: LARGEUR_JOUR - 4 }}
                      >
                        <Wrench className="size-2.5" />
                      </span>
                    );
                  })}
                  {(blocs.get(nom) ?? []).map((b, i) => {
                    const x = joursEntre(debut, b.jour);
                    if (x < 0 || x >= nbJours) return null;
                    const r = retards.get(b.ordre) ?? "a-l-heure";
                    return (
                      <Link
                        key={`${b.ordre}${b.jour}${i}`}
                        href={`/erp/ordres-fabrication/${encodeURIComponent(b.ordre)}`}
                        title={`${b.ordre} · ${b.operation} · ${heures(b.heures)} le ${jourCourt(b.jour)}`}
                        className={`absolute top-2 h-6 overflow-hidden rounded-[4px] border border-white/70 px-0.5 text-[9px] font-semibold leading-6 text-white ${TEINTE_RETARD[r].barre}`}
                        style={{ left: (x + Math.min(1, b.debut / b.cap)) * LARGEUR_JOUR, width: Math.max(4, (b.heures / b.cap) * LARGEUR_JOUR) }}
                      >
                        {b.ordre.replace(/^.*?-0*/, "")}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div aria-hidden className="pointer-events-none absolute bottom-0 top-0 w-px bg-accent/60" style={{ left: libelle + (decalageAujourdhui + 0.5) * LARGEUR_JOUR }} />
        </div>
      </div>
      <p className="px-4 py-3 text-[12px] text-ink-faint sm:px-5">
        Chaque bloc est le passage d&apos;un ordre sur la machine (son numéro), dans l&apos;ordre de la journée ; sa couleur dit si l&apos;ordre tient sa date. En violet : la maintenance prévue.
      </p>
    </div>
  );
}

// ── La charge : postes × semaines, et ce qui la remplit ──────────────────────

const TEINTE_CHARGE = {
  libre: "bg-surface-2 text-ink-faint",
  normal: "bg-emerald-500/15 text-[var(--color-ok)]",
  tendu: "bg-amber-500/20 text-[var(--color-warn)]",
  surcharge: "bg-[var(--color-danger-soft)] text-[var(--color-danger)] font-semibold",
} as const;

function Charge({ calcul }: { calcul: Calcul }) {
  const [ouverte, setOuverte] = useState<{ poste: string; lundi: string } | null>(null);
  const charge = calcul.charge;
  if (charge.length === 0) {
    return (
      <div className="p-5">
        <EmptyState
          icon={Gauge}
          title="Aucun poste de travail"
          description="Décrivez vos postes et leurs horaires : la charge se calcule à partir des gammes de vos ordres."
          action={
            <Link href="/erp/postes-travail/nouveau" className={CLASSE_LIEN_BOUTON}>
              Nouveau poste
            </Link>
          }
        />
      </div>
    );
  }
  const designations = new Map(calcul.ordres.map((o) => [o.nom, o.designation]));
  const detail = ouverte
    ? (() => {
        const fin = ajouterJours(ouverte.lundi, 7);
        const parOrdre = new Map<string, { operation: string; heures: number }>();
        for (const p of calcul.infinis) {
          for (const oc of p.occupations) {
            if (oc.poste !== ouverte.poste || oc.jour < ouverte.lundi || oc.jour >= fin || oc.sousTraite) continue;
            const d = parOrdre.get(oc.ordre) ?? { operation: oc.operation, heures: 0 };
            d.heures += oc.heures;
            parOrdre.set(oc.ordre, d);
          }
        }
        return [...parOrdre].sort((a, b) => b[1].heures - a[1].heures);
      })()
    : [];
  const semaines = charge[0].semaines;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-ink-faint">
            <th className="px-4 py-2 font-semibold sm:px-5">Poste</th>
            {semaines.map((s) => (
              <th key={s.lundi} className="px-2 py-2 text-center font-semibold">
                S{s.numero}
                <span className="block font-normal normal-case tracking-normal">{jourCourt(s.lundi)}</span>
              </th>
            ))}
            <th className="px-3 py-2 text-right font-semibold">Après</th>
          </tr>
        </thead>
        <tbody>
          {charge.map((p) => (
            <Fragment key={p.poste}>
              <tr className="border-b border-line last:border-b-0">
                <td className="px-4 py-2 sm:px-5">
                  <Link href={`/erp/postes-travail/${encodeURIComponent(p.poste)}`} className="font-medium text-ink hover:text-accent">
                    {p.poste}
                  </Link>
                  {p.horairesSupposes ? <span className="block text-[11px] text-[var(--color-warn)]">Horaires non saisis : 7 h par jour comptées</span> : null}
                </td>
                {p.semaines.map((s) => {
                  const niveau = niveauDeCharge(s.taux);
                  const actif = ouverte?.poste === p.poste && ouverte.lundi === s.lundi;
                  return (
                    <td key={s.lundi} className="px-1.5 py-1.5">
                      <button
                        type="button"
                        disabled={s.charge <= 0}
                        onClick={() => setOuverte(actif ? null : { poste: p.poste, lundi: s.lundi })}
                        title={`${heures(s.charge)} demandées pour ${heures(s.capacite)} ouvertes — cliquez pour voir les ordres`}
                        className={`block w-full min-w-[76px] rounded-lg px-2 py-1.5 text-center tabular-nums transition-shadow ${TEINTE_CHARGE[niveau]} ${actif ? "ring-2 ring-accent" : s.charge > 0 ? "hover:ring-1 hover:ring-line-strong" : ""}`}
                      >
                        {s.capacite > 0 ? `${Math.round(s.taux * 100)} %` : s.charge > 0 ? "fermé" : "—"}
                        <span className="block whitespace-nowrap text-[10px] font-normal opacity-80">
                          {heures(s.charge)} / {heures(s.capacite)}
                        </span>
                      </button>
                    </td>
                  );
                })}
                <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{p.auDela > 0 ? heures(p.auDela) : "—"}</td>
              </tr>
              {ouverte?.poste === p.poste ? (
                <tr className="border-b border-line bg-surface-2/50">
                  <td colSpan={semaines.length + 2} className="px-4 py-3 sm:px-5">
                    <p className="mb-2 text-[12px] font-semibold text-ink">
                      {p.poste} · semaine du {jourCourt(ouverte.lundi)} — ce qui la remplit
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {detail.map(([ordre, d]) => (
                        <li key={ordre}>
                          <Link href={`/erp/ordres-fabrication/${encodeURIComponent(ordre)}`} className="block rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] hover:border-line-strong">
                            <span className="font-medium text-ink">{ordre}</span> <span className="text-ink-muted">{designations.get(ordre)}</span>
                            <span className="block text-ink-muted">
                              {d.operation} · <strong className="text-ink">{heures(d.heures)}</strong>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[12px] text-ink-faint">Pour soulager ce poste, glissez l&apos;un de ces ordres dans le planning, ou ouvrez l&apos;onglet Retards : il propose quoi décaler.</p>
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-3 text-[12px] text-ink-faint sm:px-5">
        Charge = temps des opérations restantes si chaque ordre démarrait à sa date prévue. Capacité = horaires du poste × jours ouvrés à venir × fabrications en parallèle. Cliquez une case pour voir les ordres qui la remplissent.
      </p>
    </div>
  );
}

// ── Les retards : pourquoi, et quoi faire ─────────────────────────────────────

function Retards({
  calcul,
  aujourdhui,
  peutDeplacer,
  onDeplace,
}: {
  calcul: Calcul;
  aujourdhui: string;
  peutDeplacer: boolean;
  onDeplace: () => void;
}) {
  const aTraiter = calcul.lignes.filter((l) => l.retard === "en-retard" || l.retard === "a-risque");
  const [etat, setEtat] = useState<Record<string, string>>({});
  const suggestions = useMemo(() => {
    const m = new Map<string, Suggestion[]>();
    for (const l of aTraiter) {
      m.set(l.ordre.nom, suggestionsPourRetard(l.ordre.nom, calcul.ordres, calcul.parNom, { aujourdhui, indisponibilites: calcul.indisponibilites }, calcul.fini));
    }
    return m;
    // `aTraiter` se déduit de `calcul`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calcul, aujourdhui]);

  if (aTraiter.length === 0) {
    return (
      <div className="p-5">
        <EmptyState icon={Clock} title="Aucun retard" description="Tous les ordres ouverts tiennent leur date, machine par machine, au rythme de vos postes." />
      </div>
    );
  }

  const appliquer = async (s: Suggestion) => {
    const l = calcul.lignes.find((x) => x.ordre.nom === s.ordre);
    if (!l) return;
    setEtat((e) => ({ ...e, [s.ordre]: "…" }));
    try {
      await deplacerOrdre(s.ordre, datesDeplacees(s.nouveauDebut, 0, joursEntre(l.placement.debut, l.placement.fin)));
      onDeplace();
    } catch (e) {
      setEtat((x) => ({ ...x, [s.ordre]: e instanceof Error ? e.message : "Déplacement refusé." }));
    }
  };

  return (
    <ul className="divide-y divide-line">
      {aTraiter.map((l) => {
        const g = l.placement.goulot;
        const etatMachine = g ? calcul.etats.get(g.poste) : undefined;
        const s = suggestions.get(l.ordre.nom) ?? [];
        return (
          <li key={l.ordre.nom} className="px-4 py-3 sm:px-5">
            <Link href={`/erp/ordres-fabrication/${encodeURIComponent(l.ordre.nom)}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg transition-colors hover:bg-surface-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TEINTE_RETARD[l.retard].pastille}`}>{TEINTE_RETARD[l.retard].libelle}</span>
              {/* Au moins 60 % de la ligne pour le nom : au téléphone, la date passe dessous au lieu de l'écraser en « A… ». */}
              <span className="min-w-[60%] flex-1">
                <span className="block truncate text-[13px] font-medium text-ink">
                  {l.ordre.designation} × {nombreLisible(l.ordre.quantite)}
                </span>
                <span className="block truncate text-[12px] text-ink-muted">
                  {l.ordre.nom}
                  {l.client ? ` · ${l.client}` : ""}
                  {l.ordre.commande ? ` · ${l.ordre.commande}` : ""}
                </span>
              </span>
              <span className="text-[12px] text-ink-muted">
                Fin estimée <strong className="text-ink">{jourCourt(l.placement.fin)}</strong>
                {l.ordre.livraison ? (
                  <>
                    {" "}
                    · promise <strong className="text-ink">{jourCourt(l.ordre.livraison)}</strong>
                  </>
                ) : null}
              </span>
              <StatusPill status={l.ordre.statut} doctype="Work Order" />
            </Link>
            <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-ink-muted">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[var(--color-warn)]" />
              <span>
                {g
                  ? `Pourquoi : ${g.operation.toLowerCase()} attend ${g.poste} ${g.attenteJours} jour${g.attenteJours > 1 ? "s" : ""} ouvré${g.attenteJours > 1 ? "s" : ""}, occupé par d'autres ordres${etatMachine?.etat === "en-panne" ? " — et la machine est en panne" : ""}.`
                  : l.ordre.livraison && l.ordre.livraison < aujourdhui
                    ? "Pourquoi : la date promise est déjà passée."
                    : `Pourquoi : il reste ${heures(l.placement.heuresRestantes)} de travail, sans attente — la date promise est trop proche pour le temps de la gamme.`}
              </span>
            </p>
            {s.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {s.map((x) => (
                  <li key={x.ordre} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-[12px]">
                    <Lightbulb className="size-3.5 shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 text-ink">
                      {x.phrase} Retards : {x.retardsAvant} → {x.retardsApres}.
                    </span>
                    {peutDeplacer ? (
                      <Button onClick={() => void appliquer(x)} disabled={etat[x.ordre] === "…"}>
                        {etat[x.ordre] === "…" ? "Déplacement…" : "Appliquer"}
                      </Button>
                    ) : null}
                    {etat[x.ordre] && etat[x.ordre] !== "…" ? <span className="w-full text-[var(--color-danger)]">{etat[x.ordre]}</span> : null}
                  </li>
                ))}
              </ul>
            ) : g && l.retard === "en-retard" ? (
              <p className="mt-1.5 pl-5 text-[12px] text-ink-faint">
                Aucun décalage ne le rattrape sans en retarder un autre : heures supplémentaires sur {g.poste}, sous-traitance de l&apos;opération, ou une nouvelle date à convenir avec le client.
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

// ── En direct : quelle machine tourne, sur quoi, avec qui ────────────────────

function depuisQuand(horodatage: string): string {
  const t = Date.parse(horodatage.replace(" ", "T"));
  if (Number.isNaN(t)) return "";
  const minutes = Math.max(0, Math.round((Date.now() - t) / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

function EnDirect({ calcul }: { calcul: Calcul }) {
  const [travaux, setTravaux] = useState<TravailEnCours[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let annule = false;
    travailEnCours()
      .then((t) => !annule && setTravaux(t))
      .catch((e: unknown) => !annule && setErreur(e instanceof Error ? e.message : "Lecture impossible."));
    // Relu chaque minute : c'est un écran qu'on laisse ouvert dans l'atelier.
    const minuterie = window.setTimeout(() => setVersion((v) => v + 1), 60_000);
    return () => {
      annule = true;
      window.clearTimeout(minuterie);
    };
  }, [version]);

  if (erreur) return <div className="p-5 text-[13px] text-ink-muted">{erreur}</div>;
  if (!travaux)
    return (
      <div className="flex items-center gap-2 p-5 text-[13px] text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> Lecture des fiches en cours…
      </div>
    );

  const postes = calcul.postes.filter((p) => !p.sousTraite).map((p) => p.nom);
  for (const t of travaux) if (t.poste && !postes.includes(t.poste)) postes.push(t.poste);

  return (
    <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
      {postes.map((nom) => {
        const etat = calcul.etats.get(nom);
        const ici = travaux.filter((t) => t.poste === nom);
        const actifs = ici.filter((t) => t.pointes.length > 0);
        const tourne = actifs.length > 0;
        const enPanne = etat?.etat === "en-panne";
        return (
          <div
            key={nom}
            className={`rounded-xl border p-3 ${enPanne ? "border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)]" : tourne ? "border-emerald-500/40 bg-emerald-500/5" : "border-line bg-surface"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink">
                {enPanne ? (
                  <Wrench className="size-4 shrink-0 text-[var(--color-danger)]" />
                ) : tourne ? (
                  <Radio className="size-4 shrink-0 animate-pulse text-[var(--color-ok)]" />
                ) : (
                  <Box className="size-4 shrink-0 text-ink-faint" />
                )}
                <span className="truncate">{nom}</span>
              </span>
              <span className="shrink-0 text-[11px] font-medium text-ink-muted">
                {enPanne ? `en panne depuis ${etat?.depuis ? depuisQuand(etat.depuis) : "?"}` : tourne ? "en production" : "à l'arrêt"}
              </span>
            </div>
            {actifs.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {actifs.map((t) => (
                  <li key={t.fiche}>
                    <Link href={`/erp/fiches-travail/${encodeURIComponent(t.fiche)}`} className="block rounded-lg bg-surface/70 px-2.5 py-2 hover:bg-surface">
                      <span className="block truncate text-[12px] font-medium text-ink">
                        {t.operation} · {t.piece}
                      </span>
                      <span className="mt-1 flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                          <span className="block h-full bg-[var(--color-ok)]" style={{ width: `${t.quantite > 0 ? Math.min(100, (t.faites / t.quantite) * 100) : 0}%` }} />
                        </span>
                        <span className="text-[11px] tabular-nums text-ink-muted">
                          {nombreLisible(t.faites)}/{nombreLisible(t.quantite)}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ink-muted">
                        {t.pointes.map((p) => (
                          <span key={`${p.employe}${p.depuis}`} className="inline-flex items-center gap-1">
                            <User className="size-3" /> {p.employe} · {depuisQuand(p.depuis)}
                          </span>
                        ))}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : ici.length > 0 ? (
              <p className="mt-2 text-[12px] text-ink-muted">
                {ici.length} fiche{ici.length > 1 ? "s" : ""} en attente : {ici[0].operation} · {ici[0].piece}
              </p>
            ) : (
              <p className="mt-2 text-[12px] text-ink-faint">Rien de pointé.</p>
            )}
            {etat && etat.aEntretenir > 0 && !enPanne ? (
              <Link href={`/erp/maintenance?poste=${encodeURIComponent(nom)}`} className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-warn)] hover:underline">
                <Wrench className="size-3" /> {etat.aEntretenir} entretien{etat.aEntretenir > 1 ? "s" : ""} dû{etat.aEntretenir > 1 ? "s" : ""}
              </Link>
            ) : null}
          </div>
        );
      })}
      <p className="text-[12px] text-ink-faint sm:col-span-2 lg:col-span-3">Ce que la borne et les fiches de travail disent en ce moment. Relu chaque minute.</p>
    </div>
  );
}
