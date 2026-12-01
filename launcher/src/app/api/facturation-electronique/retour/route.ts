import { NextResponse, type NextRequest } from "next/server";

import type { PlanId } from "@/config/plans";
import { withTenant } from "@/lib/db/tenant";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { consommerEtat, enregistrerConnexion } from "@/lib/facturation-electronique/connexion";
import { decisionAcces } from "@/lib/facturation-electronique/ouverture";
import { NOM_TEMOIN, retirerTemoin } from "@/lib/facturation-electronique/temoin";
import { echangerCode, entrepriseCourante, ErreurPlateforme } from "@/lib/facturation-electronique/superpdp";

export const dynamic = "force-dynamic";

/**
 * Le retour d'OAuth — sur le DOMAINE RACINE.
 *
 * ── Pourquoi ici, et sans session ───────────────────────────────────────────
 *
 * La plateforme n'accepte qu'UNE adresse de retour, enregistrée à l'avance, et
 * chaque client vit sur son sous-domaine. Le retour arrive donc à la racine, où
 * le cookie de session — propre à l'hôte du client — n'existe pas.
 *
 * Ce qui authentifie cette requête, c'est l'ÉTAT — aléatoire, à usage unique,
 * valable dix minutes — ET le TÉMOIN posé dans le navigateur au moment du clic.
 * L'état seul ne suffirait pas : il voyage dans une URL, et une URL se
 * transmet ; qui relèverait le sien pourrait faire approuver le consentement
 * par un autre dirigeant et rattacher le compte de CELUI-LÀ à son propre
 * espace. Le témoin, lui, ne quitte pas le navigateur qui a cliqué.
 *
 * Aucun jeton ne passe par le navigateur : on l'échange ici, on le chiffre, et
 * l'on renvoie la personne sur SON espace avec un simple drapeau de résultat.
 */
function pageSimple(message: string, statut: number): NextResponse {
  const html = `<!doctype html><meta charset="utf-8"><title>Facturation électronique</title>
<body style="font:15px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.25rem;color:#1c1c1c">
<h1 style="font-size:1.1rem">Facturation électronique</h1><p>${message}</p></body>`;
  return new NextResponse(html, { status: statut, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const etat = q.get("state") ?? "";
  const code = q.get("code") ?? "";

  const temoin = request.cookies.get(NOM_TEMOIN)?.value ?? null;
  const contexte = etat ? await consommerEtat(etat, temoin) : null;
  if (!contexte) {
    const refus = pageSimple(
      "Ce lien de connexion a expiré, a déjà servi, ou n'a pas été ouvert depuis le navigateur qui l'a demandé. Retournez dans les paramètres de votre espace et relancez la connexion.",
      400,
    );
    refus.headers.set("Set-Cookie", retirerTemoin());
    return refus;
  }
  const retour = (resultat: string) => {
    const r = NextResponse.redirect(
      tenantUrl(contexte.site, `/settings/facturation-electronique?connexion=${resultat}`),
      302,
    );
    // Le témoin a servi : il ne doit pas rester dans le navigateur.
    r.headers.set("Set-Cookie", retirerTemoin());
    return r;
  };

  // La personne a refusé, ou la plateforme a signalé une erreur.
  if (!code) return retour(q.get("error") === "access_denied" ? "refusee" : "echec");

  try {
    // La garde de forfait vaut aussi ici : un lien ouvert avant une
    // rétrogradation ne doit pas connecter un espace sans ERP.
    const { rows } = await withTenant(contexte.tenantId, (tx) =>
      tx.query<{ plan: PlanId }>("SELECT plan FROM tenants WHERE id = $1", [contexte.tenantId]),
    );
    // …et l'ouverture progressive aussi : la liste a pu être resserrée entre-temps.
    const decision = rows[0] ? decisionAcces(rows[0].plan, contexte.tenantId) : "forfait";
    if (decision === "forfait") return retour("forfait");
    if (decision === "ferme") return retour("echec");

    const jetons = await echangerCode(code, contexte.verificateur);
    const entreprise = await entrepriseCourante(jetons.acces);
    await enregistrerConnexion({
      tenantId: contexte.tenantId,
      userId: contexte.userId,
      jetons,
      entreprise,
    });
    return retour("ok");
  } catch (err) {
    console.error(
      "[facturation-electronique] connexion impossible :",
      err instanceof Error ? err.message : err,
    );
    // ── Un compte que la plateforme n'a pas fini de vérifier ─────────────
    //
    // Tant que l'identité ou l'entreprise n'est pas vérifiée chez elle, la
    // plateforme répond 403 à tout — y compris à la lecture de l'entreprise
    // qui suit l'échange du code. Ce n'est pas une panne : c'est une attente,
    // et la personne doit savoir quoi attendre plutôt que réessayer en boucle.
    if (err instanceof ErreurPlateforme && err.statut === 403) return retour("verification");
    return retour("echec");
  }
}
