"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as PointeurReact, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, CalendarCheck, ChevronDown, Menu, X } from "lucide-react";
import { NodeMark } from "@/components/brand/node-mark";
import { WhatsAppIcon } from "@/components/ia/connector-brand-icons";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";
import { FenetreEchange } from "@/components/vitrine/fenetre-echange";
import { MarqueNodeCad } from "@/components/vitrine/marque-node-cad";
import { ACCROCHE_NODE_CAD } from "@/config/node-cad";
import { lienWhatsApp } from "@/lib/whatsapp";
import { GridPulse } from "@/components/ui/grid-pulse";
import { IndicateurNavigation } from "@/components/vitrine/indicateur-navigation";

/**
 * En-tête de la page publique, avec les menus des logiciels et des métiers.
 *
 * ── Ce que le menu doit faire comprendre en une seconde ────────────────────
 *
 * Onze logiciels, chacun avec sa phrase, et une seule conclusion en bas du
 * panneau : ce sont les composantes d'un seul système. Le visiteur qui cherche
 * « pointage » ou « études de marché » le trouve sans dérouler la page.
 *
 * Le menu des métiers (23/10/2026, demande de Matthias : « pareil dans métiers,
 * un sous-menu pour avoir les secteurs ») mène à la page de chaque métier :
 * celui qui cherche « carrosserie » ou « immobilier » y va d'un clic.
 *
 * ── Comportement ────────────────────────────────────────────────────────────
 *
 *   • à la souris, le panneau s'ouvre au survol et se referme avec un court
 *     délai — sans lui, traverser l'espace entre le bouton et le panneau le
 *     fermait ; passer d'un bouton à l'autre change de panneau ;
 *   • au clic et au clavier, il se bascule ; Échap le ferme, un clic hors du
 *     panneau aussi ;
 *   • au doigt, seul le clic compte : il n'y a pas de survol.
 *
 * ── Ce qui reste serveur ────────────────────────────────────────────────────
 *
 * Les données arrivent en propriétés sérialisables (identifiants, noms,
 * phrases). Les icônes des logiciels sont résolues ICI, depuis un module
 * partagé : une fonction ne traverse pas la frontière serveur → client. Celles
 * des métiers arrivent DÉJÀ DESSINÉES par `entete-publique.tsx`, qui lit le
 * catalogue côté serveur : son texte reste hors du navigateur.
 */
export interface LogicielMenu {
  id: string;
  nom: string;
  accroche: string;
  /** Plus affiché depuis le 25/11/2026 (plus de forfaits publics) ; gardé pour les pages qui le passent encore. */
  forfait?: string;
}

export interface MetierMenu {
  slug: string;
  libelle: string;
  exemples: string;
  icone: ReactNode;
}

/**
 * La tuile d'un métier, en noir et blanc (23/10/2026, demande de Matthias) :
 * les couleurs restent aux logiciels, le menu des métiers ne fait pas un second
 * arc-en-ciel à côté. Au survol de la ligne, la tuile s'inverse.
 */
const TUILE_METIER =
  "grid shrink-0 place-items-center rounded-lg border border-line bg-surface text-ink transition-colors duration-200 group-hover:border-ink group-hover:bg-ink group-hover:text-canvas";

export interface FamilleMenu {
  libelle: string;
  metiers: MetierMenu[];
}

type Panneau = "logiciels" | "metiers";

/**
 * La grille colorée derrière la colonne de droite d'un panneau (23/10/2026) :
 * elle s'allume au passage du pointeur, de la bordure de la colonne jusqu'au
 * bord du menu, du haut en bas. Elle s'efface en remontant vers le texte, et
 * passe SOUS le contenu : l'encart du bas, opaque, reste au premier plan. Sa
 * largeur suit la colonne (16rem), la marge du conteneur (1.5rem) et ce qui
 * reste de part et d'autre du max-w-6xl.
 */
