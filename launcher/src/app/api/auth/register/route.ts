import { NextResponse, type NextRequest } from "next/server";
import {
  provisionTenantWithManager,
  EmailAlreadyUsedError,
} from "@/lib/tenancy/provisioning";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { planOf, estPropose } from "@/config/plans";
import { redact } from "@/lib/privacy/pii";
import { COOKIE_BROUILLON, rattacher } from "@/lib/onboarding/brouillon";
import { enqueueSyncStandalone } from "@/lib/frappe-sync/queue";
import { consommerPreuve, natureDeLaPreuve } from "@/lib/auth/verification-email";
import { COOKIE_PREUVE, CHEMIN_DU_PORTEUR, attacheExigee, porteurValable } from "@/lib/auth/porteur-preuve";
import { noterRefusInscription } from "@/lib/admin/mesure";
import { mailPret } from "@/lib/mail/mailer";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { defaultSite } from "@/lib/tenancy/frappe-target";
import { inscriptionFermee, REPONSE_INSCRIPTION_FERMEE } from "@/lib/inscription-fermee";

/**
 * POST /api/auth/register — création d'un espace de travail complet.
 *
 * ── Ce que l'inscription acceptait sans contrôle ─────────────────────────────
 *
 *   • `plan` venait du client : `plan:"enterprise"` accordait 50 000 crédits ;
 *   • aucune politique de mot de passe côté serveur (« x » passait) ;
 *   • aucun plafond de sièges (`teamSize: 500` accepté) ;
 *   • rien n'était persisté ;
 *   • un faux cookie `sid` écrasait la session d'un utilisateur connecté.
 *
 * ── Ce que l'inscription IGNORAIT, et qui est désormais exploité ─────────────
 *
 * Le tunnel collecte le secteur, l'effectif, les collaborateurs à inviter et les
 * logiciels souhaités. Rien n'en était conservé. La fin du tunnel provisionne
 * maintenant réellement :
 *
 *   • la société ERPNext, avec le secteur en `domain` — sans elle `/app` est
 *     inutilisable, ERPNext ouvrant son assistant de configuration ;
 *   • le compte Frappe du Dirigeant et ses rôles par logiciel ;
 *   • le cloisonnement de ses données sur cette société ;
 *   • les invitations des collaborateurs saisis, sous plafond de sièges ;
 *   • la liste des logiciels retenus.
 *
 * Le forfait reste `freemium` quoi qu'il arrive : seul le webhook Stripe le fait
 * évoluer, à réception d'un paiement vérifié.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Politique minimale, alignée sur l'indicateur affiché par le tunnel. */
function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Le mot de passe doit faire au moins 8 caractères.";
  if (!/[A-Z]/.test(password)) return "Le mot de passe doit contenir une majuscule.";
  if (!/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return "Le mot de passe doit contenir un chiffre ou un caractère spécial.";
  }
  return null;
}

/**
 * Le mot de passe passe-t-il la politique de FRAPPE ?
 *
 * ── Le défaut que ce contrôle ferme (24/09/2026) ───────────────────────────
 *
 * Deux règles coexistaient : la nôtre (ci-dessus) et celle de Frappe, plus
 * stricte (score zxcvbn ≥ 2, réglé sur tous les sites). Un client a choisi un
 * mot de passe que la nôtre acceptait et que Frappe a refusé — APRÈS l'écran
 * « espace créé ». Son espace est resté « Provisionnement inachevé », sans
 * compte sur son site, et rien ne le lui disait.
 *
 * On pose donc à Frappe la question même qu'il posera à la création
 * (`test_password_strength`, ouverte aux invités), sur le site par défaut : les
 * sites partagent le même réglage. Le site du client n'existe pas encore.
 *
 * ⚠️  En cas de panne, on laisse passer (journalisé) : le worker a un repli qui
 *     crée le compte sans mot de passe si Frappe le refuse quand même. Bloquer
 *     toutes les inscriptions parce que ce contrôle est indisponible serait
 *     pire que le défaut qu'il prévient.
 */
