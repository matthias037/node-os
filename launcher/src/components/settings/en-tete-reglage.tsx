import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";

/**
 * L'en-tête d'une page de réglage : le retour au sommaire, puis le titre.
 * Le retour se cache sur grand écran, où le menu des thèmes est à gauche.
 */
export function EnTeteReglage({ titre, description }: { titre: string; description: string }) {
  return (
    <div className="space-y-4">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink lg:hidden"
      >
        <ArrowLeft className="size-3.5" />
        Paramètres
      </Link>
      <PageHeader title={titre} description={description} />
    </div>
  );
}
