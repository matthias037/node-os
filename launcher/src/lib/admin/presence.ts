/**
 * Qui est là en ce moment — dans NØDE OS, dans NØDE CAD, sur le site — et
 * combien de temps on passe dans NØDE OS.
 *
 * ⚠️  NØDE OS et NØDE CAD ne se mélangent jamais (demande de l'éditeur,
 *     29/10/2026) : ce ne sont ni les mêmes clients, ni la même mesure. NØDE OS
 *     bat chaque minute depuis le navigateur ; NØDE CAD, application de bureau,
 *     n'appelle le serveur que pour NØDE IA.
 *
 * Demande de l'éditeur (29/10/2026) : « le nombre d'heures que les gens ont
 * passé dessus, le nombre d'utilisateurs en direct ». Son choix : des TOTAUX,
 * sans nom — jamais « qui », jamais « à quelle heure ».
 *
 * ── Ce module est pur ───────────────────────────────────────────────────────
 *
 * Il tient un registre EN MÉMOIRE et dit, à chaque pouls d'onglet, s'il y a
 * quelque chose à écrire : une minute à créditer, une personne de plus ce
 * jour-là. L'écriture (`presence-serveur.ts`) ne reçoit que des totaux.
 *
 * ── Ce qui distingue les personnes ne quitte jamais la mémoire ─────────────
 *
 * L'empreinte d'un compte sert à ne compter personne deux fois (deux onglets,
 * deux appareils). Elle vit ici, deux minutes au plus pour l'« en ligne », et
 * jusqu'à minuit pour les personnes du jour — puis le registre est vidé. Rien
 * de tout cela n'est écrit en base, et tout disparaît au redémarrage.
 *
 * Conséquence assumée : après un redémarrage, les personnes déjà comptées ce
 * jour-là peuvent l'être de nouveau. L'écriture garde donc le MAXIMUM de la
 * journée (`GREATEST`), pas une somme — d'où « au moins N personnes » à l'écran.
 */

/** Au-delà, un onglet qui ne bat plus n'est plus « en ligne ». */
export const FENETRE_EN_LIGNE_MS = 2 * 60_000;

/** Rythme du pouls envoyé par un onglet visible (`components/telemetrie/pouls.tsx`). */
export const PAS_DU_POULS_MS = 60_000;

/**
 * Sans geste depuis ce délai, une minute ne compte plus comme « active ». Deux
 * minutes, et non une : lire un devis sans toucher la souris, c'est s'en servir.
 */
export const INACTIVITE_MS = 2 * 60_000;

/**
 * Sans geste depuis ce délai, l'onglet cesse de battre : une page oubliée
 * ouverte toute la nuit n'est pas une personne en ligne.
 */
export const SOMMEIL_MS = 5 * 60_000;

/** Une minute créditée au plus par personne et par minute, quel que soit le nombre d'onglets. */
const ECART_MINIMAL_MS = 55_000;

/** Ce que la fréquentation du site public garde en mémoire, en minutes. */
export const FENETRE_SITE_MIN = 60;
const PLAFOND_SITE = 20_000;

export interface PresenceEnLigne {
  entreprise: string;
  vu: number;
  dernierCredit: number;
}

export interface EtatPresence {
  enLigne: Map<string, PresenceEnLigne>;
  /** Le jour (UTC, comme `vues_ecrans`) auquel se rapportent les personnes ci-dessous. */
  jour: string;
  personnesDuJour: Map<string, Set<string>>;
  /** Horodates des pages du site public consultées, et des visites qui commencent. */
  pagesSite: number[];
  visitesSite: number[];
  /**
   * NØDE CAD : dernier appel au serveur de chaque compte (empreinte). L'application
   * de bureau ne parle au serveur que pour NØDE IA — dessiner sans l'IA ne se
   * voit pas d'ici.
   */
  cad: Map<string, number>;
}

export function nouvelEtat(): EtatPresence {
  return { enLigne: new Map(), jour: "", personnesDuJour: new Map(), pagesSite: [], visitesSite: [], cad: new Map() };
}

export interface Pouls {
  empreinte: string;
  entreprise: string;
  /** Un geste dans l'onglet depuis moins de `INACTIVITE_MS`. */
  actif: boolean;
  maintenant: number;
  jour: string;
}

export interface AEcrire {
  /** 1 quand une minute active est à ajouter au total de l'entreprise. */
  minutes: 0 | 1;
  /** Le nombre de personnes vues ce jour-là, quand il vient de grandir. */
  personnes: number | null;
}

function oublierLesAbsents(etat: EtatPresence, maintenant: number): void {
  for (const [cle, p] of etat.enLigne) {
    if (maintenant - p.vu > FENETRE_EN_LIGNE_MS) etat.enLigne.delete(cle);
  }
}