function GrilleDeFond() {
  return (
    <GridPulse
      cell={16}
      reach={2.6}
      ambient={3}
      maxLit={140}
      className="hidden text-ink lg:block"
      style={{
        left: "auto",
        width: "calc(16rem + 1.5rem + max(0px, (100% - 72rem) / 2))",
        maskImage: "linear-gradient(to bottom, transparent 0%, rgb(0 0 0 / 0.08) 22%, rgb(0 0 0 / 0.45) 48%, #000 72%)",
        WebkitMaskImage:
          "linear-gradient(to bottom, transparent 0%, rgb(0 0 0 / 0.08) 22%, rgb(0 0 0 / 0.45) 48%, #000 72%)",
      }}
    />
  );
}

// Adresses ABSOLUES (`/#systeme`) : cet en-tête sert aussi les pages des
// logiciels, où une ancre nue ne mènerait nulle part.
// La barre ne montre que l'ESSENTIEL (21/10/2026, demande de Matthias : « il y a
// trop de trucs, garde le plus important ») : Logiciels, Métiers, Tarifs,
// Questions, Affiliation, puis la connexion et l'essai. Le reste vit au menu replié et au plan du site du pied
// de page, où rien n'est perdu.
// « Métiers » est devenu un menu déroulant le 23/10/2026 : la barre le dessine
// à part, comme « Logiciels » ; le lien reste ici pour le tiroir mobile.
const SECTIONS: Array<{ href: string; libelle: string; essentiel?: boolean }> = [
  { href: "/#systeme", libelle: "Le système" },
  { href: "/metiers", libelle: "Métiers" },
  { href: "/installation", libelle: "Installation", essentiel: true },
  { href: "/#questions", libelle: "Questions", essentiel: true },
  // Une page à part, et non une ancre de l'accueil : le lien est absolu comme
  // les autres, l'en-tête servant toutes les pages publiques.
  { href: "/nouveautes", libelle: "Nouveautés" },
];

const SOCLE_MENU: Array<{ href: string; libelle: string }> = [
  { href: "/#socle", libelle: "Reprise de vos données" },
  { href: "/#preuves", libelle: "Accès écran par écran" },
  { href: "/#socle", libelle: "Support de l'éditeur" },
  { href: "/#socle", libelle: "Connexion Google et Microsoft" },
  { href: "/#formations", libelle: "Formations intégrées" },
  { href: "/confiance", libelle: "Confiance et conformité — RGPD, AI Act" },
  { href: "/telecharger", libelle: "Application Mac et Windows" },
];

