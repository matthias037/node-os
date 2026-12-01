import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Lock } from "lucide-react";

import { MetierDeLEntreprise } from "@/components/settings/metier";
import { planAllows, planOf } from "@/config/plans";
import { getSessionOrNull } from "@/lib/auth/session";
import { reglageDeLEntreprise } from "@/lib/metier/depot";
import { propositionDeMetier } from "@/lib/metier/proposition";

export const metadata: Metadata = {
  title: "Votre métier",
  description: "Ce que votre ERP affiche, selon ce que fait votre entreprise.",
};

export const dynamic = "force-dynamic";

/**
 * « Votre métier » : le Dirigeant choisit ce que fait l'entreprise, et l'ERP
 * n'affiche que ce qui lui sert (`config/metiers.ts`).
 *
 * ── Réservé au Dirigeant, et introuvable pour les autres ────────────────────
 *
 * Comme les paramètres de l'entreprise : `notFound()`, pas une redirection. Le
 * réglage vaut pour toute l'entreprise ; la route le refuse de toute façon
 * (`requireManager`).
 *
 * ── Les données viennent du rendu SERVEUR ───────────────────────────────────
 *
 * Le réglage enregistré et le métier PROPOSÉ (lu au registre des entreprises
 * d'après le SIREN) sont lus ici : l'écran s'affiche complet du premier coup.
 * La proposition ne fait jamais attendre plus que le registre ne le permet, et
 * une panne du registre donne simplement un écran sans proposition.
 */
export default async function PageMetier() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  if (!planAllows(session.plan, "erp")) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-5">
          <Lock className="mt-0.5 size-4 shrink-0 text-ink-faint" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-ink">Votre métier se règle avec l&apos;ERP</p>
            <p className="text-sm leading-relaxed text-ink-muted">
              L&apos;ERP ne fait pas partie du forfait {planOf(session.plan).labelFr}. Ce réglage sera
              disponible dès le passage à un forfait qui l&apos;inclut.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const [reglage, proposition] = await Promise.all([
    reglageDeLEntreprise(session.tenantId),
    // Une proposition qui échoue n'empêche pas de choisir.
    propositionDeMetier(session.tenantId, session.tenantName).catch(() => null),
  ]);

  return <MetierDeLEntreprise initial={reglage} proposition={proposition} />;
}
