/**
 * Le tableau de bord composé par chacun (26/10/2026).
 *
 * Demande du propriétaire : « que la page Tableau de bord soit modifiable par
 * les utilisateurs un peu comme Notion, avec des modèles déjà faits ; pouvoir
 * modifier l'emplacement, la taille, créer des graphiques, importer des
 * éléments extérieurs ».
 *
 * ── Ce qu'est une disposition ───────────────────────────────────────────────
 *
 * Une LISTE de blocs, dans l'ordre de lecture, chacun avec une largeur (1 à 4
 * colonnes) et une hauteur (1 à 4 rangées). La grille les range d'elle-même,
 * en comblant les trous : déplacer un bloc, c'est changer sa place dans la
 * liste — comme on déplace un paragraphe dans Notion. Aucun chiffre de
 * l'entreprise n'y est gardé : ils se relisent à l'ouverture, avec les droits
 * de la personne (`lib/dashboard/metrics`).
 *
 * ── ⚠️  Tout ce qui arrive du navigateur passe par `normaliserDisposition` ──
 *
 * La disposition est écrite par l'écran, donc par n'importe qui : un type
 * inconnu tombe, une taille hors bornes se ramène dans les bornes, une adresse
 * qui n'est pas https ne s'intègre pas, un tableau importé est coupé à 500
 * lignes. Rien d'autre ne lit la disposition avant ce filtre.
 *
 * Module PUR : testé tel quel.
 */

export const COLONNES = 4;
export const RANGEES_MAX = 4;
export const BLOCS_MAX = 40;
export const LIGNES_IMPORT_MAX = 500;
export const COLONNES_IMPORT_MAX = 30;

export type CleSerie = "ca_mois" | "devis_mois" | "pistes_mois" | "pipeline_etat" | "credits_logiciel";
export type FormeGraphique = "barres" | "courbe" | "anneau";
export type CouleurNote = "jaune" | "bleu" | "vert" | "rose" | "gris";

interface Base {
  id: string;
  /** Colonnes occupées, de 1 à 4. */
  l: number;
  /** Rangées occupées, de 1 à 4. */
  h: number;
}

export type Bloc =
  | (Base & { type: "indicateur"; cle: string })
  | (Base & { type: "groupe"; groupe: string })
  | (Base & { type: "activite" })
  | (Base & { type: "credits" })
  | (Base & { type: "consommation" })
  | (Base & { type: "graphique"; titre: string; serie: CleSerie; forme: FormeGraphique })
  | (Base & { type: "note"; titre: string; texte: string; couleur: CouleurNote })
  | (Base & { type: "integration"; titre: string; url: string })
  | (Base & {
      type: "tableau";
      titre: string;
      colonnes: string[];
      lignes: string[][];
      /** Montré en tableau, ou en graphique : colonne des libellés, colonne des valeurs. */
      forme: "tableau" | "barres" | "courbe";
      colX: number;
      colY: number;
    });

export type TypeDeBloc = Bloc["type"];

export interface Disposition {
  version: 1;
  /** Le modèle d'où la disposition est partie, pour le dire à l'écran. */
  modele: string | null;
  blocs: Bloc[];
}

const entier = (v: unknown, min: number, max: number, defaut: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defaut;
};
const texte = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const parmi = <T extends string>(v: unknown, permis: readonly T[], defaut: T): T =>
  permis.includes(v as T) ? (v as T) : defaut;

export const SERIES: readonly CleSerie[] = ["ca_mois", "devis_mois", "pistes_mois", "pipeline_etat", "credits_logiciel"];
const FORMES: readonly FormeGraphique[] = ["barres", "courbe", "anneau"];
const COULEURS: readonly CouleurNote[] = ["jaune", "bleu", "vert", "rose", "gris"];

/** Une adresse qu'on accepte d'intégrer : https, et rien d'autre. */
export function adresseIntegrable(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:") return null;
    if (!u.hostname.includes(".")) return null;
    return u.toString().slice(0, 1000);
  } catch {
    return null;
  }
}

/**
 * Une adresse de partage, rendue intégrable quand on sait le faire : une vidéo
 * YouTube, un fichier Google partagé. Les autres passent telles quelles — le
 * site d'en face peut refuser d'être intégré, et l'écran le dit alors.
 */
