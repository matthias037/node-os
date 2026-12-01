import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { withoutTenant, withTenant } from "@/lib/db/tenant";
import { isDatabaseConfigured } from "@/lib/db/pool";
import { redact } from "@/lib/privacy/pii";
import { planOf, isPlanId } from "@/config/plans";
import { siteFromHost, tenantUrl } from "@/lib/tenancy/site-name";
import { creerTicket } from "@/lib/auth/sso-google";
import { defaultSite } from "@/lib/tenancy/frappe-target";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";

/**
 * POST /api/auth/login — connexion, relayée vers Frappe par le launcher.
 *
 * ── Pourquoi cette route existe (et pourquoi l'ancienne était à supprimer) ───
 *
 * Une route `/api/auth/login` existait déjà : elle ne vérifiait AUCUN mot de
 * passe et renvoyait un compte Dirigeant `pro_business` en dur, à tout appelant.
 * Elle a été supprimée en phase 0. Le navigateur appelait alors directement
 * `POST /api/method/login` de Frappe.
 *
 * Appeler Frappe en direct fonctionne, mais laisse un trou : le launcher ne voit
 * jamais passer les tentatives de connexion, donc **le rate limit `login` défini
 * dans `lib/rate-limit.ts` n'était appliqué à rien**. Le brute-force restait
 * possible, limité seulement par Frappe.
 *
 * Cette route relaie donc la connexion :
 *   1. rate limit par IP, avant tout appel réseau ;
 *   2. délégation à Frappe, qui reste la seule autorité sur le mot de passe ;
 *   3. transmission telle quelle du cookie `sid` émis par Frappe ;
 *   4. enrichissement de la réponse avec le contexte tenant (forfait, rôle),
 *      que Frappe ignore.
 *
 * ⚠️  Le launcher ne fabrique JAMAIS de session. Le cookie provient de Frappe et
 *     n'est que recopié — c'est ce qui préserve le SSO par origine unique avec
 *     /crm et /app.
 */



/** Au-delà, on considère Frappe en défaut plutôt que lent. */
const LOGIN_TIMEOUT_MS = 15_000;

interface TenantContext {
  tenantId: string;
  plan: string;
  planLabel: string;
  role: "manager" | "employee";
  tenantName: string;
  creditsBalance: number;
  onboardingCompleted: boolean;
  /** Site Frappe dédié, `null` pour les tenants restés sur le site partagé. */
  frappeSite: string | null;
}

/**
 * Contexte tenant de l'utilisateur qui vient de se connecter.
 *
 * Renvoie `null` sans faire échouer la connexion : un compte Frappe légitime
 * peut ne pas avoir de tenant (l'`Administrator` de l'instance, par exemple).
 * Refuser la connexion dans ce cas empêcherait toute administration.
 */
async function loadTenantContext(email: string): Promise<TenantContext | null> {
  if (!isDatabaseConfigured()) return null;

  try {
    const directory = await withoutTenant((tx) =>
      tx.query<{ tenant_id: string }>(
        "SELECT tenant_id FROM user_directory WHERE email = $1",
        [email.toLowerCase()],
      ),
    );
    const tenantId = directory.rows[0]?.tenant_id;
    if (!tenantId) return null;

    return await withTenant(tenantId, async (tx) => {
      const { rows } = await tx.query<{
        role: "manager" | "employee";
        name: string;
        plan: string;
        credits_pool_balance: number;
        onboarding_completed_at: Date | null;
        frappe_site: string | null;
      }>(
        `SELECT u.role, t.name, t.plan, t.credits_pool_balance,
                t.onboarding_completed_at, t.frappe_site
           FROM users u JOIN tenants t ON t.id = u.tenant_id
          WHERE LOWER(u.email) = $1 AND u.deactivated_at IS NULL`,
        [email.toLowerCase()],
      );
      const row = rows[0];
      if (!row || !isPlanId(row.plan)) return null;

      return {
        tenantId,
        plan: row.plan,
        planLabel: planOf(row.plan).labelFr,
        role: row.role,
        tenantName: row.name,
        creditsBalance: row.credits_pool_balance,
        onboardingCompleted: row.onboarding_completed_at !== null,
        frappeSite: row.frappe_site,
      };
    });
  } catch (err) {
    // Le contexte est un confort d'affichage : son échec ne doit pas empêcher
    // une connexion par ailleurs valide.
    console.error("[login] contexte tenant illisible", err);
    return null;
  }
}

/**
 * Extrait le `sid` des cookies posés par Frappe.
 *
 * Frappe pose plusieurs cookies (`sid`, `full_name`, `user_id`, `system_user`).
 * Seul `sid` porte la session ; les autres sont du confort d'affichage que le
 * sous-domaine reconstruira lui-même.
 */