export function noterPouls(etat: EtatPresence, pouls: Pouls): AEcrire {
  if (etat.jour !== pouls.jour) {
    etat.jour = pouls.jour;
    etat.personnesDuJour = new Map();
  }
  oublierLesAbsents(etat, pouls.maintenant);

  const avant = etat.enLigne.get(pouls.empreinte);
  const present: PresenceEnLigne = {
    entreprise: pouls.entreprise,
    vu: pouls.maintenant,
    dernierCredit: avant?.dernierCredit ?? 0,
  };

  let minutes: 0 | 1 = 0;
  if (pouls.actif && pouls.maintenant - present.dernierCredit >= ECART_MINIMAL_MS) {
    minutes = 1;
    present.dernierCredit = pouls.maintenant;
  }
  etat.enLigne.set(pouls.empreinte, present);

  let personnes: number | null = null;
  if (pouls.actif) {
    const vues = etat.personnesDuJour.get(pouls.entreprise) ?? new Set<string>();
    if (!vues.has(pouls.empreinte)) {
      vues.add(pouls.empreinte);
      etat.personnesDuJour.set(pouls.entreprise, vues);
      personnes = vues.size;
    }
  }

  return { minutes, personnes };
}

function garderRecent(liste: number[], maintenant: number): number[] {
  const borne = maintenant - FENETRE_SITE_MIN * 60_000;
  const recent = liste.filter((t) => t >= borne);
  return recent.length > PLAFOND_SITE ? recent.slice(-PLAFOND_SITE) : recent;
}

/** Une page du site public vient d'être comptée — sans rien qui distingue le visiteur. */
export function noterPageSite(etat: EtatPresence, maintenant: number, nouvelleVisite: boolean): void {
  etat.pagesSite = garderRecent([...etat.pagesSite, maintenant], maintenant);
  if (nouvelleVisite) etat.visitesSite = garderRecent([...etat.visitesSite, maintenant], maintenant);
}

/** Fenêtre du « en ce moment » de NØDE CAD : ses appels sont espacés, une question à l'IA à la fois. */
export const FENETRE_CAD_MS = 5 * 60_000;

/** Un compte NØDE CAD vient d'appeler le serveur (NØDE IA, ou ses réglages). */
export function noterActiviteCad(etat: EtatPresence, empreinte: string, maintenant: number): void {
  for (const [cle, vu] of etat.cad) {
    if (maintenant - vu > FENETRE_CAD_MS) etat.cad.delete(cle);
  }
  etat.cad.set(empreinte, maintenant);
}

export interface EnDirect {
  /** Personnes avec un onglet de NØDE OS ouvert, visible et utilisé ces deux dernières minutes. */
  personnes: number;
  /** Entreprises auxquelles elles appartiennent. */
  entreprises: number;
  /** Pages du site public consultées ces cinq dernières minutes. */
  pagesSite5min: number;
  /** Visites du site public commencées dans l'heure. */
  visitesSite60min: number;
  /** Comptes NØDE CAD qui ont appelé le serveur ces cinq dernières minutes. */
  comptesCad5min: number;
  /** Depuis quand le registre tient (il repart de zéro à chaque redémarrage). */
  depuis: number;
}

export function lireEnDirect(etat: EtatPresence, maintenant: number, depuis: number): EnDirect {
  oublierLesAbsents(etat, maintenant);
  const entreprises = new Set([...etat.enLigne.values()].map((p) => p.entreprise));
  const cinqMinutes = maintenant - 5 * 60_000;
  const uneHeure = maintenant - 60 * 60_000;
  return {
    personnes: etat.enLigne.size,
    entreprises: entreprises.size,
    pagesSite5min: etat.pagesSite.filter((t) => t >= cinqMinutes).length,
    visitesSite60min: etat.visitesSite.filter((t) => t >= uneHeure).length,
    comptesCad5min: [...etat.cad.values()].filter((t) => maintenant - t <= FENETRE_CAD_MS).length,
    depuis,
  };
}

/** Ce qu'un onglet doit envoyer à cet instant, ou `null` s'il doit se taire. */
export function poulsDeLOnglet(params: {
  visible: boolean;
  derniereInteraction: number;
  maintenant: number;
}): { actif: boolean } | null {
  if (!params.visible) return null;
  const silence = params.maintenant - params.derniereInteraction;
  if (silence > SOMMEIL_MS) return null;
  return { actif: silence <= INACTIVITE_MS };
}

/** « 3 h 20 », « 45 min », « 0 min » : des minutes lues par un humain. */
export function dureeEnHeures(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const reste = m % 60;
  const heures = h.toLocaleString("fr-FR");
  return reste === 0 ? `${heures} h` : `${heures} h ${String(reste).padStart(2, "0")}`;
}
