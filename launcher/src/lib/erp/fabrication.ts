import type { DocumentFrappe } from "@/lib/erp/api";

/**
 * Lancer et suivre une fabrication — ce que l'écran déduit d'un ordre ou d'une
 * fiche de travail, et ce qu'il envoie. Hors de tout composant, pour être
 * essayé sans navigateur.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUI ÉTAIT CASSÉ, ET LE CHEMIN RETENU
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Jusqu'au 13/10/2026, un ordre de fabrication créé depuis nos écrans ne se
 * validait PAS : « Work-in-Progress Warehouse is required before Submit ».
 * ERPNext veut par défaut un entrepôt d'en-cours, où la matière transite avant
 * d'être consommée — nos sites n'en ont pas, et un atelier de dix personnes ne
 * déclare pas un transfert de barres avant de les usiner.
 *
 * Le chemin retenu est celui qu'ERPNext prévoit pour cela (`skip_transfer`) :
 * la matière sort du stock AU MOMENT où les pièces sont déclarées. Rien à
 * ajouter aux sites, aucun entrepôt de plus.
 *
 * ── Ce qui a été mesuré sur un vrai ERPNext 15.118 (13/10/2026) ────────────
 *
 *   • Un ordre enregistré tel quel ne reçoit PAS les opérations de sa
 *     nomenclature : sans elles, aucune fiche de travail n'est créée, et le
 *     temps machine ne se suit pas. C'est `make_work_order` qui les pose.
 *   • `make_work_order` appelé SANS société rend une société VIDE (il ne lit
 *     pas le défaut de la personne), et l'enregistrement échoue sur
 *     « Warehouse … does not belong to company ». La société est donc lue sur
 *     la nomenclature, et passée.
 *   • Sans entrepôt de matière, les fiches de travail naissent sans entrepôt —
 *     champ obligatoire : le premier pointage est refusé.
 *   • Terminer une fiche à 4 pièces sur 10 est ACCEPTÉ : les 6 autres sont
 *     comptées perdues, et l'ordre ne livrera que 4 pièces.
 *   • Une fiche terminée ne se corrige plus ; annulée, elle laisse l'opération
 *     sans fiche et bloque les suivantes. D'où « rouvrir » : annuler ET
 *     recréer, temps repris.
 *   • La perte d'un ordre est retranchée de CHAQUE déclaration : deux
 *     déclarations partielles la comptent deux fois. Un ordre à opérations se
 *     déclare donc en une fois, pour toute la quantité lancée.
 */

/**
 * Les fonctions d'ERPNext appelées pour une fabrication.
 *
 * ⚠️  EN DUR, comme toute méthode appelée depuis le navigateur : un nom venu
 *     d'une saisie laisserait appeler n'importe quelle fonction exposée.
 */
export const METHODES_DE_FABRICATION = {
  preparer: "erpnext.manufacturing.doctype.work_order.work_order.make_work_order",
  declarer: "erpnext.manufacturing.doctype.work_order.work_order.make_stock_entry",
  clore: "erpnext.manufacturing.doctype.work_order.work_order.close_work_order",
  /** Mettre en pause (« Stopped ») ou reprendre (« Resumed ») — mesuré le 17/10/2026. */
  pause: "erpnext.manufacturing.doctype.work_order.work_order.stop_unstop",
} as const;

function texte(v: unknown): string {
  return typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v).trim();
}

