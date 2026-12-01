import type { TuileId } from "@/config/metiers";
import { CHAMP_ETAPE } from "@/config/erp-champs";
import { SUR_PARC } from "@/lib/erp/carrosserie";

/**
 * Les chiffres du tableau de bord de l'ERP, métier par métier.
 *
 * ── Pourquoi ils ne sont pas les mêmes pour tous ────────────────────────────
 *
 * Un atelier veut savoir combien de fabrications sont lancées ; un négociant,
 * ce qui reste à livrer ; un cabinet, les devis qui attendent une réponse.
 * « Articles actifs » ne dit rien à aucun des trois. Chaque métier nomme donc
 * ses quatre chiffres (`config/metiers.ts`), et ce module sait les lire.
 *
 * ── Chaque chiffre échoue SEUL ──────────────────────────────────────────────
 *
 * Les lectures partent du navigateur, avec les droits de la personne : un
 * salarié sans accès à la production ne lira pas les ordres de fabrication.
 * Son chiffre vaut alors `null` — affiché « — » — et les trois autres
 * s'affichent. Avant, une seule lecture refusée vidait tout le tableau de bord.
 *
 * ── Les totaux sont calculés ici, sur 500 documents au plus ─────────────────
 *
 * L'API de Frappe ne fait pas de somme : au-delà de 500 factures ouvertes en
 * même temps, un montant serait tronqué. C'est très au-delà du profil visé.
 *
 * PUR : les lectures sont reçues en paramètre. L'écran passe celles du
 * navigateur (`lib/erp/api.ts`), les essais les leurs.
 */

export interface Lecteurs {
  lister(doctype: string, options: { champs: string[]; filtres: Record<string, unknown>; limite: number }): Promise<Record<string, unknown>[]>;
  compter(doctype: string, filtres: Record<string, unknown>): Promise<number | null>;
}

export type Ton = "neutral" | "ok" | "warn" | "danger";

export interface Chiffre {
  /** Un montant en euros, ou un nombre de documents. */
  genre: "montant" | "nombre";
  valeur: number;
  /** Combien de documents derrière un montant ; égal à `valeur` pour un nombre. */
  combien: number;
  ton: Ton;
}

export type Chiffres = Partial<Record<TuileId, Chiffre | null>>;

/** Les tuiles qui comptent sur un champ maison : l'écran attend qu'il soit posé avant de lire. */
export const TUILES_A_CHAMPS_MAISON: readonly TuileId[] = ["vehicules-sur-parc", "attente-accord", "a-restituer"];

/** Au-delà, un montant serait tronqué sans le dire : voir l'en-tête. */
export const PLAFOND_DE_LECTURE = 500;

/** Les états ERPNext lus ici — les vrais, relevés sur une instance (`lib/erp/etats.ts`). */
export const FACTURES_OUVERTES = ["Unpaid", "Overdue", "Partly Paid"] as const;
export const DEVIS_EN_ATTENTE = ["Open", "Replied"] as const;
export const COMMANDES_A_LIVRER = ["To Deliver and Bill", "To Deliver"] as const;
export const FABRICATIONS_EN_COURS = ["Not Started", "In Process"] as const;

const somme = (lignes: Record<string, unknown>[], champ: string): number => lignes.reduce((s, d) => s + (Number(d[champ]) || 0), 0);

/** Rend `null` si la lecture échoue : un chiffre illisible ne fait pas tomber les autres. */
async function ouRien<T>(lecture: () => Promise<T>): Promise<T | null> {
  try {
    return await lecture();
  } catch {
    return null;
  }
}

/**
 * Lit ce qu'il faut pour ces tuiles — chaque source UNE fois, même si deux
 * tuiles la partagent — et rend un chiffre par tuile, ou `null`.
 *
 * `aujourdhui` au format de Frappe (`2026-10-12`) : c'est lui qui dit ce qui
 * est échu, et où commence le mois.
 */
