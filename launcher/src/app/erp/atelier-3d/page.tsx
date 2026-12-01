import type { Metadata } from "next";
import { Suspense } from "react";
import { AtelierEn3D } from "@/components/erp/gpao/atelier-3d";

export const metadata: Metadata = {
  title: "L'atelier en 3D — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur, et la scène 3D
// ne se dessine que dans le navigateur (three.js est chargé à la demande).
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <Suspense>
      <AtelierEn3D />
    </Suspense>
  );
}
