import {
  Box,
  CalendarRange,
  Calculator,
  Car,
  FileDown,
  Gauge,
  ScanSearch,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { RESSOURCES_ERP, type RessourceErp } from "@/config/erp";

/**
 * La navigation de l'ERP (26/10/2026) — « rends la navigation et l'interface
 * de l'ERP beaucoup plus agréables à utiliser » (Matthias).
 *
 * Vu sur son espace : 29 liens à plat, et un pôle « Comptabilité & Finance »
 * qui rangeait les clients, les devis et les commandes à côté du plan
 * comptable. Le menu suit désormais le TRAJET d'une affaire — on vend, on
 * achète, on stocke, on fabrique, on tient ses comptes — en cinq groupes qui
 * se replient.
 *
 * ⚠️  Le pôle de chaque ressource (`RessourceErp.pole`) ne change pas : le
 *     tableau de bord, l'assistant et les mots des métiers s'en servent. Seul
 *     le MENU se range autrement. Une ressource oubliée ici n'est pas perdue :
 *     elle tombe dans « Autres écrans ».
 */

export type GroupeId = "ventes" | "achats" | "stock" | "atelier" | "comptes";

export interface EntreeMenu {
  href: string;
  libelle: string;
  icone: LucideIcon;
  /** La ressource du registre, quand c'en est une (pour les mots du métier). */
  slug?: string;
}

export interface GroupeMenu {
  id: GroupeId | "autres";
  libelle: string;
  entrees: EntreeMenu[];
}

const GROUPES: readonly { id: GroupeId; libelle: string; slugs: readonly string[] }[] = [
  { id: "ventes", libelle: "Ventes", slugs: ["clients", "devis", "commandes", "bons-livraison", "factures-vente"] },
  { id: "achats", libelle: "Achats", slugs: ["fournisseurs", "commandes-fournisseur", "receptions", "factures-achat"] },
  { id: "stock", libelle: "Stock", slugs: ["articles", "mouvements-stock", "entrepots"] },
  {
    id: "atelier",
    libelle: "Atelier",
    slugs: ["ordres-fabrication", "fiches-travail", "nomenclatures", "gammes", "operations", "postes-travail"],
  },
  { id: "comptes", libelle: "Comptabilité", slugs: ["paiements", "ecritures", "plan-comptable"] },
];

/** Les écrans de pilotage de l'atelier : ils croisent ordres, postes et stock. */
const PILOTAGE_ATELIER: readonly EntreeMenu[] = [
  { href: "/erp/atelier", libelle: "Pilotage atelier", icone: CalendarRange },
  { href: "/erp/besoins", libelle: "Calcul des besoins", icone: Calculator },
  { href: "/erp/rendement", libelle: "Rendement machines", icone: Gauge },
  { href: "/erp/maintenance", libelle: "Maintenance", icone: Wrench },
  { href: "/erp/atelier-3d", libelle: "Atelier en 3D", icone: Box },
  { href: "/erp/tracabilite", libelle: "Traçabilité", icone: ScanSearch },
];

const EXPORT_FEC: EntreeMenu = { href: "/erp/export-fec", libelle: "Export FEC", icone: FileDown };
export const DOSSIERS_VEHICULES: EntreeMenu = { href: "/erp/carrosserie", libelle: "Dossiers véhicules", icone: Car };

function entreeDe(r: RessourceErp, libelle: (r: RessourceErp) => string): EntreeMenu {
  return { href: `/erp/${r.slug}`, libelle: libelle(r), icone: r.icone, slug: r.slug };
}

/**
 * Les groupes du menu, sans les écrans retirés (par le Dirigeant ou par le
 * métier). Un groupe vide disparaît. `libelle` donne le mot du métier.
 */
export function menuErp(
  retires: ReadonlySet<string>,
  libelle: (r: RessourceErp) => string = (r) => r.libelle,
  ressources: readonly RessourceErp[] = RESSOURCES_ERP,
): GroupeMenu[] {
  const visibles = ressources.filter((r) => r.base === "erp" && !retires.has(`erp/${r.slug}`));
  const parSlug = new Map(visibles.map((r) => [r.slug, r]));
  const ranges = new Set<string>();

  const groupes: GroupeMenu[] = GROUPES.map((g) => {
    const entrees = g.slugs.flatMap((s) => {
      const r = parSlug.get(s);
      if (!r) return [];
      ranges.add(s);
      return [entreeDe(r, libelle)];
    });
    // Le pilotage n'a de sens que là où l'atelier fabrique.
    if (g.id === "atelier" && parSlug.has("ordres-fabrication")) entrees.unshift(...PILOTAGE_ATELIER);
    if (g.id === "comptes" && entrees.length > 0) entrees.push(EXPORT_FEC);
    return { id: g.id, libelle: g.libelle, entrees };
  });

  const autres = visibles.filter((r) => !ranges.has(r.slug)).map((r) => entreeDe(r, libelle));
  if (autres.length > 0) groupes.push({ id: "autres", libelle: "Autres écrans", entrees: autres });
  return groupes.filter((g) => g.entrees.length > 0);
}

/** Le groupe qui contient la page ouverte — il reste déplié. */
export function groupeDe(chemin: string, groupes: readonly GroupeMenu[]): GroupeMenu["id"] | null {
  for (const g of groupes) {
    if (g.entrees.some((e) => estActif(chemin, e.href))) return g.id;
  }
  return null;
}

/**
 * Une entrée est allumée sur sa page ET sur ses fiches, mais jusqu'au « / » :
 * « /erp/commandes » ne doit pas s'allumer sur « /erp/commandes-fournisseur »,
 * ni « /erp/atelier » sur « /erp/atelier-3d ».
 */
export function estActif(chemin: string, href: string): boolean {
  return chemin === href || chemin.startsWith(`${href}/`);
}

// ════════════════════════════════════════════════════════════════════════════
// CRÉER : « + Nouveau »
// ════════════════════════════════════════════════════════════════════════════

/** Ce qu'on crée le plus, dans l'ordre d'une journée. */
const A_CREER = ["devis", "factures-vente", "clients", "commandes", "articles", "ordres-fabrication", "commandes-fournisseur", "factures-achat", "fournisseurs"];

export interface Creation {
  href: string;
  libelle: string;
  icone: LucideIcon;
  slug: string;
}

export function creations(retires: ReadonlySet<string>, ressources: readonly RessourceErp[] = RESSOURCES_ERP): Creation[] {
  return A_CREER.flatMap((slug) => {
    const r = ressources.find((x) => x.slug === slug && x.base === "erp");
    if (!r || retires.has(`erp/${slug}`)) return [];
    return [{ href: `/erp/${slug}/nouveau`, libelle: r.nouveauLibelle, icone: r.icone, slug }];
  });
}

// ════════════════════════════════════════════════════════════════════════════
// LA RECHERCHE (Ctrl+K)
// ════════════════════════════════════════════════════════════════════════════

/** Sans accents, en minuscules : « équipe » se trouve en tapant « equipe ». */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Tous les mots tapés doivent se retrouver, dans n'importe quel ordre. */
export function correspond(recherche: string, ...textes: string[]): boolean {
  const mots = normaliser(recherche).split(/\s+/).filter(Boolean);
  if (mots.length === 0) return false;
  const cible = normaliser(textes.join(" "));
  return mots.every((m) => cible.includes(m));
}

/**
 * Où chercher un document, et comment l'afficher. Les noms de champs sont
 * ceux d'ERPNext 15 ; `titre` est montré en gras, `sous` en dessous.
 */
export interface RechercheDocument {
  slug: string;
  doctype: string;
  /** Les champs où la recherche est faite (OU). */
  cherche: readonly string[];
  titre: string;
  sous?: string;
}

export const RECHERCHE_DOCUMENTS: readonly RechercheDocument[] = [
  { slug: "clients", doctype: "Customer", cherche: ["name", "customer_name"], titre: "customer_name" },
  { slug: "fournisseurs", doctype: "Supplier", cherche: ["name", "supplier_name"], titre: "supplier_name" },
  { slug: "articles", doctype: "Item", cherche: ["name", "item_name"], titre: "item_name", sous: "name" },
  { slug: "devis", doctype: "Quotation", cherche: ["name", "customer_name"], titre: "name", sous: "customer_name" },
  { slug: "commandes", doctype: "Sales Order", cherche: ["name", "customer_name"], titre: "name", sous: "customer_name" },
  { slug: "factures-vente", doctype: "Sales Invoice", cherche: ["name", "customer_name"], titre: "name", sous: "customer_name" },
  { slug: "commandes-fournisseur", doctype: "Purchase Order", cherche: ["name", "supplier_name"], titre: "name", sous: "supplier_name" },
  { slug: "factures-achat", doctype: "Purchase Invoice", cherche: ["name", "supplier_name"], titre: "name", sous: "supplier_name" },
  { slug: "ordres-fabrication", doctype: "Work Order", cherche: ["name", "item_name"], titre: "name", sous: "item_name" },
];

/** Les « ou » d'une recherche, au format `or_filters` de Frappe. */
export function filtresDeRecherche(r: RechercheDocument, texte: string): [string, string, string][] {
  const motif = `%${texte.trim().replace(/[%_]/g, "")}%`;
  return r.cherche.map((champ) => [champ, "like", motif]);
}

// ════════════════════════════════════════════════════════════════════════════
// LES DOCUMENTS RÉCENTS
// ════════════════════════════════════════════════════════════════════════════

export interface DocumentRecent {
  href: string;
  titre: string;
  /** « facture de vente », « client »… */
  genre: string;
  slug: string;
}

export const RECENTS_MAX = 8;

/** Le dernier ouvert en tête, sans doublon, huit au plus. */
export function ajouterRecent(liste: readonly DocumentRecent[], doc: DocumentRecent): DocumentRecent[] {
  return [doc, ...liste.filter((d) => d.href !== doc.href)].slice(0, RECENTS_MAX);
}

/** Relit une liste stockée : tout ce qui n'a pas la bonne forme est jeté. */
export function lireListeRecents(brut: unknown): DocumentRecent[] {
  if (!Array.isArray(brut)) return [];
  return brut
    .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === "object")
    .map((d) => ({ href: String(d.href ?? ""), titre: String(d.titre ?? ""), genre: String(d.genre ?? ""), slug: String(d.slug ?? "") }))
    .filter((d) => d.href.startsWith("/erp/") && d.titre)
    .slice(0, RECENTS_MAX);
}
