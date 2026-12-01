import { after, NextResponse, type NextRequest } from "next/server";

import { identifiantValide, jourDeParis } from "@/lib/marches/annonce";
import { annonceEntiere, BoampIndisponible, suitesGardees } from "@/lib/marches/boamp";
import { profilDeduitPour } from "@/lib/marches/deduction";
import { lireDossier } from "@/lib/marches/dossier";
import { etapesDeReponse } from "@/lib/marches/etapes";
import { gardeDesMarches } from "@/lib/marches/garde";
import { decisionDe } from "@/lib/marches/nouveautes";
import { lireLAssistant, preparerSiBesoin } from "@/lib/marches/assistant/service";
import { tableauOuvertA, veilleOuverteA } from "@/lib/marches/ouverture";
import { appliquerLesSuites } from "@/lib/marches/suites";
import { lireProfil, lireSuivis } from "@/lib/marches/suivis";
import { noter } from "@/lib/marches/tri";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/marches/avis/<id> — le DOSSIER d'un marché : l'avis en entier,
 * rangé (`lib/marches/dossier.ts`), et les étapes que « Suivre » créera.
 *
 * ── Lu à chaque ouverture, gardé nulle part ─────────────────────────────────
 *
 * Le corps d'un avis porte le contact que l'acheteur publie pour ce marché. Il
 * est lu au BOAMP à la demande, rendu à la personne connectée, et n'est ni mis
 * en mémoire ni écrit en base (`annonceEntiere`). Aucun modèle n'est appelé :
 * cette route est gratuite, et n'est pas bridée — c'est une page qu'on ouvre.
 *
 * Si le BOAMP ne répond pas : 503 `boamp_indisponible`, et l'écran propose de
 * réessayer. Un avis retiré du portail : 404.
 *
 * ── La veille (là où elle est ouverte) ──────────────────────────────────────
 *
 * Le dossier dit ce qui est arrivé à l'avis DEPUIS sa parution — rectifié,
 * annulé, attribué — et sa date limite est celle en vigueur : les étapes que
 * « Suivre » posera sont datées d'après elle. Si les suites ne peuvent pas être
 * lues, le dossier s'affiche sans elles, et le dit (`suitesLues`).
 */
export async function GET(_request: NextRequest, contexte: { params: Promise<{ id: string }> }) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId, tenantName, isManager } = garde.session;

  const { id } = await contexte.params;
  if (!identifiantValide(id)) return NextResponse.json({ error: "demande_invalide" }, { status: 400 });

  try {
    const [entiere, regle, suivis] = await Promise.all([annonceEntiere(id), lireProfil(tenantId), lireSuivis(tenantId)]);
    if (!entiere) return NextResponse.json({ error: "introuvable" }, { status: 404 });

    const profil = regle ?? (await profilDeduitPour(tenantId, tenantName)).profil;
    const lu = lireDossier(entiere.corps);

    let annonce = entiere.annonce;
    let suitesLues = true;
    const veille = veilleOuverteA(tenantId);
    if (veille) {
      try {
        annonce = appliquerLesSuites(annonce, (await suitesGardees([id])).get(id) ?? []);
      } catch (err) {
        if (!(err instanceof BoampIndisponible)) throw err;
        suitesLues = false;
      }
    }
    // Une date limite rectifiée l'emporte sur celle que le corps de l'avis d'origine écrit encore.
    const rectifiee = annonce.jourLimite !== entiere.annonce.jourLimite || annonce.heureLimite !== entiere.annonce.heureLimite;
    const dossier = rectifiee && annonce.jourLimite ? { ...lu, echeance: { jour: annonce.jourLimite, heure: annonce.heureLimite } } : lu;

    // Ce que l'assistant a déjà écrit de ce marché — lu, jamais demandé ici. S'il manque, sa passe part après la réponse :
    // un marché suivi depuis longtemps n'est plus dans la liste, c'est son dossier qui le fait écrire.
    const dit = await lireLAssistant(tenantId, profil, [id]);
    if (dit && dit.manquants > 0) {
      const aPreparer = [annonce];
      after(() => preparerSiBesoin(tenantId, profil, aPreparer).catch((err: unknown) => console.error(`[marches-assistant] entreprise ${tenantId} — passe interrompue`, err instanceof Error ? err.message : err)));
    }

    return NextResponse.json({
      annonce: { ...noter(annonce, profil, new Date()), suivi: decisionDe(annonce, suivis) },
      dossier,
      // Ce que « Suivre » posera dans les relances de l'affaire — montré avant, pour qu'on sache ce qu'on déclenche.
      etapes: etapesDeReponse({ dossier, annonce, aujourdHui: jourDeParis(new Date()) }),
      dirigeant: isManager,
      veille,
      suitesLues,
      // Le tableau de bord (là où il est ouvert) : l'écran choisit sa mise en page d'après ce que le SERVEUR en dit.
      tableau: tableauOuvertA(tenantId),
      // L'assistant : la fiche et l'avis « votre métier ? » de ce marché, quand ils sont écrits. `null` : pas d'assistant ici.
      assistant: dit ? { fiche: dit.parAvis.get(id)?.fiche ?? null, pertinence: dit.parAvis.get(id)?.pertinence ?? null, enPreparation: dit.manquants > 0 } : null,
    });
  } catch (err) {
    if (err instanceof BoampIndisponible) {
      console.warn(`[marches] tenant ${tenantId} — ${err.message}`);
      return NextResponse.json({ error: "boamp_indisponible", sature: err.sature }, { status: 503 });
    }
    console.error(`[marches] tenant ${tenantId} — dossier indisponible`, err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
