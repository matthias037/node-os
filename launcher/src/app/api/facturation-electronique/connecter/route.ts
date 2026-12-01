import { NextResponse } from "next/server";

import { requestTenantSite } from "@/lib/frappe-server";
import { ouvrirConsentement } from "@/lib/facturation-electronique/connexion";
import { exigerDirigeantGestion } from "@/lib/facturation-electronique/garde";
import { plateformeConfiguree } from "@/lib/facturation-electronique/superpdp";
import { poserTemoin } from "@/lib/facturation-electronique/temoin";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Ouvre le consentement chez la plateforme agréée.
 *
 * Un GET, parce que c'est une NAVIGATION : le navigateur part chez la
 * plateforme, la personne y choisit l'entreprise à relier et revient sur
 * `/api/facturation-electronique/retour`, côté domaine racine.
 */
export async function GET() {
  const garde = await exigerDirigeantGestion();
  if (!garde.ok) return garde.response;

  // Chaque clic pose une ligne dans `fe_etats_oauth` : sans borne, une page
  // tierce pourrait la faire grossir en boucle.
  const trop = await enforceRateLimit("facturationSynchro", garde.session.tenantId);
  if (trop) return trop;

  if (!plateformeConfiguree()) {
    return NextResponse.json(
      { error: "plateforme_non_configuree", message: "La plateforme agréée n'est pas encore branchée sur ce serveur." },
      { status: 503 },
    );
  }
  const site = await requestTenantSite();
  if (!site) {
    return NextResponse.json(
      { error: "hote_inconnu", message: "Ouvrez cette page depuis l'adresse de votre espace." },
      { status: 400 },
    );
  }

  const { adresse, temoin } = await ouvrirConsentement({
    tenantId: garde.session.tenantId,
    userId: garde.session.userId,
    site,
    // Pas de préremplissage du SIREN : on ne sait pas encore si l'application
    // OAuth est de bac à sable, où les entreprises n'en ont pas.
    siren: null,
  });
  const reponse = NextResponse.redirect(adresse, 302);
  // Le témoin part avec la redirection : c'est lui qui prouvera, au retour, que
  // le consentement a été demandé depuis CE navigateur.
  reponse.headers.set("Set-Cookie", poserTemoin(temoin));
  return reponse;
}
