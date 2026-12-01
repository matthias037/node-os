import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CalendarRange,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Mails,
  Minus,
  Send,
  ShieldCheck,
  Timer,
  type LucideIcon,
} from "lucide-react";

import { identiteEditeur, localiteDe } from "@/config/legal";
import { urlPublique } from "@/lib/site-url";
import {
  A_VENIR,
  CONTROLES,
  EDITEUR_MOT,
  ETAPES,
  FACTURE_ELECTRONIQUE,
  IA_CAPACITES,
  IA_GARANTIES,
  INSTALLATION,
  LABEL_SOLUTION_COMPATIBLE,
  LIMITES,
  LOGICIELS,
  PILIERS,
  PREUVES,
  QUESTIONS,
  REVERSIBILITE,
  SECTEURS,
  TEMOIGNAGES,
  NOMS_COURTS,
  forfaitMinimal,
} from "@/config/vitrine";
import { Reveal } from "@/components/vitrine/reveal";
import { VideoDemo } from "@/components/vitrine/video-demo";
import { GradientWave } from "@/components/ui/gradient-wave";
import { Trace } from "@/components/vitrine/trace";
import { Entete } from "@/components/vitrine/entete-publique";
import { Secteurs } from "@/components/vitrine/secteurs";
import { Isolement } from "@/components/vitrine/illustrations";
import { SystemeInteractif } from "@/components/vitrine/systeme-interactif";
import {
  EcranFactureElectronique,
  EcranFacturesRecues,
} from "@/components/vitrine/ecrans";
import {
  ICONES_CONTROLES,
  ICONES_IA,
  ICONES_PREUVES,
  ICONES_REVERSIBILITE,
  VISUELS_PILIERS,
  iconeDe,
} from "@/components/vitrine/icones";
import {
  BoutonPrincipal,
  BoutonSecondaire,
  CarteLogiciel,
  EnTete,
  PlanDuSite,
  Titre,
} from "@/components/vitrine/gabarit";
import { PiedLegal } from "@/components/rgpd/pied-legal";
import { WhatsAppIcon } from "@/components/ia/connector-brand-icons";
import { lienWhatsApp } from "@/lib/whatsapp";

/**
 * Page publique — la gestion quotidienne, puis ce qui la distingue.
 *
 * ── L'ordre de la page (refonte du 12 septembre 2026) ─────────────────────
 *
 * Le pourquoi avant le quoi. « Onze logiciels, six métiers » est l'accroche de
 * toutes les suites de gestion : elle plaçait NØDE OS en face d'Odoo, Sellsy ou
 * Axonaut sur leurs propres mots. Ce qui le distingue vraiment — la gestion de
 * tous les jours (devis, factures, FEC, RH, pointage) et une IA qui lit CES
 * données-là — arrivait au tiers de la page. Désormais : la promesse avec un
 * vrai écran de devis visible sans défiler, les trois raisons, l'agacement, le
 * principe (une base) avec le bureau, la grille des logiciels (le détail vit
 * sur la page de chacun), le moteur, les métiers, la confiance — dont « et si
 * l'éditeur s'arrêtait ? » —, les limites, la mise en route, les prix avec ce
 * qu'ils remplacent, les questions.
 *
 * ── La mise en page (refonte du 16 octobre 2026) ────────────────────────────
 *
 * Symétrique : chaque section s'ouvre par un en-tête centré (`EnTete`), puis
 * se lit en tuiles de grilles égales ; le héros pose trois écrans en éventail.
 * Les raisons et les pièges sont au § 7 quater de `docs/brief-vitrine.md`.
 *
 * Les onze articles détaillés ont quitté l'accueil : ils existaient à
 * l'identique sur `/logiciels/<id>`, et faisaient à eux seuls près de la
 * moitié de la page sur un téléphone.
 *
 * ── Ce qui n'y figure pas, et pourquoi ──────────────────────────────────────
 *
 * Aucun module non livrable, aucun témoignage inventé, aucun chiffre de
 * performance qu'on ne saurait prouver. Les nombres affichés sont COMPTÉS dans
 * la configuration — logiciels, écrans, formations — et non écrits ici ; les
 * prix sont ceux de `config/plans`. Voir `docs/brief-vitrine.md`.
 *
 * ── Les extraits du logiciel ────────────────────────────────────────────────
 *
 * Reconstruits en HTML depuis les registres réels, pas photographiés : une
 * vraie capture contiendrait les données d'un client. Cf. `vitrine/ecrans`.
 *
 * ── Le mouvement ────────────────────────────────────────────────────────────
 *
 * L'état par défaut est l'état d'arrivée : sans script, tout se lit. Les
 * entrées du héros et du bureau sont des animations CSS qui se terminent
 * visibles ; le reste est révélé au défilement par `Reveal`, qui n'arme le
 * masquage qu'après avoir créé l'observateur. `prefers-reduced-motion`
 * neutralise tout.
 */

// « 2027 » en tête (20/10/2026) : demande de l'éditeur, la recherche
// « facture électronique 2027 » ayant bondi (Google Trends, +1 500 %). Google
// coupe le titre vers 60 signes : ce qui décide doit y tenir.
// « Node OS » sans Ø (20/10/2026) : personne ne tape « Ø ». L'homonyme Linux
// garde le mot seul ; ce qui se gagne est « Node OS » + logiciel de gestion.
const TITRE = "NØDE OS (Node OS) — Facture électronique 2027, devis, RH et planning, avec une IA qui lit vos dossiers";
/**
 * La description LONGUE : données structurées et partage social.
 *
 * Elle peut tout dire — un modèle de langue et un graphe schema.org la lisent
 * en entier.
 */
