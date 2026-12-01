import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { LOGICIELS } from "@/config/vitrine";
import { PLANS } from "@/config/plans";
import { Entete } from "@/components/vitrine/entete-publique";
import { BoutonPrincipal, PlanDuSite, Titre } from "@/components/vitrine/gabarit";
import { PiedLegal } from "@/components/rgpd/pied-legal";
import { RidgelineDither } from "@/components/ui/ridgeline-dither";
import { TAILLES_DE_REFERENCE, imageDesCretes } from "@/lib/vitrine/cretes-image";

/**
 * Les teintes des crêtes tramées (23/10/2026) : la famille de nuit, de la
 * brume — transparente, c'est le fond et son halo qui se voient — à la crête
 * la plus proche. Assez sombres pour que le titre blanc et le texte en
 * `--color-nuit-ink` gardent leur contraste au-dessus (brief § 5 : une
 * animation ne rend jamais un texte illisible).
 */
const CRETES_NUIT = ["#0a0e18", "#0e1422", "#121a2b", "#18223a", "#202c48", "#2a3858", "#36466a"] as const;

/**
 * Le cadre des pages publiques secondaires — outils gratuits, métiers,
 * facture électronique (20/10/2026).
 *
 * Demande de l'éditeur : « garde la même DA qui existe déjà sur node-os.fr ».
 * Ces pages avaient d'abord leur propre en-tête et leurs propres cartes ;
 * elles reprennent désormais l'en-tête de l'accueil, le bandeau de nuit des
 * pages Logiciels, les sections et le plan du site. Les outils ne sont PAS
 * dans l'en-tête : ils vivent dans le plan du site, en bas (son choix).
 */
export function PagePublique({ children }: { children: React.ReactNode }) {
  const editeur = identiteEditeur();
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
        {children}
        <PlanDuSite />
      </main>
      <PiedLegal />
    </div>
  );
}

