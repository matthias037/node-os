import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import { type PlanId, prixPremierSiegeCents, prixPlancherCents, tranchesAffichees } from "@/config/plans";
import { eurosDe, prixDEntreprise } from "@/lib/billing/grille";
import { LOGICIELS, type Logiciel } from "@/config/vitrine";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";

/**
 * Les briques communes aux pages publiques — l'accueil, la liste des logiciels,
 * la page de chaque logiciel.
 *
 * Écrites une fois pour que les trois pages restent une seule voix : même
 * chapeau, même mesure de titre, même bouton, même carte, même plan du site.
 * Aucune n'a d'état : ce sont des composants serveur.
 */

/**
 * Chapeau de section : quelques mots en petites capitales à chasse fixe, gris.
 *
 * 21/10/2026 (modèle « Folio ») : le repère d'une notice technique plutôt que
 * celui d'une publicité. Il reste gris — un seul rouge par écran, le bouton.
 */
export function Chapeau({ children, nuit = false }: { children: string; nuit?: boolean }) {
  return (
    <p
      // Sobre (20/10/2026) : un repère gris, plus le rouge au-dessus de chaque
      // titre, qui se répétait douze fois sur l'accueil.
      className={`font-mono text-[11.5px] font-medium uppercase tracking-[0.16em] ${nuit ? "text-[var(--color-nuit-ink)]" : "text-ink-faint"}`}
    >
      {children}
    </p>
  );
}

/**
 * L'en-tête d'une section.
 *
 * 21/10/2026 (modèle « Folio », demande de Matthias) : le titre À GAUCHE, la
 * phrase à DROITE sur un ordinateur — une page qu'on lit comme un document, et
 * non plus une suite de blocs centrés. Sur un téléphone, l'un sous l'autre.
 * Sans phrase, le titre occupe seul la largeur, toujours à gauche.
 */
export function EnTete({
  id,
  chapeau,
  titre,
  suite,
  texte,
  nuit = false,
  mesure = "grand",
  enfants,
}: {
  id: string;
  chapeau: string;
  titre: React.ReactNode;
  /** La seconde moitié du titre, en teinte atténuée. */
  suite?: React.ReactNode;
  texte?: React.ReactNode;
  nuit?: boolean;
  mesure?: "grand" | "moyen";
  /** Ce qui suit la phrase, sous elle (un lien, des pastilles). */
  enfants?: React.ReactNode;
}) {
  const aDroite = texte || enfants;
  return (
    <div className={`grid gap-x-16 gap-y-5 text-left ${aDroite ? "lg:grid-cols-[1.15fr_1fr] lg:items-end" : ""}`}>
      <div className="max-w-2xl">
        <Chapeau nuit={nuit}>{chapeau}</Chapeau>
        <Titre id={id} nuit={nuit} mesure={mesure}>
          {titre}
          {suite ? (
            <span className={`block ${nuit ? "text-[var(--color-nuit-ink)]" : "text-ink-muted"}`}>{suite}</span>
          ) : null}
        </Titre>
      </div>
      {aDroite ? (
        <div className="max-w-xl lg:pb-1.5">
          {texte ? (
            <p className={`text-[16px] leading-relaxed ${nuit ? "text-[var(--color-nuit-ink)]" : "text-ink-muted"}`}>
              {texte}
            </p>
          ) : null}
          <div className="[&>*]:!justify-start [&>*]:!text-left">{enfants}</div>
        </div>
      ) : null}
    </div>
  );
}

/** Titre de section : un H2 par section. Deux mesures, pour que la page respire. */
export function Titre({
  id,
  children,
  nuit = false,
  mesure = "grand",
  className = "",
}: {
  id: string;
  children: React.ReactNode;
  nuit?: boolean;
  mesure?: "grand" | "moyen";
  className?: string;
}) {
  const taille =
    mesure === "grand" ? "text-[clamp(2.1rem,4vw,3.1rem)]" : "text-[clamp(1.75rem,2.8vw,2.3rem)]";
  return (
    <h2
      id={id}
      className={`titre-romain mt-3 text-balance ${taille} leading-[1.05] ${
        nuit ? "text-white" : "text-ink"
      } ${className}`}
    >
      {children}
    </h2>
  );
}