function nombre(v: unknown): number {
  const n = typeof v === "number" ? v : Number(texte(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function lignes(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((l) => l && typeof l === "object") as Record<string, unknown>[]) : [];
}

/** « 10 », « 2,5 » — jamais « 10.0 », qui est ce qu'ERPNext écrit. */
export function nombreLisible(n: number): string {
  return n.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
}

/** « pièce » ou « pièces », accordé au nombre — 1,5 pièce reste au singulier. */
function pieces(n: number): string {
  return `${nombreLisible(n)} ${Math.abs(n) >= 2 ? "pièces" : "pièce"}`;
}

// ── L'ordre : de la saisie à l'enregistrement ───────────────────────────────

/**
 * Ce qui manque à une saisie pour préparer un ordre — dit AVANT d'appeler
 * ERPNext, qui le dirait en anglais ou, pire, accepterait.
 *
 * ⚠️  Une quantité nulle est ACCEPTÉE par ERPNext : l'ordre naît sans
 *     opérations ni matière, et ne sert à rien.
 */
export function ordreIncomplet(saisie: Record<string, unknown>): string | null {
  if (!texte(saisie.production_item)) return "Indiquez l'article à fabriquer.";
  if (!texte(saisie.bom_no)) return "Indiquez la nomenclature à suivre.";
  if (!(nombre(saisie.qty) > 0)) return "La quantité à produire doit être supérieure à zéro.";
  if (!texte(saisie.source_warehouse)) {
    return "Indiquez l'entrepôt de la matière : c'est de là qu'elle sortira quand les pièces seront déclarées.";
  }
  if (!texte(saisie.fg_warehouse)) return "Indiquez l'entrepôt où ranger les pièces finies.";
  return null;
}

/** Ce que `make_work_order` attend — la société lue sur la nomenclature. */
export function argumentsDePreparation(saisie: Record<string, unknown>, societe: string): Record<string, unknown> {
  return {
    bom_no: texte(saisie.bom_no),
    item: texte(saisie.production_item),
    qty: nombre(saisie.qty),
    company: societe,
  };
}

/**
 * L'ordre à enregistrer : le brouillon d'ERPNext — opérations, matières, temps
 * calculés — complété par ce que la personne a choisi.
 *
 * ⚠️  Le brouillon est gardé TEL QUEL : c'est ERPNext qui a raison sur ses
 *     opérations et ses quantités. On n'y pose que les entrepôts, la date, et
 *     le mode sans en-cours.
 *
 * ⚠️  L'entrepôt de matière est posé sur CHAQUE ligne, pas seulement en
 *     en-tête : à l'enregistrement d'un ordre neuf ERPNext le recopie, mais
 *     c'est la ligne qui décide d'où la matière sort.
 */
export function ordreAEnregistrer(
  brouillon: Record<string, unknown>,
  saisie: Record<string, unknown>,
): Record<string, unknown> {
  const matiere = texte(saisie.source_warehouse);
  const debut = texte(saisie.planned_start_date);
  // ── Le lien vers la commande client (GPAO, 16/10/2026) ──────────────────
  //
  // Posé par le calcul des besoins et par la fiche d'une commande : ERPNext
  // compte alors l'ordre sur la ligne (« quantité en fabrication »), et la
  // fiche CRM du client montre l'avancement. Les deux ensemble ou aucun : une
  // ligne sans sa commande est refusée.
  const commande = texte(saisie.sales_order);
  const ligne = texte(saisie.sales_order_item);
  const livraison = texte(saisie.expected_delivery_date);
  return {
    ...brouillon,
    fg_warehouse: texte(saisie.fg_warehouse),
    source_warehouse: matiere,
    ...(debut ? { planned_start_date: debut } : {}),
    ...(commande ? { sales_order: commande, ...(ligne ? { sales_order_item: ligne } : {}) } : {}),
    ...(livraison ? { expected_delivery_date: livraison } : {}),
    skip_transfer: 1,
    from_wip_warehouse: 0,
    required_items: lignes(brouillon.required_items).map((l) => ({ ...l, source_warehouse: matiere })),
  };
}

// ── L'ordre : où il en est ──────────────────────────────────────────────────

export interface OperationDOrdre {
  nom: string;
  poste: string;
  fait: number;
  perdu: number;
  minutes: number;
  terminee: boolean;
}

export interface Avancement {
  /** Lancé, et encore ouvert : ni brouillon, ni terminé, ni arrêté, ni clos. */
  lance: boolean;
  quantite: number;
  produit: number;
  perdu: number;
  operations: OperationDOrdre[];
  /** Vrai aussi quand l'ordre n'a AUCUNE opération. */
  operationsFinies: boolean;
  /** La quantité lancée qui n'a encore donné ni pièce ni perte. */
  reste: number;
  /** Quelque chose a été fait : l'ordre se clôt, il ne s'annule plus. */
  entame: boolean;
}

const ETATS_OUVERTS = new Set(["Not Started", "In Process"]);

export function avancementDe(ordre: DocumentFrappe): Avancement {
  const quantite = nombre(ordre.qty);
  const produit = nombre(ordre.produced_qty);
  const perdu = nombre(ordre.process_loss_qty);
  const operations = lignes(ordre.operations).map((o) => ({
    nom: texte(o.operation),
    poste: texte(o.workstation),
    fait: nombre(o.completed_qty),
    perdu: nombre(o.process_loss_qty),
    minutes: nombre(o.actual_operation_time),
    terminee: texte(o.status) === "Completed",
  }));
  return {
    lance: ordre.docstatus === 1 && ETATS_OUVERTS.has(texte(ordre.status)),
    quantite,
    produit,
    perdu,
    operations,
    operationsFinies: operations.every((o) => o.terminee),
    reste: Math.max(0, quantite - produit - perdu),
    entame: produit > 0 || perdu > 0 || operations.some((o) => o.terminee || o.fait > 0 || o.perdu > 0),
  };
}

/**
 * Ce qu'une déclaration de production ferait, ou pourquoi elle attend.
 *
 * ── Deux régimes ────────────────────────────────────────────────────────────
 *
 *   • SANS opérations : la personne dit combien de pièces sont faites, autant
 *     de fois qu'elle veut, jusqu'à la quantité lancée.
 *   • AVEC opérations : UNE déclaration, pour tout ce qui reste. ERPNext
 *     retranche la perte de l'ordre de CHAQUE déclaration (mesuré : deux
 *     déclarations de 7 puis 6 pièces, perte de 4 → 5 pièces en stock et
 *     « 8 perdues »). En une fois, le compte est juste : la matière de toute la
 *     quantité lancée sort, les pièces bonnes entrent.
 */
export type Declaration =
  | { possible: false; motif: string | null }
  | { possible: true; libre: boolean; quantite: number; bonnes: number; perdues: number; partielle?: boolean };

export function declarationPossible(a: Avancement): Declaration {
  if (!a.lance || a.reste <= 0) return { possible: false, motif: null };
  if (a.operations.length === 0) {
    return { possible: true, libre: true, quantite: a.reste, bonnes: a.reste, perdues: 0 };
  }
  const enAttente = a.operations.filter((o) => !o.terminee);
  if (enAttente.length > 0) {
    // ── En plusieurs fois (17/10/2026) ──────────────────────────────────────
    //
    // Avec des fiches de travail PAR LOTS (opération « par lots », taille sur
    // la ligne de gamme), chaque lot terminé sur TOUTES les opérations se
    // déclare tout de suite. Mesuré : 4 pièces déclarées sur 10, aucune perte
    // comptée, et ERPNext refuse d'en déclarer plus que ce qui est fait.
    //
    // ⚠️  Jamais si une opération porte déjà une PERTE (fiche terminée avant
    //     son compte) : ERPNext la retrancherait de cette déclaration ET de la
    //     suivante. Ce cas attend la fin de l'ordre, comme avant.
    const partielle = Math.min(...a.operations.map((o) => o.fait)) - a.produit;
    if (partielle > 0 && a.operations.every((o) => o.perdu <= 0)) {
      return { possible: true, libre: false, quantite: partielle, bonnes: partielle, perdues: 0, partielle: true };
    }
    return {
      possible: false,
      motif:
        enAttente.length === 1
          ? `Reste à terminer l'opération « ${enAttente[0].nom} » : les pièces se déclarent ensuite.`
          : // Des OPÉRATIONS, nommées : une opération par lots en a plusieurs
            // fiches, et « 2 fiches » se lisait faux à côté de 5 fiches.
            `Restent ${enAttente.length} opérations à terminer (${enAttente.map((o) => o.nom).join(", ")}) : les pièces se déclarent ensuite.`,
    };
  }
  const bonnes = Math.max(0, Math.min(...a.operations.map((o) => o.fait)) - a.produit);
  if (bonnes <= 0) {
    return {
      possible: false,
      motif: "Aucune pièce bonne n'est sortie des opérations : il n'y a rien à entrer en stock. Clôturez l'ordre.",
    };
  }
  return { possible: true, libre: false, quantite: a.reste, bonnes, perdues: Math.max(0, a.reste - bonnes) };
}

/** La quantité saisie pour un ordre sans opérations : contrôlée avant l'envoi. */
export function quantiteDeclaree(saisie: unknown, reste: number): { quantite: number } | { erreur: string } {
  const q = nombre(saisie);
  if (!(q > 0)) return { erreur: "Indiquez le nombre de pièces faites." };
  if (q > reste + 1e-9) {
    return { erreur: `Il ne reste que ${pieces(reste)} à déclarer sur cet ordre.` };
  }
  return { quantite: q };
}

export interface BesoinDeMatiere {
  article: string;
  designation: string;
  entrepot: string;
  /** Ce qu'il faut encore sortir pour finir l'ordre. */
  besoin: number;
  consomme: number;
  /** `null` : le stock n'a pas pu être lu (droits) — on ne dit alors rien. */
  enStock: number | null;
  manque: number;
}

/**
 * La matière d'un ordre, et ce qui manque pour la déclarer.
 *
 * `stock` : la quantité disponible par « article · entrepôt », ou `null` si la
 * personne n'a pas le droit de lire le stock. Un stock illisible n'est PAS un
 * stock nul : on n'annonce un manque que si on l'a vu.
 */
export function besoinsDeMatiere(ordre: DocumentFrappe, stock: ReadonlyMap<string, number> | null): BesoinDeMatiere[] {
  return lignes(ordre.required_items).map((l) => {
    const article = texte(l.item_code);
    const entrepot = texte(l.source_warehouse);
    const consomme = nombre(l.consumed_qty);
    const besoin = Math.max(0, nombre(l.required_qty) - consomme);
    const enStock = stock ? (stock.get(cleDeStock(article, entrepot)) ?? 0) : null;
    return {
      article,
      designation: texte(l.item_name) || article,
      entrepot,
      besoin,
      consomme,
      enStock,
      manque: enStock === null ? 0 : Math.max(0, besoin - enStock),
    };
  });
}

export function cleDeStock(article: string, entrepot: string): string {
  return `${article}\u0000${entrepot}`;
}

// ── La fiche de travail ─────────────────────────────────────────────────────

export interface LigneDeTemps {
  /** Le nom de la ligne chez Frappe : c'est lui qui permet de la retirer. */
  nom: string;
  debut: string;
  fin: string;
  minutes: number;
  pieces: number;
}

export interface EtatDeFiche {
  quantite: number;
  fait: number;
  reste: number;
  minutes: number;
  temps: LigneDeTemps[];
  brouillon: boolean;
  terminee: boolean;
  annulee: boolean;
}

export function etatDeLaFiche(fiche: DocumentFrappe): EtatDeFiche {
  const quantite = nombre(fiche.for_quantity);
  const fait = nombre(fiche.total_completed_qty);
  return {
    quantite,
    fait,
    reste: Math.max(0, quantite - fait),
    minutes: nombre(fiche.total_time_in_mins),
    temps: lignes(fiche.time_logs).map((l) => ({
      nom: texte(l.name),
      debut: texte(l.from_time),
      fin: texte(l.to_time),
      minutes: nombre(l.time_in_mins),
      pieces: nombre(l.completed_qty),
    })),
    brouillon: fiche.docstatus === 0 || fiche.docstatus === undefined,
    terminee: fiche.docstatus === 1,
    annulee: fiche.docstatus === 2,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface SaisieDePointage {
  date: string;
  debut: string;
  fin: string;
  pieces: unknown;
}

/**
 * Le temps à ajouter à une fiche, contrôlé avant l'envoi.
 *
 * ── Pourquoi un DÉBUT et une FIN, et pas une durée ──────────────────────────
 *
 * ERPNext ne compte un temps que s'il a ses deux heures : une durée seule est
 * enregistrée, puis ignorée du total — donc du coût (mesuré). Et il refuse deux
 * temps qui se chevauchent sur un même poste : « de 8 h à 9 h 30 » se corrige,
 * « 90 minutes jusqu'à maintenant » non.
 *
 * ⚠️  Les pièces sont plafonnées à ce qui RESTE sur la fiche. ERPNext en
 *     accepte davantage sur un brouillon, puis refuse de terminer la fiche,
 *     sans dire laquelle des lignes est en trop.
 */
export function ligneDePointage(
  saisie: SaisieDePointage,
  reste: number,
): { ligne: { from_time: string; to_time: string; completed_qty: number } } | { erreur: string } {
  if (!DATE.test(saisie.date)) return { erreur: "Indiquez le jour du travail." };
  if (!HEURE.test(saisie.debut) || !HEURE.test(saisie.fin)) {
    return { erreur: "Indiquez l'heure de début et l'heure de fin." };
  }
  if (saisie.fin <= saisie.debut) {
    return { erreur: "L'heure de fin doit suivre l'heure de début. Pour un travail de nuit, pointez deux temps." };
  }
  const brut = texte(saisie.pieces);
  const faites = brut === "" ? 0 : Number(brut.replace(",", "."));
  if (!Number.isFinite(faites) || faites < 0) return { erreur: "Le nombre de pièces faites n'est pas lisible." };
  if (faites > reste + 1e-9) {
    return {
      erreur:
        reste > 0
          ? `Il ne reste que ${pieces(reste)} à faire sur cette fiche.`
          : "Toutes les pièces de cette fiche sont déjà pointées : laissez « 0 » pour n'ajouter que du temps.",
    };
  }
  return {
    ligne: {
      from_time: `${saisie.date} ${saisie.debut}:00`,
      to_time: `${saisie.date} ${saisie.fin}:00`,
      completed_qty: faites,
    },
  };
}

/** « 1 h 30 », « 45 min », « 2 h ». */
export function dureeLisible(minutes: number): string {
  // Sous 10 min, au dixième : « 2,8 min contre 2,4 » se compare, « 3 contre
  // 2 » non — un temps par pièce d'usinage se joue là (17/10/2026).
  if (minutes > 0 && minutes < 10 && Math.abs(minutes - Math.round(minutes)) >= 0.05) {
    return `${minutes.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} min`;
  }
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

/** « 13/10 · 08:00 – 09:30 », depuis les deux horodatages de Frappe. */
export function plageLisible(debut: string, fin: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(debut);
  const f = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(fin);
  if (!d) return "—";
  const jour = `${d[3]}/${d[2]}`;
  if (!f) return `${jour} · ${d[4]} – en cours`;
  const memeJour = d[1] === f[1] && d[2] === f[2] && d[3] === f[3];
  return memeJour ? `${jour} · ${d[4]} – ${f[4]}` : `${jour} ${d[4]} – ${f[3]}/${f[2]} ${f[4]}`;
}

/**
 * Ce que TERMINER la fiche maintenant coûterait : les pièces non pointées sont
 * comptées perdues par ERPNext, et l'ordre n'en livrera pas davantage.
 */
export function avertissementDeFin(etat: EtatDeFiche): string | null {
  if (etat.temps.length === 0) return null;
  if (etat.reste <= 0) return null;
  return etat.fait > 0
    ? `${pieces(etat.fait)} sur ${nombreLisible(etat.quantite)} : en terminant maintenant, ${
        etat.reste >= 2 ? `les ${nombreLisible(etat.reste)} autres seront comptées perdues` : "l'autre sera comptée perdue"
      }, et l'ordre ne pourra pas en livrer davantage.`
    : `Aucune pièce n'est pointée : en terminant maintenant, toute la quantité de la fiche (${nombreLisible(etat.quantite)}) sera comptée perdue.`;
}

/**
 * La fiche qui remplace une fiche annulée : mêmes ordre, opération, poste et
 * quantité, et les temps déjà pointés.
 *
 * ⚠️  `operation_id` est ce qui rattache la fiche à SA ligne de l'ordre. Sans
 *     lui la fiche s'enregistre, se pointe, se termine — et l'ordre n'en sait
 *     rien : l'opération reste « à faire » pour toujours.
 */
const CHAMPS_REPRIS = [
  "work_order",
  "operation",
  "operation_id",
  "workstation",
  "for_quantity",
  "wip_warehouse",
  "sequence_id",
  "hour_rate",
  "company",
  "bom_no",
  "production_item",
  "posting_date",
] as const;

export function copieAmendee(fiche: DocumentFrappe): Record<string, unknown> {
  const copie: Record<string, unknown> = { amended_from: fiche.name };
  for (const champ of CHAMPS_REPRIS) {
    const v = fiche[champ];
    if (v !== null && v !== undefined && v !== "") copie[champ] = v;
  }
  copie.time_logs = lignes(fiche.time_logs)
    // Un temps resté ouvert (sans fin) ne se reprend pas : il n'a pas de durée.
    .filter((l) => texte(l.from_time) && texte(l.to_time))
    .map((l) => ({
      from_time: l.from_time,
      to_time: l.to_time,
      completed_qty: nombre(l.completed_qty),
      ...(texte(l.employee) ? { employee: l.employee } : {}),
    }));
  return copie;
}

/** La fiche à faire maintenant : la première, dans l'ordre de la gamme, qui n'est pas terminée. */
export function prochaineFiche(fiches: readonly DocumentFrappe[]): string | null {
  return fiches.find((f) => f.docstatus === 0 || f.docstatus === undefined)?.name ?? null;
}

// ── Les refus d'ERPNext, dans les mots de l'atelier ─────────────────────────

/** « 10.0 » → « 10 » : ERPNext écrit ses quantités en flottants. */
function q(brut: string): string {
  const n = Number(brut.replace(",", "."));
  return Number.isFinite(n) ? nombreLisible(n) : brut;
}

/**
 * Les refus relevés sur un vrai ERPNext, un par un (13/10/2026).
 *
 * ── Pourquoi une table à part ───────────────────────────────────────────────
 *
 * Les traductions générales (`lib/erp/api.ts`) rendent une phrase FIXE. Ici le
 * refus nomme ce qui bloque — l'opération à finir, la fiche qui occupe le
 * poste, la matière qui manque et combien : c'est ce nom qui dit quoi faire.
 * Consultée AVANT les traductions générales, qui attraperaient « mandatory »
 * ou « cannot cancel » et rendraient un conseil faux pour un atelier.
 */
const REFUS: { motif: RegExp; message: (m: RegExpExecArray) => string }[] = [
  {
    motif: /Operation (.+?) is not completed for [\d.,]+ qty of finished goods/i,
    message: (m) =>
      `L'opération « ${m[1]} » n'est pas terminée : terminez sa fiche de travail avant de déclarer la production.`,
  },
  {
    motif: /complete the operation (.+?) before the operation (.+?)\.?\s*$/i,
    message: (m) =>
      `Les opérations se font dans l'ordre de la gamme : terminez d'abord la fiche « ${m[1]} », puis pointez « ${m[2]} ».`,
  },
  {
    motif:
      /completed quantity ([\d.,]+) of an operation (.+?) cannot be greater than the completed quantity ([\d.,]+) of a previous operation (.+?)\.?\s*$/i,
    message: (m) =>
      `« ${m[4]} » n'a rendu que ${pieces(Number(m[3].replace(",", ".")) || 0)} : « ${m[2]} » ne peut pas en compter ${q(m[1])}.`,
  },
  { motif: /Time logs are required/i, message: () => "Pointez au moins un temps avant de terminer cette fiche." },
  {
    motif: /From Time and To Time of (\S+) is overlapping with (\S+)/i,
    message: (m) =>
      `Ce poste est déjà occupé à ces heures par la fiche ${m[2]}. Changez les heures — ou, si le poste mène plusieurs fabrications de front, augmentez « Fabrications en parallèle » sur sa fiche.`,
  },
  { motif: /From time must be less than to time/i, message: () => "L'heure de fin doit suivre l'heure de début." },
  {
    motif: /Not allowed to change Time Logs after submission/i,
    message: () => "Cette fiche est terminée : rouvrez-la pour corriger ses temps.",
  },
  {
    motif: /can't make any changes to Job Card since Work Order is closed|not allowed against stopped Work Order/i,
    message: () => "L'ordre de fabrication est en pause ou clos : reprenez-le pour y pointer (une pause se reprend, un ordre clos non).",
  },
  {
    motif: /must be equal to Qty to Manufacture/i,
    message: () =>
      "Les pièces pointées dépassent la quantité de la fiche : retirez un temps, ou corrigez ses pièces, avant de terminer.",
  },
  {
    motif: /is used to calculate the valuation cost for the finished good/i,
    message: () =>
      "Des pièces sont déjà déclarées sur cet ordre, et leur coût vient de cette fiche : annulez d'abord la déclaration (sur l'ordre, « Déclarations »).",
  },
  {
    motif: /Work-in-Progress Warehouse is required before Submit/i,
    message: () =>
      "Cet ordre date d'avant le lancement des fabrications depuis cet écran, et ne peut pas être lancé tel quel : supprimez-le, puis recréez-le.",
  },
  {
    motif: /([\d.,]+) units of Item (.+?) needed in Warehouse (.+?) to complete this transaction/i,
    message: (m) =>
      `Stock insuffisant : il manque ${q(m[1])} × « ${m[2]} » dans l'entrepôt « ${m[3]} ». Entrez la matière en stock (une réception, ou un mouvement de stock), puis recommencez.`,
  },
  {
    motif: /Default BOM for (.+?) not found/i,
    message: (m) =>
      `« ${m[1]} » n'a pas de nomenclature validée : validez sa nomenclature avant de lancer une fabrication.`,
  },
  {
    motif: /BOM (\S+) does not belong to Item (.+?)\.?\s*$/i,
    message: (m) => `La nomenclature ${m[1]} n'est pas celle de l'article « ${m[2]} ».`,
  },
  {
    motif: /Unable to find the time slot in the next (\d+) days for the operation (.+?)\./i,
    message: (m) =>
      `Plus de créneau libre sur ${m[1]} jours pour « ${m[2]} » : terminez ou clôturez les ordres en attente sur ce poste.`,
  },
  {
    motif: /Cannot cancel because submitted Stock Entry (\S+) exists/i,
    message: (m) =>
      `Des pièces sont déclarées sur cet ordre (${m[1]}) : il ne s'annule plus. Clôturez-le s'il ne doit pas aller plus loin.`,
  },
  {
    motif: /There must be atleast 1 Finished Good/i,
    message: () => "Aucune pièce bonne à entrer en stock : toutes sont comptées perdues. Clôturez l'ordre.",
  },
  {
    motif: /Stock Entries already created for Work Order/i,
    message: () =>
      "Une déclaration existe déjà pour toute la quantité de cet ordre : voyez « Déclarations », sur sa fiche.",
  },
  {
    motif: /For Quantity \(Manufactured Qty\) is mandatory/i,
    message: () => "Indiquez un nombre de pièces supérieur à zéro.",
  },
];

/** Le refus d'ERPNext, dit dans les mots de l'atelier — ou `null` s'il n'en est pas un. */
export function messageDAtelier(brut: string): string | null {
  for (const r of REFUS) {
    const m = r.motif.exec(brut);
    if (m) return r.message(m);
  }
  return null;
}

// ── La borne achève ce qui est fini (18/10/2026) ─────────────────────────────
//
// « quand toutes les pièces d'une fiche sont pointées à la borne, termine la
// fiche et déclare la production automatiquement, sans perte devinée »
// (Matthias). Deux décisions pures, pour que la borne ne fasse JAMAIS ce que
// le responsable aurait dû trancher.

/**
 * Une fiche de travail se termine seule quand TOUTES ses pièces sont pointées
 * bonnes, et que personne n'y pointe encore. Une seule pièce de moins, et
 * c'est au responsable de dire si elle est perdue : terminer la compterait en
 * perte (mesuré, voir `fiches.ts`).
 */
export function ficheAchevable(fiche: DocumentFrappe): boolean {
  if (fiche.docstatus !== 0) return false;
  const temps = lignes(fiche.time_logs);
  if (temps.length === 0 || temps.some((t) => !texte(t.to_time))) return false;
  const quantite = nombre(fiche.for_quantity);
  return quantite > 0 && nombre(fiche.total_completed_qty) >= quantite;
}

/**
 * Ce que la borne déclare seule, ou `null`.
 *
 * Seulement ce que `declarationPossible` accepte SANS perte : un lot fini sur
 * toutes ses opérations, ou un ordre entièrement fait. Un ordre sans
 * opérations (quantité libre) ou dont une partie serait comptée perdue attend
 * le responsable.
 */
export function declarationAutomatique(ordre: DocumentFrappe): number | null {
  const d = declarationPossible(avancementDe(ordre));
  if (!d.possible || d.libre || d.perdues > 0 || !(d.bonnes > 0)) return null;
  return d.bonnes;
}
