import { PagePublique } from "@/components/vitrine/page-publique";

/** La page de la facture électronique, dans le cadre des pages publiques. */
export const dynamic = "force-dynamic";

export default function FactureElectroniqueLayout({ children }: { children: React.ReactNode }) {
  return <PagePublique>{children}</PagePublique>;
}
