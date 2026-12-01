import { headers } from "next/headers";
import { estApplicationBureau } from "@/config/bureau";
import { planAllows } from "@/config/plans";
import { themesPour } from "@/config/parametres";
import { getSessionOrNull } from "@/lib/auth/session";
import { MenuParametres } from "@/components/settings/parametres-nav";

/**
 * Le cadre des paramètres : le menu des thèmes à gauche sur grand écran, la
 * page ouverte à droite (19/10/2026). Sur téléphone et sur le sommaire, seule
 * la page : les tuiles de `/settings` servent de menu, et chaque page y ramène.
 *
 * Sans session, pas de menu : chaque page fait sa propre redirection.
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionOrNull();
  if (!session) return <>{children}</>;

  const themes = themesPour({
    dirigeant: session.isManager,
    sessions: planAllows(session.plan, "sessions"),
    dansApplication: estApplicationBureau((await headers()).get("user-agent") ?? ""),
  });

  return (
    <div className="lg:flex lg:items-start lg:gap-8">
      <MenuParametres themes={themes} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
