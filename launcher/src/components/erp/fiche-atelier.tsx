"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Lock, PackageCheck, Pause, Play, RotateCcw, Timer, TriangleAlert } from "lucide-react";

import { DocumentErp, type ContexteFiche } from "@/components/erp/document-view";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { inputClasses } from "@/components/erp/field";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { useMetier } from "@/lib/metier/contexte";
import { PanneauChiffrage } from "@/components/erp/gpao/chiffrage";
import { ImprimerFeuilles } from "@/components/erp/imprimer-feuilles";
import { CommandeDeLOrdre, PanneauBorne, PanneauControle, PanneauCouts, PanneauLots, PanneauSousTraitance } from "@/components/erp/gpao/panneaux";
import {
  cloreOrdre,
  declarationsDeLOrdre,
  mettreEnPause,
  reprendreOrdre,
  declarerProduction,
  ficheQuiRemplace,
  fichesDeLOrdre,
  pointerSurLaFiche,
  recreerLaFiche,
  retirerPointage,
  rouvrirLaFiche,
  soumettreDocument,
  stockDesArticles,
  verifierPermission,
  type DocumentFrappe,
} from "@/lib/erp/api";
import {
  avancementDe,
  avertissementDeFin,
  besoinsDeMatiere,
  cleDeStock,
  declarationPossible,
  dureeLisible,
  etatDeLaFiche,
  ligneDePointage,
  nombreLisible,
  plageLisible,
  prochaineFiche,
  quantiteDeclaree,
  type Declaration,
  type EtatDeFiche,
} from "@/lib/erp/fabrication";

/**
 * Les fiches de l'atelier : l'ordre de fabrication, la fiche de travail, et la
 * nomenclature d'où l'on lance.
 *
 * ── Ce que ces fiches font que la fiche générique ne sait pas faire ─────────
 *
 * Valider, annuler, supprimer : la fiche générique sait. Mais sur une
 * fabrication, chacun de ces gestes a une conséquence que seul l'écran peut
 * dire AVANT (voir `RessourceErp.gestesRetires`) :
 *
 *   Ordre     « Lancer » crée ses fiches de travail ; « Déclarer la production »
 *             sort la matière et entre les pièces ; « Clore » abandonne le reste.
 *   Fiche     « Pointer » ajoute un temps et des pièces ; « Terminer » compte en
 *             perte ce qui n'est pas pointé — c'est dit, et confirmé ; « Rouvrir »
 *             annule ET recrée, pour ne jamais laisser une opération sans fiche.
 *
 * Les règles sont dans `lib/erp/fabrication.ts`, mesurées sur un vrai ERPNext.
 * Ici, seulement l'écran.
 */

/** Un droit de la personne sur un type de document : faux tant qu'on ne sait pas. */
function useDroit(doctype: string, type: "write" | "create" | "submit" | "cancel", nom = ""): boolean {
  const [droit, setDroit] = useState(false);
  useEffect(() => {
    let annule = false;
    void verifierPermission(doctype, type, nom).then((d) => {
      if (!annule) setDroit(d);
    });
    return () => {
      annule = true;
    };
  }, [doctype, type, nom]);
  return droit;
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-4 text-[13px] text-ink-muted">{children}</p>;
}

/** Une barre d'avancement : ce qui est fait, sur ce qui est à faire. */
function Barre({ fait, total, perdu = 0 }: { fait: number; total: number; perdu?: number }) {
  const part = (n: number) => `${total > 0 ? Math.min(100, Math.max(0, (n / total) * 100)) : 0}%`;
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
      <div className="h-full bg-[var(--color-ok)] transition-[width] duration-500" style={{ width: part(fait) }} />
      {perdu > 0 ? <div className="h-full bg-[var(--color-danger)]/60" style={{ width: part(perdu) }} /> : null}
    </div>
  );
}

// ── L'ordre de fabrication ──────────────────────────────────────────────────

