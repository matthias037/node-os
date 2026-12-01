"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BellRing, CalendarClock, CloudOff, Compass, Handshake, Landmark, RefreshCw, SearchX, SlidersHorizontal, Sparkles } from "lucide-react";

import { CarteDAnnonce, type AnnonceAffichee, type EtatDeCarte } from "@/components/crm/marches/annonce-carte";
import { CarteExpliquee } from "@/components/crm/marches/carte-expliquee";
import { MetierEnClair } from "@/components/crm/marches/metier-en-clair";
import { QuiGagne } from "@/components/crm/marches/qui-gagne";
import { ReglageDuTri } from "@/components/crm/marches/reglage-du-tri";
import { Button } from "@/components/erp/button";
import { SkeletonStats } from "@/components/erp/skeleton";
import { StatTile } from "@/components/erp/stat-tile";
import { Pastille, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { preparerEcritures } from "@/lib/erp/api";
import { heureDeLecture, metiersEnClair, zoneEnClair } from "@/lib/marches/affichage";
import { rangDeLAvis } from "@/lib/marches/fiche-type";
import { MOTIFS_EN_CLAIR, type MotifAffiche } from "@/lib/marches/pastille";
import { LIBELLES_DES_TYPES, type ProfilMarches } from "@/lib/marches/profil";
import { demanderResume, enregistrerDecision, reserveDuSuivi, suivreLeMarche } from "@/lib/marches/gestes";
import { trier, type OrdreDeTri } from "@/lib/marches/tri";
import { signalerMarchesVus } from "@/lib/marches/use-nouveautes";

export type Vue = "pour-vous" | "suivies" | "ecartees";

/** Un marché suivi qui a bougé depuis la dernière visite : de quoi le nommer et y mener. */
export interface BougeAffiche {
  annonce: string;
  affaire: string | null;
  motif: MotifAffiche;
  /** Quand la veille l'a vu bouger (ISO). */
  le: string;
  /** L'objet du marché ; vide quand le BOAMP ne l'a pas rendu. */
  objet: string;
}

/** Ce que rend `GET /api/crm/marches`. */
export interface DonneesDesMarches {
  vue: Vue;
  profil: ProfilMarches;
  regle: boolean;
  deduit: { metiersDApres: "naf" | "nom" | null; departementDuSiege: string | null } | null;
  aRegler: boolean;
  dirigeant: boolean;
  annonces: AnnonceAffichee[];
  resume: { total: number; cetteSemaine: number };
  total: number;
  tronque: boolean;
  lueLe: number;
  compte: { suivies: number; ecartees: number };
  /** La veille est ouverte à cet espace : les dates sont celles que les rectificatifs laissent. Absente : rien de ce qui suit. */
  veille?: boolean;
  /** Faux quand les rectificatifs n'ont pas pu être lus : la liste est alors celle des avis d'origine. */
  suitesLues?: boolean;
  /** La personne n'était jamais venue : tout serait « nouveau », rien n'est donc marqué. */
  premiere?: boolean;
  nouveaux?: string[];
  bouges?: BougeAffiche[];
  /**
   * L'assistant est ouvert à cet espace : chaque marché peut porter sa fiche et l'avis « votre métier ? ». `manquants` :
   * ce qui lui reste à écrire pour cette liste ; `metier` : la phrase du Dirigeant. `null` ou absent : pas d'assistant.
   */
  assistant?: { manquants: number; metier: string } | null;
}

export type Phase = { phase: "chargement" } | { phase: "panne"; sature: boolean } | { phase: "pret"; d: DonneesDesMarches };

/** Le prix d'un résumé, tel que la route le facture (`CREDITS_RESUME`). */
const COUT_DU_RESUME = 2;

/** Une fiche s'écrit en trois secondes, trois à la fois : douze secondes entre deux relectures, huit relectures au plus. */
const DELAI_DE_RELECTURE_MS = 12_000;
const RELECTURES_MAX = 8;

const ONGLETS: { vue: Vue; libelle: string }[] = [
  { vue: "pour-vous", libelle: "Pour vous" },
  { vue: "suivies", libelle: "Suivis" },
  { vue: "ecartees", libelle: "Écartés" },
];

const ORDRES: { ordre: OrdreDeTri; libelle: string }[] = [
  { ordre: "pertinence", libelle: "Les plus proches de votre métier" },
  { ordre: "echeance", libelle: "Ceux qui ferment d'abord" },
  { ordre: "parution", libelle: "Les plus récents" },
];

/** D'où vient le tri, en une ligne : réglé, ou déduit — et de quoi. */
function origineDuTri(d: DonneesDesMarches): string {
  if (d.regle) return "Réglé par le Dirigeant";
  if (d.deduit?.metiersDApres === "naf") return "Déduit de votre code d'activité";
  if (d.deduit?.metiersDApres === "nom") return "Déduit du nom de votre entreprise";
  return "Pas encore réglé";
}

/**
 * L'écran, sans ses appels : ce que la planche de charte monte avec des
 * données inventées, et ce que `MarchesPublics` nourrit avec les vraies.
 */
export function VueDesMarches({
  etat,
  vue,
  cartes,
  reglage,
  gagnants,
  nouveaux,
  bouges = [],
  surVue,
  surRecharger,
  surReglage,
  surEnregistre,
  surRetourAuDeduit,
  surMetier,
  surSuivre,
  surResumer,
  surEcarter,
  surRetablir,
}: {
  etat: Phase;
  vue: Vue;
  cartes: Record<string, EtatDeCarte>;
  reglage: boolean;
  /** « Qui gagne » : les résultats de marchés de vos métiers. Monté quand son onglet s'ouvre, pas avant. */
  gagnants?: React.ReactNode;
  /** Les marchés parus depuis la dernière visite — retenus le temps de CETTE visite : le serveur, lui, les tient déjà pour vus. */
  nouveaux?: ReadonlySet<string>;
  /** Les marchés suivis qui ont bougé depuis la dernière visite. */
  bouges?: readonly BougeAffiche[];
  surVue: (v: Vue) => void;
  surRecharger: () => void;
  surReglage: (ouvert: boolean) => void;
  surEnregistre: (profil: ProfilMarches) => Promise<string | null>;
  surRetourAuDeduit: () => Promise<void>;
  /** Enregistre la phrase « votre métier » ; rend un message si elle est refusée. Absente : pas d'assistant sur cette page. */
  surMetier?: (phrase: string) => Promise<string | null>;
  surSuivre: (a: AnnonceAffichee) => void;
  surResumer: (a: AnnonceAffichee) => void;
  surEcarter: (a: AnnonceAffichee) => void;
  surRetablir: (a: AnnonceAffichee) => void;
}) {
  const [ordre, setOrdre] = useState<OrdreDeTri>("pertinence");
  // Le quatrième onglet ne montre pas des marchés ouverts mais leurs résultats : il prend la place de la liste.
  const [quiGagne, setQuiGagne] = useState(false);
  const d = etat.phase === "pret" ? etat.d : null;
  const peutRegler = Boolean(d?.dirigeant);

  const entete = (
    <PageHeader
      title="Marchés publics"
      description="Les appels d'offres ouverts, triés d'après votre métier."
      action={
        peutRegler && !reglage ? (
          <Button icon={SlidersHorizontal} onClick={() => surReglage(true)}>
            Régler le tri
          </Button>
        ) : undefined
      }
    />
  );

  if (etat.phase === "chargement") {
    return (
      <div className="space-y-6">
        {entete}
        <SkeletonStats count={3} />
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl border border-line bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (etat.phase === "panne" || !d) {
    return (
      <div className="space-y-6">
        {entete}
        <EmptyState
          icon={CloudOff}
          title="Le BOAMP ne répond pas"
          description={
            etat.phase === "panne" && etat.sature
              ? "Le service public qui publie les marchés refuse les demandes pour l'instant. Réessayez dans quelques minutes."
              : "C'est le service public qui publie les marchés. Réessayez dans quelques minutes : rien n'est perdu de ce que vous suivez."
          }
          action={
            <Button icon={RefreshCw} onClick={surRecharger}>
              Réessayer
            </Button>
          }
        />
      </div>
    );
  }

  // ── Un panneau à la fois : le réglage prend la place de la liste ──────────
  if (reglage && d.dirigeant) {
    return (
      <div className="space-y-6">
        {entete}
        {/* Dit à part du tri, et enregistré à part : ce que les cases du BOAMP ne savent pas dire. */}
        {d.assistant && surMetier ? <MetierEnClair initial={d.assistant.metier} surEnregistre={surMetier} /> : null}
        <ReglageDuTri initial={d.profil} regle={d.regle} surEnregistre={surEnregistre} surRetourAuDeduit={surRetourAuDeduit} surFerme={() => surReglage(false)} />
      </div>
    );
  }

  const typesRestreints = d.profil.types.length > 0 ? d.profil.types.map((t) => LIBELLES_DES_TYPES[t]).join(", ") : "";
  const tries = trier(d.annonces, vue === "pour-vous" ? ordre : "echeance") as AnnonceAffichee[];
  // Là où l'assistant juge : dans l'ordre « les plus proches de votre métier », ce qu'il dit être le métier passe devant,
  // ce qui ne l'est pas à la fin. Le tri est stable : à avis égal, l'ordre d'avant reste.
  const visibles = d.assistant && vue === "pour-vous" && ordre === "pertinence" ? [...tries].sort((a, b) => rangDeLAvis(a.pertinence) - rangDeLAvis(b.pertinence)) : tries;
  const estNouveau = (a: AnnonceAffichee): boolean => vue === "pour-vous" && Boolean(nouveaux?.has(a.id));
  const nbNouveaux = visibles.filter(estNouveau).length;
  // Dans l'ordre d'arrivée (« les plus proches de votre métier »), les nouveaux passent devant : c'est pour eux qu'on est venu.
  const groupes = nbNouveaux > 0 && nbNouveaux < visibles.length && ordre === "pertinence";
  const carte = (a: AnnonceAffichee) =>
    d.assistant ? (
      <CarteExpliquee key={a.id} annonce={a} etat={cartes[a.id] ?? {}} vue={vue} nouveau={estNouveau(a)} surSuivre={() => surSuivre(a)} surEcarter={() => surEcarter(a)} surRetablir={() => surRetablir(a)} />
    ) : (
    <CarteDAnnonce
      key={a.id}
      annonce={a}
      etat={cartes[a.id] ?? {}}
      vue={vue}
      nouveau={estNouveau(a)}
      coutDuResume={COUT_DU_RESUME}
      surSuivre={() => surSuivre(a)}
      surResumer={() => surResumer(a)}
      surEcarter={() => surEcarter(a)}
      surRetablir={() => surRetablir(a)}
    />
    );

  return (
    <div className="space-y-6">
      {entete}

      {bouges.length > 0 ? <MarchesQuiOntBouge bouges={bouges} /> : null}

      {/* ── Le tri, dit en clair : ce qui est proposé, et pourquoi ── */}
      <div className="animate-rise flex flex-wrap items-center gap-3.5 rounded-2xl border border-line bg-surface px-4 py-3.5 sm:px-5">
        <TuileDegrade degrade="bg-gradient-to-br from-sky-400 to-indigo-600" icone={Landmark} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{metiersEnClair(d.profil.descripteurs)}</p>
          <p className="truncate text-[13px] text-ink-muted">{`${zoneEnClair(d.profil.departements)}${typesRestreints ? ` · ${typesRestreints}` : ""}`}</p>
        </div>
        {/* Sous le texte sur un téléphone : à côté, elle l'écraserait à trois lettres. */}
        <div className="w-full sm:w-auto">
          <Pastille ton={d.regle ? "ok" : d.aRegler ? "attention" : "info"}>{origineDuTri(d)}</Pastille>
        </div>
      </div>

      {/* L'assistant : ce qu'il est en train d'écrire, ou ce qu'il lui manque pour bien juger. Une ligne, jamais deux. */}
      {d.assistant && !d.aRegler && !quiGagne ? (
        d.assistant.manquants > 0 ? (
          <p role="status" className="animate-fade flex items-center gap-2.5 rounded-xl bg-accent-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-accent-strong">
            <Sparkles className="size-4 shrink-0 animate-pulse" />
            {`L'assistant explique ${d.assistant.manquants > 1 ? `${d.assistant.manquants} marchés` : "un marché"} : la liste se complète toute seule.`}
          </p>
        ) : !d.assistant.metier && d.dirigeant ? (
          <div className="animate-fade flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-surface-2 px-3.5 py-2.5">
            <Sparkles className="size-4 shrink-0 text-accent" />
            <p className="min-w-0 flex-1 basis-56 text-[13px] leading-relaxed text-ink-muted">Dites votre métier en une phrase : l&apos;assistant dira mieux quels marchés sont les vôtres.</p>
            <Button onClick={() => surReglage(true)}>Dire mon métier</Button>
          </div>
        ) : null
      ) : null}

      {d.aRegler ? (
        <EmptyState
          icon={Compass}
          title="Dites-nous votre métier"
          description={
            d.dirigeant
              ? "Nous n'avons pas pu le déduire. Choisissez vos métiers et votre zone : la liste se remplit aussitôt."
              : "Le tri n'est pas encore réglé. Demandez à votre Dirigeant de choisir vos métiers et votre zone."
          }
          action={
            d.dirigeant ? (
              <Button variant="primary" icon={SlidersHorizontal} onClick={() => surReglage(true)}>
                Régler le tri
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Trois tuiles, et non la grille à quatre du kit : une case vide à droite se lirait comme un chiffre manquant. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {/* Chaque tuile dans une grille d'une case : elle prend la hauteur de sa voisine, même quand elle seule a un sous-titre. */}
            <div className="grid">
              <StatTile
                label="Marchés ouverts"
                value={String(vue === "pour-vous" ? d.resume.total : d.total)}
                hint={nbNouveaux > 0 ? `dont ${nbNouveaux} nouveau${nbNouveaux > 1 ? "x" : ""}` : undefined}
                icon={Landmark}
              />
            </div>
            <div className="grid">
              <StatTile label="Ferment cette semaine" value={String(d.resume.cetteSemaine)} icon={CalendarClock} tone={d.resume.cetteSemaine > 0 ? "warn" : "neutral"} />
            </div>
            <div className="col-span-2 grid sm:col-span-1">
              <StatTile label="Suivis" value={String(d.compte.suivies)} icon={Handshake} tone={d.compte.suivies > 0 ? "ok" : "neutral"} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Quatre onglets ne tiennent pas toujours sur un téléphone : ils défilent, ils ne se replient pas sur deux lignes. */}
            <div role="tablist" aria-label="Marchés à afficher" className="inline-flex max-w-full overflow-x-auto whitespace-nowrap rounded-xl border border-line bg-surface p-1">
              {ONGLETS.map((o) => {
                const n = o.vue === "suivies" ? d.compte.suivies : o.vue === "ecartees" ? d.compte.ecartees : null;
                const actif = !quiGagne && vue === o.vue;
                return (
                  <button
                    key={o.vue}
                    type="button"
                    role="tab"
                    aria-selected={actif}
                    onClick={() => {
                      setQuiGagne(false);
                      surVue(o.vue);
                    }}
                    className={`rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors duration-150 sm:px-3 ${actif ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:text-ink"}`}
                  >
                    {n === null ? o.libelle : `${o.libelle} · ${n}`}
                  </button>
                );
              })}
              {gagnants ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={quiGagne}
                  onClick={() => setQuiGagne(true)}
                  className={`rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors duration-150 sm:px-3 ${quiGagne ? "bg-accent-soft text-accent-strong" : "text-ink-muted hover:text-ink"}`}
                >
                  Qui gagne
                </button>
              ) : null}
            </div>
            {!quiGagne && vue === "pour-vous" && d.annonces.length > 1 ? (
              <label className="flex items-center gap-2 text-[13px] text-ink-muted">
                <span className="hidden sm:inline">D&apos;abord</span>
                <select
                  value={ordre}
                  onChange={(e) => setOrdre(e.target.value as OrdreDeTri)}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                >
                  {ORDRES.map((o) => (
                    <option key={o.ordre} value={o.ordre}>
                      {o.libelle}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {d.tronque && vue === "pour-vous" && !quiGagne ? (
            <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-800">
              {`${d.total} marchés correspondent : seuls les 300 plus récents sont triés ici. Resserrez vos métiers ou votre zone pour ne rien manquer.`}
            </p>
          ) : null}

          {/* Les rectificatifs n'ont pas pu être lus : la liste est celle des avis d'origine, et il faut le savoir. */}
          {d.veille && d.suitesLues === false && !quiGagne ? (
            <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-800">
              Les avis rectificatifs n&apos;ont pas pu être lus : vérifiez les dates limites sur les avis officiels.
            </p>
          ) : null}

          {quiGagne ? (
            gagnants
          ) : visibles.length === 0 ? (
            vue === "pour-vous" ? (
              <EmptyState
                icon={SearchX}
                title="Aucun marché ouvert pour vos métiers"
                description="Rien dans votre zone aujourd'hui. De nouvelles annonces paraissent chaque jour ; vous pouvez aussi élargir la zone."
                action={
                  d.dirigeant ? (
                    <Button icon={SlidersHorizontal} onClick={() => surReglage(true)}>
                      Élargir la zone
                    </Button>
                  ) : undefined
                }
              />
            ) : vue === "suivies" ? (
              <EmptyState
                icon={Handshake}
                title="Aucun marché suivi"
                description={`« Suivre » un marché en fait une affaire du CRM, avec sa date limite de réponse.${d.veille ? " Si l'acheteur la change, l'affaire suit." : ""}`}
              />
            ) : (
              <EmptyState icon={SearchX} title="Aucun marché écarté" description="Ce que vous écartez disparaît de la liste de toute l'équipe, et se retrouve ici." />
            )
          ) : groupes ? (
            <>
              <div className="space-y-3">
                <TitreDeGroupe>{`Depuis votre dernière visite · ${nbNouveaux}`}</TitreDeGroupe>
                {visibles.filter(estNouveau).map(carte)}
              </div>
              <div className="space-y-3">
                <TitreDeGroupe>Déjà vus</TitreDeGroupe>
                {visibles.filter((a) => !estNouveau(a)).map(carte)}
              </div>
            </>
          ) : (
            <div className="space-y-3">{visibles.map(carte)}</div>
          )}
        </>
      )}

      {/* La licence ouverte demande de dire d'où viennent les données, et de quand. */}
      <p className="text-center text-[11px] leading-relaxed text-ink-faint">
        {`Source : BOAMP, Bulletin officiel des annonces de marchés publics (DILA), licence ouverte. Lu à ${heureDeLecture(d.lueLe)}.`}
      </p>
    </div>
  );
}

const TitreDeGroupe = ({ children }: { children: React.ReactNode }) => <h3 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{children}</h3>;

const BOUGES_MONTRES = 3;

/**
 * Les marchés suivis qui ont bougé depuis la dernière visite — la première
 * chose à lire : une date repoussée change le planning de la semaine.
 *
 * Chaque ligne mène au dossier, qui dit ce qui a changé. L'affaire, elle, a
 * déjà suivi : son échéance et ses relances sont recalées, une note l'explique.
 */
function MarchesQuiOntBouge({ bouges }: { bouges: readonly BougeAffiche[] }) {
  const reste = bouges.length - BOUGES_MONTRES;
  return (
    <section aria-label="Marchés suivis qui ont bougé" className="animate-rise rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:px-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
        <BellRing className="size-4 shrink-0" />
        {bouges.length > 1 ? `${bouges.length} marchés que vous suivez ont bougé` : "Un marché que vous suivez a bougé"}
      </h3>
      <ul className="mt-2 space-y-1">
        {bouges.slice(0, BOUGES_MONTRES).map((b) => (
          <li key={b.annonce}>
            <Link
              href={`/crm/marches/${encodeURIComponent(b.annonce)}`}
              className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-amber-900 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
            >
              {/* Deux lignes : sur un téléphone, une seule coupait justement ce qui a changé. */}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{b.objet || `Avis n° ${b.annonce}`}</span>
                <span className="block text-xs text-amber-800 first-letter:uppercase">{MOTIFS_EN_CLAIR[b.motif] ?? "avis modifié"}</span>
              </span>
              <ArrowRight className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
      {reste > 0 ? <p className="mt-1 px-2 text-xs text-amber-800">{`Et ${reste} autre${reste > 1 ? "s" : ""}, dans l'onglet « Suivis ».`}</p> : null}
    </section>
  );
}

const lire = async (reponse: Response): Promise<Record<string, unknown>> => ((await reponse.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
const messageDe = (err: unknown, defaut: string): string => (err instanceof Error && err.message ? err.message : defaut);

/** L'écran branché : il lit la liste, et fait les trois gestes. */
export function MarchesPublics() {
  const [vue, setVue] = useState<Vue>("pour-vous");
  const [etat, setEtat] = useState<Phase>({ phase: "chargement" });
  const [cartes, setCartes] = useState<Record<string, EtatDeCarte>>({});
  const [reglage, setReglage] = useState(false);
  // Ce qui était nouveau à l'arrivée le reste le temps de la visite : le serveur, lui, tient ces marchés pour vus dès
  // la première lecture, et la suivante (un changement d'onglet) ne les rendrait plus.
  const [nouveaux, setNouveaux] = useState<ReadonlySet<string>>(new Set());
  const [bouges, setBouges] = useState<readonly BougeAffiche[]>([]);
  // Deux chargements se croisent quand on change d'onglet vite : seul le dernier parti compte.
  const tour = useRef(0);
  // Combien de fois la liste a été relue pour y chercher ce que l'assistant vient d'écrire.
  const relectures = useRef(0);

  const retenir = useCallback((d: DonneesDesMarches) => {
    if (!d.veille) return;
    if (!d.premiere && (d.nouveaux ?? []).length > 0) setNouveaux((deja) => new Set([...deja, ...(d.nouveaux ?? [])]));
    if ((d.bouges ?? []).length > 0) setBouges((deja) => [...deja, ...(d.bouges ?? []).filter((b) => !deja.some((x) => x.annonce === b.annonce))]);
    // La liste « pour vous » vient d'être lue : le serveur a remis le compte à zéro, la pastille du menu se relit.
    if (d.vue === "pour-vous") signalerMarchesVus();
  }, []);

  const charger = useCallback(async (v: Vue, discret = false) => {
    const moi = (tour.current += 1);
    if (!discret) setEtat({ phase: "chargement" });
    try {
      const reponse = await fetch(`/api/crm/marches?vue=${v}`, { cache: "no-store" });
      const corps = await lire(reponse);
      // Même arrivée trop tard pour être affichée, cette réponse est la SEULE à dire ce qui était nouveau : on le retient.
      if (reponse.ok) retenir(corps as unknown as DonneesDesMarches);
      if (moi !== tour.current) return;
      if (!reponse.ok) {
        setEtat({ phase: "panne", sature: corps.sature === true });
        return;
      }
      setCartes({});
      relectures.current = 0;
      setEtat({ phase: "pret", d: corps as unknown as DonneesDesMarches });
    } catch {
      if (moi === tour.current) setEtat({ phase: "panne", sature: false });
    }
  }, [retenir]);

  // ── L'assistant écrit pendant qu'on lit : la liste se complète sans se recharger ──
  // Seuls la fiche et l'avis de chaque marché sont repris : ni l'ordre des gestes en cours, ni un refus affiché, ni
  // la liste elle-même ne bougent sous les yeux de la personne.
  const completer = useCallback(async (v: Vue) => {
    const moi = tour.current;
    try {
      const reponse = await fetch(`/api/crm/marches?vue=${v}`, { cache: "no-store" });
      if (!reponse.ok || moi !== tour.current) return;
      const neuf = (await reponse.json()) as DonneesDesMarches;
      const parId = new Map(neuf.annonces.map((a) => [a.id, a]));
      setEtat((e) =>
        e.phase === "pret" && e.d.vue === v
          ? { phase: "pret", d: { ...e.d, assistant: neuf.assistant ?? e.d.assistant, annonces: e.d.annonces.map((a) => (parId.has(a.id) ? { ...a, fiche: parId.get(a.id)!.fiche, pertinence: parId.get(a.id)!.pertinence } : a)) } }
          : e,
      );
    } catch {
      /* la relecture suivante réessaiera : c'est l'effet ci-dessous qui l'arme, quoi qu'il arrive ici */
    }
  }, []);

  const manquants = etat.phase === "pret" ? (etat.d.assistant?.manquants ?? 0) : 0;
  // Chaque relecture TENTÉE arme la suivante — qu'elle ait rendu du neuf, rien, ou échoué : une lecture manquée ne
  // doit pas laisser la ligne « L'assistant explique… » figée. Jusqu'à `RELECTURES_MAX`.
  const [relues, setRelues] = useState(0);
  useEffect(() => {
    if (manquants === 0 || relectures.current >= RELECTURES_MAX) return;
    const minuteur = window.setTimeout(() => {
      relectures.current += 1;
      void completer(vue).finally(() => setRelues((n) => n + 1));
    }, DELAI_DE_RELECTURE_MS);
    return () => window.clearTimeout(minuteur);
  }, [manquants, relues, vue, completer]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger(vue);
  }, [charger, vue]);

  // « Suivre » écrit chez Frappe : le jeton est éprouvé pendant que la personne lit encore la liste.
  useEffect(() => {
    void preparerEcritures();
  }, []);

  const surCarte = (id: string, suite: EtatDeCarte) => setCartes((c) => ({ ...c, [id]: { ...c[id], ...suite } }));
  const surDonnees = (f: (d: DonneesDesMarches) => DonneesDesMarches) => setEtat((e) => (e.phase === "pret" ? { phase: "pret", d: f(e.d) } : e));

  async function suivre(a: AnnonceAffichee) {
    surCarte(a.id, { occupe: "suivre", refus: undefined });
    try {
      const cree = await suivreLeMarche(a);
      surDonnees((d) => ({
        ...d,
        compte: { ...d.compte, suivies: d.compte.suivies + 1 },
        annonces: d.annonces.map((x) => (x.id === a.id ? { ...x, suivi: { etat: "suivie", affaire: cree.affaire } } : x)),
      }));
      surCarte(a.id, { occupe: undefined, refus: reserveDuSuivi(cree) });
    } catch (err) {
      surCarte(a.id, { occupe: undefined, refus: messageDe(err, "L'affaire n'a pas pu être créée.") });
    }
  }

  async function resumer(a: AnnonceAffichee) {
    surCarte(a.id, { occupe: "resumer", refus: undefined });
    const rendu = await demanderResume(a.id);
    surCarte(a.id, "resume" in rendu ? { occupe: undefined, resume: rendu.resume } : { occupe: undefined, refus: rendu.refus });
  }

  async function ecarter(a: AnnonceAffichee) {
    surCarte(a.id, { occupe: "ecarter", refus: undefined });
    try {
      await enregistrerDecision(a, "ecartee");
      surCarte(a.id, { occupe: undefined, ecartee: true });
      surDonnees((d) => ({ ...d, compte: { ...d.compte, ecartees: d.compte.ecartees + 1 } }));
    } catch (err) {
      surCarte(a.id, { occupe: undefined, refus: messageDe(err, "L'annonce n'a pas pu être écartée.") });
    }
  }

  async function retablir(a: AnnonceAffichee) {
    surCarte(a.id, { occupe: "ecarter", refus: undefined });
    try {
      await enregistrerDecision(a, null);
      surDonnees((d) => ({
        ...d,
        compte: { ...d.compte, ecartees: Math.max(0, d.compte.ecartees - 1) },
        // Dans « Écartés », l'annonce rétablie quitte la liste ; ailleurs, elle redevient une carte entière.
        annonces: vue === "ecartees" ? d.annonces.filter((x) => x.id !== a.id) : d.annonces,
      }));
      surCarte(a.id, { occupe: undefined, ecartee: false });
    } catch (err) {
      surCarte(a.id, { occupe: undefined, refus: messageDe(err, "L'annonce n'a pas pu être remise dans la liste.") });
    }
  }

  async function enregistrer(profil: ProfilMarches): Promise<string | null> {
    try {
      const reponse = await fetch("/api/crm/marches/profil", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profil) });
      if (!reponse.ok) {
        const corps = await lire(reponse);
        return typeof corps.message === "string" ? corps.message : "Le tri n'a pas été enregistré.";
      }
      setReglage(false);
      setVue("pour-vous");
      await charger("pour-vous");
      return null;
    } catch {
      return "Le tri n'a pas été enregistré.";
    }
  }

  async function enregistrerMetier(phrase: string): Promise<string | null> {
    try {
      const reponse = await fetch("/api/crm/marches/metier", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ metier: phrase }) });
      const corps = await lire(reponse);
      if (!reponse.ok) return typeof corps.message === "string" ? corps.message : "La phrase n'a pas été enregistrée.";
      // Gardée aussi dans la page : rouvrir le réglage montre ce qui vient d'être écrit. Les avis d'avant ne valent plus.
      // « manquants » repart : c'est ce qui relance la relecture, et la passe de l'assistant avec elle.
      relectures.current = 0;
      surDonnees((d) => ({
        ...d,
        assistant: d.assistant ? { metier: typeof corps.metier === "string" ? corps.metier : phrase, manquants: Math.max(1, d.annonces.filter((a) => a.fiche?.titre).length) } : d.assistant,
        annonces: d.annonces.map((a) => ({ ...a, pertinence: null })),
      }));
      return null;
    } catch {
      return "La phrase n'a pas été enregistrée.";
    }
  }

  async function retourAuDeduit() {
    await fetch("/api/crm/marches/profil", { method: "DELETE" }).catch(() => undefined);
    setReglage(false);
    setVue("pour-vous");
    await charger("pour-vous");
  }

  return (
    <VueDesMarches
      etat={etat}
      vue={vue}
      cartes={cartes}
      reglage={reglage}
      gagnants={<QuiGagne />}
      nouveaux={nouveaux}
      bouges={bouges}
      surVue={setVue}
      surRecharger={() => void charger(vue)}
      surReglage={setReglage}
      surEnregistre={enregistrer}
      surRetourAuDeduit={retourAuDeduit}
      surMetier={enregistrerMetier}
      surSuivre={(a) => void suivre(a)}
      surResumer={(a) => void resumer(a)}
      surEcarter={(a) => void ecarter(a)}
      surRetablir={(a) => void retablir(a)}
    />
  );
}
