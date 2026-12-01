import { NextResponse, type NextRequest } from "next/server";

import { porteesDApprobation } from "@/config/microsoft365";
import { lireEtatDApprobation } from "@/lib/microsoft365/approbation";
import { CHEMIN_RETOUR, adresseDApprobation } from "@/lib/microsoft365/oauth";
import { usagesOuverts } from "@/lib/microsoft365/ouvertures";
import { getMicrosoftCredentials } from "@/lib/oauth/microsoft";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * GET /api/microsoft365/approbation?e=<lien> — envoie l'ADMINISTRATEUR
 * Microsoft 365 d'une entreprise sur l'écran où il approuve NØDE OS pour toute
 * son organisation.
 *
 * ── La seule route de la liaison qu'on ouvre SANS session ───────────────────
 *
 * Le lien est fait pour être transmis : dans une petite entreprise,
 * l'administrateur Microsoft 365 est souvent un prestataire informatique, qui
 * n'a pas de compte NØDE OS. Le lien est signé (`etatDApprobation`) : il dit de
 * quelle entreprise il vient, et rien d'autre.
 *
 * ⚠️  Il n'ouvre RIEN chez nous. Il mène à un écran de Microsoft, où seul un
 *     administrateur de l'organisation peut approuver — et ce qu'il approuve
 *     vaut pour SON organisation, quelle que soit l'entreprise nommée par le
 *     lien. Au retour, nous ne notons qu'une information.
 */
export async function GET(request: NextRequest) {
  // Même plafond que la connexion : rien n'est écrit ici, mais la route mène
  // chez Microsoft sous notre nom.
  const trop = await enforceRateLimit("login", callerIp(request));
  if (trop) return trop;

  const etat = request.nextUrl.searchParams.get("e");
  const tenantId = lireEtatDApprobation(etat, new Date());
  const identifiants = getMicrosoftCredentials();
  // Ce que l'administrateur approuve : les fonctions ouvertes à l'entreprise qui
  // lui a transmis le lien — son agenda, sa boîte d'envoi, ou les deux. Aucune
  // d'ouverte, et le lien ne vaut plus rien.
  const usages = tenantId ? usagesOuverts(tenantId) : [];
  if (!etat || !tenantId || !identifiants || usages.length === 0) {
    return new NextResponse(
      "Ce lien d'approbation n'est plus valable. Demandez-en un nouveau à la personne qui vous l'a transmis : il se copie depuis NØDE OS, écran « Connecteurs ».\n",
      { status: 410, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" } },
    );
  }

  return NextResponse.redirect(
    adresseDApprobation({
      clientId: identifiants.clientId,
      retour: `${urlPublique()}${CHEMIN_RETOUR}`,
      portees: porteesDApprobation(usages),
      // Le lien signé sert d'état : c'est lui qui dira, au retour, quelle entreprise noter.
      etat,
    }),
    302,
  );
}
