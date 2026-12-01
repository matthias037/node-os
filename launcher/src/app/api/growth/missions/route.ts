import { NextResponse } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { LectureFrappeError } from "@/lib/growth/frappe";
import { etatMission } from "@/lib/growth/missions";
import { lecteurDeLaRequete, missionsOuvertes, sequenceParMission } from "@/lib/growth/missions-requete";

/**
 * Les missions de Growth, telles qu'elles sont maintenant : combien de devis,
 * de clients, d'affaires ou de pistes attendent, ce qui est en jeu, et ce que
 * chaque mission a déjà rapporté.
 *
 * ⚠️  Lecture seule : rien ne s'inscrit ni ne part d'ici. Elle se répète à
 *     chaque ouverture de l'écran.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const lecteur = await lecteurDeLaRequete();
  if (!lecteur) return NextResponse.json({ error: "Votre session a expiré : reconnectez-vous." }, { status: 401 });

  const sequences = await sequenceParMission(session.tenantId);
  const missions = await Promise.all(
    missionsOuvertes(session.plan).map(async (m) => {
      const sequence = sequences.get(m.cle) ?? null;
      const resume = sequence
        ? { id: sequence.id, statut: sequence.statut, motifPause: sequence.motifPause, envoyes: sequence.stats.envoyes, enCours: sequence.stats.enCours, repondus: sequence.stats.repondus }
        : null;
      try {
        const etat = await etatMission({ lecteur, tenantId: session.tenantId, mission: m, sequence });
        return { cle: m.cle, candidats: etat.candidats, enJeu: etat.enJeu, resultat: etat.resultat, sequence: resume, erreur: null };
      } catch (err) {
        const erreur = err instanceof LectureFrappeError ? "Vos données n'ont pas pu être lues pour le moment." : "Lecture impossible.";
        if (!(err instanceof LectureFrappeError)) console.error("[growth] mission", m.cle, err);
        return { cle: m.cle, candidats: null, enJeu: null, resultat: null, sequence: resume, erreur };
      }
    }),
  );
  return NextResponse.json({ missions }, { headers: { "Cache-Control": "no-store" } });
}
