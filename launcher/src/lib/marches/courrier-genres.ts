/**
 * Les e-mails qu'une réponse à un marché public fait écrire — et que
 * l'assistant rédige, en BROUILLON.
 *
 * ── Pourquoi ces six-là ─────────────────────────────────────────────────────
 *
 * Ce sont ceux des étapes de la réponse (`etapes.ts`) : poser une question à
 * l'acheteur, demander la visite, chiffrer avec un fournisseur ou un
 * sous-traitant, répondre à plusieurs, demander les motifs d'un rejet, relancer.
 * Le propriétaire l'a demandé le 12/10/2026 : « générer des mails automatiques
 * avec IA ».
 *
 * ── Ce que « automatique » veut dire ici ────────────────────────────────────
 *
 * ⚠️  Le brouillon est écrit tout seul ; il ne PART jamais tout seul. Il
 *     s'ouvre dans la messagerie de la personne, qui le relit, le corrige et
 *     l'envoie — ou non. Un message à un acheteur public engage l'entreprise,
 *     et les questions sur une consultation se posent le plus souvent sur la
 *     plateforme de l'acheteur, pas par courrier.
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

export type GenreDeCourrier = "question" | "visite" | "devis" | "groupement" | "motifs" | "relance";

export interface Genre {
  cle: GenreDeCourrier;
  /** Ce que la tuile dit. */
  libelle: string;
  /** À qui le message s'adresse : à l'acheteur (son adresse est dans l'avis), ou à une autre entreprise (la personne la choisira). */
  destinataire: "acheteur" | "autre";
  /** Ce qu'on demande à la personne d'ajouter de sa main. */
  precision: { libelle: string; exemple: string; requise: boolean };
}

export const GENRES: readonly Genre[] = [
  { cle: "question", libelle: "Poser une question à l'acheteur", destinataire: "acheteur", precision: { libelle: "Votre question", exemple: "Le lot 2 comprend-il la dépose des anciennes menuiseries ?", requise: true } },
  { cle: "visite", libelle: "Demander la visite du site", destinataire: "acheteur", precision: { libelle: "Vos disponibilités (facultatif)", exemple: "Le mardi ou le jeudi matin", requise: false } },
  { cle: "devis", libelle: "Demander un prix à un fournisseur", destinataire: "autre", precision: { libelle: "Ce que vous lui demandez", exemple: "La fourniture de 24 fenêtres bois en double vitrage", requise: true } },
  { cle: "groupement", libelle: "Proposer de répondre à plusieurs", destinataire: "autre", precision: { libelle: "Ce que vous lui proposez", exemple: "Vous prenez la charpente, nous la menuiserie", requise: true } },
  { cle: "motifs", libelle: "Demander les motifs d'un rejet", destinataire: "acheteur", precision: { libelle: "Une précision (facultatif)", exemple: "Notre offre portait sur le lot 2", requise: false } },
  { cle: "relance", libelle: "Relancer l'acheteur", destinataire: "acheteur", precision: { libelle: "Ce que vous attendez", exemple: "Une réponse à notre question du 3 novembre sur le lot 2", requise: true } },
];

export const genreDe = (cle: unknown): Genre | null => GENRES.find((g) => g.cle === cle) ?? null;

/** Un brouillon = un échange court avec le modèle : le prix d'un message de l'assistant. */
export const CREDITS_COURRIER = 1;

/** Ce que la personne ajoute de sa main tient en quelques lignes : au-delà, ce n'est plus une précision, c'est le message. */
export const PRECISION_MAX = 600;

export interface Brouillon {
  objet: string;
  corps: string;
  /** Ce que le brouillon affirme et que ni l'avis ni la personne n'ont écrit : à relire avant d'envoyer. */
  aVerifier: string[];
}

/** L'adresse qui ouvre le brouillon dans la messagerie interne. Le corps voyage dans l'adresse : il y est borné (`app/mail/page.tsx`). */
export function adresseDuComposeur(brouillon: Pick<Brouillon, "objet" | "corps">, destinataire: string): string {
  const parametres = new URLSearchParams({ composer: "1", a: destinataire, objet: brouillon.objet, corps: brouillon.corps.slice(0, 4000) });
  return `/mail?${parametres.toString()}`;
}

/** La même chose pour qui n'a pas la messagerie : son logiciel de courrier s'ouvre. */
export function adresseMailto(brouillon: Pick<Brouillon, "objet" | "corps">, destinataire: string): string {
  // `mailto:` veut des %20, pas des « + » : `URLSearchParams` écrirait des « + » dans le message.
  return `mailto:${encodeURIComponent(destinataire)}?subject=${encodeURIComponent(brouillon.objet)}&body=${encodeURIComponent(brouillon.corps.slice(0, 1800))}`;
}
