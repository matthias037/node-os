import "server-only";

import { NextResponse } from "next/server";

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Une page à part entière, servie d'une route d'API.
 *
 * Celui qui arrive au retour d'un fournisseur n'a peut-être aucun compte
 * NØDE OS (le prestataire informatique d'un client, à qui l'on a transmis le
 * lien d'approbation), ou plus de session sur le domaine racine : toute page du
 * produit le renverrait vers la connexion. Celle-ci ne dépend de rien.
 */
export function pageDeRetour(titre: string, lignes: string[], statut = 200): NextResponse {
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${echapper(titre)} — NØDE OS</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
         font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; background: #fafafa; color: #18181b; }
  main { max-width: 34rem; }
  h1 { margin: 0 0 12px; font-size: 1.35rem; line-height: 1.3; letter-spacing: -0.01em; }
  p { margin: 0 0 12px; color: #52525b; }
  @media (prefers-color-scheme: dark) { body { background: #0c0c0e; color: #f4f4f5; } p { color: #a1a1aa; } }
</style>
</head>
<body><main><h1>${echapper(titre)}</h1>${lignes.map((l) => `<p>${echapper(l)}</p>`).join("")}</main></body>
</html>`;
  return new NextResponse(html, {
    status: statut,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}
