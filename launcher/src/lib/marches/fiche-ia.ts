import "server-only";

import { callLlm, PiiLeakBlockedError } from "@/lib/llm/egress";
import type { Annonce } from "@/lib/marches/annonce";
import { sansLeContact } from "@/lib/marches/contact";
import { lireDossier } from "@/lib/marches/dossier";
import {
  CONSIGNE_DE_LA_FICHE,
  CONSIGNE_DE_LA_PERTINENCE,
  MARCHES_PAR_JUGEMENT,
  demandeDeLaFiche,
  demandeDePertinence,
  faitsDuDossier,
  fonderLaFiche,
  lireFiche,
  lirePertinences,
  type MarcheAJuger,
  type MetierDeLEntreprise,
} from "@/lib/marches/fiche";
import type { FicheDeMarche, Pertinence } from "@/lib/marches/fiche-type";
import { extraireJson } from "@/lib/marches/resume";
import { PiiShield } from "@/lib/privacy/pii";

/**
 * Les deux appels au modèle de l'assistant des marchés : écrire la fiche d'un
 * avis, et juger des fiches d'après le métier d'une entreprise.
 *
 * Le même niveau de modèle que le résumé (« moyen »), la même sortie (masquée,
 * comptée, imputée). Aucun crédit n'est débité : ces écritures sont faites
 * d'avance, sans qu'une personne ait cliqué — leur coût est le nôtre, imputé à
 * l'entreprise pour laquelle on écrit, visible dans la marge.
 *
 * ⚠️  La réponse n'est PAS démasquée. Le bouclier a remplacé adresses et
 *     téléphones par des jetons avant l'envoi ; les rétablir remettrait dans une
 *     fiche GARDÉE ce qu'on venait d'en ôter. Un jeton revenu fait refuser la
 *     réponse (`porteUnePersonne`).
 */

const NIVEAU = "moyen" as const;
// Une demande courte, une réponse de trois phrases : mesuré, deux à huit secondes. Au-delà de quarante, le modèle
// est saturé — la prochaine passe réessaiera.
const DELAI_MS = 40_000;
// Le délai ci-dessus borne l'attente de la réponse, pas la lecture de son corps, et il repart pour chaque modèle de
// repli. Une passe tient un verrou (une à la fois) : sans cette garde, un appel qui ne finirait pas laisserait toutes
// les passes suivantes « occupées », sans alerte, jusqu'au redémarrage.
const GARDE_MS = DELAI_MS + 20_000;

/**
 * `transitoire` dit à la passe quoi faire d'un échec :
 *
 *   • vrai — c'est PASSAGER (modèle saturé, injoignable, clé refusée, délai) :
 *     rien n'est gardé, et la demande repartira telle quelle ;
 *   • faux — c'est la réponse, ou la demande elle-même, qui est REFUSÉE
 *     (illisible, une personne, un chiffre inventé) : cela se reproduirait à
 *     l'identique, donc cela compte un essai, et il n'y en a que deux.
 */
export class FicheImpossible extends Error {
  readonly transitoire: boolean;

  constructor(message: string, transitoire: boolean) {
    super(message);
    this.name = "FicheImpossible";
    this.transitoire = transitoire;
  }
}

/** Rend ce que rend `promesse`, ou échoue — en passager — si elle n'a pas fini au bout de `ms`. */
export function avecGarde<T>(promesse: Promise<T>, ms: number): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const garde = new Promise<never>((_, rejeter) => {
    minuterie = setTimeout(() => rejeter(new FicheImpossible("l'assistant n'a pas fini de répondre", true)), ms);
  });
  return Promise.race([promesse, garde]).finally(() => clearTimeout(minuterie));
}

async function demander(params: { consigne: string; demande: string; feature: string; tenantId: string }): Promise<unknown> {
  let rendu: string;
  try {
    const resultat = await avecGarde(
      callLlm({
        niveau: NIVEAU,
        messages: [
          { role: "system", content: params.consigne },
          { role: "user", content: params.demande },
        ],
        temperature: 0,
        json: true,
        timeoutMs: DELAI_MS,
        shield: new PiiShield(),
        feature: params.feature,
        tenantId: params.tenantId,
        // Personne n'a cliqué : c'est une tâche de fond.
        userId: null,
      }),
      GARDE_MS,
    );
    rendu = resultat.maskedContent;
  } catch (err) {
    if (err instanceof FicheImpossible) throw err;
    // Le bouclier a trouvé, dans CETTE demande, une donnée qu'il n'a pas su masquer : elle n'est pas partie, et ne
    // partirait pas davantage demain.
    if (err instanceof PiiLeakBlockedError) throw new FicheImpossible("une donnée personnelle n'a pas pu être protégée avant l'envoi", false);
    // Tout le reste vient du réseau ou du fournisseur — saturé, injoignable, clé refusée, corps illisible. Une panne
    // de leur côté ne doit pas coûter un essai à chaque marché du parc.
    throw new FicheImpossible("l'assistant n'a pas répondu", true);
  }
  return extraireJson(rendu);
}

/**
 * La fiche d'un avis : les mots du modèle, relus et confrontés à ce qui lui a
 * été envoyé ; les chiffres, lus par le code.
 */
export async function ecrireLaFiche(params: { annonce: Annonce; corps: unknown; tenantId: string }): Promise<FicheDeMarche> {
  const dossier = lireDossier(params.corps);
  // Le contact que l'avis désigne n'a rien à faire chez le modèle — y compris quand l'acheteur redit son nom dans une phrase libre.
  const demande = sansLeContact(demandeDeLaFiche(params.annonce, dossier), dossier.contact);
  const lue = lireFiche(await demander({ consigne: CONSIGNE_DE_LA_FICHE, demande, feature: "marches-fiche", tenantId: params.tenantId }));
  if (!lue) throw new FicheImpossible("la réponse n'était pas une fiche lisible", false);
  const fondee = fonderLaFiche(lue, demande);
  if (!fondee) throw new FicheImpossible("la réponse portait un chiffre que l'avis n'écrit pas", false);
  return { ...fondee, faits: faitsDuDossier(dossier) };
}

/**
 * Ces marchés sont-ils le métier de cette entreprise ? Un avis par marché, dans
 * l'ordre reçu ; `null` pour ceux que le modèle n'a pas jugés.
 *
 * ⚠️  Huit au plus par demande (`MARCHES_PAR_JUGEMENT`) : à l'appelant de
 *     découper. Au-delà, rien n'est demandé pour le surplus.
 */
export async function jugerLesMarches(params: { metier: MetierDeLEntreprise; marches: readonly MarcheAJuger[]; tenantId: string }): Promise<(Pertinence | null)[]> {
  const marches = params.marches.slice(0, MARCHES_PAR_JUGEMENT);
  if (marches.length === 0) return params.marches.map(() => null);
  const rendus = lirePertinences(await demander({ consigne: CONSIGNE_DE_LA_PERTINENCE, demande: demandeDePertinence(params.metier, marches), feature: "marches-pertinence", tenantId: params.tenantId }), marches.length);
  return params.marches.map((_, i) => rendus[i] ?? null);
}
