import { NextResponse, type NextRequest } from "next/server";

import { identifiantValide } from "@/lib/marches/annonce";
import { suitesGardees } from "@/lib/marches/boamp";
import { gardeDesMarches } from "@/lib/marches/garde";
import { veilleOuverteA } from "@/lib/marches/ouverture";
import { decider, suiviDeLAffaire, type EtatDeSuivi } from "@/lib/marches/suivis";
import { suitesDejaLa } from "@/lib/marches/veille/passe";

export const dynamic = "force-dynamic";

const ETATS: readonly (EtatDeSuivi | null)[] = ["suivie", "ecartee", null];
const DELAI_DES_SUITES_MS = 3_000;

/**
 * GET /api/crm/marches/suivis?affaire=<nom> — le marché dont cette affaire est
 * issue : la fiche de l'affaire y mène d'un clic. `{ annonce: null }` quand
 * l'affaire ne vient pas d'un marché public.
 */
export async function GET(request: NextRequest) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const affaire = request.nextUrl.searchParams.get("affaire") ?? "";
  const suivi = await suiviDeLAffaire(garde.session.tenantId, affaire);
  return NextResponse.json({ annonce: suivi?.annonce ?? null, limite: suivi?.limite ?? null, bouge: suivi?.bouge ?? null });
}

/**
 * POST /api/crm/marches/suivis — `{ annonce, etat, affaire?, limite? }` : ce
 * que l'équipe décide d'une annonce.
 *
 *   • `suivie`   — l'écran vient de créer l'affaire dans le CRM (avec les
 *                  droits de la personne) et en donne le nom ;
 *   • `ecartee`  — « pas pour nous » : elle disparaît de la liste de tous ;
 *   • `null`     — elle redevient neutre.
 *
 * Seul l'identifiant de l'avis est gardé, avec l'état, le nom de l'affaire et
 * la date limite (pour la purge). Ni l'objet, ni l'acheteur, ni qui a décidé.
 *
 * ── Avec la veille : ce qui était déjà paru n'est pas une nouvelle ──────────
 *
 * En suivant un marché, on retient les numéros des avis qui lui font DÉJÀ suite
 * (un rectificatif de la semaine passée) : la veille ne les annoncera pas. Lus
 * dans la mémoire que la liste et le dossier viennent de remplir ; trois
 * secondes au plus sinon — au-delà, rien n'est retenu et la veille fera le tri
 * au jour près. Le suivi, lui, n'attend jamais le BOAMP pour s'enregistrer.
 */
export async function POST(request: NextRequest) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;

  const corps = (await request.json().catch(() => null)) as { annonce?: unknown; etat?: unknown; affaire?: unknown; limite?: unknown } | null;
  const etat = (corps?.etat ?? null) as EtatDeSuivi | null;
  if (!corps || !identifiantValide(corps.annonce) || !ETATS.includes(etat)) {
    return NextResponse.json({ error: "demande_invalide" }, { status: 400 });
  }

  const { tenantId } = garde.session;
  const annonce = corps.annonce;
  const limite = typeof corps.limite === "string" ? corps.limite : null;

  let suites: string[] = [];
  if (etat === "suivie" && veilleOuverteA(tenantId)) {
    const lues = await Promise.race([
      suitesGardees([annonce]).then((parAvis) => parAvis.get(annonce) ?? []),
      new Promise<null>((fini) => setTimeout(() => fini(null), DELAI_DES_SUITES_MS)),
    ]).catch(() => null);
    if (lues) suites = suitesDejaLa(lues, limite);
  }

  await decider(tenantId, { annonce, etat, affaire: typeof corps.affaire === "string" ? corps.affaire : null, limite, suites });
  return NextResponse.json({ ok: true });
}
