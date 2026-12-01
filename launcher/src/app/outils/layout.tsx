import { PagePublique } from "@/components/vitrine/page-publique";

/**
 * Les outils gratuits, dans le cadre des pages publiques (en-tête de l'accueil,
 * plan du site). Inscrits dans `OUVERTES_A_TOUS` (`proxy.ts`) : un client
 * connecté doit pouvoir s'en servir aussi.
 *
 * `force-dynamic` : l'en-tête lit le téléphone de l'éditeur dans
 * l'environnement du serveur, comme l'accueil.
 */
export const dynamic = "force-dynamic";

export default function OutilsLayout({ children }: { children: React.ReactNode }) {
  return <PagePublique>{children}</PagePublique>;
}
