import { NextResponse, type NextRequest } from "next/server";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { isAdminDbConfigured } from "@/lib/db/admin";
import { renouvelerCreditsAnnuels } from "@/lib/billing/credits-annuels";

/**
 * POST /api/internal/credits-annuels — sert les crédits mensuels des
 * abonnements ANNUELS.
 *
 * ── Ce que cette route empêche ─────────────────────────────────────────────
 *
 * Les crédits arrivent avec les factures. Un abonnement annuel n'en produit
 * qu'une par an : sans cette route, un client qui paie douze mois d'avance
 * recevrait un douzième de ses crédits, et ses assistants s'arrêteraient au
 * bout de quelques semaines sans qu'aucune erreur ne soit levée.
 *
 * ── Elle n'accorde jamais deux fois le même mois ───────────────────────────
 *
 * La référence d'idempotence porte le mois calendaire
 * (`credits_mensuels:AAAA-MM`) : rejouer la passe est sans effet, et un mois
 * manqué se rattrape au passage suivant. La cadence de l'ordonnanceur n'a donc
 * pas besoin d'être précise — seulement d'être au moins quotidienne.
 *
 * ── La lecture est en SEULE LECTURE, et c'est le garde-fou ─────────────────
 *
 * La découverte passe par `nodeos_admin` (BYPASSRLS, SELECT seul) sur
 * `credits_annuels_lookup`, qui ne contient que des identifiants, un forfait et
 * une date. L'octroi, lui, passe tenant par tenant sous `withTenant` : un
 * défaut ici ne peut pas créditer le pool d'une autre entreprise.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const denied = enforceInternalToken(request);
  if (denied) return denied;

  if (!isAdminDbConfigured()) {
    // Explicite, jamais un succès silencieux : sans le rôle d'exploitation, la
    // liste des abonnements annuels est illisible et PERSONNE n'est servi.
    console.error(
      "[credits annuels] DATABASE_URL_ADMIN absent : aucun crédit mensuel accordé.",
    );
    return NextResponse.json({ error: "admin_db_absent" }, { status: 503 });
  }

  try {
    const rapport = await renouvelerCreditsAnnuels();
    if (rapport.servis > 0 || rapport.echecs > 0) {
      console.info(
        `[credits annuels] ${rapport.examines} abonnement(s) examiné(s), ` +
          `${rapport.servis} servi(s), ${rapport.echecs} en échec.`,
      );
    }
    return NextResponse.json(rapport);
  } catch (error) {
    console.error("[credits annuels] passe interrompue", error);
    return NextResponse.json({ error: "renouvellement_impossible" }, { status: 500 });
  }
}
