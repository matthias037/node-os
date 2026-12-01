import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic auth gate (Next 16 renamed `middleware` to `proxy`).
 *
 * This only looks at the presence of Frappe's `sid` cookie so the shell does
 * not flash before the client-side check resolves. It is deliberately NOT the
 * authorisation boundary — the real check is `frappe.auth.get_logged_user`,
 * and Frappe itself guards /crm and /app.
 */
// ⚠️  Toute page destinée à quelqu'un QUI N'EST PAS CONNECTÉ doit figurer ici.
//
//     L'oubli ne se voit pas en développement : on y navigue avec une session
//     ouverte, et la page s'affiche. En production, la personne qui a oublié
//     son mot de passe — donc sans session, par définition — était renvoyée
//     vers /login. La fonctionnalité était inaccessible à ceux à qui elle
//     s'adresse, et à eux seuls.
const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/mot-de-passe-oublie",
  "/reinitialiser",
  // ── Pages légales : elles ne sont PLUS ici ────────────────────────────────
  //
  // Elles vivent dans `OUVERTES_A_TOUS`, plus bas. Les remettre dans cette
  // liste-ci les rendrait illisibles aux CLIENTS : tout chemin qui y figure
  // renvoie vers /apps dès qu'une session existe. Mesuré le 12/09/2026 avant
  // correction — 200 sans session, 307 vers /apps avec.
  // ── La borne de pointage ──────────────────────────────────────────────────
  //
  // ⚠️  PUBLIQUE, ET C'EST TOUT L'INTÉRÊT : il n'y a personne de connecté sur le
  //     PC de l'entrée. L'ouvrir avec la session du Dirigeant aurait donné, à
  //     quiconque passe la porte, un accès à la paie et à la comptabilité depuis
  //     un poste sans surveillance.
  //
  //     Ce qui authentifie une borne est son JETON, et il n'ouvre qu'une seule
  //     route : `POST /api/pointage`. Aucun écran, aucune lecture.
  "/pointage",
  // ── Désinscription de la lettre d'information ─────────────────────────────
  //
  // ⚠️  ABSENTE de cette liste, cette page renvoyait vers /login — mesuré :
  //     HTTP 307 vers `/login?from=%2Fnewsletter%2Fdesinscription`. Or elle
  //     s'adresse par définition à des gens SANS COMPTE : des prospects, des
  //     visiteurs du site public.
  //
  //     Exiger une connexion pour se désinscrire rendrait le retrait du
  //     consentement plus difficile que son recueil, ce que le RGPD interdit
  //     explicitement (art. 7-3). Et en pratique, la seule sortie restante
  //     aurait été « Signaler comme spam » — qui abîme la réputation de tout le
  //     domaine, donc les invitations et les réinitialisations de mot de passe
  //     de tous nos clients.
  //
  //     C'est exactement le même défaut que celui documenté en tête de ce
  //     fichier pour `/mot-de-passe-oublie` : une page inaccessible à ceux à
  //     qui elle s'adresse, et à eux seuls.
  "/newsletter/desinscription",
  // Le lien « ne plus recevoir de messages » des séquences Growth Engine :
  // même raison, même règle.
  "/growth/desinscription",
  // ── Les pages des logiciels ───────────────────────────────────────────────
  //
  // La liste et une page par logiciel (`/logiciels/crm`…). Publiques comme
  // l'accueil : elles s'adressent à qui n'a pas encore d'espace. Le préfixe
  // couvre les onze sans qu'on ait à les énumérer — et n'est pas « / », donc
  // n'ouvre rien d'autre.
  "/logiciels",
];

/**
 * Pages ouvertes À TOUS : sans session comme avec, jamais renvoyées vers /apps.
 *
 * ⚠️  `PUBLIC_PATHS` ne convient pas, et l'erreur a été commise DEUX fois :
 *     cette liste-là renvoie vers /apps quiconque est connecté.
 *
 *       • `/telecharger` y figurait — mesuré le 11/09/2026 : 200 sans session,
 *         307 vers /apps avec. La page était hors d'atteinte des clients
 *         connectés, c'est-à-dire de ceux-là mêmes qui ont une raison
 *         d'installer l'application.
 *       • LES PAGES LÉGALES y figuraient aussi — même mesure le 12/09/2026. Un
 *         client ne pouvait donc lire ni les conditions qu'il a acceptées, ni
 *         la politique qui décrit le traitement de SES données, ni la page
 *         cookies vers laquelle sa propre bannière de consentement le renvoie.
 *         Le RGPD exige une information « aisément accessible » (art. 12-1) :
 *         elle l'était pour les visiteurs, et pour eux seuls.
 *
 * `/confiance` suit les pages légales : on y écrit les engagements sur les
 * données et la liste des sous-traitants — ce qu'un client doit pouvoir relire
 * pour répondre à son propre auditeur, pas seulement avant de signer.
 *
 * Les fichiers de `/telechargements/` sont servis par Caddy et n'atteignent
 * jamais le launcher.
 */
