import { Mails } from "lucide-react";

import { apps } from "@/config/apps.config";

/**
 * Le nom de la messagerie, dans son en-tête — et sur la planche de charte.
 *
 * Sa tuile porte le dégradé de NØDE Mail dans « Applications » : c'est la
 * couleur par laquelle on y est entré, lue à l'arrivée. Prise dans le
 * catalogue, jamais recopiée : un dégradé changé là change ici aussi.
 */
const DEGRADE = apps.find((a) => a.id === "mail")?.accentGradient ?? "bg-accent";

export function TitreMail() {
  return (
    <span className="flex items-center gap-2.5 text-[15px] font-bold tracking-tight text-ink">
      <span className={`grid size-8 place-items-center rounded-lg text-white shadow-sm ${DEGRADE}`}>
        <Mails className="size-4" />
      </span>
      NØDE Mail
    </span>
  );
}
