import {
  HEURES_PAR_JOUR_PAR_DEFAUT,
  ajouterJours,
  estOuvert,
  estOuvre,
  ouvreAPartirDe,
  retardDe,
  type Occupation,
  type OrdrePlanifie,
  type Placement,
  type Poste,
  type Retard,
} from "@/lib/erp/gpao";

/**
 * L'ordonnancement À CAPACITÉ FINIE (17/10/2026) — quand chaque ordre aura
 * VRAIMENT fini, sachant qu'un tour ne fait qu'une série à la fois.
 *
 * ── Pourquoi un second placement ────────────────────────────────────────────
 *
 * `placerOrdre` (gpao.ts) place chaque ordre comme s'il était seul dans
 * l'atelier : c'est la CHARGE demandée, juste pour dire « tel poste déborde
 * en S43 ». Mais ses fins estimées étaient optimistes : deux ordres sur le
 * même tour, le même lundi, finissaient tous les deux mardi. Vu à l'écran le
 * 17/10/2026 : « à risque » pour un ordre réellement en retard dès jeudi.
 *
 * Ici, les ordres passent L'UN APRÈS L'AUTRE sur chaque poste, dans l'ordre
 * de priorité ; un poste ne donne pas plus d'heures par jour qu'il n'en a.
 * Les dates et les retards affichés viennent de ce placement ; la charge
 * reste celle de `placerOrdre`.
 *
 * ── La priorité : c'est le début prévu qui la donne ────────────────────────
 *
 *   1. les ordres EN COURS — on ne démonte pas une série commencée ;
 *   2. puis le début prévu (au plus tôt aujourd'hui) ;
 *   3. puis la date promise, la plus proche d'abord.
 *
 * Glisser un ordre plus tôt dans le planning, c'est donc le faire passer
 * avant les autres — le geste d'un chef d'atelier devant son tableau.
 *
 * ── Les approximations, DITES à l'écran ────────────────────────────────────
 *
 *   • le temps se compte en heures dans la journée, sans horaires précis : un
 *     poste qui a fait 5 h le lundi a 3 h libres ce jour-là, « après » ;
 *   • un poste à plusieurs places mène ses fabrications de front, sans ordre
 *     dans la journée ;
 *   • une opération ne chevauche pas la suivante (pas de lots de transfert).
 */

const EPSILON = 1e-9;

/** Des heures retirées à un poste un jour donné : maintenance, panne. */
export interface Indisponibilite {
  poste: string;
  jour: string;
  heures: number;
  motif: string;
}

export interface OperationPlacee {
  operation: string;
  poste: string;
  debut: string;
  fin: string;
  heures: number;
  sousTraite: boolean;
  /** Jours ouvrés passés à attendre que le poste se libère. */
  attenteJours: number;
}

export interface PlacementFini extends Placement {
  operations: OperationPlacee[];
  /** L'opération qui a le plus attendu son poste : ce qui retarde l'ordre. */
  goulot: { poste: string; operation: string; attenteJours: number } | null;
}

export interface OptionsOrdonnancement {
  aujourdhui: string;
  indisponibilites?: readonly Indisponibilite[];
  /** Un début imposé à un ordre (le planning qu'on glisse, une suggestion qu'on essaie). */
  debuts?: ReadonlyMap<string, string>;
}

/** États d'un poste où il ne produit rien AUJOURD'HUI (ERPNext, `Workstation.status`). */
const ETATS_ARRETES = new Set(["Problem", "Maintenance", "Off"]);

function joursOuvresEntre(de: string, a: string): number {
  let n = 0;
  for (let j = de; j < a; j = ajouterJours(j, 1)) if (estOuvre(j)) n += 1;
  return n;
}

export function cleDePriorite(o: OrdrePlanifie, aujourdhui: string, debuts?: ReadonlyMap<string, string>): string {
  const enCours = o.situation === "en-cours" ? "0" : "1";
  const debut = debuts?.get(o.nom) ?? o.debut ?? aujourdhui;
  return `${enCours}|${debut < aujourdhui ? aujourdhui : debut}|${o.livraison ?? "9999-99-99"}|${o.nom}`;
}

