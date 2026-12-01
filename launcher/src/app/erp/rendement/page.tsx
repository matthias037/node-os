import type { Metadata } from "next";
import { Suspense } from "react";
import { RendementMachines } from "@/components/erp/gpao/rendement";

export const metadata: Metadata = {
  title: "Rendement des machines — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur : rien à
// pré-rendre, et le gabarit `/erp` est déjà dynamique.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <RendementMachines />
    </Suspense>
  );
}
