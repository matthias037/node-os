import type { Metadata } from "next";
import { Suspense } from "react";
import { MaintenanceMachines } from "@/components/erp/gpao/maintenance";

export const metadata: Metadata = {
  title: "Maintenance des machines — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur : rien à
// pré-rendre, et le gabarit `/erp` est déjà dynamique.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <MaintenanceMachines />
    </Suspense>
  );
}
