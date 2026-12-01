import type { MetadataRoute } from "next";
import { urlPublique } from "@/lib/site-url";

/**
 * Consignes aux robots d'indexation.
 *
 * ── Ce qu'on interdit, et pourquoi ce n'est pas une sécurité ────────────────
 *
 * Les chemins refusés ci-dessous renvoient de toute façon vers /login pour
 * quiconque n'a pas de session (`proxy.ts`). Les lister ici n'empêche rien :
 * cela évite qu'un robot dépense son budget d'exploration sur des redirections,
 * et qu'une page de connexion se retrouve indexée sous cent adresses.
 *
 * ⚠️  Le plan du site est donné en ABSOLU. Un `Sitemap:` relatif est ignoré par
 *     Google, sans avertissement.
 *
 * ── ⚠️  LES ROBOTS D'IA SONT AUTORISÉS, ET C'EST UNE DÉCISION ───────────────
 *
 * Il n'y a pas de groupe `GPTBot`, `ClaudeBot`, `PerplexityBot` ni
 * `Google-Extended` ci-dessous : ils suivent donc la règle `*`, qui les laisse
 * lire tout le public. C'est voulu — le propriétaire veut être CITÉ par les
 * assistants (demande du 16/10/2026), et un robot qui ne lit pas ne cite pas.
 *
 * Deux conséquences à connaître avant de « ranger » ce fichier :
 *   • ce qu'ils lisent peut servir à entraîner leurs modèles. Les pages
 *     publiques ne contiennent aucune donnée de client — c'est ce qui rend
 *     cette autorisation sans risque, et c'est pourquoi les chemins du
 *     logiciel restent interdits ci-dessous ;
 *   • un groupe nommé REMPLACE `*` pour ce robot : ajouter `User-agent: GPTBot`
 *     sans recopier toute la liste d'interdictions lui ouvrirait /crm et /erp.
 *     Mieux vaut n'en ajouter aucun.
 *
 * Les faits destinés aux modèles vivent dans `/llms.txt` (`app/llms.txt/`) :
 * mêmes sources que la vitrine, en texte, avec les limites du produit.
 */
export default function robots(): MetadataRoute.Robots {
  const base = urlPublique();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/apps",
        "/dashboard",
        "/settings",
        "/admin",
        "/onboarding",
        "/ia/",
        "/crm",
        "/erp",
        "/rh",
        "/gantt",
        "/mail",
        "/sessions",
        "/autopilot",
        "/conversation",
        "/pointage",
        "/marketseek",
        "/growth",
        "/reinitialiser",
        "/mot-de-passe-oublie",
        "/newsletter/desinscription",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
