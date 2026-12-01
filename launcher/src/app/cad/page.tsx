import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { Check, Minus } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { PLANS } from "@/config/plans";
import { LOGICIELS } from "@/config/vitrine";
import { ETAPES, FAIT, NE_FAIT_PAS_ENCORE, NODE_CAD, QUESTIONS, urlInstallateur } from "@/config/node-cad";
import { tailleLisible } from "@/config/bureau";
import { COOKIE_NODE_CAD, adresseDuTemoin, comptesOuverts } from "@/lib/node-cad/compte";
import { urlPublique } from "@/lib/site-url";
import { Entete } from "@/components/vitrine/entete-publique";
import { BoutonPrincipal, Chapeau, PlanDuSite, Titre } from "@/components/vitrine/gabarit";
import { Telechargement, type CarteTelechargement } from "@/components/vitrine/telechargement";
import { AccesNodeCad } from "@/components/vitrine/acces-node-cad";
import { MarqueNodeCad } from "@/components/vitrine/marque-node-cad";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * /cad — NØDE CAD, le logiciel de CAO 3D gratuit et open source.
 *
 * ── Ce que la page s'interdit ───────────────────────────────────────────────
 *
 * Aucune fonction que le logiciel n'a pas : ce qui est en préparation est dit
 * comme tel (`config/node-cad.ts`). Pas de superlatif, pas de comparaison qui
 * ne se vérifie pas.
 *
 * ── Ce qu'elle coûte au serveur ─────────────────────────────────────────────
 *
 * Presque rien, et c'est voulu (« ne pas surcharger node-os.fr ») : une page
 * rendue par le launcher, sans base de données à l'affichage. L'application web
 * (`/cad/app/`) et les installateurs (`/cad/telechargements/`) sont servis par
 * Caddy depuis le disque. Le compte ne coûte qu'une ligne en base.
 */

const TITRE = "NØDE CAD (Node CAD) — logiciel de CAO 3D gratuit et open source";
const DESCRIPTION =
  "NØDE CAD : CAO 3D paramétrique gratuite et open source. Esquisses cotées, pièces, assemblages, export STEP, dans le navigateur, avec votre IA branchée par MCP.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: "/cad" },
  openGraph: { title: TITRE, description: DESCRIPTION, type: "website", locale: "fr_FR", siteName: "NØDE OS" },
  twitter: { card: "summary_large_image", title: TITRE, description: DESCRIPTION },
  robots: { index: true, follow: true },
};

export const dynamic = "force-dynamic";

