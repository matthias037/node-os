import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import {
  creerSession,
  listerSessions,
  reglagesVisibilite,
} from "@/lib/sessions/depot";
import { modeleSession } from "@/config/sessions";
import { visibiliteRetenue } from "@/lib/sessions/visibilite";

/**
 * Sessions IA — liste et création.
 *
 * `requireFeature("sessions")` porte deux refus d'un coup : session valide, et
 * forfait incluant le module. Un client Freemium n'a pas les Sessions IA.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;

  const sessions = await listerSessions(guard.session.tenantId, { userId: guard.session.userId, isManager: guard.session.isManager });
  return NextResponse.json({ sessions });
}

export async function POST(request: NextRequest) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;

  let corps: {
    titre?: string;
    type?: string;
    consentement?: boolean;
    visibilite?: "privee" | "entreprise";
    sujetUserId?: string | null;
  };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const titre = (corps.titre ?? "").trim();
  if (!titre) {
    return NextResponse.json(
      { error: "Donnez un titre à cette session." },
      { status: 400 },
    );
  }
  if (titre.length > 200) {
    return NextResponse.json(
      { error: "Le titre ne peut pas dépasser 200 caractères." },
      { status: 400 },
    );
  }

  const modele = modeleSession(corps.type ?? "");
  if (!modele) {
    return NextResponse.json({ error: "Type de session inconnu." }, { status: 400 });
  }

  // ── Consentement ──────────────────────────────────────────────────────────
  //
  // Enregistrer une réunion sans prévenir les participants expose l'entreprise
  // (Code pénal, art. 226-1) et nous avec. La case est donc BLOQUANTE, pas
  // informative : sans elle, aucune session n'est créée.
  if (corps.consentement !== true) {
    return NextResponse.json(
      {
        error:
          "Vous devez attester avoir informé les participants avant d'enregistrer.",
      },
      { status: 422 },
    );
  }

  // ── Visibilité ────────────────────────────────────────────────────────────
  //
  // La règle vient de l'ENTREPRISE, lue en base ; le souhait du créateur ne
  // s'applique que si le Dirigeant ne l'a pas imposée. Jamais l'inverse : un
  // réglage reçu du navigateur permettrait de publier une session que la
  // direction voulait privée.
  const reglages = await reglagesVisibilite(guard.session.tenantId);
  const visibilite = visibiliteRetenue({
    souhaitee: corps.visibilite ?? null,
    defautDuType: reglages.parType[modele.id],
    imposee: reglages.imposee,
  });

  // ⚠️  VALIDÉ avant l'écriture. La colonne est un `uuid` sous contrainte
  //     d'appartenance au tenant : une chaîne vide donnait un 22P02 et un
  //     identifiant étranger un 23503 — dans les deux cas un 500 opaque au lieu
  //     d'un refus explicite. Et le sujet n'a de sens que pour un ENTRETIEN :
  //     l'accepter ailleurs ouvrirait la règle du coffre à n'importe quelle
  //     séance, par un champ posté depuis la console du navigateur.
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let sujet: string | null = null;
  if (modele.id === "entretien" && typeof corps.sujetUserId === "string" && corps.sujetUserId) {
    if (!UUID.test(corps.sujetUserId)) {
      return NextResponse.json(
        { error: "Personne concernée inconnue." },
        { status: 400 },
      );
    }
    sujet = corps.sujetUserId;
  }

  const id = await creerSession({
    tenantId: guard.session.tenantId,
    userId: guard.session.userId,
    titre,
    type: modele.id,
    visibilite,
    // ⚠️  Le sujet n'a de sens que pour un ENTRETIEN. L'accepter ailleurs
    //     ouvrirait le « coffre » — la règle qui met une séance hors d'atteinte
    //     de la direction — à n'importe quelle réunion, par un simple champ
    //     posté depuis la console du navigateur.
    sujetUserId: sujet,
  });

  return NextResponse.json({ id }, { status: 201 });
}
