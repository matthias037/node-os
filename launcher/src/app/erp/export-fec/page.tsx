import type { Metadata } from "next";
import { ExportFec } from "@/components/erp/export-fec";

export const metadata: Metadata = {
  title: "Export FEC — NØDE ERP",
};

// Le composant interroge Frappe avec la session du navigateur : rien à
// pré-rendre, et le gabarit `/erp` est déjà dynamique.
export const dynamic = "force-dynamic";

export default function PageExportFec() {
  return <ExportFec />;
}
