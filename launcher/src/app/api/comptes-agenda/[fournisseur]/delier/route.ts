import { NextResponse, type NextRequest } from "next/server";

import { etatsDesComptes } from "@/lib/agenda/etat-comptes";
import { retirerLesEcheances } from "@/lib/agenda/miroir-service";
import { requireSession } from "@/lib/auth/session";
import { delierCompte } from "@/lib/comptes-relies/depot";
import { RACCORDS, estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/comptes-agenda/<fournisseur>/delier — la personne retire la liaison
 * de SON compte.
 *
 * Dans l'ordre : on retire d'abord de son agenda ce que NØDE OS y a écrit — il
 * faut le jeton pour cela — puis on détruit les jetons, et on les fait révoquer
 * chez le fournisseur quand il le permet (Google). Si le premier geste est
 * refusé (liaison déjà rompue), la liaison est supprimée quand même : c'est ce
 * que la personne demande, et la réponse dit ce qui est resté dans son agenda.
 *
 * Volontairement PAS fermée par le réglage d'ouverture : si la fonction était
 * refermée à un espace, ses membres doivent pouvoir retirer ce qu'ils ont relié.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseur(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const { nom, votreAgenda } = RACCORDS[fournisseur];
  const retirees = await retirerLesEcheances(session.tenantId, session.userId, fournisseur);
  const delie = await delierCompte(session.tenantId, session.userId, fournisseur);

  // Révoquer chez le fournisseur, au mieux : le jeton est déjà détruit chez nous.
  const revoquer = LIAISONS[fournisseur].revoquer;
  if (revoquer && delie?.rafraichissement) await revoquer(delie.rafraichissement).catch(() => false);

  return NextResponse.json({
    ok: true,
    message: retirees
      ? `Votre compte ${nom} n'est plus relié, et vos échéances ont été retirées de ${votreAgenda}.`
      : `Votre compte ${nom} n'est plus relié. Les échéances déjà écrites sont restées dans le calendrier « NØDE OS » de ${votreAgenda} : vous pouvez le supprimer à la main.`,
    comptes: await etatsDesComptes(session),
  });
}
