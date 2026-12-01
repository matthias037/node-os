import { redirect } from "next/navigation";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerSequences } from "@/lib/growth/depot";
import { SectionLabel } from "@/components/erp/section";
import { ListeSequences } from "@/components/growth/liste-sequences";
import { MissionsGrowth } from "@/components/growth/missions";

export const dynamic = "force-dynamic";

/**
 * Accueil de Growth Engine — des missions d'abord (26/10/2026).
 *
 * Growth fait UNE chose : récupérer le chiffre d'affaires qui dort dans les
 * devis sans réponse, les anciens clients, les affaires immobiles et les
 * pistes jamais rappelées. L'accueil le montre en euros, puis propose une
 * mission par tuile ; l'éditeur de séquences complet reste en « mode expert ».
 *
 * ⚠️  Tout ce qui s'affiche vient des données de l'entreprise, lues avec les
 *     droits de la personne connectée — rien n'est écrit en dur.
 */
export default async function TableauBordGrowth() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const recentes = await listerSequences(session.tenantId, 8);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">NØDE Growth Engine</h1>
        <p className="text-sm text-ink-muted">
          Récupère l&apos;argent qui dort dans vos devis et chez vos anciens clients : il relance à votre
          place, s&apos;arrête dès qu&apos;on vous répond, et vous dit ce que cela a rapporté. Il n&apos;écrit
          qu&apos;à vos contacts, jamais une liste achetée.
        </p>
      </header>

      <div data-visite="growth-principe" className="space-y-2">
        <MissionsGrowth />
        <p className="text-center text-xs text-ink-faint">
          Une réponse, un devis accepté, une désinscription : le destinataire sort. Rien ne part avant que vous lanciez.
        </p>
      </div>

      {recentes.length > 0 ? (
        <>
          <SectionLabel>Vos relances</SectionLabel>
          <ListeSequences sequences={recentes} />
          <div className="text-center">
            <Link href="/growth/toutes" className="text-sm font-medium text-accent hover:underline">
              Voir toutes les relances
            </Link>
          </div>
        </>
      ) : null}

      <div className="flex justify-center">
        <Link
          href="/growth/nouvelle"
          data-visite="growth-nouvelle"
          className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <SlidersHorizontal className="size-4" />
          Mode expert : créer une relance sur mesure
        </Link>
      </div>
    </div>
  );
}
