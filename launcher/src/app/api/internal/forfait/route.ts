import { NextResponse, type NextRequest } from "next/server";
import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { isPlanId, planOf } from "@/config/plans";
import { appliquerForfait } from "@/lib/tenancy/forfait";

/**
 * POST /api/internal/forfait — accorde un forfait sans passage en caisse.
 *
 * ── À quoi cela sert, et à quoi cela ne sert pas ────────────────────────────
 *
 * À l'exploitant : compte interne, compte de démonstration, geste commercial,
 * réparation d'un abonnement dont le webhook s'est perdu. PAS au client, qui
 * passe par Stripe — et dont le webhook appelle exactement la même fonction.
 *
 * ⚠️  CETTE ROUTE N'EST PAS UN PAIEMENT. Elle pose le forfait, les crédits, les
 *     logiciels et les rôles ; elle ne crée AUCUN abonnement. Deux conséquences
 *     qu'il faut connaître avant de s'en servir :
 *
 *       • les crédits ne se renouvellent pas tout seuls. Le renouvellement est
 *         piloté par `invoice.paid` chez Stripe — sans abonnement, il n'arrive
 *         jamais. La réponse le dit, et la référence d'idempotence est mensuelle
 *         pour qu'un rappel de la commande, le mois suivant, recharge le pool
 *         sans jamais le doubler dans le même mois ;
 *       • rien ne sera facturé. C'est le but, et c'est aussi ce qui interdit
 *         d'exposer cette route au public.
 *
 * ── Pourquoi elle est sûre ──────────────────────────────────────────────────
 *
 * Deux barrières, et il faut les deux :
 *
 *   1. `INTERNAL_TASK_TOKEN`, comparé en TEMPS CONSTANT. Absent, la route est
 *      REFUSÉE (503) et non ouverte — une route qui accorde des forfaits ne doit
 *      jamais tomber en mode permissif.
 *   2. Caddy répond 404 sur tout `/api/internal/*` venu d'Internet (vérifié en
 *      direct). L'ordonnanceur l'atteint par le réseau Docker.
 *
 * Sans la seconde, une fuite du jeton laisserait n'importe qui s'offrir
 * Enterprise. Sans la première, le réseau Docker suffirait.
 */

export const dynamic = "force-dynamic";

