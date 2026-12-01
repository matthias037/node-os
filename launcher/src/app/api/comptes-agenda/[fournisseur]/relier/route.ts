import { NextResponse, type NextRequest } from "next/server";

import { AGENDAS } from "@/lib/agenda/fournisseurs-agenda";
import { requireSession } from "@/lib/auth/session";
import { compteDe } from "@/lib/comptes-relies/depot";
import { ouvrirLiaison, poserTemoin } from "@/lib/comptes-relies/etats";
import { RACCORDS, estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { JETONS } from "@/lib/comptes-relies/registre";
import { requestTenantSite } from "@/lib/frappe-server";
import { enforceRateLimit } from "@/lib/rate-limit";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * GET /api/comptes-agenda/<fournisseur>/relier — envoie la personne chez
 * Microsoft ou chez Google pour qu'elle relie SON compte.
 *
 * Un GET, parce que c'est une NAVIGATION : le navigateur part chez le
 * fournisseur, la personne y choisit son compte, et revient sur le domaine
 * racine (`lib/comptes-relies/retour.ts`).
 *
 * Ouverte à TOUTE personne connectée, et pas au seul Dirigeant : le compte est
 * le sien, l'agenda aussi. L'identité vient de la session, jamais de l'adresse.
 *
 * ⚠️  Les refus ci-dessous arrivent AVANT le départ. Laisser partir quelqu'un
 *     chez le fournisseur pour le voir échouer au retour, après qu'il a donné
 *     son accord, c'est l'ancien écran.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseur(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Chaque clic pose une ligne d'état : sans borne, une page tierce pourrait la
  // faire grossir en boucle en y envoyant le navigateur.
  const trop = await enforceRateLimit("connecteurs", session.userId);
  if (trop) return trop;

  const identifiants = await JETONS[fournisseur].identifiants();
  if (!identifiants || !(await AGENDAS[fournisseur].ouvert(session.tenantId))) {
    return NextResponse.json(
      { error: "liaison_fermee", message: `La liaison ${RACCORDS[fournisseur].nom} n'est pas ouverte à votre espace.` },
      { status: 403 },
    );
  }

  const site = await requestTenantSite();
  if (!site) {
    return NextResponse.json(
      { error: "hote_inconnu", message: "Ouvrez cette page depuis l'adresse de votre espace." },
      { status: 400 },
    );
  }

  const liaison = LIAISONS[fournisseur];
  // Ce que la personne a déjà accordé est redemandé avec : relier son agenda
  // ne doit pas lui faire perdre une autre fonction reliée plus tôt.
  const deja = await compteDe(session.tenantId, session.userId, fournisseur).catch(() => null);
  const portees = liaison.portees({ usage: "agenda", dejaAccordees: deja?.portees ?? [] });
  const { etat, defi, temoin } = await ouvrirLiaison({
    fournisseur,
    tenantId: session.tenantId,
    userId: session.userId,
    site,
    portees,
    usage: "agenda",
  });

  const reponse = NextResponse.redirect(
    liaison.adresse({
      clientId: identifiants.clientId,
      retour: `${urlPublique()}${RACCORDS[fournisseur].cheminRetour}`,
      etat,
      defi,
      indice: session.email,
      portees,
    }),
    302,
  );
  // Le témoin part avec la redirection : c'est lui qui prouvera, au retour, que
  // la liaison a été demandée depuis CE navigateur.
  reponse.headers.set("Set-Cookie", poserTemoin(fournisseur, temoin));
  return reponse;
}
