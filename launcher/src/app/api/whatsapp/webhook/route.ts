import { NextResponse, type NextRequest } from "next/server";

import { defiDeBranchement, lireNotification, signatureValable } from "@/lib/connecteurs/whatsapp/notification";
import { traiterEtat, traiterMessage } from "@/lib/connecteurs/whatsapp/reception";
import { reglagesWhatsApp } from "@/lib/connecteurs/whatsapp/reglages";
import { receptionReelle } from "@/lib/connecteurs/whatsapp/service";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { callerIp, consumeRateLimit, rateLimitExceeded } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * L'adresse où WhatsApp nous écrit — celle que l'exploitant déclare chez Meta.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA SEULE ROUTE DE NØDE OS QUI INSCRIT QUELQU'UN SANS SESSION
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Meta l'appelle depuis Internet. Ce qu'elle reçoit fait naître un canal (un
 * code d'invitation), en coupe (un « STOP »), ou change ce que l'écran dit d'un
 * message (un état de remise). Tout repose donc sur une seule garde : la
 * SIGNATURE du corps, calculée avec le secret de notre application Meta. Rien
 * n'est lu d'un corps dont la signature ne vaut pas.
 *
 * ── Ne JAMAIS répondre 429, à personne ──────────────────────────────────────
 *
 * ⚠️  Le pare-feu du serveur bannit, pour des heures, une adresse qui reçoit
 *     quelques réponses 429 (`ops/fail2ban`). Meta envoie par rafales, depuis
 *     peu d'adresses. Et « une signature fausse ne vient pas de Meta » n'est
 *     vrai que tant que NOTRE secret est le bon : mal saisi, il rendrait faux
 *     chaque appel de Meta — un 429 bannirait alors ses adresses, et le secret
 *     corrigé, nous ne recevrions toujours aucun « STOP ».
 *
 *     La route compte donc les signatures fausses, par adresse, et au-delà de
 *     la limite elle répond 403 SANS LIRE LE CORPS : c'est notre processeur
 *     qu'elle protège (un corps peut peser trois mégaoctets), pas le pare-feu
 *     qu'elle déclenche.
 *
 * ── Répondre 200, ou laisser Meta réessayer ─────────────────────────────────
 *
 * Une notification traitée reçoit 200. Si le traitement échoue en route (la
 * base ne répond pas), l'erreur remonte : Meta réessaie, pendant plusieurs
 * jours. Chaque traitement supporte d'être rejoué — une invitation ne sert
 * qu'une fois, un état n'avance que dans un sens (`depot.ts`).
 *
 * ── Tant que rien n'est réglé ───────────────────────────────────────────────
 *
 * Sans les cinq réglages, la route répond qu'elle n'existe pas : ni branchement,
 * ni réception.
 */

/** Meta annonce des corps de 3 Mo au plus. */
const CORPS_MAX = 3_500_000;

const introuvable = () => NextResponse.json({ error: "not_found" }, { status: 404 });

/** Le branchement : Meta appelle une fois, avec le mot convenu, et attend qu'on lui rende sa valeur. */
export async function GET(request: NextRequest) {
  const reglages = reglagesWhatsApp();
  if (!reglages) return introuvable();

  const defi = defiDeBranchement(request.nextUrl.searchParams, reglages.verification);
  if (defi === null) return NextResponse.json({ error: "refuse" }, { status: 403 });

  // Du texte brut, jamais du HTML : ce qu'on rend vient de l'adresse appelée.
  return new NextResponse(defi, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

export async function POST(request: NextRequest) {
  const reglages = reglagesWhatsApp();
  if (!reglages) return introuvable();

  // Une adresse qui vient de présenter vingt signatures fausses n'est plus
  // écoutée pendant cinq minutes — avant même que son corps soit lu.
  const adresse = callerIp(request);
  if (await rateLimitExceeded("whatsappSignature", adresse)) {
    return NextResponse.json({ error: "signature_refusee" }, { status: 403 });
  }

  if (Number(request.headers.get("content-length") ?? "0") > CORPS_MAX) {
    return NextResponse.json({ error: "trop_grand" }, { status: 413 });
  }
  // ⚠️  Les OCTETS, pas le texte : la signature porte sur eux.
  const octets = new Uint8Array(await request.arrayBuffer());
  if (octets.byteLength > CORPS_MAX) return NextResponse.json({ error: "trop_grand" }, { status: 413 });

  if (!signatureValable(octets, request.headers.get("x-hub-signature-256"), reglages.secret)) {
    // Compté, jamais puni d'un 429 : voir l'en-tête.
    await consumeRateLimit("whatsappSignature", adresse);
    return NextResponse.json({ error: "signature_refusee" }, { status: 401 });
  }

  // Retrouver l'entreprise d'un message demande la lecture en travers : sans
  // elle, mieux vaut que Meta réessaie plus tard que d'acquitter sans rien faire.
  if (!isAdminDbConfigured()) {
    console.error("[whatsapp] DATABASE_URL_ADMIN absent : aucune notification n'est traitée.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  let corps: unknown;
  try {
    corps = JSON.parse(new TextDecoder().decode(octets));
  } catch {
    // Signé par Meta mais illisible : le redemander ne le rendra pas lisible.
    console.error("[whatsapp] notification signée mais illisible, acquittée sans traitement");
    return NextResponse.json({ recu: true });
  }

  const notification = lireNotification(corps, reglages.numeroId);
  const moyens = receptionReelle();
  const maintenant = new Date();

  const issues: Record<string, number> = {};
  for (const message of notification.messages) {
    const issue = await traiterMessage(message, moyens);
    issues[issue] = (issues[issue] ?? 0) + 1;
  }
  for (const etat of notification.etats) await traiterEtat(etat, moyens, maintenant);

  // Un compte, jamais un numéro ni un texte : c'est tout ce que le journal garde d'un message reçu.
  if (notification.messages.length > 0) {
    console.log(`[whatsapp] ${notification.messages.length} message(s) reçu(s) : ${Object.entries(issues).map(([k, n]) => `${n} ${k}`).join(", ")}`);
  }
  return NextResponse.json({ recu: true });
}
