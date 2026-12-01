import { createHash } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";

import { sourcesOuvertes } from "@/config/connecteurs";
import { lecteurDuLien, noterLecture } from "@/lib/agenda/abonnement";
import { lecteurDesEnregistres } from "@/lib/agenda/enregistres-depot";
import { calendrier } from "@/lib/agenda/ics";
import { lireJetonAgenda } from "@/lib/agenda/jeton";
import { lireAgenda } from "@/lib/agenda/lecture";
import { familleDuLecteur } from "@/lib/agenda/liens";
import { lecteurDuPlanning } from "@/lib/planning/depot";
import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import { consumeRateLimit } from "@/lib/rate-limit";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { tenantUrl } from "@/lib/tenancy/site-name";

export const dynamic = "force-dynamic";

/**
 * GET /api/agenda/<jeton>/agenda.ics — le calendrier d'une personne.
 *
 * ── La seule route du produit qu'on lit sans session ────────────────────────
 *
 * Google Agenda, Outlook et le Calendrier d'Apple relisent cette adresse depuis
 * leurs propres serveurs ou depuis un téléphone : ils n'ont ni cookie, ni
 * en-tête à présenter. L'adresse est donc le secret, et tout ce qui la rend
 * valable est revérifié à CHAQUE lecture :
 *
 *   • le sceau (le lien vient de nous) ;
 *   • la version (il n'a pas été renouvelé), l'abonnement (il n'a pas été
 *     coupé), le compte (la personne n'a pas été désactivée) ;
 *   • le forfait, le rôle et les écrans retirés par le Dirigeant — une source
 *     cochée hier et fermée aujourd'hui disparaît à la lecture suivante.
 *
 * ── Les réponses, et pourquoi elles diffèrent ───────────────────────────────
 *
 * ⚠️  404 pour un lien qui ne vaut rien, quelle qu'en soit la raison : rien à
 *     apprendre pour qui essaierait des adresses.
 *
 * ⚠️  503 quand Frappe ne répond pas — JAMAIS un calendrier vide. Un agenda
 *     remplace sa copie par ce qu'il lit : rendre « aucun événement » pendant
 *     une panne effacerait les échéances de tous les agendas abonnés.
 *
 * ⚠️  304 quand rien n'a changé : le calendrier est rendu à l'identique d'une
 *     lecture à l'autre (aucune heure courante dedans), son empreinte suffit.
 */

function introuvable(): NextResponse {
  return new NextResponse("Not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

async function servir(request: NextRequest, jeton: string, avecCorps: boolean): Promise<NextResponse> {
  let lu: ReturnType<typeof lireJetonAgenda>;
  try {
    lu = lireJetonAgenda(jeton);
  } catch (err) {
    // Clé de signature absente : aucun lien ne peut être vérifié.
    console.error("[agenda] vérification impossible", err);
    return new NextResponse(null, { status: 503, headers: { "Retry-After": "900" } });
  }
  if (!lu) return introuvable();

  // ── Trop de lectures : 503, et SURTOUT PAS 429 ────────────────────────────
  //
  // ⚠️  Le pare-feu du serveur bannit pour deux heures — puis de plus en plus
  //     longtemps — toute adresse qui reçoit vingt réponses 429 en cinq minutes
  //     (`ops/fail2ban`, jail « nodeos-abuse »). Or celui qui lit ce lien n'est
  //     pas un attaquant : c'est l'application d'agenda d'un client, depuis
  //     l'adresse de son bureau. Une application qui s'emballe et réessaie en
  //     boucle sur un refus ferait bannir TOUT le bureau, coupé de NØDE OS pour
  //     l'après-midi sans que personne comprenne pourquoi.
  //
  //     503 dit la même chose à l'agenda — « pas maintenant, revenez plus
  //     tard » — sans rien déclencher. Le frein reste entier : au-delà du
  //     plafond, Frappe n'est plus interrogé.
  const frein = await consumeRateLimit("agenda", lu.userId);
  if (!frein.allowed) {
    return new NextResponse(null, { status: 503, headers: { "Retry-After": String(frein.retryAfter) } });
  }

  let lecteur: Awaited<ReturnType<typeof lecteurDuLien>>;
  try {
    lecteur = await lecteurDuLien(lu.tenantId, lu.userId, lu.version);
  } catch (err) {
    // La base ne répond pas : on ne sait pas si le lien vaut encore. Ni 404 (le
    // lien est peut-être bon), ni calendrier vide — « revenez plus tard ».
    console.error("[agenda] lien invérifiable", err);
    return new NextResponse(null, { status: 503, headers: { "Retry-After": "900" } });
  }
  if (!lecteur) return introuvable();

  let texte: string;
  try {
    const retires = await ecransRetiresPour({
      tenantId: lu.tenantId,
      userId: lu.userId,
      isManager: lecteur.estDirigeant,
    });
    const ouvertes = new Set(
      sourcesOuvertes({ plan: lecteur.plan, estDirigeant: lecteur.estDirigeant, ecransRetires: retires }).map(
        (s) => s.cle,
      ),
    );

    const cible = await resolveTenantTarget(lu.tenantId);
    const { elements, ecartees } = await lireAgenda({
      lire: (doctype, params) => listDocsOnTarget(cible, doctype, params),
      courriel: lecteur.courriel,
      sources: lecteur.sources.filter((s) => ouvertes.has(s)),
      contexte: { domaine: lecteur.site, lienDe: (chemin) => tenantUrl(lecteur.site, chemin) },
      aujourdhui: horodatageFrappe().slice(0, 10),
      enregistres: lecteurDesEnregistres(lu.tenantId, lu.userId, {
        domaine: lecteur.site,
        lienDe: (chemin) => tenantUrl(lecteur.site, chemin),
      }),
      planning: lecteurDuPlanning(lu.tenantId, {
        domaine: lecteur.site,
        lienDe: (chemin) => tenantUrl(lecteur.site, chemin),
      }),
    });
    if (ecartees.length > 0) {
      console.error(`[agenda] ${lecteur.site} : source(s) refusée(s) par Frappe — ${ecartees.join(", ")}`);
    }

    texte = calendrier({
      nom: `NØDE OS — ${lecteur.entreprise}`,
      description: "Vos échéances NØDE OS. Mis à jour par votre agenda, à son rythme.",
      elements,
    });
  } catch (err) {
    console.error(`[agenda] ${lecteur.site} : lecture interrompue`, err);
    return new NextResponse(null, { status: 503, headers: { "Retry-After": "900" } });
  }

  after(() => noterLecture(lu.tenantId, lu.userId, familleDuLecteur(request.headers.get("user-agent"))));

  const empreinte = `"${createHash("sha256").update(texte).digest("base64url").slice(0, 27)}"`;
  const enTetes: Record<string, string> = {
    ETag: empreinte,
    // Le lien est personnel : aucun intermédiaire ne doit en garder une copie,
    // et l'agenda doit redemander à chaque fois — l'empreinte rend cela gratuit.
    "Cache-Control": "private, no-cache",
    "X-Robots-Tag": "noindex, nofollow",
  };

  if (request.headers.get("if-none-match") === empreinte) {
    return new NextResponse(null, { status: 304, headers: enTetes });
  }

  return new NextResponse(avecCorps ? texte : null, {
    status: 200,
    headers: {
      ...enTetes,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="node-os.ics"',
    },
  });
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ jeton: string }> }) {
  return servir(request, (await params).jeton, true);
}

/** Certains agendas interrogent d'abord sans demander le contenu. */
export async function HEAD(request: NextRequest, { params }: { params: Promise<{ jeton: string }> }) {
  return servir(request, (await params).jeton, false);
}
