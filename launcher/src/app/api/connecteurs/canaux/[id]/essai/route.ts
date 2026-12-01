import { NextResponse, type NextRequest } from "next/server";

import { requireManager } from "@/lib/auth/session";
import { canalOuvert, canauxDe, espaceDe, noterResultat, signalerCanal } from "@/lib/connecteurs/depot";
import { poster } from "@/lib/connecteurs/envoi";
import { essayer, essayerWhatsApp } from "@/lib/connecteurs/passe";
import { envoyeurWhatsApp } from "@/lib/connecteurs/whatsapp/service";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { tenantUrl } from "@/lib/tenancy/site-name";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST — envoyer un message d'essai dans un canal existant.
 *
 * C'est la réponse à « est-ce que ça marche encore ? » : le Dirigeant clique,
 * regarde son salon, et lit ici ce que le service a répondu. Le résultat est
 * noté sur le canal, comme celui d'un envoi ordinaire.
 *
 * ── Un téléphone coupé ne reçoit PAS d'essai ────────────────────────────────
 *
 * ⚠️  Un salon coupé peut être essayé : c'est une adresse, et l'essai sert à
 *     savoir si elle répond de nouveau. Un canal WhatsApp coupé, lui, l'a
 *     peut-être été par la personne — elle a répondu « STOP ». Lui écrire
 *     « ceci est un essai » serait lui écrire après qu'elle a dit non.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  const { id } = await params;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const canal = UUID.test(id) ? await canalOuvert(session.tenantId, id) : null;
  if (!canal) {
    return NextResponse.json({ error: "canal_introuvable", message: "Ce canal n'existe plus." }, { status: 404 });
  }

  const espace = await espaceDe(session.tenantId);
  if (!espace) {
    return NextResponse.json(
      { error: "espace_indisponible", message: "Votre espace n'est pas encore prêt : réessayez dans un instant." },
      { status: 409 },
    );
  }

  const contexte = { espace: espace.nom, lienDe: (chemin: string) => tenantUrl(espace.site, chemin) };

  if (canal.genre === "whatsapp") {
    if (!canal.actif) {
      return NextResponse.json(
        { error: "canal_coupe", message: "Ce téléphone ne reçoit plus rien : aucun message ne lui est envoyé, pas même un essai." },
        { status: 409 },
      );
    }
    const essai = await essayerWhatsApp(envoyeurWhatsApp(session.tenantId), canal, contexte);
    // Un refus de NOTRE compte chez Meta est dit sur l'écran, sans être compté
    // contre le canal : même règle que dans la passe (`lib/connecteurs/passe.ts`).
    if (essai.succes || essai.origine === "destinataire") await noterResultat(session.tenantId, id, essai.succes, essai.detail);
    else await signalerCanal(session.tenantId, id, essai.detail);
    const canaux = await canauxDe(session.tenantId);
    return NextResponse.json({ ok: essai.succes, message: essai.detail, canal: canaux.find((c) => c.id === id) ?? null });
  }

  const essai = await essayer(poster, { ...canal, genre: canal.genre }, contexte, new Date());
  await noterResultat(session.tenantId, id, essai.succes, essai.detail);

  const canaux = await canauxDe(session.tenantId);
  return NextResponse.json({ ok: essai.succes, message: essai.detail, canal: canaux.find((c) => c.id === id) ?? null });
}