const OUVERTES_A_TOUS = [
  // Réserver une démo (16/10/2026) : un client connecté peut vouloir la
  // montrer à un collègue.
  "/demo",
  // Les guides : ils s'adressent à qui ne nous connaît pas, mais un client
  // connecté doit pouvoir les lire aussi — dans `PUBLIC_PATHS`, ils l'auraient
  // renvoyé vers /apps.
  "/guides",
  // Les outils gratuits (20/10/2026) : même règle que les guides.
  "/outils",
  // Les pages par métier et la page de la facture électronique (20/10/2026).
  "/metiers",
  "/facture-electronique",
  // L'installation chez le client (25/11/2026).
  "/installation",
  // Les nouveautés (16/10/2026) : un client connecté doit pouvoir lire ce qui
  // vient de changer dans son logiciel. Le flux `rss.xml` porte un point : le
  // `matcher` l'écarte déjà.
  "/nouveautes",
  "/telecharger",
  // NØDE CAD (24/10/2026) : un client connecté doit pouvoir le télécharger aussi.
  "/cad",
  "/mentions-legales",
  "/politique-confidentialite",
  "/conditions-generales",
  "/cookies",
  "/sous-traitants",
  "/confiance",
];

function hasSession(request: NextRequest): boolean {
  const sid = request.cookies.get("sid")?.value;
  return Boolean(sid) && sid !== "Guest";
}

/**
 * Ancien domaine des espaces clients, avant `node-os.fr`.
 *
 * ⚠️  Les trois premiers espaces ont été créés quand `TENANT_DOMAIN` valait
 *     `2-24-15-240.sslip.io` — l'IP du serveur, résolue par un service tiers.
 *     Ils portent désormais `<slug>.node-os.fr`, et leur site Frappe a été
 *     renommé en conséquence.
 *
 *     Sans cette redirection, un ancien signet donnerait quelque chose de pire
 *     qu'une erreur : la page de connexion s'afficherait — le launcher répond à
 *     n'importe quel hôte — puis l'authentification échouerait, parce qu'aucun
 *     site Frappe ne porte plus ce nom. L'utilisateur conclurait que son compte
 *     est cassé.
 *
 * ── Elle s'éteindra toute seule, et c'est voulu ────────────────────────────
 *
 * `/api/internal/tls-ask` ne reconnaît plus ce domaine : Caddy sert encore un
 * certificat en cache, mais ne le renouvellera pas. La redirection cessera donc
 * de fonctionner à l'expiration, sans que personne ait à y penser. Ce bloc peut
 * être supprimé à ce moment-là.
 */
