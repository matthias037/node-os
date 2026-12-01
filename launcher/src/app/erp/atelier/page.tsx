import type { Metadata } from "next";
import { Suspense } from "react";
import { PilotageAtelier } from "@/components/erp/gpao/pilotage";

export const metadata: Metadata = {
  title: "Pilotage de l'atelier — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur : rien à
// pré-rendre, et le gabarit `/erp` est déjà dynamique.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <PilotageAtelier />
    </Suspense>
  );
}
