import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { AssistantParametrage } from "@/components/onboarding/assistant-parametrage";

export const metadata: Metadata = {
  title: "Paramétrage assisté",
  description: "Configurez vos logiciels avec l'assistant, à partir de vos fichiers.",
};

export const dynamic = "force-dynamic";

/**
 * Paramétrage assisté — APRÈS la création de l'espace.
 *
 * ── Pourquoi pas pendant le questionnaire d'inscription ─────────────────────
 *
 * Parce qu'il n'y a rien où écrire. Le questionnaire tourne avant que le site
 * du client n'existe : proposer d'y importer des clients aurait produit des
 * fiches sans destination. L'assistant vit donc dans l'espace, une fois celui-ci
 * prêt — c'est aussi le moment où le client a ses fichiers sous la main.
 *
 * Réservé au Dirigeant : la route d'import écrit en masse dans le logiciel de
 * gestion, et un salarié n'a pas à y déverser un fichier.
 */
export default async function PageOnboarding() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!session.isManager) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
          <Sparkles className="size-3.5" />
          Assistant
        </span>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Paramétrons vos logiciels
        </h1>
        <p className="text-sm leading-relaxed text-ink-muted">
          Déposez vos fichiers existants — export Excel de vos clients, catalogue
          PDF, sauvegarde SQL — et l&apos;assistant vous proposera les fiches à
          créer. Vous relisez, vous validez, rien n&apos;est enregistré avant.
        </p>
      </header>

      <AssistantParametrage />

      <div className="flex justify-end border-t border-line pt-4">
        <Link
          href="/apps"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition-colors hover:text-ink"
        >
          Passer cette étape
          <ArrowRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