export async function lireLesChiffres(tuiles: readonly TuileId[], lecteurs: Lecteurs, aujourdhui: string): Promise<Chiffres> {
  const veut = (...ids: TuileId[]) => ids.some((id) => tuiles.includes(id));
  const premierDuMois = `${aujourdhui.slice(0, 7)}-01`;

  // Les dossiers de carrosserie : des projets qui portent leur étape en clair
  // (`config/erp-champs.ts`). Une seule lecture pour les trois tuiles.
  const etape = (...etapes: string[]) => ouRien(() => lecteurs.compter("Project", { [CHAMP_ETAPE]: ["in", etapes] }));

  const [ouvertes, duMois, articles, devis, aLivrer, fabrications, surParc, attenteAccord, aRestituer] = await Promise.all([
    veut("a-encaisser", "en-retard")
      ? ouRien(() =>
          lecteurs.lister("Sales Invoice", {
            champs: ["outstanding_amount", "due_date", "status"],
            filtres: { docstatus: 1, status: ["in", [...FACTURES_OUVERTES]] },
            limite: PLAFOND_DE_LECTURE,
          }),
        )
      : null,
    veut("facture-mois")
      ? ouRien(() =>
          lecteurs.lister("Sales Invoice", {
            champs: ["grand_total"],
            filtres: { docstatus: 1, posting_date: [">=", premierDuMois] },
            limite: PLAFOND_DE_LECTURE,
          }),
        )
      : null,
    veut("articles") ? ouRien(() => lecteurs.compter("Item", { disabled: 0 })) : null,
    veut("devis-en-attente")
      ? ouRien(() =>
          lecteurs.lister("Quotation", {
            champs: ["grand_total"],
            filtres: { docstatus: 1, status: ["in", [...DEVIS_EN_ATTENTE]] },
            limite: PLAFOND_DE_LECTURE,
          }),
        )
      : null,
    veut("commandes-a-livrer") ? ouRien(() => lecteurs.compter("Sales Order", { docstatus: 1, status: ["in", [...COMMANDES_A_LIVRER]] })) : null,
    veut("fabrications-en-cours") ? ouRien(() => lecteurs.compter("Work Order", { docstatus: 1, status: ["in", [...FABRICATIONS_EN_COURS]] })) : null,
    veut("vehicules-sur-parc") ? etape(...SUR_PARC) : null,
    veut("attente-accord") ? etape("expertise") : null,
    veut("a-restituer") ? etape("pret") : null,
  ]);

  const montant = (lignes: Record<string, unknown>[] | null, champ: string, ton: (total: number) => Ton): Chiffre | null =>
    lignes === null ? null : { genre: "montant", valeur: somme(lignes, champ), combien: lignes.length, ton: ton(somme(lignes, champ)) };
  const nombre = (n: number | null, ton: (n: number) => Ton): Chiffre | null => (n === null ? null : { genre: "nombre", valeur: n, combien: n, ton: ton(n) });

  // Échue : sa date d'échéance est PASSÉE. Une facture due aujourd'hui ne l'est pas encore.
  const echues = ouvertes === null ? null : ouvertes.filter((f) => typeof f.due_date === "string" && f.due_date < aujourdhui);

  const tous: Record<TuileId, Chiffre | null> = {
    "a-encaisser": montant(ouvertes, "outstanding_amount", (t) => (t > 0 ? "warn" : "neutral")),
    "en-retard": montant(echues, "outstanding_amount", (t) => (t > 0 ? "danger" : "ok")),
    "facture-mois": montant(duMois, "grand_total", () => "ok"),
    articles: nombre(articles, () => "neutral"),
    "devis-en-attente": montant(devis, "grand_total", () => "neutral"),
    "commandes-a-livrer": nombre(aLivrer, (n) => (n > 0 ? "warn" : "neutral")),
    "fabrications-en-cours": nombre(fabrications, () => "neutral"),
    "vehicules-sur-parc": nombre(surParc, () => "neutral"),
    "attente-accord": nombre(attenteAccord, (n) => (n > 0 ? "warn" : "neutral")),
    "a-restituer": nombre(aRestituer, (n) => (n > 0 ? "ok" : "neutral")),
  };

  const rendus: Chiffres = {};
  for (const id of tuiles) rendus[id] = tous[id];
  return rendus;
}

const s = (n: number) => (n > 1 ? "s" : "");

/** Le nom d'une tuile, et la phrase qui précise son chiffre. */
export const TUILES: Record<TuileId, { libelle: string; precision: (c: Chiffre) => string }> = {
  "a-encaisser": {
    libelle: "À encaisser",
    precision: (c) => (c.combien === 0 ? "Aucune facture ouverte" : `${c.combien} facture${s(c.combien)} ouverte${s(c.combien)}`),
  },
  "en-retard": {
    libelle: "En retard",
    precision: (c) => (c.combien === 0 ? "Rien en retard" : `${c.combien} facture${s(c.combien)} échue${s(c.combien)}`),
  },
  "facture-mois": { libelle: "Facturé ce mois", precision: () => "Factures validées" },
  articles: { libelle: "Articles actifs", precision: () => "Au catalogue" },
  "devis-en-attente": {
    libelle: "Devis en attente",
    precision: (c) => (c.combien === 0 ? "Aucun devis sans réponse" : `${c.combien} devis sans réponse`),
  },
  "commandes-a-livrer": {
    libelle: "À livrer",
    precision: (c) => (c.combien === 0 ? "Aucune commande à livrer" : `Commande${s(c.combien)} validée${s(c.combien)}, pas encore livrée${s(c.combien)}`),
  },
  "fabrications-en-cours": {
    libelle: "Fabrications en cours",
    precision: (c) => (c.combien === 0 ? "Aucun ordre lancé" : `Ordre${s(c.combien)} lancé${s(c.combien)} ou à lancer`),
  },
  "vehicules-sur-parc": {
    libelle: "Véhicules sur parc",
    precision: (c) => (c.combien === 0 ? "Aucun véhicule à l'atelier" : `Dossier${s(c.combien)} de réparation ouvert${s(c.combien)}`),
  },
  "attente-accord": {
    libelle: "En expertise",
    precision: (c) => (c.combien === 0 ? "Aucun accord attendu" : `En attente de l'expert ou de l'assureur`),
  },
  "a-restituer": {
    libelle: "À restituer",
    precision: (c) => (c.combien === 0 ? "Aucun véhicule prêt" : `Réparé${s(c.combien)}, à rendre au client`),
  },
};
