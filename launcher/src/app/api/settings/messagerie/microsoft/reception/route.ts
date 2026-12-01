import { after, NextResponse, type NextRequest } from "next/server";

import { ISSUES_DE_GESTE, RETOURS_RECEPTION } from "@/config/reception-microsoft";
import { requireSession } from "@/lib/auth/session";
import { etatDeMaReception } from "@/lib/mail/reception-etat";
import { receptionOuverteA } from "@/lib/mail/reception-ouverture";
import { BUDGET_A_L_ECRAN, phraseDuBilan } from "@/lib/mail/releve";
import { arreterReleve, maReleve } from "@/lib/mail/releve-depot";
import { mettreEnService, moyensReels, passeDeReleve, type IssueDeMiseEnService, type IssueDePasse } from "@/lib/mail/releve-service";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/settings/messagerie/microsoft/reception — la personne met en
 * service, relève ou arrête la réception de SA boîte Microsoft 365.
 *
 * Chacun n'agit que sur la sienne : il n'y a pas de paramètre « pour qui », et
 * le Dirigeant lui-même ne met pas en service la réception d'un autre — c'est
 * le courrier de quelqu'un.
 *
 *   • `activer`     quand le compte relié porte déjà de quoi lire. Sinon
 *                   l'écran envoie chez Microsoft (`…/microsoft/relier?pour=reception`) ;
 *   • `maintenant`  une relève tout de suite, pour voir ;
 *   • `arreter`     toujours permis, même si la fonction a été refermée : on
 *                   doit pouvoir cesser de recevoir.
 */

const ACTIONS = new Set(["activer", "maintenant", "arreter"]);

/** Bornée : la personne attend. Ce qui n'est pas copié ici le sera par la passe de fond. */
const ATTENTE_A_L_ECRAN_MS = 12_000;

const MESSAGES_DE_MISE: Record<Exclude<IssueDeMiseEnService["issue"], "en_service">, string> = {
  ferme: RETOURS_RECEPTION.reception_fermee.texte,
  sans_boite: ISSUES_DE_GESTE.sansBoite,
  autre_boite: ISSUES_DE_GESTE.autreBoite,
  accord_requis: ISSUES_DE_GESTE.accordRequis,
  liaison: ISSUES_DE_GESTE.sansBoite,
  indisponible: ISSUES_DE_GESTE.indisponible,
};

/**
 * Une relève bornée : ce qu'elle a fait est lu ensuite dans l'état.
 *
 * `rattrapage` : « Relever maintenant » regarde AUSSI ce qui est entré dans la
 * boîte sans être neuf — c'est ce qu'on attend du bouton quand on vient de
 * sortir un message du courrier indésirable. La toute première relève, non :
 * tout y est encore devant le curseur.
 */
async function releverPourVoir(tenantId: string, boiteId: string, rattrapage: "toujours" | "jamais"): Promise<IssueDePasse | "trop_long"> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      passeDeReleve(tenantId, boiteId, { ...moyensReels(), budget: BUDGET_A_L_ECRAN, tours: 1, rattrapage }),
      new Promise<"trop_long">((resoudre) => {
        minuterie = setTimeout(() => resoudre("trop_long"), ATTENTE_A_L_ECRAN_MS);
      }),
    ]);
  } finally {
    clearTimeout(minuterie);
  }
}

export async function POST(request: NextRequest) {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { tenantId, userId } = garde.session;

  const trop = await enforceRateLimit("connecteurs", userId);
  if (trop) return trop;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }
  const action = typeof corps.action === "string" ? corps.action : "";
  if (!ACTIONS.has(action)) return NextResponse.json({ error: "Action inconnue." }, { status: 400 });

  const repondre = async (message: string, ton: "ok" | "erreur", statut = 200) =>
    NextResponse.json({ reception: await etatDeMaReception(tenantId, userId), message, ton }, { status: statut });

  if (action === "arreter") {
    await arreterReleve(tenantId, userId);
    return repondre(ISSUES_DE_GESTE.arretee, "ok");
  }

  if (!receptionOuverteA(tenantId)) {
    return NextResponse.json({ error: "reception_fermee", message: RETOURS_RECEPTION.reception_fermee.texte }, { status: 403 });
  }

  if (action === "activer") {
    const mise = await mettreEnService(tenantId, userId);
    if (mise.issue !== "en_service") return repondre(MESSAGES_DE_MISE[mise.issue], "erreur");
    // La première relève a lieu MAINTENANT : la personne lit ce qui vient
    // d'être copié — ou pourquoi rien ne l'a été — et non un « En service »
    // que rien ne prouve. Le reste des cent derniers messages suit derrière.
    await releverPourVoir(tenantId, mise.boiteId, "jamais").catch((err) =>
      console.error("[releve-microsoft] première relève interrompue", err instanceof Error ? err.name : "erreur"),
    );
    after(() =>
      passeDeReleve(tenantId, mise.boiteId).catch((err) =>
        console.error("[releve-microsoft] suite de la première relève interrompue", err instanceof Error ? err.name : "erreur"),
      ),
    );
    return repondre(ISSUES_DE_GESTE.enService, "ok");
  }

  // ── « Relever maintenant » ────────────────────────────────────────────────
  const releve = await maReleve(tenantId, userId);
  if (!releve || releve.arretMotif) return repondre(releve?.arretMotif ?? ISSUES_DE_GESTE.sansBoite, "erreur");

  const issue = await releverPourVoir(tenantId, releve.boiteId, "toujours");
  if (issue === "trop_long" || issue.issue === "ignoree") return repondre(ISSUES_DE_GESTE.occupee, "ok");
  if (issue.issue === "faite") return repondre(phraseDuBilan(issue.bilan), "ok");
  // Arrêtée d'office, reportée ou en défaut : la phrase a été notée avec la passe.
  const apres = await maReleve(tenantId, userId);
  return repondre(apres?.arretMotif ?? apres?.dernierDetail ?? ISSUES_DE_GESTE.indisponible, "erreur");
}
