import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Box, FileCheck2, Info } from "lucide-react";
import { PAGES_METIERS, pageDuMetier, pageMetierParSlug } from "@/config/pages-metiers";
import { aDesDossiers, metierDe } from "@/config/metiers";
import { RESSOURCES_ERP } from "@/config/erp";
import { outilParSlug } from "@/config/outils";
import { PAGES_METIERS_AVEC_NODE_CAD, TUILE_NODE_CAD } from "@/config/node-cad";
import { LOGICIELS } from "@/config/vitrine";
import { CATEGORIES, MODELES } from "@/lib/erp/documents";
import { TUILES } from "@/lib/metier/chiffres";
import { urlPublique } from "@/lib/site-url";
import { Reveal } from "@/components/vitrine/reveal";
import { ICONES_LOGICIELS, TEINTES, degradeDe } from "@/components/vitrine/icones";
import { BoutonPrincipal, EnTete } from "@/components/vitrine/gabarit";
import { BandeauNuit, BoutonNuit, ConclusionNuit, QuestionsFrequentes } from "@/components/vitrine/page-publique";
import { EcranDuMetier } from "@/components/vitrine/ecrans-metier";
import { ICONES_OUTILS } from "@/components/outils/icones-outils";

/**
 * Une page par métier (`config/pages-metiers`), dans la voix des pages
 * Logiciels : bandeau de nuit, sections, tuiles, conclusion.
 *
 * Refaite le 23/10/2026 pour le référencement (« une page bien précise et
 * détaillée avec les vrais écrans pour chaque métier ») : introduction, le
 * métier en ÉCRANS étape par étape, les réglages, les logiciels, les outils,
 * ce qu'il ne fait pas, six questions au moins, et les métiers voisins : un
 * moteur y trouve, d'un bout à l'autre de la page, ce que cherche un carrossier
 * ou un usineur.
 *
 * Ce qui est PROPRE au métier — les quatre chiffres de son tableau de bord,
 * ses documents, son suivi par lot ou par série, ses dates limites, les mots de
 * ses écrans — est lu dans `config/metiers`, le catalogue même que l'ERP
 * applique. La page ne peut donc pas annoncer un réglage que le logiciel n'a pas.
 *
 * 25/11/2026 : le logiciel s'installe chez le client, après une démonstration
 * gratuite et sur devis. Les deux boutons mènent à `/demo` et `/installation` ;
 * plus aucun lien vers la création d'un espace ni vers les prix.
 */

type Params = Promise<{ slug: string }>;

export function generateStaticParams() {
  return PAGES_METIERS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const page = pageMetierParSlug(slug);
  if (!page) return {};
  const url = `${urlPublique()}/metiers/${page.slug}`;
  return {
    title: { absolute: page.titre },
    description: page.description,
    alternates: { canonical: url },
    openGraph: { title: page.titre, description: page.description, url, type: "website", locale: "fr_FR" },
    twitter: { card: "summary_large_image", title: page.titre, description: page.description },
  };
}

const SUIVI: Record<string, string> = {
  lot: "Articles suivis par lot",
  serie: "Produits suivis par numéro de série",
};