export function FicheOrdreDeFabrication({ nom }: { nom: string }) {
  const [declaration, setDeclaration] = useState(false);
  const [cloture, setCloture] = useState(false);
  const peutDeclarer = useDroit("Stock Entry", "create");
  const peutEcrire = useDroit("Work Order", "write", nom);

  return (
    <DocumentErp
      slug="ordres-fabrication"
      nom={nom}
      // Un seul des deux chemins de sortie à la fois. Tant que rien n'est
      // terminé ni déclaré, l'ordre s'ANNULE (et ses fiches partent avec) ;
      // après, ERPNext refuse de l'annuler : il se CLÔT. Et un ordre lancé ne
      // se supprime pas — il s'annule d'abord.
      sansGestes={(ctx) => [
        ...(avancementDe(ctx.doc).entame ? (["annuler"] as const) : []),
        ...(ctx.doc.docstatus === 1 ? (["supprimer"] as const) : []),
      ]}
      entete={(ctx) => {
        const a = avancementDe(ctx.doc);
        return (
          <>
            <StatusPill status={String(ctx.doc.status ?? "Draft")} doctype="Work Order" />
            {ctx.doc.docstatus === 1 ? (
              <span className="text-[13px] text-ink-muted">
                <span className="font-semibold tabular-nums text-ink">
                  {`${nombreLisible(a.produit)} / ${nombreLisible(a.quantite)}`}
                </span>
                {` ${a.quantite >= 2 ? "pièces" : "pièce"}`}
                {a.perdu > 0 ? ` · ${nombreLisible(a.perdu)} ${a.perdu >= 2 ? "perdues" : "perdue"}` : ""}
              </span>
            ) : null}
            <CommandeDeLOrdre doc={ctx.doc} />
          </>
        );
      }}
      actions={(ctx) => {
        const a = avancementDe(ctx.doc);
        const d = declarationPossible(a);
        return (
          <>
            {d.possible && peutDeclarer ? (
              <Button
                variant="primary"
                icon={PackageCheck}
                disabled={ctx.action !== null}
                onClick={() => {
                  setCloture(false);
                  setDeclaration((v) => !v);
                }}
              >
                Déclarer la production
              </Button>
            ) : null}
            {/* Clore n'est offert qu'à un ordre ENTAMÉ : avant, « Annuler le
                document » l'efface proprement ; après, il ne s'annule plus
                (voir `sansGestes`, plus haut). */}
            {/* Pause / reprise (17/10/2026) : un ordre lancé se met en pause et
                se reprend, fiches intactes — contrairement à la clôture. */}
            {a.lance && peutEcrire ? (
              <Button
                variant="ghost"
                icon={Pause}
                disabled={ctx.action !== null}
                onClick={() => void ctx.executer("pause", () => mettreEnPause(nom))}
              >
                {ctx.action === "pause" ? "Mise en pause…" : "Mettre en pause"}
              </Button>
            ) : null}
            {ctx.doc.docstatus === 1 && String(ctx.doc.status) === "Stopped" && peutEcrire ? (
              <Button
                variant="primary"
                icon={Play}
                disabled={ctx.action !== null}
                onClick={() => void ctx.executer("reprise", () => reprendreOrdre(nom))}
              >
                {ctx.action === "reprise" ? "Reprise…" : "Reprendre la fabrication"}
              </Button>
            ) : null}
            {a.lance && a.entame && peutEcrire && !cloture ? (
              <Button
                variant="secondary"
                icon={Lock}
                disabled={ctx.action !== null}
                onClick={() => {
                  setDeclaration(false);
                  setCloture(true);
                }}
              >
                Clore l&apos;ordre
              </Button>
            ) : null}
            <ImprimerFeuilles doctype="Work Order" doc={ctx.doc} />
          </>
        );
      }}
      apres={(ctx) => {
        const a = avancementDe(ctx.doc);
        const d = declarationPossible(a);
        // Les panneaux lisent ce qui se rattache à l'ordre : ils se relisent
        // quand l'ordre change (une déclaration, une clôture).
        const version = String(ctx.doc.modified ?? "");
        return (
          <>
            {cloture && a.lance ? (
              <Section delay={1}>
                <div className="flex flex-wrap items-center gap-3">
                  <p className="min-w-0 flex-1 text-[13px] text-ink">
                    Clore cet ordre ? Ce qui est fait reste ; le reste est abandonné, et un ordre clos ne se rouvre
                    pas.
                  </p>
                  <Button variant="ghost" disabled={ctx.action !== null} onClick={() => setCloture(false)}>
                    Non
                  </Button>
                  <Button
                    variant="danger"
                    icon={Lock}
                    disabled={ctx.action !== null}
                    onClick={() =>
                      void ctx.executer("clore", async () => {
                        await cloreOrdre(nom);
                        setCloture(false);
                      })
                    }
                  >
                    {ctx.action === "clore" ? "Clôture…" : "Oui, clore"}
                  </Button>
                </div>
              </Section>
            ) : null}

            {declaration && d.possible ? (
              <CarteDeclaration ctx={ctx} declaration={d} onFerme={() => setDeclaration(false)} />
            ) : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <PanneauOperations key={`ops-${version}`} doc={ctx.doc} attente={d.possible ? null : d.motif} delay={2} />
              <PanneauMatiere key={`mat-${version}`} doc={ctx.doc} delay={3} />
              {ctx.doc.docstatus === 1 ? (
                <PanneauDeclarations key={`dec-${version}`} ordre={nom} delay={4} />
              ) : null}
              {/* GPAO (16/10/2026) : le réel contre le prévu, et les lots. */}
              {ctx.doc.docstatus === 1 ? <PanneauCouts doc={ctx.doc} delay={5} /> : null}
              {ctx.doc.docstatus === 1 ? <PanneauLots ordre={ctx.doc} delay={6} /> : null}
            </div>
          </>
        );
      }}
    />
  );
}

/** Déclarer des pièces : ce qui va entrer, ce qui va sortir, puis le geste. */
function CarteDeclaration({
  ctx,
  declaration,
  onFerme,
}: {
  ctx: ContexteFiche;
  declaration: Extract<Declaration, { possible: true }>;
  onFerme: () => void;
}) {
  const id = useId();
  const [saisie, setSaisie] = useState(String(declaration.quantite));
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<{ mouvement: string; pieces: number } | null>(null);
  const enCours = ctx.action === "declarer";

  function confirmer() {
    setErreur(null);
    let quantite = declaration.quantite;
    let bonnes = declaration.bonnes;
    if (declaration.libre) {
      const lue = quantiteDeclaree(saisie, declaration.quantite);
      if ("erreur" in lue) {
        setErreur(lue.erreur);
        return;
      }
      quantite = lue.quantite;
      bonnes = lue.quantite;
    }
    void ctx.executer("declarer", async () => {
      const r = await declarerProduction(ctx.doc.name, quantite);
      setFait({ mouvement: r.mouvement, pieces: bonnes });
      // `executer` relit l'ordre : son état et ses compteurs suivent.
    });
  }

  if (fait) {
    return (
      <Section title="Production déclarée" delay={1}>
        <div className="space-y-3">
          <p className="flex items-start gap-2 text-[13px] text-ink">
            <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
            <span>
              {`${nombreLisible(fait.pieces)} ${fait.pieces >= 2 ? "pièces sont entrées" : "pièce est entrée"} en stock, et la matière en est sortie (${fait.mouvement}).`}
            </span>
          </p>
          <div className="flex justify-end">
            <Button variant="ghost" onClick={onFerme}>
              Fermer
            </Button>
          </div>
        </div>
      </Section>
    );
  }

  return (
    <Section
      title="Déclarer la production"
      description={
        declaration.libre
          ? "Les pièces entrent en stock, et leur matière en sort. Vous pouvez déclarer en plusieurs fois."
          : declaration.partielle
            ? "Un lot est terminé sur toutes les opérations : ses pièces entrent en stock maintenant, avec le coût du temps pointé. Les lots suivants se déclareront à leur tour."
            : "Toutes les opérations sont terminées : les pièces entrent en stock, en une fois, avec le coût du temps pointé."
      }
      delay={1}
    >
      <div className="space-y-4">
        {declaration.libre ? (
          <div className="max-w-xs space-y-1.5">
            <label htmlFor={`${id}-qte`} className="block text-[13px] font-medium text-ink">
              Pièces faites
            </label>
            <input
              id={`${id}-qte`}
              type="number"
              min={0}
              max={declaration.quantite}
              step="any"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              className={inputClasses(Boolean(erreur))}
            />
            <p className="text-xs text-ink-muted">{`Reste à déclarer : ${nombreLisible(declaration.quantite)}.`}</p>
          </div>
        ) : (
          <ul className="space-y-1.5 text-[13px] text-ink">
            <li>
              <span className="font-semibold tabular-nums">{nombreLisible(declaration.bonnes)}</span>
              {` ${declaration.bonnes >= 2 ? "pièces bonnes entrent" : "pièce bonne entre"} en stock.`}
            </li>
            {declaration.perdues > 0 ? (
              <li className="text-ink-muted">
                {`${nombreLisible(declaration.perdues)} ${
                  declaration.perdues >= 2
                    ? "sont comptées perdues : leur matière est consommée quand même."
                    : "est comptée perdue : sa matière est consommée quand même."
                }`}
              </li>
            ) : null}
            <li className="text-ink-muted">
              {`La matière de ${nombreLisible(declaration.quantite)} ${declaration.quantite >= 2 ? "pièces" : "pièce"} sort du stock.`}
            </li>
          </ul>
        )}

        {erreur ? (
          <p className="flex items-center gap-1.5 text-xs text-[var(--color-danger)]">
            <TriangleAlert className="size-3.5 shrink-0" />
            {erreur}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onFerme} disabled={enCours}>
            Annuler
          </Button>
          <Button variant="primary" icon={PackageCheck} onClick={confirmer} disabled={enCours}>
            {enCours ? "Enregistrement…" : "Confirmer"}
          </Button>
        </div>
      </div>
    </Section>
  );
}

/** Les opérations de l'ordre : avant le lancement, ce qui est prévu ; après, ses fiches de travail. */
function PanneauOperations({ doc, attente, delay }: { doc: DocumentFrappe; attente: string | null; delay: number }) {
  const lance = doc.docstatus === 1;
  const [fiches, setFiches] = useState<DocumentFrappe[] | null>(lance ? null : []);
  const { retires } = useMetier();
  const sansEcran = retires.includes("erp/fiches-travail");

  useEffect(() => {
    if (!lance) return;
    let annule = false;
    fichesDeLOrdre(doc.name)
      .then((l) => {
        if (!annule) setFiches(l);
      })
      .catch(() => {
        if (!annule) setFiches([]);
      });
    return () => {
      annule = true;
    };
  }, [doc.name, lance]);

  const prevues = Array.isArray(doc.operations) ? (doc.operations as Record<string, unknown>[]) : [];
  if (prevues.length === 0 && (fiches ?? []).length === 0) {
    // Un ordre sans gamme n'a pas de fiche : rien à suivre ici.
    return null;
  }
  const aFaire = prochaineFiche(fiches ?? []);
  const ouvert = doc.status === "In Process" || doc.status === "Not Started";

  return (
    <Section
      title="Opérations"
      description={
        !lance
          ? "Une fiche de travail par opération sera créée au lancement."
          : ouvert && attente
            ? attente
            : undefined
      }
      delay={delay}
      flush
    >
      {!lance ? (
        <ul className="divide-y divide-line">
          {prevues.map((o, i) => (
            <li key={String(o.name ?? i)} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate font-medium text-ink">{String(o.operation ?? "")}</span>
              <span className="truncate text-xs text-ink-muted">{String(o.workstation ?? "")}</span>
              <span className="tabular-nums text-ink-muted">{`${dureeLisible(Number(o.time_in_mins) || 0)} prévues`}</span>
            </li>
          ))}
        </ul>
      ) : fiches === null ? (
        <Vide>Chargement…</Vide>
      ) : fiches.length === 0 ? (
        <Vide>Cet ordre n&apos;a plus de fiche de travail.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {fiches.map((f) => {
            const e = etatDeLaFiche(f);
            const perdu = Number(f.process_loss_qty) || 0;
            const maintenant = ouvert && f.name === aFaire;
            const contenu = (
              <>
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                    {String(f.operation ?? "")}
                  </span>
                  {maintenant ? (
                    <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">
                      À faire maintenant
                    </span>
                  ) : (
                    <StatusPill status={String(f.status ?? "Open")} doctype="Job Card" />
                  )}
                </div>
                <div className="mt-1.5 flex items-center gap-3 text-xs text-ink-muted">
                  <span className="min-w-0 flex-1 truncate">{String(f.workstation ?? "")}</span>
                  {e.minutes > 0 ? <span className="tabular-nums">{dureeLisible(e.minutes)}</span> : null}
                  <span className="tabular-nums text-ink">{`${nombreLisible(e.fait)} / ${nombreLisible(e.quantite)}`}</span>
                </div>
                <div className="mt-2">
                  <Barre fait={e.fait} total={e.quantite} perdu={perdu} />
                </div>
              </>
            );
            return (
              <li key={f.name}>
                {sansEcran ? (
                  <div className="px-5 py-3">{contenu}</div>
                ) : (
                  <Link
                    href={`/erp/fiches-travail/${encodeURIComponent(f.name)}`}
                    className="block px-5 py-3 transition-colors hover:bg-surface-hover"
                  >
                    {contenu}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** La matière de l'ordre : ce qu'il faut encore sortir, et ce qui manque en stock. */
function PanneauMatiere({ doc, delay }: { doc: DocumentFrappe; delay: number }) {
  const lignes = Array.isArray(doc.required_items) ? (doc.required_items as Record<string, unknown>[]) : [];
  const articles = lignes.map((l) => String(l.item_code ?? "")).filter(Boolean);
  const cle = articles.join("\u0000");
  // `undefined` : lecture en cours. `null` : stock illisible (droits) — on ne
  // dit alors rien du stock, plutôt que d'annoncer un manque qu'on n'a pas vu.
  const [stock, setStock] = useState<Map<string, number> | null | undefined>(undefined);
  const ouvert = doc.docstatus !== 2 && doc.status !== "Completed" && doc.status !== "Closed";

  useEffect(() => {
    if (!ouvert || !cle) return;
    let annule = false;
    stockDesArticles(cle.split("\u0000"))
      .then((bins) => {
        if (annule) return;
        setStock(new Map(bins.map((b) => [cleDeStock(b.article, b.entrepot), b.quantite])));
      })
      .catch(() => {
        if (!annule) setStock(null);
      });
    return () => {
      annule = true;
    };
  }, [cle, ouvert]);

  if (lignes.length === 0) return null;
  const besoins = besoinsDeMatiere(doc, ouvert ? (stock ?? null) : null);
  const manques = besoins.filter((b) => b.manque > 0);

  return (
    <Section
      title="Matière"
      description={
        manques.length > 0
          ? `Il manque de la matière en stock pour ${manques.length > 1 ? `${manques.length} articles` : "un article"} : la déclaration sera refusée tant qu'elle n'est pas entrée.`
          : undefined
      }
      delay={delay}
      flush
    >
      <ul className="divide-y divide-line">
        {besoins.map((b) => (
          <li key={`${b.article}-${b.entrepot}`} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate text-ink">{b.designation}</span>
            {b.consomme > 0 ? (
              <span className="text-xs tabular-nums text-ink-muted">{`${nombreLisible(b.consomme)} sortis`}</span>
            ) : null}
            {ouvert && b.besoin > 0 ? (
              <span className="tabular-nums font-medium text-ink">{`${nombreLisible(b.besoin)} à sortir`}</span>
            ) : null}
            {ouvert && b.enStock !== null && b.besoin > 0 ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  b.manque > 0
                    ? "bg-[var(--color-danger-soft)] text-[var(--color-danger)]"
                    : "bg-[var(--color-ok)]/10 text-[var(--color-ok)]"
                }`}
              >
                {b.manque > 0 ? `manque ${nombreLisible(b.manque)}` : `${nombreLisible(b.enStock)} en stock`}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Les déclarations de l'ordre — pour les retrouver, et annuler celle qui serait fausse. */
function PanneauDeclarations({ ordre, delay }: { ordre: string; delay: number }) {
  const [declarations, setDeclarations] = useState<DocumentFrappe[] | null>(null);
  const { retires } = useMetier();
  const sansEcran = retires.includes("erp/mouvements-stock");

  useEffect(() => {
    let annule = false;
    declarationsDeLOrdre(ordre)
      .then((l) => {
        if (!annule) setDeclarations(l);
      })
      .catch(() => {
        if (!annule) setDeclarations([]);
      });
    return () => {
      annule = true;
    };
  }, [ordre]);

  if (declarations === null || declarations.length === 0) return null;

  return (
    <Section title="Déclarations" delay={delay} flush>
      <ul className="divide-y divide-line">
        {declarations.map((d) => {
          const perdu = Number(d.process_loss_qty) || 0;
          const bonnes = Math.max(0, (Number(d.fg_completed_qty) || 0) - perdu);
          return (
            <li key={d.name} className="flex items-center gap-3 px-5 py-2.5">
              {sansEcran ? (
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{d.name}</span>
              ) : (
                <Link
                  href={`/erp/mouvements-stock/${encodeURIComponent(d.name)}`}
                  className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline"
                >
                  {d.name}
                </Link>
              )}
              <span className="text-xs text-ink-muted">{formaterDate(d.posting_date)}</span>
              <span className="text-[13px] font-medium tabular-nums text-ink">
                {`${nombreLisible(bonnes)} ${bonnes >= 2 ? "pièces" : "pièce"}`}
              </span>
              {d.docstatus === 0 ? <StatusPill status="Draft" /> : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// ── La fiche de travail ─────────────────────────────────────────────────────

function aujourdhuiIci(): string {
  // La date de l'ATELIER, pas celle de Greenwich : à minuit et demi, un temps
  // pointé « aujourd'hui » ne doit pas partir à la veille.
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function heureIci(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function FicheDeTravail({ nom }: { nom: string }) {
  const router = useRouter();
  const [pointage, setPointage] = useState(false);
  const [fin, setFin] = useState(false);
  const peutEcrire = useDroit("Job Card", "write", nom);
  const peutTerminer = useDroit("Job Card", "submit", nom);
  const peutAnnuler = useDroit("Job Card", "cancel", nom);
  const peutCreer = useDroit("Job Card", "create");
  const { retires } = useMetier();
  const sansOrdre = retires.includes("erp/ordres-fabrication");

  function terminer(ctx: ContexteFiche) {
    void ctx.executer("terminer", async () => {
      await soumettreDocument("Job Card", nom);
      setFin(false);
      setPointage(false);
    });
  }

  // Les gestes de la fiche, selon son état ; « Imprimer » s'y ajoute toujours.
  function gestes(ctx: ContexteFiche) {
      const e = etatDeLaFiche(ctx.doc);
      if (e.brouillon) {
        // Une seule action forte : pointer tant qu'il reste des pièces,
        // terminer quand elles y sont toutes.
        const resteAPointer = e.reste > 0 || e.temps.length === 0;
        return (
          <>
            {peutEcrire ? (
              <Button
                variant={resteAPointer ? "primary" : "secondary"}
                icon={Timer}
                disabled={ctx.action !== null}
                onClick={() => {
                  setFin(false);
                  setPointage((v) => !v);
                }}
              >
                Pointer
              </Button>
            ) : null}
            {peutTerminer && e.temps.length > 0 ? (
              <Button
                variant={resteAPointer ? "secondary" : "primary"}
                icon={Check}
                disabled={ctx.action !== null}
                onClick={() => {
                  setPointage(false);
                  // Terminer avant la fin compte des pièces en perte : c'est
                  // dit, et confirmé, avant d'écrire.
                  if (avertissementDeFin(e)) setFin(true);
                  else terminer(ctx);
                }}
              >
                {ctx.action === "terminer" ? "Enregistrement…" : "Terminer"}
              </Button>
            ) : null}
          </>
        );
      }
      if (e.terminee && peutAnnuler && peutCreer) {
        return (
          <Button
            variant="secondary"
            icon={RotateCcw}
            disabled={ctx.action !== null}
            onClick={() =>
              void ctx.executer("rouvrir", async () => {
                const neuve = await rouvrirLaFiche(nom);
                router.push(`/erp/fiches-travail/${encodeURIComponent(neuve)}`);
              })
            }
          >
            {ctx.action === "rouvrir" ? "Réouverture…" : "Rouvrir"}
          </Button>
        );
      }
      if (e.annulee && peutCreer) return <Recreer ctx={ctx} />;
      return null;
  }

  return (
    <DocumentErp
      slug="fiches-travail"
      nom={nom}
      entete={(ctx) => {
        const e = etatDeLaFiche(ctx.doc);
        return (
          <>
            <StatusPill status={String(ctx.doc.status ?? "Open")} doctype="Job Card" />
            <span className="text-[13px] text-ink-muted">
              <span className="font-semibold tabular-nums text-ink">
                {`${nombreLisible(e.fait)} / ${nombreLisible(e.quantite)}`}
              </span>
              {` ${e.quantite >= 2 ? "pièces" : "pièce"}`}
              {e.minutes > 0 ? ` · ${dureeLisible(e.minutes)}` : ""}
            </span>
          </>
        );
      }}
      actions={(ctx) => (
        <>
          {gestes(ctx)}
          <ImprimerFeuilles doctype="Job Card" doc={ctx.doc} />
        </>
      )}
      apres={(ctx) => {
        const e = etatDeLaFiche(ctx.doc);
        const avertissement = avertissementDeFin(e);
        const ordre = String(ctx.doc.work_order ?? "");
        return (
          <>
            {fin && e.brouillon && avertissement ? (
              <Section delay={1}>
                <div className="flex flex-wrap items-center gap-3">
                  <TriangleAlert className="size-4 shrink-0 text-[var(--color-warn)]" />
                  <p className="min-w-0 flex-1 text-[13px] text-ink">{avertissement}</p>
                  <Button variant="ghost" disabled={ctx.action !== null} onClick={() => setFin(false)}>
                    Non, continuer
                  </Button>
                  <Button variant="danger" icon={Check} disabled={ctx.action !== null} onClick={() => terminer(ctx)}>
                    {ctx.action === "terminer" ? "Enregistrement…" : "Terminer quand même"}
                  </Button>
                </div>
              </Section>
            ) : null}

            {pointage && e.brouillon ? <CartePointage ctx={ctx} etat={e} onFerme={() => setPointage(false)} /> : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <PanneauTemps ctx={ctx} etat={e} modifiable={e.brouillon && peutEcrire} delay={2} />
              <PanneauSousTraitance fiche={ctx.doc} delay={3} />
              <PanneauBorne fiche={ctx.doc.name} delay={3} />
              <PanneauControle fiche={ctx.doc} delay={4} />
              {ordre ? (
                <Section
                  title="Ordre de fabrication"
                  description={
                    e.terminee
                      ? "Quand toutes les fiches de l'ordre sont terminées, la production se déclare sur l'ordre."
                      : undefined
                  }
                  delay={3}
                  flush
                >
                  <div className="flex items-center gap-3 px-5 py-3 text-[13px]">
                    {sansOrdre ? (
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">{ordre}</span>
                    ) : (
                      <Link
                        href={`/erp/ordres-fabrication/${encodeURIComponent(ordre)}`}
                        className="min-w-0 flex-1 truncate font-medium text-ink hover:underline"
                      >
                        {ordre}
                      </Link>
                    )}
                    <span className="truncate text-ink-muted">{String(ctx.doc.production_item ?? "")}</span>
                  </div>
                </Section>
              ) : null}
            </div>
          </>
        );
      }}
    />
  );
}

/**
 * Une fiche ANNULÉE restée sans remplaçante : son opération n'a plus de fiche,
 * et l'ordre est bloqué. On propose de la recréer — une seule fois.
 */
function Recreer({ ctx }: { ctx: ContexteFiche }) {
  const router = useRouter();
  // `undefined` : on ne sait pas encore. Une chaîne : la fiche qui la remplace.
  const [remplacante, setRemplacante] = useState<string | null | undefined>(undefined);
  const nom = ctx.doc.name;
  const ordre = String(ctx.doc.work_order ?? "");
  const operation = String(ctx.doc.operation_id ?? "");

  useEffect(() => {
    let annule = false;
    ficheQuiRemplace({ name: nom, work_order: ordre, operation_id: operation })
      .then((r) => {
        if (!annule) setRemplacante(r);
      })
      .catch(() => {
        // Illisible : on ne propose rien, plutôt qu'une seconde fiche.
        if (!annule) setRemplacante(undefined);
      });
    return () => {
      annule = true;
    };
  }, [nom, ordre, operation]);

  if (remplacante === undefined) return null;
  if (remplacante) {
    return (
      <Button variant="secondary" onClick={() => router.push(`/erp/fiches-travail/${encodeURIComponent(remplacante)}`)}>
        Ouvrir la fiche qui la remplace
      </Button>
    );
  }
  return (
    <Button
      variant="primary"
      icon={RotateCcw}
      disabled={ctx.action !== null}
      onClick={() =>
        void ctx.executer("recreer", async () => {
          const neuve = await recreerLaFiche(nom);
          router.push(`/erp/fiches-travail/${encodeURIComponent(neuve)}`);
        })
      }
    >
      {ctx.action === "recreer" ? "Création…" : "Recréer cette fiche"}
    </Button>
  );
}

/** Pointer un temps : un jour, deux heures, des pièces. */
function CartePointage({ ctx, etat, onFerme }: { ctx: ContexteFiche; etat: EtatDeFiche; onFerme: () => void }) {
  const id = useId();
  const [date, setDate] = useState(aujourdhuiIci);
  const [debut, setDebut] = useState("");
  const [finHeure, setFinHeure] = useState(heureIci);
  const [pieces, setPieces] = useState(String(etat.reste));
  const [erreur, setErreur] = useState<string | null>(null);
  const enCours = ctx.action === "pointer";

  function ajouter() {
    const lue = ligneDePointage({ date, debut, fin: finHeure, pieces }, etat.reste);
    if ("erreur" in lue) {
      setErreur(lue.erreur);
      return;
    }
    setErreur(null);
    void ctx.executer("pointer", async () => {
      await pointerSurLaFiche(ctx.doc.name, lue.ligne);
      onFerme();
    });
  }

  return (
    <Section
      title="Pointer un temps"
      description="Le temps pointé, au coût horaire du poste, donne le coût réel de l'opération."
      delay={1}
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-jour`} className="block text-[13px] font-medium text-ink">
              Jour
            </label>
            <input
              id={`${id}-jour`}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClasses(false)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-de`} className="block text-[13px] font-medium text-ink">
              De
            </label>
            <input
              id={`${id}-de`}
              type="time"
              value={debut}
              onChange={(e) => setDebut(e.target.value)}
              className={inputClasses(Boolean(erreur) && !debut)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-a`} className="block text-[13px] font-medium text-ink">
              À
            </label>
            <input
              id={`${id}-a`}
              type="time"
              value={finHeure}
              onChange={(e) => setFinHeure(e.target.value)}
              className={inputClasses(false)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-pieces`} className="block text-[13px] font-medium text-ink">
              Pièces faites
            </label>
            <input
              id={`${id}-pieces`}
              type="number"
              min={0}
              max={etat.reste}
              step="any"
              value={pieces}
              onChange={(e) => setPieces(e.target.value)}
              className={inputClasses(false)}
            />
          </div>
        </div>
        <p className="text-xs text-ink-muted">
          {etat.reste > 0
            ? `Reste à faire sur cette fiche : ${nombreLisible(etat.reste)}. Laissez « 0 » pour un temps de réglage.`
            : "Toutes les pièces sont pointées : laissez « 0 » pour n'ajouter que du temps."}
        </p>

        {erreur ? (
          <p className="flex items-center gap-1.5 text-xs text-[var(--color-danger)]">
            <TriangleAlert className="size-3.5 shrink-0" />
            {erreur}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onFerme} disabled={enCours}>
            Annuler
          </Button>
          <Button variant="primary" icon={Timer} onClick={ajouter} disabled={enCours}>
            {enCours ? "Enregistrement…" : "Ajouter ce temps"}
          </Button>
        </div>
      </div>
    </Section>
  );
}

/**
 * Les temps déjà pointés — et, sur une fiche ouverte, de quoi retirer une erreur.
 *
 * ⚠️  Les grilles de ce fichier déclarent `grid-cols-1` : sans colonne déclarée,
 *     la piste vaut `auto` et s'élargit à son contenu — sur un téléphone, les
 *     panneaux dépassaient la fiche de seize points (vu dans l'aperçu, 13/10/2026).
 */
function PanneauTemps({
  ctx,
  etat,
  modifiable,
  delay,
}: {
  ctx: ContexteFiche;
  etat: EtatDeFiche;
  modifiable: boolean;
  delay: number;
}) {
  const taux = Number(ctx.doc.hour_rate) || 0;
  return (
    <Section
      title="Temps pointés"
      description={
        etat.temps.length > 0
          ? `${dureeLisible(etat.minutes)}${taux > 0 ? ` · ${formaterEuros((etat.minutes / 60) * taux)} au coût du poste` : ""}`
          : undefined
      }
      delay={delay}
      flush
    >
      {etat.temps.length === 0 ? (
        <Vide>Aucun temps pointé sur cette fiche.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {etat.temps.map((t) => (
            // Sur un téléphone, la plage prend sa ligne : c'est elle qu'on relit
            // pour retrouver une erreur, elle ne se tronque pas.
            <li key={t.nom} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 basis-full text-ink sm:basis-0 sm:truncate">{plageLisible(t.debut, t.fin)}</span>
              <span className="tabular-nums text-ink-muted">{dureeLisible(t.minutes)}</span>
              <span className="ml-auto font-medium tabular-nums text-ink sm:ml-0 sm:w-20 sm:text-right">
                {`${nombreLisible(t.pieces)} ${t.pieces >= 2 ? "pièces" : "pièce"}`}
              </span>
              {modifiable && t.nom ? (
                <button
                  type="button"
                  disabled={ctx.action !== null}
                  onClick={() => void ctx.executer("retirer", () => retirerPointage(ctx.doc.name, t.nom))}
                  className="rounded-lg px-2 py-1 text-xs text-ink-muted transition-colors hover:bg-surface-hover hover:text-[var(--color-danger)] disabled:opacity-50"
                >
                  Retirer
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// ── La nomenclature : d'où l'on lance ───────────────────────────────────────

export function FicheNomenclature({ nom }: { nom: string }) {
  const router = useRouter();
  const peutLancer = useDroit("Work Order", "create");
  const { retires } = useMetier();
  const sansEcran = retires.includes("erp/ordres-fabrication");

  return (
    <DocumentErp
      slug="nomenclatures"
      nom={nom}
      actions={(ctx) =>
        // Une nomenclature en brouillon ne lance rien : ERPNext refuse de
        // préparer l'ordre (« Default BOM … not found »).
        ctx.doc.docstatus === 1 && ctx.doc.is_active && peutLancer && !sansEcran ? (
          <Button
            variant="primary"
            icon={Play}
            disabled={ctx.action !== null}
            onClick={() =>
              router.push(
                `/erp/ordres-fabrication/nouveau?production_item=${encodeURIComponent(String(ctx.doc.item ?? ""))}&bom_no=${encodeURIComponent(nom)}&depuis=fiche`,
              )
            }
          >
            Lancer une fabrication
          </Button>
        ) : null
      }
      apres={(ctx) => {
        const operations = Array.isArray(ctx.doc.operations) ? (ctx.doc.operations as Record<string, unknown>[]) : [];
        if (operations.length === 0) return null;
        return (
          <>
          <Section title="Opérations de la gamme" delay={2} flush>
            <ul className="divide-y divide-line">
              {operations.map((o, i) => (
                <li key={String(o.name ?? i)} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{String(o.operation ?? "")}</span>
                  <span className="truncate text-xs text-ink-muted">{String(o.workstation ?? "")}</span>
                  <span className="tabular-nums text-ink-muted">
                    {dureeLisible(Number(o.time_in_mins) || 0)}
                    {/* Les minutes d'un LOT entier : voir `minutesDeLaNomenclature`. */}
                    {Number(o.batch_size) > 1 && Number(o.fixed_time) !== 1 ? ` les ${nombreLisible(Number(o.batch_size))}` : ""}
                  </span>
                  <span className="w-20 text-right font-medium tabular-nums text-ink">
                    {formaterEuros(Number(o.operating_cost) || 0)}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
          {/* Le prix par quantité et le temps constaté (17/10/2026). */}
          <PanneauChiffrage bom={ctx.doc} delay={3} />
          </>
        );
      }}
    />
  );
}