export default async function PageNodeCad({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const editeur = identiteEditeur();
  const base = urlPublique();
  const parametres = await searchParams;
  const compteRequis = parametres.compte === "requis";
  const jarre = await cookies();
  const compte = adresseDuTemoin(jarre.get(COOKIE_NODE_CAD)?.value, new Date());
  const ouvert = comptesOuverts();

  const menu = LOGICIELS.map((l) => ({
    id: l.id,
    nom: l.nom,
    accroche: l.accroche,
    forfait: PLANS[l.forfait].labelFr,
  }));

  const cartes: CarteTelechargement[] = [NODE_CAD.mac, NODE_CAD.windows]
    .filter((i): i is NonNullable<typeof i> => i !== null)
    .map((i) => ({
      cle: i === NODE_CAD.mac ? "mac" : "windows",
      titre: i === NODE_CAD.mac ? "Mac" : "Windows",
      url: urlInstallateur(i.fichier),
      systemeMinimum: i.systemeMinimum,
      architectures: i.architectures,
      taille: tailleLisible(i.tailleOctets),
    }));

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "NØDE CAD", item: `${base}/cad` },
        ],
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${base}/cad#logiciel`,
        name: NODE_CAD.nom,
        alternateName: "Node CAD",
        description: DESCRIPTION,
        url: `${base}/cad`,
        applicationCategory: "DesignApplication",
        applicationSubCategory: "CAO 3D paramétrique",
        operatingSystem: "Navigateur web",
        softwareVersion: NODE_CAD.version,
        isAccessibleForFree: true,
        license: NODE_CAD.licenceUrl,
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        publisher: { "@id": `${base}/#organisation` },
        sameAs: [NODE_CAD.depot],
      },
      {
        "@type": "SoftwareSourceCode",
        name: NODE_CAD.nom,
        codeRepository: NODE_CAD.depot,
        programmingLanguage: "Rust",
        license: NODE_CAD.licenceUrl,
        targetProduct: { "@id": `${base}/cad#logiciel` },
      },
      {
        "@type": "FAQPage",
        mainEntity: QUESTIONS.map((q) => ({
          "@type": "Question",
          name: q.question,
          acceptedAnswer: { "@type": "Answer", text: q.reponse },
        })),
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
        {/* ══ Le héros ════════════════════════════════════════════════════ */}
        <section className="bg-[var(--color-nuit)] text-white" aria-labelledby="titre-cad">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 pb-16 pt-10 sm:px-6 sm:pb-20 sm:pt-14 lg:grid-cols-[1fr_1.1fr] lg:items-center">
            <div>
              <div className="flex items-center gap-3">
                <MarqueNodeCad id="marque-cad-heros" />
                <Chapeau nuit>Logiciel de CAO gratuit</Chapeau>
              </div>
              <h1
                id="titre-cad"
                className="mt-5 max-w-xl text-balance text-[clamp(2.1rem,4vw,3.1rem)] font-medium leading-[1.04] tracking-[-0.03em] text-white"
              >
                La CAO 3D paramétrique, gratuite et open source.
              </h1>
              <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-[var(--color-nuit-ink)]">
                Esquissez, cotez et construisez vos pièces et vos assemblages, puis exportez-les en STEP pour
                l&apos;atelier. Directement dans le navigateur, sans rien installer. Branchez-y votre propre IA :
                elle modélise sous vos yeux.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <BoutonPrincipal href={NODE_CAD.application} grand>
                  Essayer dans le navigateur
                </BoutonPrincipal>
                <a
                  href="#ia"
                  className="inline-flex items-center rounded-xl border border-[var(--color-nuit-line)] px-5 py-3 text-[15px] font-semibold text-white hover:bg-[var(--color-nuit-2)]"
                >
                  Brancher votre IA
                </a>
              </div>
              <p className="mt-5 text-[13px] text-[var(--color-nuit-faint)]">
                Gratuit · Licence Apache 2.0 · Écrit en Rust · Version {NODE_CAD.version}
              </p>
            </div>
            <div className="overflow-hidden rounded-2xl border border-[var(--color-nuit-line)] shadow-[var(--shadow-ecran-nuit)]">
              <Image
                src="/images/cad/interface.jpg"
                alt="L'interface de NØDE CAD en français : le logo NØDE modélisé en pièce paramétrique, le navigateur des corps et esquisses, l'historique des fonctions et la barre d'outils."
                width={1600}
                height={860}
                priority
                className="h-auto w-full"
              />
            </div>
          </div>
        </section>

        {/* ══ De l'esquisse au fichier ════════════════════════════════════ */}
        <section className="bg-surface" aria-labelledby="titre-etapes">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau>De l&apos;esquisse au fichier</Chapeau>
            <Titre id="titre-etapes" mesure="moyen" className="max-w-2xl">
              Tout ce qu&apos;il faut pour concevoir une pièce mécanique
            </Titre>
            <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {ETAPES.map((e) => (
                <li key={e.numero} className="rounded-2xl border border-line bg-canvas p-6">
                  <p className="font-mono text-[12px] text-ink-faint">
                    {e.numero} / {e.titre}
                  </p>
                  <h3 className="mt-3 text-[17px] font-semibold text-ink">{e.titre}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{e.texte}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ══ Paramétrique ════════════════════════════════════════════════ */}
        <section className="bg-canvas" aria-labelledby="titre-parametres">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:items-center">
            <div>
              <Chapeau>Paramétrique</Chapeau>
              <Titre id="titre-parametres" mesure="moyen">
                Changez une cote, la pièce se reconstruit
              </Titre>
              <p className="mt-4 text-[16px] leading-relaxed text-ink-muted">
                Chaque fonction garde sa place dans l&apos;historique. Nommez vos dimensions — épaisseur,
                entraxe, diamètre de perçage — et réutilisez-les dans des expressions : une modification se
                propage à toute la pièce.
              </p>
            </div>
            <ol className="space-y-3">
              {[
                "Cotez l'esquisse avec des paramètres nommés",
                "Construisez : extrusion, congés, perçages, répétitions",
                "Modifiez un paramètre : tout l'historique est recalculé",
              ].map((ligne, i) => (
                <li key={ligne} className="flex gap-4 rounded-2xl border border-line bg-surface p-5">
                  <span className="font-mono text-[13px] text-ink-faint">{`0${i + 1}`}</span>
                  <span className="text-[15px] text-ink">{ligne}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ══ Votre IA ════════════════════════════════════════════════════ */}
        <section id="ia" className="scroll-mt-20 bg-surface" aria-labelledby="titre-ia">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:items-start">
            <div>
              <Chapeau>Votre IA, gratuitement</Chapeau>
              <Titre id="titre-ia" mesure="moyen">
                Branchez votre IA sur NØDE CAD
              </Titre>
              <p className="mt-4 text-[16px] leading-relaxed text-ink-muted">
                Dans NØDE CAD ouvert dans le navigateur, Aide, puis Connecter des assistants IA, donne une adresse
                MCP secrète. Collée dans Claude, ou dans toute IA compatible MCP, elle lui ouvre les outils du
                logiciel : l&apos;IA construit, mesure et modifie la pièce dans votre onglet, sous vos yeux.
              </p>
              <p className="mt-4 text-[16px] leading-relaxed text-ink-muted">
                Rien à installer, rien à payer chez nous : l&apos;IA reste la vôtre, avec votre propre compte. Le
                dessin reste dans votre navigateur ; le site ne fait que transmettre les messages.
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-canvas p-6 sm:p-8">
              <p className="text-[14px] font-semibold text-ink">Dans Claude</p>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-[14px] leading-relaxed text-ink-muted">
                <li>Ouvrez NØDE CAD, puis Aide, Connecter des assistants IA, et copiez l&apos;adresse.</li>
                <li>Dans Claude : Réglages, Connecteurs, Ajouter un connecteur personnalisé, collez l&apos;adresse.</li>
                <li>Demandez votre pièce. « Couper la liaison » rend l&apos;adresse inutilisable.</li>
              </ol>
              <div className="mt-8 border-t border-line pt-6">
                <p className="text-[14px] font-semibold text-ink">Un agent sur votre ordinateur</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
                  NØDE CAD a aussi un serveur MCP local : un agent comme Claude Code pilote le logiciel compilé
                  depuis le code source.
                </p>
                <pre className="mt-3 overflow-x-auto rounded-lg bg-[var(--color-nuit)] p-3 font-mono text-[12px] text-white">
                  claude mcp add node-cad -- node-cad-cli mcp
                </pre>
              </div>
            </div>
          </div>
        </section>

        {/* ══ Télécharger ═════════════════════════════════════════════════ */}
        {cartes.length > 0 ? (
        <section id="telecharger" className="scroll-mt-20 bg-[var(--color-nuit)] text-white" aria-labelledby="titre-telecharger">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau nuit>{cartes.length > 0 ? "Télécharger" : "Compte NØDE CAD"}</Chapeau>
            <h2
              id="titre-telecharger"
              className="mt-3 max-w-2xl text-[clamp(1.6rem,2.8vw,2.2rem)] font-medium leading-tight tracking-[-0.02em] text-white"
            >
              {cartes.length > 0 ? "NØDE CAD sur votre ordinateur" : "Un compte, seulement pour NØDE IA"}
            </h2>
            <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[var(--color-nuit-ink)]">
              {cartes.length > 0
                ? "Le téléchargement demande un compte NØDE CAD gratuit : une adresse e-mail et un code. La version web s'ouvre sans compte."
                : "NØDE CAD s'ouvre dans le navigateur sans compte. Pour NØDE IA, ouvrez ici votre compte NØDE CAD (une adresse e-mail et un code, sans mot de passe), puis connectez-vous avec la même adresse dans le logiciel : Préférences, Assistant."}
            </p>

            <div className="mt-10">
              {cartes.length === 0 ? (
                compte ? (
                  <p className="max-w-2xl text-[14px] text-[var(--color-nuit-ink)]">
                    Compte ouvert pour <span className="text-white">{compte}</span>.{" "}
                    <Link href={NODE_CAD.application} className="underline hover:text-white">
                      Ouvrir NØDE CAD
                    </Link>
                    , puis connectez-vous avec cette adresse dans Préférences, Assistant.
                  </p>
                ) : (
                  <AccesNodeCad />
                )
              ) : !ouvert ? (
                <p className="max-w-2xl rounded-xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-4 py-3 text-[14px] text-[var(--color-nuit-ink)]">
                  Le téléchargement est momentanément fermé. La version web reste disponible.
                </p>
              ) : compte ? (
                <>
                  <p className="mb-5 text-[14px] text-[var(--color-nuit-ink)]">
                    Compte ouvert pour <span className="text-white">{compte}</span>.
                  </p>
                  <Telechargement cartes={cartes} produit="NØDE CAD" />
                  {NODE_CAD.windows === null ? (
                    <p className="mt-4 max-w-2xl text-[13px] text-[var(--color-nuit-faint)]">
                      La version Windows à installer n&apos;est pas encore prête : sous Windows, utilisez la{" "}
                      <Link href={NODE_CAD.application} className="underline hover:text-white">
                        version web
                      </Link>
                      .
                    </p>
                  ) : null}
                  {!NODE_CAD.signee ? (
                    <p className="mt-4 max-w-2xl text-[13px] leading-relaxed text-[var(--color-nuit-faint)]">
                      L&apos;installateur n&apos;est pas encore signé par Apple : à la première ouverture, ouvrez
                      Réglages Système, puis Confidentialité et sécurité, et cliquez sur « Ouvrir quand même » en
                      face de NØDE CAD.
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  {compteRequis ? (
                    <p role="status" className="mb-5 max-w-xl text-[14px] text-white">
                      Ouvrez votre compte NØDE CAD pour lancer le téléchargement.
                    </p>
                  ) : null}
                  <AccesNodeCad />
                </>
              )}
            </div>
          </div>
        </section>
        ) : null}

        {/* ══ Ce qu'il fait, et ce qu'il ne fait pas encore ═══════════════ */}
        <section className="bg-canvas" aria-labelledby="titre-perimetre">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau>Le périmètre</Chapeau>
            <Titre id="titre-perimetre" mesure="moyen" className="max-w-2xl">
              Ce qu&apos;il fait, et ce qu&apos;il ne fait pas encore
            </Titre>
            <div className="mt-10 grid gap-8 md:grid-cols-2">
              <ul className="space-y-3">
                {FAIT.map((ligne) => (
                  <li key={ligne} className="flex gap-3 text-[15px] leading-relaxed text-ink">
                    <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft">
                      <Check className="size-3 text-[var(--color-accent-strong)]" aria-hidden="true" />
                    </span>
                    {ligne}
                  </li>
                ))}
              </ul>
              <ul className="space-y-3">
                {NE_FAIT_PAS_ENCORE.map((ligne) => (
                  <li key={ligne} className="flex gap-3 text-[15px] leading-relaxed text-ink-muted">
                    <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-surface-2">
                      <Minus className="size-3 text-ink-faint" aria-hidden="true" />
                    </span>
                    {ligne}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ══ Open source ═════════════════════════════════════════════════ */}
        <section className="bg-surface" aria-labelledby="titre-libre">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau>Open source</Chapeau>
            <Titre id="titre-libre" mesure="moyen" className="max-w-2xl">
              Le code est public, sous licence Apache 2.0
            </Titre>
            <p className="mt-4 max-w-3xl text-[16px] leading-relaxed text-ink-muted">
              Vous pouvez lire, compiler et modifier NØDE CAD. Il est construit sur SolidCraft, un projet de CAO
              open source écrit en Rust, dont les auteurs sont crédités dans le dépôt. Les noms NØDE et le logo
              restent des marques de l&apos;éditeur.
            </p>
            <div className="mt-8">
              <a
                href={NODE_CAD.depot}
                rel="noopener"
                className="inline-flex items-center rounded-xl border border-line-strong px-5 py-3 text-[15px] font-semibold text-ink hover:bg-surface-2"
              >
                Voir le code sur GitHub
              </a>
            </div>
          </div>
        </section>

        {/* ══ Questions ═══════════════════════════════════════════════════ */}
        <section className="bg-canvas" aria-labelledby="titre-questions">
          <div className="mx-auto max-w-4xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau>Questions</Chapeau>
            <Titre id="titre-questions" mesure="moyen">
              Questions fréquentes sur NØDE CAD
            </Titre>
            <div className="mt-8 divide-y divide-line rounded-2xl border border-line bg-surface">
              {QUESTIONS.map((q) => (
                <details key={q.question} className="group px-6 py-5">
                  <summary className="cursor-pointer list-none text-[16px] font-semibold text-ink">
                    {q.question}
                  </summary>
                  <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">{q.reponse}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ══ Et pour l'atelier : NØDE OS ═════════════════════════════════ */}
        <section className="bg-[var(--color-papier)]" aria-labelledby="titre-atelier">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-14 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2
                id="titre-atelier"
                className="text-[clamp(1.5rem,2.4vw,1.9rem)] font-medium leading-tight tracking-[-0.02em] text-ink"
              >
                Vous dessinez les pièces. Et pour gérer l&apos;atelier ?
              </h2>
              <p className="mt-2 max-w-xl text-[15px] text-ink-muted">
                Devis, ordres de fabrication, pointage et factures : NØDE OS, du même éditeur, réunit la gestion
                d&apos;une PME industrielle dans un seul logiciel.
              </p>
            </div>
            <BoutonPrincipal href="/" grand>
              Découvrir NØDE OS
            </BoutonPrincipal>
          </div>
        </section>

        <PlanDuSite />
      </main>
      <PiedLegal />
    </div>
  );
}