/**
 * Bouton principal, partout le même : un seul geste à apprendre. Une pilule, le
 * libellé, puis une pastille ronde qui porte la flèche (modèle Hirael « USD
 * Halo », 21/10/2026, demande de Matthias).
 */
export function BoutonPrincipal({
  href,
  children,
  grand = false,
}: {
  href: string;
  children: React.ReactNode;
  grand?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-3 rounded-full bg-accent font-medium text-white transition-colors hover:bg-accent-hover ${
        grand ? "py-2 pl-7 pr-2 text-[16px]" : "py-1.5 pl-5 pr-1.5 text-[14px]"
      }`}
    >
      {children}
      <span className={`grid place-items-center rounded-full bg-white text-accent ${grand ? "size-10" : "size-8"}`}>
        <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

/** Le bouton d'à côté : la même pilule, en clair, pastille sombre. */
export function BoutonSecondaire({
  href,
  children,
  surSombre = false,
}: {
  href: string;
  children: React.ReactNode;
  surSombre?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-3 rounded-full py-2 pl-7 pr-2 text-[16px] font-medium transition-colors ${
        surSombre ? "bouton-creme" : "border border-line-strong bg-surface text-ink hover:bg-surface-2"
      }`}
    >
      {children}
      <span className="grid size-10 place-items-center rounded-full bg-ink text-white">
        <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

/**
 * Le prix d'un forfait, tel que la page l'affiche.
 *
 * Depuis le 29/09/2026 les prix sont DÉGRESSIFS : le montant affiché est celui
 * de la première personne, le plus élevé, et l'unité le dit. Annoncer le prix
 * le plus bas en gros serait promettre à une personne seule un tarif réservé
 * aux équipes.
 *
 * ⚠️  Au centime près — « 69,90 € », jamais « 70 € » : le prix en ,90 est voulu
 *     (sa demande du 18/10/2026), et l'arrondi annonçait un prix que la caisse
 *     ne facture pas.
 */
export function prixAffiche(id: PlanId): { montant: string; unite: string | null } {
  const cents = prixPremierSiegeCents(id);
  if (cents === null) return { montant: "Sur devis", unite: null };
  if (cents === 0) return { montant: "0 €", unite: "pour toujours" };
  // Essentiel (16/10/2026) : un prix pour l'entreprise, pas pour une personne.
  if (prixDEntreprise(tranchesAffichees(id))) return { montant: eurosDe(cents), unite: "par mois pour l'entreprise" };
  return { montant: eurosDe(cents), unite: "par mois pour la 1re personne" };
}

/**
 * « de 39 € à 28 € » : la fourchette par personne et par mois d'un forfait
 * payant, bornée à son plafond de places. `null` pour le gratuit et le sur-devis.
 */
export function fourchetteAffichee(id: PlanId): string | null {
  const haut = prixPremierSiegeCents(id);
  const bas = prixPlancherCents(id);
  if (haut === null || bas === null || haut === 0) return null;
  // Pas de fourchette « de 10 € à 0 € » pour un prix d'entreprise : il n'y en a
  // pas, il n'y a qu'un prix — que `prixAffiche` dit.
  if (prixDEntreprise(tranchesAffichees(id))) return null;
  return haut === bas ? eurosDe(haut) : `de ${eurosDe(haut)} à ${eurosDe(bas)}`;
}

/**
 * La carte d'un logiciel : tuile aux couleurs du produit, nom, phrase, forfait.
 *
 * `href` décide où elle mène — l'article de la page d'accueil (`#crm`) ou la
 * page dédiée (`/logiciels/crm`). La carte ne le sait pas, et n'a pas à le
 * savoir.
 */
export function CarteLogiciel({
  logiciel,
  href,
  libelle = "Voir le logiciel",
}: {
  logiciel: Logiciel;
  href: string;
  libelle?: string;
}) {
  const Icone = ICONES_LOGICIELS[logiciel.id] ?? FileText;
  const Balise = href.startsWith("#") ? "a" : Link;
  return (
    <div className="group relative h-full">
      <div
        aria-hidden
        className={`pointer-events-none absolute -inset-1 rounded-[1.25rem] opacity-0 blur-xl transition-opacity duration-300 group-hover:opacity-20 ${degradeDe(logiciel.id)}`}
      />
      <Balise
        href={href}
        className="relative flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-carte)] transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-1 hover:border-line-strong hover:shadow-[var(--shadow-carte-hover)]"
      >
        <div className="flex items-start justify-between gap-3">
          <span
            className={`grid size-11 place-items-center rounded-xl text-white transition-transform duration-300 group-hover:scale-[1.06] ${degradeDe(logiciel.id)}`}
          >
            <Icone className="size-6" />
          </span>
        </div>
        <h3 className="mt-4 text-[16px] font-semibold tracking-tight text-ink">{logiciel.nom}</h3>
        <p className="mt-1.5 flex-1 text-[13.5px] leading-relaxed text-ink-muted">{logiciel.accroche}</p>
        <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)]">
          {libelle}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </Balise>
    </div>
  );
}

