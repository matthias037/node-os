import type { Annonce } from "@/lib/marches/annonce";
import { joursRestants } from "@/lib/marches/annonce";
import { chercherDescripteurs, familleCourte, jourLong } from "@/lib/marches/affichage";
import type { Dossier } from "@/lib/marches/dossier";
import type { FicheDeMarche } from "@/lib/marches/fiche-type";
import { descripteursDuTexte, plat } from "@/lib/marches/metiers";
import { DESCRIPTEURS_MAX, LIBELLES_DES_TYPES, TYPES_DE_MARCHE, type TypeDeMarche } from "@/lib/marches/profil";
import { REGIONS, departementBoamp, departementDuCodePostal, libelleDuDescripteur, nomDuDepartement } from "@/lib/marches/referentiel";
import type { EtatDeSuivi } from "@/lib/marches/suivis";

/**
 * Ce que l'ASSISTANT sait faire des marchés publics : les chercher et en lire
 * un — avec les briques de l'écran, jamais à côté.
 *
 * ── D'où ça vient ────────────────────────────────────────────────────────────
 *
 * Demande du propriétaire, le 16/10/2026 : « améliore le système de marchés
 * publics du CRM avec ça », en pointant `stefw/boamp-server` — un serveur MCP
 * qui laisse un assistant chercher des avis du BOAMP par mots-clés, genre et
 * département, puis en lire un. L'IDÉE manquait chez nous : aucun assistant de
 * NØDE OS ne savait chercher un marché. Le CODE, lui, n'est pas repris : il
 * colle les mots de la personne dans la requête sans les échapper, et ne lit ni
 * les lots, ni le montant, ni les critères — que notre module lit déjà.
 *
 * ── Aucun mot tapé n'entre dans la requête ──────────────────────────────────
 *
 * C'est la règle écrite du module (`lib/marches/requete.ts`) : seuls des CODES
 * relus partent au BOAMP. Ce que dit la personne (« menuiserie », « Calvados »,
 * « Normandie ») est traduit ICI, en codes de descripteurs et de départements,
 * contre le référentiel — ce qui ne s'y trouve pas est dit, jamais envoyé.
 *
 * ⚠️  PUR : l'outil (`lib/atelier/outils/marches.ts`) lit, ceci traduit et met
 *     en forme.
 */

/** Combien de marchés l'assistant rend, au plus : au-delà, il ne les lit plus. */
export const MARCHES_RENDUS_MAX = 15;
export const MARCHES_RENDUS_PAR_DEFAUT = 8;

/**
 * Les métiers du BOAMP qu'un texte désigne : « menuiserie », « peinture et
 * revêtements de sols », « nettoyage de locaux ». Chaque morceau (séparé par
 * une virgule, « et », « ou ») est lu par ses mots porteurs
 * (`descripteursDuTexte`, celle qui lit le nom d'une entreprise) ; à défaut,
 * dans les libellés (`chercherDescripteurs`, celle du champ de saisie).
 */
