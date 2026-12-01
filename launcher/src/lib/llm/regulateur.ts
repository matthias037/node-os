import "server-only";

import {
  candidats,
  modeleParId,
  MODELES,
  type ModeleIA,
  type NiveauIA,
} from "@/config/modeles-ia";

const MODELES_TRIES = [...MODELES].sort(
  (a, b) =>
    ["fort", "moyen", "faible"].indexOf(a.niveau) -
      ["fort", "moyen", "faible"].indexOf(b.niveau) || a.rang - b.rang,
);

/**
 * Le régulateur : quel modèle appeler, maintenant.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * DEUX MÉCANISMES, ET ILS NE FONT PAS LA MÊME CHOSE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * 1. ÉVITER LA SATURATION AVANT QU'ELLE ARRIVE. On compte ce qu'on envoie, et on
 *    écarte un modèle dont la cadence ou le débit sont déjà atteints. Un 429 est
 *    une seconde perdue et une réponse retardée : mieux vaut ne pas le
 *    provoquer.
 *
 * 2. RÉAGIR À CE QU'ON N'AVAIT PAS PRÉVU. Un refus met le modèle DE CÔTÉ, pour
 *    une durée qui dépend du motif. C'est ce qui rattrape tout ce que le
 *    comptage ne peut pas savoir : les autres appelants du même compte, une
 *    limite changée sans préavis, un abonnement modifié.
 *
 * ⚠️  LE COMPTAGE EST LOCAL AU PROCESSUS, ET C'EST UNE LIMITE ASSUMÉE. La quota
 *     du fournisseur est celle du COMPTE : la plateforme d'agents Python
 *     consomme la même, et deux conteneurs de launcher ne se verraient pas l'un
 *     l'autre. Le comptage local est donc une estimation basse, jamais une
 *     garantie — et c'est précisément pourquoi le second mécanisme existe.
 *     Le remplacer par un compteur en base coûterait un aller-retour SQL par
 *     appel de modèle, pour un gain que la pénalité réactive obtient déjà.
 */

interface Ardoise {
  /** Horodatage des dernières requêtes, pour la cadence. */
  requetes: number[];
  /** Jetons envoyés, par requête, pour le débit à la minute. */
  jetons: Array<{ le: number; combien: number }>;
  /** Tant que ce moment n'est pas passé, le modèle est écarté. */
  ecarteJusqua: number;
  /** Le dernier motif d'écartement, pour la journalisation. */
  motif: string | null;
}

const ARDOISES = new Map<string, Ardoise>();

// ═══════════════════════════════════════════════════════════════════════════
// Les limites RÉELLES, apprises du fournisseur
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Ce que le fournisseur dit lui-même de la limite d'un modèle, dans les
 * en-têtes de chaque réponse.
 *
 * ── Pourquoi ne pas se contenter du catalogue ──────────────────────────────
 *
 * Les limites du catalogue sont recopiées à la main depuis le tableau de bord,
 * et elles changent avec la formule du compte. Le jour où elle est relevée, un
 * modèle inscrit à 20 000 jetons par minute en accepte dix fois plus — et le
 * régulateur continuerait de l'éviter, sans que rien ne le signale. Les
 * en-têtes `x-ratelimit-limit-*` donnent la vérité à chaque appel : elle
 * remplace le chiffre du catalogue dès la première réponse.
 */
const APPRISES = new Map<string, { jetonsParMinute?: number; requetesParSeconde?: number }>();

export function apprendreLimites(id: string, entetes: { requetesParMinute?: number; jetonsParMinute?: number }): void {
  const connue = APPRISES.get(id) ?? {};
  if (entetes.jetonsParMinute && entetes.jetonsParMinute > 0) connue.jetonsParMinute = entetes.jetonsParMinute;
  if (entetes.requetesParMinute && entetes.requetesParMinute > 0) connue.requetesParSeconde = entetes.requetesParMinute / 60;
  APPRISES.set(id, connue);
}

/** Le modèle, avec les limites que le fournisseur a annoncées quand on les connaît. */
function limitesDe(m: ModeleIA): { jetonsParMinute: number; requetesParSeconde: number } {
  const a = APPRISES.get(m.id);
  return {
    jetonsParMinute: a?.jetonsParMinute ?? m.jetonsParMinute,
    requetesParSeconde: a?.requetesParSeconde ?? m.requetesParSeconde,
  };
}

