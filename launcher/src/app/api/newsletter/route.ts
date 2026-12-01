import { NextResponse, type NextRequest } from "next/server";
import { inscrire } from "@/lib/newsletter/depot";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";

/**
 * Inscription et désinscription à la lettre d'information — routes PUBLIQUES.
 *
 * ── Les deux seuls gestes ouverts sans compte ───────────────────────────────
 *
 * Tout le reste de la liste est réservé au super-administrateur. Ces deux-là ne
 * peuvent pas l'être : on s'inscrit depuis le site public, et l'obligation de se
 * connecter pour se DÉSINSCRIRE rendrait le retrait du consentement plus
 * difficile que son recueil — exactement ce que le RGPD interdit.
 *
 * ── La réponse ne dit jamais si l'adresse était connue ──────────────────────
 *
 * ⚠️  Sinon ce formulaire devient un ORACLE : n'importe qui pourrait vérifier
 *     si une adresse figure dans notre liste, ce qui est en soi une
 *     divulgation. La réponse est la même pour une nouvelle inscription, une
 *     réinscription, et une adresse déjà présente.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // ⚠️  Sans limite, ce formulaire est une machine à expédier : un script
  //     pourrait y verser des milliers d'adresses volées, chacune recevant
  //     ensuite nos lettres. C'est ce qui fait classer un domaine en
  //     indésirable, et cela emporterait les e-mails de tous nos clients.
  const limite = await enforceRateLimit("newsletter", callerIp(request));
  if (limite) return limite;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const email = typeof corps.email === "string" ? corps.email : "";
  const ok = await inscrire({
    email,
    source: "site",
    // Conservée comme PREUVE du consentement : en cas de contestation, il faut
    // pouvoir montrer quand et d'où l'adresse est arrivée. La charge de la
    // preuve pèse sur nous, pas sur la personne qui se plaint.
    ip: callerIp(request),
  });

  if (!ok) {
    // Le seul refus possible est une adresse malformée — ce que l'utilisateur
    // peut corriger, et qui ne révèle rien.
    return NextResponse.json({ error: "Cette adresse ne semble pas valide." }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
