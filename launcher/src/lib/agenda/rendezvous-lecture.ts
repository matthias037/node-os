import "server-only";

import {
  LectureImpossible,
  fenetreDesRendezVous,
  lireLesRendezVous,
  type MoyensDeLecture,
  type VosRendezVous,
} from "@/lib/agenda/rendezvous";
import { lecturesDemandees, noterLecture } from "@/lib/agenda/rendezvous-depot";
import { fournisseursDeRendezVous, lecturePermise } from "@/lib/agenda/rendezvous-ouverture";
import { LiaisonInutilisable, jetonValide } from "@/lib/comptes-relies/depot";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { clientGoogle } from "@/lib/google-agenda/api";
import { clientGraph } from "@/lib/microsoft365/graph";

/**
 * Les rendez-vous de la personne, lus MAINTENANT dans ses agendas.
 *
 * C'est ici que la demande rencontre le réseau : le jeton vient de la garde des
 * comptes reliés (renouvelé sous verrou s'il le faut), l'appel part chez Google
 * ou chez Microsoft, et rien d'autre — voir `lib/agenda/rendezvous.ts` pour ce
 * qui est demandé, relu et rendu.
 *
 * ── Trois conditions, relues à CHAQUE lecture ───────────────────────────────
 *
 *   1. la lecture est ouverte à l'espace, chez ce fournisseur ;
 *   2. la personne l'a DEMANDÉE (`rendezvous_lectures`) ;
 *   3. son compte relié porte de quoi lire.
 *
 * Aucune n'est mise en cache : refermer la fonction à un espace, ou cesser la
 * lecture, vaut à la requête suivante.
 *
 * ⚠️  Aucun rendez-vous n'est écrit ici — ni en base, ni dans un journal. La
 *     seule trace gardée est celle de `noterLecture` : une date, un nombre, un
 *     mot.
 */

/** Les agendas à lire pour cette personne : ouverts à son espace ET demandés par elle. */
export async function agendasALire(session: { tenantId: string; userId: string }): Promise<Fournisseur[]> {
  const ouverts = await fournisseursDeRendezVous(session.tenantId);
  // Fermée à l'espace : la base n'est même pas interrogée.
  if (ouverts.length === 0) return [];
  const demandes = await lecturesDemandees(session.tenantId, session.userId);
  return ouverts.filter((f) => demandes.includes(f));
}

/** L'appel à l'agenda du fournisseur — le seul endroit d'où un jeton part sur le réseau. */
const lireChezLeFournisseur: MoyensDeLecture["lire"] = (fournisseur, jeton, chemin) =>
  fournisseur === "google" ? clientGoogle(jeton).appeler("GET", chemin) : clientGraph(jeton).appeler("GET", chemin);

/**
 * Les moyens de la lecture en service : le jeton vient de la garde des comptes
 * reliés, et l'autorisation est relue dans ce qu'il porte.
 *
 * @param lire injecté dans les essais (`scripts/essai-rendezvous.mts`), qui jouent ainsi le VRAI jeton et la vraie base contre un faux agenda.
 */
export function moyensDeLecture(
  session: { tenantId: string; userId: string },
  maintenant: Date,
  lire: MoyensDeLecture["lire"] = lireChezLeFournisseur,
): MoyensDeLecture {
  return {
    jeton: async (fournisseur, forcer) => {
      try {
        const { jeton, portees } = await jetonValide(session.tenantId, session.userId, fournisseur, maintenant, { forcer });
        return { jeton, portees };
      } catch (err) {
        // La garde des comptes parle de liaisons ; la lecture, de ce que la
        // personne doit faire. Les autres refus (notre application, une panne)
        // remontent tels quels : `refusDe` sait les ranger.
        if (err instanceof LiaisonInutilisable) throw new LectureImpossible(err.nature === "absente" ? "absente" : "a_relier");
        throw err;
      }
    },
    permise: lecturePermise,
    lire,
  };
}

/**
 * Lit, et note l'issue de chaque agenda.
 *
 * @param moyens injectés dans les essais ; en service, ceux du réseau.
 */
export async function vosRendezVous(
  session: { tenantId: string; userId: string },
  maintenant: Date = new Date(),
  moyens?: MoyensDeLecture,
): Promise<VosRendezVous> {
  const aLire = await agendasALire(session);
  if (aLire.length === 0) return { jours: fenetreDesRendezVous(maintenant).jours, rendezVous: [], agendas: [] };

  const lu = await lireLesRendezVous(aLire, moyens ?? moyensDeLecture(session, maintenant), maintenant);

  // La trace est notée au mieux : une base qui tousse ne doit pas priver la
  // personne de ses rendez-vous, qui sont déjà lus.
  await Promise.all(
    lu.agendas.map((a) =>
      noterLecture(session.tenantId, session.userId, a).catch((err) =>
        console.error(`[rendezvous] trace de lecture ${a.fournisseur} non notée`, err instanceof Error ? err.name : "erreur"),
      ),
    ),
  );
  return lu;
}
