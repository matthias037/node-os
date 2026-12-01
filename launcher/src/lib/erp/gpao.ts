import { joursFeriesFrance } from "@/lib/rh/jours-feries";
import type { DocumentFrappe } from "@/lib/erp/api";

/**
 * La GPAO de l'atelier — piloter, planifier, calculer les besoins, suivre les
 * coûts réels. Hors de tout composant, pour être essayée sans navigateur ni
 * ERPNext : tout ce qui est ici reçoit des documents déjà lus, et rend ce que
 * l'écran affiche ou envoie.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUI A ÉTÉ MESURÉ SUR UN VRAI ERPNEXT 15.118 (16/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   • Planification à capacité finie désactivée (nos sites : voir
 *     `ops/regler-atelier.sh`) : ERPNext ne date RIEN. Les opérations d'un
 *     ordre n'ont ni début ni fin prévus, les fiches de travail non plus, et
 *     leur `time_required` vaut 0. La fin prévue d'un ordre vaut son début
 *     plus la somme des temps, comme si l'atelier tournait 24 h sur 24.
 *     → La charge et le planning sont donc CALCULÉS ICI, avec les horaires
 *       des postes.
 *   • Un ordre VALIDÉ accepte qu'on change son début, sa fin et sa date de
 *     livraison (`allow_on_submit`) — rien d'autre. Ses opérations ne suivent
 *     pas : déplacer un ordre, c'est poser les deux dates.
 *   • `time_in_mins` d'une opération d'ordre est le temps pour TOUTE la
 *     quantité (30 min × 4 pièces = 120), `completed_qty` les pièces faites.
 *   • `Bin` (le stock par article et entrepôt) porte tout ce qu'un calcul des
 *     besoins demande : `actual_qty` (en stock), `ordered_qty` (commandé aux
 *     fournisseurs, pas reçu), `planned_qty` (en fabrication, pas déclaré),
 *     `reserved_qty_for_production` (promis aux ordres lancés).
 *   • Une déclaration (`Stock Entry` « Manufacture ») porte la valeur RÉELLE
 *     de la matière sortie (`total_outgoing_value`).
 */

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

const EPSILON = 1e-9;

// ════════════════════════════════════════════════════════════════════════════
// LE CALENDRIER : des jours, ouvrés du lundi au vendredi
// ════════════════════════════════════════════════════════════════════════════
//
// ⚠️  Des chaînes « AAAA-MM-JJ », calculées en temps UNIVERSEL : un `Date`
//     local changerait de jour au passage à l'heure d'été — le défaut déjà
//     rencontré par les connecteurs d'agenda.

