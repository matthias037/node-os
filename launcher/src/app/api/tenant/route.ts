import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { dropSite, SiteProvisionError } from "@/lib/tenancy/site-provisioner-client";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { redact } from "@/lib/privacy/pii";
import { effacerLesOriginauxDe } from "@/lib/documents-entreprise/depot";

/**
 * DELETE /api/tenant — fermeture définitive d'un espace entreprise.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * C'est l'opération la plus destructrice de la plateforme. Elle emporte les
 * collaborateurs, leurs accès, l'historique commercial, les conversations IA et
 * le solde de crédits. Elle n'est pas annulable par le client.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ── Trois preuves exigées, et pourquoi chacune ──────────────────────────────
 *
 *   1. **Être Dirigeant.** Un collaborateur ne ferme pas l'entreprise de son
 *      employeur. `requireManager()` lit le rôle EN BASE, jamais dans la requête.
 *
 *   2. **Recopier le nom exact de l'entreprise.** Une confirmation par « oui »
 *      ou par case à cocher se clique par réflexe ; recopier un nom demande de
 *      lire ce qu'on détruit. C'est la seule garde qui agit sur l'attention, pas
 *      sur les droits.
 *
 *   3. **Ressaisir son mot de passe.** Un poste laissé déverrouillé, ou un
 *      cookie de session volé, suffisent sinon à effacer une entreprise. La
 *      vérification passe par Frappe, seul détenteur des mots de passe — le
 *      launcher n'en stocke aucun.
 *
 * ── Ordre des opérations, et ce qu'il protège ───────────────────────────────
 *
 * Le site Frappe est supprimé AVANT les lignes PostgreSQL. L'inverse laisserait,
 * si la suppression du site échoue, un site vivant que plus rien ne référence :
 * personne ne saurait qu'il faut le nettoyer, et il continuerait d'occuper du
 * disque en servant potentiellement des données.
 *
 * En cas d'échec de la suppression du site, rien n'est détruit et l'appelant
 * reçoit une erreur : mieux vaut un compte encore vivant qu'un site orphelin.
 *
 * ── « Supprimé » ne veut pas dire « effacé partout » ────────────────────────
 *
 * `bench drop-site` archive le site (dossier + export de base) hors de portée du
 * client. Les sauvegardes PostgreSQL antérieures existent aussi. C'est délibéré
 * : une fermeture par erreur ou sous le coup d'un différend doit rester
 * rattrapable PAR L'EXPLOITANT. La purge définitive relève d'une politique de
 * conservation, pas d'un clic client.
 */

/** Le mot de passe correspond-il à ce compte, selon Frappe ? */
async function passwordMatches(params: {
  site: string | null;
  email: string;
  password: string;
}): Promise<boolean> {
  const base = frappeBaseUrl();
  if (!base) return false;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  // Le site est DÉSIGNÉ par cet en-tête, jamais par `Host` : le launcher joint
  // Frappe par son nom de conteneur.
  if (params.site) headers["X-Frappe-Site-Name"] = params.site;

  try {
    const res = await fetch(`${base}/api/method/login`, {
      method: "POST",
      headers,
      body: JSON.stringify({ usr: params.email, pwd: params.password }),
      cache: "no-store",
    });
    // La session éventuellement ouverte n'est pas conservée : on ne voulait
    // qu'une vérification. Le cookie n'est jamais relayé au navigateur.
    return res.ok;
  } catch {
    // Frappe injoignable : on REFUSE. Traiter une panne comme une confirmation
    // permettrait de supprimer une entreprise sans mot de passe valide en
    // attendant une coupure réseau.
    return false;
  }
}

