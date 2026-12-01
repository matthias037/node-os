import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { PLANS } from "@/config/plans";
import { LOGICIELS } from "@/config/vitrine";
import { APPLICATION_BUREAU, tailleLisible, urlTelechargement } from "@/config/bureau";
import { urlPublique } from "@/lib/site-url";
import { Entete } from "@/components/vitrine/entete-publique";
import { BoutonPrincipal, Chapeau, PlanDuSite, Titre } from "@/components/vitrine/gabarit";
import { Telechargement, type CarteTelechargement } from "@/components/vitrine/telechargement";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * /telecharger — l'application de bureau pour Mac et Windows.
 *
 * ── Ce que la page s'interdit ───────────────────────────────────────────────
 *
 * Aucune fonctionnalité que l'application n'a pas. Elle affiche le produit en
 * ligne : elle ne marche pas hors connexion, n'envoie pas de notifications
 * système, et ne permet pas la connexion Google — la page le dit, comme la
 * vitrine dit ce que le produit ne sait pas encore faire.
 *
 * Tant que les installateurs ne sont pas signés, l'avertissement du système à
 * la première ouverture est ANNONCÉ et expliqué. Sans cela, la première chose
 * qu'un client verrait de l'application serait « logiciel malveillant » — et il
 * s'arrêterait là.
 */

const TITRE = "Télécharger NØDE OS pour Mac et Windows";
const DESCRIPTION =
  "L'application de bureau de NØDE OS : sa propre fenêtre, sa place dans le Dock ou la barre des tâches, la session gardée d'un lancement à l'autre, et chaque nouveauté du produit sans rien à mettre à jour.";

export const metadata: Metadata = {
  title: { absolute: `${TITRE} — NØDE OS` },
  description: DESCRIPTION,
  alternates: { canonical: "/telecharger" },
  openGraph: { title: TITRE, description: DESCRIPTION, type: "website", locale: "fr_FR" },
};

export const dynamic = "force-dynamic";

const CE_QU_ELLE_FAIT = [
  "Sa propre fenêtre et son icône, dans le Dock ou la barre des tâches",
  "La session gardée d'un lancement à l'autre, et la dernière page rouverte",
  "Le micro pour Sessions IA et la dictée, après votre accord",
  "Un raccourci vers tous vos logiciels : ⌘ ⇧ H sur Mac, Ctrl ⇧ H sous Windows",
  "Chaque nouveauté du produit dès sa livraison : il n'y a rien à mettre à jour",
];

const CE_QU_ELLE_NE_FAIT_PAS = [
  "Fonctionner sans connexion : elle affiche le produit en ligne",
  "La connexion avec Google, que Google interdit dans une application ; connectez-vous par e-mail ou avec Microsoft",
  "Les notifications du système, pour l'instant",
  "S'ouvrir sur un autre site : les liens extérieurs partent dans votre navigateur",
];