/**
 * Le plan du site, au pied de chaque page publique.
 *
 * Les logiciels y mènent à leur page dédiée : c'est ce qui les relie entre
 * elles, pour le lecteur comme pour les moteurs.
 */
export function PlanDuSite() {
  return (
    <nav aria-label="Plan du site" className="border-t border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <p className="text-[12px] font-semibold text-ink-faint">Les logiciels</p>
          <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px] text-ink-muted">
            {LOGICIELS.map((l) => (
              <li key={l.id}>
                <Link href={`/logiciels/${l.id}`} className="hover:text-ink">
                  {l.nom}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/logiciels" className="font-medium text-ink hover:text-[var(--color-accent-strong)]">
                Tous les logiciels
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <p className="text-[12px] font-semibold text-ink-faint">Le système</p>
          <ul className="mt-3 space-y-1.5 text-[13px] text-ink-muted">
            {[
              ["/#systeme", "Une base, aucune passerelle"],
              ["/#ia", "L'intelligence artificielle"],
              ["/#metiers", "Les métiers"],
              ["/#preuves", "Ce que vous pouvez vérifier"],
              ["/confiance", "Confiance et conformité — RGPD, AI Act"],
              ["/#formations", "Les formations"],
            ].map(([href, libelle]) => (
              <li key={href}>
                <Link href={href} className="hover:text-ink">
                  {libelle}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-[12px] font-semibold text-ink-faint">L&apos;offre</p>
          <ul className="mt-3 space-y-1.5 text-[13px] text-ink-muted">
            <li>
              <Link href="/installation" className="hover:text-ink">
                Installation chez vous
              </Link>
            </li>
            <li>
              <Link href="/#questions" className="hover:text-ink">
                Questions fréquentes
              </Link>
            </li>
            <li>
              <Link href="/demo" className="hover:text-ink">
                Réserver une démo
              </Link>
            </li>
            <li>
              <Link href="/telecharger" className="hover:text-ink">
                Application Mac et Windows
              </Link>
            </li>
            <li>
              <Link href="/nouveautes" className="hover:text-ink">
                Nouveautés
              </Link>
            </li>
            <li>
              <Link href="/guides" className="hover:text-ink">
                Guides
              </Link>
            </li>
            <li>
              <Link href="/outils" className="hover:text-ink">
                Outils gratuits
              </Link>
            </li>
            <li>
              <Link href="/cad" className="hover:text-ink">
                NØDE CAD — CAO 3D gratuite
              </Link>
            </li>
            <li>
              <Link href="/metiers" className="hover:text-ink">
                Par métier
              </Link>
            </li>
            <li>
              <Link href="/facture-electronique" className="hover:text-ink">
                Facture électronique 2027
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </nav>
  );
}