function egaliteTempsConstant(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function POST(request: NextRequest) {
  const attendu = process.env.INTERNAL_TASK_TOKEN ?? "";
  if (!attendu) {
    console.error(
      "[forfait] INTERNAL_TASK_TOKEN absent : la route est refusée. " +
        "Une route qui accorde des forfaits ne s'ouvre pas faute de configuration.",
    );
    return NextResponse.json({ error: "task_token_not_configured" }, { status: 503 });
  }

  const fourni = request.headers.get("x-internal-token") ?? "";
  if (!egaliteTempsConstant(fourni, attendu)) {
    // 404 et non 403 : la route n'existe pas pour qui n'a pas le jeton.
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const plan = corps.plan;
  if (!isPlanId(plan)) {
    return NextResponse.json(
      { error: "Forfait inconnu. Attendu : en_attente, freemium, essentiel, starter, pro_business, enterprise." },
      { status: 400 },
    );
  }

  // ── Désigner l'entreprise par l'ADRESSE de son Dirigeant ──────────────────
  //
  // Plutôt que par un identifiant technique : c'est ce que l'exploitant a sous
  // la main, et cela évite la faute la plus coûteuse de cette route — accorder
  // un forfait au mauvais client à cause d'un UUID mal recopié. L'adresse est
  // unique à l'échelle de l'instance (index `users_email_lower_key`), donc elle
  // désigne au plus une entreprise.
  const email = typeof corps.email === "string" ? corps.email.trim().toLowerCase() : "";
  const tenantDemande = typeof corps.tenant === "string" ? corps.tenant : "";
  if (!email && !tenantDemande) {
    return NextResponse.json(
      { error: "Indiquez `email` (celle d'un membre de l'entreprise) ou `tenant`." },
      { status: 400 },
    );
  }

  // ⚠️  LA RÉSOLUTION PASSE PAR `user_directory`, ET C'EST OBLIGATOIRE.
  //
  //     `users` est sous RLS FORCÉE : hors contexte de tenant, la politique
  //     `tenant_id = app_current_tenant()` ne rend AUCUNE ligne. Une requête
  //     `withoutTenant` sur `users` répond donc « aucune entreprise » pour un
  //     compte qui existe — un faux négatif parfaitement silencieux, sur lequel
  //     cette route s'est cassé les dents à son premier essai.
  //
  //     `user_directory` est l'index d'amorçage prévu pour cette question
  //     exacte : la SEULE table volontairement hors RLS, maintenue par un
  //     trigger, et déjà utilisée par l'ouverture de session. Ses adresses y
  //     sont stockées en minuscules par le trigger.
  const tenantId = tenantDemande
    ? tenantDemande
    : await withoutTenant(async (tx) => {
        const { rows } = await tx.query<{ tenant_id: string }>(
          "SELECT tenant_id FROM user_directory WHERE email = $1",
          [email],
        );
        return rows[0]?.tenant_id ?? null;
      });

  if (!tenantId) {
    return NextResponse.json({ error: "Aucune entreprise pour cette référence." }, { status: 404 });
  }

  // Le reste passe par la RLS normalement, une fois le tenant connu.
  const cible = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ nom: string; plan: string; dirigeant: string | null }>(
      `SELECT t.name AS nom, t.plan,
              (SELECT email FROM users
                WHERE tenant_id = t.id AND role = 'manager' AND deactivated_at IS NULL
                ORDER BY created_at LIMIT 1) AS dirigeant
         FROM tenants t WHERE t.id = $1`,
      [tenantId],
    );
    return rows[0] ?? null;
  });

  if (!cible) {
    return NextResponse.json({ error: "Aucune entreprise pour cette référence." }, { status: 404 });
  }

  // ── L'idempotence est MENSUELLE ───────────────────────────────────────────
  //
  // `exploitant:<plan>:<AAAA-MM>` : rejouer la commande dans le même mois ne
  // recharge pas le pool (le don est déjà journalisé sous cette référence), et
  // la rejouer le mois suivant le remet à niveau. C'est ce qui donne à un compte
  // sans abonnement un renouvellement volontaire, à défaut d'un automatique.
  //
  // L'appelant peut imposer sa propre référence — pour rattraper un webhook
  // perdu en reprenant celle de l'événement Stripe, par exemple.
  const maintenant = new Date();
  const mois = `${maintenant.getUTCFullYear()}-${String(maintenant.getUTCMonth() + 1).padStart(2, "0")}`;
  const ref =
    typeof corps.ref === "string" && corps.ref ? corps.ref : `exploitant:${plan}:${mois}`;

  const rapport = await appliquerForfait({
    tenantId,
    plan,
    ref,
    raison: `exploitant:${plan}`,
    origine: "exploitant",
  });

  const definition = planOf(plan);
  return NextResponse.json({
    entreprise: cible.nom,
    dirigeant: cible.dirigeant,
    forfaitPrecedent: rapport.forfaitPrecedent,
    forfait: plan,
    libelle: definition.labelFr,
    credits: definition.monthlyCredits,
    sieges: definition.maxSeats,
    logicielsEnfiles: rapport.logicielsEnfiles,
    siegesDesactives: rapport.siegesDesactives,
    accesMisAJour: rapport.accesMisAJour,
    modules: rapport.modules,
    ref,
    // Dit à chaque appel, jamais dans la seule documentation : c'est la
    // conséquence qu'on oublie six mois plus tard, quand le pool se vide.
    avertissement:
      "Aucun abonnement Stripe n'est créé : les crédits ne se renouvelleront pas d'eux-mêmes. Rejouez cette commande chaque mois pour les remettre à niveau.",
  });
}