async function refusParFrappe(
  password: string,
  fullName: string,
  email: string,
): Promise<string | null> {
  const base = frappeBaseUrl();
  if (!base) return null;
  const site = defaultSite();
  try {
    const r = await fetch(`${base}/api/method/frappe.core.doctype.user.user.test_password_strength`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(site ? { "X-Frappe-Site-Name": site } : {}),
      },
      // Mêmes données que celles que Frappe comparera à la création du compte.
      body: JSON.stringify({ new_password: password, user_data: [fullName, "", "", email, ""] }),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!r.ok) {
      console.warn(`[register] contrôle du mot de passe par Frappe indisponible (HTTP ${r.status})`);
      return null;
    }
    const d = (await r.json().catch(() => null)) as {
      message?: { feedback?: { password_policy_validation_passed?: boolean } };
    } | null;
    if (d?.message?.feedback?.password_policy_validation_passed !== false) return null;
    return "Ce mot de passe ressemble à un mot de passe courant et serait facile à deviner. Choisissez-en un plus long — par exemple trois ou quatre mots sans rapport entre eux, avec un chiffre.";
  } catch (err) {
    console.warn("[register] contrôle du mot de passe par Frappe indisponible", err);
    return null;
  }
}

export async function POST(req: NextRequest) {
  // Avant tout le reste, y compris le compteur de débit : la porte est close.
  if (inscriptionFermee()) return NextResponse.json(REPONSE_INSCRIPTION_FERMEE, { status: 410 });

  // Rate limit par IP : à ce stade il n'y a pas encore de tenant à qui imputer.
  const limited = await enforceRateLimit("register", callerIp(req));
  if (limited) {
    await noterRefusInscription("espace", "trop_de_demandes", req);
    return limited;
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      fullName?: string;
      email?: string;
      companyName?: string;
      password?: string;
      industry?: string;
      teamSize?: number;
      invitedEmails?: string[];
      selectedModules?: string[];
      aiConversationsShared?: boolean;
      customAppRoles?: Record<string, string>;
      requestedPlan?: string;
      country?: string;
      currency?: string;
      // `plan` et `role` sont volontairement ignorés s'ils sont envoyés :
      // c'étaient les vecteurs d'élévation de privilèges.
    };

    const fullName = body.fullName?.trim() ?? "";
    const email = body.email?.trim().toLowerCase() ?? "";
    const companyName = body.companyName?.trim() ?? "";
    const password = body.password ?? "";

    if (!fullName || !email || !companyName) {
      await noterRefusInscription("espace", "champs_manquants", req);
      return NextResponse.json(
        { error: "missing_fields", message: "Veuillez remplir tous les champs obligatoires." },
        { status: 400 },
      );
    }
    if (!EMAIL_PATTERN.test(email)) {
      await noterRefusInscription("espace", "adresse_invalide", req);
      return NextResponse.json(
        { error: "invalid_email", message: "Adresse e-mail invalide." },
        { status: 400 },
      );
    }

    // ── Faut-il un mot de passe ? ─────────────────────────────────────────
    //
    // Pas quand Google ou Microsoft vient de prouver l'adresse : la personne
    // entrera comme elle s'est inscrite, et lui faire composer un mot de passe
    // dont elle n'a pas besoin était l'écran où l'on perdait le plus de monde
    // (4 retours de Google sur 7 abandonnés là, relevé du 11/10/2026).
    //
    // ⚠️  C'est la PREUVE EN BASE qui le dit, jamais le navigateur : `via=google`
    //     dans l'adresse ou dans le corps ne vaut rien. Elle est seulement LUE
    //     ici ; elle est consommée plus bas, et c'est ce qui est réellement
    //     consommé qui décide de ce qui est créé.
    const messagerie = mailPret();
    const nature = messagerie ? await natureDeLaPreuve(email) : null;
    const sansMotDePasse = nature === "fournisseur";

    if (!sansMotDePasse) {
      if (!password) {
        await noterRefusInscription("espace", "mot_de_passe_requis", req);
        return NextResponse.json(
          { error: "mot_de_passe_requis", message: "Choisissez un mot de passe pour votre espace." },
          { status: 400 },
        );
      }
      const pwdProblem = passwordProblem(password) ?? (await refusParFrappe(password, fullName, email));
      if (pwdProblem) {
        await noterRefusInscription("espace", "mot_de_passe_faible", req);
        return NextResponse.json({ error: "weak_password", message: pwdProblem }, { status: 400 });
      }
    }

    // L'effectif est borné avant d'atteindre la base : c'est une donnée
    // déclarative, pas un droit, et une valeur absurde n'a pas à être stockée.
    const declaredTeamSize =
      typeof body.teamSize === "number" && body.teamSize > 0
        ? Math.min(Math.floor(body.teamSize), 10_000)
        : undefined;

    // ── L'adresse doit avoir été PROUVÉE ──────────────────────────────────
    //
    // Deux chemins y mènent, et un seul contrôle les couvre : le code à six
    // chiffres saisi dans le tunnel, ou la confirmation de Google. Les deux
    // déposent la même ligne en base ; le client ne transporte aucun jeton et
    // ne peut donc rien forger.
    //
    // Sans ce contrôle, un formulaire anonyme provisionnait un site Frappe
    // complet — et pouvait le faire AU NOM d'une adresse tierce, qui se voyait
    // ensuite opposer `email_already_used` pour toujours.
    //
    // Placé APRÈS les contrôles bon marché (format, mot de passe) et juste
    // AVANT le provisionnement : la preuve est consommée définitivement, et
    // la brûler sur un mot de passe trop court obligerait à redemander un
    // code pour une faute de frappe.
    //
    // Instance sans messagerie : aucun code ne peut partir, et exiger la preuve
    // rendrait le produit inutilisable. On laisse alors passer, en le disant
    // dans les journaux — c'est un défaut de configuration, pas un mode de
    // fonctionnement.
    //
    // ── Et prouvée ICI, dans ce navigateur ────────────────────────────────
    //
    // La preuve est rattachée à l'adresse : sans le témoin signé que reçoit le
    // navigateur qui l'a obtenue (`lib/auth/porteur-preuve`), quiconque
    // connaît l'adresse pouvait créer l'espace à la place de la personne
    // pendant l'heure où la preuve vaut.
    //
    // ⚠️  Le témoin est contrôlé AVANT de consommer la preuve : la tentative
    //     d'un autre navigateur ne doit pas brûler celle de la personne.
    const nonVerifiee = async () => {
      await noterRefusInscription("espace", "adresse_non_verifiee", req);
      return NextResponse.json(
        {
          error: "email_non_verifie",
          message: "Cette adresse n'a pas été vérifiée. Reprenez l'inscription pour recevoir un code.",
        },
        { status: 403 },
      );
    };

    let consommee: Awaited<ReturnType<typeof consommerPreuve>> = null;
    if (messagerie) {
      if (attacheExigee()) {
        if (!porteurValable(req.cookies.get(COOKIE_PREUVE)?.value, email, new Date())) return nonVerifiee();
      } else {
        console.warn(
          "[register] clé de signature absente : la preuve d'adresse n'est pas rattachée au navigateur.",
        );
      }
      consommee = await consommerPreuve(email);
      // La preuve lue plus haut n'est plus celle qui vient d'être consommée
      // (un code redemandé entre-temps) : sans mot de passe, on ne crée rien.
      if (!consommee || (sansMotDePasse && consommee !== "fournisseur")) return nonVerifiee();
    } else {
      console.warn(
        "[register] aucune messagerie configurée : inscription acceptée SANS vérification d'adresse.",
      );
    }

    // Prouvée par un fournisseur : AUCUN mot de passe n'est posé, même si le
    // navigateur en envoie un. La personne entre par Google ou Microsoft, et
    // peut en créer un quand elle veut par « Mot de passe oublié ».
    const motDePasse = consommee === "fournisseur" ? undefined : password;

    const result = await provisionTenantWithManager({
      companyName,
      fullName,
      email,
      password: motDePasse,
      industry: body.industry,
      declaredTeamSize,
      invitedEmails: Array.isArray(body.invitedEmails) ? body.invitedEmails.slice(0, 50) : [],
      // `undefined` et NON `[]` quand le client n'envoie rien : le
      // provisionnement distingue les deux. Une liste vide veut dire « aucun
      // logiciel », l'absence veut dire « ceux du forfait ».
      selectedModules: Array.isArray(body.selectedModules)
        ? body.selectedModules
        : undefined,
      // Seul un booléen franc est retenu : une chaîne "false" venant d'un
      // client mal formé serait vraie en JavaScript, donc partagerait des
      // conversations que le client voulait privées.
      aiConversationsShared:
        typeof body.aiConversationsShared === "boolean" ? body.aiConversationsShared : undefined,
      requestedAppRoles: body.customAppRoles,
      // Validé avant d'atteindre la base : une valeur inconnue — ou un forfait
      // qui n'est plus proposé (`freemium`), ou un état (`en_attente`) — est
      // ramenée à Essentiel. Elle n'accorde rien de toute façon : seul le
      // webhook Stripe fait évoluer le forfait effectif.
      requestedPlan: estPropose(body.requestedPlan) ? body.requestedPlan : "essentiel",
      country: body.country,
      currency: body.currency,
    });

    console.info(
      `[register] espace créé pour ${redact(email)} — société « ${result.companyName} », ` +
        `${result.activatedModules.length} logiciel(s), ${result.invited.length} invitation(s)`,
    );

    // ── Reprise du brouillon d'onboarding ─────────────────────────────────
    //
    // Le visiteur a pu déposer ses fichiers AVANT de créer son espace, pour
    // voir ce que NØDE OS en ferait. Ces fiches attendent, rattachées au cookie
    // anonyme. On les relie au tenant et on enfile leur import : la file étant
    // FIFO, il s'exécutera APRÈS le provisionnement, donc quand le site existe.
    //
    // Un échec ici ne doit pas faire échouer l'inscription : le compte est
    // créé, et perdre un import est infiniment moins grave que perdre le
    // client.
    const jetonBrouillon = req.cookies.get(COOKIE_BROUILLON)?.value ?? "";
    if (jetonBrouillon) {
      try {
        const nombre = await rattacher(jetonBrouillon, result.tenantId);
        if (nombre > 0) {
          await enqueueSyncStandalone({
            tenantId: result.tenantId,
            userId: result.userId,
            operation: "import_fiches",
            payload: {},
          });
          console.info(
            `[register] ${nombre} fiche(s) d'onboarding reprises pour ${result.tenantId}.`,
          );
        }
      } catch (err) {
        console.error("[register] reprise du brouillon impossible", err);
      }
    }

    // ⚠️  Aucun cookie de SESSION posé ici. Le seul émetteur légitime de `sid`
    //     est Frappe, via POST /api/method/login. Le compte pourra se connecter
    //     dès que la synchronisation ERP aura abouti — l'écran de suivi le
    //     signale.
    const reponse = NextResponse.json(
      {
        success: true,
        // Dit à l'écran de fin comment la personne entrera : par son
        // fournisseur, puisqu'aucun mot de passe n'a été posé.
        sansMotDePasse: motDePasse === undefined,
        tenantId: result.tenantId,
        userId: result.userId,
        plan: result.plan,
        planLabel: planOf(result.plan).labelFr,
        creditsBalance: result.creditsBalance,
        maxSeats: result.maxSeats,
        companyName: result.companyName,
        appRoles: result.appRoles,
        activatedModules: result.activatedModules,
        invited: result.invited,
        invitationsSkipped: result.invitationsSkipped,
        frappeSynced: result.frappeSynced,
        // Jeton de suivi : l'utilisateur ne peut pas encore se connecter, il lui
        // faut donc un autre porteur d'autorisation pour consulter l'avancement.
        onboardingToken: result.onboardingToken,
        // Écart entre ce qui a été choisi et ce qui est attribué, à annoncer
        // clairement plutôt qu'à masquer.
        requestedPlan: result.requestedPlan,
        requestedPlanLabel: planOf(result.requestedPlan).labelFr,
        paymentRequired: result.requestedPlan !== result.plan,
      },
      { status: 201 },
    );
    // Le témoin a servi : la preuve est consommée, il ne vaut plus rien.
    reponse.cookies.set(COOKIE_PREUVE, "", { path: CHEMIN_DU_PORTEUR, maxAge: 0 });
    return reponse;
  } catch (error) {
    if (error instanceof EmailAlreadyUsedError) {
      await noterRefusInscription("espace", "adresse_deja_utilisee", req);
      return NextResponse.json(
        {
          error: "email_already_used",
          message: "Un compte existe déjà pour cette adresse e-mail.",
        },
        { status: 409 },
      );
    }

    console.error("[register]", error);
    await noterRefusInscription("espace", "erreur_technique", req);
    return NextResponse.json(
      {
        error: "registration_failed",
        message: "Une erreur est survenue lors de la création de votre espace.",
      },
      { status: 500 },
    );
  }
}
