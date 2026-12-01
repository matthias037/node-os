import { NextResponse, type NextRequest } from "next/server";

import { rendezVousOuvertsA } from "@/lib/agenda/rendezvous-ouverture";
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
 * GET /api/rendezvous/<fournisseur>/relier — envoie la personne chez Google ou
 * chez Microsoft pour qu'elle autorise NØDE OS à LIRE ses rendez-vous.
 *
 * Le même parcours que pour l'agenda (`lib/comptes-relies`), avec un autre
 * usage : ce qui est demandé au fournisseur est la lecture des événements — et
 * ce que la personne avait déjà accordé, pour ne pas le lui faire perdre.
 *
 * Ouverte à TOUTE personne connectée : l'agenda est le sien. L'identité vient
 * de la session, jamais de l'adresse.
 *
 * ⚠️  Les refus ci-dessous arrivent AVANT le départ : on ne laisse pas partir
 *     quelqu'un chez le fournisseur pour le voir échouer au retour.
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
  if (!identifiants || !(await rendezVousOuvertsA(fournisseur, session.tenantId))) {
    return NextResponse.json(
      { error: "lecture_fermee", message: "L'affichage de vos rendez-vous n'est pas ouvert à votre espace." },
      { status: 403 },
    );
  }

  const site = await requestTenantSite();
  if (!site) {
    return NextResponse.json({ error: "hote_inconnu", message: "Ouvrez cette page depuis l'adresse de votre espace." }, { status: 400 });
  }

  const liaison = LIAISONS[fournisseur];
  // Ce que la personne a déjà accordé est redemandé avec : lire ses rendez-vous
  // ne doit pas lui faire perdre son agenda ni le rangement de ses documents.
  const deja = await compteDe(session.tenantId, session.userId, fournisseur).catch(() => null);
  const portees = liaison.portees({ usage: "rendezvous", dejaAccordees: deja?.portees ?? [] });
  const { etat, defi, temoin } = await ouvrirLiaison({
    fournisseur,
    tenantId: session.tenantId,
    userId: session.userId,
    site,
    portees,
    usage: "rendezvous",
  });

  const reponse = NextResponse.redirect(
    liaison.adresse({
      clientId: identifiants.clientId,
      retour: `${urlPublique()}${RACCORDS[fournisseur].cheminRetour}`,
      etat,
      defi,
      // ⚠️  Le compte DÉJÀ relié, quand il y en a un — pas l'adresse de NØDE OS :
      //     une personne n'a qu'un compte relié par fournisseur, et en choisir
      //     un autre ici déplacerait aussi son agenda et le rangement de ses
      //     documents. Ce n'est qu'une suggestion : elle reste libre de son choix.
      indice: deja?.compte ?? session.email,
      portees,
      usage: "rendezvous",
    }),
    302,
  );
  // Le témoin part avec la redirection : c'est lui qui prouvera, au retour, que
  // la demande a été faite depuis CE navigateur.
  reponse.headers.set("Set-Cookie", poserTemoin(fournisseur, temoin));
  return reponse;
}
