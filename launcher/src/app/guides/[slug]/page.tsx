import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GUIDES, guideParSlug } from "@/config/guides";
import { identiteEditeur } from "@/config/legal";
import { urlPublique } from "@/lib/site-url";

/**
 * Un guide.
 *
 * ── Les données structurées, et à quoi chacune sert ─────────────────────────
 *
 *   • `Article` : qui l'a écrit, quand il a été mis à jour. Sans date, un
 *     moteur ne sait pas si la réponse est encore vraie — or la moitié du
 *     sujet est faite d'échéances.
 *   • `FAQPage` : les questions sont reprises telles quelles. C'est le seul
 *     format qu'un moteur (et un assistant) peut citer mot pour mot, et c'est
 *     pour cela que les réponses du guide sont écrites comme des réponses, pas
 *     comme des arguments.
 *   • `BreadcrumbList` : la place de la page dans le site.
 *
 * Aucune note, aucun avis : il n'y en a pas.
 */

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const guide = guideParSlug(slug);
  if (!guide) return {};
  const url = `${urlPublique()}/guides/${guide.slug}`;
  return {
    title: { absolute: guide.titre },
    description: guide.description,
    alternates: { canonical: url },
    openGraph: {
      title: guide.titre,
      description: guide.description,
      url,
      type: "article",
      publishedTime: guide.maj,
      modifiedTime: guide.maj,
    },
    twitter: { card: "summary_large_image", title: guide.titre, description: guide.description },
  };
}

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export default async function PageGuide({ params }: { params: Params }) {
  const { slug } = await params;
  const guide = guideParSlug(slug);
  if (!guide) notFound();

  const base = urlPublique();
  const url = `${base}/guides/${guide.slug}`;
  const editeur = identiteEditeur();

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Guides", item: `${base}/guides` },
          { "@type": "ListItem", position: 3, name: guide.h1, item: url },
        ],
      },
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: guide.h1,
        description: guide.description,
        inLanguage: "fr-FR",
        datePublished: guide.maj,
        dateModified: guide.maj,
        mainEntityOfPage: url,
        author: { "@type": "Organization", name: editeur.enseigne || "NØDE", url: base },
        publisher: { "@id": `${base}/#organisation` },
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#questions`,
        mainEntity: guide.questions.map((q) => ({
          "@type": "Question",
          name: q.q,
          acceptedAnswer: { "@type": "Answer", text: q.r },
        })),
      },
    ],
  };

  return (
    <>
      <article>
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink">
          {guide.h1}
        </h1>
        <p className="mt-4 text-[16px] leading-relaxed text-ink">{guide.chapeau}</p>
        <p className="mt-2 text-[12px] text-ink-faint">
          Mis à jour le{" "}
          {new Date(guide.maj).toLocaleDateString("fr-FR", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </p>

        {guide.sections.map((section) => (
          <section key={section.titre} className="mt-9">
            <h2 className="text-[19px] font-semibold tracking-tight text-ink">{section.titre}</h2>
            {section.paragraphes.map((p) => (
              <p key={p.slice(0, 40)} className="mt-3 text-[15px] leading-relaxed text-ink-muted">
                {p}
              </p>
            ))}
          </section>
        ))}

        <section className="mt-12">
          <h2 className="text-[19px] font-semibold tracking-tight text-ink">Questions fréquentes</h2>
          <dl className="mt-4 divide-y divide-line">
            {guide.questions.map((q) => (
              <div key={q.q} className="py-4">
                <dt className="text-[15px] font-medium text-ink">{q.q}</dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-ink-muted">{q.r}</dd>
              </div>
            ))}
          </dl>
        </section>
      </article>

      <aside className="mt-12 rounded-xl border border-line bg-surface p-5">
        <p className="text-[15px] leading-relaxed text-ink">
          NØDE OS réunit devis, factures, facture électronique, RH et planning sur une seule
          base, avec un assistant qui lit vos dossiers. Hébergé en France.
        </p>
        <Link
          href="/"
          className="mt-3 inline-flex items-center gap-1.5 text-[14px] font-medium text-accent"
        >
          Voir le logiciel
          <ArrowRight className="size-3.5" />
        </Link>
      </aside>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(donneesStructurees) }}
      />
    </>
  );
}