export function adresseDIntegration(url: string): string {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\./, "");
    if (h === "youtube.com" && u.pathname === "/watch" && u.searchParams.get("v")) {
      return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.searchParams.get("v")!)}`;
    }
    if (h === "youtu.be" && u.pathname.length > 1) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(u.pathname.slice(1))}`;
    if (h === "docs.google.com" && /\/(edit|view)$/.test(u.pathname)) {
      return `https://docs.google.com${u.pathname.replace(/\/(edit|view)$/, "/preview")}`;
    }
    return url;
  } catch {
    return url;
  }
}

function normaliserBloc(brut: unknown, i: number): Bloc | null {
  if (!brut || typeof brut !== "object") return null;
  const b = brut as Record<string, unknown>;
  const id = typeof b.id === "string" && /^[\w-]{1,40}$/.test(b.id) ? b.id : `bloc-${i}`;
  const base = { id, l: entier(b.l, 1, COLONNES, 1), h: entier(b.h, 1, RANGEES_MAX, 1) };
  switch (b.type) {
    case "indicateur":
      return typeof b.cle === "string" && /^[a-z0-9-]{1,40}$/.test(b.cle) ? { ...base, type: "indicateur", cle: b.cle } : null;
    case "groupe":
      return typeof b.groupe === "string" && b.groupe.length <= 60 ? { ...base, type: "groupe", groupe: b.groupe } : null;
    case "activite":
    case "credits":
    case "consommation":
      return { ...base, type: b.type };
    case "graphique":
      return {
        ...base,
        type: "graphique",
        titre: texte(b.titre, 80),
        serie: parmi(b.serie, SERIES, "ca_mois"),
        forme: parmi(b.forme, FORMES, "barres"),
      };
    case "note":
      return { ...base, type: "note", titre: texte(b.titre, 80), texte: texte(b.texte, 4000), couleur: parmi(b.couleur, COULEURS, "jaune") };
    case "integration": {
      const url = adresseIntegrable(b.url);
      return url ? { ...base, type: "integration", titre: texte(b.titre, 80), url } : null;
    }
    case "tableau": {
      const colonnes = (Array.isArray(b.colonnes) ? b.colonnes : []).slice(0, COLONNES_IMPORT_MAX).map((c) => texte(String(c ?? ""), 80));
      if (colonnes.length === 0) return null;
      const lignes = (Array.isArray(b.lignes) ? b.lignes : [])
        .slice(0, LIGNES_IMPORT_MAX)
        .map((l) => (Array.isArray(l) ? l : []).slice(0, colonnes.length).map((c) => texte(String(c ?? ""), 200)));
      return {
        ...base,
        type: "tableau",
        titre: texte(b.titre, 80),
        colonnes,
        lignes,
        forme: parmi(b.forme, ["tableau", "barres", "courbe"] as const, "tableau"),
        colX: entier(b.colX, 0, colonnes.length - 1, 0),
        colY: entier(b.colY, 0, colonnes.length - 1, Math.min(1, colonnes.length - 1)),
      };
    }
    default:
      return null;
  }
}

export function normaliserDisposition(brut: unknown): Disposition {
  const d = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const blocs = (Array.isArray(d.blocs) ? d.blocs : [])
    .slice(0, BLOCS_MAX)
    .map((b, i) => normaliserBloc(b, i))
    .filter((b): b is Bloc => b !== null);
  // Deux blocs ne partagent jamais un identifiant : l'écran s'en sert pour les déplacer.
  const vus = new Set<string>();
  for (const b of blocs) {
    if (vus.has(b.id)) b.id = `${b.id}-${vus.size}`;
    vus.add(b.id);
  }
  return { version: 1, modele: typeof d.modele === "string" ? d.modele.slice(0, 40) : null, blocs };
}

let compteur = 0;
/** Un identifiant de bloc neuf. */
export function nouvelId(): string {
  compteur += 1;
  return `b${Date.now().toString(36)}${compteur.toString(36)}`;
}

/** Déplacer un bloc de la place `de` à la place `vers`. */
export function deplacer<T>(liste: readonly T[], de: number, vers: number): T[] {
  if (de === vers || de < 0 || de >= liste.length) return [...liste];
  const copie = [...liste];
  const [x] = copie.splice(de, 1);
  copie.splice(Math.max(0, Math.min(copie.length, vers)), 0, x);
  return copie;
}

