import { NextResponse } from "next/server";

import { classement } from "@/lib/marches/attribution";
import { BoampIndisponible, gagnantsDuProfil } from "@/lib/marches/boamp";
import { profilDeduitPour } from "@/lib/marches/deduction";
import { gardeDesMarches } from "@/lib/marches/garde";
import { profilExploitable } from "@/lib/marches/profil";
import { lireProfil } from "@/lib/marches/suivis";

export const dynamic = "force-dynamic";

/** Vingt résultats affichés : au-delà, c'est une archive, pas un aperçu. Le classement, lui, compte sur tous ceux qu'on a lus. */
const RESULTATS_MONTRES = 20;

/**
 * GET /api/crm/marches/gagnants — qui gagne dans le métier de l'entreprise :
 * les résultats de marchés des deux dernières années pour SES métiers et SA
 * zone (le même profil que la liste), et les entreprises le plus souvent
 * retenues.
 *
 * ── Ce que ce classement vaut ───────────────────────────────────────────────
 *
 * Il compte des NOMS écrits dans des avis, pas des entreprises d'un registre ;
 * un marché à plusieurs lots cite tous ses titulaires, y compris ceux d'un
 * autre métier que le vôtre ; et un résultat sur quatre ne nomme personne. La
 * réponse dit sur combien de résultats on a compté (`lus`, `nommes`), et
 * l'écran le redit.
 *
 * ── Lu à la demande, gardé nulle part ───────────────────────────────────────
 *
 * Ni mémoire, ni base, ni modèle : jusqu'à trois appels au BOAMP, quand la
 * personne ouvre l'onglet. Rien d'autre que des codes de métiers et de
 * départements ne part au portail.
 */
export async function GET() {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId, tenantName } = garde.session;

  try {
    const profil = (await lireProfil(tenantId)) ?? (await profilDeduitPour(tenantId, tenantName)).profil;
    if (!profilExploitable(profil)) return NextResponse.json({ aRegler: true });

    const { total, resultats, depuis } = await gagnantsDuProfil(profil, new Date());
    const { gagnants, nommes, muets } = classement(resultats);
    return NextResponse.json({ aRegler: false, profil, depuis, total, lus: resultats.length, nommes, muets, gagnants, resultats: resultats.slice(0, RESULTATS_MONTRES) });
  } catch (err) {
    if (err instanceof BoampIndisponible) {
      console.warn(`[marches] tenant ${tenantId} — ${err.message}`);
      return NextResponse.json({ error: "boamp_indisponible", sature: err.sature }, { status: 503 });
    }
    console.error(`[marches] tenant ${tenantId} — gagnants indisponibles`, err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
