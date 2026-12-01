"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckSquare, Handshake, TrendingUp, UserPlus } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { StatusPill } from "@/components/erp/status-pill";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { POLES_CRM, RESSOURCES_CRM } from "@/config/crm";
import { compter, listerDocuments, type DocumentFrappe } from "@/lib/erp/api";

/**
 * Vue d'ensemble du CRM.
 *
 * ── Les quatre chiffres retenus ─────────────────────────────────────────────
 *
 * Ceux qu'un dirigeant de PME regarde vraiment le lundi matin : combien de
 * pistes à traiter, combien d'affaires ouvertes et pour quel montant, ce qui se
 * conclut ce mois-ci, et ce qu'il a promis de faire. Pas de graphique : sans
 * données, un graphique vide est pire que rien — la leçon est déjà tirée sur
 * l'ERP et le RH.
 *
 * ⚠️  LE MONTANT DU PORTEFEUILLE N'EST PAS PONDÉRÉ PAR LA PROBABILITÉ. Un
 *     « prévisionnel pondéré » est un chiffre que le CRM invente à partir d'un
 *     pourcentage que personne ne tient à jour ; il donnerait à un dirigeant
 *     l'impression d'une prévision alors que c'est une multiplication. On
 *     affiche la somme réelle de ce qui est en cours, et rien d'autre.
 */

const ORDRE_POLES = ["prospection", "carnet", "suivi", "catalogue"] as const;

/** Les états qui ne sont plus en cours. Voir `CRM Deal Status.type`. */
const AFFAIRES_CLOSES = ["Won", "Lost"];

interface Chiffres {
  pistesATraiter: number | null;
  affairesOuvertes: number;
  portefeuille: number;
  relancesEnRetard: number;
}

export function TableauBordCrm() {
  const router = useRouter();
  const [chiffres, setChiffres] = useState<Chiffres | null>(null);
  const [affaires, setAffaires] = useState<DocumentFrappe[] | null>(null);
  const [indisponible, setIndisponible] = useState(false);

  useEffect(() => {
    let annule = false;

    async function charger() {
      try {
        const aujourdhui = new Date().toISOString().slice(0, 10);

        const [pistes, ouvertes, relances, dernieres] = await Promise.all([
          // ⚠️  « À traiter » = tout ce qui n'est pas classé sans suite. Compter
          //     seulement « New » masquerait les pistes contactées une fois puis
          //     oubliées — exactement celles qui se perdent.
          compter("CRM Lead", { status: ["not in", ["Junk", "Unqualified", "Converted"]] }),
          listerDocuments("CRM Deal", {
            champs: ["expected_deal_value", "expected_closure_date"],
            filtres: { status: ["not in", AFFAIRES_CLOSES] },
            limite: 500,
          }),
          listerDocuments("CRM Task", {
            champs: ["name"],
            filtres: {
              status: ["not in", ["Done", "Canceled"]],
              due_date: ["<", aujourdhui],
            },
            limite: 200,
          }),
          listerDocuments("CRM Deal", {
            champs: ["organization", "status", "expected_deal_value", "expected_closure_date"],
            triPar: "modified",
            sens: "desc",
            limite: 5,
          }),
        ]);

        if (annule) return;

        setChiffres({
          pistesATraiter: pistes,
          affairesOuvertes: ouvertes.length,
          portefeuille: ouvertes.reduce(
            (s, a) => s + (Number(a.expected_deal_value) || 0),
            0,
          ),
          relancesEnRetard: relances.length,
        });
        setAffaires(dernieres);
      } catch {
        // Un CRM fraîchement provisionné n'a rien, et un salarié peut ne pas
        // avoir le droit de le lire. On le dit, plutôt que d'afficher des zéros
        // qui passeraient pour des chiffres réels.
        if (!annule) {
          setIndisponible(true);
          setAffaires([]);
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
        title="Vue d'ensemble"
        description="Vos pistes, vos affaires en cours et ce qu'il reste à relancer."
      />

      {indisponible ? (
        <Section delay={1}>
          <EmptyState
            icon={AlertTriangle}
            title="Chiffres indisponibles"
            description="Vos indicateurs n'ont pas pu être lus. Cela arrive tant qu'aucune piste n'existe, ou si votre rôle ne donne pas accès au CRM."
          />
        </Section>
      ) : chiffres === null ? (
        <SkeletonStats />
      ) : (
        <StatRow>
          <StatTile
            label="Pistes à traiter"
            value={chiffres.pistesATraiter === null ? "—" : String(chiffres.pistesATraiter)}
            hint="Non classées sans suite"
            icon={UserPlus}
          />
          <StatTile
            label="Affaires en cours"
            value={String(chiffres.affairesOuvertes)}
            hint={chiffres.affairesOuvertes === 0 ? "Rien d'ouvert" : "Ni gagnées ni perdues"}
            icon={Handshake}
          />
          <StatTile
            label="Portefeuille"
            value={formaterEuros(chiffres.portefeuille)}
            hint="Montant attendu, non pondéré"
            icon={TrendingUp}
          />
          <StatTile
            label="Relances en retard"
            value={String(chiffres.relancesEnRetard)}
            hint={
              chiffres.relancesEnRetard === 0
                ? "Rien d'oublié"
                : "Échéance passée, non faites"
            }
            icon={CheckSquare}
            tone={chiffres.relancesEnRetard > 0 ? "warn" : "ok"}
          />
        </StatRow>
      )}

      <Section
        title="Dernières affaires"
        description="Les cinq mises à jour le plus récemment."
        delay={2}
        flush
      >
        {affaires === null ? (
          <SkeletonTable rows={5} />
        ) : affaires.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Handshake}
              title="Aucune affaire"
              description="Une affaire suit une vente du premier rendez-vous à la signature. La première apparaîtra ici."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {affaires.map((a) => (
              <li key={a.name}>
                <button
                  type="button"
                  onClick={() => router.push(`/crm/affaires/${encodeURIComponent(a.name)}`)}
                  className="flex w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink">
                      {String(a.organization ?? a.name)}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {formaterEuros(Number(a.expected_deal_value) || 0)}
                      {a.expected_closure_date
                        ? ` · échéance ${formaterDate(a.expected_closure_date)}`
                        : ""}
                    </span>
                  </span>
                  <StatusPill status={String(a.status ?? "")} doctype="CRM Deal" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {ORDRE_POLES.map((pole, index) => {
        const ressources = RESSOURCES_CRM.filter((r) => r.pole === pole);
        return (
          <Section key={pole} title={POLES_CRM[pole].libelle} delay={3 + index}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {ressources.map((r) => (
                <Link
                  key={r.slug}
                  href={`/crm/${r.slug}`}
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
          </Section>
        );
      })}
    </div>
  );
}
