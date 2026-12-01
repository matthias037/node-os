import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight, Clock, FlaskConical, Minus, Scale } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { PLANS } from "@/config/plans";
import { urlPublique } from "@/lib/site-url";
import { LOGICIELS } from "@/config/vitrine";
import { CONNECTEURS, IA_ACT, IA_ACT_RESERVE, RGPD, type EtatConnecteur } from "@/config/confiance";
import { Entete } from "@/components/vitrine/entete-publique";
import { Reveal } from "@/components/vitrine/reveal";
import { BoutonPrincipal, Chapeau, PlanDuSite, Titre } from "@/components/vitrine/gabarit";
import { Isolement } from "@/components/vitrine/illustrations";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * Confiance et conformité — vos outils, vos données, l'intelligence artificielle.
 *
 * ── Pourquoi une page, et pourquoi ces trois sujets ensemble ────────────────
 *
 * Un dirigeant qui hésite se pose trois questions dans cet ordre : est-ce que
 * ça marche avec ce que j'ai déjà, que devient ce que j'y mets, et que fait
 * exactement l'IA avec. Les réponses vivent dans le produit, dans les pages
 * légales et dans le code ; cette page les rassemble et renvoie vers chacune.
 *
 * ── Ce qu'elle ne fait pas ──────────────────────────────────────────────────
 *
 * Elle ne promet aucun connecteur qui ne tourne pas — l'état de chacun est dit
 * — et ne prononce aucune conformité globale : elle décrit, article par
 * article, ce que fait le logiciel, et laisse en clair ce qui reste à faire.
 * Le contenu est dans `config/confiance.ts`, avec la règle qui le gouverne.
 */

const TITRE = "Confiance et conformité — RGPD, AI Act et vos outils";
const DESCRIPTION =
  "Ce que NØDE OS respecte, et où le vérifier : les connecteurs qui tournent vraiment, vos données au regard du RGPD (données installées chez vous, sous-traitants nommés, droits, masquage avant l'IA), et l'intelligence artificielle au regard du règlement européen, article par article.";

export const metadata: Metadata = {
  title: { absolute: `${TITRE} — NØDE OS` },
  description: DESCRIPTION,
  keywords: [
    "logiciel de gestion RGPD",
    "AI Act logiciel PME",
    "hébergement France",
    "conformité IA",
    "connecteurs messagerie IMAP",
  ],
  alternates: { canonical: "/confiance" },
  openGraph: { type: "website", locale: "fr_FR", url: "/confiance", siteName: "NØDE OS", title: TITRE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITRE, description: DESCRIPTION },
  robots: { index: true, follow: true },
};

export const dynamic = "force-dynamic";

const ETATS: Record<EtatConnecteur, { libelle: string; classes: string; Icone: typeof Check }> = {
  tourne: { libelle: "En service", classes: "bg-accent-soft text-[var(--color-accent-strong)]", Icone: Check },
  // Livré, pas encore vu tourner chez un client : ni « en service », ni « en préparation ».
  essai: { libelle: "À l'essai", classes: "bg-surface-2 text-ink", Icone: FlaskConical },
  bientot: { libelle: "En préparation", classes: "bg-surface-2 text-ink-muted", Icone: Clock },
  absent: { libelle: "N'existe pas", classes: "bg-surface-2 text-ink-faint", Icone: Minus },
};

