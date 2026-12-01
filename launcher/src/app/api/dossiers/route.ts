import { NextResponse, type NextRequest } from "next/server";

import { phraseDArret, phraseDuGeste, phraseDuParcours, type RefusDeParcours } from "@/config/dossiers";
import { etatsDesComptes } from "@/lib/agenda/etat-comptes";
import { requireSession } from "@/lib/auth/session";
import { delierCompte } from "@/lib/comptes-relies/depot";
import { RACCORDS, estUnFournisseur } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { DOSSIERS_MAX, comptesEtDossiers, fermerDossier, fermerLesDossiers } from "@/lib/dossiers/depot";
import { etatDesDossiers } from "@/lib/dossiers/etat";
import { dossiersOuvertsA, porteQueLesDossiers } from "@/lib/dossiers/ouverture";
import { RefusDesDossiers, ouvrir } from "@/lib/dossiers/service";
import { consumeRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/dossiers — les trois gestes de la personne sur les dossiers qu'elle
 * ouvre à SON assistant :
 *
 *   • `ouvrir`        elle coche un dossier de son stockage. Il est relu chez
 *                     le fournisseur avant d'être enregistré : c'est ce qui
 *                     prouve qu'il existe chez elle, et ce qui donne son nom ;
 *   • `fermer`        elle en décoche un. Plus rien n'y est lu dès cet instant ;
 *   • `ne_plus_lire`  elle les referme tous. Si son compte ne servait qu'à cela,
 *                     il est délié, jetons détruits, et révoqué chez le
 *                     fournisseur quand celui-ci le permet.
 *
 * Quand le compte ne porte pas encore de quoi lire, ce n'est pas ici : la
 * personne passe par le fournisseur (`GET /api/dossiers/<fournisseur>/relier`).
 *
 * ── À qui elle répond ───────────────────────────────────────────────────────
 *
 * À la personne de la session, pour ELLE. Aucun paramètre ne désigne quelqu'un
 * d'autre : le Dirigeant n'ouvre ni ne voit les dossiers d'un salarié.
 *
 * ⚠️  Elle ne répond JAMAIS 429 : cocher et décocher sont les gestes mêmes de
 *     cet écran (voir `parcourir/route.ts`). Passé la borne, elle répond 200
 *     avec un message, et ne fait rien.
 */
export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const corps = (await request.json().catch(() => ({}))) as { action?: unknown; fournisseur?: unknown; dossier?: unknown; id?: unknown };
  const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });
  const fournisseur = corps.fournisseur;
  if (!estUnFournisseur(fournisseur)) return refus(404, "fournisseur_inconnu", "Ce fournisseur n'existe pas.");
  const { nom } = RACCORDS[fournisseur];

  let message: string;
  let ton: "ok" | "erreur" = "ok";

  const frein = await consumeRateLimit("dossiersParcours", session.userId);
  if (!frein.allowed) {
    message = "Un instant : trop de gestes d'affilée. Rien n'a été changé — recommencez dans une minute.";
    ton = "erreur";
  } else {
    switch (corps.action) {
      case "ouvrir": {
        if (!(await dossiersOuvertsA(fournisseur, session.tenantId))) {
          return refus(403, "lecture_fermee", "La lecture de vos dossiers par l'assistant n'est pas ouverte à votre espace.");
        }
        if (typeof corps.dossier !== "string") return refus(400, "dossier_absent", "Aucun dossier n'a été désigné.");
        try {
          const { issue, nom: nomDuDossier } = await ouvrir(session, fournisseur, corps.dossier);
          if (issue === "sans_compte") return refus(409, "compte_absent", `Reliez d'abord votre compte ${nom}.`);
          ({ ton, texte: message } = phraseDuGeste(issue, nomDuDossier, DOSSIERS_MAX));
        } catch (err) {
          if (!(err instanceof RefusDesDossiers)) throw err;
          const motif: RefusDeParcours = err.motif === "a_relier" || err.motif === "autorisation" ? err.motif : "indisponible";
          return refus(motif === "indisponible" ? 503 : 409, motif, phraseDuParcours(fournisseur, motif));
        }
        break;
      }
      case "fermer": {
        // Volontairement PAS fermé par le réglage d'ouverture : si la fonction
        // était refermée à un espace, chacun doit pouvoir refermer ses dossiers.
        if (typeof corps.id !== "string" || !UUID.test(corps.id)) return refus(400, "dossier_absent", "Aucun dossier n'a été désigné.");
        const avant = (await comptesEtDossiers(session.tenantId, session.userId))
          .flatMap((c) => c.dossiers)
          .find((d) => d.id === corps.id);
        const ferme = await fermerDossier(session.tenantId, session.userId, corps.id);
        ({ ton, texte: message } = phraseDuGeste(ferme ? "ferme" : "deja_ferme", avant?.nom ?? "", DOSSIERS_MAX));
        break;
      }
      case "ne_plus_lire": {
        // De même : toujours possible.
        const avant = (await comptesEtDossiers(session.tenantId, session.userId)).find((c) => c.fournisseur === fournisseur);
        // Rien de relié : rien à refermer, et rien à en dire qui soit vrai.
        if (!avant) return refus(409, "compte_absent", `Aucun compte ${nom} n'est relié.`);
        await fermerLesDossiers(session.tenantId, session.userId, fournisseur);
        // Un compte qui ne servait qu'à cela n'a plus de raison d'être relié :
        // garder un jeton capable de lire tout un stockage qu'on a promis de ne
        // plus lire, ce serait tenir la promesse à moitié.
        const delie = !avant.employe && porteQueLesDossiers(fournisseur, avant.portees);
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
  }

  // Les deux états : tout refermer peut délier le compte, et le panneau de
  // l'agenda doit le dire au même instant.
  const [dossiers, comptes] = await Promise.all([etatDesDossiers(session), etatsDesComptes(session)]);
  return NextResponse.json({ ok: ton === "ok", message, ton, dossiers, comptes });
}
