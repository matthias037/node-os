import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, FileText, Info, Layers } from "lucide-react";
import { PLANS } from "@/config/plans";
import { identiteEditeur } from "@/config/legal";
import { urlPublique } from "@/lib/site-url";
import { lienWhatsApp } from "@/lib/whatsapp";
import {
  LOGICIELS,
  coursDe,
  coutsDe,
  descriptionCourte,
  ecransDe,
  logicielParId,
  secteursDe,
} from "@/config/vitrine";
import { pageDe } from "@/config/pages-logiciels";
import { Entete } from "@/components/vitrine/entete-publique";
import { CaptureReelle } from "@/components/vitrine/capture-reelle";
import { Incline } from "@/components/vitrine/scene";
import { Reveal } from "@/components/vitrine/reveal";
import { BoutonPrincipal, CarteLogiciel, EnTete, PlanDuSite } from "@/components/vitrine/gabarit";
import { ecranDe } from "@/components/vitrine/extraits";
import { ICONES_FONCTIONS, ICONES_LOGICIELS, TEINTES, degradeDe } from "@/components/vitrine/icones";
import { WhatsAppIcon } from "@/components/ia/connector-brand-icons";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * La page d'un logiciel — une page d'EXPLICATION (refonte du 16/10/2026).
 *
 * ⚠️  25/11/2026 : NØDE OS ne se vend plus en ligne. Il s'installe chez le
 *     client, sur devis, après une démonstration gratuite. La page ne montre
 *     donc plus ni forfait, ni prix, ni tranche, ni inscription : ses deux
 *     portes sont `/demo` et `/installation`. Ne rien y remettre de chiffré.
 *
 * Demande de l'éditeur : « que les pages qui décrivent les logiciels soient plus
 * jolies et détaillées sur ce que fait et propose le logiciel en détail, soient
 * vraiment vendeuses ». Dans l'ordre de la pensée d'un dirigeant :
 *
 *   1. la promesse, et l'écran — centrés, trois écrans en éventail ;
 *   2. ce que ça règle — trois agacements, et ce qui change ;
 *   3. ce qu'il fait — les fonctions en tuiles, comptées ;
 *   4. les fonctions phares, chacune avec son écran à côté ;
 *   5. votre journée avec lui — quatre ou cinq moments reliés par un fil ;
 *   6. ce qui le relie aux autres logiciels ;
 *   7. ses écrans, avec leurs vrais noms (repliés), les métiers, l'installation ;
 *   8. les questions, ce qu'il ne fait pas, puis le dernier appel.
 *
 * ── D'où vient chaque mot ───────────────────────────────────────────────────
 *
 * Le nom, l'accroche, les écrans du registre, les métiers, les crédits et la
 * formation sont LUS dans `config/vitrine`, comme avant. Le contenu de vente — problèmes, fonctions, vitrines, journée,
 * liens, questions, limites — vit dans `config/pages-logiciels`, où chaque
 * fonction a été relevée dans le code et dans le fil des nouveautés. Les écrans
 * sont des extraits (`vitrine/ecrans`), jamais des captures.
 *
 * ⚠️  `minmax(0, …)` et `min-w-0` partout où un extrait vit dans une grille :
 *     l'extrait du CRM fait 640 px au moins, et un enfant de grille vaut
 *     `min-width: auto` — sans eux, il fait déborder la page d'un téléphone
 *     (le piège rencontré trois fois, cf. brief § 7).
 *
 * `force-dynamic`, comme l'accueil : l'en-tête lit le téléphone de l'éditeur
 * dans l'environnement du serveur.
 */
export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  const l = logicielParId(id);
  if (!l) return { title: "Logiciel introuvable", robots: { index: false } };
  const titre = `${l.nom} — ${l.accroche}`;
  const description = descriptionCourte(l);
  return {
    // « Node OS » sans Ø (20/10/2026) : le nom que les gens tapent.
    title: { absolute: `${titre} — NØDE OS (Node OS)` },
    description,
    alternates: { canonical: `/logiciels/${l.id}` },
    openGraph: {
      type: "website",
      locale: "fr_FR",
      url: `/logiciels/${l.id}`,
      siteName: "NØDE OS",
      title: `${titre} — NØDE OS`,
      description,
    },
    twitter: { card: "summary_large_image", title: `${titre} — NØDE OS`, description },
    robots: { index: true, follow: true },
  };
}

