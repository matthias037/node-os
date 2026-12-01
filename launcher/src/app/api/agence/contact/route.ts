import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { envoyerEmail, mailPret } from "@/lib/mail/mailer";
import {
  DESTINATAIRE,
  ECHEC_ENVOI,
  PAGE_CONTACT,
  cleDuVisiteur,
  lignesDuCourriel,
  lireDemandeAgence,
  messageDiscord,
  origineAdmise,
  pageDOrigine,
  webhookDiscord,
  type Champs,
} from "@/lib/agence/contact";

/**
 * POST /api/agence/contact — le formulaire de node-tech.eu (22/10/2026).
 *
 * Remplace `contact.php`, retiré de l'hébergement de node-tech.eu : voir
 * `lib/agence/contact.ts` pour le pourquoi et pour les gardes.
 *
 * Deux façons d'arriver :
 *   • par `contact.js` (fetch, `Accept: application/json`) : réponse JSON,
 *     lisible par la page grâce à `Access-Control-Allow-Origin` ;
 *   • sans script, par le navigateur : redirection vers la page de contact
 *     (succès), ou une courte page d'erreur.
 *
 * Un `FormData` sans en-tête maison est une requête « simple » : le navigateur
 * n'envoie pas de pré-vol OPTIONS. Il est quand même servi, au cas où.
 */

export const dynamic = "force-dynamic";

// Sel fixe de l'empreinte des adresses (limite de débit). Le changer remet les
// compteurs à zéro, rien de plus — ce n'est pas un secret.
const SEL_IP = "42a7532cd8a355fd54e94f851a533069";

function entetesCors(origine: string | null): Record<string, string> {
  return origine
    ? { "Access-Control-Allow-Origin": origine, Vary: "Origin", "Cache-Control": "no-store" }
    : { Vary: "Origin", "Cache-Control": "no-store" };
}

function echapper(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function repondre(veutJson: boolean, origine: string | null, statut: number, erreur?: string): Response {
  const entetes = entetesCors(origine);
  if (veutJson) {
    return NextResponse.json(erreur ? { ok: false, erreur } : { ok: true }, { status: statut, headers: entetes });
  }
  if (!erreur) {
    return NextResponse.redirect(`${PAGE_CONTACT}?envoye=1#envoye`, { status: 303, headers: entetes });
  }
  const page =
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex"><title>Message non envoyé — NØDE</title><link rel="stylesheet" href="https://node-tech.eu/assets/css/site.css"></head>' +
    '<body><main class="conteneur-texte juridique"><h1 class="tete-page-titre">Message non envoyé</h1>' +
    `<p class="intro">${echapper(erreur)}</p>` +
    '<p class="texte">Pour corriger votre message, utilisez le bouton Retour de votre navigateur : vos réponses y sont conservées.</p>' +
    `<p class="suite"><a class="lien-fleche" href="${PAGE_CONTACT}#formulaire">Recommencer avec un formulaire vide</a></p></main></body></html>`;
  return new Response(page, { status: statut, headers: { ...entetes, "Content-Type": "text/html; charset=UTF-8" } });
}

export async function OPTIONS(request: NextRequest) {
  const origine = origineAdmise(request.headers.get("origin"), null);
  return new Response(null, {
    status: 204,
    headers: { ...entetesCors(origine), "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Accept" },
  });
}

export async function POST(request: NextRequest) {
  const veutJson = (request.headers.get("accept") ?? "").toLowerCase().includes("application/json");
  const referer = request.headers.get("referer");

  // ── 1. Origine ──
  const origine = origineAdmise(request.headers.get("origin"), referer);
  if (!origine) return repondre(veutJson, null, 403, "Envoi refusé : il doit partir du formulaire de node-tech.eu.");

  let formulaire: FormData;
  try {
    formulaire = await request.formData();
  } catch {
    return repondre(veutJson, origine, 400, "Le formulaire n'a pas pu être lu.");
  }
  const champs: Champs = new Map();
  for (const [nom, valeur] of formulaire.entries()) {
    // Un fichier à la place d'un texte : tenu pour une valeur invalide.
    const texte = typeof valeur === "string" ? valeur : "\u0000fichier";
    champs.set(nom, [...(champs.get(nom) ?? []), texte]);
  }

  // ── 2. Robots, 3. validation ──
  const lecture = lireDemandeAgence(champs, Date.now());
  if (!lecture.ok && lecture.robot) return repondre(veutJson, origine, 200);
  if (!lecture.ok) return repondre(veutJson, origine, 422, lecture.erreur);
  const d = lecture.demande;

  // ── 4. Limite de débit, après la validation ──
  const limite = await enforceRateLimit("contact_agence", cleDuVisiteur(callerIp(request), SEL_IP));
  if (limite) {
    return repondre(
      veutJson,
      origine,
      429,
      "Trop d'envois depuis votre connexion. Réessayez dans une heure, ou écrivez directement à contact@node-tech.eu.",
    );
  }

  // ── 5. Le courriel ──
  if (!mailPret()) return repondre(veutJson, origine, 502, ECHEC_ENVOI);
  const maintenant = new Date();
  const lignes = lignesDuCourriel(d, maintenant, pageDOrigine(referer));
  const texte = lignes.join("\n");
  try {
    await envoyerEmail({
      famille: "notifications",
      destinataire: DESTINATAIRE,
      objet: "[node-tech.eu] Nouvelle demande de contact",
      texte,
      html: `<pre style="font-family:inherit;white-space:pre-wrap;">${echapper(texte)}</pre>`,
      repondreA: d.email,
    });
  } catch (err) {
    // Jamais le contenu : seulement la raison technique.
    console.error("[agence] courriel non parti :", err instanceof Error ? err.message : err);
    return repondre(veutJson, origine, 502, ECHEC_ENVOI);
  }

  // ── 6. #ventes, sans donnée personnelle ; une panne ne change rien au visiteur ──
  const webhook = webhookDiscord();
  if (webhook) {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(messageDiscord(d, maintenant)),
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
  }

  return repondre(veutJson, origine, 200);
}
