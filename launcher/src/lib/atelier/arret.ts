import "server-only";

/**
 * Arrêter un travail d'agent en cours — le bouton « Arrêter » du fil (sa
 * demande du 19/10/2026).
 *
 * ── Pourquoi un registre, et pas seulement « couper la connexion » ─────────
 *
 * Fermer le flux côté navigateur prévient bien le serveur (`flux.ts`), mais la
 * boucle ne l'apprenait qu'à son PROCHAIN événement : la réponse d'un tour est
 * lue en entier sans rien émettre, et un tour dure parfois une minute. Le
 * bouton semblait ne rien faire, puis le travail s'arrêtait — ou pas.
 *
 * Chaque travail lancé par un flux s'inscrit ici avec un `AbortController`.
 * Le bouton appelle `arreterTravail`, la boucle lit le signal entre deux tours,
 * pendant l'appel au modèle et avant chaque geste — et s'arrête aussitôt.
 *
 * ⚠️  En mémoire, dans le processus qui fait tourner le travail. Le launcher en
 *     a un seul ; si une demande d'arrêt arrivait ailleurs, `arreterTravail`
 *     rendrait faux et le navigateur couperait sa connexion à la place.
 *
 * ⚠️  Sur `globalThis` : Next compile chaque route à part, et un `Map` de
 *     module pourrait exister en deux exemplaires — celui de la route qui lance
 *     le travail et celui de la route qui l'arrête.
 */

/**
 * Pourquoi le travail s'arrête.
 *
 *   • `personne` — elle a cliqué « Arrêter » : la boucle le dit dans le fil ;
 *   • `parti` — l'onglet s'est fermé : personne ne lit plus, la boucle se tait.
 */
export type RaisonDArret = "personne" | "parti";

interface Travail {
  tenantId: string;
  controleur: AbortController;
}

const CLE = Symbol.for("node-os.atelier.travaux-en-cours");
const espace = globalThis as typeof globalThis & { [CLE]?: Map<string, Set<Travail>> };
const travaux: Map<string, Set<Travail>> = (espace[CLE] ??= new Map());

export interface TravailEnCours {
  signal: AbortSignal;
  /** Arrête ce travail-ci. Sans effet s'il l'est déjà. */
  couper(raison: RaisonDArret): void;
  /** Le retire du registre : à appeler quand le flux se referme. */
  liberer(): void;
}

export function ouvrirTravail(tenantId: string, conversationId: string): TravailEnCours {
  const travail: Travail = { tenantId, controleur: new AbortController() };
  const ensemble = travaux.get(conversationId) ?? new Set<Travail>();
  ensemble.add(travail);
  travaux.set(conversationId, ensemble);
  return {
    signal: travail.controleur.signal,
    couper(raison) {
      if (!travail.controleur.signal.aborted) travail.controleur.abort(raison);
    },
    liberer() {
      const encore = travaux.get(conversationId);
      if (!encore) return;
      encore.delete(travail);
      if (encore.size === 0) travaux.delete(conversationId);
    },
  };
}

/**
 * Arrête les travaux en cours d'une conversation — deux onglets peuvent en
 * faire tourner deux. Rend vrai si au moins un l'a été.
 *
 * ⚠️  L'entreprise est vérifiée ICI aussi : la route s'est déjà assurée que la
 *     conversation est celle de la personne, mais un identifiant de
 *     conversation ne doit jamais suffire à couper le travail d'une autre.
 */
export function arreterTravail(tenantId: string, conversationId: string): boolean {
  let arrete = false;
  for (const travail of travaux.get(conversationId) ?? []) {
    if (travail.tenantId !== tenantId || travail.controleur.signal.aborted) continue;
    travail.controleur.abort("personne" satisfies RaisonDArret);
    arrete = true;
  }
  return arrete;
}

/** La raison de l'arrêt, ou `null` si le travail continue. PUR. */
export function raisonDeLArret(signal: AbortSignal | undefined): RaisonDArret | null {
  if (!signal?.aborted) return null;
  // Toute autre raison — un `abort()` sans motif — n'est pas un clic : se taire.
  return signal.reason === "personne" ? "personne" : "parti";
}