/** Le bouton secondaire, sur fond de nuit. */
function BoutonNuit({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
    >
      {children}
    </Link>
  );
}

export default async function PageLogiciel({ params }: { params: Params }) {
  const { id } = await params;
  const l = logicielParId(id);
  const vente = pageDe(id);
  if (!l || !vente) notFound();

  const editeur = identiteEditeur();
  const whatsapp = lienWhatsApp(editeur.telephone);
  const base = urlPublique();
  const Icone = ICONES_LOGICIELS[l.id] ?? FileText;
  const poles = ecransDe(l.id);
  const nbEcrans = poles.reduce((n, p) => n + p.ecrans.length, 0);
  const secteurs = secteursDe(l.id);
  const couts = coutsDe(l.id);
  const cours = coursDe(l.id);
  const autres = LOGICIELS.filter((x) => x.id !== l.id);
  const lies = vente.liens
    .map((lien) => ({ lien, logiciel: logicielParId(lien.vers) }))
    .filter((x): x is { lien: (typeof vente.liens)[number]; logiciel: NonNullable<typeof x.logiciel> } => !!x.logiciel);
  const [ecranCentre, ...ecransCotes] = vente.ecrans;
  const demo = `/demo?depuis=logiciel-${l.id}`;
  // Ni prix ni délai ici : c'est le devis, après la démonstration, qui les dit.
  const phraseInstallation =
    "Installé chez vous, sur un serveur ou un ordinateur dédié : vos données restent dans vos locaux. Sur devis, après une démonstration gratuite.";

  // `forfait` : champ encore exigé par `LogicielMenu` (`vitrine/entete.tsx`).
  const menu = LOGICIELS.map((x) => ({
    id: x.id,
    nom: x.nom,
    accroche: x.accroche,
    forfait: PLANS[x.forfait].labelFr,
  }));

  // ── Données structurées ───────────────────────────────────────────────────
  //
  // Le fil d'Ariane, le logiciel comme application d'une suite, et ses
  // questions (`FAQPage`) : chaque réponse se suffit à elle-même. L'offre ne
  // porte AUCUN prix : le logiciel s'installe sur devis, après une démonstration.
  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Logiciels", item: `${base}/logiciels` },
          { "@type": "ListItem", position: 3, name: l.nom, item: `${base}/logiciels/${l.id}` },
        ],
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${base}/logiciels/${l.id}#logiciel`,
        name: `${l.nom} — NØDE OS`,
        applicationCategory: "BusinessApplication",
        applicationSuite: "NØDE OS",
        operatingSystem: "Windows, macOS, Linux (installé chez vous, utilisé depuis le navigateur de vos postes)",
        inLanguage: "fr",
        url: `${base}/logiciels/${l.id}`,
        description: descriptionCourte(l, 300),
        featureList: vente.fonctions.map((f) => `${f.titre} : ${f.texte}`),
        publisher: { "@id": `${base}/#organisation` },
        offers: {
          "@type": "Offer",
          description: "Installé chez vous, sur devis après une démonstration",
          url: `${base}/demo`,
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${base}/logiciels/${l.id}#questions`,
        mainEntity: vente.questions.map((q) => ({
          "@type": "Question",
          name: q.q,
          acceptedAnswer: { "@type": "Answer", text: q.r },
        })),
      },
    ],
  };

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c"),
        }}
      />

      <Entete logiciels={menu} telephone={editeur.telephone || null} />

      <main>
        {/* ══ La promesse, et l'écran ══════════════════════════════════════
            Centré, comme l'accueil (refonte symétrique du 16/10/2026) : la
            tuile du logiciel, son nom, sa promesse, quatre pastilles, deux
            boutons ; puis son écran au centre et, sur un grand écran, deux
            autres en éventail derrière lui. Les côtés sont un décor
            (`aria-hidden`, absents sous 1 024 px) : ils ont leur place plus
            bas, avec leur texte. */}
        <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white">
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-60" />
          <div aria-hidden className="grille-fine absolute inset-0 text-[var(--color-nuit-faint)]" />
          <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-8 sm:px-6 sm:pb-20 sm:pt-10">
            <nav
              aria-label="Fil d'Ariane"
              className="flex flex-wrap items-center justify-center gap-1.5 text-[13px] text-[var(--color-nuit-faint)]"
            >
              <Link href="/" className="transition-colors hover:text-white">
                Accueil
              </Link>
              <ChevronRight className="size-3.5" />
              <Link href="/logiciels" className="transition-colors hover:text-white">
                Logiciels
              </Link>
              <ChevronRight className="size-3.5" />
              <span className="text-[var(--color-nuit-ink)]">{l.nom}</span>
            </nav>

            <div className="mx-auto mt-10 max-w-4xl text-center">
              <div className="animate-rise flex flex-col items-center gap-4" style={{ ["--delay" as string]: "0ms" }}>
                <span className={`grid size-16 place-items-center rounded-2xl text-white ${degradeDe(l.id)}`}>
                  <Icone className="size-8" strokeWidth={1.9} />
                </span>
                <span className="rounded-full border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-3 py-1 text-[12px] font-medium text-[var(--color-nuit-ink)]">
                  {l.nom} · Installé chez vous
                </span>
              </div>
              <h1
                className="animate-rise mx-auto mt-6 text-balance text-[clamp(2.2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.035em]"
                style={{ ["--delay" as string]: "80ms" }}
              >
                {l.accroche}
              </h1>
              <p
                className="animate-rise mx-auto mt-5 max-w-2xl text-[17px] leading-relaxed text-[var(--color-nuit-ink)]"
                style={{ ["--delay" as string]: "140ms" }}
              >
                {vente.promesse}
              </p>
              <ul
                className="animate-rise mx-auto mt-6 flex max-w-3xl flex-wrap justify-center gap-2"
                style={{ ["--delay" as string]: "190ms" }}
              >
                {vente.pastilles.map((p) => (
                  <li
                    key={p}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-3.5 py-1.5 text-[13px] text-white"
                  >
                    <span aria-hidden className="size-1.5 rounded-full bg-accent" />
                    {p}
                  </li>
                ))}
              </ul>
              <div
                className="animate-rise mt-8 flex flex-wrap items-center justify-center gap-3"
                style={{ ["--delay" as string]: "230ms" }}
              >
                <BoutonPrincipal href={demo} grand>
                  Réserver une démo
                </BoutonPrincipal>
                <BoutonNuit href="/installation">L&apos;installation chez vous</BoutonNuit>
              </div>
              <p
                className="animate-rise mx-auto mt-4 max-w-2xl text-[13px] text-[var(--color-nuit-ink)]"
                style={{ ["--delay" as string]: "280ms" }}
              >
                {phraseInstallation}
              </p>
            </div>

            <div className="animate-rise relative mt-12" style={{ ["--delay" as string]: "320ms" }}>
              {ecransCotes[0] ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute left-0 top-12 hidden h-[15rem] w-[22rem] origin-top-right -rotate-[5deg] overflow-hidden rounded-2xl [mask-image:linear-gradient(to_bottom,#000_55%,transparent)] lg:block xl:w-[25rem]"
                >
                  {ecranDe(ecransCotes[0], "w-full")}
                </div>
              ) : null}
              {ecransCotes[1] ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute right-0 top-12 hidden h-[15rem] w-[22rem] origin-top-left rotate-[5deg] overflow-hidden rounded-2xl [mask-image:linear-gradient(to_bottom,#000_55%,transparent)] lg:block xl:w-[25rem]"
                >
                  {ecranDe(ecransCotes[1], "w-full")}
                </div>
              ) : null}
              <div className="relative z-10 mx-auto min-w-0 max-w-[40rem]">
                <Incline intensite={3}>{ecranDe(ecranCentre ?? "assistant", "w-full shadow-[var(--shadow-ecran-nuit)]")}</Incline>
              </div>
            </div>
          </div>
        </section>

        {/* ══ Ce que ça règle ═══════════════════════════════════════════════
            Trois agacements nommés, et ce qui change : on n'achète pas une
            fonction, on achète la fin d'un agacement (brief § 2). */}
        <section className="bg-surface" aria-labelledby="titre-probleme">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete id="titre-probleme" chapeau="Ce que ça règle" titre="Vous reconnaissez la situation ?" mesure="moyen" />
            </Reveal>
            <ul className="mt-12 grid gap-5 md:grid-cols-3">
              {vente.problemes.map((p, i) => (
                <li key={p.avant}>
                  <Reveal delai={i * 80} className="h-full">
                    <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-6">
                      <p className="text-[15px] leading-relaxed text-ink-muted">{p.avant}</p>
                      <p className="mt-5 flex flex-1 gap-3 border-t border-line pt-5 text-[15.5px] font-medium leading-snug text-ink">
                        <span
                          aria-hidden
                          className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[13px] text-white ${degradeDe(l.id)}`}
                        >
                          ✓
                        </span>
                        {p.apres}
                      </p>
                    </div>
                  </Reveal>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ══ Ce qu'il fait ═════════════════════════════════════════════════
            Les fonctions en tuiles égales, chacune avec son icône et une
            teinte du produit — jamais deux voisines pareilles. Le nombre est
            COMPTÉ, jamais écrit. */}
        <section id="fonctions" className="scroll-mt-16 bg-canvas" aria-labelledby="titre-fonctions">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete
                id="titre-fonctions"
                chapeau="Ce qu'il fait"
                titre={`${vente.fonctions.length} choses qu'il fait pour vous`}
                suite="dès le premier jour"
                mesure="moyen"
              />
            </Reveal>
            <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {vente.fonctions.map((f, i) => {
                const I = ICONES_FONCTIONS[f.icone];
                return (
                  <li key={f.titre}>
                    <Reveal delai={(i % 3) * 70} className="h-full">
                      <div className="group flex h-full gap-4 rounded-2xl border border-line bg-surface p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]">
                        <span
                          className={`grid size-11 shrink-0 place-items-center rounded-xl text-white transition-transform duration-300 group-hover:scale-[1.06] ${TEINTES[i % TEINTES.length]}`}
                        >
                          <I className="size-5" strokeWidth={2} />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-[15.5px] font-semibold leading-snug text-ink">{f.titre}</h3>
                          <p className="mt-1.5 text-[14px] leading-relaxed text-ink-muted">{f.texte}</p>
                        </div>
                      </div>
                    </Reveal>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* ══ Les fonctions phares, avec leur écran ════════════════════════
            En quinconce : le texte d'un côté, l'écran de l'autre, puis
            l'inverse. Alignés en HAUT (brief § 6.4 : `items-center` sur des
            colonnes inégales fabrique du vide). Au téléphone, le texte puis
            l'écran. */}
        <section className="bg-surface" aria-labelledby="titre-vitrines">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete id="titre-vitrines" chapeau="À l'écran" titre="Voyez par vous-même" mesure="moyen" />
            </Reveal>
            <div className="mt-14 space-y-20 sm:space-y-24">
              {vente.vitrines.map((v, i) => (
                <div
                  key={v.titre}
                  className="grid items-start gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14"
                >
                  <Reveal className={`min-w-0 lg:pt-6 ${i % 2 === 1 ? "lg:order-2" : ""}`}>
                    <span
                      className={`grid size-10 place-items-center rounded-xl text-[14px] font-semibold tabular-nums text-white ${TEINTES[(i + 2) % TEINTES.length]}`}
                    >
                      {i + 1}
                    </span>
                    <h3 className="mt-4 text-balance text-[clamp(1.4rem,2.2vw,1.8rem)] font-medium leading-tight tracking-[-0.02em] text-ink">
                      {v.titre}
                    </h3>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink-muted">{v.texte}</p>
                    <ul className="mt-5 space-y-2.5">
                      {v.points.map((p) => (
                        <li key={p} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink">
                          <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                          {p}
                        </li>
                      ))}
                    </ul>
                  </Reveal>
                  <Reveal delai={100} className={`min-w-0 ${i % 2 === 1 ? "lg:order-1" : ""}`}>
                    {v.capture ? (
                      <CaptureReelle capture={v.capture} />
                    ) : (
                      <div className={i % 2 === 1 ? "lg:-rotate-[0.8deg]" : "lg:rotate-[0.8deg]"}>
                        <Incline intensite={3}>{ecranDe(v.ecran, "w-full")}</Incline>
                      </div>
                    )}
                  </Reveal>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ══ Votre journée avec lui ════════════════════════════════════════
            Des moments reliés par un fil, comme la mise en route de
            l'accueil : un parcours type, dans l'ordre où il arrive. */}
        <section className="bg-[var(--color-papier)]" aria-labelledby="titre-journee">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete id="titre-journee" chapeau="Au quotidien" titre={`Une journée avec ${l.nom}`} mesure="moyen" />
            </Reveal>
            <div className="relative mt-14">
              <div
                aria-hidden
                className="absolute top-6 hidden h-px bg-line-strong lg:block"
                style={{
                  left: `${50 / vente.journee.length}%`,
                  right: `${50 / vente.journee.length}%`,
                }}
              />
              {/* Une rangée par moment sur un grand écran : le nombre de colonnes
                  suit le nombre de moments, par une variable CSS. */}
              <ol
                className="relative grid gap-10 sm:grid-cols-2 lg:grid-cols-[repeat(var(--colonnes),minmax(0,1fr))] lg:gap-0"
                style={{ ["--colonnes" as string]: vente.journee.length }}
              >
                {vente.journee.map((m, i) => (
                  <li key={m.titre} className="text-center lg:px-3">
                    <Reveal delai={i * 90}>
                      <span
                        className={`mx-auto grid size-12 place-items-center rounded-full text-[12px] font-semibold text-white ${TEINTES[i % TEINTES.length]}`}
                      >
                        {i + 1}
                      </span>
                      <p className="mt-4 text-[12.5px] font-semibold text-[var(--color-accent-strong)]">{m.moment}</p>
                      <h3 className="mt-1 text-[17px] font-semibold tracking-tight text-ink">{m.titre}</h3>
                      <p className="mx-auto mt-2 max-w-xs text-[14px] leading-relaxed text-ink-muted">{m.texte}</p>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* ══ Relié aux autres logiciels ════════════════════════════════════
            Ce qui passe de l'un à l'autre, sans passerelle : chaque phrase se
            pointe dans le code. Puis les autres, en petites tuiles. */}
        <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white" aria-labelledby="titre-liens">
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-35" />
          <div className="relative mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete
                nuit
                id="titre-liens"
                chapeau="Sur la même base"
                titre="Rien à recopier d'un logiciel à l'autre"
                texte="Les logiciels lisent et écrivent au même endroit. Ce qui est saisi ici est déjà connu là-bas."
                mesure="moyen"
              />
            </Reveal>
            <ul className="mt-12 grid gap-4 md:grid-cols-2">
              {lies.map(({ lien, logiciel }, i) => {
                const I = ICONES_LOGICIELS[logiciel.id] ?? FileText;
                return (
                  <li key={lien.vers + lien.texte}>
                    <Reveal delai={(i % 2) * 80} className="h-full">
                      <Link
                        href={`/logiciels/${logiciel.id}`}
                        className="group flex h-full items-start gap-4 rounded-2xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)]/70 p-5 transition-colors hover:border-white/25"
                      >
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className={`grid size-10 place-items-center rounded-xl text-white ${degradeDe(l.id)}`}>
                            <Icone className="size-[18px]" strokeWidth={2} />
                          </span>
                          <ArrowRight aria-hidden className="size-3.5 text-[var(--color-nuit-faint)]" />
                          <span className={`grid size-10 place-items-center rounded-xl text-white ${degradeDe(logiciel.id)}`}>
                            <I className="size-[18px]" strokeWidth={2} />
                          </span>
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[14.5px] font-semibold text-white">{logiciel.nom}</span>
                          <span className="mt-1 block text-[14px] leading-relaxed text-[var(--color-nuit-ink)]">
                            {lien.texte}
                          </span>
                        </span>
                      </Link>
                    </Reveal>
                  </li>
                );
              })}
            </ul>
            <Reveal>
              <p className="mt-10 text-center text-[14px] text-[var(--color-nuit-ink)]">
                <Link href="/logiciels" className="inline-flex items-center gap-1.5 font-medium text-white hover:underline">
                  {`Les ${LOGICIELS.length} logiciels de NØDE OS`}
                  <ArrowRight className="size-3.5" />
                </Link>
              </p>
            </Reveal>
          </div>
        </section>

        {/* ══ Ses écrans, avec leurs vrais noms — repliés ═══════════════════
            Relevés dans le registre : ce que le prospect lit ici est ce qu'il
            trouvera à l'écran. Repliés par pôle, pour que la page reste
            légère. */}
        {poles.length > 0 ? (
          <section className="bg-canvas" aria-labelledby="titre-ecrans">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
              <Reveal>
                <EnTete
                  id="titre-ecrans"
                  chapeau="Écran par écran"
                  titre={nbEcrans > 1 ? `Ses ${nbEcrans} écrans` : "Ses écrans"}
                  suite="avec les mots que vous lirez"
                  mesure="moyen"
                />
              </Reveal>
              <div className="mx-auto mt-10 grid max-w-3xl gap-3">
                {poles.map((pole, i) => (
                  <Reveal key={pole.titre} delai={(i % 2) * 70}>
                    <details className="question rounded-2xl border border-line bg-surface px-5" open={poles.length === 1}>
                      <summary className="flex items-center justify-between gap-4 py-4 text-[15px] font-semibold text-ink">
                        <span className="flex items-center gap-3">
                          <span className={`size-2.5 rounded-full ${TEINTES[i % TEINTES.length]}`} />
                          {pole.titre}
                          <span className="text-[13px] font-medium text-ink-faint">{pole.ecrans.length}</span>
                        </span>
                        <ChevronDown className="question-chevron size-4 shrink-0 text-ink-faint" />
                      </summary>
                      <dl className="question-corps space-y-3 pb-5">
                        {pole.ecrans.map((e) => (
                          <div key={e.nom}>
                            <dt className="text-[14px] font-medium text-ink">{e.nom}</dt>
                            <dd className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{e.texte}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ══ Pour quels métiers ═══════════════════════════════════════════ */}
        {secteurs.length > 0 ? (
          <section className="bg-[var(--color-papier)]" aria-labelledby="titre-metiers">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
              <Reveal>
                <EnTete id="titre-metiers" chapeau="Les métiers" titre="Qui s'en sert d'abord" mesure="moyen" />
              </Reveal>
              <div className="mt-10 flex flex-wrap justify-center gap-4">
                {secteurs.map((s, i) => (
                  <Reveal key={s.id} delai={(i % 3) * 60} className="w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.7rem)]">
                    <Link
                      href="/#metiers"
                      className="flex h-full flex-col rounded-2xl border border-line bg-surface p-5 text-center transition-colors hover:border-line-strong"
                    >
                      <p className="text-[15px] font-semibold text-ink">{s.titre}</p>
                      <p className="mt-1.5 flex-1 text-[14px] leading-relaxed text-ink-muted">{s.pour}</p>
                      <span className="mt-4 inline-flex items-center justify-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)]">
                        Ce que ce métier y trouve
                        <ArrowRight className="size-3.5" />
                      </span>
                    </Link>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ══ L'installation, les crédits, la formation ════════════════════
            Plus de forfait ni de prix (25/11/2026) : la première carte dit où
            le logiciel s'installe et comment on l'obtient, sans rien chiffrer. */}
        <section className="bg-surface" aria-labelledby="titre-offre">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete
                id="titre-offre"
                chapeau="L'installation"
                titre="Comment il arrive chez vous"
                suite="et ce qu'il consomme"
                mesure="moyen"
              />
            </Reveal>
            <div className="mt-10 grid gap-5 lg:grid-cols-3">
              <Reveal>
                <div className="flex h-full flex-col rounded-2xl border border-accent bg-[var(--color-papier)] p-6">
                  <p className="text-[12px] font-semibold text-ink-faint">Chez vous</p>
                  <p className="mt-2 text-[22px] font-semibold tracking-tight text-ink">Installé dans vos locaux</p>
                  <p className="mt-3 text-[14px] leading-relaxed text-ink-muted">
                    {`${l.nom} s'installe avec NØDE OS sur un serveur ou un ordinateur dédié, chez vous. Vos postes l'ouvrent depuis leur navigateur ; vos données restent dans vos locaux.`}
                  </p>
                  <p className="mt-4 flex-1 border-t border-line pt-4 text-[13px] leading-relaxed text-ink-muted">
                    Tout commence par une <span className="font-medium text-ink">démonstration gratuite</span>, sur vos
                    propres cas. Le prix s&apos;établit ensuite <span className="font-medium text-ink">sur devis</span>.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
                    <Link
                      href={demo}
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)]"
                    >
                      Réserver une démo
                      <ArrowRight className="size-3.5" />
                    </Link>
                    <Link
                      href="/installation"
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)]"
                    >
                      L&apos;installation chez vous
                      <ArrowRight className="size-3.5" />
                    </Link>
                  </div>
                </div>
              </Reveal>

              <Reveal delai={70}>
                <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-6">
                  <p className="text-[12px] font-semibold text-ink-faint">En crédits</p>
                  {couts.length > 0 ? (
                    <>
                      <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
                        Seule l&apos;intelligence artificielle en consomme. Saisir, facturer, pointer, planifier
                        n&apos;en coûte aucun.
                      </p>
                      <dl className="mt-4 flex-1 divide-y divide-line border-y border-line">
                        {couts.map((c) => (
                          <div key={c.usage} className="flex items-baseline justify-between gap-4 py-2.5">
                            <dt className="text-[13px] text-ink">{c.usage}</dt>
                            <dd className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">{c.cout}</dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  ) : (
                    <p className="mt-2 flex-1 text-[14px] leading-relaxed text-ink-muted">
                      Aucun. Pointer ne fait appel à aucune intelligence artificielle : la borne ne consomme pas un
                      crédit, quel que soit le nombre de salariés.
                    </p>
                  )}
                </div>
              </Reveal>

              <Reveal delai={140}>
                <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-6">
                  <p className="flex items-center gap-2 text-[12px] font-semibold text-ink-faint">
                    <BookOpen className="size-3.5 text-accent" />
                    La formation intégrée
                  </p>
                  {cours ? (
                    <>
                      <p className="mt-2 text-[17px] font-semibold leading-snug text-ink">{cours.title}</p>
                      <p className="mt-2 flex-1 text-[14px] leading-relaxed text-ink-muted">{cours.outcome}</p>
                      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-[12px] text-ink-muted">
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="size-3.5" />
                          {cours.chapters.length} chapitres
                        </span>
                        <span>{cours.duration}</span>
                        <span>{cours.level}</span>
                        <span>Examen final</span>
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 flex-1 text-[14px] leading-relaxed text-ink-muted">Dans le logiciel, avec les autres.</p>
                  )}
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ══ Questions, et ce qu'il ne fait pas ═══════════════════════════
            Les questions sont aussi publiées en `FAQPage`. Ce qu'il ne fait
            pas est dit, replié : une page qui ne dirait que le bon côté
            transmettrait la promesse (brief § 0). */}
        <section id="questions" className="scroll-mt-16 bg-canvas" aria-labelledby="titre-questions">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete id="titre-questions" chapeau="Questions" titre="Ce qu'on nous demande" mesure="moyen" />
            </Reveal>
            <div className="mx-auto mt-10 max-w-3xl divide-y divide-line border-y border-line">
              {vente.questions.map((q, i) => (
                <Reveal key={q.q} delai={Math.min(i, 6) * 40}>
                  <details className="question" open={i === 0}>
                    <summary className="flex items-start justify-between gap-4 py-4 text-[15px] font-semibold text-ink">
                      {q.q}
                      <ChevronDown className="question-chevron mt-0.5 size-4 shrink-0 text-ink-faint" />
                    </summary>
                    <div className="question-corps pb-5 pr-8 text-[14px] leading-relaxed text-ink-muted">{q.r}</div>
                  </details>
                </Reveal>
              ))}
              {vente.limites.length > 0 ? (
                <Reveal>
                  <details className="question">
                    <summary className="flex items-start justify-between gap-4 py-4 text-[15px] font-semibold text-ink">
                      <span className="inline-flex items-center gap-2">
                        <Info className="size-4 text-ink-faint" />
                        Bon à savoir : ce qu&apos;il ne fait pas
                      </span>
                      <ChevronDown className="question-chevron mt-0.5 size-4 shrink-0 text-ink-faint" />
                    </summary>
                    <ul className="question-corps space-y-2 pb-5 pr-8 text-[14px] leading-relaxed text-ink-muted">
                      {vente.limites.map((t) => (
                        <li key={t} className="flex gap-2.5">
                          <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-line-strong" />
                          {t}
                        </li>
                      ))}
                    </ul>
                  </details>
                </Reveal>
              ) : null}
            </div>
          </div>
        </section>

        {/* ══ Dernier appel ════════════════════════════════════════════════
            Deux portes : la démonstration, et la page de l'installation. */}
        <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white" aria-labelledby="titre-fin">
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-60" />
          <div className="relative mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <div className="mx-auto flex max-w-3xl flex-col items-center gap-8 text-center">
                <span className={`grid size-14 place-items-center rounded-2xl text-white ${degradeDe(l.id)}`}>
                  <Icone className="size-7" strokeWidth={1.9} />
                </span>
                <div>
                  <h2
                    id="titre-fin"
                    className="text-balance text-[clamp(2rem,3.8vw,2.9rem)] font-medium leading-[1.05] tracking-[-0.03em]"
                  >
                    {`Voyez ${l.nom} sur vos propres cas`}
                  </h2>
                  <p className="mx-auto mt-3 max-w-2xl text-[16px] text-[var(--color-nuit-ink)]">
                    {`La démonstration est gratuite. ${phraseInstallation}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <BoutonPrincipal href={demo} grand>
                    Réserver une démo
                  </BoutonPrincipal>
                  <BoutonNuit href="/installation">L&apos;installation chez vous</BoutonNuit>
                  {whatsapp ? (
                    <a
                      href={whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
                    >
                      <WhatsAppIcon className="size-5" />
                      WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Les cartes des logiciels voisins : on ne laisse jamais le lecteur en bout de page. */}
        <section className="bg-canvas" aria-label="Les autres logiciels">
          <div className="mx-auto max-w-6xl px-5 py-12 sm:px-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {voisins(autres, l.id).map((x) => (
                <CarteLogiciel key={x.id} logiciel={x} href={`/logiciels/${x.id}`} libelle="Sa page" />
              ))}
            </div>
          </div>
        </section>

        <PlanDuSite />
      </main>

      <PiedLegal />
    </div>
  );
}

/**
 * Les quatre logiciels qui SUIVENT celui-ci dans la liste, en boucle : chaque
 * page renvoie vers des voisins différents, au lieu que toutes renvoient vers
 * les quatre premiers.
 */
function voisins<T extends { id: string }>(autres: T[], id: string): T[] {
  const rang = LOGICIELS.findIndex((x) => x.id === id);
  const suite = [...autres.slice(rang), ...autres.slice(0, rang)];
  return suite.slice(0, 4);
}

