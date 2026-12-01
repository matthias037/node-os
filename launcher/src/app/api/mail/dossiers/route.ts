import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { creerDossier, renommerDossier, supprimerDossier } from "@/lib/mail/dossiers";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * POST /api/mail/dossiers — créer, renommer, supprimer un dossier de la
 * messagerie (18/10/2026). Ranger un message est un geste de
 * `/api/mail/marquage` (`geste: "dossier"`).
 *
 * Toute personne qui LIT une boîte peut y gérer les dossiers : ils sont
 * communs à ceux qui la partagent (migration 088). Le contrôle de la boîte est
 * fait dans `lib/mail/dossiers.ts`, jamais ici.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const acces = { userId, isManager };

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const trop = await enforceRateLimit("mailTri", userId);
  if (trop) return trop;

  const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  try {
    if (corps.geste === "creer") {
      const r = await creerDossier(tenantId, acces, texte(corps.boite), corps.nom);
      return "erreur" in r
        ? NextResponse.json({ error: r.erreur }, { status: r.statut })
        : NextResponse.json({ dossier: { id: r.id, nom: r.nom, boiteId: r.boiteId } });
    }
    if (corps.geste === "renommer") {
      const r = await renommerDossier(tenantId, acces, texte(corps.id), corps.nom);
      return "erreur" in r
        ? NextResponse.json({ error: r.erreur }, { status: r.statut })
        : NextResponse.json({ dossier: { id: r.id, nom: r.nom, boiteId: r.boiteId } });
    }
    if (corps.geste === "supprimer") {
      const r = await supprimerDossier(tenantId, acces, texte(corps.id));
      return "erreur" in r
        ? NextResponse.json({ error: r.erreur }, { status: r.statut })
        : NextResponse.json(r);
    }
  } catch (err) {
    console.error("[mail-dossiers] geste interrompu", err);
    return NextResponse.json(
      { error: "Le serveur n'a pas répondu. Rechargez la page et réessayez." },
      { status: 502 },
    );
  }
  return NextResponse.json({ error: "Geste inconnu." }, { status: 400 });
}
