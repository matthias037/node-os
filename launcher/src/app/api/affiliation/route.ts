import { NextResponse } from "next/server";

/**
 * POST /api/affiliation — fermée le 25/11/2026.
 *
 * Le programme d'affiliation est retiré (demande de l'éditeur : « enlève
 * l'affiliation ») : NØDE OS ne se vend plus par abonnement, il n'y a donc plus
 * d'abonnement sur lequel verser une part. La route reste, pour répondre
 * clairement à un formulaire resté ouvert dans un navigateur, plutôt qu'un 404
 * muet. Les candidatures déjà reçues restent lisibles dans /admin/affiliation
 * jusqu'à leur purge (3 ans, `ops/purger-donnees-perimees.sh`).
 */

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    { error: "Le programme d'affiliation est fermé." },
    { status: 410 },
  );
}
