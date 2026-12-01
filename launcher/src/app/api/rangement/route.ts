import { NextResponse, type NextRequest } from "next/server";

import { requireManager } from "@/lib/auth/session";
import { estUnFournisseur, estUnFournisseurDeCompte, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import { activerRangement, rangementDe, reglerNatures, retirerRangement, suspendreRangement } from "@/lib/rangement/depot";
import { etatDuRangement } from "@/lib/rangement/etat";
import { estUnDepart, horodatageDeDepart, naturesPropres } from "@/lib/rangement/natures";
import { rangementOuvertA } from "@/lib/rangement/ouverture";
import { BUDGET_A_L_ECRAN, NOM_DU_STOCKAGE, delierStockageSeul, deposerUnEssai, moyensReels, passeDuRangement } from "@/lib/rangement/service";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/rangement — les gestes du Dirigeant sur le rangement des documents
 * de l'entreprise (Google Drive, OneDrive, Dropbox).
 *
 *   • `activer`    le met en service chez SON compte relié — ou le remet, ou le
 *                  reprend à un autre Dirigeant — et lance une passe ;
 *   • `natures`    change ce qui se range ;
 *   • `maintenant` lance une passe, sans attendre la prochaine ;
 *   • `essai`      dépose un petit fichier d'essai dans le dossier ;
 *   • `suspendre`  met en pause ;
 *   • `retirer`    enlève le réglage. Les fichiers restent chez la personne ;
 *   • `delier`     délie SON compte Dropbox, relié et pas encore réglé.
 *
 * ── Un compte Dropbox ne survit pas au rangement ────────────────────────────
 *
 * Il ne sert qu'à cela, et aucun autre écran ne le montre. Dès qu'il ne porte
 * plus le rangement — retiré, ou passé chez un autre stockage — il est délié
 * et son accès révoqué chez Dropbox (`delierStockageSeul`). Un compte Google
 * ou Microsoft 365, lui, sert aussi à l'agenda : ces gestes n'y touchent pas.
 *
 * ── La passe est faite ICI, avant de répondre ───────────────────────────────
 *
 * Le Dirigeant vient de cliquer : il doit lire le résultat de CE geste. La
 * réponse porte donc l'état d'après la passe.
 *
 * ⚠️  Une passe BORNÉE (`BUDGET_A_L_ECRAN`) : chaque document coûte un PDF mis
 *     en page par Frappe et un dépôt. Douze d'un coup feraient attendre le
 *     clic une demi-minute ; le reste part avec les passes de fond.
 *
 * ⚠️  Réservé au Dirigeant : ce sont les documents de toute l'entreprise. Et le
 *     compte chez qui l'on range est TOUJOURS celui de la personne connectée —
 *     aucun identifiant de compte ne vient du navigateur.
 */
export async function POST(request: NextRequest) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as { action?: unknown; fournisseur?: unknown; natures?: unknown; depart?: unknown };
  const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });
  let message: string | undefined;
  let ton: "ok" | "erreur" = "ok";
  // Délier un compte qui ne servait qu'au rangement est un ménage : s'il
  // échoue, le geste demandé a quand même eu lieu, et l'écran montrera ce
  // compte « relié », avec de quoi le délier.
  const delier = (userId: string, fournisseur: FournisseurDeCompte) =>
    delierStockageSeul(session.tenantId, userId, fournisseur).catch((err) => {
      console.error("[rangement] compte de stockage non délié", err instanceof Error ? err.name : "erreur");
      return false;
    });

  switch (corps.action) {
    case "activer": {
      if (!estUnFournisseurDeCompte(corps.fournisseur)) return refus(400, "fournisseur_inconnu", "Ce stockage n'existe pas.");
      const fournisseur = corps.fournisseur;
      if (!(await rangementOuvertA(fournisseur, session.tenantId))) {
        return refus(403, "rangement_ferme", `Le rangement dans ${NOM_DU_STOCKAGE[fournisseur]} n'est pas ouvert à votre espace.`);
      }
      const natures = naturesPropres(corps.natures);
      if (natures.length === 0) return refus(422, "rien_a_ranger", "Choisissez au moins un type de document : sans cela, rien ne serait jamais rangé.");
      const depart = estUnDepart(corps.depart) ? corps.depart : "maintenant";
      const fait = await activerRangement({
        tenantId: session.tenantId,
        userId: session.userId,
        fournisseur,
        natures,
        depuis: horodatageDeDepart(depart, horodatageFrappe(new Date())),
      });
      if (!fait) return refus(409, "compte_absent", `Reliez d'abord votre ${NOM_DU_STOCKAGE[fournisseur]}.`);
      // Le rangement vient de changer de compte : celui qui le portait, s'il
      // ne servait qu'à cela, n'a plus de raison d'être relié.
      if (fait.remplace) await delier(fait.remplace.userId, fait.remplace.fournisseur);
      await passeDuRangement(session.tenantId, { ...moyensReels(fournisseur), budget: BUDGET_A_L_ECRAN });
      break;
    }
    case "natures": {
      const natures = naturesPropres(corps.natures);
      if (natures.length === 0) return refus(422, "rien_a_ranger", "Gardez au moins un type de document — ou mettez le rangement en pause.");
      await reglerNatures(session.tenantId, natures);
      break;
    }
    case "maintenant": {
      const r = await rangementDe(session.tenantId);
      if (!r?.actif) return refus(409, "rangement_absent", "Le rangement n'est pas en service pour l'instant.");
      await passeDuRangement(session.tenantId, { ...moyensReels(r.fournisseur), budget: BUDGET_A_L_ECRAN });
      break;
    }
    case "essai": {
      const essai = await deposerUnEssai(session.tenantId);
      if (essai.issue === "impossible" || essai.issue === "refuse") {
        ton = "erreur";
        message = essai.message;
      } else {
        message =
          essai.issue === "depose"
            ? "Le fichier d'essai est déposé : ouvrez votre dossier, il s'y trouve. Vous pouvez le supprimer."
            : "Le fichier d'essai est déjà dans votre dossier : le rangement y a accès.";
      }
      break;
    }
    case "suspendre":
      await suspendreRangement(session.tenantId);
      message = "Le rangement est en pause. Ce qui a été déposé reste dans votre dossier.";
      break;
    case "retirer": {
      const porteur = await retirerRangement(session.tenantId);
      const delie = porteur ? await delier(porteur.userId, porteur.fournisseur) : false;
      message = delie
        ? `Le rangement est retiré, et ${NOM_DU_STOCKAGE[porteur!.fournisseur]} est délié de NØDE OS. Les fichiers déjà déposés restent dans votre dossier : NØDE OS n'y touche pas.`
        : "Le rangement est retiré. Les fichiers déjà déposés sont chez vous : NØDE OS n'y touche pas.";
      break;
    }
    case "delier": {
      // Un compte Google ou Microsoft 365 sert aussi à l'agenda : il se délie
      // depuis « Votre agenda », qui sait ce que cela emporte.
      if (!estUnFournisseurDeCompte(corps.fournisseur) || estUnFournisseur(corps.fournisseur)) {
        return refus(400, "fournisseur_inconnu", "Ce compte se délie depuis « Votre agenda ».");
      }
      // ⚠️  Le compte de la PERSONNE CONNECTÉE, jamais d'une autre : aucun identifiant ne vient du navigateur.
      const delie = await delierStockageSeul(session.tenantId, session.userId, corps.fournisseur);
      message = delie
        ? `${NOM_DU_STOCKAGE[corps.fournisseur]} est délié de NØDE OS. Les fichiers déjà déposés restent dans votre dossier : NØDE OS n'y touche pas.`
        : `Aucun compte ${NOM_DU_STOCKAGE[corps.fournisseur]} n'était relié.`;
      break;
    }
    default:
      return refus(400, "action_inconnue", "Ce geste n'existe pas.");
  }

  return NextResponse.json({ etat: await etatDuRangement(session), ...(message ? { message, ton } : {}) });
}
