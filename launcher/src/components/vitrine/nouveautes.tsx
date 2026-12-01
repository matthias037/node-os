import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CircleUser,
  Compass,
  FileUp,
  GraduationCap,
  KeyRound,
  LifeBuoy,
  ListChecks,
  Mail,
  Monitor,
  Plug,
  Rocket,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tags,
  type LucideIcon,
} from "lucide-react";
import {
  TYPES_NOUVEAUTE,
  dateLisible,
  type ExtraitNouveaute,
  type IconeNouveaute,
  type Nouveaute,
  type TypeNouveaute,
} from "@/config/nouveautes";
import { LOGICIELS } from "@/config/vitrine";
import {
  EcranAffaires,
  EcranAutomatisation,
  EcranCompteRendu,
  EcranDevis,
  EcranEtude,
  EcranBorne,
  EcranFactureElectronique,
  EcranLignes,
  EcranMessagerie,
  EcranSequence,
  EcranTableauBord,
} from "@/components/vitrine/ecrans";
import { ICONES_LOGICIELS, degradeDe } from "@/components/vitrine/icones";
import { InscriptionNewsletter } from "@/components/rgpd/inscription-newsletter";

/**
 * Les briques du fil des nouveautés — la liste et la page d'une entrée.
 *
 * ── La couleur dit le TYPE, la tuile dit le LOGICIEL ────────────────────────
 *
 * Deux informations, deux canaux, jamais mêlés : la pastille (carmin pour une
 * nouveauté, vert pour une amélioration, ambre pour une actualité) se lit
 * avant le titre ; la tuile porte le dégradé du logiciel tel que le client le
 * retrouve sur son accueil (`degradeDe`, lu dans le catalogue). Une entrée qui
 * ne touche aucun logiciel prend la tuile de nuit de la vitrine : la charte
 * réserve les dégradés aux logiciels.
 */

const ICONES: Record<IconeNouveaute, LucideIcon> = {
  guide: BookOpen,
  visite: Compass,
  liste: ListChecks,
  cle: KeyRound,
  prise: Plug,
  prix: Tags,
  ordinateur: Monitor,
  recherche: Search,
  import: FileUp,
  profil: CircleUser,
  bouclier: ShieldCheck,
  formation: GraduationCap,
  telephone: Smartphone,
  aide: LifeBuoy,
  lancement: Rocket,
};

export const COULEURS_TYPE: Record<TypeNouveaute, string> = {
  nouveaute: "bg-[var(--color-accent-soft)] text-[var(--color-accent-strong)]",
  amelioration: "bg-[color-mix(in_oklab,var(--color-ok)_12%,white)] text-[var(--color-ok)]",
  actualite: "bg-[color-mix(in_oklab,var(--color-warn)_13%,white)] text-[var(--color-warn)]",
};

const POINTS_TYPE: Record<TypeNouveaute, string> = {
  nouveaute: "bg-[var(--color-accent)]",
  amelioration: "bg-[var(--color-ok)]",
  actualite: "bg-[var(--color-warn)]",
};

export function nomDuLogiciel(id: string | undefined): string | null {
  return LOGICIELS.find((l) => l.id === id)?.nom ?? null;
}

export function PastilleType({ type }: { type: TypeNouveaute }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${COULEURS_TYPE[type]}`}
    >
      <span aria-hidden className={`size-1.5 rounded-full ${POINTS_TYPE[type]}`} />
      {TYPES_NOUVEAUTE[type].libelle}
    </span>
  );
}

export function TuileNouveaute({ entree, grande = false }: { entree: Nouveaute; grande?: boolean }) {
  const Icone =
    (entree.logiciel ? ICONES_LOGICIELS[entree.logiciel] : undefined) ??
    (entree.icone ? ICONES[entree.icone] : undefined) ??
    (entree.type === "actualite" ? Mail : Sparkles);
  const fond = entree.logiciel ? degradeDe(entree.logiciel) : "bg-[var(--color-nuit)]";
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center text-white transition-transform duration-300 group-hover:scale-[1.06] ${fond} ${
        grande ? "size-14 rounded-2xl" : "size-11 rounded-xl"
      }`}
    >
      <Icone className={grande ? "size-6" : "size-5"} strokeWidth={2} />
    </span>
  );
}

