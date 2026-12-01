import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { assurerCle, CleImpossibleError } from "@/lib/autopilot/identite";
import { boitesProposables } from "@/lib/autopilot/expediteur";
import { changerStatut, lireSequence } from "@/lib/growth/depot";

/**
 * Activer, mettre en pause, terminer.
 *
 * ── L'activation est le moment qui engage ───────────────────────────────────
 *
 * C'est ici que la clé d'exécution du CRÉATEUR est posée (une fois, comme
 * pour Autopilot), que la boîte d'envoi est vérifiée avec SES droits, et que
 * la première passe est rendue possible. Une séquence active envoie des
 * messages à des gens réels, depuis l'adresse de l'entreprise : on refuse
 * tout ce qui pourrait partir de travers plutôt que de le découvrir dans le
 * journal.
 */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireFeature("growth");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });

  let corps: { statut?: string };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }
  const statut = corps.statut;
  if (statut !== "active" && statut !== "pause" && statut !== "terminee") {
    return NextResponse.json({ error: "État inconnu." }, { status: 400 });
  }

  const s = await lireSequence(session.tenantId, id);
  if (!s) return NextResponse.json({ error: "Séquence introuvable." }, { status: 404 });
  if (!session.isManager && s.createur !== session.userId) {
    return NextResponse.json({ error: "Seul l'auteur de la séquence ou le dirigeant peut changer son état." }, { status: 403 });
  }

  if (statut === "active") {
    if (s.statut === "terminee") {
      return NextResponse.json({ error: "Une séquence terminée ne se réactive pas : dupliquez-la." }, { status: 409 });
    }
    if (s.etapes.length === 0) {
      return NextResponse.json({ error: "Écrivez au moins un message avant d'activer." }, { status: 409 });
    }
    if (!s.createur) {
      return NextResponse.json({ error: "L'auteur de cette séquence n'a plus de compte : recréez-la à votre nom." }, { status: 409 });
    }

    // La boîte, avec les droits du CRÉATEUR — c'est lui qui écrira.
    const boites = await boitesProposables(session.tenantId, s.createur);
    if (boites.length === 0) {
      return NextResponse.json(
        { error: "Aucune messagerie n'est raccordée à votre entreprise. Raccordez une boîte dans Réglages → Messagerie." },
        { status: 409 },
      );
    }
    if (s.boite && !boites.some((b) => b.id === s.boite)) {
      return NextResponse.json({ error: "La boîte d'envoi choisie n'est plus disponible : modifiez la séquence." }, { status: 409 });
    }
    if (!s.boite && boites.length > 1) {
      return NextResponse.json(
        { error: "Plusieurs boîtes peuvent envoyer ces messages : choisissez laquelle dans la séquence." },
        { status: 409 },
      );
    }

    const createur = await withTenant(session.tenantId, async (tx) => {
      const { rows } = await tx.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [s.createur]);
      return rows[0] ?? null;
    });
    if (!createur) {
      return NextResponse.json({ error: "L'auteur de cette séquence est introuvable." }, { status: 409 });
    }
    try {
      await assurerCle(session.tenantId, s.createur, createur.email);
    } catch (err) {
      if (err instanceof CleImpossibleError) {
        return NextResponse.json({ error: err.message }, { status: 502 });
      }
      throw err;
    }
  }

  const textes = {
    active: `Activée par ${session.fullName}.`,
    pause: `Mise en pause par ${session.fullName}.`,
    terminee: `Terminée par ${session.fullName}.`,
  } as const;
  await changerStatut(session.tenantId, id, statut, null, textes[statut]);
  return NextResponse.json({ success: true, statut });
}
