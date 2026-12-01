import { after, NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { basculerSuivi, changerEtat, estEtat } from "@/lib/mail/marquage";
import { marquerLecture } from "@/lib/mail/lecture";
import { rangerDans } from "@/lib/mail/tri";
import { rangerDansDossier } from "@/lib/mail/dossiers";
import { estCategorie } from "@/lib/mail/tri-regles";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * Ranger sa boîte : déplacer des messages, poser une étoile, marquer lu ou non lu.
 *
 * ── Une seule route pour quatre gestes ──────────────────────────────────────
 *
 * Déplacer (corbeille, indésirables), suivre (l'étoile), ranger dans un onglet
 * de la réception, marquer lu ou non lu. Ils partagent tout ce qui compte — la session, le contrôle du droit de lire
 * les messages visés, et la forme de la réponse. Deux routes auraient dupliqué
 * ce contrôle, donc créé un endroit de plus où l'oublier.
 *
 * ── Aucune suppression, jamais ──────────────────────────────────────────────
 *
 * ⚠️  « Mettre à la corbeille » pose un ÉTAT. Rien n'est supprimé, ni chez nous
 *     ni chez l'hébergeur du client : nous ne relevons qu'INBOX et n'écrivons
 *     dans aucun dossier distant. Aucune route de ce module ne détruit un
 *     message, et ce n'est pas un manque — c'est le seul comportement qu'on
 *     puisse tenir sans faire perdre du courrier à quelqu'un.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const acces = { userId, isManager };

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  // ── Le suivi : un seul message, une bascule ───────────────────────────────
  if (corps.geste === "suivi") {
    const id = typeof corps.message === "string" ? corps.message.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "Message manquant." }, { status: 400 });
    }

    const r = await basculerSuivi(tenantId, acces, id);
    // `null` = hors de ses boîtes OU inexistant. On ne distingue pas : dire
    // « ce message existe mais pas pour vous » renseignerait déjà sur le
    // courrier d'un collègue.
    if (!r) {
      return NextResponse.json({ error: "Message introuvable." }, { status: 404 });
    }
    return NextResponse.json(r);
  }

  // ── La lecture : « marquer comme lu » ou « comme non lu », sur un lot ─────
  //
  // Un état PERSONNEL, comme l'étoile (migration 094) : les collègues qui
  // relèvent la même boîte ne le voient pas.
  if (corps.geste === "lecture") {
    if (typeof corps.lu !== "boolean") {
      return NextResponse.json({ error: "Attendu : lu = true ou false." }, { status: 400 });
    }
    const lot = Array.isArray(corps.messages)
      ? corps.messages.filter((v): v is string => typeof v === "string")
      : [];
    if (lot.length === 0) {
      return NextResponse.json({ error: "Aucun message désigné." }, { status: 400 });
    }
    return NextResponse.json(await marquerLecture(tenantId, acces, lot, corps.lu));
  }

  // ── La catégorie : ranger un lot dans un onglet de la réception ───────────
  if (corps.geste === "categorie") {
    if (!estCategorie(corps.categorie)) {
      return NextResponse.json({ error: "Catégorie inconnue." }, { status: 400 });
    }
    const lot = Array.isArray(corps.messages)
      ? corps.messages.filter((v): v is string => typeof v === "string")
      : [];
    if (lot.length === 0) {
      return NextResponse.json({ error: "Aucun message désigné." }, { status: 400 });
    }

    // Le geste déclenche jusqu'à deux cents écritures par expéditeur chez
    // Frappe, serveur partagé par tous les clients : bridé par personne.
    const trop = await enforceRateLimit("mailTri", userId);
    if (trop) return trop;

    try {
      const { suite, ...resultat } = await rangerDans(
        tenantId,
        acces,
        lot,
        corps.categorie,
        corps.memoriser === true,
      );
      // Les AUTRES messages des mêmes expéditeurs suivent après la réponse : le
      // clic n'attend pas deux cents étiquettes.
      if (suite) {
        after(() =>
          suite().catch((err) => console.error("[mail-tri] reclassement d'un expéditeur interrompu", err)),
        );
      }
      return NextResponse.json(resultat);
    } catch (err) {
      // Une panne de Frappe ou de la base rendait une 500 sans corps : l'écran
      // affichait « Unexpected end of JSON input ». On dit ce qui s'est passé —
      // et que le rangement a pu être fait en partie.
      console.error("[mail-tri] rangement interrompu", err);
      return NextResponse.json(
        { error: "Le serveur de messagerie n'a pas répondu. Le rangement a pu être fait en partie : rechargez la liste." },
        { status: 502 },
      );
    }
  }

  // ── Ranger dans un dossier, ou l'en sortir (`dossier: null`) — 18/10/2026 ──
  if (corps.geste === "dossier") {
    const lot = Array.isArray(corps.messages)
      ? corps.messages.filter((v): v is string => typeof v === "string")
      : [];
    const dossier = typeof corps.dossier === "string" && corps.dossier ? corps.dossier : null;
    const trop = await enforceRateLimit("mailTri", userId);
    if (trop) return trop;
    try {
      const r = await rangerDansDossier(tenantId, acces, lot, dossier);
      if ("erreur" in r) return NextResponse.json({ error: r.erreur }, { status: r.statut });
      return NextResponse.json(r);
    } catch (err) {
      console.error("[mail-dossiers] rangement interrompu", err);
      return NextResponse.json(
        { error: "Le serveur de messagerie n'a pas répondu. Le rangement a pu être fait en partie : rechargez la liste." },
        { status: 502 },
      );
    }
  }

  // ── L'état : un lot de messages ───────────────────────────────────────────
  if (!estEtat(corps.etat)) {
    return NextResponse.json(
      { error: "État inconnu. Attendu : Open, Trash ou Spam." },
      { status: 400 },
    );
  }

  const ids = Array.isArray(corps.messages)
    ? corps.messages.filter((v): v is string => typeof v === "string")
    : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "Aucun message désigné." }, { status: 400 });
  }

  const { faits, ignores } = await changerEtat(tenantId, acces, ids, corps.etat);

  // ⚠️  On rend les DEUX nombres, et l'écran les dit. Annoncer « 20 messages
  //     déplacés » quand trois l'ont été laisserait l'utilisateur croire sa
  //     boîte rangée — et il ne s'en apercevrait qu'en la rouvrant.
  return NextResponse.json({ faits, ignores });
}
