import { NextResponse, type NextRequest } from "next/server";

import { identifiantValide } from "@/lib/marches/annonce";
import { annonceEntiere, attributionsDe, attributionsDuMetierDe, BoampIndisponible } from "@/lib/marches/boamp";
import { lireDossier } from "@/lib/marches/dossier";
import { gardeDesMarches } from "@/lib/marches/garde";
import { tableauOuvertA } from "@/lib/marches/ouverture";
import { syntheseDeLAcheteur } from "@/lib/marches/tableau";
import { sirenDe } from "@/lib/registre/fiche";
import { ficheAuRegistre } from "@/lib/registre/registre";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/marches/avis/<id>/acheteur — à qui l'on a affaire : la fiche de
 * l'acheteur au registre des entreprises, et les marchés qu'il a attribués ces
 * trois dernières années (qui les a emportés, à quel prix, contre combien
 * d'offres).
 *
 * ── D'où viennent le nom et le SIRET ────────────────────────────────────────
 *
 * De l'AVIS, relu ici au BOAMP — jamais du navigateur. La requête ne porte que
 * le numéro de l'avis : un texte venu de l'écran n'entre ni dans la question
 * posée au BOAMP, ni dans celle posée au registre.
 *
 * ── Lu à la demande, gardé nulle part ───────────────────────────────────────
 *
 * Ni mémoire, ni base, ni modèle. Ouverte quand la personne déplie « L'acheteur »
 * — pas à chaque dossier : elle coûte deux appels au BOAMP et un au registre.
 * Là où le TABLEAU DE BORD est ouvert, elle l'est à chaque dossier (ses tuiles
 * en vivent) et coûte un appel de plus : les marchés du même métier.
 *
 * Les deux sources sont indépendantes : le registre en panne rend `fiche: null`,
 * le BOAMP en panne `attributions: null`, et l'écran montre ce qu'il a.
 */
export async function GET(_request: NextRequest, contexte: { params: Promise<{ id: string }> }) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId } = garde.session;

  const { id } = await contexte.params;
  if (!identifiantValide(id)) return NextResponse.json({ error: "demande_invalide" }, { status: 400 });

  try {
    const entiere = await annonceEntiere(id);
    if (!entiere) return NextResponse.json({ error: "introuvable" }, { status: 404 });

    const dossier = lireDossier(entiere.corps);
    // Le nom sous lequel l'acheteur PUBLIE — celui de la liste : c'est lui que portent ses autres avis.
    const acheteur = entiere.annonce.acheteur || dossier.acheteur.nom;
    const siren = sirenDe(dossier.acheteur.siret);
    // Le BOAMP muet sur une des deux questions n'emporte pas l'autre : `null`, et l'écran montre ce qu'il a.
    const ouMuet = <T,>(lecture: Promise<T>): Promise<T | null> =>
      lecture.catch((err: unknown) => {
        if (err instanceof BoampIndisponible) return null;
        throw err;
      });
    // Le tableau de bord (là où il est ouvert) pose une question de plus : ses marchés du MÊME MÉTIER que cet avis —
    // c'est parmi eux seulement que l'on cherche un marché voisin. Les autres espaces ne la paient pas.
    const tableau = tableauOuvertA(tenantId);
    const maintenant = new Date();
    const [fiche, attributions, duMetier] = await Promise.all([
      siren ? ficheAuRegistre(siren) : Promise.resolve(null),
      ouMuet(attributionsDe(acheteur, maintenant)),
      tableau ? ouMuet(attributionsDuMetierDe(acheteur, entiere.annonce.descripteurs.map((d) => d.code), maintenant)) : Promise.resolve(null),
    ]);
    if (!tableau) return NextResponse.json({ acheteur, sirenLu: Boolean(siren), fiche, attributions });
    // Ce que ces résultats disent de l'acheteur POUR CE MARCHÉ-CI — compté ici, d'après l'avis relu au BOAMP (son
    // objet, son acheteur, ses métiers, son jour de parution) : rien de tout cela ne vient du navigateur.
    const synthese = attributions ? syntheseDeLAcheteur({ objet: entiere.annonce.objet, acheteur, parution: entiere.annonce.parution }, attributions, duMetier) : null;
    return NextResponse.json({ acheteur, sirenLu: Boolean(siren), fiche, attributions, synthese });
  } catch (err) {
    if (err instanceof BoampIndisponible) {
      console.warn(`[marches] tenant ${tenantId} — ${err.message}`);
      return NextResponse.json({ error: "boamp_indisponible", sature: err.sature }, { status: 503 });
    }
    console.error(`[marches] tenant ${tenantId} — acheteur indisponible`, err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