export function ordonnancer(
  ordres: readonly OrdrePlanifie[],
  postes: ReadonlyMap<string, Poste>,
  options: OptionsOrdonnancement,
): Map<string, PlacementFini> {
  const { aujourdhui, debuts } = options;
  const utilise = new Map<string, Map<string, number>>();
  const retire = new Map<string, number>();
  for (const i of options.indisponibilites ?? []) {
    const cle = `${i.poste}\u0000${i.jour}`;
    retire.set(cle, (retire.get(cle) ?? 0) + Math.max(0, i.heures));
  }

  // Une machine en panne (ou arrêtée) ne produit rien le PREMIER jour ouvré :
  // déclarée un samedi, la panne doit encore peser lundi. Au-delà, on ne
  // devine pas la réparation — l'écran le dit.
  const premierOuvre = ouvreAPartirDe(aujourdhui);
  const capacite = (nom: string, jour: string): number => {
    if (!estOuvre(jour)) return 0;
    const p = postes.get(nom);
    if (p && jour === premierOuvre && ETATS_ARRETES.has(p.etat)) return 0;
    const brute = p ? p.heuresParJour * p.enParallele : HEURES_PAR_JOUR_PAR_DEFAUT;
    return Math.max(0, brute - (retire.get(`${nom}\u0000${jour}`) ?? 0));
  };
  const pris = (nom: string, jour: string) => utilise.get(nom)?.get(jour) ?? 0;
  const prendre = (nom: string, jour: string, h: number) => {
    const m = utilise.get(nom) ?? new Map<string, number>();
    m.set(jour, (m.get(jour) ?? 0) + h);
    utilise.set(nom, m);
  };

  const resultat = new Map<string, PlacementFini>();
  const ouverts = ordres.filter(estOuvert).sort((a, b) => cleDePriorite(a, aujourdhui, debuts).localeCompare(cleDePriorite(b, aujourdhui, debuts)));

  for (const o of ouverts) {
    const voulu = debuts?.get(o.nom) ?? o.debut;
    let jour = ouvreAPartirDe(voulu && voulu > aujourdhui ? voulu : aujourdhui);
    // L'heure, dans la journée, où la pièce est libre pour l'opération suivante.
    let heure = 0;
    const debutOrdre = jour;
    const occupations: Occupation[] = [];
    const operations: OperationPlacee[] = [];
    let total = 0;

    for (const op of o.operations) {
      let reste = op.minutesRestantes / 60;
      if (reste <= EPSILON) continue;
      const poste = postes.get(op.poste);

      if (poste?.sousTraite) {
        const premier = ouvreAPartirDe(heure > 0 ? ajouterJours(jour, 1) : jour);
        let j = premier;
        for (let n = 0; n < poste.delaiJours; n += 1) {
          if (n > 0) j = ouvreAPartirDe(ajouterJours(j, 1));
          occupations.push({ ordre: o.nom, operation: op.operation, poste: op.poste, jour: j, heures: 0, sousTraite: true });
        }
        operations.push({ operation: op.operation, poste: op.poste, debut: premier, fin: j, heures: 0, sousTraite: true, attenteJours: 0 });
        jour = ouvreAPartirDe(ajouterJours(j, 1));
        heure = 0;
        continue;
      }

      total += reste;
      const parJour = poste?.heuresParJour ?? HEURES_PAR_JOUR_PAR_DEFAUT;
      const unePlace = (poste?.enParallele ?? 1) <= 1;
      const auPlusTot = jour;
      let premier: string | null = null;
      let dernier = jour;
      let tours = 0;
      while (reste > EPSILON && tours < 3000) {
        tours += 1;
        const cap = capacite(op.poste, jour);
        const occupe = pris(op.poste, jour);
        // Sur une seule place, le poste est pris « depuis le matin » jusqu'à
        // `occupe` : la pièce attend qu'il se libère.
        const debut = unePlace ? Math.max(heure, occupe) : heure;
        const libre = Math.min(parJour - debut, cap - occupe);
        if (libre <= EPSILON) {
          jour = ouvreAPartirDe(ajouterJours(jour, 1));
          heure = 0;
          continue;
        }
        const h = Math.min(libre, reste);
        prendre(op.poste, jour, h);
        occupations.push({ ordre: o.nom, operation: op.operation, poste: op.poste, jour, heures: h });
        premier ??= jour;
        dernier = jour;
        reste -= h;
        heure = debut + h;
      }
      operations.push({
        operation: op.operation,
        poste: op.poste,
        debut: premier ?? auPlusTot,
        fin: dernier,
        heures: op.minutesRestantes / 60,
        sousTraite: false,
        attenteJours: premier ? joursOuvresEntre(auPlusTot, premier) : 0,
      });
    }

    const goulot = operations.reduce<PlacementFini["goulot"]>(
      (g, op) => (op.attenteJours > (g?.attenteJours ?? 0) ? { poste: op.poste, operation: op.operation, attenteJours: op.attenteJours } : g),
      null,
    );
    const debut = occupations[0]?.jour ?? debutOrdre;
    resultat.set(o.nom, {
      ordre: o.nom,
      debut,
      fin: occupations.length > 0 ? occupations[occupations.length - 1].jour : debutOrdre,
      heuresRestantes: total,
      occupations,
      operations,
      goulot,
    });
  }
  return resultat;
}

// ════════════════════════════════════════════════════════════════════════════
// LES RETARDS : pourquoi, et quoi faire
// ════════════════════════════════════════════════════════════════════════════

export interface Suggestion {
  /** L'ordre à déplacer. */
  ordre: string;
  nouveauDebut: string;
  /** Ce que devient l'ordre en retard. */
  apres: Retard;
  /** Retards (en retard) dans tout l'atelier, avant et après. */
  retardsAvant: number;
  retardsApres: number;
  phrase: string;
}

