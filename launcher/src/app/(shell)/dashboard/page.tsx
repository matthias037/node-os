"use client";

import { TableauDeBord } from "@/components/tableau/tableau-de-bord";

/**
 * Le tableau de bord — composé par chacun depuis le 26/10/2026 (voir
 * `components/tableau/tableau-de-bord` et `lib/tableau/disposition`).
 *
 * Tant que la personne n'a rien changé, elle retrouve la disposition d'avant :
 * les indicateurs groupés par logiciel, l'activité, les crédits et la
 * consommation, dans le même ordre. Les chiffres viennent toujours de
 * `/api/dashboard`, avec ses règles (un salarié ne voit que ses pistes, la
 * consommation par personne reste au dirigeant).
 */
export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-[1300px] pb-8 font-sans">
      <TableauDeBord />
    </div>
  );
}
