import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { LOGICIELS, estOrigine, featureDe, type Logiciel } from "@/lib/atelier/logiciels";
import { cibleDeLUtilisateur } from "@/lib/atelier/cible-utilisateur";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { constatsDe, type Constat } from "@/lib/veille/constats";

/**
 * Ce qui demande l'attention de la personne — sans qu'elle l'ait demandé.
 *
 * ── Gratuit, et lu avec SES droits ────────────────────────────────────────
 *
 * Aucun modèle n'est appelé ici : ce sont des comptes, faits par la base. La
 * route ne débite donc rien. Les lectures passent par la clé de la personne —
 * un salarié n'apprend pas, par un constat, ce qu'il ne peut pas lire.
 *
 * ── Une mémoire courte ────────────────────────────────────────────────────
 *
 * Le panneau de l'assistant demande ces constats à chaque ouverture. Dix
 * requêtes au site du client à chaque clic seraient du gaspillage : le résultat
 * est gardé cinq minutes, PAR PERSONNE et par logiciel.
 *
 * ⚠️  La clé de la mémoire porte l'entreprise ET la personne. Une mémoire par
 *     logiciel seulement montrerait à un salarié les constats calculés avec
 *     les droits du Dirigeant.
 */

export const dynamic = "force-dynamic";

const DUREE_MS = 5 * 60_000;
const TAILLE_MAX = 500;
const memoire = new Map<string, { le: number; constats: Constat[] }>();

function retenir(cle: string, constats: Constat[]): void {
  // Bornée : un processus qui tourne des semaines ne garde pas un constat par
  // personne passée un jour par là.
  if (memoire.size >= TAILLE_MAX) {
    const plusAncienne = [...memoire.entries()].sort((a, b) => a[1].le - b[1].le)[0]?.[0];
    if (plusAncienne) memoire.delete(plusAncienne);
  }
  memoire.set(cle, { le: Date.now(), constats });
}

export async function GET(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const origine = request.nextUrl.searchParams.get("origine") ?? "atelier";
  if (!estOrigine(origine)) return NextResponse.json({ error: "Origine inconnue." }, { status: 400 });
  if (!planAllows(session.plan, featureDe(origine))) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  // L'atelier regarde tous les logiciels du forfait ; un assistant, le sien.
  const logiciels = (origine === "atelier" ? (Object.keys(LOGICIELS) as Logiciel[]) : [origine]).filter((l) =>
    planAllows(session.plan, LOGICIELS[l].feature),
  );

  const cle = `${session.tenantId}:${session.userId}:${origine}`;
  const connue = memoire.get(cle);
  if (connue && Date.now() - connue.le < DUREE_MS) {
    return NextResponse.json({ constats: connue.constats });
  }

  try {
    const [cible, ecransRetires] = await Promise.all([
      cibleDeLUtilisateur(session.tenantId, session.userId, session.frappeUser),
      ecransRetiresPour(session),
    ]);
    const constats = await constatsDe(cible, logiciels, ecransRetires);
    retenir(cle, constats);
    return NextResponse.json({ constats });
  } catch (err) {
    // La veille est un confort : son échec ne doit jamais empêcher d'ouvrir
    // l'assistant. Une liste vide, et une trace côté serveur.
    console.error("[veille] constats indisponibles", err);
    return NextResponse.json({ constats: [] });
  }
}
