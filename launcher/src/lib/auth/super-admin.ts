import { NextResponse } from "next/server";
import {
  currentUser,
  isFrappeServerConfigured,
  requestTenantSite,
  FrappeServerError,
} from "@/lib/frappe-server";

/**
 * Contrôle d'accès du tableau de bord d'exploitation.
 *
 * ── Trois conditions, cumulatives ───────────────────────────────────────────
 *
 *   1. une session Frappe valide — l'identité reste vérifiée par Frappe, comme
 *      partout ailleurs ; ce module ne fabrique aucune authentification ;
 *   2. l'adresse figure dans `NODE_OS_ADMIN_EMAILS` ;
 *   3. la requête arrive sur l'hôte RACINE, jamais sur le sous-domaine d'un
 *      client.
 *
 * ── Pourquoi une variable d'environnement, et pas un drapeau en base ────────
 *
 * Un `is_super_admin` dans `users` serait modifiable par l'application
 * elle-même : n'importe quelle écriture non maîtrisée sur cette table — une
 * injection, un endpoint d'administration mal gardé, une erreur de migration —
 * deviendrait une élévation de privilège vers la lecture de TOUS les clients.
 *
 * Une variable d'environnement n'est modifiable que par qui a accès au serveur.
 * Le contour de l'attaque devient : « avoir déjà le serveur », auquel cas la
 * question ne se pose plus.
 *
 * ── Pourquoi l'hôte racine seulement ────────────────────────────────────────
 *
 * Le sous-domaine d'un client est SON espace. Y exposer une route qui lit les
 * données de tous les autres, fût-elle protégée, place la surface d'attaque au
 * mauvais endroit. Sur l'hôte racine, la règle est simple à énoncer et à
 * vérifier : aucune adresse d'entreprise ne sert jamais l'administration.
 *
 * ── 404 plutôt que 403 ──────────────────────────────────────────────────────
 *
 * Un 403 confirmerait l'existence de la route à qui la sonde. Le 404 ne dit
 * rien. Le coût est nul : la seule personne autorisée sait qu'elle existe.
 */

