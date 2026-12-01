import { NextResponse, type NextRequest } from "next/server";
import { siteNameTaken } from "@/lib/tenancy/frappe-target";

export const dynamic = "force-dynamic";

/**
 * GET /api/internal/tls-ask?domain=… — Caddy demande s'il peut émettre un
 * certificat pour cet hôte.
 *
 * ── Pourquoi ce point de contrôle est OBLIGATOIRE ───────────────────────────
 *
 * Le TLS « à la demande » fait émettre un certificat au premier appel sur un
 * nom d'hôte inconnu. Sans garde, n'importe qui faisant pointer son propre
 * domaine vers l'IP du serveur nous ferait demander un certificat en son nom.
 *
 * Deux conséquences, et la seconde est celle qui fait mal :
 *
 *   • on émet des certificats pour des domaines qui ne sont pas à nous ;
 *   • Let's Encrypt plafonne à 50 certificats par semaine et par domaine
 *     enregistré. Quelques minutes de sollicitation épuisent le quota, et
 *     PLUS AUCUN espace client ne peut alors obtenir le sien. La panne dure
 *     jusqu'à la fin de la fenêtre glissante, sans rien à faire pour
 *     l'accélérer.
 *
 * Caddy attend un 200 pour autoriser, n'importe quoi d'autre pour refuser.
 *
 * ── Ce qui est autorisé ─────────────────────────────────────────────────────
 *
 *   • le domaine racine de la plateforme, celui de `NODE_OS_DOMAIN` ;
 *   • tout hôte présent dans `site_lookup`, c'est-à-dire un espace client
 *     réellement provisionné.
 *
 * Rien d'autre. Un sous-domaine qui n'existe pas encore n'obtient pas de
 * certificat — et c'est le comportement voulu : il n'a rien à servir.
 *
 * ── Joignabilité ────────────────────────────────────────────────────────────
 *
 * Caddy l'appelle par le réseau Docker (`node-os-launcher:3000`), sans passer
 * par son propre routage. Publiquement, `/api/internal/*` répond 404 — cf.
 * Caddyfile. Cette route n'est donc pas exposée, et n'a pas besoin de jeton :
 * elle ne fait que répondre oui ou non sur un nom d'hôte.
 */
export async function GET(request: NextRequest) {
  const domaine = (request.nextUrl.searchParams.get("domain") ?? "")
    .trim()
    .toLowerCase();

  if (!domaine) {
    return NextResponse.json({ error: "domain_manquant" }, { status: 400 });
  }

  // ── Le domaine racine, tiré de DEUX sources ───────────────────────────────
  //
  // `NODE_OS_DOMAIN` est la variable de CADDY : elle n'était pas transmise au
  // launcher, et le contrôle refusait donc le domaine racine — donc aucun
  // certificat pour la plateforme elle-même. Elle est désormais passée aux deux
  // services, mais on lit aussi `NODE_OS_PUBLIC_URL`, qui porte la même
  // information et existait déjà ici. Deux sources valent mieux qu'une pour un
  // contrôle dont l'échec est silencieux.
  //
  // `NODE_OS_DOMAIN` peut valoir `:80` en développement : on écarte ce cas.
  const racines = new Set<string>();
  const declare = (process.env.NODE_OS_DOMAIN ?? "").trim().toLowerCase();
  if (declare && !declare.startsWith(":")) racines.add(declare);
  try {
    const publique = (process.env.NODE_OS_PUBLIC_URL ?? "").trim();
    if (publique) racines.add(new URL(publique).hostname.toLowerCase());
  } catch {
    // URL malformée : on se contente de l'autre source.
  }

  if (racines.has(domaine)) {
    return NextResponse.json({ ok: true, motif: "domaine racine" });
  }

  try {
    if (await siteNameTaken(domaine)) {
      return NextResponse.json({ ok: true, motif: "espace client" });
    }
  } catch (err) {
    // Base indisponible : on REFUSE. Autoriser par défaut ferait émettre des
    // certificats pour n'importe quel hôte pendant une panne de PostgreSQL —
    // exactement la situation où personne ne le remarquerait.
    console.error("[tls-ask] résolution impossible, refus par défaut.", err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }

  // 404 et non 403 : rien ne confirme à l'appelant qu'un domaine voisin existe.
  return NextResponse.json({ error: "inconnu" }, { status: 404 });
}
