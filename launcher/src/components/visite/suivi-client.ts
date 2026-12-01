/**
 * Ce que le serveur dit des visites guidées de la personne connectée.
 *
 * Demandé UNE fois par chargement de page, et partagé : la visite elle-même
 * (`visite-guidee.tsx`) et l'entrée « Visite guidée » du menu posent la même
 * question — deux appels pour une réponse seraient deux fois trop.
 *
 * `null` veut dire « ne propose rien » : la fonction est fermée à cet espace
 * (`VISITES_GUIDEES_ESPACES`), le serveur n'a pas su répondre, ou la personne
 * n'est pas connectée. Dans les trois cas le menu ne montre pas l'entrée — un
 * bouton qui ne ferait rien n'a pas à s'afficher.
 */

export interface SuiviRecu {
  /** Les visites déjà suivies ou passées. */
  vues: string[];
}

let enCours: Promise<SuiviRecu | null> | null = null;
/**
 * Le serveur a dit « fermé à cet espace » : la réponse ne changera pas avant le
 * prochain chargement de page. On ne la redemande plus — sans cela, chaque
 * écran ouvert par chaque client d'un espace fermé coûterait un appel de plus.
 */
let ferme = false;

export function suiviDesVisites(): Promise<SuiviRecu | null> {
  if (ferme) return Promise.resolve(null);
  if (enCours) return enCours;
  const demande: Promise<SuiviRecu | null> = fetch("/api/visites")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { vues?: unknown; incertain?: unknown; ferme?: unknown } | null) => {
      if (d?.ferme) {
        ferme = true;
        return null;
      }
      if (!d || d.incertain || !Array.isArray(d.vues)) return null;
      return { vues: d.vues.filter((v): v is string => typeof v === "string") };
    })
    .catch(() => null);
  enCours = demande;
  // Un « rien » par PANNE n'est pas gardé : une session ouverte entre-temps, ou
  // une base revenue, doivent pouvoir répondre à la prochaine demande.
  void demande.then((recu) => {
    if (recu === null && enCours === demande) enCours = null;
  });
  return demande;
}