const DESCRIPTION =
  "Le logiciel de gestion de tous les jours pour les PME françaises : devis convertis en factures, facture électronique envoyée et reçue par une plateforme agréée, export FEC, congés et pointage, planning, messagerie — et dans chaque écran un assistant qui répond depuis vos propres données. Installé chez vous, sur votre matériel : démonstration gratuite, puis devis.";

/**
 * La description COURTE : la balise `description`, celle qui s'affiche.
 *
 * ⚠️  La longue faisait 362 caractères. Google en montre environ 160 : la
 *     moitié de la phrase — « hébergé en France, un prix par personne tout
 *     compris » — n'atteignait donc jamais personne, et la coupe tombait au
 *     milieu d'une énumération. Celle-ci tient dans ce qui s'affiche, et dit
 *     d'abord ce qui décide : ce que fait le logiciel, pour qui, et où sont les
 *     données. Un test tient la longueur.
 */
const DESCRIPTION_META =
  "Prêt pour la facture électronique 2027 : devis, factures, RH, planning et messagerie pour les PME, avec une IA qui lit vos dossiers. Installé chez vous.";

export const metadata: Metadata = {
  // `absolute` : le gabarit « %s — NØDE OS » du layout ajouterait la marque
  // une seconde fois à un titre qui la porte déjà en tête.
  title: { absolute: TITRE },
  description: DESCRIPTION_META,
  keywords: [
    "logiciel de gestion PME",
    "logiciel de facturation PME",
    "logiciel devis factures",
    "facturation électronique",
    "facture électronique obligatoire",
    "logiciel facture électronique PME",
    "export FEC",
    "logiciel de gestion avec IA",
    "CRM français",
    "ERP PME",
    "devis et factures",
    "logiciel RH",
    "planning Gantt",
    "messagerie professionnelle",
    "compte rendu de réunion IA",
    "étude de marché IA",
    "relance commerciale automatique",
    "automatisation",
    "pointage atelier",
    "logiciel industrie atelier",
    "logiciel bâtiment artisan",
    "logiciel négoce stock",
    "installé chez vous",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    url: "/",
    siteName: "NØDE OS",
    title: TITRE,
    description: DESCRIPTION_META,
  },
  twitter: { card: "summary_large_image", title: TITRE, description: DESCRIPTION_META },
  robots: { index: true, follow: true },
  // ── La preuve que ce site est à nous, pour Google (11/10/2026) ───────────
  //
  // La Search Console lit cette balise sur la page d'accueil pour reconnaître
  // le propriétaire de `https://node-os.fr/`. Deux choses en dépendent : la
  // lecture de ce que Google voit du site (et l'envoi du plan du site), et la
  // validation de l'application « Node OS » chez Google — tant qu'elle n'est
  // pas validée, relier un agenda affiche « Google n'a pas validé cette
  // application ».
  //
  // ⚠️  Ne JAMAIS la retirer : Google la relit régulièrement, et la propriété
  //     est perdue le jour où elle disparaît. Ce n'est pas un secret — elle
  //     est faite pour être publique — et elle ne vaut que pour le compte
  //     Google qui l'a demandée.
  verification: { google: "QUzlNLlTlw6n7HaRk9nXO0cXFV5HxPJ-FJo-C0nnAcc" },
};

export const dynamic = "force-dynamic";

// ── Ce qui est compté, jamais écrit ─────────────────────────────────────────
//
// Un nombre écrit à la main dérive au premier module ajouté. Ceux-ci sont lus
// dans la configuration : la page ne peut pas annoncer plus que ce qu'elle a.
const NB_LOGICIELS = LOGICIELS.length;

const NOMS = Object.fromEntries(LOGICIELS.map((l) => [l.id, l.nom]));

/**
 * Ce que fait le logiciel, en six pastilles sous le titre (16/10/2026) : les
 * six choses que la phrase du héros énumérait jusque-là, toutes livrées.
 */
const CE_QUE_FAIT_LE_LOGICIEL: Array<{ libelle: string; Icone: LucideIcon }> = [
  { libelle: "Devis convertis en factures", Icone: FileText },
  { libelle: "Facture électronique", Icone: Send },
  { libelle: "Export FEC", Icone: FileSpreadsheet },
  { libelle: "Congés et pointage", Icone: Timer },
  { libelle: "Planning", Icone: CalendarRange },
  { libelle: "Messagerie", Icone: Mails },
];




/** Le dégradé du héros : papier, blanc, rose de la marque très pâle, une touche d'ardoise. */
const COULEURS_HEROS = ["#fdf4f1", "#ffffff", "#ffd6dc", "#fbfaf8", "#dfe6f3", "#fff1f3"];