export default function PageConfiance() {
  const editeur = identiteEditeur();
  const base = urlPublique();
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
          { "@type": "ListItem", position: 2, name: "Confiance et conformité", item: `${base}/confiance` },
        ],
      },
      {
        "@type": "WebPage",
        "@id": `${base}/confiance`,
        name: TITRE,
        description: DESCRIPTION,
        inLanguage: "fr",
        isPartOf: { "@id": `${base}/#logiciel` },
        publisher: { "@id": `${base}/#organisation` },
      },
    ],
  };

  // Ce qui est dans le produit — en service, ou à l'essai et dit comme tel.
  const enService = CONNECTEURS.filter((c) => c.etat === "tourne" || c.etat === "essai");
  const autres = CONNECTEURS.filter((c) => c.etat === "bientot" || c.etat === "absent");

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c") }}
      />
      <Entete logiciels={menu} telephone={editeur.telephone || null} />

      <main>
        {/* ══ Le sujet, en trois questions ═══════════════════════════════ */}
        <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white">
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-55" />
          <div aria-hidden className="grille-fine absolute inset-0 text-[var(--color-nuit-faint)]" />
          <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-6 sm:pb-20 sm:pt-14">
            <nav aria-label="Fil d'Ariane" className="flex items-center gap-1.5 text-[13px] text-[var(--color-nuit-faint)]">
              <Link href="/" className="transition-colors hover:text-white">
                Accueil
              </Link>
              <ChevronRight className="size-3.5" />
              <span className="text-[var(--color-nuit-ink)]">Confiance et conformité</span>
            </nav>
            <div className="mt-10 max-w-3xl">
              <p className="animate-rise text-[13px] font-semibold text-[color-mix(in_oklab,var(--color-accent)_60%,white)]" style={{ ["--delay" as string]: "0ms" }}>
                Confiance et conformité
              </p>
              <h1
                className="animate-rise mt-3 text-balance text-[clamp(2.3rem,5vw,3.8rem)] font-medium leading-[1.03] tracking-[-0.035em]"
                style={{ ["--delay" as string]: "80ms" }}
              >
                Ce que NØDE OS respecte, et où le vérifier
              </h1>
              <p
                className="animate-rise mt-6 text-[17px] leading-relaxed text-[var(--color-nuit-ink)]"
                style={{ ["--delay" as string]: "150ms" }}
              >
                Trois questions qu&apos;un dirigeant se pose avant de confier sa gestion à
                un logiciel : est-ce que ça marche avec ce que j&apos;ai déjà, que devient ce
                que j&apos;y mets, et que fait exactement l&apos;intelligence artificielle
                avec. Les réponses, une par une, avec le lien vers la page qui les atteste.
              </p>
              <ul
                className="animate-rise mt-8 flex flex-wrap gap-2"
                style={{ ["--delay" as string]: "220ms" }}
              >
                {[
                  ["#connecteurs", "Vos outils"],
                  ["#rgpd", "Vos données — RGPD"],
                  ["#ia-act", "L'intelligence artificielle — AI Act"],
                ].map(([href, libelle]) => (
                  <li key={href}>
                    <a
                      href={href}
                      className="inline-flex items-center gap-2 rounded-full border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-4 py-2 text-[13.5px] font-medium text-white transition-colors hover:border-white/30"
                    >
                      {libelle}
                      <ArrowRight className="size-3.5" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ══ Vos outils ═════════════════════════════════════════════════ */}
        <section id="connecteurs" className="scroll-mt-16 bg-surface" aria-labelledby="titre-connecteurs">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <Chapeau>Vos outils</Chapeau>
              <Titre id="titre-connecteurs" className="max-w-2xl">
                Ce qui se branche, sans mot de passe confié
              </Titre>
              <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-muted">
                La liste est courte, et elle est vraie. Chaque connecteur porte son état :
                en service, à l&apos;essai, en préparation, ou absent — nous préférons le dire
                que le laisser deviner.
              </p>
            </Reveal>

            <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {enService.map((c, i) => {
                const e = ETATS[c.etat];
                return (
                  <Reveal key={c.nom} delai={i * 60}>
                    <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-6">
                      <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${e.classes}`}>
                        <e.Icone className="size-3" />
                        {e.libelle}
                      </span>
                      <h3 className="mt-4 text-[17px] font-semibold tracking-tight text-ink">{c.nom}</h3>
                      <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{c.texte}</p>
                    </div>
                  </Reveal>
                );
              })}
            </div>

            <Reveal>
              <div className="mt-8 rounded-2xl border border-dashed border-line-strong bg-canvas p-6">
                <h3 className="text-[15px] font-semibold text-ink">Ce qui n&apos;est pas là, et pourquoi</h3>
                <dl className="mt-4 divide-y divide-line">
                  {autres.map((c) => {
                    const e = ETATS[c.etat];
                    return (
                      <div key={c.nom} className="grid gap-2 py-4 sm:grid-cols-[minmax(0,15rem)_1fr] sm:gap-6">
                        <dt>
                          <span className="text-[14px] font-medium text-ink">{c.nom}</span>
                          <span className={`mt-1.5 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold sm:ml-0 sm:mt-1.5 sm:block ${e.classes}`}>
                            {e.libelle}
                          </span>
                        </dt>
                        <dd className="text-[14px] leading-relaxed text-ink-muted">{c.texte}</dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Vos données — RGPD ═════════════════════════════════════════ */}
        <section id="rgpd" className="scroll-mt-16 bg-canvas" aria-labelledby="titre-rgpd">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <div className="grid gap-12 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
              <Reveal>
                <Chapeau>Vos données</Chapeau>
                <Titre id="titre-rgpd">
                  Le RGPD,
                  <br />
                  <span className="text-ink-muted">engagement par engagement</span>
                </Titre>
                <p className="mt-5 text-[16px] leading-relaxed text-ink-muted">
                  Chacun renvoie vers la page légale qui l&apos;atteste — mentions légales,
                  politique de confidentialité, conditions générales, liste des
                  sous-traitants. Ce qui n&apos;a pas de page est dans le code, et nous le
                  disons.
                </p>
                <div className="mt-8">
                  <Isolement className="text-ink" />
                  <p className="mt-3 text-[13px] leading-relaxed text-ink-muted">
                    Trois barrières indépendantes séparent votre base de celle des autres
                    clients. Ce n&apos;est pas un réglage, c&apos;est la façon dont le logiciel
                    est construit.
                  </p>
                </div>
              </Reveal>

              <Reveal delai={80}>
                <dl className="divide-y divide-line border-t border-line">
                  {RGPD.map((e) => (
                    <div key={e.titre} className="py-5">
                      <dt className="text-[15px] font-semibold text-ink">{e.titre}</dt>
                      <dd className="mt-2 text-[14px] leading-relaxed text-ink-muted">{e.texte}</dd>
                      {e.preuve ? (
                        <Link
                          href={e.preuve.href}
                          className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)] underline-offset-4 hover:underline"
                        >
                          {e.preuve.libelle}
                          <ArrowRight className="size-3.5" />
                        </Link>
                      ) : (
                        <span className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-ink-faint">
                          <Scale className="size-3.5" />
                          Vérifiable dans le code du logiciel
                        </span>
                      )}
                    </div>
                  ))}
                </dl>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ══ L'intelligence artificielle — AI Act ═══════════════════════ */}
        <section
          id="ia-act"
          className="relative scroll-mt-16 overflow-hidden bg-[var(--color-nuit)] text-white"
          aria-labelledby="titre-ia-act"
        >
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-40" />
          <div className="relative mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <Chapeau nuit>L&apos;intelligence artificielle</Chapeau>
              <Titre id="titre-ia-act" nuit className="max-w-3xl">
                Le règlement européen,
                <br />
                <span className="text-[var(--color-nuit-ink)]">article par article</span>
              </Titre>
              <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-[var(--color-nuit-ink)]">
                Le règlement (UE) 2024/1689 — l&apos;AI Act — s&apos;applique déjà pour
                partie. Voici ce que NØDE OS fait au regard de chaque disposition qui le
                concerne, y compris ce qui reste à faire.
              </p>
            </Reveal>

            <ol className="mt-12 divide-y divide-[var(--color-nuit-line)] border-t border-[var(--color-nuit-line)]">
              {IA_ACT.map((p, i) => (
                <Reveal key={p.titre} delai={Math.min(i, 5) * 60}>
                  <li className="grid gap-3 py-6 md:grid-cols-[minmax(0,11rem)_1fr] md:gap-10">
                    <span className="inline-flex h-fit w-fit items-center rounded-full border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-3 py-1 text-[12px] font-semibold text-[color-mix(in_oklab,var(--color-accent)_60%,white)]">
                      {p.article}
                    </span>
                    <div>
                      <h3 className="text-[17px] font-medium leading-snug">{p.titre}</h3>
                      <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--color-nuit-ink)]">{p.texte}</p>
                    </div>
                  </li>
                </Reveal>
              ))}
            </ol>

            <Reveal>
              <div className="mt-10 rounded-2xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] p-6">
                <p className="text-[13px] font-semibold text-white">La réserve, en clair</p>
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--color-nuit-ink)]">{IA_ACT_RESERVE}</p>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Dernier appel ══════════════════════════════════════════════ */}
        <section className="bg-[var(--color-papier)]" aria-labelledby="titre-confiance-fin">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-14 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2 id="titre-confiance-fin" className="text-[clamp(1.5rem,2.4vw,1.9rem)] font-medium leading-tight tracking-[-0.02em] text-ink">
                Vérifiez-le dans un espace à vous
              </h2>
              <p className="mt-2 max-w-lg text-[15px] text-ink-muted">
                Installé chez vous, après une démonstration gratuite. Ce qui est écrit ici se constate dans les réglages du logiciel.
              </p>
            </div>
            <BoutonPrincipal href="/demo" grand>
              Réserver une démo
            </BoutonPrincipal>
          </div>
        </section>

        <PlanDuSite />
      </main>
      <PiedLegal />
    </div>
  );
}