/** Le bandeau de nuit en tête de page, comme celui des pages Logiciels. */
export function BandeauNuit({
  fil,
  pastille,
  titre,
  texte,
  icone,
  enfants,
  cretes,
}: {
  /** Le fil d'Ariane, sans l'accueil. Le dernier élément est la page. */
  fil: { libelle: string; href?: string }[];
  pastille?: string;
  titre: string;
  texte?: string;
  /** Une tuile en dégradé au-dessus du titre (icône d'un métier). */
  icone?: React.ReactNode;
  enfants?: React.ReactNode;
  /**
   * Des crêtes tramées dans la brume, au lieu de la grille fine (pages métier,
   * 23/10/2026). Le nombre choisit la chaîne : une page, un relief.
   */
  cretes?: number;
}) {
  return (
    <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white">
      <div aria-hidden className="halo-carmin absolute inset-0 opacity-60" />
      {cretes === undefined ? (
        <div aria-hidden className="grille-fine absolute inset-0 text-[var(--color-nuit-faint)]" />
      ) : (
        // La chaîne occupe le bas du bandeau ; sa brume s'efface en montant vers le titre.
        // L'image fixe du serveur la montre dès le premier affichage, avant tout script.
        <RidgelineDither
          tones={CRETES_NUIT}
          seed={cretes}
          className="inset-x-0 bottom-0 top-[30%]"
          repli={<ImageDesCretes seed={cretes} />}
        />
      )}
      <div
        className={`relative mx-auto max-w-6xl px-5 pt-8 sm:px-6 sm:pt-10 ${cretes === undefined ? "pb-16 sm:pb-20" : "pb-28 sm:pb-36"}`}
      >
        <nav
          aria-label="Fil d'Ariane"
          className="flex flex-wrap items-center justify-center gap-1.5 text-[13px] text-[var(--color-nuit-faint)]"
        >
          <Link href="/" className="transition-colors hover:text-white">
            Accueil
          </Link>
          {fil.map((f) => (
            <span key={f.libelle} className="inline-flex items-center gap-1.5">
              <ChevronRight className="size-3.5" />
              {f.href ? (
                <Link href={f.href} className="transition-colors hover:text-white">
                  {f.libelle}
                </Link>
              ) : (
                <span className="text-[var(--color-nuit-ink)]">{f.libelle}</span>
              )}
            </span>
          ))}
        </nav>

        <div className="mx-auto mt-10 max-w-4xl text-center">
          <div className="animate-rise flex flex-col items-center gap-4" style={{ ["--delay" as string]: "0ms" }}>
            {icone}
            {pastille ? (
              <span className="rounded-full border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-3 py-1 text-[12px] font-medium text-[var(--color-nuit-ink)]">
                {pastille}
              </span>
            ) : null}
          </div>
          <h1
            className="animate-rise mx-auto mt-6 text-balance text-[clamp(2.2rem,4.6vw,3.5rem)] font-medium leading-[1.05] tracking-[-0.035em]"
            style={{ ["--delay" as string]: "80ms" }}
          >
            {titre}
          </h1>
          {texte ? (
            <p
              className="animate-rise mx-auto mt-5 max-w-2xl text-[17px] leading-relaxed text-[var(--color-nuit-ink)]"
              style={{ ["--delay" as string]: "140ms" }}
            >
              {texte}
            </p>
          ) : null}
          {enfants ? (
            <div className="animate-rise mt-8" style={{ ["--delay" as string]: "200ms" }}>
              {enfants}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Le bouton secondaire sur fond de nuit, celui des pages Logiciels. */
export function BoutonNuit({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-6 py-4 text-[15px] font-medium text-white transition-colors hover:bg-[var(--color-nuit-2)]"
    >
      {children}
    </Link>
  );
}

/** La conclusion de nuit, en bas de page, comme celle de la liste des logiciels. */
/**
 * Les crêtes au repos, en image : une pour l'ordinateur, une pour le téléphone,
 * étirées sur la zone du canvas (la chaîne est tirée en coordonnées relatives :
 * même silhouette à toute taille). Masquées dès que le canvas a peint.
 */
function ImageDesCretes({ seed }: { seed: number }) {
  const ordinateur = imageDesCretes({ seed, tones: CRETES_NUIT, ...TAILLES_DE_REFERENCE.ordinateur });
  const telephone = imageDesCretes({ seed, tones: CRETES_NUIT, ...TAILLES_DE_REFERENCE.telephone });
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- image calculée, déjà en données */}
      <img src={ordinateur} alt="" className="hidden size-full [image-rendering:pixelated] md:block" />
      {/* eslint-disable-next-line @next/next/no-img-element -- image calculée, déjà en données */}
      <img src={telephone} alt="" className="size-full [image-rendering:pixelated] md:hidden" />
    </>
  );
}

export function ConclusionNuit({
  id,
  titre,
  texte,
  cretes,
}: {
  id: string;
  titre: string;
  texte: string;
  /** Les crêtes tramées, comme sur le bandeau du haut. */
  cretes?: number;
}) {
  return (
    <section className="relative overflow-hidden bg-[var(--color-nuit)] text-white" aria-labelledby={id}>
      <div aria-hidden className="halo-carmin absolute inset-0 opacity-50" />
      {cretes === undefined ? null : (
        <RidgelineDither tones={CRETES_NUIT} seed={cretes} ridges={4} className="inset-x-0 bottom-0 top-[15%]" />
      )}
      <div className="relative mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
        <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
          <div>
            <Titre id={id} nuit mesure="moyen">
              {titre}
            </Titre>
            <p className="mt-3 max-w-lg text-[15px] text-[var(--color-nuit-ink)]">{texte}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <BoutonPrincipal href="/demo" grand>
              Réserver une démo
            </BoutonPrincipal>
            <BoutonNuit href="/installation">L&apos;installation chez vous</BoutonNuit>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Les questions fréquentes, dans la voix des pages Logiciels. */
export function QuestionsFrequentes({ questions }: { questions: { q: string; r: string }[] }) {
  return (
    <ul className="mx-auto mt-10 max-w-3xl divide-y divide-line rounded-2xl border border-line bg-surface">
      {questions.map((q) => (
        <li key={q.q}>
          <details className="group px-6 py-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15.5px] font-medium text-ink">
              {q.q}
              <span aria-hidden className="text-ink-faint transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">{q.r}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}
