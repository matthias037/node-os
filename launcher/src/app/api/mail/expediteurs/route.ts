import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { adressesExpedition } from "@/lib/mail/depot";

/**
 * Les adresses depuis lesquelles la personne connectée peut expédier.
 *
 * ── Pourquoi une route du launcher, et non une lecture directe de Frappe ────
 *
 * `boiteSortanteDe` interrogeait `Email Account` DEPUIS LE NAVIGATEUR, avec le
 * cookie du client. Frappe réserve ce doctype au System Manager : la requête
 * répondait donc 403 pour tout salarié, le `catch` rendait `null`, et le devis
 * partait de la boîte par défaut de l'entreprise — silencieusement, alors que
 * l'écran promet que le message part de l'adresse de l'utilisateur.
 *
 * Le défaut ne se voyait pas non plus en test : un Dirigeant, lui, EST System
 * Manager, et obtenait la bonne réponse.
 *
 * Ici la question est posée à notre registre, qui sait à qui appartient chaque
 * boîte — ce que Frappe ne sait pas, faute de champ pour le dire.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;

  const adresses = await adressesExpedition(tenantId, { userId, isManager });

  // ⚠️  Une liste vide veut dire « aucun envoi possible », et rien d'autre. Un
  //     drapeau `replisurDefaut` annonçait ici que Frappe prendrait sa boîte par
  //     défaut : c'était vrai avant que l'envoi passe par `api/mail/envoi`, qui
  //     EXIGE une boîte. L'écran promettait donc « l'adresse générale de votre
  //     espace », puis refusait au clic (relevé le 13/10/2026).
  return NextResponse.json({ adresses });
}
