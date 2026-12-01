import type { MetadataRoute } from "next";
import { urlPublique } from "@/lib/site-url";
import { LOGICIELS, MISE_A_JOUR_VITRINE } from "@/config/vitrine";
import { dateDeMiseAJourLegale } from "@/config/legal";
import { GUIDES } from "@/config/guides";
import { OUTILS } from "@/config/outils";
import { PAGES_METIERS } from "@/config/pages-metiers";
import { NOUVEAUTES, derniereNouveaute } from "@/config/nouveautes";

/**
 * Plan du site, pour les moteurs de recherche.
 *
 * ── Seules les pages PUBLIQUES y figurent ───────────────────────────────────
 *
 * Tout le reste — le hub, les logiciels, les réglages — renvoie vers la
 * connexion : y envoyer un robot lui ferait indexer une page de connexion sous
 * cent adresses différentes, et diluerait le seul contenu qui compte.
 *
 * ⚠️  Ces chemins doivent rester cohérents avec `PUBLIC_PATHS` dans `proxy.ts` :
 *     une page listée ici mais absente là-bas répond 307 vers /login, et Google
 *     l'inscrit comme « redirigée ».
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = urlPublique();

  // ── Deux dates RÉELLES, chacune adossée à un mécanisme ────────────────────
  //
  // ⚠️  Une seule date figée (« 2026-09-07 ») valait pour tout le site, six
  //     semaines après. Un `lastmod` qui ne bouge jamais apprend au moteur à
  //     repasser moins souvent ; un `lastmod` qu'il juge faux est ignoré.
  //
  //   • la vitrine : `MISE_A_JOUR_VITRINE`, avancée quand son contenu change ;
  //   • les pages légales : la date qu'elles AFFICHENT, relue
  //     (`dateDeMiseAJourLegale`) — un test force déjà à l'avancer à chaque
  //     publication, donc elle ne peut pas dériver.
  const vitrine = new Date(MISE_A_JOUR_VITRINE);
  const legal = dateDeMiseAJourLegale() ?? vitrine;

  return [
    { url: `${base}/`, lastModified: vitrine, changeFrequency: "weekly", priority: 1 },
    // Une page par logiciel, lue dans la même liste que l'accueil : un logiciel
    // ajouté à la vitrine entre ici sans qu'on y pense.
    { url: `${base}/logiciels`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.8 },
    // Les guides portent LEUR date de mise à jour, pas celle de la vitrine :
    // c'est ce que le moteur compare pour décider d'y repasser, et un guide
    // d'échéances se relit quand il bouge.
    { url: `${base}/guides`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.7 },
    ...GUIDES.map((g) => ({
      url: `${base}/guides/${g.slug}`,
      lastModified: new Date(g.maj),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    // Les outils gratuits (20/10/2026) : chacun porte sa date.
    { url: `${base}/outils`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.8 },
    ...OUTILS.map((o) => ({
      url: `${base}/outils/${o.slug}`,
      lastModified: new Date(o.maj),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    // La facture électronique et les métiers (20/10/2026).
    { url: `${base}/facture-electronique`, lastModified: new Date("2026-10-20"), changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/installation`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/metiers`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.8 },
    ...PAGES_METIERS.map((p) => ({
      url: `${base}/metiers/${p.slug}`,
      lastModified: new Date(p.maj),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    // Les nouveautés : la liste change à chaque entrée, d'où la date de la plus
    // récente ; chaque entrée porte la sienne, qui ne bouge plus.
    { url: `${base}/nouveautes`, lastModified: new Date(derniereNouveaute()), changeFrequency: "weekly", priority: 0.7 },
    ...NOUVEAUTES.map((n) => ({
      url: `${base}/nouveautes/${n.slug}`,
      lastModified: new Date(n.date),
      changeFrequency: "yearly" as const,
      priority: 0.5,
    })),
    { url: `${base}/confiance`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/telecharger`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.6 },
    // NØDE CAD (24/10/2026) : la page du logiciel de CAO gratuit.
    { url: `${base}/cad`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/demo`, lastModified: vitrine, changeFrequency: "monthly", priority: 0.8 },
    ...LOGICIELS.map((l) => ({
      url: `${base}/logiciels/${l.id}`,
      lastModified: vitrine,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    // ⚠️  `/login` n'est PAS dans ce plan, et c'est voulu : c'est un formulaire,
    //     sans contenu à indexer. L'y laisser faisait dépenser du budget
    //     d'exploration pour une page qui n'apportera jamais une visite.
    { url: `${base}/mentions-legales`, lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/conditions-generales`, lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/politique-confidentialite`, lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/sous-traitants`, lastModified: legal, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/cookies`, lastModified: legal, changeFrequency: "yearly", priority: 0.2 },
  ];
}
