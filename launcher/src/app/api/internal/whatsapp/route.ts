import { NextResponse, type NextRequest } from "next/server";

import { enforceInternalToken } from "@/lib/auth/internal-token";
import { declarer, diagnostic } from "@/lib/connecteurs/whatsapp/service";

export const dynamic = "force-dynamic";

/**
 * L'état de NOTRE branchement chez Meta, pour l'exploitant (`./ops/whatsapp.sh`).
 *
 *   GET   où en sont les réglages, le numéro expéditeur et le modèle de message ;
 *   POST  déclarer le modèle de message chez Meta (une fois).
 *
 * ⚠️  Rien d'un client ne sort d'ici : ni canal, ni numéro, ni compte de
 *     messages. Le jeton interne est partagé avec la plateforme d'agents,
 *     exposée sur Internet ; cette route ne rend que l'état de notre compte, et
 *     ne prend AUCUN paramètre — ce qu'elle déclare est écrit dans le code
 *     (`lib/connecteurs/whatsapp/modele.ts`), pas dans la requête.
 */
export async function GET(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;
  return NextResponse.json(await diagnostic());
}

export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;
  return NextResponse.json(await declarer());
}
