import type { Metadata } from "next";
import { Suspense } from "react";
import { DossiersCarrosserie } from "@/components/erp/carrosserie/connecte";

export const metadata: Metadata = {
  title: "Dossiers de réparation — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur : rien à
// pré-rendre, et le gabarit `/erp` est déjà dynamique.
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <DossiersCarrosserie />
    </Suspense>
  );
}
