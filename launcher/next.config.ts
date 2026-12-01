import path from "node:path";
import type { NextConfig } from "next";

/*
 * In production the launcher never proxies Frappe: Caddy sits in front and
 * routes /api/method/*, /api/resource/*, /crm and /app straight to the Frappe
 * container (see ../Caddyfile). Same origin => the `sid` session cookie is
 * shared, which is the whole trick behind the transparent SSO.
 *
 * In local dev there is no Caddy, so `next dev` fakes that single origin by
 * proxying the Frappe API paths itself. Set FRAPPE_INTERNAL_URL in .env.local
 * to enable it; leave it UNSET in production.
 */
const frappeInternalUrl = process.env.FRAPPE_INTERNAL_URL?.replace(/\/$/, "");

const nextConfig: NextConfig = {
  // Small self-contained server bundle for the Docker image.
  output: "standalone",

  // Pin the workspace root: without it Turbopack walks up and picks a stray
  // lockfile from a parent directory.
  turbopack: { root: path.resolve(__dirname) },

  /**
   * Adresses déplacées.
   *
   * ⚠️  `/erp/prospects` servait `CRM Lead` depuis le registre de l'ERP, faute
   *     de route `/crm` disponible dans le launcher. Le CRM ayant désormais ses
   *     propres écrans, la ressource est revenue chez elle — et une adresse
   *     mise en favori ne doit pas tomber sur un écran manquant.
   *
   *     Redirection PERMANENTE : le déplacement est définitif, et un 308 évite
   *     que les navigateurs redemandent l'ancienne adresse à chaque visite.
   */
  async redirects() {
    return [
      { source: "/erp/prospects", destination: "/crm/pistes", permanent: true },
      { source: "/erp/prospects/:path*", destination: "/crm/pistes/:path*", permanent: true },
      // ⚠️  Les adresses de l'ancienne application du CRM. Trois endroits du
      //     produit y menaient encore le 01/10/2026 — les tuiles du tableau de
      //     bord, un exercice de la formation, le lien d'un message vers sa
      //     fiche — et tombaient sur une page introuvable depuis que le CRM a
      //     ses écrans ici. Les liens sont corrigés ; la redirection reste pour
      //     les favoris et les anciens e-mails.
      { source: "/crm/leads", destination: "/crm/pistes", permanent: true },
      { source: "/crm/leads/:path*", destination: "/crm/pistes/:path*", permanent: true },
      { source: "/crm/deals", destination: "/crm/affaires", permanent: true },
      { source: "/crm/deals/:path*", destination: "/crm/affaires/:path*", permanent: true },
      // ⚠️  Le programme d'affiliés s'appelait `/parrainage` le matin du
      //     19/10/2026 (avec un parrainage entre clients, retiré le soir même).
      //     L'adresse a pu être partagée : elle mène à la page qui l'a remplacée.
      //     25/11/2026 : l'affiliation est retirée à son tour. Ces adresses,
      //     partagées ou indexées, mènent à l'accueil plutôt qu'à une erreur.
      { source: "/parrainage", destination: "/", permanent: true },
      { source: "/parrainage/:reste*", destination: "/", permanent: true },
      { source: "/affiliation", destination: "/", permanent: true },
      { source: "/affiliation/:reste*", destination: "/", permanent: true },
      { source: "/nouveautes/parrainage-et-affiliation", destination: "/nouveautes/programme-affiliation", permanent: true },
      { source: "/nouveautes/parrainage-simulateur", destination: "/nouveautes/programme-affiliation", permanent: true },
    ];
  },

  async rewrites() {
    /**
     * Preuve de propriété du domaine pour Microsoft Entra.
     *
     * ⚠️  Cette réécriture doit s'appliquer EN PRODUCTION, donc avant le
     *     `return []` ci-dessous — celui-ci ne concerne que le mandataire
     *     Frappe du développement local. Placée après, elle n'aurait jamais
     *     été servie là où Microsoft vient la lire.
     *
     * Le chemin passe par une réécriture plutôt que par un dossier `.well-known`
     * dans `app/` : un segment de route commençant par un point n'est pas fiable.
     * Le document lui-même est engendré à partir de la clé — voir
     * `api/microsoft-identity-association/route.ts` pour le raisonnement.
     */
    const wellKnown = [
      {
        source: "/.well-known/microsoft-identity-association.json",
        destination: "/api/microsoft-identity-association",
      },
    ];

    if (!frappeInternalUrl) return wellKnown;

    // Returning an array applies these AFTER the filesystem routes, so our own
    // /api/credits route handler still wins over the proxy.
    return [
      ...wellKnown,
      {
        source: "/api/method/:path*",
        destination: `${frappeInternalUrl}/api/method/:path*`,
      },
      {
        source: "/api/resource/:path*",
        destination: `${frappeInternalUrl}/api/resource/:path*`,
      },
    ];
  },
};

export default nextConfig;
