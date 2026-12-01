import { NextResponse, type NextRequest } from "next/server";

import { requireManager } from "@/lib/auth/session";
import { compteDe } from "@/lib/comptes-relies/depot";
import { ouvrirLiaison, poserTemoin } from "@/lib/comptes-relies/etats";
import { RACCORDS_DE_COMPTE, estUnFournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { JETONS } from "@/lib/comptes-relies/registre";
import { requestTenantSite } from "@/lib/frappe-server";
import { rangementOuvertA } from "@/lib/rangement/ouverture";
import { NOM_DU_STOCKAGE } from "@/lib/rangement/service";
import { enforceRateLimit } from "@/lib/rate-limit";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * GET /api/rangement/<fournisseur>/relier — envoie le Dirigeant chez Google,
 * chez Microsoft ou chez Dropbox pour qu'il autorise NØDE OS à déposer des
 * fichiers dans SON stockage.
 *
 * Le même parcours que pour l'agenda (`lib/comptes-relies`), avec un autre
 * usage : ce qui est demandé au fournisseur est le dépôt de fichiers — et ce
 * que la personne avait déjà accordé (son agenda), pour ne pas le lui faire
 * perdre.
 *
 * ⚠️  Réservé au DIRIGEANT, et refusé avant le départ : ce sont les devis et
 *     les factures de toute l'entreprise qui iront dans ce stockage. Le retour
 *     refait ce contrôle dans la base (`lib/comptes-relies/retour.ts`).
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseurDeCompte(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  // Chaque clic pose une ligne d'état : sans borne, une page tierce pourrait la
  // faire grossir en boucle en y envoyant le navigateur.
  const trop = await enforceRateLimit("connecteurs", session.userId);
  if (trop) return trop;

  const identifiants = await JETONS[fournisseur].identifiants();
  if (!identifiants || !(await rangementOuvertA(fournisseur, session.tenantId))) {
    return NextResponse.json(
      { error: "rangement_ferme", message: `Le rangement dans ${NOM_DU_STOCKAGE[fournisseur]} n'est pas ouvert à votre espace.` },
      { status: 403 },
    );
  }

  const site = await requestTenantSite();
  if (!site) {
    return NextResponse.json({ error: "hote_inconnu", message: "Ouvrez cette page depuis l'adresse de votre espace." }, { status: 400 });
  }

  const liaison = LIAISONS[fournisseur];
  // Ce que la personne a déjà accordé est redemandé avec : relier son stockage
  // ne doit pas lui faire perdre son agenda.
  const deja = await compteDe(session.tenantId, session.userId, fournisseur).catch(() => null);
  const portees = liaison.portees({ usage: "fichiers", dejaAccordees: deja?.portees ?? [] });
  const { etat, defi, temoin } = await ouvrirLiaison({
    fournisseur,
    tenantId: session.tenantId,
    userId: session.userId,
    site,
    portees,
    usage: "fichiers",
  });

  const reponse = NextResponse.redirect(
    liaison.adresse({
      clientId: identifiants.clientId,
      retour: `${urlPublique()}${RACCORDS_DE_COMPTE[fournisseur].cheminRetour}`,
      etat,
      defi,
      indice: session.email,
      portees,
      usage: "fichiers",
    }),
    302,
  );
  reponse.headers.set("Set-Cookie", poserTemoin(fournisseur, temoin));
  return reponse;
}
