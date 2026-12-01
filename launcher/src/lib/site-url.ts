/**
 * L'adresse publique du site, pour tout ce qui doit être ABSOLU.
 *
 * ── Pourquoi une fonction, et pas `NODE_OS_PUBLIC_URL` lu partout ───────────
 *
 * Le plan du site, le fichier `robots`, les balises Open Graph et l'adresse
 * canonique exigent tous une URL absolue : un moteur de recherche ne complète
 * pas une adresse relative, il l'ignore. Lire la variable en cinq endroits
 * donnerait cinq façons de la normaliser — avec ou sans barre finale, avec ou
 * sans protocole — et la première divergence ferait pointer le plan du site
 * vers une adresse qui n'est pas celle de la page.
 *
 * ⚠️  Le repli sur `https://node-os.fr` est délibéré. Un `robots.txt` qui
 *     annoncerait `Sitemap: /sitemap.xml` (relatif) serait ignoré par Google ;
 *     un plan du site à `http://localhost:3000` en production serait pire. Le
 *     domaine de production est déjà écrit en dur dans `proxy.ts` — c'est la
 *     même valeur, au même titre.
 */
export function urlPublique(): string {
  const brute = (process.env.NODE_OS_PUBLIC_URL ?? "").trim();
  if (!brute) return "https://node-os.fr";
  return brute.replace(/\/+$/, "");
}
