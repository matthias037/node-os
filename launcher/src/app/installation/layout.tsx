import { PagePublique } from "@/components/vitrine/page-publique";

/** La page de l'installation, dans le cadre des pages publiques. */
export const dynamic = "force-dynamic";

export default function InstallationLayout({ children }: { children: React.ReactNode }) {
  return <PagePublique>{children}</PagePublique>;
}
