import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import {
  enregistrerReglagesVisibilite,
  passerEntretiensEnPrive,
} from "@/lib/sessions/depot";

/**
 * Réglages de confidentialité des sessions, réservés au Dirigeant.
 *
 * ⚠️  `requireManager` lit le rôle EN BASE, jamais dans le corps de la requête.
 *     C'est précisément par là qu'une route de gestion des rôles s'était fait
 *     contourner autrefois : un `isManager: true` posté depuis la console du
 *     navigateur suffisait.
 */
const VALEURS = new Set(["privee", "entreprise"]);

function lireVisibilite(v: unknown, defaut: "privee" | "entreprise") {
  return typeof v === "string" && VALEURS.has(v) ? (v as "privee" | "entreprise") : defaut;
}

export async function PUT(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  await enregistrerReglagesVisibilite(guard.session.tenantId, {
    reunion: lireVisibilite(corps.reunion, "entreprise"),
    // Le défaut du défaut : un entretien est privé. Se tromper dans ce sens-là
    // ne blesse personne ; l'inverse expose une évaluation.
    entretien: lireVisibilite(corps.entretien, "privee"),
    audit: lireVisibilite(corps.audit, "entreprise"),
    imposee: corps.imposee === true,
  });

  return NextResponse.json({ ok: true });
}

/**
 * Repasse en privé les entretiens déjà enregistrés.
 *
 * Action ponctuelle et VOLONTAIRE : les sessions créées avant l'existence de ce
 * réglage étaient de fait visibles par toute l'entreprise, et prétendre après
 * coup qu'elles étaient privées serait réécrire l'histoire — elles ont pu être
 * lues. Les basculer d'office retirerait par ailleurs à des managers l'accès à
 * des documents qu'ils utilisent peut-être. C'est donc au Dirigeant de trancher,
 * en connaissant le nombre.
 */
export async function POST() {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;

  const n = await passerEntretiensEnPrive(guard.session.tenantId);
  return NextResponse.json({ passees: n });
}