/** La petite tuile d'un logiciel, dans les puces du filtre. `null` : le système. */
export function PuceLogiciel({ id }: { id: string | null }) {
  const Icone = (id ? ICONES_LOGICIELS[id] : undefined) ?? Sparkles;
  return (
    <span
      aria-hidden
      className={`grid size-6 shrink-0 place-items-center rounded-full text-white ${id ? degradeDe(id) : "bg-[var(--color-nuit)]"}`}
    >
      <Icone className="size-3.5" strokeWidth={2} />
    </span>
  );
}

export function CarteNouveaute({ entree }: { entree: Nouveaute }) {
  const logiciel = nomDuLogiciel(entree.logiciel);
  return (
    <Link
      href={`/nouveautes/${entree.slug}`}
      className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-carte)] transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-1 hover:border-line-strong hover:shadow-[var(--shadow-carte-hover)]"
    >
      <div className="flex items-start justify-between gap-3">
        <TuileNouveaute entree={entree} />
        <PastilleType type={entree.type} />
      </div>
      <p className="mt-4 text-[12px] text-ink-faint">
        <time dateTime={entree.date}>{dateLisible(entree.date)}</time>
        {logiciel ? <> · {logiciel}</> : null}
      </p>
      <h3 className="mt-1 text-[16px] font-semibold leading-snug tracking-tight text-ink">{entree.titre}</h3>
      <p className="mt-2 flex-1 text-[13.5px] leading-relaxed text-ink-muted">{entree.resume}</p>
      <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent-strong)]">
        Lire
        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

/**
 * « Recevoir les nouveautés » : l'inscription à la lettre d'information qui
 * existe déjà (`/api/newsletter`, liste d'opt-in `newsletter_abonnes`), pas une
 * seconde liste. Le consentement reste un acte à part, case décochée.
 */
export function BlocRecevoir({ id }: { id: string }) {
  return (
    <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white" aria-labelledby={id}>
      <div aria-hidden className="halo-carmin absolute inset-0 opacity-50" />
      <div className="relative mx-auto grid max-w-6xl gap-8 px-5 py-14 sm:px-6 sm:py-16 lg:grid-cols-[1fr_1.1fr] lg:items-center">
        <div>
          <span className="grid size-12 place-items-center rounded-2xl bg-[var(--color-accent)] text-white">
            <Mail className="size-5" />
          </span>
          <h2 id={id} className="mt-4 text-[clamp(1.6rem,2.6vw,2.1rem)] font-medium leading-[1.1] tracking-[-0.03em]">
            Recevoir les nouveautés
          </h2>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-[var(--color-nuit-ink)]">
            Quelques e-mails par an, quand il y a du neuf. Désinscription en un clic.
          </p>
        </div>
        <div className="rounded-2xl bg-surface p-5 text-ink sm:p-6">
          <InscriptionNewsletter titre="Recevoir les nouveautés" grand />
        </div>
      </div>
    </section>
  );
}

const EXTRAITS: Record<ExtraitNouveaute, (p: { className?: string }) => React.ReactNode> = {
  devis: EcranDevis,
  lignes: EcranLignes,
  tableau: EcranTableauBord,
  affaires: EcranAffaires,
  messagerie: EcranMessagerie,
  "compte-rendu": EcranCompteRendu,
  automatisation: EcranAutomatisation,
  etude: EcranEtude,
  sequence: EcranSequence,
  borne: EcranBorne,
  "facture-electronique": EcranFactureElectronique,
};

/**
 * L'aperçu d'une entrée : un extrait de la vitrine, c'est-à-dire le dessin de
 * l'écran réel, rempli de données d'exemple — et la légende le dit. Une
 * capture d'un vrai espace montrerait les clients d'une entreprise.
 */
export function ApercuNouveaute({ extrait }: { extrait: ExtraitNouveaute }) {
  const Ecran = EXTRAITS[extrait];
  return (
    <figure className="mt-10">
      <div className="overflow-hidden rounded-2xl border border-line bg-[var(--color-nuit)] p-3 shadow-[var(--shadow-carte-hover)] sm:p-5">
        <div className="min-w-0 overflow-x-auto">
          <Ecran />
        </div>
      </div>
      <figcaption className="mt-2 text-[12px] text-ink-faint">
        Aperçu de l&apos;écran, avec des données d&apos;exemple.
      </figcaption>
    </figure>
  );
}
