import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Info } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { PLANS } from "@/config/plans";
import { LOGICIELS } from "@/config/vitrine";
import { NOUVEAUTES, dateLisible, nouveauteParSlug } from "@/config/nouveautes";
import { urlPublique } from "@/lib/site-url";
import { Entete } from "@/components/vitrine/entete-publique";
import { BoutonPrincipal, PlanDuSite } from "@/components/vitrine/gabarit";
import {
  ApercuNouveaute,
  BlocRecevoir,
  PastilleType,
  TuileNouveaute,
  nomDuLogiciel,
} from "@/components/vitrine/nouveautes";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * Une entrée du fil des nouveautés.
 *
 * Trois blocs, toujours dans cet ordre : ce qui change (les points), ce que ça
 * ne fait pas (les limites, quand il y en a), et où le lire plus longuement.
 * Puis l'entrée d'avant et celle d'après, pour qu'on lise le fil comme une
 * lettre et non page à page depuis la liste.
 */

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const n = nouveauteParSlug(slug);
  if (!n) return {};
  const url = `${urlPublique()}/nouveautes/${n.slug}`;
  return {
    title: { absolute: `${n.titre} — NØDE OS` },
    description: n.resume,
    alternates: {
      canonical: url,
      types: { "application/rss+xml": `${urlPublique()}/nouveautes/rss.xml` },
    },
    openGraph: {
      title: n.titre,
      description: n.resume,
      url,
      type: "article",
      locale: "fr_FR",
      publishedTime: n.date,
    },
    twitter: { card: "summary_large_image", title: n.titre, description: n.resume },
  };
}

export function generateStaticParams() {
  return NOUVEAUTES.map((n) => ({ slug: n.slug }));
}

export default async function PageNouveaute({ params }: { params: Params }) {
  const { slug } = await params;
  const n = nouveauteParSlug(slug);
  if (!n) notFound();

  const rang = NOUVEAUTES.indexOf(n);
  const plusRecente = rang > 0 ? NOUVEAUTES[rang - 1] : null;
  const plusAncienne = rang < NOUVEAUTES.length - 1 ? NOUVEAUTES[rang + 1] : null;

  const editeur = identiteEditeur();
  const base = urlPublique();
  const url = `${base}/nouveautes/${n.slug}`;
  const logiciel = nomDuLogiciel(n.logiciel);
  const menu = LOGICIELS.map((l) => ({
    id: l.id,
    nom: l.nom,
    accroche: l.accroche,
    forfait: PLANS[l.forfait].labelFr,
  }));

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Nouveautés", item: `${base}/nouveautes` },
          { "@type": "ListItem", position: 3, name: n.titre, item: url },
        ],
      },
      {
        "@type": "BlogPosting",
        "@id": `${url}#entree`,
        headline: n.titre,
        description: n.resume,
        inLanguage: "fr-FR",
        datePublished: n.date,
        dateModified: n.date,
        mainEntityOfPage: url,
        isPartOf: { "@id": `${base}/nouveautes#fil` },
        author: { "@type": "Organization", name: editeur.enseigne || "NØDE", url: base },
        publisher: { "@id": `${base}/#organisation` },
      },
    ],
  };

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c") }}
      />
      <Entete logiciels={menu} telephone={editeur.telephone || null} />

      <main>
        <article className="mx-auto max-w-3xl px-5 pb-16 pt-10 sm:px-6 sm:pb-20 sm:pt-14">
          <Link
            href="/nouveautes"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
          >
            <ArrowLeft className="size-3.5" />
            Toutes les nouveautés
          </Link>

          <div className="animate-rise mt-6 flex items-center gap-4">
            <TuileNouveaute entree={n} grande />
            <div className="min-w-0">
              <PastilleType type={n.type} />
              <p className="mt-1.5 text-[13px] text-ink-faint">
                <time dateTime={n.date}>{dateLisible(n.date)}</time>
                {logiciel ? <> · {logiciel}</> : null}
              </p>
            </div>
          </div>

          <h1 className="mt-6 text-balance text-[clamp(1.9rem,3.6vw,2.6rem)] font-medium leading-[1.08] tracking-[-0.03em] text-ink">
            {n.titre}
          </h1>
          <p className="mt-4 text-[17px] leading-relaxed text-ink-muted">{n.resume}</p>
          {n.description.map((d) => (
            <p key={d.slice(0, 40)} className="mt-4 text-[15px] leading-relaxed text-ink">
              {d}
            </p>
          ))}

          {n.extrait ? <ApercuNouveaute extrait={n.extrait} /> : null}

          <h2 className="mt-10 text-[13px] font-semibold text-ink-faint">Ce qui change</h2>
          <ul className="mt-3 grid gap-3">
            {n.points.map((p) => (
              <li
                key={p}
                className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-[15px] leading-relaxed text-ink"
              >
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--color-ok)_14%,white)] text-[var(--color-ok)]">
                  <Check className="size-3.5" strokeWidth={2.5} />
                </span>
                {p}
              </li>
            ))}
          </ul>

          {n.limites?.length ? (
            <div className="mt-6 rounded-2xl border border-[color-mix(in_oklab,var(--color-warn)_30%,white)] bg-[color-mix(in_oklab,var(--color-warn)_7%,white)] p-4">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--color-warn)]">
                <Info className="size-4" />
                Bon à savoir
              </p>
              {n.limites.map((l) => (
                <p key={l} className="mt-2 text-[14px] leading-relaxed text-ink-muted">
                  {l}
                </p>
              ))}
            </div>
          ) : null}

          {n.lien ? (
            <div className="mt-8">
              <BoutonPrincipal href={n.lien.href}>{n.lien.libelle}</BoutonPrincipal>
            </div>
          ) : null}

          {plusRecente || plusAncienne ? (
            <nav aria-label="Dans le fil" className="mt-14 grid gap-3 border-t border-line pt-8 sm:grid-cols-2">
              {plusAncienne ? (
                <Link
                  href={`/nouveautes/${plusAncienne.slug}`}
                  className="group rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-faint">
                    <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
                    Plus ancienne
                  </span>
                  <span className="mt-1 block text-[14px] font-medium leading-snug text-ink">{plusAncienne.titre}</span>
                </Link>
              ) : (
                <span className="hidden sm:block" />
              )}
              {plusRecente ? (
                <Link
                  href={`/nouveautes/${plusRecente.slug}`}
                  className="group rounded-2xl border border-line bg-surface p-4 text-right transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-faint">
                    Plus récente
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                  <span className="mt-1 block text-[14px] font-medium leading-snug text-ink">{plusRecente.titre}</span>
                </Link>
              ) : null}
            </nav>
          ) : null}
        </article>

        <BlocRecevoir id="titre-recevoir" />
        <PlanDuSite />
      </main>
      <PiedLegal sansInscription />
    </div>
  );
}
