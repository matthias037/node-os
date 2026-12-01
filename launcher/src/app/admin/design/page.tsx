import { notFound } from "next/navigation";
import { getSuperAdminOrNull } from "@/lib/auth/super-admin";
import { DesignShowcase } from "@/components/admin/design-showcase";

/**
 * /admin/design — page témoin de la charte.
 *
 * Ce n'est pas un écran client : données fictives, composants montrés avant
 * d'être branchés. `notFound()` plutôt qu'une redirection, comme le tableau de
 * bord d'exploitation — une redirection vers /login confirmerait qu'il y a
 * quelque chose à voir une fois connecté.
 *
 * ── Deux portes, et pourquoi ────────────────────────────────────────────────
 *
 * `NODE_OS_DESIGN_PREVIEW=1` ouvre la page sans session. C'est un drapeau de
 * DÉVELOPPEMENT : juger une charte ne devrait pas exiger de se connecter, et
 * la page ne montre rien qui appartienne à un client.
 *
 * ⚠️  Ne jamais poser cette variable sur le serveur public. Absente — son état
 *     par défaut, y compris dans `.env.example` — la page retombe sur la garde
 *     super-administrateur, donc introuvable pour tout le monde.
 *
 * Hors du gabarit `(shell)` : la barre latérale y afficherait forfait, crédits
 * et logiciels du tenant, qui n'ont aucun sens sur une planche de charte.
 */
export const dynamic = "force-dynamic";

export default async function DesignPage() {
  if (process.env.NODE_OS_DESIGN_PREVIEW !== "1") {
    const admin = await getSuperAdminOrNull();
    if (!admin) notFound();
  }

  return (
    <main className="min-h-dvh bg-canvas px-4 pt-8 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:pb-8">
      <DesignShowcase />
    </main>
  );
}
