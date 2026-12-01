import {
  BrainCircuit,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  Plug,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavSection {
  /** Small uppercase label above the group. */
  label: string;
  items: NavItem[];
}

/**
 * Sidebar navigation — launcher pages only.
 */
export const navSections: NavSection[] = [
  {
    label: "Menu principal",
    items: [
      { href: "/dashboard", label: "Tableau de bord", icon: LayoutDashboard },
      { href: "/apps", label: "Applications", icon: LayoutGrid },
    ],
  },
  {
    label: "Intelligence artificielle",
    items: [
      { href: "/ia/configuration", label: "Configuration IA", icon: BrainCircuit },
      { href: "/ia/documents", label: "Documents d'entreprise", icon: FileText },
      { href: "/ia/connecteurs", label: "Connecteurs", icon: Plug },
      // « Formations » et non « Cours sur l'IA » : le catalogue couvre
      // désormais aussi l'usage des logiciels (CRM, ERP, planning).
      { href: "/ia/cours", label: "Formations", icon: GraduationCap },
    ],
  },
  {
    label: "Paramètres",
    items: [
      { href: "/settings", label: "Mon compte", icon: Settings },
      // ⚠️  Juste à côté de « Mon compte », et pas dans un pied de page : c'est
      //     là qu'on cherche de l'aide quand on est bloqué, au même endroit que
      //     son abonnement et ses accès.
      { href: "/settings/support", label: "Support client", icon: LifeBuoy },
    ],
  },
];

const allItems = navSections.flatMap((section) => section.items);

/** Page title shown in the header, keyed off the active route. */
export function titleForPath(pathname: string): string {
  const match = allItems.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  return match?.label ?? "NØDE OS";
}
