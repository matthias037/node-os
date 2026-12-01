import { EnteteBarre, type FamilleMenu, type LogicielMenu } from "@/components/vitrine/entete";
import { FAMILLES_DU_MENU, PAGES_METIERS } from "@/config/pages-metiers";
import { metierDe } from "@/config/metiers";

/**
 * L'en-tête des pages publiques, côté serveur (23/10/2026).
 *
 * Il lit ICI le catalogue des métiers pour le menu « Métiers » : la barre est
 * un composant client, et l'importer là y emporterait tout le texte des pages
 * métier. Seuls les noms, les exemples et les icônes déjà dessinées traversent
 * la frontière — sans leur dégradé : le menu les montre en noir et blanc.
 */
export function Entete(props: { logiciels: LogicielMenu[]; telephone?: string | null }) {
  const familles: FamilleMenu[] = FAMILLES_DU_MENU.map((f) => ({
    libelle: f.libelle,
    metiers: f.metiers.map((id) => {
      const m = metierDe(id);
      const page = PAGES_METIERS.find((p) => p.metier === id);
      if (!page) throw new Error(`Le métier « ${id} » n'a pas de page.`);
      const Icone = m.icone;
      return {
        slug: page.slug,
        libelle: m.libelle,
        exemples: m.exemples,
        icone: <Icone className="size-[18px]" />,
      };
    }),
  }));
  return <EnteteBarre {...props} familles={familles} />;
}