export default function AccueilPage() {
  const editeur = identiteEditeur();
  const base = urlPublique();
  const whatsapp = lienWhatsApp(editeur.telephone);

  // ── Données structurées ───────────────────────────────────────────────────
  //
  // Trois entités dans un seul graphe : qui édite, ce qui est vendu et à quel
  // prix, et les questions fréquentes. Les prix sont ceux de `config/plans`.
  // Pas de note ni d'avis : il n'y en a pas.
  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      // Le SITE lui-même, distinct de l'organisation qui l'édite et du
      // logiciel qu'il vend. Sans cette entité, un moteur doit deviner laquelle
      // des deux autres « est » node-os.fr — et il les confond.
      {
        "@type": "WebSite",
        "@id": `${base}/#site`,
        url: base,
        name: "NØDE OS",
        inLanguage: "fr-FR",
        publisher: { "@id": `${base}/#organisation` },
      },
      {
        "@type": "Organization",
        "@id": `${base}/#organisation`,
        name: editeur.enseigne || "NØDE",
        legalName: editeur.denomination || undefined,
        // ⚠️  Les autres façons de nous écrire, et il y a une raison précise :
        //     « NodeOS » est déjà une distribution Linux connue (page
        //     Wikipédia, node-os.com, paquets npm). Quelqu'un qui tape « NODE
        //     OS » ou « NodeOS » en pensant à nous cherche cette entité-ci ;
        //     `alternateName` est ce qui permet à un moteur de le savoir. Cela
        //     ne nous donne pas le mot — il est pris — mais cela évite qu'une
        //     graphie différente nous rende introuvables.
        alternateName: ["NØDE OS", "NODE OS", "NodeOS", "NØDE"],
        url: base,
        // Le site de l'éditeur, quand il est renseigné : c'est le seul lien
        // sortant vérifiable que nous possédons des deux côtés.
        sameAs: editeur.siteWeb ? [editeur.siteWeb] : undefined,
        areaServed: "FR",
        logo: `${base}/icon.svg`,
        email: editeur.email || undefined,
        telephone: editeur.telephone || undefined,
        // La VILLE seulement (20/10/2026) : la rue est l'adresse personnelle de
        // l'éditeur ; elle ne figure que dans les mentions légales, où la loi
        // l'exige. Ni ici, ni dans `/llms.txt`.
        address: localiteDe(editeur.adresse)
          ? { "@type": "PostalAddress", addressLocality: localiteDe(editeur.adresse), addressCountry: "FR" }
          : undefined,
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${base}/#logiciel`,
        name: "NØDE OS",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        inLanguage: "fr",
        url: base,
        description: DESCRIPTION,
        publisher: { "@id": `${base}/#organisation` },
        featureList: LOGICIELS.map((l) => l.nom),
        // Plus de prix publics (25/11/2026) : NØDE OS s'installe chez le client,
        // sur devis après une démonstration.
        offers: {
          "@type": "Offer",
          name: "Installation chez vous",
          description: "Installé sur votre serveur ou un ordinateur dédié, sur devis après une démonstration gratuite.",
          url: `${base}/demo`,
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${base}/#questions`,
        mainEntity: QUESTIONS.map((q) => ({
          "@type": "Question",
          name: q.q,
          acceptedAnswer: { "@type": "Answer", text: q.r },
        })),
      },
    ],
  };

  const menu = LOGICIELS.map((l) => ({
    id: l.id,
    nom: l.nom,
    accroche: l.accroche,
    forfait: forfaitMinimal(l.forfait).replace("Dès le ", "").replace("Dès ", ""),
  }));

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        // `<` est échappé pour qu'aucun texte ne puisse refermer la balise.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c"),
        }}
      />

      <Entete logiciels={menu} telephone={editeur.telephone || null} />

      <main className="relative">
        {/* Les filets pointillés de la colonne (modèle « Folio »), sur ordinateur. */}
        <div aria-hidden className="guides-page hidden lg:block" />
        {/* ══ Héros ══════════════════════════════════════════════════════
            Centré et symétrique (refonte du 16/10/2026, demande de Matthias :
            « quelque chose de plus visuel et symétrique »). La promesse au
            milieu, ce que fait le logiciel en six pastilles plutôt qu'en un
            paragraphe, puis trois vrais écrans en éventail — le devis au
            centre, toujours visible au premier écran d'un ordinateur. */}
        {/* ══ Héros ══════════════════════════════════════════════════════
            En CLAIR (20/10/2026, demande de Matthias : le site « fait trop
            IA »). Plus de trame animée, de halo ni de bande défilante : le
            titre, une phrase, les boutons, puis la démonstration filmée dans
            une fenêtre, comme un écran posé sur la page. */}
        <section className="relative overflow-hidden border-b border-line bg-canvas">
          {/* La carte du héros (21/10/2026, modèle Hirael « USD Halo ») : un dégradé
              ondulant en WebGL, clair et sobre (la photo retirée à sa demande), le
              titre en sombre. */}
          <div className="mx-auto max-w-7xl px-3 pt-3 sm:px-5">
            <div className="relative isolate z-[31] overflow-hidden rounded-[28px] border border-line bg-[#fdf4f1] shadow-[0_30px_80px_-50px_rgba(16,24,40,0.35)]">
              <GradientWave colors={COULEURS_HEROS} className="-z-10" />
              <div className="px-6 pb-14 pt-20 sm:px-12 sm:pb-16 sm:pt-28 lg:px-16 lg:pb-20 lg:pt-36">
                <div className="max-w-3xl">
                  <h1
                    className="titre-romain animate-rise text-balance text-[clamp(2.6rem,5.6vw,4.6rem)] leading-[1.04] text-ink"
                    style={{ ["--delay" as string]: "0ms" }}
                  >
                    Vos devis, vos factures, vos équipes.
                    <span className="block text-accent">Et une IA qui fait le lien.</span>
                  </h1>

                  <p
                    className="animate-rise mt-6 max-w-2xl text-ink-muted text-[17px] leading-relaxed"
                    style={{ ["--delay" as string]: "150ms" }}
                  >
                    Toute la gestion de votre entreprise dans un seul logiciel, installé chez vous :
                    vos données restent sur votre matériel, et nous venons le mettre en place avec
                    vous.
                  </p>

                  {/* Ce que fait le logiciel, en pastilles plutôt qu'en paragraphe. */}
                  <ul className="animate-rise mt-6 flex max-w-2xl flex-wrap gap-2" style={{ ["--delay" as string]: "190ms" }}>
                    {CE_QUE_FAIT_LE_LOGICIEL.map(({ libelle, Icone }) => (
                      <li key={libelle} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/75 px-3.5 py-1.5 text-[13px] text-ink backdrop-blur-sm">
                        <Icone className="size-3.5 opacity-75" />
                        {libelle}
                      </li>
                    ))}
                  </ul>

                  <div className="animate-rise mt-9 flex flex-wrap items-center gap-3" style={{ ["--delay" as string]: "230ms" }}>
                    <BoutonPrincipal href="/demo?depuis=accueil" grand>
                      Réserver une démo
                    </BoutonPrincipal>
                    <BoutonSecondaire href="/installation">
                      L&apos;installation chez vous
                    </BoutonSecondaire>
                  </div>

                  <p className="animate-rise mt-5 text-[13px] text-ink-muted" style={{ ["--delay" as string]: "280ms" }}>
                    Installé chez vous, sur votre matériel. Démonstration gratuite, puis devis.
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="relative mx-auto max-w-6xl px-5 pb-16 sm:px-6 lg:pb-20">
            {/* ── Le film de lancement (21/10/2026) ───────────────────────────
                33 s, méthode cinetic ; muet au départ, le son au choix. */}
            <div className="animate-rise relative mt-16" style={{ ["--delay" as string]: "320ms" }}>
              <VideoDemo className="relative mx-auto max-w-5xl" />
            </div>
          </div>
        </section>

        {/* ══ Pourquoi NØDE OS ═════════════════════════════════════════════
            Les trois raisons, en clair et tout de suite. Sans elles, la page
            ressemblait à celle d'une suite « tout-en-un » de plus — le
            positionnement mot pour mot de trois concurrents. Trois tuiles
            égales, chacune à la couleur d'un logiciel qui la porte. */}
        <section id="pourquoi" className="scroll-mt-16 border-b border-line bg-surface" aria-labelledby="titre-pourquoi">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete id="titre-pourquoi" chapeau="Pourquoi NØDE OS" titre="Ce qui le distingue, en trois points" mesure="moyen" />
            </Reveal>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {PILIERS.map((p, i) => {
                const visuel = VISUELS_PILIERS[p.ancre];
                const Icone = visuel?.Icone ?? FileText;
                return (
                  <Reveal key={p.titre} delai={i * 90} className="h-full">
                    <a
                      href={p.ancre}
                      className="fond-points group flex h-full flex-col items-start rounded-2xl border border-line bg-surface p-7 text-left transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-carte-hover)]"
                    >
                      <span
                        className="grid size-12 place-items-center rounded-xl border border-line bg-surface-2 text-ink transition-transform duration-300 group-hover:scale-[1.04]"
                      >
                        <Icone className="size-6" strokeWidth={2} />
                      </span>
                      <span className="mt-5 text-[12px] font-semibold tabular-nums text-ink-faint">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <h3 className="mt-1 text-balance text-[19px] font-medium leading-snug text-ink">{p.titre}</h3>
                      <p className="mt-2.5 flex-1 text-[14.5px] leading-relaxed text-ink-muted">{p.texte}</p>
                      <span className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)]">
                        Voir sur la page
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </a>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* ══ La facture électronique ════════════════════════════════════
            La seule OBLIGATION datée de la page : un dirigeant qui arrive avec
            « il faut que je m'y mette » la trouve ici, sous les trois raisons,
            sans ouvrir la fiche d'un logiciel. Tout le contenu vient de
            `FACTURE_ELECTRONIQUE` ; les libellés des extraits, de `etats.ts`.
            Dans l'ordre : les deux dates, le repère de l'État, les deux écrans
            côte à côte, les quatre garanties en tuiles. */}
        <section
          id="facture-electronique"
          className="scroll-mt-16 border-b border-line bg-canvas"
          aria-labelledby="titre-facture-electronique"
        >
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-facture-electronique"
                chapeau="Facture électronique"
                mesure="moyen"
                titre="L'obligation est là."
                suite="Elle se règle depuis vos factures."
              />
            </Reveal>

            <Reveal delai={80}>
              <dl className="mx-auto mt-10 grid max-w-4xl gap-4 sm:grid-cols-2">
                {FACTURE_ELECTRONIQUE.echeances.map((e) => (
                  <div key={e.date} className="tuile-vivante rounded-2xl border border-line bg-surface p-6 text-center">
                    <dt className="flex flex-col items-center gap-3 text-[17px] font-semibold text-ink">
                      <span className="grid size-11 place-items-center rounded-xl border border-line bg-surface-2 text-ink">
                        <CalendarClock className="size-5" />
                      </span>
                      {e.date}
                    </dt>
                    <dd className="mt-1.5 text-[14.5px] leading-relaxed text-ink-muted">{e.texte}</dd>
                  </div>
                ))}
              </dl>
            </Reveal>

            {/* Le logotype de la DGFiP — règles dans `config/vitrine.ts`.
                ⚠️  Le fichier est celui de l'État : ni arrondi, ni ombre, ni
                    filtre sur l'IMAGE. La carte qui le porte est BLANCHE, sans
                    jeton de thème : elle prolonge le cartouche blanc du fichier
                    (le logotype ne vit que sur fond blanc) et tranche sur le
                    fond gris de la section — c'est elle qui le rend visible,
                    pas un effet. Sa bordure tombe hors de la zone de
                    protection, déjà comprise dans le fichier.
                ⚠️  340 px et pas davantage : le fichier fait 753 px de large, et
                    un écran à double densité en demande le double de la largeur
                    affichée. Au-delà, le logotype de l'État s'afficherait flou.
                    Sous 189 px, son bandeau passerait sous le minimum de la charte.
                La phrase qui nomme la plateforme vit DANS la carte : le logotype
                n'est légitime que par ce raccordement, et les deux se lisent
                ensemble. */}
            <Reveal delai={140}>
              <figure className="mx-auto mt-6 max-w-xl rounded-2xl border border-line bg-white p-4 text-center sm:p-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={LABEL_SOLUTION_COMPATIBLE.fichier}
                  alt={LABEL_SOLUTION_COMPATIBLE.alternative}
                  width={LABEL_SOLUTION_COMPATIBLE.largeur}
                  height={LABEL_SOLUTION_COMPATIBLE.hauteur}
                  decoding="async"
                  className="mx-auto block h-auto max-w-full"
                  style={{ width: LABEL_SOLUTION_COMPATIBLE.largeurAffichee }}
                />
                <figcaption className="mt-3 border-t border-line pt-4">
                  <span className="block text-[16.5px] font-medium leading-snug text-ink">
                    NØDE OS, {LABEL_SOLUTION_COMPATIBLE.mention}
                  </span>
                  <span className="mt-2 block text-[14.5px] leading-relaxed text-ink-muted">
                    Relié à{" "}
                    <span className="text-ink">{FACTURE_ELECTRONIQUE.plateforme.nom}</span>,{" "}
                    {FACTURE_ELECTRONIQUE.plateforme.qualite} : vos factures partent et arrivent
                    par elle, depuis les écrans où vous travaillez déjà.
                  </span>
                  <span className="mt-2 block text-[13px] leading-relaxed text-ink-muted">
                    Un repère de la Direction générale des Finances publiques, qui vaut ici{" "}
                    {LABEL_SOLUTION_COMPATIBLE.portee}.{" "}
                    <a
                      href={LABEL_SOLUTION_COMPATIBLE.charte}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 hover:text-ink"
                    >
                      Lire sa charte
                    </a>
                  </span>
                </figcaption>
              </figure>
            </Reveal>

            {/* Les deux écrans en miroir. Un seul au téléphone : la page y est
                déjà longue (brief § 7 bis). */}
            <Reveal delai={120}>
              <div className="mt-14 grid items-start gap-6 lg:grid-cols-2 lg:gap-10">
                <div className="min-w-0 lg:-rotate-[1deg]">
                  <EcranFactureElectronique />
                </div>
                <div className="hidden min-w-0 sm:block lg:rotate-[1deg]">
                  <EcranFacturesRecues />
                </div>
              </div>
            </Reveal>

            <Reveal delai={120}>
              <div className="mx-auto mt-12 flex max-w-3xl flex-col items-center gap-6 text-center">
                <p className="text-[14.5px] leading-relaxed text-ink-muted">
                  <span className="text-ink">
                    Raccordée à l&apos;installation.
                  </span>{" "}
                  NØDE OS n&apos;est pas une plateforme agréée — il est relié à l&apos;une d&apos;elles, et
                  votre entreprise y ouvre son propre compte en reliant son espace.{" "}
                  <Link href="/sous-traitants" className="underline underline-offset-2 hover:text-ink">
                    Qui reçoit quoi
                  </Link>
                  .
                </p>
                <Link
                  href="/facture-electronique"
                  className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-accent-strong)] underline-offset-4 hover:underline"
                >
                  Tout sur la facture électronique 2026-2027
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Le système ═════════════════════════════════════════════════ */}
        <section
          id="systeme"
          className="relative scroll-mt-16 border-y border-line bg-[var(--color-papier)]"
          aria-labelledby="titre-systeme"
        >
          {/* Refaite le 23/10/2026 : un schéma interactif (« un vrai schéma
              interactif », demande de Matthias) remplace le chemin du devis en
              pastilles, les douze tuiles du bureau et les deux écrans inclinés.
              Les deux écrans y reviennent, à plat, avec leur parcours. */}
          <div className="relative mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-systeme"
                chapeau="Le système"
                titre={`${NB_LOGICIELS} logiciels, une base,`}
                suite="aucune passerelle à entretenir"
                texte="Un client créé au CRM est déjà connu de la facturation."
              />
            </Reveal>
            <Reveal delai={100}>
              <div className="mt-12">
                <SystemeInteractif
                  noms={Object.fromEntries(LOGICIELS.map((l) => [l.id, NOMS_COURTS[l.id] ?? l.nom]))}
                />
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Les logiciels ══════════════════════════════════════════════ */}
        <section id="logiciels" className="scroll-mt-16 bg-canvas" aria-labelledby="titre-logiciels">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-logiciels"
                chapeau="Les logiciels"
                titre="Un logiciel par besoin"
                texte="Chacun a sa page, avec un vrai écran."
              />
            </Reveal>

            {/* ── La grille : une tuile par logiciel, vers sa page ───────────
                En rangées CENTRÉES (`flex-wrap` + `justify-center`) : onze
                cartes font quatre, quatre, trois — la dernière rangée se pose
                au milieu au lieu de laisser un trou à droite. */}
            <ul className="mt-12 flex flex-wrap justify-center gap-4">
              {LOGICIELS.map((l, i) => (
                <li
                  key={l.id}
                  className="w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.667rem)] xl:w-[calc(25%-0.75rem)]"
                >
                  <Reveal delai={Math.min(i, 7) * 45} className="h-full">
                    <CarteLogiciel logiciel={l} href={`/logiciels/${l.id}`} />
                  </Reveal>
                </li>
              ))}
            </ul>

            {/* Honnête plutôt que flatteur — et absent quand il n'y a rien à annoncer. */}
            {A_VENIR.length > 0 ? (
              <Reveal>
                <div className="mx-auto mt-10 max-w-4xl rounded-2xl border border-dashed border-line-strong bg-surface p-6 text-center">
                  <h3 className="text-[15px] font-semibold text-ink-muted">En préparation</h3>
                  <ul className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-2">
                    {A_VENIR.map((a) => (
                      <li key={a} className="flex items-center gap-2 text-[13px] text-ink-muted">
                        <Minus className="size-3.5 shrink-0" />
                        {a}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-[13px] leading-relaxed text-ink-muted">
                    Ni vendus, ni facturés, ni datés : nous préférons livrer avant de promettre.
                  </p>
                </div>
              </Reveal>
            ) : null}
          </div>
        </section>

        {/* ══ Le moteur : l'intelligence artificielle ════════════════════ */}
        <section
          id="ia"
          className="relative scroll-mt-16 border-y border-line bg-[var(--color-papier)]"
          aria-labelledby="titre-ia"
        >

          <div className="relative mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-ia"
                chapeau="Le moteur"
                titre="Une intelligence artificielle"
                suite="qui connaît vos dossiers"
                texte="Dans chaque logiciel, un assistant qui répond depuis vos factures, vos congés et vos messages."
              />
            </Reveal>

            <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {IA_CAPACITES.map((c, i) => {
                const Icone = iconeDe(c.titre, ICONES_IA);
                return (
                  <Reveal key={c.titre} delai={(i % 4) * 60} className="h-full">
                    <div className="tuile-vivante flex h-full flex-col rounded-2xl border border-line bg-surface p-5">
                      <span className="grid size-10 place-items-center rounded-xl border border-line bg-surface-2 text-ink">
                        <Icone className="size-[18px]" />
                      </span>
                      <h3 className="mt-4 text-[15.5px] font-medium leading-snug text-ink">{c.titre}</h3>
                    </div>
                  </Reveal>
                );
              })}
            </div>

            <Reveal delai={80}>
              <div className="mt-14 rounded-2xl border border-line bg-surface p-7 sm:p-9">
                <h3 className="text-center text-[19px] font-medium text-ink">Ce qu&apos;elle ne fera jamais</h3>
                <div className="mt-8 grid gap-x-8 gap-y-7 md:grid-cols-2 lg:grid-cols-3">
                  {IA_GARANTIES.map((g) => (
                    <div key={g.titre} className="flex gap-3">
                      <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-ink-faint" />
                      <p className="text-[15px] font-medium text-ink">{g.titre}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-8 text-center">
                  <Link
                    href="/confiance"
                    className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink underline-offset-4 hover:underline"
                  >
                    Le détail de chaque garantie
                    <ArrowRight className="size-4" />
                  </Link>
                </p>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Les métiers ════════════════════════════════════════════════ */}
        <section id="metiers" className="scroll-mt-16 bg-[var(--color-papier)]" aria-labelledby="titre-metiers">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-metiers"
                chapeau="Les métiers"
                titre="Le même système, dans chaque métier"
                texte="Les écrans sont les mêmes ; ce qui change, c'est ceux que vous ouvrez en premier."
              />
            </Reveal>
            <Reveal delai={80} className="mt-12">
              <Secteurs secteurs={SECTEURS} noms={NOMS} />
            </Reveal>
          </div>
        </section>

        {/* ══ Les preuves, et le contrôle ════════════════════════════════ */}
        <section
          id="preuves"
          className="relative scroll-mt-16 border-y border-line bg-[var(--color-papier)]"
          aria-labelledby="titre-preuves"
        >
          <div className="relative mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-preuves"
                chapeau="La confiance"
                titre="Ce que vous pouvez vérifier"
                texte="Des faits contrôlables, avec le lien vers la page qui les documente."
                enfants={
                  <Link
                    href="/confiance"
                    className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-medium text-ink underline-offset-4 hover:underline"
                  >
                    Tout ce que nous respectons : connecteurs, RGPD, règlement européen sur l&apos;IA
                    <ArrowRight className="size-4 shrink-0" />
                  </Link>
                }
              />
            </Reveal>
            {/* Deux par rangée, icône à gauche : à quatre de front, « Conforme
                à l'administration » (395 caractères) faisait deux fois la
                hauteur des trois autres et creusait trois trous. */}
            <div className="mx-auto mt-14 grid max-w-5xl gap-5 md:grid-cols-2">
              {PREUVES.map((p, i) => {
                const Icone = iconeDe(p.titre, ICONES_PREUVES);
                return (
                  <Reveal key={p.titre} delai={i * 80} className="h-full">
                    <div className="tuile-vivante flex h-full gap-4 rounded-2xl border border-line bg-surface p-6">
                      <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink">
                        <Icone className="size-5" />
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <h3 className="text-[17px] font-semibold text-ink">{p.titre}</h3>
                        {p.lien ? (
                          <Link
                            href={p.lien.href}
                            className="mt-3 inline-flex items-center gap-1.5 self-start text-[13px] font-medium text-[var(--color-accent-strong)] underline-offset-4 hover:underline"
                          >
                            {p.lien.libelle}
                            <ArrowRight className="size-3.5" />
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </Reveal>
                );
              })}
            </div>

            {/* ── Et si l'éditeur s'arrêtait ? ────────────────────────────
                La page dit elle-même qu'une seule personne édite le logiciel ;
                la question suit. On y répond par des faits vérifiés sur le
                serveur le 12/09/2026 — voir `REVERSIBILITE`. */}
            <Reveal>
              <div className="mt-14 rounded-2xl border border-line bg-surface p-7 sm:p-9">
                <div className="mx-auto max-w-2xl text-center">
                  <h3 className="text-[19px] font-medium text-ink">Et si l&apos;éditeur s&apos;arrêtait ?</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
                    Le logiciel est édité par une seule personne, et cette page le dit. Voici ce
                    qui vous protège — vérifié, pas promis.
                  </p>
                </div>
                <div className="mt-8 grid gap-x-10 gap-y-7 md:grid-cols-2">
                  {REVERSIBILITE.map((r) => {
                    const Icone = iconeDe(r.titre, ICONES_REVERSIBILITE);
                    return (
                      <div key={r.titre} className="flex gap-3.5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-canvas text-ink-faint">
                          <Icone className="size-4" />
                        </span>
                        <div>
                          <p className="text-[15px] font-medium text-ink">{r.titre}</p>
                          {r.lien ? (
                            <Link
                              href={r.lien.href}
                              className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)] underline-offset-4 hover:underline"
                            >
                              {r.lien.libelle}
                              <ArrowRight className="size-3.5" />
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Reveal>

            <div className="mt-20 border-t border-line pt-16">
              <Reveal>
                <div className="mx-auto max-w-3xl text-center">
                  <h3 className="titre-romain text-balance text-[clamp(1.75rem,2.8vw,2.3rem)] leading-tight text-ink">
                    Vous décidez qui voit quoi, écran par écran
                  </h3>
                  <p className="mx-auto mt-4 max-w-2xl text-[15px] leading-relaxed text-ink-muted">
                    Pas trois rôles génériques : le dirigeant coche les écrans de chaque personne.
                  </p>
                </div>
              </Reveal>
              <dl className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {CONTROLES.map((c, i) => {
                  const Icone = iconeDe(c.titre, ICONES_CONTROLES);
                  return (
                    <Reveal key={c.titre} delai={i * 60} className="h-full">
                      <div className="tuile-vivante h-full rounded-2xl border border-line bg-surface p-5">
                        <dt className="flex items-center gap-2.5 text-[15px] font-medium text-ink">
                          <Icone className="size-4 shrink-0 text-ink-faint" />
                          {c.titre}
                        </dt>
                      </div>
                    </Reveal>
                  );
                })}
              </dl>
              <Reveal delai={100}>
                <div className="mx-auto mt-14 max-w-xl text-center">
                  <Isolement className="text-ink" />
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* ══ Ce que nous ne savons pas encore faire ═════════════════════
            Les limites REPLIÉES, en une colonne : chaque titre se lit d'un
            coup d'œil, le détail est à un geste. Déployées, elles pesaient
            un écran entier — « Les intégrations » à elle seule fait 1 600
            caractères. Une colonne, pas deux : un volet ouvert à côté d'un
            volet fermé creusait un trou. */}
        <section className="bg-surface" aria-labelledby="titre-franchise">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <EnTete
                id="titre-franchise"
                chapeau="Franchise"
                mesure="moyen"
                titre="Ce que nous ne savons pas encore faire"
                texte="Vérifiez avant de payer que ce qui manque ne vous manquera pas."
              />
            </Reveal>

            <Reveal delai={80}>
              <div className="mx-auto mt-10 max-w-3xl divide-y divide-line border-y border-line">
                {LIMITES.map((l) => (
                  <details key={l.titre} className="question">
                    <summary className="flex items-start justify-between gap-4 py-4 text-[15px] font-medium text-ink">
                      {l.titre}
                      <ChevronDown className="question-chevron mt-0.5 size-4 shrink-0 text-ink-faint" />
                    </summary>
                    <div className="question-corps pb-5 pr-8 text-[14px] leading-relaxed text-ink-muted">{l.texte}</div>
                  </details>
                ))}
              </div>
            </Reveal>

            <Reveal delai={120}>
              <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-line bg-canvas p-6 text-center">
                <p className="text-[11px] font-semibold text-ink-faint">L&apos;éditeur</p>
                <p className="mt-2 text-[17px] font-medium text-ink">
                  {editeur.responsable || "L'éditeur"}
                  {editeur.adresse ? (
                    <span className="text-ink-muted">
                      {" — "}
                      {editeur.adresse.split(",").slice(-2, -1).join("").trim()}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-[13px] text-ink-muted">
                  {editeur.formeJuridique}
                  {editeur.siret ? ` · SIRET ${editeur.siret}` : ""}
                </p>
                {EDITEUR_MOT ? (
                  <p className="mt-4 border-t border-line pt-4 text-[15px] leading-relaxed text-ink">{EDITEUR_MOT}</p>
                ) : null}
                <div className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 border-t border-line pt-4 text-[13px]">
                  {editeur.email ? (
                    <a
                      href={`mailto:${editeur.email}`}
                      className="font-medium text-[var(--color-accent-strong)] underline-offset-4 hover:underline"
                    >
                      {editeur.email}
                    </a>
                  ) : null}
                  {whatsapp ? (
                    <a
                      href={whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-ink-muted hover:text-ink"
                    >
                      <WhatsAppIcon className="size-4" />
                      {editeur.telephone} sur WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Mise en route ══════════════════════════════════════════════
            Quatre étapes reliées par un fil : numérotées parce que l'ordre
            compte — on ne peut pas inviter avant d'avoir un espace. */}
        <section className="bg-canvas" aria-labelledby="titre-etapes">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
            <Reveal>
              <EnTete id="titre-etapes" chapeau="Mise en route" titre="De la démonstration à la prise en main" />
            </Reveal>
            <div className="relative mt-14">
              {/* Le fil, d'un centre de cercle à l'autre (colonnes égales). */}
              <Trace className="absolute left-[12.5%] right-[12.5%] top-6 hidden h-px bg-line-strong lg:block" />
              <ol className="relative grid gap-10 md:grid-cols-2 lg:grid-cols-4 lg:gap-0">
                {ETAPES.map((e, i) => (
                  <li key={e.titre} className="text-center lg:px-4">
                    <Reveal delai={i * 90}>
                      <span className="mx-auto grid size-12 place-items-center rounded-full border-2 border-accent bg-canvas text-[15px] font-semibold tabular-nums text-[var(--color-accent-strong)]">
                        {i + 1}
                      </span>
                      <h3 className="mt-5 text-xl font-semibold tracking-tight text-ink">{e.titre}</h3>
                      <p className="mx-auto mt-2.5 max-w-xs text-[15px] leading-relaxed text-ink-muted">{e.texte}</p>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* ══ L'installation chez le client ══════════════════════════════
            Remplace les tarifs (25/11/2026) : plus d'abonnement en ligne, plus
            de prix publics. Ce qui est compris, et le chemin vers le devis. */}
        <section id="installation" className="scroll-mt-16 bg-surface" aria-labelledby="titre-installation">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-installation"
                chapeau="L'offre"
                titre="Installé chez vous,"
                suite="sur devis"
                texte="NØDE OS ne se vend plus en abonnement en ligne. Nous l'installons sur votre matériel, après une démonstration gratuite. Le devis dépend des logiciels retenus et du nombre de postes."
              />
            </Reveal>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {INSTALLATION.compris.map((c, i) => (
                <Reveal key={c.titre} delai={i * 90} className="h-full">
                  <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-7">
                    <span className="text-[12px] font-semibold tabular-nums text-ink-faint">{String(i + 1).padStart(2, "0")}</span>
                    <h3 className="mt-1 text-[19px] font-medium leading-snug text-ink">{c.titre}</h3>
                    <p className="mt-2.5 text-[14.5px] leading-relaxed text-ink-muted">{c.texte}</p>
                  </div>
                </Reveal>
              ))}
            </div>
            <Reveal>
              <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
                <BoutonPrincipal href="/demo?depuis=installation" grand>
                  Réserver une démo
                </BoutonPrincipal>
                <BoutonSecondaire href="/installation">Comment se passe l&apos;installation</BoutonSecondaire>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ Témoignages : SEULEMENT s'il y en a de vrais ═══════════════ */}
        {TEMOIGNAGES.length > 0 ? (
          <section className="bg-canvas" aria-labelledby="titre-temoignages">
            <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
              <Reveal>
                <Titre id="titre-temoignages" className="text-center">Ils l&apos;utilisent</Titre>
              </Reveal>
              <div className="mt-12 grid gap-5 md:grid-cols-3">
                {TEMOIGNAGES.map((t, i) => (
                  <Reveal key={t.auteur} delai={i * 80}>
                    <figure className="h-full rounded-2xl border border-line bg-surface p-6">
                      <blockquote className="text-[15px] leading-relaxed text-ink">« {t.citation} »</blockquote>
                      <figcaption className="mt-4 border-t border-line pt-4 text-[13px]">
                        <span className="font-semibold text-ink">{t.auteur}</span>
                        <span className="block text-ink-faint">
                          {t.role}, {t.entreprise}
                        </span>
                      </figcaption>
                    </figure>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* ══ Questions══════════════════════════════════════════════════ */}
        <section id="questions" className="scroll-mt-16 bg-canvas" aria-labelledby="titre-questions">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <EnTete
                id="titre-questions"
                chapeau="Questions"
                titre="Questions fréquentes"
                texte="Une question qui n'y figure pas ? Écrivez-nous, on répond."
                enfants={
                  editeur.email ? (
                    <a
                      href={`mailto:${editeur.email}`}
                      className="mt-3 inline-flex text-[14px] font-medium text-[var(--color-accent-strong)] underline-offset-4 hover:underline"
                    >
                      {editeur.email}
                    </a>
                  ) : null
                }
              />
            </Reveal>
            <div className="mx-auto mt-12 max-w-3xl divide-y divide-line border-y border-line">
              {QUESTIONS.map((q, i) => (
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
            </div>
          </div>
        </section>

        {/* ══ Dernier appel ══════════════════════════════════════════════ */}
        <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white" aria-labelledby="titre-fin">
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-60" />
          <div className="relative mx-auto max-w-6xl px-5 py-20 sm:px-6 sm:py-24">
            <Reveal>
              <div className="mx-auto flex max-w-3xl flex-col items-center gap-8 text-center">
                <div>
                  <h2
                    id="titre-fin"
                    className="text-balance text-[clamp(2rem,3.8vw,2.9rem)] font-medium leading-[1.05] tracking-[-0.03em]"
                  >
                    Voyez-le sur vos propres cas
                  </h2>
                  <p className="mx-auto mt-3 max-w-2xl text-[16px] text-[var(--color-nuit-ink)]">
                    Une démonstration gratuite, à distance ou dans vos locaux. Si NØDE OS vous convient, nous l&apos;installons chez vous.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <BoutonPrincipal href="/demo?depuis=fin-de-page" grand>
                    Réserver une démo
                  </BoutonPrincipal>
                  <Link
                    href="/installation"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
                  >
                    L&apos;installation chez vous
                  </Link>
                  {whatsapp ? (
                    <a
                      href={whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
                    >
                      <WhatsAppIcon className="size-5" />
                      Écrire sur WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        <PlanDuSite />
      </main>

      <PiedLegal />
    </div>
  );
}
