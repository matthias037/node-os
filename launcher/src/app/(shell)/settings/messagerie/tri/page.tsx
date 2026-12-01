import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/page-header";
import { boitesRelevees } from "@/lib/mail/depot";
import { reglesVisibles } from "@/lib/mail/tri";
import { ReglesTri } from "@/components/settings/regles-tri";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Règles de tri",
  description: "Les expéditeurs que vous avez rangés vous-même, et où.",
};

/**
 * Les règles de tri de la messagerie.
 *
 * Ouvert à toute personne qui relève une boîte, comme les réglages de la
 * messagerie : la règle appartient à la boîte, et celui qui la lit peut la
 * poser comme la retirer. Le filtre est dans le SQL de `reglesVisibles`.
 */
export default async function ReglesTriPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const acces = { userId: session.userId, isManager: session.isManager };
  const [regles, boites] = await Promise.all([
    reglesVisibles(session.tenantId, acces),
    boitesRelevees(session.tenantId, acces),
  ]);

  // Les dates sont mises en forme ICI, une fois, dans le fuseau du client
  // français — jamais dans le composant, rendu deux fois (voir sa note).
  //
  // ⚠️  `majLe`, pas `creeLe` : une règle reposée par un collègue change
  //     d'auteur (`ON CONFLICT … cree_par`) et de date de mise à jour, mais
  //     garde sa date de création. Afficher l'une avec l'autre donnait
  //     « par Paul, le <jour où Marie l'avait posée> ».
  const format = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
  const dates: Record<string, string> = {};
  for (const r of regles) {
    const d = new Date(r.majLe);
    if (!Number.isNaN(d.getTime())) dates[`${r.compteFrappe}\n${r.expediteur}`] = format.format(d);
  }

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
        title="Règles de tri"
        description="Les expéditeurs que vous avez rangés vous-même depuis vos messages. Supprimer une règle rend ses messages au tri automatique."
      />

      <ReglesTri initiales={regles} dates={dates} plusieursBoites={boites.length > 1} />
    </div>
  );
}
