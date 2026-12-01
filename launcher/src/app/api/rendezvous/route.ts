import { NextResponse, type NextRequest } from "next/server";

import { phraseDArret, phraseDeMiseEnPlace } from "@/config/rendezvous";
import { etatsDesComptes } from "@/lib/agenda/etat-comptes";
import { cesserLaLecture, comptesEtDemandes, demanderLaLecture } from "@/lib/agenda/rendezvous-depot";
import { etatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { vosRendezVous } from "@/lib/agenda/rendezvous-lecture";
import { lecturePermise, porteQueLaLecture, rendezVousOuvertsA } from "@/lib/agenda/rendezvous-ouverture";
import { requireSession } from "@/lib/auth/session";
import { compteDe, delierCompte } from "@/lib/comptes-relies/depot";
import { RACCORDS, estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Jamais gardé par un navigateur ni par un intermédiaire : ce sont les rendez-vous de quelqu'un. */
const SANS_GARDE = { "Cache-Control": "no-store, private" };

/**
 * GET /api/rendezvous — les rendez-vous de la personne connectée, pour
 * aujourd'hui et demain, lus MAINTENANT dans ses agendas.
 *
 * ── À qui elle répond ───────────────────────────────────────────────────────
 *
 * À la personne de la session, pour ELLE : ni l'entreprise ni la personne ne
 * se choisissent dans l'adresse. Le Dirigeant n'y lit pas l'agenda d'un
 * salarié — il n'existe aucun paramètre pour le demander.
 *
 * ── Ce qu'elle ne fait pas ──────────────────────────────────────────────────
 *
 * ⚠️  Elle ne répond JAMAIS 429. L'accueil l'appelle à chaque ouverture, et le
 *     pare-feu du serveur bannit une adresse au vingtième 429 en cinq minutes
 *     (`lib/rate-limit.ts`). Passé la borne, elle répond 200 « patientez » :
 *     aucun agenda n'est interrogé, et personne n'est banni.
 *
 * ⚠️  Elle ne garde rien : ce qui est lu part dans la réponse, marquée
 *     `no-store`, et n'existe plus ici une fois envoyée.
 */
export async function GET() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("rendezvous", session.userId);
  if (!frein.allowed) return NextResponse.json({ patientez: frein.retryAfter }, { headers: SANS_GARDE });

  try {
    return NextResponse.json(await vosRendezVous(session), { headers: SANS_GARDE });
  } catch (err) {
    // Le nom de l'erreur, jamais son contenu : rien d'un agenda ne doit finir dans un journal.
    console.error("[rendezvous] lecture interrompue", err instanceof Error ? err.name : "erreur");
    return NextResponse.json({ error: "indisponible", message: "Vos rendez-vous n'ont pas pu être lus pour l'instant." }, { status: 503, headers: SANS_GARDE });
  }
}

/**
 * POST /api/rendezvous — les deux gestes de la personne sur la lecture de SES
 * rendez-vous :
 *
 *   • `lire`          elle la demande, chez un fournisseur où son compte porte
 *                     déjà de quoi lire — et la première lecture a lieu avant
 *                     de répondre : la réponse dit ce qui a été lu ;
 *   • `ne_plus_lire`  elle la retire. Si son compte ne servait qu'à cela, il est
 *                     délié, jetons détruits, et révoqué chez le fournisseur
 *                     quand celui-ci le permet.
 *
 * Quand le compte ne porte pas encore de quoi lire, ce n'est pas ici : la
 * personne passe par le fournisseur (`GET /api/rendezvous/<fournisseur>/relier`).
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as { action?: unknown; fournisseur?: unknown };
  const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });
  const fournisseur = corps.fournisseur;
  if (!estUnFournisseur(fournisseur)) return refus(404, "fournisseur_inconnu", "Ce fournisseur n'existe pas.");
  const { nom } = RACCORDS[fournisseur];

  let message: string;
  let ton: "ok" | "erreur" = "ok";

  switch (corps.action) {
    case "lire": {
      if (!(await rendezVousOuvertsA(fournisseur, session.tenantId))) {
        return refus(403, "lecture_fermee", "L'affichage de vos rendez-vous n'est pas ouvert à votre espace.");
      }
      const compte = await compteDe(session.tenantId, session.userId, fournisseur);
      if (!compte) return refus(409, "compte_absent", `Reliez d'abord votre compte ${nom}.`);
      if (compte.rompue) return refus(409, "liaison_rompue", compte.erreur ?? `La liaison de votre compte ${nom} est à refaire.`);
      // ⚠️  La demande ne vaut que si le compte porte de quoi lire : sans cela,
      //     l'écran dirait « en place » au-dessus d'un accueil qui ne lirait rien.
      if (!lecturePermise(fournisseur, compte.portees)) {
        return refus(409, "autorisation_manquante", `Votre compte ${nom} n'a pas encore l'autorisation de lire votre agenda.`);
      }
      await demanderLaLecture(session.tenantId, session.userId, fournisseur);
      // La preuve, tout de suite : la réponse dit ce qui vient d'être lu.
      const lu = await vosRendezVous(session).catch(() => null);
      ({ ton, texte: message } = phraseDeMiseEnPlace(fournisseur, lu?.agendas.find((a) => a.fournisseur === fournisseur)));
      break;
    }
    case "ne_plus_lire": {
      // Volontairement PAS fermé par le réglage d'ouverture : si la fonction
      // était refermée à un espace, chacun doit pouvoir retirer sa demande.
      const avant = (await comptesEtDemandes(session.tenantId, session.userId)).find((c) => c.fournisseur === fournisseur);
      await cesserLaLecture(session.tenantId, session.userId, fournisseur);
      // Un compte qui ne servait qu'à cela n'a plus de raison d'être relié :
      // garder un jeton capable de lire un agenda qu'on a promis de ne plus
      // lire, ce serait tenir la promesse à moitié.
      const delie = Boolean(avant && !avant.employe && porteQueLaLecture(fournisseur, avant.portees));
      if (delie) {
        const retire = await delierCompte(session.tenantId, session.userId, fournisseur);
        const revoquer = LIAISONS[fournisseur].revoquer;
        if (revoquer && retire?.rafraichissement) await revoquer(retire.rafraichissement).catch(() => false);
      }
      message = phraseDArret(fournisseur, delie);
      break;
    }
    default:
      return refus(400, "action_inconnue", "Ce geste n'existe pas.");
  }

  // Les deux états : cesser la lecture peut délier le compte, et le panneau de
  // l'agenda doit le dire au même instant.
  const [rendezvous, comptes] = await Promise.all([etatDesRendezVous(session), etatsDesComptes(session)]);
  return NextResponse.json({ ok: true, message, ton, rendezvous, comptes });
}