export async function DELETE(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  // Limite par IP : sans elle, le mot de passe pourrait être deviné par essais
  // successifs sur cette route, qui en révèle la validité.
  const limited = await enforceRateLimit("login", callerIp(request));
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as {
    confirmCompanyName?: string;
    password?: string;
  };

  const typed = (body.confirmCompanyName ?? "").trim();
  const password = body.password ?? "";

  if (typed !== session.tenantName.trim()) {
    return NextResponse.json(
      {
        error: "confirmation_mismatch",
        message:
          "Le nom saisi ne correspond pas à celui de votre entreprise. Rien n'a été supprimé.",
      },
      { status: 400 },
    );
  }

  if (!password) {
    return NextResponse.json(
      { error: "password_required", message: "Votre mot de passe est requis." },
      { status: 400 },
    );
  }

  // Le site du tenant, nécessaire pour vérifier le mot de passe SUR SON SITE et
  // pour la suppression qui suit.
  const site = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ frappe_site: string | null }>(
      "SELECT frappe_site FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return rows[0]?.frappe_site ?? null;
  });

  const ok = await passwordMatches({ site, email: session.email, password });
  if (!ok) {
    console.warn(
      `[tenant:delete] mot de passe refusé pour ${redact(session.email)} — suppression abandonnée.`,
    );
    return NextResponse.json(
      {
        error: "invalid_password",
        message: "Mot de passe incorrect. Rien n'a été supprimé.",
      },
      { status: 401 },
    );
  }

  // ── 1. Le site Frappe, d'abord ────────────────────────────────────────────
  if (site) {
    try {
      const result = await dropSite(site);
      console.info(
        `[tenant:delete] site ${site} ${result.dropped ? "archivé" : "déjà absent"}.`,
      );
    } catch (error) {
      const message =
        error instanceof SiteProvisionError ? error.message : "Erreur inconnue.";
      console.error(`[tenant:delete] suppression du site ${site} impossible — ${message}`);
      return NextResponse.json(
        {
          error: "site_deletion_failed",
          message:
            "Vos logiciels n'ont pas pu être supprimés. Aucune donnée n'a été effacée — réessayez ou contactez le support.",
        },
        { status: 502 },
      );
    }
  }

  // ── 2. Les données PostgreSQL ─────────────────────────────────────────────
  //
  // Une seule instruction : `ON DELETE CASCADE` sur `tenants` emporte users,
  // user_app_roles, invitations, credit_transactions, tenant_modules, llm_usage
  // et la file de synchro. Les index d'amorçage (user_directory, site_lookup,
  // invitation_lookup) sont entretenus par trigger et suivent.
  //
  // ⚠️  Le contexte tenant est INDISPENSABLE ici.
  //
  // La policy `tenant_isolation` porte sur TOUTES les commandes, y compris
  // DELETE. Hors contexte, `app_current_tenant()` vaut NULL, la ligne est
  // invisible, et `DELETE` en supprime zéro — sans erreur. La route aurait
  // annoncé la suppression d'un espace toujours vivant, après avoir pourtant
  // détruit son site Frappe.
  //
  // Le nombre de lignes est donc VÉRIFIÉ, et non supposé.
  const removed = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      "DELETE FROM tenants WHERE id = $1 RETURNING id",
      [session.tenantId],
    );
    return rows.length;
  });

  if (removed !== 1) {
    console.error(
      `[tenant:delete] ANOMALIE — ${removed} ligne(s) supprimée(s) pour ` +
        `tenant=${session.tenantId} alors que son site a déjà été archivé.`,
    );
    return NextResponse.json(
      {
        error: "deletion_incomplete",
        message:
          "La suppression n'a pas pu être menée à son terme. Contactez le support en citant votre entreprise.",
      },
      { status: 500 },
    );
  }

  // Les originaux des Documents d'entreprise sont sur un volume, que la
  // cascade de la base ne touche pas. Un échec ne revient pas sur la
  // suppression, déjà faite : il est crié, pour un effacement à la main.
  await effacerLesOriginauxDe(session.tenantId).catch((err: unknown) =>
    console.error(`[tenant:delete] ORIGINAUX NON EFFACÉS — tenant=${session.tenantId}`, err),
  );

  console.warn(
    `[tenant:delete] ESPACE SUPPRIMÉ — tenant=${session.tenantId} ` +
      `société="${session.tenantName}" demandé par ${redact(session.email)}`,
  );

  // La session ne désigne plus rien : le cookie est retiré pour que le
  // navigateur n'aille pas se heurter à une session fantôme à chaque page.
  const jar = await cookies();
  jar.delete("sid");

  return NextResponse.json({
    success: true,
    message: "Votre espace a été supprimé.",
  });
}