export function metiersDuTexte(texte: string): number[] {
  const morceaux = texte
    .split(/,|;|\bet\b|\bou\b|\//i)
    .map((m) => m.trim())
    .filter((m) => m.length >= 3);
  const codes = new Set<number>();
  for (const m of morceaux) {
    const parMots = descripteursDuTexte(m);
    // Le libellé n'est qu'un REPLI : cherché dans tout le libellé, « peinture » ramènerait aussi
    // « Cabine de peinture ». Les mots porteurs, eux, préfèrent déjà les travaux aux fournitures.
    const trouves = parMots.length > 0 ? parMots : chercherDescripteurs(m, [], 3).map((d) => d.code);
    for (const c of trouves) codes.add(c);
  }
  return [...codes].sort((a, b) => a - b).slice(0, DESCRIPTEURS_MAX);
}

const DEPARTEMENTS = REGIONS.flatMap((r) => r.departements);

/**
 * Une zone dite par la personne → des codes de départements. Un code
 * (« 14 », « 01 », « 2A »), un code postal (« 14400 »), un nom de département (« Calvados »,
 * « côtes d'armor »), ou une région (« Normandie » : tous ses départements).
 */
export function zoneDuTexte(valeurs: readonly string[]): { codes: string[]; inconnus: string[] } {
  const codes = new Set<string>();
  const inconnus: string[] = [];
  const cle = (t: string) => plat(t).replace(/[^a-z0-9]+/g, " ").trim();
  for (const brute of valeurs) {
    const v = String(brute ?? "").trim();
    if (!v) continue;
    const parCode = /^[0-9]{1,3}[AB]?$/i.test(v)
      ? departementBoamp(v.toUpperCase())
      : /^\d{5}$/.test(v.replace(/\s/g, ""))
        ? departementDuCodePostal(v)
        : null;
    if (parCode) {
      codes.add(parCode);
      continue;
    }
    const k = cle(v);
    const departement = DEPARTEMENTS.find((d) => cle(d.nom) === k);
    if (departement) {
      codes.add(departement.code);
      continue;
    }
    const region = REGIONS.find((r) => cle(r.nom) === k);
    if (region) {
      for (const d of region.departements) codes.add(d.code);
      continue;
    }
    inconnus.push(v);
  }
  return { codes: [...codes], inconnus };
}

/** Les genres dits par la personne, relus contre la liste fermée. */
export function genresDuTexte(valeurs: readonly unknown[]): TypeDeMarche[] {
  const vus = new Set<TypeDeMarche>();
  for (const v of valeurs) {
    const t = String(v ?? "").trim().toUpperCase();
    if ((TYPES_DE_MARCHE as readonly string[]).includes(t)) vus.add(t as TypeDeMarche);
  }
  return [...vus];
}

/** « Mardi 28 octobre — dans 12 jours », « aujourd'hui », « date limite passée », « pas de date limite ». */
export function echeanceEnMots(jourLimite: string | null, maintenant: Date): string {
  if (!jourLimite) return "pas de date limite écrite";
  const reste = joursRestants(jourLimite, maintenant);
  const jour = jourLong(jourLimite);
  if (reste === null) return jour;
  if (reste < 0) return `${jour} — date limite passée`;
  if (reste === 0) return `${jour} — aujourd'hui`;
  return `${jour} — dans ${reste} jour${reste > 1 ? "s" : ""}`;
}

const page = (id: string) => `/crm/marches/${encodeURIComponent(id)}`;

/** Un marché, tel que l'assistant le reçoit dans une liste : de quoi choisir, et l'adresse pour l'ouvrir. */
export function marcheEnLigne(
  a: Annonce,
  o: { maintenant: Date; suivi?: EtatDeSuivi | null; fiche?: FicheDeMarche | null },
): Record<string, unknown> {
  return {
    numero: a.id,
    objet: a.objet,
    ...(o.fiche?.enClair ? { en_clair: o.fiche.enClair } : {}),
    acheteur: a.acheteur,
    lieu: a.departements.map(nomDuDepartement).join(", ") || "non précisé",
    date_limite: echeanceEnMots(a.jourLimite, o.maintenant),
    genre: a.types.map((t) => LIBELLES_DES_TYPES[t as TypeDeMarche] ?? t).join(", "),
    categorie: familleCourte(a.famille),
    ...(a.rectificatif ? { rectifie: "oui — l'avis a changé depuis sa première parution" } : {}),
    ...(o.suivi === "suivie" ? { deja_suivi: "oui — une affaire existe dans le CRM" } : o.suivi === "ecartee" ? { ecarte: "oui — l'entreprise l'a écarté" } : {}),
    page_dans_node_os: page(a.id),
  };
}

/**
 * Un marché en détail, pour répondre à « qu'est-ce qu'il faut remettre ? »,
 * « c'est combien ? », « comment l'offre est jugée ? ».
 *
 * ⚠️  Le CONTACT de l'avis n'y est pas : un nom, un téléphone, une adresse de
 *     personne n'ont rien à faire dans ce qui part au modèle (même règle que le
 *     résumé, `sansLeContact`). L'adresse de l'acheteur, qui est un organisme,
 *     y est.
 */
export function marcheEnDetail(
  a: Annonce,
  d: Dossier,
  o: { maintenant: Date; suivi?: EtatDeSuivi | null; fiche?: FicheDeMarche | null },
): Record<string, unknown> {
  const coupe = <T,>(liste: readonly T[], n: number) => liste.slice(0, n);
  return {
    ...marcheEnLigne(a, o),
    objet: d.intitule || a.objet,
    ...(d.description ? { description: d.description.slice(0, 1200) } : {}),
    ...(d.reference ? { reference: d.reference } : {}),
    metiers: a.descripteurs.map((x) => x.libelle || libelleDuDescripteur(x.code)),
    procedure: a.procedure,
    ...(d.montant ? { montant: d.montant } : {}),
    ...(d.duree ? { duree: d.duree } : {}),
    ...(d.lieu ? { lieu_d_execution: d.lieu } : {}),
    lots: coupe(d.lots, 12),
    criteres_de_jugement: coupe(d.criteres, 10),
    pieces_a_remettre: coupe(d.pieces, 15),
    ...(d.visite ? { visite: d.visite } : {}),
    conditions: coupe(d.conditions, 6),
    a_savoir: coupe(d.aSavoir, 4),
    ...(a.criteres.length > 0 ? { clauses_sociales_ou_environnementales: a.criteres } : {}),
    liens: {
      avis_officiel: a.url,
      ...(d.liens.documents ? { dossier_de_consultation: d.liens.documents } : {}),
      ...(d.liens.depot ? { depot_des_offres: d.liens.depot } : {}),
    },
  };
}
