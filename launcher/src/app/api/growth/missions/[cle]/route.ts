import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { COUT_MESSAGE } from "@/config/growth";
import { REGLES_MISSION, missionParCle, repereDeMission } from "@/config/growth-missions";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { creerSequence, lireSequence, modifierSequence } from "@/lib/growth/depot";
import { LectureFrappeError } from "@/lib/growth/frappe";
import { etatMission } from "@/lib/growth/missions";
import { lecteurDeLaRequete, missionsOuvertes, sequenceParMission } from "@/lib/growth/missions-requete";
import { normaliserBoite, normaliserEtapes, SequenceInvalideError } from "@/lib/growth/validation";

/**
 * Une mission : ce qu'elle ferait (GET), et la préparer (POST).
 *
 * Préparer, c'est créer — ou mettre à jour — sa séquence en BROUILLON, avec
 * les messages relus par la personne. Rien ne part : l'activation reste la
 * route `/api/growth/<id>/etat`, la même que pour une séquence faite à la main,
 * avec ses contrôles (boîte, clé d'exécution, forfait).
 */

export const dynamic = "force-dynamic";

async function missionOuverte(cle: string, plan: Parameters<typeof missionsOuvertes>[0]) {
  const m = missionParCle(cle);
  return m && missionsOuvertes(plan).some((o) => o.cle === m.cle) ? m : null;
}

export async function GET(_: NextRequest, { params }: { params: Promise<{ cle: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const mission = await missionOuverte((await params).cle, session.plan);
  if (!mission) return NextResponse.json({ error: "Cette mission n'est pas comprise dans votre forfait." }, { status: 404 });

  const lecteur = await lecteurDeLaRequete();
  if (!lecteur) return NextResponse.json({ error: "Votre session a expiré : reconnectez-vous." }, { status: 401 });

  const sequence = (await sequenceParMission(session.tenantId)).get(mission.cle) ?? null;
  const boites = await boitesProposables(session.tenantId, sequence?.createur ?? session.userId);
  try {
    const etat = await etatMission({ lecteur, tenantId: session.tenantId, mission, sequence, nbExemples: 5 });
    return NextResponse.json(
      {
        candidats: etat.candidats,
        enJeu: etat.enJeu,
        resultat: etat.resultat,
        exemples: etat.exemples.map((d) => ({ nom: d.nom, entreprise: d.entreprise, email: d.email, donnees: d.donnees })),
        etapes: sequence?.etapes.length ? sequence.etapes : mission.etapes,
        boites,
        boite: sequence?.boite ?? (boites.length === 1 ? boites[0].id : null),
        sequence: sequence
          ? { id: sequence.id, statut: sequence.statut, motifPause: sequence.motifPause, envoyes: sequence.stats.envoyes, enCours: sequence.stats.enCours, repondus: sequence.stats.repondus, createur: sequence.createur }
          : null,
        peutPiloter: !sequence || session.isManager || sequence.createur === session.userId,
        coutMessage: COUT_MESSAGE,
        entreprise: session.tenantName,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof LectureFrappeError) {
      return NextResponse.json({ error: "Vos données n'ont pas pu être lues pour le moment. Réessayez dans un instant." }, { status: 502 });
    }
    throw err;
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ cle: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const mission = await missionOuverte((await params).cle, session.plan);
  if (!mission) return NextResponse.json({ error: "Cette mission n'est pas comprise dans votre forfait." }, { status: 404 });

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    corps = {};
  }

  try {
    const etapes = normaliserEtapes(corps.etapes ?? mission.etapes, mission.audience);
    const boite = normaliserBoite(corps.boite);
    const existante = (await sequenceParMission(session.tenantId)).get(mission.cle);

    if (existante) {
      if (existante.statut === "active") return NextResponse.json({ id: existante.id, statut: "active" });
      if (!session.isManager && existante.createur !== session.userId) {
        return NextResponse.json({ error: `Cette mission a été préparée par ${existante.createurNom} : lui ou le dirigeant peut la lancer.` }, { status: 403 });
      }
      const s = await lireSequence(session.tenantId, existante.id);
      if (!s) return NextResponse.json({ error: "Mission introuvable." }, { status: 404 });
      await modifierSequence(session.tenantId, s.id, {
        nom: s.nom, objectif: s.objectif, audience: mission.audience, etapes, regles: s.regles, boite,
      });
      return NextResponse.json({ id: s.id, statut: s.statut });
    }

    const id = await creerSequence({
      tenantId: session.tenantId,
      userId: session.userId,
      createurNom: session.fullName,
      nom: mission.nomSequence,
      objectif: repereDeMission(mission.cle),
      audience: mission.audience,
      etapes,
      regles: REGLES_MISSION,
      boite,
    });
    return NextResponse.json({ id, statut: "brouillon" }, { status: 201 });
  } catch (err) {
    if (err instanceof SequenceInvalideError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[growth] mission impossible à préparer", err);
    return NextResponse.json({ error: "La mission n'a pas pu être préparée." }, { status: 500 });
  }
}
