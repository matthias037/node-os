import { NextResponse, type NextRequest } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { ouvrirLiaison, poserTemoin } from "@/lib/comptes-relies/etats";
import { RACCORDS, estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { JETONS } from "@/lib/comptes-relies/registre";
import { fournisseursDeContactsPour } from "@/lib/contacts/ouverture";
import { requestTenantSite } from "@/lib/frappe-server";
import { enforceRateLimit } from "@/lib/rate-limit";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * GET /api/contacts/<fournisseur>/lire — la personne demande à relire SON
 * carnet de contacts (Google ou Microsoft 365) pour en importer une partie.
 *
 * Le même parcours que pour l'agenda, avec un autre usage et une différence de
 * fond : l'autorisation est PONCTUELLE. Ce qui part chez le fournisseur ne
 * demande rien qui permette de renouveler l'accès ; au retour, le carnet est lu
 * une fois, déposé pour relecture, et le jeton abandonné
 * (`lib/comptes-relies/retour.ts`, `lib/contacts/import.ts`).
 *
 * Chacun ne lit que le sien : il n'y a pas de paramètre « pour qui ». Fermé
 * tant que le réglage du fournisseur ne l'ouvre pas à l'espace.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseur(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const trop = await enforceRateLimit("connecteurs", session.userId);
  if (trop) return trop;

  // ⚠️  Refusé AVANT le départ : à l'espace où l'import est fermé, et à qui n'a
  //     pas l'écran des pistes — ses contacts n'auraient nulle part où aller.
  const identifiants = await JETONS[fournisseur].identifiants();
  if (!identifiants || !(await fournisseursDeContactsPour(session)).includes(fournisseur)) {
    return NextResponse.json(
      { error: "import_ferme", message: `L'import des contacts ${RACCORDS[fournisseur].nom} n'est pas ouvert à votre espace.` },
      { status: 403 },
    );
  }

  const site = await requestTenantSite();
  if (!site) {
    return NextResponse.json({ error: "hote_inconnu", message: "Ouvrez cette page depuis l'adresse de votre espace." }, { status: 400 });
  }

  const liaison = LIAISONS[fournisseur];
  const portees = liaison.portees({ usage: "contacts" });
  const { etat, defi, temoin } = await ouvrirLiaison({
    fournisseur,
    tenantId: session.tenantId,
    userId: session.userId,
    site,
    portees,
    usage: "contacts",
  });

  const reponse = NextResponse.redirect(
    liaison.adresse({
      clientId: identifiants.clientId,
      retour: `${urlPublique()}${RACCORDS[fournisseur].cheminRetour}`,
      etat,
      defi,
      indice: session.email,
      portees,
      usage: "contacts",
    }),
    302,
  );
  reponse.headers.set("Set-Cookie", poserTemoin(fournisseur, temoin));
  return reponse;
}