export function jourDe(valeur: unknown): string | null {
  const t = texte(valeur).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

function enDate(jour: string): Date {
  return new Date(`${jour}T00:00:00Z`);
}

function enJour(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function ajouterJours(jour: string, n: number): string {
  const d = enDate(jour);
  d.setUTCDate(d.getUTCDate() + n);
  return enJour(d);
}

/**
 * Les jours fériés de métropole, par année (`lib/rh/jours-feries.ts`, le calcul
 * que les congés utilisent déjà). Gardés une fois calculés : `estOuvre` est
 * appelé des milliers de fois par un planning.
 */
const FERIES = new Map<number, ReadonlySet<string>>();
function feries(annee: number): ReadonlySet<string> {
  let f = FERIES.get(annee);
  if (!f) {
    f = new Set(joursFeriesFrance(annee).map((j) => j.date));
    FERIES.set(annee, f);
  }
  return f;
}

/**
 * Un jour où l'atelier travaille : ni samedi, ni dimanche, ni jour férié
 * (17/10/2026). Avant, le 11 novembre comptait ses heures de tour comme un
 * mardi : la charge de la semaine était fausse d'un jour, et la fin estimée
 * d'un ordre en avance d'autant.
 */
export function estOuvre(jour: string): boolean {
  const j = enDate(jour).getUTCDay();
  if (j === 0 || j === 6) return false;
  return !feries(Number(jour.slice(0, 4))).has(jour.slice(0, 10));
}

/** Le nom du jour férié, s'il en est un — pour le dire au planning. */
export function ferieDu(jour: string): string | null {
  return joursFeriesFrance(Number(jour.slice(0, 4))).find((f) => f.date === jour.slice(0, 10))?.libelle ?? null;
}

/** Le jour ouvré qui suit (ou celui-ci, s'il l'est). */
export function ouvreAPartirDe(jour: string): string {
  let j = jour;
  while (!estOuvre(j)) j = ajouterJours(j, 1);
  return j;
}

/** Recule de `n` jours ouvrés. */
export function reculerOuvres(jour: string, n: number): string {
  let j = jour;
  let reste = Math.max(0, Math.ceil(n));
  while (reste > 0) {
    j = ajouterJours(j, -1);
    if (estOuvre(j)) reste -= 1;
  }
  return j;
}

/** Le lundi de la semaine du jour. */
export function lundiDe(jour: string): string {
  const j = enDate(jour).getUTCDay();
  return ajouterJours(jour, j === 0 ? -6 : 1 - j);
}

export function joursEntre(debut: string, fin: string): number {
  return Math.round((enDate(fin).getTime() - enDate(debut).getTime()) / 86_400_000);
}

/** « S42 » — la semaine ISO, comme dans tous les ateliers. */
export function numeroDeSemaine(jour: string): number {
  const d = enDate(jour);
  const jeudi = ajouterJours(jour, 3 - ((d.getUTCDay() + 6) % 7));
  const premierJanvier = `${jeudi.slice(0, 4)}-01-01`;
  return Math.floor(joursEntre(premierJanvier, jeudi) / 7) + 1;
}

// ════════════════════════════════════════════════════════════════════════════
// LES POSTES : leur capacité
// ════════════════════════════════════════════════════════════════════════════

/**
 * Ce que compte une journée sans horaires saisis.
 *
 * ⚠️  DIT à l'écran : un poste sans horaires n'a pas de capacité chez ERPNext.
 *     Compter zéro rendrait tout l'atelier « surchargé » ; compter 24 h, ce
 *     que fait ERPNext, ne ferait jamais rien voir.
 */
export const HEURES_PAR_JOUR_PAR_DEFAUT = 7;

export interface Poste {
  nom: string;
  /** Heures ouvertes par jour ouvré. */
  heuresParJour: number;
  /** Combien de fabrications le poste mène de front. */
  enParallele: number;
  /** Vrai quand les horaires ne sont pas saisis : la valeur par défaut est comptée. */
  horairesSupposes: boolean;
  /** « Production », « Maintenance », « Problem »… — l'état déclaré du poste. */
  etat: string;
  coutHoraire: number;
  /**
   * Un poste SOUS-TRAITÉ (16/10/2026) : l'opération part chez un fournisseur
   * — traitement thermique, peinture, galvanisation. Elle ne charge aucun de
   * nos postes ; elle prend `delaiJours` jours ouvrés au calendrier.
   */
  sousTraite: boolean;
  delaiJours: number;
}

/** Le délai compté pour un sous-traitant dont le délai n'est pas saisi. */
export const DELAI_SOUS_TRAITANCE_PAR_DEFAUT = 5;

export function posteDepuisDocument(doc: DocumentFrappe): Poste {
  const plages = lignes(doc.working_hours).filter((l) => l.enabled === undefined || nombre(l.enabled) === 1);
  let heures = nombre(doc.total_working_hours);
  if (!(heures > 0)) heures = plages.reduce((s, l) => s + nombre(l.hours), 0);
  return {
    nom: texte(doc.name),
    heuresParJour: heures > 0 ? heures : HEURES_PAR_JOUR_PAR_DEFAUT,
    enParallele: Math.max(1, Math.round(nombre(doc.production_capacity)) || 1),
    horairesSupposes: !(heures > 0),
    etat: texte(doc.status) || "Production",
    coutHoraire: nombre(doc.hour_rate),
    sousTraite: nombre(doc.nodeos_sous_traitance) === 1,
    delaiJours: Math.max(1, Math.round(nombre(doc.nodeos_delai_jours)) || DELAI_SOUS_TRAITANCE_PAR_DEFAUT),
  };
}

function capaciteJour(poste: Poste | undefined): number {
  return poste ? poste.heuresParJour * poste.enParallele : HEURES_PAR_JOUR_PAR_DEFAUT;
}

// ════════════════════════════════════════════════════════════════════════════
// LES ORDRES : ce qui reste à faire, et quand
// ════════════════════════════════════════════════════════════════════════════

export interface OperationPlanifiee {
  operation: string;
  poste: string;
  /** Minutes pour toute la quantité de l'ordre. */
  minutes: number;
  faites: number;
  terminee: boolean;
  /** Un temps de RÉGLAGE : compté une fois par ordre, pas par pièce. */
  fixe: boolean;
  /** Minutes encore à passer : au prorata des pièces qui restent — ou tout le réglage tant que rien n'est fait. */
  minutesRestantes: number;
}

export type Situation = "brouillon" | "a-lancer" | "en-cours" | "termine" | "arrete";

export interface OrdrePlanifie {
  nom: string;
  article: string;
  designation: string;
  quantite: number;
  produit: number;
  situation: Situation;
  statut: string;
  /** Début prévu, « AAAA-MM-JJ ». */
  debut: string | null;
  livraison: string | null;
  commande: string;
  operations: OperationPlanifiee[];
}

const SITUATIONS: Record<string, Situation> = {
  Draft: "brouillon",
  "Not Started": "a-lancer",
  "In Process": "en-cours",
  Completed: "termine",
  Stopped: "arrete",
  Closed: "arrete",
  Cancelled: "arrete",
};

/**
 * `fixes` : les opérations de la nomenclature de l'ordre marquées « réglage »
 * (`fixed_time`). L'ordre ne le dit pas lui-même — `Work Order Operation`
 * n'a pas le champ (mesuré) : il faut le lire sur la nomenclature.
 */
export function ordreDepuisDocument(doc: DocumentFrappe, fixes: ReadonlySet<string> = new Set()): OrdrePlanifie {
  const quantite = nombre(doc.qty);
  const statut = texte(doc.status) || (doc.docstatus === 0 ? "Draft" : "");
  return {
    nom: texte(doc.name),
    article: texte(doc.production_item),
    designation: texte(doc.item_name) || texte(doc.production_item),
    quantite,
    produit: nombre(doc.produced_qty),
    situation: SITUATIONS[statut] ?? (doc.docstatus === 0 ? "brouillon" : "a-lancer"),
    statut,
    debut: jourDe(doc.planned_start_date),
    livraison: jourDe(doc.expected_delivery_date),
    commande: texte(doc.sales_order),
    operations: lignes(doc.operations).map((o) => {
      const minutes = nombre(o.time_in_mins);
      const faites = nombre(o.completed_qty);
      const terminee = texte(o.status) === "Completed";
      const fixe = fixes.has(texte(o.operation));
      const part = quantite > 0 ? Math.max(0, 1 - faites / quantite) : 1;
      // Un réglage est fait dès la première pièce : il ne reste rien, ou tout.
      const reste = fixe ? (faites > 0 ? 0 : minutes) : minutes * part;
      return {
        operation: texte(o.operation),
        poste: texte(o.workstation),
        minutes,
        faites,
        terminee,
        fixe,
        minutesRestantes: terminee ? 0 : reste,
      };
    }),
  };
}

/** Un ordre qui occupe encore l'atelier. */
export function estOuvert(o: OrdrePlanifie): boolean {
  return o.situation === "brouillon" || o.situation === "a-lancer" || o.situation === "en-cours";
}

export interface Occupation {
  ordre: string;
  operation: string;
  poste: string;
  jour: string;
  heures: number;
  /** Chez un sous-traitant : au calendrier, jamais dans la charge. */
  sousTraite?: boolean;
}

export interface Placement {
  ordre: string;
  debut: string;
  /** Le dernier jour où l'ordre occupe un poste. */
  fin: string;
  heuresRestantes: number;
  occupations: Occupation[];
}

/**
 * Place un ordre sur le calendrier : ses opérations L'UNE APRÈS L'AUTRE,
 * chacune sur son poste, au rythme des heures ouvertes de ce poste.
 *
 * ── Capacité infinie, et c'est voulu ───────────────────────────────────────
 *
 * Deux ordres sur le même tour le même jour s'additionnent : c'est la CHARGE,
 * comparée ensuite à la capacité. C'est ce que fait tout jalonnement d'atelier
 * avant arbitrage — l'écran montre la surcharge, la personne déplace. Une
 * planification qui décale d'elle-même cacherait le conflit, et ERPNext
 * refuserait ensuite le pointage sur des créneaux qu'il croit pris.
 *
 * Un ordre dont le début est passé repart d'aujourd'hui : ce qui reste à
 * faire ne se fera pas hier.
 */
export function placerOrdre(o: OrdrePlanifie, postes: ReadonlyMap<string, Poste>, aujourdhui: string): Placement {
  let jour = ouvreAPartirDe(o.debut && o.debut > aujourdhui ? o.debut : aujourdhui);
  const debut = jour;
  let utilise = 0;
  const occupations: Occupation[] = [];
  let total = 0;
  for (const op of o.operations) {
    let heures = op.minutesRestantes / 60;
    if (heures <= EPSILON) continue;
    const poste = postes.get(op.poste);
    if (poste?.sousTraite) {
      // Le délai du sous-traitant, en jours ouvrés, à partir du jour suivant
      // la fin de l'opération d'avant : les pièces partent, puis reviennent.
      for (let n = 0; n < poste.delaiJours; n += 1) {
        jour = ouvreAPartirDe(ajouterJours(jour, n === 0 && utilise === 0 ? 0 : 1));
        occupations.push({ ordre: o.nom, operation: op.operation, poste: op.poste, jour, heures: 0, sousTraite: true });
      }
      jour = ouvreAPartirDe(ajouterJours(jour, 1));
      utilise = 0;
      continue;
    }
    total += heures;
    // Une opération occupe UNE place du poste : ses heures ouvertes, pas
    // celles de toutes ses places.
    const parJour = postes.get(op.poste)?.heuresParJour ?? HEURES_PAR_JOUR_PAR_DEFAUT;
    // Garde-fou : une opération de plusieurs années est une saisie fausse.
    let tours = 0;
    while (heures > EPSILON && tours < 2000) {
      tours += 1;
      const libre = Math.max(0, parJour - utilise);
      if (libre <= EPSILON) {
        jour = ouvreAPartirDe(ajouterJours(jour, 1));
        utilise = 0;
        continue;
      }
      const pris = Math.min(libre, heures);
      occupations.push({ ordre: o.nom, operation: op.operation, poste: op.poste, jour, heures: pris });
      utilise += pris;
      heures -= pris;
    }
  }
  const fin = occupations.length > 0 ? occupations[occupations.length - 1].jour : debut;
  return { ordre: o.nom, debut, fin, heuresRestantes: total, occupations };
}

export type Retard = "termine" | "en-retard" | "a-risque" | "a-l-heure" | "sans-date";

/**
 * Où en est un ordre par rapport à sa promesse.
 *
 *   en retard  la fin calculée dépasse la livraison promise, ou le début prévu
 *              est passé sans que rien ne soit lancé ;
 *   à risque   moins de deux jours ouvrés de marge.
 */
export function retardDe(o: OrdrePlanifie, p: Placement, aujourdhui: string): Retard {
  if (!estOuvert(o)) return "termine";
  if (o.livraison) {
    if (p.fin > o.livraison || o.livraison < aujourdhui) return "en-retard";
    if (reculerOuvres(o.livraison, 2) <= p.fin) return "a-risque";
    return "a-l-heure";
  }
  if (o.debut && o.debut < aujourdhui && (o.situation === "brouillon" || o.situation === "a-lancer")) return "en-retard";
  return o.debut ? "a-l-heure" : "sans-date";
}

// ── La charge : heures demandées contre heures ouvertes, par poste et semaine ─

export interface ChargeSemaine {
  lundi: string;
  numero: number;
  charge: number;
  capacite: number;
  /** charge / capacité ; 0 sans capacité. */
  taux: number;
}

export interface ChargePoste {
  poste: string;
  horairesSupposes: boolean;
  semaines: ChargeSemaine[];
  /** Les heures tombées APRÈS la dernière semaine affichée. */
  auDela: number;
}

/**
 * Les lundis des semaines à afficher. Le week-end, la semaine en cours n'a
 * plus rien à offrir : on part de la suivante (vu le samedi 17/10/2026, une
 * colonne entière de « — » en tête du tableau de charge).
 */
export function semainesAPartirDe(aujourdhui: string, combien: number): string[] {
  const premier = lundiDe(estOuvre(aujourdhui) ? aujourdhui : ouvreAPartirDe(aujourdhui));
  return Array.from({ length: combien }, (_, i) => ajouterJours(premier, 7 * i));
}

/**
 * La charge de chaque poste, semaine par semaine.
 *
 * La capacité d'une semaine compte ses jours ouvrés À VENIR seulement : un
 * jeudi, la semaine en cours n'a plus que deux jours à offrir.
 *
 * Un poste cité par une gamme mais absent de la liste (supprimé, ou illisible)
 * reste affiché, à la capacité par défaut : sa charge ne doit pas disparaître.
 */
export function chargeDesPostes(
  placements: readonly Placement[],
  postes: readonly Poste[],
  aujourdhui: string,
  nombreDeSemaines = 6,
): ChargePoste[] {
  const lundis = semainesAPartirDe(aujourdhui, nombreDeSemaines);
  const derniereFin = ajouterJours(lundis[lundis.length - 1], 7);
  const parNom = new Map(postes.map((p) => [p.nom, p]));
  // Un poste sous-traité n'a pas de charge à suivre : ce sont les heures du
  // fournisseur, pas les nôtres.
  const noms = new Set(postes.filter((p) => !p.sousTraite).map((p) => p.nom));
  for (const p of placements) for (const oc of p.occupations) if (oc.poste && !oc.sousTraite) noms.add(oc.poste);

  return [...noms].sort((a, b) => a.localeCompare(b, "fr")).map((nom) => {
    const poste = parNom.get(nom);
    const parSemaine = new Map(lundis.map((l) => [l, 0]));
    let auDela = 0;
    for (const p of placements) {
      for (const oc of p.occupations) {
        if (oc.poste !== nom) continue;
        if (oc.jour >= derniereFin) {
          auDela += oc.heures;
          continue;
        }
        const l = lundiDe(oc.jour);
        if (parSemaine.has(l)) parSemaine.set(l, (parSemaine.get(l) ?? 0) + oc.heures);
      }
    }
    return {
      poste: nom,
      horairesSupposes: poste ? poste.horairesSupposes : true,
      auDela,
      semaines: lundis.map((lundi) => {
        let jours = 0;
        for (let i = 0; i < 7; i += 1) {
          const j = ajouterJours(lundi, i);
          if (j >= aujourdhui && estOuvre(j)) jours += 1;
        }
        const capacite = jours * capaciteJour(poste);
        const charge = parSemaine.get(lundi) ?? 0;
        return { lundi, numero: numeroDeSemaine(lundi), charge, capacite, taux: capacite > 0 ? charge / capacite : 0 };
      }),
    };
  });
}

/** Vert, orange, rouge : la lecture d'un planning de charge. */
export function niveauDeCharge(taux: number): "libre" | "normal" | "tendu" | "surcharge" {
  if (taux > 1 + EPSILON) return "surcharge";
  if (taux >= 0.85) return "tendu";
  if (taux > EPSILON) return "normal";
  return "libre";
}

/**
 * Les deux dates à poser pour déplacer un ordre de `decalage` jours.
 *
 * ⚠️  Les DEUX : ERPNext ne recalcule pas la fin d'un ordre validé quand on
 *     change son début (mesuré). Laisser l'ancienne fin donnerait un ordre qui
 *     finit avant de commencer dans tous les écrans d'ERPNext.
 */
export function datesDeplacees(debutActuel: string, decalage: number, dureeJours: number): {
  planned_start_date: string;
  planned_end_date: string;
} {
  const debut = ouvreAPartirDe(ajouterJours(debutActuel, decalage));
  const fin = ajouterJours(debut, Math.max(0, dureeJours));
  return { planned_start_date: `${debut} 08:00:00`, planned_end_date: `${fin} 17:00:00` };
}

// ════════════════════════════════════════════════════════════════════════════
// LE CALCUL DES BESOINS (CBN)
// ════════════════════════════════════════════════════════════════════════════
//
// Des commandes clients à servir, il déduit ce qu'il faut FABRIQUER et ce
// qu'il faut ACHETER, et pour quand — niveau par niveau de nomenclature.
//
// Règles retenues, toutes dites à l'écran :
//   • lot pour lot : on propose exactement ce qui manque, arrondi au minimum
//     de commande de l'article ;
//   • disponible = en stock + commandé aux fournisseurs + en fabrication
//                − promis aux ordres déjà lancés − stock de sécurité ;
//   • les commandes se servent par date de livraison, la plus proche d'abord ;
//   • stock additionné sur TOUS les entrepôts de la société.

export interface LigneACommander {
  commande: string;
  ligne: string;
  client: string;
  article: string;
  /** Ce qui reste à livrer. */
  quantite: number;
  livraison: string | null;
}

export interface ArticleCbn {
  code: string;
  designation: string;
  /** La nomenclature par défaut : l'article se FABRIQUE. */
  nomenclature: string;
  stocke: boolean;
  delaiAchatJours: number;
  stockSecurite: number;
  minimumCommande: number;
  fournisseur: string;
  /**
   * Prix d'achat connu : le dernier payé, sinon le coût unitaire de la fiche
   * (17/10/2026 — la commande fournisseur partait à 0 €). 0 = inconnu.
   */
  prixAchat?: number;
  /** Unité de stock (« Meter ») : « 6 m », pas « × 6 ». */
  unite?: string;
}

export interface NomenclatureCbn {
  nom: string;
  article: string;
  /** Quantité produite par la nomenclature. */
  quantite: number;
  composants: { article: string; quantite: number }[];
  /** Minutes d'opérations pour `quantite` pièces, réglages exclus. */
  minutesOperations: number;
  /** Minutes de réglage : une fois par ordre, quelle que soit la quantité. */
  minutesReglage?: number;
  /** Les opérations de la gamme, poste par poste — pour dire la charge qu'un lancement ajoute. */
  operations?: { operation: string; poste: string; minutes: number; fixe: boolean }[];
}

export interface Disponibilite {
  enStock: number;
  commande: number;
  enFabrication: number;
  promisALaProduction: number;
}

export interface Couverture {
  commande: string;
  ligne: string;
  client: string;
  quantite: number;
}

export interface PropositionDeFabrication {
  article: string;
  designation: string;
  nomenclature: string;
  quantite: number;
  /** Pour quand les pièces doivent être prêtes. */
  pour: string | null;
  /** Quand lancer, au plus tard, pour y arriver. */
  lancerLe: string;
  enRetard: boolean;
  /** 0 pour un produit vendu, 1 pour un sous-ensemble du produit… */
  niveau: number;
  /** Les commandes clients que ce lancement sert. */
  pourLesCommandes: Couverture[];
}

export interface PropositionDAchat {
  article: string;
  designation: string;
  quantite: number;
  /** Ce qui manque vraiment ; `quantite` peut le dépasser (minimum de commande). */
  manque: number;
  pour: string | null;
  commanderLe: string;
  enRetard: boolean;
  fournisseur: string;
  prixAchat?: number;
  unite?: string;
}

export interface ResultatCbn {
  aFabriquer: PropositionDeFabrication[];
  aAcheter: PropositionDAchat[];
  /** Lignes de commande déjà couvertes par le stock ou ce qui est en cours. */
  lignesCouvertes: number;
  lignesAServir: number;
  alertes: string[];
}

interface Demande {
  article: string;
  quantite: number;
  pour: string | null;
  niveau: number;
  couverture?: Couverture;
}

const NIVEAU_MAX = 12;

function arrondiCommande(manque: number, minimum: number): number {
  const q = Math.ceil(manque - EPSILON);
  return minimum > 0 ? Math.max(q, Math.ceil(minimum)) : q;
}

/** Jours ouvrés de fabrication pour `quantite` pièces — 1 au moins. */
export function joursDeFabrication(n: NomenclatureCbn | undefined, quantite: number, heuresParJour = HEURES_PAR_JOUR_PAR_DEFAUT): number {
  if (!n || !(n.quantite > 0)) return 1;
  const heures = ((n.minutesOperations / n.quantite) * quantite + (n.minutesReglage ?? 0)) / 60;
  return Math.max(1, Math.ceil(heures / heuresParJour - EPSILON));
}

export function calculerBesoins(entree: {
  commandes: readonly LigneACommander[];
  articles: ReadonlyMap<string, ArticleCbn>;
  nomenclatures: ReadonlyMap<string, NomenclatureCbn>;
  disponibilites: ReadonlyMap<string, Disponibilite>;
  aujourdhui: string;
}): ResultatCbn {
  const { articles, nomenclatures, disponibilites, aujourdhui } = entree;
  const alertes: string[] = [];

  // Ce qui reste disponible, article par article, au fil des allocations.
  const restant = new Map<string, number>();
  const disponible = (code: string): number => {
    if (!restant.has(code)) {
      const d = disponibilites.get(code);
      const a = articles.get(code);
      const v = d ? d.enStock + d.commande + d.enFabrication - d.promisALaProduction - (a?.stockSecurite ?? 0) : 0;
      restant.set(code, v);
    }
    return restant.get(code) ?? 0;
  };

  const aFabriquer = new Map<string, PropositionDeFabrication>();
  const aAcheter = new Map<string, PropositionDAchat & { _brut: number }>();
  let lignesCouvertes = 0;
  const lignesAServir = entree.commandes.filter((c) => c.quantite > EPSILON).length;

  // Niveau 0 : les commandes, par date de livraison (sans date : à la fin).
  let file: Demande[] = [...entree.commandes]
    .filter((c) => c.quantite > EPSILON)
    .sort((a, b) => (a.livraison ?? "9999").localeCompare(b.livraison ?? "9999") || a.commande.localeCompare(b.commande))
    .map((c) => ({
      article: c.article,
      quantite: c.quantite,
      pour: c.livraison,
      niveau: 0,
      couverture: { commande: c.commande, ligne: c.ligne, client: c.client, quantite: c.quantite },
    }));

  for (let niveau = 0; niveau <= NIVEAU_MAX && file.length > 0; niveau += 1) {
    const suivante: Demande[] = [];
    for (const d of file) {
      const dispo = disponible(d.article);
      const pris = Math.max(0, Math.min(dispo, d.quantite));
      restant.set(d.article, dispo - pris);
      const manque = d.quantite - pris;
      if (manque <= EPSILON) {
        if (d.couverture) lignesCouvertes += 1;
        continue;
      }
      const article = articles.get(d.article);
      const nom = article?.nomenclature ?? "";
      const n = nom ? nomenclatures.get(nom) : undefined;

      if (n) {
        // ── À fabriquer : le manque, et ses composants au niveau suivant ──
        const jours = joursDeFabrication(n, manque);
        const echeance = d.pour ?? ajouterJours(aujourdhui, 0);
        const lancerLe = reculerOuvres(echeance, jours);
        const cle = `${d.article}\u0000${d.pour ?? ""}`;
        const deja = aFabriquer.get(cle);
        const couverture = d.couverture ? { ...d.couverture, quantite: manque } : null;
        if (deja) {
          deja.quantite += manque;
          deja.niveau = Math.max(deja.niveau, d.niveau);
          if (couverture) deja.pourLesCommandes.push(couverture);
        } else {
          aFabriquer.set(cle, {
            article: d.article,
            designation: article?.designation || d.article,
            nomenclature: n.nom,
            quantite: manque,
            pour: d.pour,
            lancerLe: lancerLe < aujourdhui ? aujourdhui : lancerLe,
            enRetard: lancerLe < aujourdhui,
            niveau: d.niveau,
            pourLesCommandes: couverture ? [couverture] : [],
          });
        }
        if (d.niveau >= NIVEAU_MAX) {
          alertes.push(`La nomenclature de « ${d.article} » compte plus de ${NIVEAU_MAX} niveaux : une nomenclature se contient peut-être elle-même.`);
          continue;
        }
        for (const c of n.composants) {
          if (!(c.quantite > 0) || !c.article) continue;
          suivante.push({
            article: c.article,
            quantite: (c.quantite / n.quantite) * manque,
            pour: lancerLe < aujourdhui ? aujourdhui : lancerLe,
            niveau: d.niveau + 1,
          });
        }
      } else {
        // ── À acheter ──
        if (nom && !n) alertes.push(`La nomenclature « ${nom} » de « ${d.article} » n'a pas pu être lue : l'article est compté à acheter.`);
        if (article && !article.stocke) {
          alertes.push(`« ${d.article} » n'est pas un article stocké : il n'entre pas dans le calcul.`);
          continue;
        }
        const delai = article?.delaiAchatJours ?? 0;
        const pour = d.pour ?? aujourdhui;
        const commanderLe = reculerOuvres(pour, delai);
        const deja = aAcheter.get(d.article);
        if (deja) {
          deja._brut += manque;
          if (pour < (deja.pour ?? "9999")) {
            deja.pour = pour;
            deja.commanderLe = commanderLe < aujourdhui ? aujourdhui : commanderLe;
            deja.enRetard = commanderLe < aujourdhui;
          }
        } else {
          aAcheter.set(d.article, {
            article: d.article,
            designation: article?.designation || d.article,
            quantite: 0,
            manque: 0,
            _brut: manque,
            pour,
            commanderLe: commanderLe < aujourdhui ? aujourdhui : commanderLe,
            enRetard: commanderLe < aujourdhui,
            fournisseur: article?.fournisseur ?? "",
            prixAchat: article?.prixAchat ?? 0,
            unite: article?.unite ?? "",
          });
        }
        if (d.couverture && !article) {
          alertes.push(`« ${d.article} » est commandé par ${d.couverture.client || "un client"} mais n'a pas pu être lu.`);
        }
      }
    }
    file = suivante;
  }

  const achats = [...aAcheter.values()].map(({ _brut, ...a }) => ({
    ...a,
    manque: _brut,
    quantite: arrondiCommande(_brut, articles.get(a.article)?.minimumCommande ?? 0),
  }));

  return {
    aFabriquer: [...aFabriquer.values()]
      .map((p) => ({ ...p, quantite: Math.ceil(p.quantite - EPSILON) }))
      .sort((a, b) => a.lancerLe.localeCompare(b.lancerLe) || b.niveau - a.niveau || a.article.localeCompare(b.article)),
    aAcheter: achats.sort((a, b) => a.commanderLe.localeCompare(b.commanderLe) || a.article.localeCompare(b.article)),
    lignesCouvertes,
    lignesAServir,
    alertes: [...new Set(alertes)],
  };
}

/** Ce que l'écran lit d'une ligne de commande client. */
export function lignesACommander(commande: DocumentFrappe): LigneACommander[] {
  const client = texte(commande.customer_name) || texte(commande.customer);
  return lignes(commande.items).map((l) => ({
    commande: texte(commande.name),
    ligne: texte(l.name),
    client,
    article: texte(l.item_code),
    // En unité de STOCK : une ligne en cartons de 10 compte 10 pièces.
    // `delivered_qty` est dans l'unité de la LIGNE, comme `qty`.
    quantite: Math.max(0, (nombre(l.qty) - nombre(l.delivered_qty)) * (nombre(l.conversion_factor) || 1)),
    livraison: jourDe(l.delivery_date) ?? jourDe(commande.delivery_date),
  }));
}

/**
 * L'entrepôt d'où part chaque ligne d'une commande client.
 *
 * ERPNext refuse une commande d'article STOCKÉ sans entrepôt (« Source
 * warehouse required for stock item ») et ne le pose pas lui-même : ni depuis
 * un devis converti, ni depuis l'en-tête. Notre écran de commande n'a pas de
 * colonne entrepôt — un axe fabriqué ne pouvait donc pas être commandé
 * (relevé le 17/10/2026 en jouant devis → commande sur un vrai ERPNext).
 *
 * Une pièce qui se FABRIQUE (nomenclature par défaut) part des produits finis,
 * là où l'ordre de fabrication la dépose ; un article acheté pour être revendu
 * part du magasin. Une ligne qui a déjà son entrepôt, ou un article non
 * stocké, n'est pas touchée.
 */
export function entrepotsDesLignesVendues<L extends Record<string, unknown>>(
  lignesVendues: readonly L[],
  articles: ReadonlyMap<string, { stocke: boolean; fabrique: boolean }>,
  entrepots: { matiere: string; produits: string },
): L[] {
  return lignesVendues.map((l) => {
    if (texte(l.warehouse)) return l;
    const article = articles.get(texte(l.item_code));
    if (!article?.stocke) return l;
    const entrepot = article.fabrique ? entrepots.produits || entrepots.matiere : entrepots.matiere || entrepots.produits;
    return entrepot ? { ...l, warehouse: entrepot } : l;
  });
}

/**
 * Les minutes d'une opération de gamme pour la QUANTITÉ de la nomenclature.
 *
 * Lu dans le code d'ERPNext 15 (17/10/2026), et c'est lui qui crée les fiches
 * de travail : l'ordre compte `minutes × quantité ÷ lot` (`calculate_time`).
 * Les minutes d'une ligne sont donc celles d'un LOT entier — « 12 min, lot 5 »
 * fait 5 pièces en 12 min. Un réglage (`fixed_time`) compte une fois, quel que
 * soit le lot. Ignorer le lot comptait ici 5 fois le temps que l'ordre prévoit.
 */
export function minutesDeLaNomenclature(o: Record<string, unknown>): number {
  const minutes = nombre(o.time_in_mins);
  if (nombre(o.fixed_time) === 1) return minutes;
  return minutes / Math.max(1, nombre(o.batch_size) || 1);
}

export function nomenclatureDepuisDocument(doc: DocumentFrappe): NomenclatureCbn {
  return {
    nom: texte(doc.name),
    article: texte(doc.item),
    quantite: nombre(doc.quantity) || 1,
    composants: lignes(doc.items).map((l) => ({ article: texte(l.item_code), quantite: nombre(l.stock_qty || l.qty) })),
    minutesOperations: lignes(doc.operations).filter((o) => nombre(o.fixed_time) !== 1).reduce((s, o) => s + minutesDeLaNomenclature(o), 0),
    minutesReglage: lignes(doc.operations).filter((o) => nombre(o.fixed_time) === 1).reduce((s, o) => s + minutesDeLaNomenclature(o), 0),
    operations: lignes(doc.operations).map((o) => ({
      operation: texte(o.operation),
      poste: texte(o.workstation),
      minutes: minutesDeLaNomenclature(o),
      fixe: nombre(o.fixed_time) === 1,
    })),
  };
}

/** Les opérations « réglage » d'une nomenclature, par leur nom. */
export function operationsDeReglage(nomenclature: DocumentFrappe): Set<string> {
  return new Set(lignes(nomenclature.operations).filter((o) => nombre(o.fixed_time) === 1).map((o) => texte(o.operation)));
}

export function disponibilitesDepuisBins(bins: readonly DocumentFrappe[]): Map<string, Disponibilite> {
  const parArticle = new Map<string, Disponibilite>();
  for (const b of bins) {
    const code = texte(b.item_code);
    const d = parArticle.get(code) ?? { enStock: 0, commande: 0, enFabrication: 0, promisALaProduction: 0 };
    d.enStock += nombre(b.actual_qty);
    d.commande += nombre(b.ordered_qty);
    d.enFabrication += nombre(b.planned_qty);
    d.promisALaProduction += nombre(b.reserved_qty_for_production);
    parArticle.set(code, d);
  }
  return parArticle;
}

/** Les commandes fournisseur à créer : une par fournisseur. */
export function commandesFournisseur(
  achats: readonly PropositionDAchat[],
  fournisseurChoisi: ReadonlyMap<string, string> = new Map(),
): { fournisseur: string; lignes: PropositionDAchat[] }[] {
  const parFournisseur = new Map<string, PropositionDAchat[]>();
  for (const a of achats) {
    const f = fournisseurChoisi.get(a.article) || a.fournisseur;
    if (!f) continue;
    parFournisseur.set(f, [...(parFournisseur.get(f) ?? []), a]);
  }
  return [...parFournisseur].map(([fournisseur, l]) => ({ fournisseur, lignes: l }));
}

export function commandeFournisseurAEnregistrer(
  fournisseur: string,
  achats: readonly PropositionDAchat[],
  entrepot: string,
  aujourdhui: string,
): Record<string, unknown> {
  const echeance = (a: PropositionDAchat) => (a.pour && a.pour > aujourdhui ? a.pour : ajouterJours(aujourdhui, 1));
  return {
    supplier: fournisseur,
    transaction_date: aujourdhui,
    schedule_date: achats.map(echeance).sort()[0] ?? ajouterJours(aujourdhui, 1),
    ...(entrepot ? { set_warehouse: entrepot } : {}),
    items: achats.map((a) => ({
      item_code: a.article,
      qty: a.quantite,
      schedule_date: echeance(a),
      // Sans liste de prix d'achat, ERPNext laisse 0 € : on propose le prix
      // connu, que la personne relit sur le brouillon.
      ...(a.prixAchat && a.prixAchat > 0 ? { rate: a.prixAchat } : {}),
      ...(entrepot ? { warehouse: entrepot } : {}),
    })),
  };
}

/**
 * L'ordre à lancer pour une proposition : la saisie que `creerDocument`
 * reçoit, comme depuis le formulaire. Une proposition qui sert UNE ligne de
 * commande y est rattachée — ERPNext compte alors l'ordre sur la commande.
 */
export function saisieDeLancement(
  p: PropositionDeFabrication,
  entrepots: { matiere: string; produits: string },
): Record<string, unknown> {
  const seule = p.pourLesCommandes.length === 1 ? p.pourLesCommandes[0] : null;
  return {
    production_item: p.article,
    bom_no: p.nomenclature,
    qty: p.quantite,
    source_warehouse: entrepots.matiere,
    // ⚠️  Un SOUS-ENSEMBLE entre là où l'ordre parent ira le chercher : dans
    //     l'entrepôt de matière. Rangé avec les produits finis, il manquait à
    //     la déclaration du produit (mesuré le 16/10/2026 : « Valuation Rate
    //     for the Item … is required » — l'entrepôt de matière n'en avait pas).
    fg_warehouse: p.niveau > 0 ? entrepots.matiere : entrepots.produits,
    planned_start_date: `${p.lancerLe} 08:00:00`,
    ...(p.pour ? { expected_delivery_date: p.pour } : {}),
    ...(seule ? { sales_order: seule.commande, sales_order_item: seule.ligne } : {}),
  };
}

// ════════════════════════════════════════════════════════════════════════════
// LES COÛTS RÉELS D'UN ORDRE
// ════════════════════════════════════════════════════════════════════════════

export interface CoutsDOrdre {
  matierePrevue: number;
  /** `null` tant que rien n'est déclaré : la matière n'est pas encore sortie. */
  matiereReelle: number | null;
  operationsPrevues: number;
  operationsReelles: number;
  totalPrevu: number;
  totalReel: number | null;
  /** Réel − prévu, ramené à ce qui est produit. */
  ecart: number | null;
  ecartPourcent: number | null;
  unitairePrevu: number;
  unitaireReel: number | null;
  /** Ordre terminé ou clos : le réel est complet, l'écart a un sens. */
  solde: boolean;
  /** Réel / prévu, matière et opérations — la part du budget déjà consommée. */
  consomme: number | null;
  temps: TempsDOperation[];
}

/**
 * Le temps d'une opération, prévu contre pointé — AU RYTHME des pièces faites.
 *
 * ⚠️  Comparer au temps prévu pour TOUTE la quantité cachait la dérive
 *     jusqu'à la fin : « 12 h pointées / 20 h prévues » s'affichait en noir
 *     alors que 12 pièces sur 40 étaient faites — 60 min par pièce contre 30
 *     prévues (vu le 17/10/2026). Un réglage, lui, se compare entier, dès
 *     qu'une pièce est faite.
 */
export interface TempsDOperation {
  operation: string;
  /** Minutes prévues pour toute la quantité. */
  prevu: number;
  /** Minutes pointées. */
  reel: number;
  faites: number;
  fixe: boolean;
  /** Ce qui aurait dû être pointé pour les pièces faites ; `null` tant qu'aucune ne l'est. */
  attendu: number | null;
  /** Réel / attendu − 1 : +1 = deux fois plus long. */
  derive: number | null;
  /** Minutes par pièce, prévues et constatées (hors réglage). */
  parPiecePrevu: number | null;
  parPieceReel: number | null;
}

/** Au-delà, l'écart se voit en rouge : la dérive normale d'un atelier tient dans 15 %. */
export const SEUIL_DE_DERIVE = 0.15;

export function tempsDOperation(o: Record<string, unknown>, quantite: number, fixes: ReadonlySet<string>): TempsDOperation {
  const operation = texte(o.operation);
  const prevu = nombre(o.time_in_mins);
  const reel = nombre(o.actual_operation_time);
  const faites = nombre(o.completed_qty);
  const fixe = fixes.has(operation);
  const termine = texte(o.status) === "Completed";
  let attendu: number | null = null;
  if (fixe) attendu = faites > 0 || termine ? prevu : null;
  else if (faites > 0 && quantite > 0) attendu = (prevu * Math.min(faites, quantite)) / quantite;
  const derive = attendu !== null && attendu > 0 && reel > 0 ? reel / attendu - 1 : null;
  return {
    operation,
    prevu,
    reel,
    faites,
    fixe,
    attendu,
    derive,
    parPiecePrevu: !fixe && quantite > 0 ? prevu / quantite : null,
    parPieceReel: !fixe && faites > 0 && reel > 0 ? reel / faites : null,
  };
}

/**
 * Prévu contre réel, pour un ordre.
 *
 * ── Prévu à quoi ? ─────────────────────────────────────────────────────────
 *
 * La matière prévue est celle de la nomenclature au coût du moment
 * (`raw_material_cost`) ; les opérations prévues, le coût des temps de la
 * gamme (`planned_operating_cost`). Le réel : la valeur de la matière
 * EFFECTIVEMENT sortie par les déclarations, et le temps POINTÉ × le coût
 * horaire. L'écart se compare à quantité PRODUITE égale — un ordre à moitié
 * déclaré n'est pas « 50 % moins cher ».
 *
 * ⚠️  L'écart et le coût réel d'une pièce n'existent qu'une fois l'ordre
 *     TERMINÉ ou CLOS. Avant, le temps pointé couvre des pièces pas encore
 *     déclarées : 21 h de tournage sur 40 axes, rapportées aux 12 déjà entrés
 *     en stock, donnaient « +146 % » à un ordre parfaitement dans les temps
 *     (vu à l'écran le 16/10/2026). En cours, on dit la part du budget
 *     consommée — à lire contre l'avancement.
 */
export function coutsDeLOrdre(
  ordre: DocumentFrappe,
  declarations: readonly DocumentFrappe[],
  nomenclature: DocumentFrappe | null,
): CoutsDOrdre {
  const quantite = nombre(ordre.qty);
  const produit = nombre(ordre.produced_qty);
  const parPiece = nomenclature ? nombre(nomenclature.raw_material_cost) / (nombre(nomenclature.quantity) || 1) : 0;
  const matierePrevue = parPiece * quantite;
  const operationsPrevues = nombre(ordre.planned_operating_cost);
  const operationsReelles = nombre(ordre.actual_operating_cost);
  const valides = declarations.filter((d) => d.docstatus === 1);
  const matiereReelle = valides.length > 0 ? valides.reduce((s, d) => s + nombre(d.total_outgoing_value), 0) : null;
  const totalPrevu = matierePrevue + operationsPrevues;
  const totalReel = matiereReelle === null && operationsReelles <= 0 ? null : (matiereReelle ?? 0) + operationsReelles;
  const unitairePrevu = quantite > 0 ? totalPrevu / quantite : 0;
  const statut = texte(ordre.status);
  const solde = statut === "Completed" || statut === "Closed";
  const unitaireReel = solde && totalReel !== null && produit > 0 ? totalReel / produit : null;
  const ecart = unitaireReel !== null ? (unitaireReel - unitairePrevu) * produit : null;
  return {
    matierePrevue,
    matiereReelle,
    operationsPrevues,
    operationsReelles,
    totalPrevu,
    totalReel,
    ecart,
    ecartPourcent: ecart !== null && unitairePrevu > 0 ? ((unitaireReel ?? 0) / unitairePrevu - 1) * 100 : null,
    unitairePrevu,
    unitaireReel,
    solde,
    consomme: totalReel !== null && totalPrevu > 0 ? totalReel / totalPrevu : null,
    temps: lignes(ordre.operations).map((o) => tempsDOperation(o, quantite, nomenclature ? operationsDeReglage(nomenclature) : new Set())),
  };
}

// ════════════════════════════════════════════════════════════════════════════
// LA TRAÇABILITÉ : lots et numéros de série
// ════════════════════════════════════════════════════════════════════════════
//
// Mesuré : un article « suivi par lot » avec numérotation automatique reçoit
// son lot à la déclaration ; la matière suivie par lot est prise dans les
// plus anciens (premier entré, premier sorti). Les deux mouvements sont
// décrits par un « Serial and Batch Bundle » rattaché au mouvement de stock —
// c'est lui qu'on lit, pas le lot.

export interface Mouvement {
  /** Nom du bundle. */
  nom: string;
  article: string;
  entree: boolean;
  piece: string;
  numero: string;
  date: string;
  lots: { lot: string; serie: string; quantite: number }[];
}

export function mouvementDepuisBundle(doc: DocumentFrappe): Mouvement {
  return {
    nom: texte(doc.name),
    article: texte(doc.item_code),
    entree: texte(doc.type_of_transaction) === "Inward",
    piece: texte(doc.voucher_type),
    numero: texte(doc.voucher_no),
    // `posting_datetime` : un bundle n'a pas de `posting_date` (ERPNext 15, mesuré).
    date: jourDe(doc.posting_datetime ?? doc.posting_date) ?? "",
    lots: lignes(doc.entries).map((e) => ({
      lot: texte(e.batch_no),
      serie: texte(e.serial_no),
      quantite: Math.abs(nombre(e.qty)),
    })),
  };
}

/** Les pièces qui disent d'où vient un lot, et où il est parti. */
export const PIECES_DE_TRACABILITE: Record<string, { libelle: string; slug: string }> = {
  "Stock Entry": { libelle: "Mouvement de stock", slug: "mouvements-stock" },
  "Purchase Receipt": { libelle: "Réception fournisseur", slug: "receptions" },
  "Delivery Note": { libelle: "Bon de livraison", slug: "bons-livraison" },
  "Sales Invoice": { libelle: "Facture", slug: "factures-vente" },
  "Purchase Invoice": { libelle: "Facture d'achat", slug: "factures-achat" },
};

// ════════════════════════════════════════════════════════════════════════════
// LE TABLEAU DE BORD
// ════════════════════════════════════════════════════════════════════════════

export interface Synthese {
  enRetard: number;
  aRisque: number;
  enCours: number;
  aLancer: number;
  heuresRestantes: number;
  postesSurcharges: number;
}

export function syntheseAtelier(
  ordres: readonly { ordre: OrdrePlanifie; placement: Placement; retard: Retard }[],
  charge: readonly ChargePoste[],
): Synthese {
  const ouverts = ordres.filter((o) => estOuvert(o.ordre));
  return {
    enRetard: ouverts.filter((o) => o.retard === "en-retard").length,
    aRisque: ouverts.filter((o) => o.retard === "a-risque").length,
    enCours: ouverts.filter((o) => o.ordre.situation === "en-cours").length,
    aLancer: ouverts.filter((o) => o.ordre.situation === "brouillon" || o.ordre.situation === "a-lancer").length,
    heuresRestantes: ouverts.reduce((s, o) => s + o.placement.heuresRestantes, 0),
    postesSurcharges: charge.filter((c) => c.semaines.slice(0, 2).some((s) => s.taux > 1 + EPSILON)).length,
  };
}
