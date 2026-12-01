import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import {
  currentRequestSite,
  isFrappeServerConfigured,
} from "@/lib/frappe-server";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/logout — fermer la session, pour de bon.
 *
 * ── Pourquoi cette route existe ─────────────────────────────────────────────
 *
 * Le client appelait `/api/method/logout` directement. Caddy l'achemine bien
 * vers Frappe, mais en conservant l'HÔTE D'ORIGINE : sur un sous-domaine de
 * client, Frappe y reconnaît le site et tout va bien ; sur le DOMAINE RACINE,
 * il cherche un site nommé `node-os.fr`, n'en trouve aucun, et rend 404.
 *
 * Le navigateur effaçait alors ses cookies, mais la session restait OUVERTE côté
 * Frappe. Or c'est sur le domaine racine que vit /admin — l'écran le plus
 * sensible de la plateforme. On y sortait donc sans jamais refermer la porte.
 *
 * Ici, c'est le launcher qui appelle Frappe : il pose `X-Frappe-Site-Name` avec
 * le site que `currentRequestSite()` résout — et qui, sur le domaine racine,
 * retombe sur le site d'exploitation, exactement là où la session a été ouverte.
 *
 * ── Les cookies sont expirés PAR LE SERVEUR ─────────────────────────────────
 *
 * `document.cookie` côté navigateur ne peut pas effacer un cookie `HttpOnly` —
 * et `sid` en est un. Seul un en-tête `Set-Cookie` venu du serveur y parvient.
 */

/** Cookies posés par Frappe à la connexion. `sid` porte la session. */
const COOKIES_FRAPPE = [
  "sid",
  "user_id",
  "user_image",
  "full_name",
  "system_user",
];

export async function POST() {
  let frappeStatus: number | null = null;

  // ── 1. Fermer la session CÔTÉ FRAPPE ──────────────────────────────────────
  //
  // Sans quoi le `sid` resterait valide : quiconque l'aurait recopié pourrait
  // continuer à s'en servir longtemps après le « départ » de son propriétaire.
  const sid = (await cookies()).get("sid")?.value;
  if (sid && sid !== "Guest" && isFrappeServerConfigured()) {
    const site = await currentRequestSite();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const res = await fetch(`${frappeBaseUrl()}/api/method/logout`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Cookie: `sid=${sid}`,
          ...(site ? { "X-Frappe-Site-Name": site } : {}),
        },
        cache: "no-store",
        signal: controller.signal,
      });
      frappeStatus = res.status;
    } catch (err) {
      // On n'interrompt pas : la suite efface les cookies de CE navigateur, ce
      // qui reste la moitié utile du travail. Mais on le journalise — une
      // session qu'on n'a pas pu fermer n'est pas un détail.
      console.error("[logout] Frappe injoignable, session non fermée", err);
    } finally {
      clearTimeout(timer);
    }

    if (frappeStatus !== null && frappeStatus >= 400) {
      console.error(
        `[logout] Frappe a refusé la fermeture (HTTP ${frappeStatus}, site ` +
          `« ${site ?? "aucun"} ») : la session reste peut-être ouverte.`,
      );
    }
  }

  // ── 2. Expirer les cookies de ce navigateur ───────────────────────────────
  const reponse = NextResponse.json({ success: true, frappeStatus });

  // `secure` seulement en HTTPS : en développement le site est servi en clair,
  // et un cookie `Secure` y serait ignoré — donc jamais effacé.
  const secure =
    (await headers()).get("x-forwarded-proto") === "https" ||
    (process.env.NODE_OS_PUBLIC_URL ?? "").startsWith("https://");

  for (const nom of COOKIES_FRAPPE) {
    reponse.cookies.set(nom, "", {
      path: "/",
      maxAge: 0,
      httpOnly: nom === "sid",
      sameSite: "lax",
      secure,
    });
  }

  return reponse;
}
