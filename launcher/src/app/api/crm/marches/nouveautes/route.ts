import { NextResponse } from "next/server";

import { annoncesSuivies, BoampIndisponible } from "@/lib/marches/boamp";
import { profilDeduitPour } from "@/lib/marches/deduction";
import { gardeDesMarches } from "@/lib/marches/garde";
import { bougesDepuis, decisionDe, nouveauxPour } from "@/lib/marches/nouveautes";
import { veilleOuverteA } from "@/lib/marches/ouverture";
import { profilExploitable } from "@/lib/marches/profil";
import { lireProfil, lireSuivis, lireVus } from "@/lib/marches/suivis";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/marches/nouveautes — la PASTILLE du menu du CRM : combien de
 * marchés sont nouveaux pour la personne depuis sa dernière visite, et combien
 * de marchés suivis ont bougé.
 *
 * ── Elle compte, et ne retient rien ─────────────────────────────────────────
 *
 * Deux nombres. C'est la LISTE (`GET /api/crm/marches`) qui se souvient de ce
 * que la personne a vu — pas cette route : afficher un menu n'est pas avoir lu
 * les annonces.
 *
 * ── Jamais de 429, et une panne ne se montre pas ────────────────────────────
 *
 * Le menu l'appelle en ouvrant le CRM. Elle s'appuie sur la mémoire de vingt
 * minutes de la liste, et n'est pas bridée. Si le BOAMP ne répond pas : 503 —
 * le menu s'affiche alors sans pastille, ce qui est vrai (« je ne sais pas »).
 */
export async function GET() {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId, tenantName, userId } = garde.session;
  if (!veilleOuverteA(tenantId)) return NextResponse.json({ error: "introuvable" }, { status: 404 });

  try {
    const [regle, suivis, vus] = await Promise.all([lireProfil(tenantId), lireSuivis(tenantId), lireVus(tenantId, userId)]);
    const maintenant = new Date();
    const bouges = bougesDepuis(suivis, vus.vuLe, maintenant).length;
    const profil = regle ?? (await profilDeduitPour(tenantId, tenantName)).profil;
    if (!profilExploitable(profil)) return NextResponse.json({ nouveaux: 0, bouges });

    const lot = await annoncesSuivies(profil, maintenant);
    // Les mêmes annonces que la liste montrera : ce que l'équipe a écarté n'en est pas.
    const montrees = lot.annonces.filter((a) => decisionDe(a, suivis)?.etat !== "ecartee");
    return NextResponse.json({ nouveaux: nouveauxPour(montrees, vus.vues, suivis).length, bouges });
  } catch (err) {
    if (err instanceof BoampIndisponible) return NextResponse.json({ error: "boamp_indisponible", sature: err.sature }, { status: 503 });
    console.error(`[marches] tenant ${tenantId} — pastille indisponible`, err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
