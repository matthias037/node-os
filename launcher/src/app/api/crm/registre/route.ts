import { NextResponse, type NextRequest } from "next/server";

import { requireFeature } from "@/lib/auth/session";
import { marchesOuvertsA } from "@/lib/marches/ouverture";
import { TERMES_MIN, termesPropres } from "@/lib/registre/candidat";
import { chercherDesEntreprises } from "@/lib/registre/registre";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/registre?q=<nom ou SIREN>&cp=<code postal> — les entreprises que
 * le registre de l'État propose pour ce nom : de quoi « Compléter » une piste ou
 * une entreprise du CRM (activité, effectif, dirigeants, adresse).
 *
 * ── Pourquoi par notre serveur ──────────────────────────────────────────────
 *
 * Le registre est public et sans clé ; le navigateur pourrait l'appeler. Passer
 * par ici, c'est ne lui montrer que NOTRE adresse — pas celle de la personne —,
 * ne lui demander que ce qu'on lit (`minimal=true` : ni élus, ni dates de
 * naissance), et rendre à l'écran une fiche déjà mise en clair.
 *
 * ── Ce qui est gardé ────────────────────────────────────────────────────────
 *
 * Rien : ni les termes, ni la réponse. C'est la personne qui décide, ensuite,
 * de recopier une fiche dans SON CRM — avec ses droits, depuis son navigateur.
 *
 * ── À qui c'est ouvert ──────────────────────────────────────────────────────
 *
 * ⚠️  Aux espaces à qui les marchés publics le sont (`MARCHES_PUBLICS_ESPACES`) :
 *     « Compléter » a été demandé et livré avec eux, pour l'espace du
 *     propriétaire d'abord. Un seul réglage ouvre les deux. Ailleurs :
 *     « introuvable », comme si la route n'existait pas.
 */
export async function GET(request: NextRequest) {
  const garde = await requireFeature("crm");
  if (!garde.ok) return garde.response;
  if (!marchesOuvertsA(garde.session.tenantId)) return NextResponse.json({ error: "introuvable" }, { status: 404 });

  const q = termesPropres(request.nextUrl.searchParams.get("q"));
  if (q.length < TERMES_MIN) return NextResponse.json({ error: "termes_requis" }, { status: 400 });
  const cp = request.nextUrl.searchParams.get("cp") ?? "";

  const candidats = await chercherDesEntreprises(q, /^\d{5}$/.test(cp) ? cp : "");
  // Une panne du registre n'est pas « aucune entreprise » : l'écran propose de réessayer.
  if (candidats === null) return NextResponse.json({ error: "registre_indisponible" }, { status: 503 });
  return NextResponse.json({ candidats });
}