// ═══════════════════════════════════════════════════════════════════════════
// Les modèles déjà faits
// ═══════════════════════════════════════════════════════════════════════════

export interface Modele {
  cle: string;
  titre: string;
  description: string;
  blocs: () => Bloc[];
}

const b = <T extends Omit<Bloc, "id">>(x: T) => ({ ...x, id: nouvelId() }) as unknown as Bloc;

export const MODELES: Modele[] = [
  {
    cle: "essentiel",
    titre: "L'essentiel",
    description: "Quatre chiffres, le chiffre d'affaires du mois et ce qui s'est passé.",
    blocs: () => [
      b({ type: "indicateur", cle: "erp-ca-mois", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "erp-impayes", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "erp-devis", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "crm-pipeline", l: 1, h: 1 }),
      b({ type: "graphique", titre: "Chiffre d'affaires par mois", serie: "ca_mois", forme: "barres", l: 2, h: 2 }),
      b({ type: "activite", l: 2, h: 2 }),
    ],
  },
  {
    cle: "dirigeant",
    titre: "Dirigeant",
    description: "L'argent qui rentre, celui qui attend, les affaires et la consommation de l'équipe.",
    blocs: () => [
      b({ type: "graphique", titre: "Chiffre d'affaires par mois", serie: "ca_mois", forme: "courbe", l: 2, h: 2 }),
      b({ type: "indicateur", cle: "erp-impayes", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "erp-devis", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "erp-ca-mois", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "crm-pipeline", l: 1, h: 1 }),
      b({ type: "graphique", titre: "Affaires par étape", serie: "pipeline_etat", forme: "anneau", l: 2, h: 2 }),
      b({ type: "graphique", titre: "Devis envoyés par mois", serie: "devis_mois", forme: "barres", l: 2, h: 2 }),
      b({ type: "activite", l: 2, h: 2 }),
      b({ type: "credits", l: 1, h: 2 }),
      b({ type: "consommation", l: 1, h: 2 }),
    ],
  },
  {
    cle: "commercial",
    titre: "Commercial",
    description: "Les pistes, les affaires et les devis, avec la place pour vos priorités.",
    blocs: () => [
      b({ type: "indicateur", cle: "crm-pistes", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "crm-pipeline", l: 1, h: 1 }),
      b({ type: "indicateur", cle: "erp-devis", l: 1, h: 1 }),
      b({ type: "note", titre: "Mes priorités de la semaine", texte: "", couleur: "jaune", l: 1, h: 1 }),
      b({ type: "graphique", titre: "Nouvelles pistes par mois", serie: "pistes_mois", forme: "barres", l: 2, h: 2 }),
      b({ type: "graphique", titre: "Affaires par étape", serie: "pipeline_etat", forme: "anneau", l: 2, h: 2 }),
      b({ type: "activite", l: 4, h: 2 }),
    ],
  },
  {
    cle: "atelier",
    titre: "Atelier et projets",
    description: "Les projets, l'équipe et la production, sans le détail commercial.",
    blocs: () => [
      b({ type: "groupe", groupe: "Projets", l: 2, h: 1 }),
      b({ type: "groupe", groupe: "Ressources humaines", l: 2, h: 1 }),
      b({ type: "note", titre: "Consignes de l'atelier", texte: "", couleur: "bleu", l: 2, h: 2 }),
      b({ type: "activite", l: 2, h: 2 }),
    ],
  },
];

/**
 * La disposition d'avant (sans ligne en base) : les groupes d'indicateurs dans
 * l'ordre du serveur, puis l'activité, les crédits et la consommation — le
 * tableau de bord d'avant le 26/10/2026, pour que rien ne change tant que la
 * personne ne touche à rien.
 */
export function dispositionDOrigine(groupes: readonly string[]): Disposition {
  return {
    version: 1,
    modele: null,
    blocs: [
      ...groupes.map((g) => b({ type: "groupe", groupe: g, l: 4, h: 1 })),
      b({ type: "activite", l: 2, h: 3 }),
      b({ type: "credits", l: 1, h: 3 }),
      b({ type: "consommation", l: 1, h: 3 }),
    ],
  };
}

export function modeleParCle(cle: string): Modele | undefined {
  return MODELES.find((m) => m.cle === cle);
}
