import { NextResponse, type NextRequest } from "next/server";

import { SOURCES_PAR_DEFAUT, sourcesValides } from "@/config/connecteurs";
import { etatAgenda } from "@/lib/agenda/etat";
import { etatsDesComptes } from "@/lib/agenda/etat-comptes";
import { AGENDAS } from "@/lib/agenda/fournisseurs-agenda";
import { activerMiroir, couperMiroir, miroirDe, reglerSourcesDuMiroir } from "@/lib/agenda/miroir-depot";
import { passeDuMiroir, retirerLesEcheances } from "@/lib/agenda/miroir-service";
import { sonderLAgenda, type EtapeDeSonde } from "@/lib/agenda/sonde";
import { requireSession } from "@/lib/auth/session";
import { LiaisonInutilisable, jetonValide } from "@/lib/comptes-relies/depot";
import { RACCORDS, estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { liaisonEnEssai } from "@/lib/comptes-relies/ouverture";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/comptes-agenda/<fournisseur>/agenda — les gestes de la personne sur
 * SON miroir d'agenda (Outlook ou Google Agenda).
 *
 *   • `activer`     le met (ou le remet) en service, et lance une passe ;
 *   • `maintenant`  lance une passe, sans attendre la prochaine ;
 *   • `couper`      l'arrête, et retire de l'agenda ce qu'il y a écrit ;
 *   • `sonde`       l'essai technique de la liaison, sur SON compte — réservé aux
 *                   espaces où la fonction est encore à l'essai.
 *
 * Ce qui s'y affiche se règle ailleurs, une fois pour tous les agendas de la
 * personne : `POST /api/connecteurs/agenda`, geste `sources`.
 *
 * ── La passe est faite ICI, avant de répondre ───────────────────────────────
 *
 * La personne vient de cliquer : elle doit lire le résultat de CE geste, pas
 * celui de la passe d'il y a cinq minutes. La réponse porte donc l'état d'après
 * la passe — la phrase, la date, le nombre d'échéances.
 *
 * ⚠️  Les sources demandées sont recoupées avec ce que la personne a le droit
 *     d'y mettre. Ce n'est qu'une politesse d'écran : la vraie frontière est
 *     refaite à chaque passe (`passeDuMiroir`), puisqu'un droit peut être retiré
 *     après coup.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ fournisseur: string }> }) {
  const { fournisseur } = await params;
  if (!estUnFournisseur(fournisseur)) return NextResponse.json({ error: "fournisseur_inconnu" }, { status: 404 });

  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as { action?: unknown; sources?: unknown };
  const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });
  const { nom, votreAgenda } = RACCORDS[fournisseur];

  // Couper reste possible même si la fonction a été refermée à l'espace.
  if (corps.action !== "couper" && !(await AGENDAS[fournisseur].ouvert(session.tenantId))) {
    return refus(403, "liaison_fermee", `La liaison ${nom} n'est pas ouverte à votre espace.`);
  }

  let message: string | undefined;
  let sonde: EtapeDeSonde[] | undefined;

  switch (corps.action) {
    case "activer": {
      const permises = new Set((await etatAgenda(session)).ouvertes.map((s) => s.cle));
      const sources = Array.isArray(corps.sources)
        ? sourcesValides(corps.sources).filter((s) => permises.has(s))
        : SOURCES_PAR_DEFAUT.filter((s) => permises.has(s));
      const miroir = await activerMiroir(session.tenantId, session.userId, fournisseur, sources);
      if (!miroir) return refus(409, "compte_absent", `Reliez d'abord votre compte ${nom}.`);
      // Rallumé avec d'autres cases : ce sont celles-ci qui valent, pour tous ses agendas.
      if (Array.isArray(corps.sources)) await reglerSourcesDuMiroir(session.tenantId, session.userId, sources);
      await passeDuMiroir(session.tenantId, session.userId, fournisseur);
      break;
    }
    case "maintenant":
      if (!(await miroirDe(session.tenantId, session.userId, fournisseur))?.actif) {
        return refus(409, "miroir_absent", `${votreAgenda.charAt(0).toUpperCase()}${votreAgenda.slice(1)} n'est pas tenu à jour pour l'instant.`);
      }
      await passeDuMiroir(session.tenantId, session.userId, fournisseur);
      break;
    case "couper": {
      await couperMiroir(session.tenantId, session.userId, fournisseur);
      const retirees = await retirerLesEcheances(session.tenantId, session.userId, fournisseur);
      message = retirees
        ? `La mise à jour est arrêtée, et vos échéances ont été retirées de ${votreAgenda}.`
        : `La mise à jour est arrêtée. Des échéances sont restées dans le calendrier « NØDE OS » de ${votreAgenda} : vous pouvez le supprimer à la main.`;
      break;
    }
    case "sonde": {
      // L'outil de qui éprouve la fonction avant de l'ouvrir : jamais proposé à
      // un espace que seule l'étoile a ouvert.
      if (!liaisonEnEssai(fournisseur, session.tenantId)) return refus(403, "sonde_fermee", "Cet essai n'est pas proposé à votre espace.");
      try {
        const maintenant = new Date();
        const { jeton } = await jetonValide(session.tenantId, session.userId, fournisseur, maintenant);
        sonde = await sonderLAgenda(AGENDAS[fournisseur].distant(jeton), nom, maintenant);
      } catch (err) {
        if (err instanceof LiaisonInutilisable) return refus(409, "liaison_inutilisable", err.message);
        throw err;
      }
      break;
    }
    default:
      return refus(400, "action_inconnue", "Ce geste n'existe pas.");
  }

  return NextResponse.json({ ok: true, message, sonde, comptes: await etatsDesComptes(session) });
}
