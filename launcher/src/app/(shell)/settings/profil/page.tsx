import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { planOf } from "@/config/plans";
import { PageHeader } from "@/components/ui/page-header";
import { ProfilForm } from "@/components/settings/profil";
import { versionPhoto } from "@/lib/compte/photo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mon profil",
  description: "Votre nom, votre mot de passe, votre session.",
};

/**
 * Mon profil.
 *
 * ── Ce que cet écran remplace ───────────────────────────────────────────────
 *
 * Le menu envoyait vers `/app/user-profile`, c'est-à-dire le Desk de Frappe :
 * une page de « points d'énergie » et d'activité, en anglais, dans une autre
 * interface. On n'y trouvait ni comment changer son nom, ni son mot de passe.
 *
 * Ici : ce qu'une personne règle elle-même, et rien d'autre. Le rôle et
 * l'entreprise sont montrés comme de l'information — c'est le Dirigeant qui
 * les décide, depuis « Mon compte ».
 */
export default async function ProfilPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const { rows } = await withTenant(session.tenantId, (tx) =>
    tx.query<{ created_at: Date; avatar_modifie_le: Date | null }>(
      "SELECT created_at, avatar_modifie_le FROM users WHERE id = $1",
      [session.userId],
    ),
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Mon compte
      </Link>

      <PageHeader title="Mon profil" description="Votre nom tel que vos collègues le voient, votre mot de passe, votre session." />

      <ProfilForm
        initial={{
          fullName: session.fullName,
          email: session.email,
          role: session.isManager ? "Dirigeant" : "Salarié",
          entreprise: session.tenantName,
          forfait: planOf(session.plan).labelFr,
          membreDepuis: rows[0]?.created_at?.toISOString() ?? null,
          photoVersion: versionPhoto(rows[0]?.avatar_modifie_le),
        }}
      />
    </div>
  );
}
