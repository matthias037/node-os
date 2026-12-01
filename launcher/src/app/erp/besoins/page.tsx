import type { Metadata } from "next";
import { Suspense } from "react";
import { CalculDesBesoins } from "@/components/erp/gpao/besoins";

export const metadata: Metadata = {
  title: "Calcul des besoins — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur : rien à
// pré-rendre, et le gabarit `/erp` est déjà dynamique.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <CalculDesBesoins />
    </Suspense>
  );
}
