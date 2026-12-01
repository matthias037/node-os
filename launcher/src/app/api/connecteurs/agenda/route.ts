import { after, NextResponse, type NextRequest } from "next/server";

import { SOURCES_PAR_DEFAUT, sourcesValides } from "@/config/connecteurs";
import { activerAbonnement, couperAbonnement, reglerSources, renouvelerLien } from "@/lib/agenda/abonnement";
import { etatAgenda } from "@/lib/agenda/etat";
import { etatsDesComptes } from "@/lib/agenda/etat-comptes";
import { reglerSourcesDuMiroir, sourcesDesMiroirs } from "@/lib/agenda/miroir-depot";
import { passeDuMiroir } from "@/lib/agenda/miroir-service";
import { requireSession } from "@/lib/auth/session";
import { FOURNISSEURS } from "@/lib/comptes-relies/fournisseurs";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/connecteurs/agenda — les quatre gestes de l'abonnement d'agenda.
 *
 * Ouverte à TOUTE personne connectée, et pas au seul Dirigeant : l'agenda est
 * celui de la personne, avec ses propres échéances. Elle ne règle que le sien —
 * l'identité vient de la session, jamais du corps de la requête.
 *
 * ── Les cases valent pour les DEUX chemins ──────────────────────────────────
 *
 * « Ce qui s'affiche dans mon agenda » se règle une fois, que les échéances y
 * arrivent par le lien d'abonnement ou par un compte relié (Microsoft 365,
 * Google). Le geste `sources` écrit donc partout où il y a quelque chose à régler : deux jeux de
 * cases pour une même question donneraient deux agendas qui ne disent pas la
 * même chose.
 *
 * ⚠️  Les sources demandées sont recoupées avec ce que la personne a le droit
 *     d'y mettre. Ce n'est qu'une politesse d'écran : la vraie frontière est
 *     refaite à chaque lecture du lien (`api/agenda/[jeton]`), puisqu'un droit
 *     peut être retiré après coup.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as { action?: unknown; sources?: unknown };
  const avant = await etatAgenda(session);
  const permises = new Set(avant.ouvertes.map((s) => s.cle));
  const choisies = sourcesValides(corps.sources).filter((s) => permises.has(s));

  switch (corps.action) {
    case "activer": {
      // Sans choix exprimé : ce qui est utile à tous, dans la limite du permis.
      const sources = Array.isArray(corps.sources) ? choisies : SOURCES_PAR_DEFAUT.filter((s) => permises.has(s));
      await activerAbonnement(session.tenantId, session.userId, sources);
      break;
    }
    case "sources": {
      const miroirs = (await sourcesDesMiroirs(session.tenantId, session.userId)) !== null;
      if (!avant.abonnement && !miroirs) return NextResponse.json({ error: "abonnement_absent" }, { status: 409 });
      if (avant.abonnement) await reglerSources(session.tenantId, session.userId, choisies);
      if (miroirs) {
        await reglerSourcesDuMiroir(session.tenantId, session.userId, choisies);
        // Les agendas reliés suivent dans la foulée, sans attendre la passe
        // suivante. Une passe pour un fournisseur où rien n'est relié ne fait rien.
        after(async () => {
          for (const fournisseur of FOURNISSEURS) {
            await passeDuMiroir(session.tenantId, session.userId, fournisseur).catch((err: unknown) =>
              console.error(`[agenda] miroir ${fournisseur} non mis à jour`, err),
            );
          }
        });
      }
      break;
    }
    case "renouveler":
      if (!avant.abonnement?.actif) return NextResponse.json({ error: "abonnement_absent" }, { status: 409 });
      await renouvelerLien(session.tenantId, session.userId);
      break;
    case "couper":
      await couperAbonnement(session.tenantId, session.userId);
      break;
    default:
      return NextResponse.json({ error: "action_inconnue" }, { status: 400 });
  }

  return NextResponse.json({ ok: true, agenda: await etatAgenda(session), comptes: await etatsDesComptes(session) });
}
