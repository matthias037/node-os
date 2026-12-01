import { NextResponse } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { tenantUrl } from "@/lib/tenancy/site-name";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  isStripeConfigured,
  stripe,
  stripeEnvironmentProblem,
} from "@/lib/billing/stripe";

/**
 * POST /api/stripe/portal — ouvre le portail de facturation Stripe.
 *
 * ── Pourquoi cette route est indispensable, et pas un confort ────────────────
 *
 * Sans elle, un client abonné n'avait AUCUN moyen de résilier, de changer sa
 * carte ou de récupérer ses factures depuis NØDE OS. Le webhook sait traiter
 * `customer.subscription.deleted`, mais rien ne pouvait le déclencher : seul
 * l'exploitant, depuis son tableau de bord Stripe, pouvait annuler un
 * abonnement. Autrement dit, se désabonner exigeait de nous écrire.
 *
 * C'est un défaut produit — un client qui ne peut pas partir seul finit par
 * demander à sa banque — et c'est intenable vis-à-vis du droit de la
 * consommation et des règles des réseaux de cartes, qui exigent une résiliation
 * aussi simple que la souscription.
 *
 * ── Pourquoi le portail hébergé plutôt qu'un écran maison ───────────────────
 *
 * Résilier, changer de carte et éditer une facture supposent de manipuler des
 * données de paiement. Le portail Stripe les traite chez Stripe : aucune donnée
 * bancaire ne transite par NØDE OS, et le périmètre PCI reste nul. Un écran
 * maison ferait l'inverse pour un résultat moindre.
 *
 * ── Réservé au Dirigeant ────────────────────────────────────────────────────
 *
 * `requireManager` : un collaborateur ne résilie pas l'abonnement de
 * l'entreprise, et n'a pas à consulter ses factures.
 *
 * ── ⚠️  Le portail ne change NI de forfait NI de nombre de places ───────────
 *
 * Réglé chez Stripe, pas ici : `bpc_1UBIgPBfeheTnQxdIG0SzmKx`,
 * `subscription_update` COUPÉ le 29/09/2026 (décision de Matthias). Il
 * proposait encore le Starter à 29 € et le Pro à 69 € — les prix d'origine,
 * sans tranches — et laissait le client choisir son nombre de places : il
 * pouvait payer moins que la grille, et moins de places qu'il n'en occupe.
 * Un changement de forfait passe par `api/stripe/checkout`, qui vérifie le prix
 * chez Stripe ; les places suivent les invitations acceptées (`billing/sieges`).
 * Le portail garde la carte, les factures et la résiliation. Ne pas le
 * rouvrir depuis le tableau de bord Stripe sans relire ceci.
 */
export async function POST() {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        error: "billing_unavailable",
        message:
          "Le paiement n'est pas configuré sur cette instance : aucun portail de facturation à ouvrir.",
      },
      { status: 503 },
    );
  }

  const envProblem = stripeEnvironmentProblem();
  if (envProblem) {
    console.error(`[stripe] ${envProblem}`);
    return NextResponse.json(
      { error: "billing_misconfigured", message: envProblem },
      { status: 503 },
    );
  }

  // Le portail crée une session côté Stripe à chaque appel : on borne pour
  // qu'un clic répété ne serve pas de générateur de requêtes vers leur API.
  const limited = await enforceRateLimit("portal", session.tenantId);
  if (limited) return limited;

  // ── L'identifiant client vient de la BASE, jamais de la requête ────────────
  //
  // Accepter un `customerId` du navigateur donnerait à n'importe quel Dirigeant
  // le portail de facturation d'une AUTRE entreprise : ses factures, ses
  // moyens de paiement, et le pouvoir de résilier son abonnement.
  const customerId = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ stripe_customer_id: string | null }>(
      "SELECT stripe_customer_id FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return rows[0]?.stripe_customer_id ?? null;
  });

  if (!customerId) {
    // Cas normal d'un Freemium qui n'a jamais payé : il n'existe pas encore chez
    // Stripe. Ce n'est pas une erreur, c'est un état — le message le dit.
    return NextResponse.json(
      {
        error: "no_subscription",
        message:
          "Aucun abonnement en cours : il n'y a ni facture ni moyen de paiement à gérer.",
      },
      { status: 400 },
    );
  }

  // Même source que `checkout` : une seule variable décrit l'adresse publique.
  const siteTenant = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ frappe_site: string | null }>(
      "SELECT frappe_site FROM tenants WHERE id = $1",
      [session.tenantId],
    );
    return rows[0]?.frappe_site ?? null;
  });
  const baseUrl = process.env.NODE_OS_PUBLIC_URL ?? "";

  try {
    const portal = await stripe().billingPortal.sessions.create({
      customer: customerId,
      // Même règle : le client revient dans SON espace, pas sur la racine où
      // il serait déconnecté. `site` est déjà résolu plus haut pour le portail.
      return_url: siteTenant
        ? tenantUrl(siteTenant, "/settings/billing")
        : `${baseUrl}/settings/billing`,
    });
    return NextResponse.json({ url: portal.url });
  } catch (err) {
    // Le détail part dans le journal, pas au client : les erreurs Stripe citent
    // des identifiants de compte et de client.
    console.error("[stripe portal]", err);
    return NextResponse.json(
      {
        error: "portal_unavailable",
        message:
          "Le portail de facturation n'a pas pu être ouvert. Réessayez dans un instant.",
      },
      { status: 502 },
    );
  }
}
