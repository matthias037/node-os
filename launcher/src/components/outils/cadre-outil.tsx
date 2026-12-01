import type { Metadata } from "next";
import type { Outil } from "@/config/outils";
import { identiteEditeur } from "@/config/legal";
import { urlPublique } from "@/lib/site-url";
import { Reveal } from "@/components/vitrine/reveal";
import { EnTete } from "@/components/vitrine/gabarit";
import { BandeauNuit, ConclusionNuit, QuestionsFrequentes } from "@/components/vitrine/page-publique";

/**
 * Ce que chaque outil gratuit a en commun, dans la voix des pages publiques :
 * le bandeau de nuit, l'outil, les questions fréquentes, la conclusion. Et les
 * données structurées :
 *
 *   • `WebApplication` à 0 € : ce qu'est la page, pour un moteur ;
 *   • `FAQPage` : les questions reprises telles quelles, citables mot pour mot ;
 *   • `BreadcrumbList` : la place de la page dans le site.
 *
 * Aucune note, aucun avis : il n'y en a pas.
 */

export function metadonneesOutil(outil: Outil): Metadata {
  const url = `${urlPublique()}/outils/${outil.slug}`;
  return {
    title: { absolute: outil.titre },
    description: outil.description,
    alternates: { canonical: url },
    openGraph: { title: outil.titre, description: outil.description, url, type: "website" },
    twitter: { card: "summary_large_image", title: outil.titre, description: outil.description },
  };
}

export function CadreOutil({ outil, children }: { outil: Outil; children: React.ReactNode }) {
  const base = urlPublique();
  const url = `${base}/outils/${outil.slug}`;
  const editeur = identiteEditeur();

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Outils gratuits", item: `${base}/outils` },
          { "@type": "ListItem", position: 3, name: outil.h1, item: url },
        ],
      },
      {
        "@type": "WebApplication",
        "@id": `${url}#outil`,
        name: outil.h1,
        description: outil.description,
        url,
        inLanguage: "fr-FR",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Navigateur web",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        dateModified: outil.maj,
        provider: { "@type": "Organization", name: editeur.enseigne || "NØDE", url: base },
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#questions`,
        mainEntity: outil.questions.map((q) => ({
          "@type": "Question",
          name: q.q,
          acceptedAnswer: { "@type": "Answer", text: q.r },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c") }}
      />

      <BandeauNuit
        fil={[{ libelle: "Outils gratuits", href: "/outils" }, { libelle: outil.badge }]}
        pastille={`Outil gratuit · ${outil.badge}`}
        titre={outil.h1}
        texte={outil.chapeau}
      />

      <section className="bg-canvas" aria-label="L'outil">
        <div className="mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-16">
          {children}
          <p className="mt-8 text-center text-[13px] text-ink-faint">
            {`Mis à jour le ${new Date(outil.maj).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}. L'outil oriente : pour un cas particulier, demandez l'avis de votre expert-comptable.`}
          </p>
        </div>
      </section>

      <section className="bg-surface" aria-labelledby="titre-questions-outil">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-questions-outil" chapeau="Questions" titre="Ce qu'on nous demande" mesure="moyen" />
          </Reveal>
          <QuestionsFrequentes questions={outil.questions} />
        </div>
      </section>

      <ConclusionNuit
        id="titre-outil-fin"
        titre="Le devis devient la facture, la facture part en électronique"
        texte="NØDE OS réunit devis, factures, facture électronique (solution compatible, reliée à une plateforme agréée), CRM et planning. Hébergé en France."
      />
    </>
  );
}
