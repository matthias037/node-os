import { NextResponse, type NextRequest } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { RefusDeDocument, deposer, etatDesDocuments } from "@/lib/documents-entreprise/service";
import { TAILLE_MAX } from "@/lib/documents-entreprise/regles";

/**
 * GET  /api/ia/documents — les documents de l'entreprise, et le quota.
 * POST /api/ia/documents — dépose UN document (formulaire `fichier`, et `tiers`
 *                          « oui » / « non » : écrit par un tiers — absent, le
 *                          défaut de sa nature).
 *
 * Qui peut quoi, et pourquoi : `lib/documents-entreprise/service.ts`.
 *
 * ⚠️  Le dépôt est un formulaire, pas du JSON : un fichier de 20 Mo en base64
 *     en pèserait 27, et serait entièrement décodé en mémoire avant d'être
 *     refusé.
 */

const refus = (err: unknown) => {
  if (err instanceof RefusDeDocument) {
    return NextResponse.json({ error: "document_refuse", message: err.message }, { status: err.status });
  }
  throw err;
};

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  try {
    return NextResponse.json(await etatDesDocuments(guard.session));
  } catch (err) {
    return refus(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  // La taille annoncée d'abord : inutile de recevoir 200 Mo pour les refuser.
  const annonce = Number(request.headers.get("content-length") ?? 0);
  if (annonce > TAILLE_MAX + 64 * 1024) {
    return NextResponse.json({ error: "document_refuse", message: "Le fichier dépasse 20 Mo." }, { status: 413 });
  }

  let fichier: FormDataEntryValue | null;
  let tiers: boolean | undefined;
  let dossierId: string | null = null;
  try {
    const formulaire = await request.formData();
    fichier = formulaire.get("fichier");
    const coche = formulaire.get("tiers");
    tiers = coche === "oui" ? true : coche === "non" ? false : undefined;
    // Le dossier où ranger le document (095) ; absent : la racine.
    const dossier = formulaire.get("dossier");
    dossierId = typeof dossier === "string" && /^[0-9a-f-]{36}$/i.test(dossier) ? dossier : null;
  } catch {
    return NextResponse.json({ error: "document_refuse", message: "Le fichier n'a pas été reçu." }, { status: 400 });
  }
  if (!(fichier instanceof File)) {
    return NextResponse.json({ error: "document_refuse", message: "Aucun fichier reçu." }, { status: 400 });
  }

  try {
    const document = await deposer(guard.session, {
      nom: fichier.name,
      type: fichier.type,
      octets: Buffer.from(await fichier.arrayBuffer()),
      tiers,
      dossierId,
    });
    // 202 : déposé, pas encore lu — la lecture se fait après la réponse.
    return NextResponse.json({ document }, { status: 202 });
  } catch (err) {
    return refus(err);
  }
}