function compterRetards(ordres: readonly OrdrePlanifie[], placements: ReadonlyMap<string, PlacementFini>, aujourdhui: string): number {
  let n = 0;
  for (const o of ordres) {
    const p = placements.get(o.nom);
    if (p && retardDe(o, p, aujourdhui) === "en-retard") n += 1;
  }
  return n;
}

function jourFr(jour: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`));
}

const RANG: Record<Retard, number> = { "en-retard": 0, "a-risque": 1, "sans-date": 2, "a-l-heure": 3, termine: 4 };

/**
 * Ce qu'on peut faire pour un ordre en retard : faire passer AVANT lui les
 * ordres qui occupent son goulot, chacun essayé à son tour.
 *
 * ⚠️  Une suggestion n'est gardée que si elle n'AJOUTE aucun retard dans
 *     l'atelier : déshabiller Pierre pour habiller Paul n'est pas une solution,
 *     c'est un autre problème — et l'écran ne doit pas le proposer comme tel.
 */
export function suggestionsPourRetard(
  cible: string,
  ordres: readonly OrdrePlanifie[],
  postes: ReadonlyMap<string, Poste>,
  options: OptionsOrdonnancement,
  base: ReadonlyMap<string, PlacementFini>,
  combien = 2,
): Suggestion[] {
  const { aujourdhui } = options;
  const ordre = ordres.find((o) => o.nom === cible);
  const placement = base.get(cible);
  if (!ordre || !placement?.goulot) return [];
  const avant = retardDe(ordre, placement, aujourdhui);
  const retardsAvant = compterRetards(ordres, base, aujourdhui);
  const goulot = placement.goulot;
  const opCible = placement.operations.find((o) => o.poste === goulot.poste && o.operation === goulot.operation);
  if (!opCible) return [];

  // Les ordres qui passent sur ce poste AVANT l'opération en retard.
  const candidats = ordres.filter((o) => {
    if (o.nom === cible || o.situation === "en-cours" || !estOuvert(o)) return false;
    const p = base.get(o.nom);
    return Boolean(p?.operations.some((op) => op.poste === goulot.poste && !op.sousTraite && op.debut <= opCible.debut));
  });

  const essais: Suggestion[] = [];
  for (const c of candidats) {
    const nouveauDebut = ouvreAPartirDe(ajouterJours(opCible.fin, 1));
    const debuts = new Map(options.debuts ?? []);
    debuts.set(c.nom, nouveauDebut);
    const simule = ordonnancer(ordres, postes, { ...options, debuts });
    const p = simule.get(cible);
    if (!p) continue;
    const apres = retardDe(ordre, p, aujourdhui);
    const retardsApres = compterRetards(ordres, simule, aujourdhui);
    if (RANG[apres] <= RANG[avant] || retardsApres > retardsAvant) continue;
    const pc = simule.get(c.nom);
    const etatDeplace = pc ? retardDe(c, pc, aujourdhui) : "sans-date";
    // Le décalé ne doit pas passer en retard à son tour : un retard échangé
    // contre un autre n'est pas une solution.
    const avantDeplace = base.get(c.nom);
    if (etatDeplace === "en-retard" && avantDeplace && retardDe(c, avantDeplace, aujourdhui) !== "en-retard") continue;
    essais.push({
      ordre: c.nom,
      nouveauDebut,
      apres,
      retardsAvant,
      retardsApres,
      phrase: `Décaler ${c.nom} (${c.designation}) au ${jourFr(nouveauDebut)} : ${cible} ${apres === "a-l-heure" ? "repasse à l'heure" : apres === "a-risque" ? "n'est plus en retard (à risque)" : "gagne du temps"}, ${c.nom} ${etatDeplace === "en-retard" ? "était déjà en retard" : etatDeplace === "a-risque" ? "reste dans les temps, de justesse" : "reste à l'heure"}.`,
    });
  }
  return essais
    .sort((a, b) => a.retardsApres - b.retardsApres || RANG[b.apres] - RANG[a.apres] || a.nouveauDebut.localeCompare(b.nouveauDebut))
    .slice(0, combien);
}

/** Ce qui change entre deux placements : pour dire l'effet d'un déplacement AVANT de l'écrire. */
export function differences(
  ordres: readonly OrdrePlanifie[],
  avant: ReadonlyMap<string, PlacementFini>,
  apres: ReadonlyMap<string, PlacementFini>,
  aujourdhui: string,
): { ordre: string; de: Retard; vers: Retard; finAvant: string; finApres: string }[] {
  const changes: { ordre: string; de: Retard; vers: Retard; finAvant: string; finApres: string }[] = [];
  for (const o of ordres) {
    const a = avant.get(o.nom);
    const b = apres.get(o.nom);
    if (!a || !b) continue;
    const de = retardDe(o, a, aujourdhui);
    const vers = retardDe(o, b, aujourdhui);
    if (de !== vers || a.fin !== b.fin) changes.push({ ordre: o.nom, de, vers, finAvant: a.fin, finApres: b.fin });
  }
  return changes;
}
