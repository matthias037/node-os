import type { Metadata } from "next";
import Link from "next/link";
import { identiteEditeur } from "@/config/legal";
import { LOGICIELS } from "@/config/vitrine";
import { PLANS } from "@/config/plans";
import { Entete } from "@/components/vitrine/entete-publique";
import { Reveal } from "@/components/vitrine/reveal";
import { BoutonPrincipal, CarteLogiciel, Chapeau, PlanDuSite, Titre } from "@/components/vitrine/gabarit";
import { PiedLegal } from "@/components/rgpd/pied-legal";
import { MarqueNodeCad } from "@/components/vitrine/marque-node-cad";
import { ACCROCHE_NODE_CAD, NODE_CAD } from "@/config/node-cad";
import { CaptureReelle } from "@/components/vitrine/capture-reelle";
import type { Capture } from "@/config/pages-logiciels";

/** Ce qui compte dans l'IA de NØDE OS, dit en quatre points (21/10/2026). */
const POINTS_IA: ReadonlyArray<{ titre: string; texte: string }> = [
  { titre: "Elle lit vos vraies données.", texte: "Factures, devis, clients, congés : elle part de ce qui est dans vos logiciels." },
  { titre: "Elle agit avec vos droits.", texte: "Ce que vous ne voyez pas, elle ne le voit pas." },
  { titre: "Rien ne part sans vous.", texte: "Un envoi, un devis ou une facture vous est toujours soumis avant d'être fait." },
  { titre: "Un coût affiché.", texte: "Ce que coûte chaque réponse, en crédits, s'affiche dessous." },
];

const OUTILS_IA: ReadonlyArray<{ href: string; libelle: string }> = [
  { href: "/logiciels/autopilot", libelle: "Autopilot, le collègue qui prépare" },
  { href: "/logiciels/conversation", libelle: "Conversation IA" },
  { href: "/logiciels/sessions", libelle: "Sessions IA, les réunions" },
  { href: "/logiciels/marketseek", libelle: "MarketSeek, les études de marché" },
  { href: "/logiciels/growth", libelle: "Growth Engine, les relances" },
];

const AUTOUR: ReadonlyArray<{ titre: string; texte: string; capture: Capture }> = [
  {
    titre: "Une question ? Posée là où vous travaillez",
    texte: "Un problème, une question, une idée : la demande part depuis le logiciel, et la réponse revient au même endroit, sous un jour ouvré.",
    capture: { src: "/images/logiciels/support.webp", alt: "Le support client : choisir entre un problème, une question, une suggestion ou la facturation, puis écrire sa demande" },
  },
  {
    titre: "Tous les réglages sur une seule page",
    texte: "Votre profil, l'équipe et ses rôles, qui voit quel écran, la consommation de crédits, l'entreprise : rangés par thème, sans menu caché.",
    capture: { src: "/images/logiciels/parametres.webp", alt: "La page des paramètres : mon compte, équipe, abonnement et entreprise, chaque réglage avec son icône" },
  },
];

/**
 * La liste des logiciels — une page pour chaque, et celle-ci pour les tenir.
 *
 * Elle existe pour deux lecteurs : la personne qui cherche « le logiciel de
 * pointage » sans vouloir parcourir l'accueil, et le moteur de recherche, qui
 * a besoin d'une page qui relie les onze.
 */

const TITRE = `Les ${LOGICIELS.length} logiciels`;
const DESCRIPTION =
  "CRM, ERP, ressources humaines, projets, messagerie, conversation IA, sessions IA, automatisations, études de marché, séquences commerciales, pointage : onze logiciels sur une seule base, chacun avec sa page.";

export const metadata: Metadata = {
  title: { absolute: `${TITRE} — NØDE OS (Node OS)` },
  description: DESCRIPTION,
  alternates: { canonical: "/logiciels" },
  openGraph: { type: "website", locale: "fr_FR", url: "/logiciels", siteName: "NØDE OS", title: TITRE, description: DESCRIPTION },
  robots: { index: true, follow: true },
};

export const dynamic = "force-dynamic";

