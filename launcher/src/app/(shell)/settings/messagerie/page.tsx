import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { PageHeader } from "@/components/ui/page-header";
import { boitesAdministrables, collaborateurs } from "@/lib/mail/depot";
import { ReglagesMessagerie } from "@/components/settings/messagerie";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Boîtes mail",
  description:
    "Raccorder les boîtes mail de l'entreprise, et désigner qui les relève.",
};

/**
 * Réglage des boîtes mail de l'entreprise.
 *
 * ── Pourquoi cet écran n'est PAS réservé au Dirigeant ───────────────────────
 *
 * Contrairement à la confidentialité des séances, un salarié a quelque chose à
 * y faire : sa propre boîte. Les hébergeurs font expirer les mots de passe
 * d'application, et un salarié qui ne peut pas ressaisir le sien attend un
 * ticket pendant que sa messagerie professionnelle est muette.
 *
 * Il n'y voit que ce qu'il administre — sa boîte personnelle, rien d'autre. Le
 * tri est fait par `peutAdministrer` dans le SQL, jamais par un `if` d'écran.
 */
export default async function MessageriePage({
  searchParams,
}: {
  searchParams: Promise<{ microsoft?: string | string[]; compte?: string | string[] }>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  // L'issue du parcours de liaison chez Microsoft. Une clé que l'écran ne
  // connaît pas n'affiche rien : la phrase vient d'une table, jamais de l'adresse.
  const { microsoft, compte } = await searchParams;
  const retourMicrosoft = typeof microsoft === "string" && /^[a-z_]{1,24}$/.test(microsoft) ? microsoft : null;
  // Une boîte outlook.com : les mêmes issues, dites sans administrateur ni Exchange Online.
  const retourOutlook = retourMicrosoft !== null && compte === "personnel";

  const acces = { userId: session.userId, isManager: session.isManager };
  const [boites, gens] = await Promise.all([
    boitesAdministrables(session.tenantId, acces),
    session.isManager ? collaborateurs(session.tenantId) : Promise.resolve([]),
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
        title="Boîtes mail"
        description="Raccordez vos adresses professionnelles. Les messages reçus rejoignent vos fiches clients et vos documents."
      />

      <ReglagesMessagerie
        initiales={boites}
        collaborateurs={gens}
        moi={session.userId}
        estDirigeant={session.isManager}
        retourMicrosoft={retourMicrosoft}
        retourOutlook={retourOutlook}
      />
    </div>
  );
}
