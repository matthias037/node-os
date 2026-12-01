import "server-only";

import type { ServerSession } from "@/lib/auth/session";
import type { ContexteAtelier } from "@/lib/atelier/boucle";
import { cadreDeConversation } from "@/lib/atelier/depot";
import { aDesDossiersOuverts } from "@/lib/dossiers/etat";
import { MOYENS_REELS as DOCUMENTS, documentsOuverts } from "@/lib/documents-entreprise/service";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { basesDuForfait, estOrigine, type Origine } from "@/lib/atelier/logiciels";
import { ecranDepuisChemin } from "@/lib/atelier/ecran";
import type { NiveauIA } from "@/config/modeles-ia";

/**
 * Le contexte d'un travail, composé depuis la SESSION et la conversation.
 *
 * ── Pourquoi une seule fonction ────────────────────────────────────────────
 *
 * Deux routes lancent la boucle — poser une consigne, répondre à une demande
 * d'accord. Elles composaient chacune leur contexte, et la seconde aurait
 * repris le travail au niveau et sur l'écran par défaut au lieu de ceux de la
 * consigne : une demande faite en « Expert » depuis une fiche se serait
 * poursuivie en « Standard », sans la fiche.
 *
 * ⚠️  RIEN ne vient du navigateur ici. L'origine, le niveau et l'écran sont
 *     relus dans la conversation, où la route de consigne les a posés après les
 *     avoir contrôlés.
 */
export async function contexteDeTravail(
  session: ServerSession,
  conversationId: string,
): Promise<{ ctx: ContexteAtelier; origine: Origine } | null> {
  const cadre = await cadreDeConversation(session.tenantId, conversationId);
  if (!cadre) return null;

  const origine: Origine = estOrigine(cadre.origine) ? cadre.origine : "atelier";
  const contexte = (cadre.contexte ?? {}) as { chemin?: unknown };

  return {
    origine,
    ctx: {
      tenantId: session.tenantId,
      tenantNom: session.tenantName,
      userId: session.userId,
      email: session.frappeUser,
      nomComplet: session.fullName,
      role: session.role,
      conversationId,
      origine,
      niveau: (cadre.niveau ?? undefined) as NiveauIA | undefined,
      ecran: ecranDepuisChemin(contexte.chemin),
      basesAutorisees: basesDuForfait(session.plan),
      // Relu à CHAQUE travail : refermer ses dossiers retire les outils dès la
      // consigne suivante — et les outils, eux, le revérifient en s'exécutant.
      //
      // Les Documents d'entreprise : à l'espace, pas à la personne — le forfait
      // et l'ouverture (`DOCUMENTS_ENTREPRISE_ESPACES`). L'outil les revérifie.
      capacites: [
        ...((await aDesDossiersOuverts(session)) ? ["dossiers"] : []),
        ...(documentsOuverts(session, DOCUMENTS) ? ["documents"] : []),
      ],
      dirigeant: session.isManager,
      ecransRetires: await ecransRetiresPour(session),
    },
  };
}