export default function PageTelecharger() {
  const editeur = identiteEditeur();
  const base = urlPublique();
  const menu = LOGICIELS.map((l) => ({
    id: l.id,
    nom: l.nom,
    accroche: l.accroche,
    forfait: PLANS[l.forfait].labelFr,
  }));
  const { mac, windows } = APPLICATION_BUREAU;

  const cartes: CarteTelechargement[] = [
    {
      cle: "mac",
      titre: "Mac",
      url: urlTelechargement(mac.fichier),
      systemeMinimum: mac.systemeMinimum,
      architectures: mac.architectures,
      taille: tailleLisible(mac.tailleOctets),
    },
    {
      cle: "windows",
      titre: "Windows",
      url: urlTelechargement(windows.fichier),
      systemeMinimum: windows.systemeMinimum,
      architectures: windows.architectures,
      taille: tailleLisible(windows.tailleOctets),
    },
  ];

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Application de bureau", item: `${base}/telecharger` },
        ],
      },
      {
        "@type": "SoftwareApplication",
        name: "NØDE OS pour Mac et Windows",
        applicationCategory: "BusinessApplication",
        operatingSystem: "macOS, Windows",
        softwareVersion: APPLICATION_BUREAU.version,
        downloadUrl: [`${base}${urlTelechargement(mac.fichier)}`, `${base}${urlTelechargement(windows.fichier)}`],
        isPartOf: { "@id": `${base}/#logiciel` },
        publisher: { "@id": `${base}/#organisation` },
      },
    ],
  };

  const empreintes = [mac, windows].filter((i) => i.sha256);

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c") }}
      />
      <Entete logiciels={menu} telephone={editeur.telephone || null} />

      <main>
        {/* ══ Les téléchargements ═══════════════════════════════════════════ */}
        <section className="bg-[var(--color-nuit)] text-white" aria-labelledby="titre-telecharger">
          <div className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-6 sm:pb-20 sm:pt-14">
            <Chapeau nuit>Application de bureau</Chapeau>
            <h1
              id="titre-telecharger"
              className="mt-3 max-w-3xl text-balance text-[clamp(2rem,3.8vw,2.9rem)] font-medium leading-[1.05] tracking-[-0.03em] text-white"
            >
              NØDE OS sur votre Mac et votre PC
            </h1>
            <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-[var(--color-nuit-ink)]">
              La même application qu&apos;en ligne, dans sa propre fenêtre. Vous vous connectez une
              fois, elle garde la session, et chaque nouveauté du produit y arrive le jour de sa
              livraison — sans rien à mettre à jour.
            </p>

            <div className="mt-10">
              <Telechargement cartes={cartes} />
            </div>

            <p className="mt-5 text-[13px] text-[var(--color-nuit-faint)]">
              Version {APPLICATION_BUREAU.version}. Il vous faut un espace NØDE OS pour vous y connecter.
            </p>
          </div>
        </section>

        {/* ══ La première ouverture — tant que les installateurs ne sont pas signés ══ */}
        {!APPLICATION_BUREAU.signee ? (
          <section className="bg-surface" aria-labelledby="titre-premiere-ouverture">
            <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
              <Chapeau>À la première ouverture</Chapeau>
              <Titre id="titre-premiere-ouverture" mesure="moyen" className="max-w-2xl">
                Votre ordinateur va vous demander confirmation
              </Titre>
              <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-muted">
                L&apos;application n&apos;est pas encore signée d&apos;un certificat d&apos;éditeur Apple
                ou Microsoft. Le système prévient donc à la première ouverture, puis ne demande plus rien.
              </p>

              <div className="mt-10 grid gap-5 md:grid-cols-2">
                <div className="rounded-2xl border border-line bg-canvas p-6">
                  <h3 className="text-[16px] font-semibold text-ink">Sur Mac</h3>
                  <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-[14px] leading-relaxed text-ink-muted marker:text-ink-faint">
                    <li>Ouvrez le fichier téléchargé, puis glissez NØDE OS dans le dossier Applications.</li>
                    <li>
                      Ouvrez NØDE OS. macOS indique ne pas pouvoir vérifier l&apos;application : cliquez sur
                      « Terminé ».
                    </li>
                    <li>
                      Ouvrez Réglages Système, puis Confidentialité et sécurité. En face de NØDE OS, cliquez sur
                      « Ouvrir quand même », et confirmez.
                    </li>
                  </ol>
                </div>
                <div className="rounded-2xl border border-line bg-canvas p-6">
                  <h3 className="text-[16px] font-semibold text-ink">Sur Windows</h3>
                  <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-[14px] leading-relaxed text-ink-muted marker:text-ink-faint">
                    <li>Ouvrez le fichier téléchargé.</li>
                    <li>
                      Si « Windows a protégé votre ordinateur » s&apos;affiche, cliquez sur « Informations
                      complémentaires », puis sur « Exécuter quand même ».
                    </li>
                    <li>
                      L&apos;installation dure quelques secondes et ne demande aucun droit d&apos;administrateur.
                      NØDE OS s&apos;ouvre, et se retrouve dans le menu Démarrer.
                    </li>
                  </ol>
                </div>
              </div>

              {empreintes.length > 0 ? (
                <div className="mt-8 max-w-3xl">
                  <p className="text-[13px] text-ink-muted">
                    Pour vérifier qu&apos;un fichier n&apos;a pas été modifié, comparez son empreinte SHA-256 :
                  </p>
                  <div className="mt-2 overflow-x-auto rounded-xl border border-line bg-canvas px-4 py-3">
                    <dl className="space-y-1 font-mono text-[12px] text-ink-muted">
                      {empreintes.map((i) => (
                        <div key={i.fichier} className="flex gap-3 whitespace-nowrap">
                          <dt className="text-ink">{i.fichier}</dt>
                          <dd>{i.sha256}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* ══ Ce qu'elle fait, et ce qu'elle ne fait pas ════════════════════ */}
        <section className="bg-canvas" aria-labelledby="titre-perimetre">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau>Le périmètre</Chapeau>
            <Titre id="titre-perimetre" mesure="moyen" className="max-w-2xl">
              Ce qu&apos;elle fait, et ce qu&apos;elle ne fait pas
            </Titre>
            <div className="mt-10 grid gap-8 md:grid-cols-2">
              <ul className="space-y-3">
                {CE_QU_ELLE_FAIT.map((ligne) => (
                  <li key={ligne} className="flex gap-3 text-[15px] leading-relaxed text-ink">
                    <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft">
                      <Check className="size-3 text-[var(--color-accent-strong)]" aria-hidden="true" />
                    </span>
                    {ligne}
                  </li>
                ))}
              </ul>
              <ul className="space-y-3">
                {CE_QU_ELLE_NE_FAIT_PAS.map((ligne) => (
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

        {/* ══ Dernier appel ═══════════════════════════════════════════════ */}
        <section className="bg-[var(--color-papier)]" aria-labelledby="titre-telecharger-fin">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-14 sm:flex-row sm:items-center sm:px-6">
            <div>
              <h2
                id="titre-telecharger-fin"
                className="text-[clamp(1.5rem,2.4vw,1.9rem)] font-medium leading-tight tracking-[-0.02em] text-ink"
              >
                Pas encore d&apos;espace ?
              </h2>
              <p className="mt-2 max-w-lg text-[15px] text-ink-muted">
                NØDE OS s&apos;installe désormais chez vous : commencez par une démonstration.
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
