import Link from "next/link";

import { PageHeader } from "@/components/ui/page-header";
import { PlanningEquipe } from "@/components/gantt/equipe";
import { getSessionOrNull } from "@/lib/auth/session";

/**
 * Le planning d'équipe — réservé au Dirigeant (`lib/planning/service.ts`).
 *
 * Un salarié qui arrive ici (un lien partagé) est renvoyé vers SA semaine : ses
 * créneaux y sont, et c'est la seule chose du planning qu'il ait à voir.
 */
export default async function PagePlanningEquipe({ searchParams }: { searchParams: Promise<{ jour?: string }> }) {
  const session = await getSessionOrNull();
  const { jour } = await searchParams;
  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader title="Planning d'équipe" description="Qui travaille où, et quand : vos créneaux, les congés et les heures pointées, semaine par semaine." />
      {session?.isManager ? (
        <PlanningEquipe jourInitial={jour} />
      ) : (
        <div className="rounded-2xl border border-line bg-surface p-6 text-[14px] text-ink">
          Le planning de l&apos;équipe est organisé par le Dirigeant. Vos créneaux sont dans{" "}
          <Link href="/gantt?vue=semaine" className="font-medium text-accent hover:underline">
            votre semaine
          </Link>
          .
        </div>
      )}
    </div>
  );
}