function ardoise(id: string): Ardoise {
  let a = ARDOISES.get(id);
  if (!a) {
    a = { requetes: [], jetons: [], ecarteJusqua: 0, motif: null };
    ARDOISES.set(id, a);
  }
  // On oublie ce qui est hors fenêtre à chaque lecture : sans cela, un processus
  // qui tourne des semaines garderait un tableau qui grandit sans fin.
  const maintenant = Date.now();
  a.requetes = a.requetes.filter((t) => maintenant - t < 60_000);
  a.jetons = a.jetons.filter((j) => maintenant - j.le < 60_000);
  return a;
}

/**
 * Durée d'écartement, selon ce que le fournisseur a répondu.
 *
 * ⚠️  UN 403 N'EST PAS UN 429, et les confondre est ce qui a laissé la panne
 *     invisible pendant des semaines. Un 429 dit « pas maintenant » : quelques
 *     secondes suffisent. Un 403 « tier_not_allowed » dit « jamais, avec cet
 *     abonnement » : le réessayer toutes les dix secondes ajoute une latence
 *     inutile à chaque appel, pour un refus certain.
 *
 *     Une heure, et non « pour toujours » : le jour où l'abonnement est relevé,
 *     le modèle revient de lui-même. C'est ce qui permet de laisser
 *     `mistral-large` en tête du catalogue sans qu'il coûte quoi que ce soit.
 */
export function dureeEcartementMs(statut: number, quotaNul = false): number {
  // ⚠️  Un 429 dont la limite annoncée est ZÉRO n'est pas « pas maintenant » :
  //     c'est « jamais, avec cette formule » — le même refus qu'un 403, sous un
  //     autre code (relevé le 02/10/2026 sur Mistral Medium). Le réessayer toutes
  //     les vingt secondes ajouterait un aller-retour à chaque appel, pour rien.
  if (statut === 403 || statut === 404 || quotaNul) return 60 * 60_000;
  if (statut === 429) return 20_000;
  // 500, 502, 503 : une panne passagère chez le fournisseur.
  return 30_000;
}

/** Jetons envoyés, estimés. Quatre caractères par jeton est la règle usuelle. */
export function estimerJetons(texte: string): number {
  return Math.ceil(texte.length / 4);
}

/**
 * Ce modèle peut-il servir maintenant ?
 *
 * ⚠️  LA CADENCE SE MESURE EN INTERVALLE, PAS EN COMPTE PAR SECONDE.
 *     `ministral-14b` est limité à 0,50 requête par seconde : compter « moins de
 *     0,5 requête dans la dernière seconde » est toujours faux, et le modèle
 *     serait écarté en permanence — un modèle parfaitement sain, jamais appelé,
 *     sans que rien ne l'explique. La bonne lecture est « au moins deux secondes
 *     depuis la dernière ».
 */
function disponible(m: ModeleIA, jetonsPrevus: number): boolean {
  const a = ardoise(m.id);
  const maintenant = Date.now();

  if (maintenant < a.ecarteJusqua) return false;

  const limites = limitesDe(m);
  const intervalleMin = Math.ceil(1000 / limites.requetesParSeconde);
  const derniere = a.requetes[a.requetes.length - 1] ?? 0;
  if (maintenant - derniere < intervalleMin) return false;

  const consommes = a.jetons.reduce((s, j) => s + j.combien, 0);
  if (consommes + jetonsPrevus > limites.jetonsParMinute) return false;

  return true;
}

export interface ChoixModele {
  /** Les modèles à essayer, dans l'ordre. Jamais vide. */
  ordre: string[];
  /** Vrai si le premier candidat n'était pas le préféré du niveau. */
  degrade: boolean;
}

/**
 * Le plan d'appel : par quel modèle commencer, et par quoi enchaîner en cas de
 * refus.
 *
 * ⚠️  REND TOUJOURS AU MOINS UN MODÈLE, même quand tout est saturé. Rendre une
 *     liste vide obligerait chaque appelant à traiter un cas « aucun modèle
 *     disponible » — et le premier qui l'oublierait planterait. Un appel qui
 *     rend 429 est un moindre mal comparé à une page qui tombe : l'appelant sait
 *     déjà rembourser et le dire.
 */
export function choisirModele(
  niveau: NiveauIA,
  options: { besoinOutils?: boolean; jetonsPrevus?: number; modelePrefere?: string } = {},
): ChoixModele {
  const jetonsPrevus = options.jetonsPrevus ?? 1_000;
  let liste = candidats(niveau, options.besoinOutils);

  // Un modèle nommé explicitement passe en tête — sans jamais devenir le seul :
  // c'est une préférence, pas une contrainte, sinon la bascule n'existe plus.
  if (options.modelePrefere) {
    const prefere = modeleParId(options.modelePrefere);
    if (prefere && (!options.besoinOutils || prefere.outils)) {
      liste = [prefere, ...liste.filter((m) => m.id !== prefere.id)];
    }
  }

  const libres = liste.filter((m) => disponible(m, jetonsPrevus));
  const ordre = (libres.length > 0 ? libres : liste).map((m) => m.id);

  return {
    ordre: [...new Set(ordre)],
    degrade: ordre[0] !== liste[0]?.id,
  };
}