export function EnteteBarre({
  logiciels,
  familles,
  telephone,
}: {
  logiciels: LogicielMenu[];
  familles: FamilleMenu[];
  telephone?: string | null;
}) {
  const [ouvert, setOuvert] = useState<Panneau | null>(null);
  const [tiroir, setTiroir] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const fermeture = useRef<number | null>(null);

  const annulerFermeture = useCallback(() => {
    if (fermeture.current !== null) {
      window.clearTimeout(fermeture.current);
      fermeture.current = null;
    }
  }, []);

  const fermerBientot = useCallback(() => {
    annulerFermeture();
    fermeture.current = window.setTimeout(() => setOuvert(null), 140);
  }, [annulerFermeture]);

  // Le survol d'un menu, à la souris seulement : au doigt, seul le clic compte.
  const survol = (panneau: Panneau) => ({
    onPointerEnter: (e: PointeurReact) => {
      if (e.pointerType !== "mouse") return;
      annulerFermeture();
      setOuvert(panneau);
    },
    onPointerLeave: (e: PointeurReact) => {
      if (e.pointerType !== "mouse") return;
      fermerBientot();
    },
  });

  const activer = (panneau: Panneau) => (souris: boolean) => {
    annulerFermeture();
    setOuvert((v) => (souris || v !== panneau ? panneau : null));
  };
  const nombreDeMetiers = familles.reduce((n, f) => n + f.metiers.length, 0);

  // Échap et clic hors du panneau.
  useEffect(() => {
    if (!ouvert && !tiroir) return;
    function clavier(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOuvert(null);
        setTiroir(false);
      }
    }
    function pointeur(e: PointerEvent) {
      if (zone.current && !zone.current.contains(e.target as Node)) setOuvert(null);
    }
    document.addEventListener("keydown", clavier);
    document.addEventListener("pointerdown", pointeur);
    return () => {
      document.removeEventListener("keydown", clavier);
      document.removeEventListener("pointerdown", pointeur);
    };
  }, [ouvert, tiroir]);

  // Le tiroir mobile bloque le défilement de la page derrière lui.
  useEffect(() => {
    if (!tiroir) return;
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = avant;
    };
  }, [tiroir]);

  // Le numéro ouvre une conversation WhatsApp, pas un composeur : sur un
  // ordinateur, `tel:` ne mène nulle part. Le numéro reste lisible à côté.
  const telHref = lienWhatsApp(telephone);

  return (
    <>
    <header className="entete-vitrine sticky top-0 z-40 px-3 pt-3 text-ink">
      {/* ⚠️  Une barre qui déborde de son conteneur ne déborde pas : elle REPLIE
          ses libellés — « Le / système », « Se / connecter » — et rien ne le
          signale. Vu en production le 12/09/2026, dans Safari, dont la police
          rend plus large que celle du navigateur de recette. Trois parades,
          toutes nécessaires : `whitespace-nowrap` sur chaque libellé (un
          débordement se VOIT, un repli non), un conteneur plus large à partir
          de `xl` — là où le numéro et « Télécharger l'app » apparaissent —, et
          la navigation complète à partir de `lg` seulement : entre 768 et
          1024 px, elle ne tenait déjà pas. */}
      {/* Menu flottant (21/10/2026, modèle « Folio ») : une barre arrondie posée
          sur la page, plutôt qu'un bandeau collé au bord. */}
      <div className="relative mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-2xl border border-line bg-surface/85 px-4 py-2.5 shadow-[0_8px_24px_-16px_rgba(16,24,40,0.25)] backdrop-blur-md sm:px-5 xl:max-w-7xl">
        <Link href="/" className="flex items-center gap-2.5" aria-label="NØDE OS — accueil">
          <NodeMark className="size-7" />
          <span className="text-[15px] font-semibold tracking-tight">
            NØDE
            <span className="font-normal text-ink-faint">/OS</span>
          </span>
        </Link>

        {/* ── Navigation de bureau ──────────────────────────────────────── */}
        <div ref={zone} className="hidden items-center gap-1 lg:flex">
          <div {...survol("logiciels")}>
            <BoutonDeMenu panneau="logiciels" ouvert={ouvert} onActiver={activer("logiciels")}>
              Logiciels
            </BoutonDeMenu>

            {ouvert === "logiciels" ? (
              <div
                id="menu-logiciels"
                className="animate-pop absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl border border-line bg-canvas shadow-[var(--shadow-carte-hover)]"
              >
                <GrilleDeFond />
                <div className="relative mx-auto grid max-w-6xl gap-8 px-6 py-7 lg:grid-cols-[1fr_16rem]">
                  <div>
                    <p className="text-[12px] text-ink-faint">
                      {logiciels.length} logiciels, une seule base
                    </p>
                    <ul className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
                      {logiciels.map((l) => {
                        const Icone = ICONES_LOGICIELS[l.id];
                        return (
                          <li key={l.id}>
                            <Link
                              href={`/logiciels/${l.id}`}
                              onClick={() => setOuvert(null)}
                              className="group flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-surface-2"
                            >
                              <span
                                className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg text-white ${degradeDe(l.id)}`}
                              >
                                {Icone ? <Icone className="size-4" strokeWidth={2} /> : null}
                              </span>
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-medium text-ink">
                                  {l.nom}
                                </span>
                                <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">
                                  {l.accroche}
                                </span>
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                    <Link
                      href="/logiciels"
                      onClick={() => setOuvert(null)}
                      className="mt-3 inline-flex items-center gap-1.5 px-2.5 text-[13px] font-medium text-ink transition-colors hover:text-[var(--color-accent-strong)]"
                    >
                      Tous les logiciels, une page chacun
                      <ArrowRight className="size-3.5" />
                    </Link>
                    {/* NØDE CAD, à part (24/10/2026) : gratuit et indépendant de la
                        base, il ne se range pas parmi les logiciels de l'espace. */}
                    <Link
                      href="/cad"
                      onClick={() => setOuvert(null)}
                      className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-3 transition-colors hover:border-line-strong"
                    >
                      <MarqueNodeCad taille={32} fond="#0a0e18" id="marque-cad-menu" />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-x-2 text-[13.5px] font-medium text-ink">
                          NØDE CAD
                          <span className="whitespace-nowrap rounded-full bg-[var(--color-nuit)] px-1.5 py-px text-[10px] font-medium text-white">
                            Gratuit
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">{ACCROCHE_NODE_CAD}</span>
                      </span>
                      <ArrowRight className="ml-auto size-3.5 shrink-0 text-ink-faint" />
                    </Link>
                  </div>

                  <div className="flex flex-col gap-4 border-t border-line pt-5 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0">
                    <div>
                      <p data-grid-avoid className="text-[12px] text-ink-faint">
                        Le socle, pour tous
                      </p>
                      <ul className="mt-2.5 space-y-1.5 text-[13px] text-ink-muted">
                        {SOCLE_MENU.map((s) => (
                          <li key={s.libelle}>
                            <a
                              data-grid-avoid
                              href={s.href}
                              onClick={() => setOuvert(null)}
                              className="transition-colors hover:text-ink"
                            >
                              {s.libelle}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <a
                      href="/#systeme"
                      onClick={() => setOuvert(null)}
                      className="group mt-auto rounded-xl border border-line bg-surface-2 p-4 transition-colors hover:border-line-strong"
                    >
                      <p className="text-[13px] leading-snug text-ink">
                        Ces logiciels sont les composantes d&apos;un seul système, qui les
                        unifie.
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-[color-mix(in_oklab,var(--color-accent)_55%,white)]">
                        Découvrir le système
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </a>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div {...survol("metiers")}>
            <BoutonDeMenu panneau="metiers" ouvert={ouvert} onActiver={activer("metiers")}>
              Métiers
            </BoutonDeMenu>

            {ouvert === "metiers" ? (
              <div
                id="menu-metiers"
                className="animate-pop absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl border border-line bg-canvas shadow-[var(--shadow-carte-hover)]"
              >
                <GrilleDeFond />
                <div className="relative mx-auto grid max-w-6xl gap-8 px-6 py-7 lg:grid-cols-[1fr_16rem]">
                  <div>
                    <p className="text-[12px] text-ink-faint">
                      {nombreDeMetiers} métiers, un logiciel réglé pour chacun
                    </p>
                    <div className="mt-3 grid gap-x-6 gap-y-5 sm:grid-cols-2">
                      {familles.map((f) => (
                        <div key={f.libelle}>
                          <p className="px-2.5 text-[11.5px] font-medium text-ink-faint">{f.libelle}</p>
                          <ul className="mt-1 grid gap-0.5">
                            {f.metiers.map((m) => (
                              <li key={m.slug}>
                                <Link
                                  href={`/metiers/${m.slug}`}
                                  onClick={() => setOuvert(null)}
                                  className="group flex items-start gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface-2"
                                >
                                  <span className={`mt-0.5 size-8 ${TUILE_METIER}`}>{m.icone}</span>
                                  <span className="min-w-0">
                                    <span className="block text-[13.5px] font-medium text-ink">{m.libelle}</span>
                                    <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">
                                      {m.exemples}
                                    </span>
                                  </span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                    <Link
                      href="/metiers"
                      onClick={() => setOuvert(null)}
                      className="mt-3 inline-flex items-center gap-1.5 px-2.5 text-[13px] font-medium text-ink transition-colors hover:text-[var(--color-accent-strong)]"
                    >
                      Tous les métiers, une page chacun
                      <ArrowRight className="size-3.5" />
                    </Link>
                  </div>

                  {/* Les phrases de la page /metiers, pour ne rien promettre de plus. */}
                  <div className="flex flex-col gap-4 border-t border-line pt-5 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0">
                    <div>
                      <p data-grid-avoid className="text-[12px] text-ink-faint">
                        Réglé à l&apos;ouverture
                      </p>
                      <p data-grid-avoid className="mt-2.5 text-[13px] leading-relaxed text-ink-muted">
                        Vous choisissez votre métier : l&apos;ERP n&apos;affiche que vos écrans, avec vos
                        mots et vos chiffres.
                      </p>
                    </div>
                    <a
                      href="/#metiers"
                      onClick={() => setOuvert(null)}
                      className="group mt-auto rounded-xl border border-line bg-surface-2 p-4 transition-colors hover:border-line-strong"
                    >
                      <p className="text-[13px] leading-snug text-ink">
                        Votre métier n&apos;est pas dans la liste ? « Autre activité » ouvre tout
                        l&apos;ERP, sans rien retirer.
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-[color-mix(in_oklab,var(--color-accent)_55%,white)]">
                        Voir les usages par métier
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </a>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {SECTIONS.filter((s) => s.essentiel).map((s) => (
            <a
              key={s.href}
              href={s.href}
              className="whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
            >
              {s.libelle}
            </a>
          ))}
        </div>

        {/* ── Actions ───────────────────────────────────────────────────── */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* WhatsApp, l'application de bureau et la démo ont quitté la barre
              (21/10/2026) : ils restent au menu replié, au plan du site, et la
              démo a son bouton sous le titre de l'accueil. */}
          {/* Plus d'inscription ni de connexion (25/11/2026) : NØDE OS ne se
              vend plus en ligne, il s'installe chez le client après une démo. */}
          <Link
            href="/demo"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-accent-hover"
          >
            <span className="sm:hidden">Démo</span>
            <span className="hidden sm:inline">Réserver une démo</span>
          </Link>
          <button
            type="button"
            aria-label={tiroir ? "Fermer le menu" : "Ouvrir le menu"}
            aria-expanded={tiroir}
            onClick={() => setTiroir((v) => !v)}
            className="inline-flex size-9 items-center justify-center rounded-lg text-ink-muted transition-colors hover:text-ink lg:hidden"
          >
            {tiroir ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {/* ── Tiroir mobile ───────────────────────────────────────────────────
          Accroché SOUS l'en-tête (`top-full`), quelle que soit sa hauteur : une
          valeur fixe en pixels le faisait passer sous la barre dès que celle-ci
          était plus haute que prévu. `100%` dans la hauteur est celle de
          l'en-tête, le bloc conteneur du tiroir. */}
      {tiroir ? (
        <div className="animate-fade absolute inset-x-0 top-full z-40 h-[calc(100dvh-100%)] overflow-y-auto bg-canvas px-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] pt-4 lg:hidden">
          <nav aria-label="Sections">
            <ul className="divide-y divide-line">
              {[{ href: "/logiciels", libelle: "Logiciels" }, ...SECTIONS].map((s) => (
                <li key={s.href}>
                  <a
                    href={s.href}
                    onClick={() => setTiroir(false)}
                    className="block py-3.5 text-[16px] font-medium text-ink"
                  >
                    {s.libelle}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <p className="mt-6 text-[12px] text-ink-faint">Les {logiciels.length} logiciels</p>
          {/* `grid-cols-1` (minmax(0, 1fr)) : sans lui, la colonne implicite
              prenait la largeur des accroches sur une ligne, et le tiroir
              défilait de côté à 595 px sur un écran de 375 (vu le 23/10/2026). */}
          <ul className="mt-2 grid grid-cols-1 gap-1">
            {logiciels.map((l) => {
              const Icone = ICONES_LOGICIELS[l.id];
              return (
                <li key={l.id}>
                  <Link
                    href={`/logiciels/${l.id}`}
                    onClick={() => setTiroir(false)}
                    className="flex items-center gap-3 rounded-xl py-2.5"
                  >
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-lg text-white ${degradeDe(l.id)}`}
                    >
                      {Icone ? <Icone className="size-4" strokeWidth={2} /> : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-medium text-ink">{l.nom}</span>
                      <span className="block truncate text-[12px] text-ink-muted">{l.accroche}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="mt-6 text-[12px] text-ink-faint">Et à part, gratuit</p>
          <Link
            href="/cad"
            onClick={() => setTiroir(false)}
            className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5"
          >
            <MarqueNodeCad taille={32} fond="#0a0e18" id="marque-cad-tiroir" />
            <span className="min-w-0">
              <span className="block text-[14px] font-medium text-ink">NØDE CAD</span>
              <span className="block truncate text-[12px] text-ink-muted">{ACCROCHE_NODE_CAD}</span>
            </span>
          </Link>
          <div className="mt-6 grid gap-2">
            <Link
              href="/demo"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-[15px] font-semibold text-white"
            >
              <CalendarCheck className="size-4" />
              Réserver une démo
            </Link>
            <Link
              href="/installation"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-line px-4 py-3 text-[15px] font-medium text-ink"
            >
              L&apos;installation chez vous
              <ArrowRight className="size-4" />
            </Link>
            {telHref ? (
              <a
                href={telHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 py-2 text-[14px] text-ink-muted"
              >
                <WhatsAppIcon className="size-4" />
                {telephone} sur WhatsApp
              </a>
            ) : null}
          </div>
          {/* Les métiers, chacun vers sa page (23/10/2026) : deux colonnes, sans
              les exemples — au téléphone, le tiroir est déjà long. */}
          <p className="mt-6 text-[12px] text-ink-faint">Les {nombreDeMetiers} métiers</p>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
            {familles.flatMap((f) => f.metiers).map((m) => (
              <li key={m.slug}>
                <Link
                  href={`/metiers/${m.slug}`}
                  onClick={() => setTiroir(false)}
                  className="group flex items-center gap-2.5 rounded-xl py-2"
                >
                  <span className={`size-8 ${TUILE_METIER}`}>{m.icone}</span>
                  <span className="min-w-0 text-[13px] font-medium leading-snug text-ink">{m.libelle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </header>
    {/* La proposition d'échange, au deuxième clic (21/10/2026) : HORS de la
        barre, qui est collante et ferait d'elle un contexte d'empilement. */}
    <FenetreEchange />
    {/* L'attente entre deux pages (23/10/2026) : l'en-tête est sur toutes les pages publiques. */}
    <IndicateurNavigation />
    </>
  );
}

/**
 * ⚠️  À la souris, le survol a DÉJÀ ouvert le panneau quand le clic arrive :
 *     un clic qui bascule le refermait aussitôt (vu le 23/10/2026). Le clic de
 *     la souris ouvre donc sans refermer ; le clavier et le doigt basculent.
 */
function BoutonDeMenu({
  panneau,
  ouvert,
  onActiver,
  children,
}: {
  panneau: Panneau;
  ouvert: Panneau | null;
  onActiver: (souris: boolean) => void;
  children: ReactNode;
}) {
  const actif = ouvert === panneau;
  const souris = useRef(false);
  return (
    <button
      type="button"
      aria-expanded={actif}
      aria-controls={`menu-${panneau}`}
      onPointerDown={(e) => {
        souris.current = e.pointerType === "mouse";
      }}
      onClick={() => {
        onActiver(souris.current);
        souris.current = false;
      }}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] transition-colors ${
        actif ? "bg-surface-2 text-ink" : "text-ink-muted hover:text-ink"
      }`}
    >
      {children}
      <ChevronDown className={`size-3.5 transition-transform ${actif ? "rotate-180" : ""}`} />
    </button>
  );
}