function allowedEmails(): Set<string> {
  return new Set(
    (process.env.NODE_OS_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdminAccessConfigured(): boolean {
  return allowedEmails().size > 0;
}

/**
 * Cette adresse est-elle celle d'un exploitant de la plateforme ?
 *
 * ── Pourquoi le relais de connexion en a besoin ─────────────────────────────
 *
 * Un client dont l'entreprise a son sous-domaine est renvoyé vers celui-ci
 * quand il tente de se connecter ailleurs : sa session Frappe est liée au site,
 * et le cookie `sid` ne suivrait pas.
 *
 * Appliquer la même règle à l'exploitant l'enfermerait hors de `/admin`, qui
 * n'est servi QUE sur l'hôte racine. Il doit donc pouvoir ouvrir une session des
 * deux côtés : sur l'hôte racine pour administrer la plateforme, sur le
 * sous-domaine de son entreprise pour l'utiliser comme n'importe quel client.
 *
 * Ce n'est pas un contournement de sécurité : la frontière reste la validité de
 * la session sur le site visé. Frappe refuse toute session qu'il ne connaît pas,
 * et la garde de `requireSession` vérifie en plus que l'hôte et le tenant
 * concordent. Cette exception ne touche qu'à la REDIRECTION, un confort.
 */
export function isSuperAdminEmail(email: string): boolean {
  return allowedEmails().has(email.trim().toLowerCase());
}

export interface SuperAdmin {
  email: string;
}

/**
 * Pourquoi l'accès est refusé.
 *
 * ⚠️  Cette distinction ne fuit RIEN, et elle ferme une impasse réelle. Le
 *     proxy ne regarde que la PRÉSENCE du cookie `sid` : avec un cookie mort —
 *     session expirée, ou évincée par la règle de session unique — il laisse
 *     passer, et `/admin` rendait alors 404. L'utilisateur ne pouvait ni entrer
 *     ni atteindre la page de connexion, et ne pouvait pas effacer le cookie
 *     lui-même puisqu'il est `HttpOnly`.
 *
 *     « Pas de session » mérite donc le même traitement que l'absence de
 *     cookie : un renvoi vers /login. C'est déjà ce que fait le proxy pour un
 *     visiteur sans cookie — on ne révèle rien de plus.
 *
 *     « Session valide mais adresse non autorisée » garde le 404 : là, on ne
 *     doit pas confirmer que la route existe.
 */
export type MotifRefus = "sans_session" | "interdit";

export type AdminGuard =
  | { ok: true; admin: SuperAdmin }
  | { ok: false; motif: MotifRefus; response: NextResponse };

/** Réponse HTTP unique pour tous les refus : elle ne distingue aucun cas. */
function notFound(motif: MotifRefus = "interdit"): {
  ok: false;
  motif: MotifRefus;
  response: NextResponse;
} {
  return {
    ok: false,
    motif,
    // ⚠️  LA RÉPONSE RESTE UN 404 DANS TOUS LES CAS. Seul le rendu de la PAGE
    //     se sert du motif ; les routes d'API, elles, ne distinguent rien.
    response: NextResponse.json({ error: "not_found" }, { status: 404 }),
  };
}

export async function requireSuperAdmin(): Promise<AdminGuard> {
  const allowed = allowedEmails();
  if (allowed.size === 0) {
    // Aucune adresse déclarée : la fonctionnalité est éteinte, pas ouverte.
    console.warn(
      "[admin] NODE_OS_ADMIN_EMAILS vide : le tableau de bord est inaccessible.",
    );
    return notFound();
  }

  // Sur un sous-domaine d'entreprise, la route n'existe pas.
  if (await requestTenantSite()) return notFound();

  if (!isFrappeServerConfigured()) return notFound();

  let email: string;
  try {
    const user = await currentUser();
    // Aucune session VALIDE sur le site d'exploitation. Le cookie peut
    // pourtant être là : le proxy ne vérifie que sa présence.
    if (!user) return notFound("sans_session");
    email = user.toLowerCase();
  } catch (error) {
    if (error instanceof FrappeServerError) return notFound("sans_session");
    throw error;
  }

  if (!allowed.has(email)) {
    // Journalisé : une session valide qui frappe cette route sans y avoir droit
    // est soit une erreur de configuration, soit une tentative. Les deux
    // méritent une trace.
    console.warn(`[admin] accès refusé pour ${email}.`);
    return notFound();
  }

  return { ok: true, admin: { email } };
}

/**
 * Variante sans réponse HTTP, pour le rendu d'un composant serveur.
 *
 * Même raison que `getSessionOrNull` : construire un `NextResponse` pendant le
 * rendu d'une page fait échouer ce rendu, et Next sert alors sa page d'erreur.
 */
export async function getSuperAdminOrNull(): Promise<SuperAdmin | null> {
  const r = await resoudreSuperAdmin();
  return r.ok ? r.admin : null;
}

/**
 * Comme `getSuperAdminOrNull`, mais en disant POURQUOI c'est non.
 *
 * Réservé au rendu de `/admin`, qui doit renvoyer vers la connexion plutôt que
 * de laisser l'exploitant dans une impasse — voir `MotifRefus`.
 */
export async function resoudreSuperAdmin(): Promise<
  { ok: true; admin: SuperAdmin } | { ok: false; motif: MotifRefus }
> {
  try {
    const guard = await requireSuperAdmin();
    return guard.ok ? { ok: true, admin: guard.admin } : { ok: false, motif: guard.motif };
  } catch (error) {
    console.error("[admin] vérification impossible pendant le rendu", error);
    // Une panne n'est pas un refus d'accès : on ne renvoie pas vers la
    // connexion, qui ne changerait rien. 404, comme avant.
    return { ok: false, motif: "interdit" };
  }
}
