"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CalendarRange, Monitor, Receipt, Users } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { StatusPill } from "@/components/erp/status-pill";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { POLES_RH, RESSOURCES_RH } from "@/config/rh";
import { compter, listerDocuments, type DocumentFrappe } from "@/lib/erp/api";

/**
 * Tableau de bord du RH.
 *
 * ── Les quatre chiffres retenus ─────────────────────────────────────────────
 *
 * Ceux qu'un dirigeant de PME regarde vraiment : combien de salariés, qui est
 * absent aujourd'hui, ce qui attend une validation, et ce qu'il reste à
 * rembourser. Pas de graphique : sans données, un graphique vide est pire que
 * rien — la leçon est déjà tirée sur l'ERP.
 */

const ORDRE_POLES = ["personnel", "temps", "paie"] as const;

interface Chiffres {
  salaries: number | null;
  absentsAujourdhui: number;
  congesEnAttente: number;
  fraisARembourser: number;
  nbFrais: number;
}

export function TableauBordRh() {
  const router = useRouter();
  const [chiffres, setChiffres] = useState<Chiffres | null>(null);
  const [conges, setConges] = useState<DocumentFrappe[] | null>(null);
  const [indisponible, setIndisponible] = useState(false);

  useEffect(() => {
    let annule = false;

    async function charger() {
      try {
        const aujourdhui = new Date().toISOString().slice(0, 10);

        const [salaries, absences, attente, frais, dernieres] = await Promise.all([
          compter("Employee", { status: "Active" }),
          // Congés validés couvrant la date du jour.
          listerDocuments("Leave Application", {
            champs: ["employee_name"],
            filtres: {
              docstatus: 1,
              from_date: ["<=", aujourdhui],
              to_date: [">=", aujourdhui],
            },
            limite: 200,
          }),
          listerDocuments("Leave Application", {
            champs: ["name"],
            filtres: { docstatus: 0 },
            limite: 200,
          }),
          listerDocuments("Expense Claim", {
            champs: ["total_claimed_amount"],
            filtres: { docstatus: 1, approval_status: ["!=", "Rejected"] },
            limite: 200,
          }),
          listerDocuments("Leave Application", {
            champs: ["employee_name", "leave_type", "from_date", "to_date", "status"],
            triPar: "from_date",
            sens: "desc",
            limite: 5,
          }),
        ]);

        if (annule) return;

        setChiffres({
          salaries,
          absentsAujourdhui: absences.length,
          congesEnAttente: attente.length,
          fraisARembourser: frais.reduce(
            (s, f) => s + (Number(f.total_claimed_amount) || 0),
            0,
          ),
          nbFrais: frais.length,
        });
        setConges(dernieres);
      } catch {
        // Un RH fraîchement provisionné n'a ni salarié ni permission de les
        // lire. On le dit, plutôt que d'afficher des zéros qui passeraient
        // pour des chiffres réels.
        if (!annule) {
          setIndisponible(true);
          setConges([]);
        }
      }
    }

    void charger();
    return () => {
      annule = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Tableau de bord"
        description="Vos effectifs, les absences du jour et ce qui attend une validation."
      />

      {indisponible ? (
        <Section delay={1}>
          <EmptyState
            icon={AlertTriangle}
            title="Chiffres indisponibles"
            description="Vos indicateurs n'ont pas pu être lus. Cela arrive tant qu'aucun salarié n'existe, ou si votre rôle ne donne pas accès aux ressources humaines."
          />
        </Section>
      ) : chiffres === null ? (
        <SkeletonStats />
      ) : (
        <StatRow>
          <StatTile
            label="Salariés"
            value={chiffres.salaries === null ? "—" : String(chiffres.salaries)}
            hint="En poste"
            icon={Users}
          />
          <StatTile
            label="Absents aujourd'hui"
            value={String(chiffres.absentsAujourdhui)}
            hint={chiffres.absentsAujourdhui === 0 ? "Tout le monde présent" : "Congés validés"}
            icon={CalendarRange}
            tone={chiffres.absentsAujourdhui > 0 ? "warn" : "ok"}
          />
          <StatTile
            label="Congés à valider"
            value={String(chiffres.congesEnAttente)}
            hint={chiffres.congesEnAttente === 0 ? "Rien en attente" : "Demandes en brouillon"}
            icon={CalendarRange}
            tone={chiffres.congesEnAttente > 0 ? "warn" : "neutral"}
          />
          <StatTile
            label="Frais à rembourser"
            value={formaterEuros(chiffres.fraisARembourser)}
            hint={`${chiffres.nbFrais} note${chiffres.nbFrais > 1 ? "s" : ""} de frais`}
            icon={Receipt}
            tone={chiffres.fraisARembourser > 0 ? "warn" : "neutral"}
          />
        </StatRow>
      )}

      <Section
        title="Dernières demandes de congé"
        description="Les cinq plus récentes, brouillons compris."
        delay={2}
        flush
      >
        {conges === null ? (
          <SkeletonTable rows={5} />
        ) : conges.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={CalendarRange}
              title="Aucune demande de congé"
              description="Les demandes de vos salariés apparaîtront ici dès la première déposée."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {conges.map((c) => (
              <li key={c.name}>
                <button
                  type="button"
                  onClick={() => router.push(`/rh/conges/${encodeURIComponent(c.name)}`)}
                  className="flex w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink">
                      {String(c.employee_name ?? c.name)}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {String(c.leave_type ?? "")} · du {formaterDate(c.from_date)} au{" "}
                      {formaterDate(c.to_date)}
                    </span>
                  </span>
                  <StatusPill status={String(c.status ?? "Draft")} doctype="Leave Application" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {ORDRE_POLES.map((pole, index) => {
        const ressources = RESSOURCES_RH.filter((r) => r.pole === pole);
        return (
          <Section key={pole} title={POLES_RH[pole].libelle} delay={3 + index}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {ressources.map((r) => (
                <Link
                  key={r.slug}
                  href={`/rh/${r.slug}`}
                  className="group flex items-start gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-surface-2"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted transition-colors group-hover:bg-accent-soft group-hover:text-accent">
                    <r.icone className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-[13px] font-medium text-ink">
                      {r.libelle}
                      <ArrowRight className="size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                      {r.description}
                    </span>
                  </span>
                </Link>
              ))}
            </div>

            {/* ── ⚠️  LE POINTAGE SE CHERCHE DANS « RH », PAS DANS « RÉGLAGES » ──
                    Il a d'abord été posé dans les réglages, où il est
                    administrativement à sa place — et introuvable : un dirigeant
                    qui veut faire pointer son équipe ouvre le logiciel RH. Le
                    raccourci vit donc ici aussi, au milieu du temps de travail. */}
            {pole === "temps" && (
              <Link
                href="/settings/pointage"
                className="group mt-3 flex items-start gap-3 rounded-xl border border-dashed border-line bg-surface-2 p-4 transition-colors hover:border-accent"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface text-ink-muted transition-colors group-hover:text-accent">
                  <Monitor className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-[13px] font-medium text-ink">
                    Borne de pointage
                    <ArrowRight className="size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                    Installer une borne à l&apos;entrée, remettre un code à chaque
                    salarié, et convertir les pointages en présences.
                  </span>
                </span>
              </Link>
            )}
          </Section>
        );
      })}
    </div>
  );
}
