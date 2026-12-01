import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { setDocValues } from "@/lib/frappe-server";
import { nettoyerNom, separerNom } from "@/lib/compte/profil";

/**
 * PUT /api/settings/profil — le nom d'affichage de la personne connectée.
 *
 * ── Deux écritures, dans cet ordre ──────────────────────────────────────────
 *
 * Frappe d'abord (le compte `User` porte prénom et nom, et c'est lui qui
 * signe les e-mails et les commentaires), PostgreSQL ensuite (`users.full_name`,
 * ce que la session et l'équipe affichent). Si Frappe refuse, rien n'est
 * changé ici : deux noms différents selon l'écran seraient pires qu'un refus.
 *
 * Le mot de passe, lui, ne passe PAS par cette route : il va du navigateur à
 * Frappe directement, avec la session de la personne (voir `changerMotDePasse`).
 */
export const dynamic = "force-dynamic";

export async function PUT(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let corps: { fullName?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const nom = nettoyerNom(corps.fullName);
  if (!nom) {
    return NextResponse.json(
      { error: "Indiquez votre nom, entre 2 et 100 caractères." },
      { status: 400 },
    );
  }

  const { prenom, nomDeFamille } = separerNom(nom);
  try {
    await setDocValues("User", session.frappeUser, {
      first_name: prenom,
      last_name: nomDeFamille || null,
    });
  } catch (err) {
    console.error("[profil] Frappe a refusé le nouveau nom", err);
    return NextResponse.json(
      { error: "Le nom n'a pas pu être enregistré. Réessayez dans un instant." },
      { status: 502 },
    );
  }

  await withTenant(session.tenantId, (tx) =>
    tx.query("UPDATE users SET full_name = $2, updated_at = now() WHERE id = $1", [
      session.userId,
      nom,
    ]),
  );

  return NextResponse.json({ fullName: nom });
}
