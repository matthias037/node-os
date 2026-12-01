/**
 * Ce que le NAVIGATEUR sait de la visite en cours, pour la mesure d'audience.
 *
 * Deux choses seulement, et aucune ne désigne quelqu'un :
 *
 *   • d'où la visite est arrivée (le site d'origine, ou l'étiquette d'un de nos
 *     liens), gardé le temps de l'ONGLET pour qu'une inscription entamée trois
 *     pages plus loin sache encore quel canal l'a amenée ;
 *   • si ce navigateur est le NÔTRE — auquel cas il ne compte nulle part.
 *
 * ⚠️  Module lu par des composants client : rien ici ne touche au serveur, et
 *     chaque accès au stockage est gardé — un navigateur en navigation privée
 *     stricte le refuse, et la mesure ne doit jamais faire échouer une page.
 */

/** Le temps de l'onglet (`sessionStorage`) : la provenance de l'arrivée. */
export const CLE_PROVENANCE = "nodeos_source";
/** Durable (`localStorage`) : « ce navigateur est celui de l'éditeur, ne le comptez pas ». */
export const CLE_INTERNE = "nodeos_interne";

export interface Provenance {
  /** Le NOM D'HÔTE du site d'où l'on arrive — jamais sa page. Vide si aucun. */
  referent: string;
  /** L'étiquette du lien suivi (`?s=…` ou `?utm_source=…`). Vide si aucune. */
  campagne: string;
}

/** Le nom d'hôte d'une adresse, ou vide : c'est tout ce qui en sort d'ici. */
export function hoteDe(adresse: string | null | undefined): string {
  if (!adresse) return "";
  try {
    return new URL(adresse).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** L'étiquette portée par l'adresse de la page : `s` d'abord (la nôtre), `utm_source` ensuite. */
export function campagneDe(recherche: string): string {
  const p = new URLSearchParams(recherche);
  return (p.get("s") ?? p.get("utm_source") ?? "").trim().slice(0, 40);
}

/**
 * La provenance de l'onglet : relue si elle est déjà connue, sinon établie
 * MAINTENANT — et c'est pourquoi le premier écran de la visite doit l'appeler.
 * Trois pages plus loin, le « site d'origine » serait notre propre page.
 */
export function provenanceDeLOnglet(): Provenance | null {
  if (typeof window === "undefined") return null;
  try {
    const gardee = window.sessionStorage.getItem(CLE_PROVENANCE);
    if (gardee) {
      const lue = JSON.parse(gardee) as Partial<Provenance>;
      return { referent: String(lue.referent ?? ""), campagne: String(lue.campagne ?? "") };
    }
    const neuve: Provenance = {
      referent: hoteDe(document.referrer),
      campagne: campagneDe(window.location.search),
    };
    window.sessionStorage.setItem(CLE_PROVENANCE, JSON.stringify(neuve));
    return neuve;
  } catch {
    return null;
  }
}

/**
 * Ce navigateur est-il marqué « interne » ?
 *
 * Il l'est dès qu'il a ouvert l'espace d'exploitation (qui vit sur la même
 * adresse que le site public), ou une page avec `?interne=1`. `?interne=0` le
 * démarque. Tant qu'il l'est, ni ses visites, ni ses inscriptions d'essai, ni
 * les refus qu'il provoque ne sont comptés.
 */
export function estInterne(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const voulu = new URLSearchParams(window.location.search).get("interne");
    if (voulu === "1") window.localStorage.setItem(CLE_INTERNE, "1");
    if (voulu === "0") window.localStorage.removeItem(CLE_INTERNE);
    return window.localStorage.getItem(CLE_INTERNE) === "1";
  } catch {
    return false;
  }
}

/** Marque ce navigateur comme le nôtre. Appelé par l'espace d'exploitation. */
export function marquerInterne(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLE_INTERNE, "1");
  } catch {
    // Stockage refusé : ce navigateur sera compté, et ce n'est pas grave.
  }
}

/** Un navigateur piloté par un programme (essais automatiques) : il n'est pas une visite. */
export function estPilote(): boolean {
  return typeof navigator !== "undefined" && navigator.webdriver === true;
}
