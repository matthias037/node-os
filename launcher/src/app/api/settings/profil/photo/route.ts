import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { analyserDataUrl, versionPhoto } from "@/lib/compte/photo";

/**
 * La photo de profil.
 *
 *   GET    /api/settings/profil/photo[?u=<id>]  — la sienne, ou celle d'un
 *          collègue de la MÊME entreprise (la RLS de `users` ne laisse rien
 *          voir d'autre) ; 404 sans photo.
 *   PUT    { image: "data:image/jpeg;base64,…" } — la remplace.
 *   DELETE — la retire.
 *
 * ── Ce que le serveur vérifie lui-même ──────────────────────────────────────
 *
 * Le type est relu dans les premiers octets, la taille est bornée. Un fichier
 * déclaré « image/png » dont la signature dit autre chose est refusé : ce qui
 * est servi ensuite avec un `Content-Type` d'image doit EN ÊTRE une.
 */
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const demande = request.nextUrl.searchParams.get("u");
  const cible = demande && UUID.test(demande) ? demande : session.userId;

  const { rows } = await withTenant(session.tenantId, (tx) =>
    tx.query<{ avatar: Buffer | null; avatar_type: string | null; avatar_modifie_le: Date | null }>(
      "SELECT avatar, avatar_type, avatar_modifie_le FROM users WHERE id = $1",
      [cible],
    ),
  );
  const ligne = rows[0];
  if (!ligne?.avatar || !ligne.avatar_type) {
    // Mise en cache courte, même en absence : le menu la demande à chaque
    // page, et une personne sans photo ne doit pas coûter une requête à chacune.
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-cache" },
    });
  }

  const version = versionPhoto(ligne.avatar_modifie_le) ?? "0";
  const etag = `"${cible}-${version}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag } });
  }
  return new NextResponse(new Uint8Array(ligne.avatar), {
    status: 200,
    headers: {
      "Content-Type": ligne.avatar_type,
      "Content-Length": String(ligne.avatar.length),
      // `no-cache` et non « un an » : le menu demande la photo SANS version au
      // chargement (il ne la connaît pas encore). Le navigateur revalide donc
      // à chaque page — un 304 de quelques octets — et une photo changée
      // n'est jamais servie périmée.
      "Cache-Control": "private, no-cache",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function PUT(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  let corps: { image?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const photo = analyserDataUrl(corps.image);
  if (!photo) {
    return NextResponse.json(
      { error: "Choisissez une image JPEG, PNG ou WebP de moins de 300 Ko." },
      { status: 400 },
    );
  }

  const { rows } = await withTenant(session.tenantId, (tx) =>
    tx.query<{ avatar_modifie_le: Date }>(
      `UPDATE users
          SET avatar = $2, avatar_type = $3, avatar_modifie_le = now(), updated_at = now()
        WHERE id = $1
        RETURNING avatar_modifie_le`,
      [session.userId, Buffer.from(photo.octets), photo.type],
    ),
  );
  return NextResponse.json({ version: versionPhoto(rows[0]?.avatar_modifie_le) });
}

export async function DELETE() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  await withTenant(session.tenantId, (tx) =>
    tx.query(
      `UPDATE users
          SET avatar = NULL, avatar_type = NULL, avatar_modifie_le = NULL, updated_at = now()
        WHERE id = $1`,
      [session.userId],
    ),
  );
  return NextResponse.json({ version: null });
}