const ANCIEN_SUFFIXE = ".2-24-15-240.sslip.io";
const NOUVEAU_SUFFIXE = ".node-os.fr";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Posée AVANT toute autre règle : rediriger d'abord, décider des droits
  // ensuite. L'ordre inverse renverrait vers `/login` SUR L'ANCIEN DOMAINE,
  // c'est-à-dire là où rien ne fonctionne.
  const hote = request.headers.get("host")?.split(":")[0] ?? "";
  if (hote.endsWith(ANCIEN_SUFFIXE)) {
    const cible = request.nextUrl.clone();
    cible.host = hote.slice(0, -ANCIEN_SUFFIXE.length) + NOUVEAU_SUFFIXE;
    cible.protocol = "https:";
    cible.port = "";
    // 308 et non 302 : la méthode et le corps sont conservés, et le navigateur
    // retient le déplacement. Un POST de connexion redirigé en 302 deviendrait
    // un GET, et la tentative serait perdue en silence.
    return NextResponse.redirect(cible, 308);
  }

  // ── Les images de partage passent, dans les DEUX sens ─────────────────────
  //
  // `/opengraph-image` est générée par Next et n'a pas d'extension : le
  // `matcher` ne l'écarte donc pas, et elle tombait sous la règle générale —
  // 307 vers /login pour le robot de LinkedIn ou de Google, qui n'a jamais de
  // cookie. Un lien partagé s'affichait sans image, et personne ne le voyait
  // d'ici puisqu'on navigue toujours connecté.
  //
  // Elle n'est pas non plus dans `PUBLIC_PATHS` : cette liste renvoie vers
  // /apps quiconque est connecté, et un salarié qui ouvrirait l'image se
  // retrouverait sur son hub. Une image n'est ni une page publique ni une page
  // privée — elle est servie, point.
  if (pathname === "/opengraph-image" || pathname === "/twitter-image") {
    return NextResponse.next();
  }

  // Voir `OUVERTES_A_TOUS` : ni renvoi vers /login, ni renvoi vers /apps.
  if (OUVERTES_A_TOUS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }

  const authenticated = hasSession(request);
  // ── « / » est traitée À PART, et il le faut ───────────────────────────────
  //
  // L'inscrire dans `PUBLIC_PATHS` rendrait TOUT le site public : la règle de
  // préfixe (`pathname.startsWith(path + "/")`) est vraie pour n'importe quel
  // chemin dès que `path` vaut « / ». Une ligne de plus dans la liste, et
  // l'application entière s'ouvrait.
  const isPublic =
    pathname === "/" ||
    PUBLIC_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    );

  // Planche de charte : données fictives, aucune ressource client. Laissée
  // franchir la porte quand `NODE_OS_DESIGN_PREVIEW=1`, sinon la page elle-même
  // la réserve au super-administrateur.
  //
  // Volontairement HORS de `PUBLIC_PATHS` : cette liste sert aussi à renvoyer
  // les visiteurs déjà connectés vers /apps (plus bas). L'y inscrire aurait
  // rendu la planche inaccessible dès qu'on est connecté — l'exact inverse du
  // but recherché.
  //
  // Depuis le 16/09/2026, l'espace d'exploitation entier passe aussi — mais
  // EN DÉVELOPPEMENT SEULEMENT : sa coquille et ses états d'erreur se jugent
  // sans session, ses données jamais (chaque route `/api/admin/*` garde sa
  // porte). En production, le drapeau n'ouvre que la planche, comme avant.
  const previewCharte =
    process.env.NODE_OS_DESIGN_PREVIEW === "1" &&
    (pathname.startsWith("/admin/design") ||
      (process.env.NODE_ENV !== "production" && pathname.startsWith("/admin")));

  if (!authenticated && !isPublic && !previewCharte) {
    const target = request.nextUrl.clone();
    target.pathname = "/login";
    // Come back to where the user was aiming once signed in.
    if (pathname !== "/") target.searchParams.set("from", pathname);
    return NextResponse.redirect(target);
  }

  // ── ⚠️ NE PAS renvoyer vers /apps quand la session est morte ───────────────
  //
  // Ce garde-fou renvoyait vers /apps QUICONQUE porte un cookie `sid`, sans
  // vérifier qu'il vaut encore quelque chose. D'où une boucle sans issue :
  //
  //   1. le cookie existe mais Frappe l'a révoqué ;
  //   2. /apps répond 200 — le cookie est là ;
  //   3. `RequireAuth` interroge Frappe, apprend que la session est morte,
  //      et redirige vers /login ;
  //   4. ce proxy voit le cookie et renvoie vers /apps ;
  //   5. retour à l'étape 2, indéfiniment.
  //
  // L'utilisateur ne peut JAMAIS atteindre la page de connexion. Et le cookie
  // `sid` étant HttpOnly, le navigateur ne peut pas l'effacer lui-même pour
  // s'en sortir.
  //
  // Ce n'est pas un cas de bord : la SESSION UNIQUE le produit à chaque fois.
  // Un client qui se connecte sur un second appareil fait révoquer le premier,
  // qui se retrouve enfermé. C'est exactement le scénario que ce produit crée
  // par conception.
  //
  // `?expired=1` est le drapeau que pose `RequireAuth` une fois la mort de la
  // session CONSTATÉE auprès de Frappe. Il ne s'agit donc pas d'un contournement
  // ouvert à tous : sans lui, le comportement d'origine est conservé, et la
  // page de connexion se chargera de nettoyer le cookie périmé.
  const sessionExpiree = request.nextUrl.searchParams.get("expired") === "1";

  // ── EFFACER le cookie mort, ne pas seulement le contourner ─────────────────
  //
  // Première version : on laissait passer `/login?expired=1` sans plus. Le
  // cookie révoqué restait, et le piège se refermait par la porte d'à côté —
  // « Créer mon compte » mène à `/register`, page publique elle aussi, donc
  // renvoyée vers /apps. L'utilisateur pouvait atteindre la connexion mais plus
  // l'inscription.
  //
  // Traiter chaque porte une par une aurait été sans fin. On supprime donc la
  // CAUSE : le cookie. Le launcher partage l'hôte avec Frappe (Caddy sert les
  // deux), il peut donc l'expirer — ce que le navigateur ne peut pas faire
  // lui-même puisque `sid` est HttpOnly.
  //
  // Une fois effacé, toutes les pages publiques redeviennent accessibles sans
  // qu'aucune n'ait à connaître ce drapeau.
  if (authenticated && isPublic && sessionExpiree) {
    const reponse = NextResponse.next();
    reponse.cookies.set("sid", "", { path: "/", maxAge: 0 });
    return reponse;
  }

  if (authenticated && isPublic) {
    const target = request.nextUrl.clone();
    target.pathname = "/apps";
    target.search = "";
    return NextResponse.redirect(target);
  }

  return NextResponse.next();
}

export const config = {
  /*
   * Skip Next internals, our own API routes, and static assets. Frappe paths
   * (/crm, /app, /api/method/…) never reach Next in production — Caddy peels
   * them off first.
   */
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.).*)"],
};