export default function PageLogiciels() {
  const editeur = identiteEditeur();
  // `forfait` : champ encore exigé par `LogicielMenu` (`vitrine/entete.tsx`).
  const menu = LOGICIELS.map((l) => ({
    id: l.id,
    nom: l.nom,
    accroche: l.accroche,
    forfait: PLANS[l.forfait].labelFr,
  }));

  return (
    <div className="min-h-screen bg-canvas">
      <Entete logiciels={menu} telephone={editeur.telephone || null} />
      <main>
        <section className="bg-canvas" aria-labelledby="titre-liste">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Chapeau>Les logiciels</Chapeau>
            <h1
              id="titre-liste"
              className="mt-3 max-w-2xl text-balance text-[clamp(2.2rem,4.4vw,3.4rem)] font-medium leading-[1.04] tracking-[-0.03em] text-ink"
            >
              {LOGICIELS.length} logiciels, une seule base
            </h1>
            <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-muted">
              Chacun se lit comme un logiciel à part entière ; ensemble, ils ne forment
              qu&apos;une base. Un client saisi au CRM est celui de la facture, une heure
              pointée à la borne est déjà dans la feuille de temps du projet.
            </p>

            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {LOGICIELS.map((l, i) => (
                <Reveal key={l.id} delai={Math.min(i, 7) * 45}>
                  <CarteLogiciel logiciel={l} href={`/logiciels/${l.id}`} libelle="Sa page" />
                </Reveal>
              ))}
            </div>

            {/* ══ NØDE CAD, à part (24/10/2026) ══════════════════════════════
                Demande de Matthias : « bien visible mais un peu séparé des
                autres ». Ce n'est pas une composante de la base commune : un
                logiciel gratuit et indépendant, sans espace ni forfait. Il ne
                compte donc pas dans `LOGICIELS`, ni dans « 12 logiciels ». */}
            <div className="mt-14 flex items-center gap-4" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              <span className="text-[12px] text-ink-faint">Et à part, gratuit</span>
              <span className="h-px flex-1 bg-line" />
            </div>
            <Reveal>
              <div className="mt-6 grid gap-6 rounded-2xl bg-[var(--color-nuit)] p-6 text-white sm:p-8 lg:grid-cols-[auto_1fr_auto] lg:items-center">
                <MarqueNodeCad taille={56} id="marque-cad-logiciels" />
                <div>
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="text-[20px] font-medium tracking-[-0.02em]">{NODE_CAD.nom}</span>
                    <span className="rounded-full border border-[var(--color-nuit-line)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-nuit-ink)]">
                      Gratuit · open source
                    </span>
                  </p>
                  <p className="mt-1.5 text-[15px] text-[var(--color-nuit-ink)]">{ACCROCHE_NODE_CAD}.</p>
                  <p className="mt-1 text-[13px] text-[var(--color-nuit-faint)]">
                    Esquisses cotées, pièces, assemblages, export STEP. Dans le navigateur, sans espace ni
                    abonnement.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <BoutonPrincipal href="/cad">Découvrir NØDE CAD</BoutonPrincipal>
                  <a
                    href={NODE_CAD.application}
                    className="inline-flex items-center rounded-xl border border-[var(--color-nuit-line)] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[var(--color-nuit-2)]"
                  >
                    Essayer dans le navigateur
                  </a>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ══ L'IA, et ce qui entoure les logiciels (21/10/2026) ═════════════
            Demande de Matthias : montrer de VRAIES captures. Prises sur
            l'espace de démonstration (données fictives), dites comme telles. */}
        <section className="border-t border-line bg-surface" aria-labelledby="titre-ia">
          <div className="mx-auto grid max-w-6xl items-start gap-10 px-5 py-16 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
            <Reveal>
              <Chapeau>L&apos;intelligence artificielle</Chapeau>
              <Titre id="titre-ia">Une IA qui connaît votre entreprise</Titre>
              <p className="mt-4 text-[16px] leading-relaxed text-ink-muted">
                Elle travaille dans vos données, pas à côté : elle repère ce qui attend, prépare le travail, et
                vous le soumet. Vous gardez la main sur tout ce qui part.
              </p>
              <ul className="mt-6 space-y-3">
                {POINTS_IA.map((p) => (
                  <li key={p.titre} className="flex gap-3 text-[14.5px] leading-relaxed">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                    <span>
                      <span className="font-medium text-ink">{p.titre}</span>{" "}
                      <span className="text-ink-muted">{p.texte}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex flex-wrap gap-2">
                {OUTILS_IA.map((o) => (
                  <Link
                    key={o.href}
                    href={o.href}
                    className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px] text-ink transition-colors hover:border-line-strong hover:bg-surface-2"
                  >
                    {o.libelle}
                  </Link>
                ))}
              </div>
            </Reveal>
            <Reveal delai={100}>
              <CaptureReelle
                capture={{
                  src: "/images/logiciels/ia-autopilot.webp",
                  alt: "Autopilot : 13 factures en retard de paiement, 5 devis sans réponse, 1 devis qui expire, 1 congé en attente, chacun avec son bouton",
                }}
              />
            </Reveal>
          </div>
        </section>

        <section className="border-t border-line bg-canvas" aria-labelledby="titre-autour">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <Reveal>
              <Chapeau>Autour des logiciels</Chapeau>
              <Titre id="titre-autour">Bien accompagné, simplement réglé</Titre>
            </Reveal>
            <div className="mt-10 grid gap-10 lg:grid-cols-2">
              {AUTOUR.map((a, i) => (
                <Reveal key={a.titre} delai={i * 90}>
                  <h3 className="text-[19px] font-medium text-ink">{a.titre}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{a.texte}</p>
                  <CaptureReelle capture={a.capture} className="mt-5" />
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white" aria-labelledby="titre-liste-fin">
          <div aria-hidden className="halo-carmin absolute inset-0 opacity-50" />
          <div className="relative mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
              <div>
                <Titre id="titre-liste-fin" nuit mesure="moyen">
                  Le système qui les unifie
                </Titre>
                <p className="mt-3 max-w-lg text-[15px] text-[var(--color-nuit-ink)]">
                  Une base par entreprise, une IA qui lit vos dossiers, le tout installé
                  chez vous. L&apos;accueil explique comment les onze tiennent ensemble.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <BoutonPrincipal href="/demo" grand>
                  Réserver une démo
                </BoutonPrincipal>
                <Link
                  href="/installation"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
                >
                  L&apos;installation chez vous
                </Link>
                <Link
                  href="/#systeme"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
                >
                  Découvrir le système
                </Link>
              </div>
            </div>
          </div>
        </section>

        <PlanDuSite />
      </main>
      <PiedLegal />
    </div>
  );
}
