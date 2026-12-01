import { NextResponse, type NextRequest } from "next/server";

import { estMicrosoft } from "@/config/messagerie";
import { requireSession } from "@/lib/auth/session";
import { compteDe } from "@/lib/comptes-relies/depot";
import { ouvrirLiaison, poserTemoin } from "@/lib/comptes-relies/etats";
import { RACCORDS } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { JETONS } from "@/lib/comptes-relies/registre";
import { requestTenantSite } from "@/lib/frappe-server";
import { receptionOuverteA } from "@/lib/mail/reception-ouverture";
import { usageOuvert } from "@/lib/microsoft365/ouvertures";
import { TENANT_COMPTES_PERSONNELS } from "@/lib/oauth/microsoft";
import { enforceRateLimit } from "@/lib/rate-limit";
import { urlPublique } from "@/lib/site-url";
import { tenantUrl } from "@/lib/tenancy/site-name";

export const dynamic = "force-dynamic";

/**
 * GET /api/settings/messagerie/microsoft/relier — la personne relie SA boîte
 * Microsoft 365 pour envoyer ses e-mails depuis NØDE OS.
 *
 * Le même parcours que pour l'agenda (`/api/comptes-agenda/microsoft/relier`),
 * avec un autre usage : ce qui est demandé à Microsoft, c'est le droit
 * d'ENVOYER — plus ce que la personne avait déjà accordé, pour ne pas le lui
 * faire perdre. Au retour, la boîte est mise en place dans la messagerie
 * (`lib/comptes-relies/retour.ts`).
 *
 * ── `?pour=reception` : envoyer ET recevoir ─────────────────────────────────
 *
 * La personne demande en plus que ses messages reçus soient copiés ici. Ce qui
 * est demandé à Microsoft, c'est alors l'envoi ET la lecture de sa boîte, en
 * une seule fois ; au retour, la boîte est mise en place puis la réception mise
 * en service (`lib/mail/releve-service.ts`).
 *
 * ⚠️  Ce paramètre ne décide que de ce qui est DEMANDÉ. Au retour, l'usage est
 *     relu dans l'état de la liaison, gardé en base — jamais dans une adresse.
 *
 * ── `?compte=personnel` : une boîte outlook.com, hotmail ou live ────────────
 *
 * La personne part par la porte des comptes PERSONNELS, avec l'application qui
 * les relie (`lib/microsoft365/oauth.ts`). `?compte=professionnel` : celle des
 * comptes Microsoft 365. Sans rien : la sorte du compte DÉJÀ relié — c'est ce
 * qui permet à la carte de la réception de renvoyer chez Microsoft sans savoir
 * de quelle boîte il s'agit.
 *
 * ⚠️  Un compte personnel ne prend jamais la place d'un compte professionnel
 *     déjà relié : la personne est ramenée sur l'écran, avec la raison.
 *
 * Chacun ne relie que la sienne : il n'y a pas de paramètre « pour qui ».
 * Fermée tant que l'envoi n'a pas tenu sur de vraies boîtes
 * (`MICROSOFT365_COURRIER_ESPACES`) ; la réception a son propre réglage
 * (`MICROSOFT365_RECEPTION_ESPACES`). Les deux valent pour les deux sortes de
 * comptes ; la boîte outlook.com demande en plus que son application soit
 * inscrite (`MICROSOFT_OUTLOOK_CLIENT_ID`).
 */
export async function GET(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const trop = await enforceRateLimit("connecteurs", session.userId);
  if (trop) return trop;

  const usage = request.nextUrl.searchParams.get("pour") === "reception" ? "reception" : "courrier";

  const deja = await compteDe(session.tenantId, session.userId, "microsoft").catch(() => null);
  const demande = request.nextUrl.searchParams.get("compte");
  const personnel = demande === "personnel" || (demande !== "professionnel" && deja?.personnel === true);

  const identifiants = await JETONS.microsoft.identifiants(personnel ? { annuaire: TENANT_COMPTES_PERSONNELS } : undefined);
  if (!identifiants || !usageOuvert("courrier", session.tenantId)) {
    return NextResponse.json(
      {
        error: "liaison_fermee",
        message: personnel
          ? "La liaison d'une boîte Outlook.com n'est pas ouverte à votre espace."
          : "L'envoi par Microsoft 365 n'est pas ouvert à votre espace.",
      },
      { status: 403 },
    );
  }
  if (usage === "reception" && !receptionOuverteA(session.tenantId)) {
    return NextResponse.json(
      { error: "reception_fermee", message: "La réception des messages Microsoft 365 n'est pas ouverte à votre espace." },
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

  // Rien n'est ouvert chez Microsoft : la personne revient sur l'écran, qui dit pourquoi.
  if (personnel && deja && !deja.personnel) {
    return NextResponse.redirect(tenantUrl(site, "/settings/messagerie?microsoft=deja_pro&compte=personnel#boite-microsoft"), 303);
  }

  const liaison = LIAISONS.microsoft;
  // Ce que la personne avait accordé est redemandé — à condition que ce soit la
  // même sorte de compte : un autre compte n'hérite de rien.
  const portees = liaison.portees({ usage, dejaAccordees: deja && deja.personnel === personnel ? deja.portees : [] });
  const commun = { tenantId: session.tenantId, userId: session.userId, site, portees };
  const { etat, defi, temoin } = await ouvrirLiaison(
    personnel ? { ...commun, fournisseur: "microsoft", usage, personnel: true } : { ...commun, fournisseur: "microsoft", usage },
  );

  const reponse = NextResponse.redirect(
    liaison.adresse({
      clientId: identifiants.clientId,
      retour: `${urlPublique()}${RACCORDS.microsoft.cheminRetour}`,
      etat,
      defi,
      // Le compte déjà relié d'abord : c'est SA boîte qu'il s'agit de relever,
      // et l'adresse sous laquelle la personne se connecte ici peut en être une autre.
      // Pour une boîte outlook.com, rien d'autre qu'une adresse outlook.com :
      // proposer son adresse professionnelle mènerait à « ce compte n'existe pas ».
      indice: personnel
        ? deja?.personnel
          ? deja.compte
          : estMicrosoft(session.email)
            ? session.email
            : undefined
        : deja && !deja.personnel
          ? deja.compte
          : session.email,
      portees,
      personnel,
    }),
    302,
  );
  reponse.headers.set("Set-Cookie", poserTemoin("microsoft", temoin));
  return reponse;
}
