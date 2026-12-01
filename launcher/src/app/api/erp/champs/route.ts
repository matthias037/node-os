import { NextResponse } from "next/server";

import { requireSession } from "@/lib/auth/session";
import { ensureErpFields } from "@/lib/frappe-sync/champs-crm";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 * Les entreprises dont les champs maison de l'ERP ont été vérifiés depuis le
 * démarrage. Une promesse par entreprise : deux onglets ouverts ensemble
 * attendent la même vérification au lieu d'en lancer deux — la seconde
 * échouerait sur un champ que la première vient de créer.
 */
const verifiees = new Map<string, Promise<void>>();

/**
 * POST /api/erp/champs — s'assure que le site de l'entreprise porte les champs
 * que NØDE OS ajoute à l'ERP (poste sous-traité, délai, catégorie d'un
 * document — `config/erp-champs.ts`), et le dit. Copie de `/api/crm/champs`.
 *
 * L'écran l'appelle une fois à l'ouverture d'un écran qui s'en sert, AVANT de demander ces
 * champs à Frappe : sur un site qui ne les a pas, la liste entière échouerait
 * (`config/erp-champs.ts`). `pret: false` n'est pas une erreur à montrer —
 * l'écran s'en passe, sans sous-traitance ni catégorie.
 *
 * ── Sans bride, comme `/api/visites` ────────────────────────────────────────
 *
 * Appelée à chaque chargement d'un écran de l'ERP ; un 429 y ferait bannir
 * l'adresse d'une personne qui travaille normalement. Elle ne coûte rien : la
 * réponse est gardée en mémoire, et Frappe n'est interrogé qu'une fois par
 * entreprise et par démarrage.
 *
 * Aucune entrée du navigateur n'est lue : la liste des champs est écrite dans
 * le code, l'entreprise vient de la session.
 */
export async function POST() {
  const garde = await requireSession();
  if (!garde.ok) return garde.response;
  const { tenantId } = garde.session;

  let verification = verifiees.get(tenantId);
  if (!verification) {
    verification = (async () => {
      const poses = await ensureErpFields(await resolveTenantTarget(tenantId));
      if (poses > 0) console.info(`[erp] tenant ${tenantId} — ${poses} champ(s) maison posé(s) dans l'ERP.`);
    })();
    verifiees.set(tenantId, verification);
    // Un échec n'est pas gardé : la prochaine ouverture réessaiera.
    verification.catch(() => verifiees.delete(tenantId));
  }

  try {
    await verification;
    return NextResponse.json({ pret: true });
  } catch (err) {
    console.error(`[erp] tenant ${tenantId} — champs maison non vérifiés`, err);
    return NextResponse.json({ pret: false });
  }
}