/**
 * Combien de temps avant que le MEILLEUR modèle disponible du niveau accepte un
 * appel, quand seule sa cadence le retient.
 *
 * ── Pourquoi attendre plutôt que basculer, ici seulement ───────────────────
 *
 * Le régulateur bascule au lieu d'attendre, et c'est le bon choix pour une
 * question isolée : mieux vaut une réponse d'un modèle plus modeste qu'une
 * seconde de délai. Une boucle d'outils, elle, enchaîne des appels à quelques
 * centaines de millisecondes d'intervalle : dès qu'un outil répond vite, le
 * tour suivant tombait sur le modèle du dessous — celui qui enchaîne le moins
 * bien — AU MILIEU d'un travail. Deux secondes d'attente ne se voient pas dans
 * une tâche en plusieurs étapes ; un modèle qui change en route, si.
 *
 * Rend 0 quand rien ne sert d'attendre : le modèle répond déjà, ou il est
 * écarté pour un autre motif que sa cadence.
 */
export function delaiAvantLeMeilleur(niveau: NiveauIA, besoinOutils = false): number {
  const maintenant = Date.now();
  for (const m of candidats(niveau, besoinOutils)) {
    const a = ardoise(m.id);
    // Écarté — refusé, saturé, en panne : on regarde le suivant.
    if (maintenant < a.ecarteJusqua) continue;
    const intervalleMin = Math.ceil(1000 / limitesDe(m).requetesParSeconde);
    const derniere = a.requetes[a.requetes.length - 1] ?? 0;
    return Math.max(0, intervalleMin - (maintenant - derniere));
  }
  return 0;
}

/** À appeler juste avant l'envoi. */
export function noterDepart(id: string, jetonsPrevus: number): void {
  const a = ardoise(id);
  a.requetes.push(Date.now());
  a.jetons.push({ le: Date.now(), combien: jetonsPrevus });
}

/**
 * À appeler après la réponse, avec le compte réel du fournisseur.
 *
 * Remplace l'estimation par la mesure : sans cela, une longue conversation
 * consommerait bien plus que ce que l'ardoise croit, et le modèle saturerait
 * malgré le régulateur.
 */
export function noterUsageReel(id: string, jetons: number): void {
  const a = ardoise(id);
  const derniere = a.jetons[a.jetons.length - 1];
  if (derniere) derniere.combien = jetons;
}

/** À appeler sur un refus. */
export function ecarter(id: string, statut: number, motif?: string, quotaNul = false): void {
  const a = ardoise(id);
  const duree = dureeEcartementMs(statut, quotaNul);
  a.ecarteJusqua = Date.now() + duree;
  a.motif = motif ?? `HTTP ${statut}`;
  console.warn(
    `[ia] « ${id} » écarté ${Math.round(duree / 1000)} s — ${a.motif}. ` +
      "Les appels basculent sur le modèle suivant.",
  );
}

/** L'état du régulateur, pour l'écran d'exploitation. */
export function etatDesModeles(): Array<{
  id: string;
  /**
   * Les niveaux que ce modèle sert. Il y en a souvent DEUX — `ministral-14b`
   * est le repli du niveau fort et la tête du niveau moyen — et n'en afficher
   * qu'un donnerait une carte fausse du catalogue.
   */
  niveaux: NiveauIA[];
  ecarte: boolean;
  motif: string | null;
  secondesRestantes: number;
  requetesDerniereMinute: number;
  jetonsDerniereMinute: number;
}> {
  const maintenant = Date.now();
  const vus = new Set<string>();
  const lignes = [];

  for (const m of [...MODELES_TRIES]) {
    if (vus.has(m.id)) continue;
    vus.add(m.id);
    const a = ardoise(m.id);
    lignes.push({
      id: m.id,
      niveaux: MODELES.filter((x) => x.id === m.id).map((x) => x.niveau),
      ecarte: maintenant < a.ecarteJusqua,
      motif: a.motif,
      secondesRestantes: Math.max(0, Math.ceil((a.ecarteJusqua - maintenant) / 1000)),
      requetesDerniereMinute: a.requetes.length,
      jetonsDerniereMinute: a.jetons.reduce((s, j) => s + j.combien, 0),
    });
  }
  return lignes;
}