function sidDesCookies(reponse: Response): string | null {
  for (const cookie of reponse.headers.getSetCookie?.() ?? []) {
    const m = /^sid=([^;]+)/.exec(cookie.trim());
    // `Max-Age=0` : Frappe efface le cookie au lieu d'en poser un.
    if (m && m[1] && m[1] !== "Guest") return decodeURIComponent(m[1]);
  }
  return null;
}

export async function POST(request: NextRequest) {
  // Avant tout appel réseau : c'est le point qui manquait.
  const limited = await enforceRateLimit("login", callerIp(request));
  if (limited) return limited;

  if (!frappeBaseUrl()) {
    console.error("[login] FRAPPE_INTERNAL_URL absent : connexion impossible.");
    return NextResponse.json(
      { error: "auth_unavailable", message: "Le service d'authentification est indisponible." },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    usr?: string;
    pwd?: string;
  };

  const usr = body.usr?.trim() ?? "";
  const pwd = body.pwd ?? "";

  if (!usr || !pwd) {
    return NextResponse.json(
      { error: "missing_credentials", message: "Veuillez saisir votre identifiant et votre mot de passe." },
      { status: 400 },
    );
  }

  // ── Sur quel site ce compte vit-il ? ───────────────────────────────────────
  //
  // Chaque entreprise a sa propre base Frappe : le compte n'existe QUE sur le
  // site de son tenant. Relayer la connexion sans le préciser l'enverrait au
  // site par défaut, où l'utilisateur est inconnu — un échec systématique.
  //
  // Le contexte est chargé avant l'appel pour cette raison. Il ne divulgue rien :
  // sa présence ne change que la destination de la requête, jamais la réponse
  // rendue à un mot de passe invalide, qui reste un 401 uniforme.
  const context = await loadTenantContext(usr);
  const requestSite = siteFromHost(request.headers.get("host"));

  // Site du tenant : `null` pour un compte d'avant le multi-site, ou pour
  // l'Administrator de l'instance. C'est lui qui décide de la redirection.
  const targetSite = context?.frappeSite ?? null;

  // Site auquel la requête est effectivement adressée. Un compte sans site
  // dédié vit sur le site d'héritage, qu'il faut nommer explicitement : sans
  // en-tête, Frappe résoudrait le site depuis l'hôte du conteneur, qui n'en est
  // pas un.
  //
  // Exception pour l'exploitant : il doit pouvoir ouvrir une session sur l'hôte
  // racine (où vit /admin) comme sur le sous-domaine de son entreprise. On
  // relaie donc vers le site de l'hôte DEMANDÉ, et non vers celui de son tenant.
  // ── L'exception d'exploitant ne vaut que sur un VRAI site ────────────────
  //
  // Elle existait pour que l'exploitant ouvre une session sur l'hôte racine, où
  // vit /admin. Mais elle relayait vers `defaultSite()` dès que l'hôte demandé
  // n'était pas un site — c'est-à-dire précisément sur l'hôte racine, qui n'en
  // est pas un. Son compte vit sur le site de SON entreprise, jamais sur le
  // site par défaut : Frappe répondait donc « identifiants invalides » à un mot
  // de passe pourtant correct.
  //
  // Le même piège se refermait sur son propre sous-domaine : après un
  // changement de domaine, `siteFromHost` ne reconnaît plus les tenants restés
  // sur l'ancien suffixe, rend `null`, et l'exception s'appliquait là aussi.
  // L'exploitant ne pouvait donc se connecter NULLE PART.
  //
  // On ne garde l'exception que lorsque l'hôte demandé est réellement identifié
  // comme un site — le seul cas qu'elle visait.
  const isOperator = isSuperAdminEmail(usr);
  const operateurSurUnSite = isOperator && requestSite !== null;

  // ── Sites à essayer, dans l'ordre ────────────────────────────────────────
  //
  // Un seul, sauf pour l'exploitant arrivant sur l'hôte racine. Là, DEUX
  // comptes portent la même adresse sur deux sites différents :
  //
  //   • celui du SITE PAR DÉFAUT, qui ouvre /admin. C'est lui que
  //     `currentRequestSite()` interrogera ensuite — sur l'hôte racine,
  //     `siteFromHost` rend `null` et le code retombe sur `defaultSite()`
  //     (lib/frappe-server.ts). Aucun autre site ne peut servir /admin, quel
  //     que soit son nom ;
  //   • celui de SON ENTREPRISE, qui ouvre le produit.
  //
  // On tente donc l'exploitation d'abord, puis on retombe sur l'entreprise.
  // La version précédente n'essayait que le premier : le jour où le compte
  // d'exploitation n'existait pas encore, elle rendait « identifiants
  // invalides » sur un mot de passe correct, sans rien pour le distinguer
  // d'une faute de frappe.
  //
  // ⚠️  Deux tentatives, donc deux vérifications de mot de passe. Ce n'est PAS
  //     un contournement du plafond de connexions : la limitation par IP a
  //     déjà été appliquée plus haut, une fois pour l'appel, et les deux
  //     échecs rendent le même 401 indifférencié.
  const siteParDefaut = defaultSite();
  const candidats: (string | null)[] = operateurSurUnSite
    ? [requestSite]
    : isOperator
      ? [...new Set([siteParDefaut, targetSite].filter(Boolean))]
      : [targetSite ?? siteParDefaut];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS);

  let frappeRes: Response | null = null;
  /** Site sur lequel l'authentification a RÉUSSI. Décide de la redirection. */
  let relaySite: string | null = null;
  /**
   * Le site d'EXPLOITATION a-t-il refusé ce mot de passe ?
   *
   * ⚠️  C'est le seul moyen de distinguer « cet exploitant n'a pas de compte
   *     d'administration » de « son mot de passe d'administration n'est plus le
   *     même que celui de son entreprise ». Sans cette variable, les deux cas se
   *     terminaient par le MÊME renvoi silencieux vers l'espace client — et
   *     l'exploitant, qui venait pour /admin, concluait « je n'arrive pas à me
   *     connecter à la page administrateur » sans jamais savoir pourquoi.
   */
  let exploitationRefusee = false;

  try {
    for (const candidat of candidats.length > 0 ? candidats : [null]) {
      const reponse = await fetch(`${frappeBaseUrl()}/api/method/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(candidat ? { "X-Frappe-Site-Name": candidat } : {}),
        },
        body: JSON.stringify({ usr, pwd }),
        cache: "no-store",
        signal: controller.signal,
      });
      if (reponse.status === 401 && candidat === siteParDefaut) {
        exploitationRefusee = true;
      }
      frappeRes = reponse;
      relaySite = candidat;
      // On ne réessaie que sur un REFUS. Une panne (5xx) ou un site absent
      // (404) sur le premier candidat n'a pas à faire tester le mot de passe
      // ailleurs : ce serait deviner à la place de l'administrateur.
      if (reponse.ok || reponse.status !== 401) break;
    }
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    console.error("[login] Frappe injoignable", err);
    return NextResponse.json(
      {
        error: "auth_backend_unreachable",
        message: aborted
          ? "Le service d'authentification n'a pas répondu à temps."
          : "Impossible de joindre le service d'authentification.",
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!frappeRes) {
    console.error("[login] aucun site candidat pour", redact(usr));
    return NextResponse.json(
      { error: "invalid_credentials", message: "Identifiants invalides." },
      { status: 401 },
    );
  }

  if (!frappeRes.ok) {
    // Message uniforme : distinguer « compte inconnu » de « mot de passe faux »
    // permettrait d'énumérer les comptes existants.
    console.warn(`[login] échec pour ${redact(usr)} (Frappe ${frappeRes.status})`);
    return NextResponse.json(
      { error: "invalid_credentials", message: "Identifiants invalides." },
      { status: 401 },
    );
  }

  const frappeBody = (await frappeRes.json().catch(() => null)) as {
    full_name?: string;
    home_page?: string;
  } | null;

  // ── Le compte est valide, mais pas sur cet hôte ────────────────────────────
  //
  // La session Frappe est liée au site, et son cookie `sid` est posé sans
  // attribut `Domain` : reçu sur `localhost`, il ne serait jamais renvoyé à
  // `acme-industries.localhost`, et l'utilisateur se retrouverait déconnecté au
  // premier écran. On ne transmet donc PAS les cookies ici — on renvoie
  // l'adresse de son espace.
  //
  // La vérification du mot de passe a délibérément lieu AVANT : une redirection
  // servie sans authentification révélerait quelles adresses ont un compte, et
  // sous quel nom d'entreprise.
  // Redirection SEULEMENT si la session ouverte est celle de l'entreprise.
  // L'exploitant authentifié sur le site par défaut reste sur l'hôte racine :
  // c'est là, et nulle part ailleurs, que /admin est servi.
  if (
    targetSite &&
    requestSite !== targetSite &&
    !operateurSurUnSite &&
    relaySite === targetSite
  ) {
    // ── L'exploitant dont les DEUX mots de passe ont divergé ────────────────
    //
    // ⚠️  Deux comptes portent son adresse, sur deux sites différents : celui de
    //     l'EXPLOITATION (qui ouvre /admin) et celui de SON ENTREPRISE. Ils ont
    //     chacun leur mot de passe, et rien ne les tient en phase — changer le
    //     second ne touche pas au premier.
    //
    //     Le renvoi silencieux vers l'espace client était alors incompréhensible :
    //     le mot de passe « marche », mais l'administration reste fermée. On le
    //     DIT, et on n'emmène nulle part — sans quoi le message ne serait jamais
    //     lu, l'écran de connexion sautant aussitôt vers l'autre domaine.
    if (isOperator && exploitationRefusee) {
      console.warn(
        `[login] ${usr} : mot de passe refusé sur ${siteParDefaut}, accepté sur ${targetSite}.`,
      );
      return NextResponse.json(
        {
          error: "wrong_host",
          message:
            "Ce mot de passe ouvre l'espace de votre entreprise, mais pas " +
            "l'administration de la plateforme : ce sont deux comptes distincts, " +
            "avec chacun le sien. Reposez celui d'administration avec " +
            "« ops/set-admin-password.sh », ou rendez-vous directement sur " +
            "l'espace de votre entreprise.",
          // Volontairement ABSENT : avec une adresse de renvoi, l'écran de
          // connexion saute avant que le message ne soit lu.
          redirectTo: null,
          email: usr,
          sessionPortee: false,
        },
        { status: 409 },
      );
    }

    // ── On l'emmène, on ne lui redemande pas son mot de passe ────────────────
    //
    // Il vient de le saisir, et il a été vérifié — sur le site de SON
    // entreprise, puisque `relaySite` vaut `targetSite`. Le renvoyer vers un
    // second formulaire lui ferait retaper la même chose pour rien, et beaucoup
    // renonceraient là en croyant s'être trompés.
    //
    // Le seul obstacle est technique : le cookie `sid` que Frappe vient de poser
    // est propre à cet hôte-ci. On range donc la session derrière un ticket à
    // usage unique, que le sous-domaine échangera contre le cookie.
    //
    // ⚠️  Le ticket N'EST PAS la session : 60 s de validité, valable pour ce
    //     seul site, et détruit à l'échange dans la même requête SQL. Il ne
    //     donne rien de plus que le mot de passe déjà fourni.
    const sid = sidDesCookies(frappeRes);
    if (sid && context) {
      try {
        const ticket = await creerTicket({
          tenantId: context.tenantId,
          frappeSite: targetSite,
          sid,
          email: usr,
        });
        return NextResponse.json(
          {
            error: "wrong_host",
            message: `Redirection vers l'espace de ${context.tenantName ?? "votre entreprise"}…`,
            redirectTo: tenantUrl(
              targetSite,
              `/api/auth/sso/finish?ticket=${encodeURIComponent(ticket)}`,
            ),
            email: usr,
            // Le client sait qu'il n'y a rien à ressaisir.
            sessionPortee: true,
          },
          { status: 409 },
        );
      } catch (err) {
        // Le ticket n'a pas pu être créé : on retombe sur l'ancien parcours
        // plutôt que d'échouer. L'utilisateur retape son mot de passe — c'est
        // moins agréable, ce n'est pas bloquant.
        console.error("[login] ticket de redirection impossible", err);
      }
    }

    return NextResponse.json(
      {
        error: "wrong_host",
        message: `L'espace de ${context?.tenantName ?? "votre entreprise"} a sa propre adresse.`,
        redirectTo: tenantUrl(targetSite, `/login?email=${encodeURIComponent(usr)}`),
        email: usr,
        sessionPortee: false,
      },
      { status: 409 },
    );
  }

  const response = NextResponse.json({
    success: true,
    user: usr,
    fullName: frappeBody?.full_name ?? null,
    tenant: context,
    // Signalé explicitement : un compte dont l'espace n'est pas encore
    // provisionné se connecte, mais ses logiciels ne sont pas prêts.
    onboardingPending: context ? !context.onboardingCompleted : false,
    // L'exploitant arrivé sur l'hôte racine est authentifié sur le site
    // d'EXPLOITATION, pas sur celui de son entreprise. `/apps` l'enverrait dans
    // l'espace client ; ici, seul /admin a un sens. Chemin local, jamais une
    // URL absolue : le cookie `sid` qu'on vient de poser ne suit pas l'hôte.
    apres:
      isOperator && !operateurSurUnSite && relaySite === siteParDefaut
        ? "/admin"
        : null,
  });

  // ── Recopie des cookies émis par FRAPPE ────────────────────────────────────
  //
  // `sid`, `full_name`, `user_id`, `system_user`… Ils sont transmis tels quels :
  // c'est Frappe qui les signe et les gère, et c'est ce partage sur une origine
  // unique qui fait fonctionner le SSO avec /crm et /app. Le launcher n'en
  // fabrique aucun.
  const setCookies = frappeRes.headers.getSetCookie?.() ?? [];
  for (const cookie of setCookies) {
    response.headers.append("set-cookie", cookie);
  }

  if (setCookies.length === 0) {
    // Frappe a répondu 200 sans poser de session : anomalie côté ERP.
    console.error("[login] Frappe a répondu 200 sans cookie de session.");
    return NextResponse.json(
      { error: "auth_no_session", message: "La session n'a pas pu être ouverte." },
      { status: 502 },
    );
  }

  return response;
}