export default async function PageMetier({ params }: { params: Params }) {
  const { slug } = await params;
  const page = pageMetierParSlug(slug);
  if (!page) notFound();

  const m = metierDe(page.metier);
  const Icone = m.icone;
  const base = urlPublique();
  const url = `${base}/metiers/${page.slug}`;
  // La chaîne de montagnes du bandeau : une par métier, toujours la même.
  const chaine = 11 + PAGES_METIERS.indexOf(page) * 7;

  // ── Les réglages du métier, lus dans le catalogue de l'ERP ───────────────
  const reglages: string[] = [];
  if (m.industrie) {
    reglages.push(m.industrie.production);
    if (m.industrie.reglage) reglages.push("Temps de réglage distinct du temps par pièce");
    if (m.industrie.sousTraitance) reglages.push("Opérations sous-traitées dans la gamme");
    if (SUIVI[m.industrie.suivi]) reglages.push(SUIVI[m.industrie.suivi]);
    if (m.industrie.peremption) reglages.push("Dates limites (DLC, DLUO) sur les lots");
  }
  const documents = [...(m.industrie?.documents ?? m.documents ?? [])].map(
    (d) => CATEGORIES[d as keyof typeof CATEGORIES] ?? d,
  );
  const modeles = (m.industrie?.modeles ?? [])
    .map((id) => MODELES.find((x) => x.id === id)?.libelle)
    .filter((x): x is string => Boolean(x));
  const chiffres = m.tuiles.map((t) => TUILES[t].libelle);
  // Les écrans que l'ERP affiche pour ce métier, avec SES mots (« Ouvrages &
  // fournitures » plutôt qu'« Articles »).
  const ecrans = RESSOURCES_ERP.filter((r) => r.base === "erp" && (m.ecrans === null || m.ecrans.includes(r.slug))).map(
    (r) => m.mots?.[r.slug]?.libelle ?? r.libelle,
  );
  if (aDesDossiers(m.id)) ecrans.unshift("Dossiers véhicules");
  const nombreDeCartes = 2 + (reglages.length > 0 ? 1 : 0) + (documents.length > 0 ? 1 : 0);
  const grille = nombreDeCartes === 3 ? "md:grid-cols-3" : "md:grid-cols-2";
  const outils = page.outils.map((s) => outilParSlug(s)).filter((o) => o !== undefined);
  const logiciels = page.logiciels.map((id) => LOGICIELS.find((l) => l.id === id)).filter((l) => l !== undefined);
  const voisins = page.voisins.flatMap((id) => {
    const p = pageDuMetier(id);
    return p ? [{ m: metierDe(id), page: p }] : [];
  });

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: page.titre,
        description: page.description,
        inLanguage: "fr-FR",
        dateModified: page.maj,
        isPartOf: { "@id": `${base}/#site` },
        about: { "@id": `${base}/#logiciel` },
        audience: { "@type": "BusinessAudience", name: m.exemples },
        breadcrumb: { "@id": `${url}#fil` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#fil`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Métiers", item: `${base}/metiers` },
          { "@type": "ListItem", position: 3, name: m.libelle, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#questions`,
        mainEntity: page.questions.map((q) => ({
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
        fil={[{ libelle: "Métiers", href: "/metiers" }, { libelle: m.libelle }]}
        icone={
          <span className={`grid size-16 place-items-center rounded-2xl text-white ${m.degrade}`}>
            <Icone className="size-8" strokeWidth={1.9} />
          </span>
        }
        pastille={m.libelle}
        titre={page.h1}
        texte={page.chapeau}
        cretes={chaine}
        enfants={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <BoutonPrincipal href="/demo" grand>
              Réserver une démo
            </BoutonPrincipal>
            <BoutonNuit href="/installation">L&apos;installation chez vous</BoutonNuit>
          </div>
        }
      />

      {/* ══ Le métier, et ce que NØDE OS y fait ═════════════════════════ */}
      <section className="bg-surface" aria-labelledby="titre-usages">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-usages" chapeau="Au quotidien" titre="Pensé pour votre métier" suite={m.exemples} mesure="moyen" />
          </Reveal>
          <div className="mt-8 grid gap-5 text-[16px] leading-relaxed text-ink-muted lg:grid-cols-2 lg:gap-12">
            {page.intro.map((p) => (
              <p key={p.slice(0, 24)}>{p}</p>
            ))}
          </div>
          <ul className="mt-12 grid gap-5 md:grid-cols-3">
            {page.usages.map((u, i) => (
              <li key={u.titre}>
                <Reveal delai={i * 80} className="h-full">
                  <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-6">
                    <span
                      className={`grid size-10 place-items-center rounded-xl text-[14px] font-semibold tabular-nums text-white ${TEINTES[(i + 2) % TEINTES.length]}`}
                    >
                      {i + 1}
                    </span>
                    <h3 className="mt-4 text-[17px] font-medium leading-snug tracking-[-0.01em] text-ink">{u.titre}</h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{u.texte}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ══ Le métier en écrans, étape par étape ═══════════════════════ */}
      <section className="bg-canvas" aria-labelledby="titre-ecrans">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete
              id="titre-ecrans"
              chapeau="Les écrans"
              titre={`${m.libelle}\u00a0: le logiciel, écran par écran`}
              texte="Les écrans tels que le logiciel les affiche pour ce métier, dans l'ordre du travail. Les données sont des exemples."
              mesure="moyen"
            />
          </Reveal>
          <ol className="mt-14 space-y-16 sm:space-y-20">
            {page.etapes.map((e, i) => (
              <li
                key={e.titre}
                // L'écran garde toujours la colonne LARGE, qu'il soit à droite ou à gauche.
                className={`grid items-center gap-8 lg:gap-14 ${
                  i % 2 === 1 ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]" : "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]"
                }`}
              >
                <Reveal className={i % 2 === 1 ? "lg:order-2" : ""}>
                  <div>
                    <span className="inline-grid size-9 place-items-center rounded-xl bg-ink text-[13px] font-semibold tabular-nums text-canvas">
                      {i + 1}
                    </span>
                    <h3 className="mt-4 text-[22px] font-medium leading-snug tracking-[-0.015em] text-ink">{e.titre}</h3>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink-muted">{e.texte}</p>
                    {e.points && e.points.length > 0 ? (
                      <ul className="mt-4 space-y-2">
                        {e.points.map((p) => (
                          <li key={p} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink">
                            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                            {p}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </Reveal>
                <Reveal delai={80} className={`min-w-0 ${i % 2 === 1 ? "lg:order-1" : ""}`}>
                  <EcranDuMetier metier={m} ecran={e.ecran} />
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ══ Ce que l'ERP règle pour ce métier ══════════════════════════ */}
      <section className="bg-surface" aria-labelledby="titre-reglages">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete
              id="titre-reglages"
              chapeau="Votre métier"
              titre={`Ce que l'ERP règle pour « ${m.libelle} »`}
              texte="Choisi à l'ouverture, le métier règle les écrans affichés, les chiffres du tableau de bord et les documents proposés. Chaque écran se masque ou se réaffiche ensuite d'un geste."
              mesure="moyen"
            />
          </Reveal>
          <div className={`mt-12 grid gap-5 ${grille}`}>
            <Reveal className="h-full">
              <div className="h-full rounded-2xl border border-line bg-canvas p-6">
                <p className="text-[13px] font-semibold text-[var(--color-accent-strong)]">Votre tableau de bord</p>
                <ul className="mt-4 grid grid-cols-2 gap-2.5">
                  {chiffres.map((c) => (
                    <li key={c} className="rounded-xl border border-line bg-surface px-3 py-3 text-[13.5px] font-medium text-ink">
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
            <Reveal delai={60} className="h-full">
              <div className="h-full rounded-2xl border border-line bg-canvas p-6">
                <p className="text-[13px] font-semibold text-[var(--color-accent-strong)]">{`Vos écrans (${ecrans.length})`}</p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {ecrans.map((e) => (
                    <li key={e} className="rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-ink">
                      {e}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
            {reglages.length > 0 ? (
              <Reveal delai={80} className="h-full">
                <div className="h-full rounded-2xl border border-line bg-canvas p-6">
                  <p className="text-[13px] font-semibold text-[var(--color-accent-strong)]">La production</p>
                  <ul className="mt-4 space-y-2.5">
                    {reglages.map((r) => (
                      <li key={r} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink">
                        <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                        {r}
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            ) : null}
            {documents.length > 0 ? (
              <Reveal delai={160} className="h-full">
                <div className="h-full rounded-2xl border border-line bg-canvas p-6">
                  <p className="text-[13px] font-semibold text-[var(--color-accent-strong)]">Vos documents</p>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {documents.map((d) => (
                      <li key={d} className="rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-ink">
                        {d}
                      </li>
                    ))}
                  </ul>
                  {modeles.length > 0 ? (
                    <p className="mt-4 text-[13.5px] leading-relaxed text-ink-muted">
                      {`Créés depuis un modèle : ${modeles.join(", ")}.`}
                    </p>
                  ) : null}
                </div>
              </Reveal>
            ) : null}
          </div>
        </div>
      </section>

      {/* ══ Les logiciels qui servent ce métier ════════════════════════ */}
      <section className="bg-canvas" aria-labelledby="titre-logiciels-metier">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete
              id="titre-logiciels-metier"
              chapeau="Une seule base"
              titre="Les logiciels qui servent ce métier"
              texte="Ils partagent la même base : le client du CRM est celui du devis, l'ordre de l'ERP est celui de la borne."
              mesure="moyen"
            />
          </Reveal>
          <ul className="mt-12 grid gap-4 sm:grid-cols-2">
            {logiciels.map((l, i) => {
              const I = ICONES_LOGICIELS[l.id];
              return (
                <li key={l.id}>
                  <Reveal delai={i * 60} className="h-full">
                    <Link
                      href={`/logiciels/${l.id}`}
                      className="group flex h-full items-start gap-4 rounded-2xl border border-line bg-surface p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]"
                    >
                      <span className={`grid size-11 shrink-0 place-items-center rounded-xl text-white ${degradeDe(l.id)}`}>
                        {I ? <I className="size-5" strokeWidth={2} /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15.5px] font-semibold text-ink">{l.nom}</span>
                        <span className="mt-1 block text-[14px] leading-relaxed text-ink-muted">{l.accroche}</span>
                        <span className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-accent-strong)]">
                          Sa page
                          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </span>
                    </Link>
                  </Reveal>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ══ Les outils gratuits de ce métier ═══════════════════════════ */}
      {outils.length > 0 ? (
        <section className="bg-[var(--color-papier)]" aria-labelledby="titre-outils-metier">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete
                id="titre-outils-metier"
                chapeau="Gratuit"
                titre="Vos outils, sans compte"
                texte="À utiliser tout de suite : ce que vous saisissez reste dans votre navigateur."
                mesure="moyen"
              />
            </Reveal>
            <ul className="mx-auto mt-12 grid max-w-4xl gap-4 sm:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]">
              {outils.map((o, i) => {
                const I = ICONES_OUTILS[o.slug] ?? FileCheck2;
                return (
                  <li key={o.slug}>
                    <Reveal delai={i * 70} className="h-full">
                      <Link
                        href={`/outils/${o.slug}`}
                        className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]"
                      >
                        <span className={`grid size-11 place-items-center rounded-xl text-white ${TEINTES[(i * 3) % TEINTES.length]}`}>
                          <I className="size-5" strokeWidth={2} />
                        </span>
                        <span className="mt-4 text-[15.5px] font-semibold leading-snug text-ink">{o.h1}</span>
                        <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[13px] font-medium text-[var(--color-accent-strong)]">
                          Ouvrir
                          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </Link>
                    </Reveal>
                  </li>
                );
              })}
              {/* NØDE CAD (24/10/2026), pour les métiers qui dessinent des pièces. */}
              {PAGES_METIERS_AVEC_NODE_CAD.includes(page.slug) ? (
                <li>
                  <Reveal delai={outils.length * 70} className="h-full">
                    <Link
                      href={TUILE_NODE_CAD.href}
                      className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]"
                    >
                      <span className="grid size-11 place-items-center rounded-xl bg-[var(--color-nuit)] text-white">
                        <Box className="size-5" strokeWidth={2} />
                      </span>
                      <span className="mt-4 text-[15.5px] font-semibold leading-snug text-ink">{TUILE_NODE_CAD.h1}</span>
                      <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[13px] font-medium text-[var(--color-accent-strong)]">
                        Découvrir NØDE CAD
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  </Reveal>
                </li>
              ) : null}
            </ul>
          </div>
        </section>
      ) : null}

      {/* ══ Ce qu'il ne fait pas, et les questions ═════════════════════ */}
      <section className="bg-surface" aria-labelledby="titre-questions-metier">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-questions-metier" chapeau="Questions" titre={`${m.libelle}\u00a0: ce qu'on nous demande`} mesure="moyen" />
          </Reveal>
          <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-line bg-canvas p-6">
            <p className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
              <Info className="size-4 text-[var(--color-accent-strong)]" />
              Ce que NØDE OS ne fait pas pour ce métier
            </p>
            <ul className="mt-3 space-y-2">
              {page.limites.map((l) => (
                <li key={l} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink-muted">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-line-strong" />
                  {l}
                </li>
              ))}
            </ul>
          </div>
          <QuestionsFrequentes questions={page.questions} />
        </div>
      </section>

      {/* ══ Les métiers voisins ════════════════════════════════════════ */}
      <section className="bg-canvas" aria-labelledby="titre-voisins">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-voisins" chapeau="Métiers voisins" titre="Le même logiciel, réglé pour d'autres métiers" mesure="moyen" />
          </Reveal>
          <ul className="mt-10 grid gap-4 md:grid-cols-3">
            {voisins.map((v, i) => {
              const IV = v.m.icone;
              return (
                <li key={v.m.id}>
                  <Reveal delai={i * 60} className="h-full">
                    <Link
                      href={`/metiers/${v.page.slug}`}
                      className="group flex h-full items-start gap-4 rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-line-strong"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ink transition-colors duration-200 group-hover:border-ink group-hover:bg-ink group-hover:text-canvas">
                        <IV className="size-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15px] font-semibold text-ink">{v.m.libelle}</span>
                        <span className="mt-1 block text-[13.5px] leading-relaxed text-ink-muted">{v.m.exemples}</span>
                      </span>
                    </Link>
                  </Reveal>
                </li>
              );
            })}
          </ul>
          <p className="mt-8 text-center">
            <Link
              href="/metiers"
              className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink transition-colors hover:text-[var(--color-accent-strong)]"
            >
              Tous les métiers
              <ArrowRight className="size-3.5" />
            </Link>
          </p>
        </div>
      </section>

      <ConclusionNuit
        cretes={chaine + 50}
        id="titre-metier-fin"
        titre="Le même système, réglé pour vous"
        texte="Installé chez vous, sur un serveur ou un ordinateur dédié : vos données restent dans vos locaux. Une démonstration gratuite, puis un prix sur devis."
      />
    </>
  );
}
