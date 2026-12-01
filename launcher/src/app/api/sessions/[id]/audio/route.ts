import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { AUDIO_MIMES, AUDIO_TAILLE_MAX } from "@/config/sessions";
import {
  audioDeSession,
  consignerAcces,
  ecrireAudio,
  enregistrerAudio,
  lirePlageAudio,
  lireSession,
  tailleAudio,
} from "@/lib/sessions/depot";
import { ouvreUneTrace, plageDemandee } from "@/lib/sessions/plage";

/**
 * Audio d'une session : dépôt et relecture.
 *
 * ── Pourquoi le fichier ne transite pas par un stockage public ──────────────
 *
 * Un enregistrement de réunion contient des paroles de personnes identifiables.
 * Il est servi par CETTE route, derrière la session : une URL signée ou un
 * bucket public serait un lien qui circule et qu'on ne reprend plus.
 */
export const dynamic = "force-dynamic";

/** Le corps est un fichier : Next doit renoncer à l'analyser lui-même. */
export const maxDuration = 60;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;
  const { tenantId } = guard.session;
  const acces = { userId: guard.session.userId, isManager: guard.session.isManager };
  const { id } = await params;

  // La session doit exister DANS CE TENANT et être accessible à cette personne.
  const session = await lireSession(tenantId, acces, id);
  if (!session) {
    return NextResponse.json({ error: "Session introuvable." }, { status: 404 });
  }

  let fichier: File | null = null;
  try {
    const form = await request.formData();
    const brut = form.get("audio");
    if (brut instanceof File) fichier = brut;
  } catch {
    return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
  }

  if (!fichier) {
    return NextResponse.json({ error: "Aucun fichier audio reçu." }, { status: 400 });
  }

  // Le type MIME vient du navigateur : il ne prouve rien, mais une liste fermée
  // évite d'écrire n'importe quoi sur notre volume avant que Voxtral ne refuse.
  const mime = (fichier.type || "").split(";")[0].trim().toLowerCase();
  if (!(AUDIO_MIMES as readonly string[]).includes(mime)) {
    return NextResponse.json(
      { error: `Format audio non pris en charge (${mime || "inconnu"}).` },
      { status: 415 },
    );
  }

  if (fichier.size > AUDIO_TAILLE_MAX) {
    const mo = Math.round(AUDIO_TAILLE_MAX / 1024 / 1024);
    return NextResponse.json(
      {
        error: `Fichier trop volumineux (limite ${mo} Mo). Découpez l'enregistrement.`,
      },
      { status: 413 },
    );
  }

  if (fichier.size === 0) {
    return NextResponse.json(
      { error: "L'enregistrement est vide. Vérifiez votre micro." },
      { status: 400 },
    );
  }

  const contenu = Buffer.from(await fichier.arrayBuffer());
  const chemin = await ecrireAudio(tenantId, id, contenu, mime);

  await enregistrerAudio({
    tenantId,
    acces,
    id,
    chemin,
    mime,
    octets: contenu.length,
  });

  return NextResponse.json({ ok: true, octets: contenu.length });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireFeature("sessions");
  if (!guard.ok) return guard.response;
  const { id } = await params;

  // ⚠️  UNE seule requête, et la garde est DEDANS. L'ancien code lisait la
  //     session puis rappelait `cheminAudio`, qui n'avait aucun prédicat : la
  //     route n'était correcte que parce que l'appel précédent l'était. Un
  //     couplage invisible que le premier « on économise une requête »
  //     aurait détruit, ouvrant l'audio de toutes les sessions privées.
  const acces = { userId: guard.session.userId, isManager: guard.session.isManager };
  const audio = await audioDeSession(guard.session.tenantId, acces, id);
  if (!audio) {
    return NextResponse.json({ error: "Aucun audio pour cette session." }, { status: 404 });
  }

  // ── La plage demandée ─────────────────────────────────────────────────────
  //
  // Un lecteur ne télécharge pas un enregistrement d'un trait : il en demande
  // le début, puis — quand on se place plus loin — la partie qui commence là.
  // Voir `lib/sessions/plage.ts` pour ce que cela corrige.
  let taille: number;
  try {
    taille = await tailleAudio(audio.chemin);
  } catch (err) {
    console.error("[sessions] audio illisible", err);
    return NextResponse.json(
      { error: "Enregistrement introuvable sur le serveur." },
      { status: 410 },
    );
  }
  const plage = plageDemandee(request.headers.get("range"), taille);

  // ⚠️  Écouter est plus intrusif que lire : l'audio porte le ton, les
  //     hésitations, et tout ce qui n'est pas passé au compte-rendu. Un
  //     Dirigeant qui écoute ce qu'il n'a pas enregistré laisse une trace.
  //
  // ⚠️  Le titre vient de `audioDeSession`, pas d'une seconde lecture. Un
  //     `lireSession` ici ramènerait la transcription, les segments horodatés
  //     et le rapport ENTIERS — plusieurs mégaoctets — pour lire deux chaînes,
  //     et défairait exactement ce que la scission des projections avait gagné.
  //
  // ⚠️  UNE trace par écoute, pas une par morceau — mais TOUTE demande compte,
  //     quelle que soit sa plage : voir `ouvreUneTrace`.
  if (
    guard.session.isManager &&
    audio.userId !== acces.userId &&
    ouvreUneTrace(`${acces.userId}:${id}`)
  ) {
    void consignerAcces({
      tenantId: guard.session.tenantId,
      sessionId: id,
      titre: audio.titre,
      userId: acces.userId,
      auteur: guard.session.fullName ?? null,
      geste: "ecoute_dirigeant",
    });
  }

  const commun = {
    "Content-Type": audio.mime ?? "application/octet-stream",
    // Annoncé à CHAQUE réponse : c'est ce qui autorise le lecteur à se placer.
    "Accept-Ranges": "bytes",
    // Jamais en cache partagé : le fichier est propre à un client.
    "Cache-Control": "private, no-store",
  };

  if (plage === "insatisfiable") {
    return new NextResponse(null, {
      status: 416,
      headers: { ...commun, "Content-Range": `bytes */${taille}` },
    });
  }

  try {
    const debut = plage?.debut ?? 0;
    const fin = plage?.fin ?? taille - 1;
    const contenu = await lirePlageAudio(audio.chemin, debut, fin);
    return new NextResponse(new Uint8Array(contenu), {
      status: plage ? 206 : 200,
      headers: {
        ...commun,
        "Content-Length": String(contenu.length),
        ...(plage ? { "Content-Range": `bytes ${debut}-${debut + contenu.length - 1}/${taille}` } : {}),
      },
    });
  } catch (err) {
    console.error("[sessions] audio illisible", err);
    return NextResponse.json(
      { error: "Enregistrement introuvable sur le serveur." },
      { status: 410 },
    );
  }
}
