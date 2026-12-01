import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/erp/section";
import {
  entretiensPartages,
  journalAcces,
  reglagesVisibilite,
} from "@/lib/sessions/depot";
import { SessionsConfidentialite } from "@/components/settings/sessions-confidentialite";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Confidentialité des séances",
  description:
    "Qui peut lire les comptes-rendus enregistrés, et journal des accès de la direction.",
};

const GESTES: Record<string, string> = {
  lecture_dirigeant: "Compte-rendu lu par la direction",
  ecoute_dirigeant: "Enregistrement écouté par la direction",
  suppression: "Séance supprimée",
};

/**
 * Réglages de confidentialité des séances, et journal des accès.
 *
 * ── Le refus est un 404, pas une redirection ────────────────────────────────
 *
 * Même règle que l'écran des paramètres de l'entreprise : un salarié qui tape
 * l'adresse ne doit pas apprendre que l'écran existe et lui est refusé.
 */
export default async function ConfidentialiteSessionsPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();
  if (!planAllows(session.plan, "sessions")) notFound();

  const [reglages, restants, journal] = await Promise.all([
    reglagesVisibilite(session.tenantId),
    entretiensPartages(session.tenantId),
    journalAcces(session.tenantId, 50),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Paramètres
      </Link>

      <PageHeader
        title="Confidentialité des séances"
        description="Qui peut lire les comptes-rendus de Sessions IA, et ce que la direction a consulté."
      />

      <SessionsConfidentialite
        initial={{
          reunion: reglages.parType.reunion,
          entretien: reglages.parType.entretien,
          audit: reglages.parType.audit,
          imposee: reglages.imposee,
        }}
        entretiensPartages={restants}
      />

      {/* ── Le journal ────────────────────────────────────────────────────────
          C'est le contrepoids de l'accès de la direction. Sans lui, une lecture
          patronale d'une séance privée est indistinguable d'une surveillance, et
          le produit n'a aucune réponse à « qui a écouté mon entretien ? ».

          Il ne consigne PAS toutes les lectures : seulement celles d'un
          Dirigeant sur une séance qu'il n'a pas créée, ses écoutes, et toute
          suppression. Un journal exhaustif serait un journal que personne
          n'ouvre — donc pire qu'aucun, parce qu'on se croit couvert. */}
      <Section
        title="Journal des accès"
        description="Lectures et écoutes de la direction sur les séances d'autrui, et toute suppression. Ce journal ne peut pas être effacé."
      >
        {journal.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-muted">
            Aucun accès consigné pour le moment.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {journal.map((l, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2.5">
                <span className="text-sm text-ink">
                  {GESTES[l.geste] ?? l.geste}
                </span>
                <span className="text-sm text-ink-muted">
                  — {l.titre ?? "séance supprimée"}
                </span>
                <span className="ml-auto shrink-0 text-xs tabular-nums text-ink-faint">
                  {l.auteur ? `${l.auteur} · ` : ""}
                  {new Date(l.faitLe).toLocaleString("fr-FR", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
