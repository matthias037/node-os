import type { Metadata } from "next";
import Link from "next/link";
import { Rss } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { PLANS } from "@/config/plans";
import { LOGICIELS } from "@/config/vitrine";
import {
  NOUVEAUTES,
  TYPES_NOUVEAUTE,
  moisLisible,
  parMois,
  type Nouveaute,
  type TypeNouveaute,
} from "@/config/nouveautes";
import { urlPublique } from "@/lib/site-url";
import { Entete } from "@/components/vitrine/entete-publique";
import { Reveal } from "@/components/vitrine/reveal";
import { Chapeau, PlanDuSite } from "@/components/vitrine/gabarit";
import { BlocRecevoir, CarteNouveaute, COULEURS_TYPE, PuceLogiciel } from "@/components/vitrine/nouveautes";
import { PiedLegal } from "@/components/rgpd/pied-legal";

/**
 * /nouveautes — le fil de ce qui change dans NØDE OS.
 *
 * Une lettre d'information publique : l'actualité du logiciel et ses mises à
 * jour, mêlées, du plus récent au plus ancien, rangées par mois. Le contenu
 * vit dans `config/nouveautes.ts` — c'est là que chaque livraison ajoute son
 * entrée, et c'est là que sont écrites les règles qui décident d'une entrée.
 *
 * ── Le filtre est un LIEN, pas un état ──────────────────────────────────────
 *
 * `?type=amelioration&logiciel=crm` : la page se rend filtrée par le serveur. Un filtre
 * côté navigateur aurait laissé la page vide sans JavaScript, et une liste
 * filtrée ne se partageait pas. L'adresse canonique reste `/nouveautes` : une
 * vue filtrée n'est pas une autre page pour un moteur.
 *
 * ── Ouverte à tous ──────────────────────────────────────────────────────────
 *
 * Dans `OUVERTES_A_TOUS` (`proxy.ts`), pas dans `PUBLIC_PATHS` : un client
 * connecté doit pouvoir lire ce qui vient de changer dans son logiciel.
 */

const TITRE = "Nouveautés de NØDE OS — ce qui change, livraison après livraison";
const DESCRIPTION =
  "Les nouvelles fonctions de NØDE OS, ses améliorations et son actualité, datées du jour de leur mise en ligne. Avec un flux RSS et la lettre d'information.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: {
    canonical: `${urlPublique()}/nouveautes`,
    types: { "application/rss+xml": `${urlPublique()}/nouveautes/rss.xml` },
  },
  openGraph: { title: TITRE, description: DESCRIPTION, url: `${urlPublique()}/nouveautes`, type: "website", locale: "fr_FR" },
};

export const dynamic = "force-dynamic";

const TYPES = Object.keys(TYPES_NOUVEAUTE) as TypeNouveaute[];

function estUnType(valeur: unknown): valeur is TypeNouveaute {
  return typeof valeur === "string" && (TYPES as string[]).includes(valeur);
}

/** Les entrées qui ne touchent aucun logiciel : le lancement, les tarifs… */
const AUTRES = "autres";

/** Les logiciels qui ont au moins une entrée, dans l'ordre de la vitrine. */
const LOGICIELS_DU_FIL = LOGICIELS.filter((l) => NOUVEAUTES.some((n) => n.logiciel === l.id));

function estUnLogiciel(valeur: unknown): valeur is string {
  return typeof valeur === "string" && (valeur === AUTRES || LOGICIELS_DU_FIL.some((l) => l.id === valeur));
}

function concerne(n: Nouveaute, logiciel: string | null): boolean {
  if (!logiciel) return true;
  return logiciel === AUTRES ? !n.logiciel : n.logiciel === logiciel;
}

/** L'adresse d'une vue : les deux filtres se combinent, chacun garde l'autre. */
function adresse(type: TypeNouveaute | null, logiciel: string | null): string {
  const p = new URLSearchParams();
  if (type) p.set("type", type);
  if (logiciel) p.set("logiciel", logiciel);
  const q = p.toString();
  return q ? `/nouveautes?${q}` : "/nouveautes";
}

const PUCE =
  "inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors";
const PUCE_ACTIVE = "border-ink bg-ink text-white";
const PUCE_REPOS = "border-line bg-surface text-ink hover:border-line-strong";

type SearchParams = Promise<{ type?: string | string[]; logiciel?: string | string[] }>;

export default async function PageNouveautes({ searchParams }: { searchParams: SearchParams }) {
  const { type, logiciel } = await searchParams;
  const filtre = estUnType(type) ? type : null;
  const filtreLogiciel = estUnLogiciel(logiciel) ? logiciel : null;
  const entrees = NOUVEAUTES.filter((n) => (!filtre || n.type === filtre) && concerne(n, filtreLogiciel));

  const editeur = identiteEditeur();
  const base = urlPublique();
  const menu = LOGICIELS.map((l) => ({
    id: l.id,
    nom: l.nom,
    accroche: l.accroche,
    forfait: PLANS[l.forfait].labelFr,
  }));

  const donneesStructurees = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: `${base}/` },
          { "@type": "ListItem", position: 2, name: "Nouveautés", item: `${base}/nouveautes` },
        ],
      },
      {
        "@type": "Blog",
        "@id": `${base}/nouveautes#fil`,
        name: "Nouveautés de NØDE OS",
        inLanguage: "fr-FR",
        publisher: { "@id": `${base}/#organisation` },
        blogPost: NOUVEAUTES.map((n) => ({
          "@type": "BlogPosting",
          headline: n.titre,
          url: `${base}/nouveautes/${n.slug}`,
          datePublished: n.date,
        })),
      },
    ],
  };

  const filtres: Array<{ cle: TypeNouveaute | null; libelle: string; nombre: number }> = [
    { cle: null, libelle: "Tout", nombre: NOUVEAUTES.filter((n) => concerne(n, filtreLogiciel)).length },
    ...TYPES.map((t) => ({
      cle: t,
      libelle: TYPES_NOUVEAUTE[t].pluriel,
      nombre: NOUVEAUTES.filter((n) => n.type === t && concerne(n, filtreLogiciel)).length,
    })),
  ];

  // Un logiciel sans entrée pour le type choisi disparaît de la rangée — sauf
  // s'il est celui qu'on regarde : on ne retire pas la puce sous le doigt.
  const nombrePour = (id: string) =>
    NOUVEAUTES.filter((n) => (!filtre || n.type === filtre) && concerne(n, id)).length;
  const puces: Array<{ id: string; nom: string; nombre: number }> = [
    ...LOGICIELS_DU_FIL.map((l) => ({ id: l.id, nom: l.nom, nombre: nombrePour(l.id) })),
    { id: AUTRES, nom: "Tout le système", nombre: nombrePour(AUTRES) },
  ].filter((p) => p.nombre > 0 || p.id === filtreLogiciel);

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(donneesStructurees).replace(/</g, "\\u003c") }}
      />
      <Entete logiciels={menu} telephone={editeur.telephone || null} />

      <main>
        <section className="bg-canvas" aria-labelledby="titre-nouveautes">
          <div className="mx-auto max-w-6xl px-5 pb-6 pt-14 sm:px-6 sm:pt-20">
            <Chapeau>Nouveautés</Chapeau>
            <h1
              id="titre-nouveautes"
              className="mt-3 max-w-3xl text-balance text-[clamp(2.2rem,4.4vw,3.4rem)] font-medium leading-[1.04] tracking-[-0.03em] text-ink"
            >
              Ce qui change dans NØDE OS
            </h1>
            <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-muted">
              Chaque fonction annoncée ici est en ligne, pour tous, à la date indiquée.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-2">
              {filtres.map((f) => {
                const actif = f.cle === filtre;
                return (
                  <Link
                    key={f.libelle}
                    href={adresse(f.cle, filtreLogiciel)}
                    scroll={false}
                    aria-current={actif ? "page" : undefined}
                    className={`${PUCE} ${actif ? PUCE_ACTIVE : PUCE_REPOS}`}
                  >
                    {f.libelle}
                    <span
                      className={`rounded-full px-1.5 text-[11px] font-semibold ${
                        actif ? "bg-white/20 text-white" : f.cle ? COULEURS_TYPE[f.cle] : "bg-surface-2 text-ink-muted"
                      }`}
                    >
                      {f.nombre}
                    </span>
                  </Link>
                );
              })}
              <a
                href="/nouveautes/rss.xml"
                className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
              >
                <Rss className="size-3.5" />
                Flux RSS
              </a>
            </div>

            {/* ── Par logiciel ──────────────────────────────────────────────
                Une rangée qui défile au téléphone plutôt que cinq lignes de
                puces : la liste doit rester sous le pouce. */}
            <nav
              aria-label="Par logiciel"
              className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
            >
              <Link
                href={adresse(filtre, null)}
                scroll={false}
                aria-current={!filtreLogiciel ? "page" : undefined}
                className={`${PUCE} ${!filtreLogiciel ? PUCE_ACTIVE : PUCE_REPOS}`}
              >
                Tous les logiciels
              </Link>
              {puces.map((p) => {
                const actif = p.id === filtreLogiciel;
                return (
                  <Link
                    key={p.id}
                    href={adresse(filtre, p.id)}
                    scroll={false}
                    aria-current={actif ? "page" : undefined}
                    className={`${PUCE} pl-1.5 ${actif ? PUCE_ACTIVE : PUCE_REPOS}`}
                  >
                    <PuceLogiciel id={p.id === AUTRES ? null : p.id} />
                    {p.nom}
                    <span className={`text-[11px] font-semibold ${actif ? "text-white/70" : "text-ink-faint"}`}>
                      {p.nombre}
                    </span>
                  </Link>
                );
              })}
            </nav>
          </div>
        </section>

        <section className="bg-canvas" aria-label="Le fil">
          <div className="mx-auto max-w-6xl px-5 pb-16 sm:px-6 sm:pb-20">
            {entrees.length === 0 ? (
              <p className="mt-8 rounded-2xl border border-line bg-surface p-6 text-[15px] text-ink-muted">
                Rien pour ce choix, pour l&apos;instant.{" "}
                <Link href="/nouveautes" className="font-medium text-[var(--color-accent-strong)]">
                  Tout afficher
                </Link>
              </p>
            ) : null}
            {parMois(entrees).map((groupe) => (
              <div key={groupe.mois} className="mt-10 first:mt-6">
                <h2 className="text-[13px] font-semibold capitalize text-ink-faint">
                  {moisLisible(`${groupe.mois}-01`)}
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {groupe.entrees.map((n, i) => (
                    <Reveal key={n.slug} delai={Math.min(i, 5) * 45} className="h-full">
                      <CarteNouveaute entree={n} />
                    </Reveal>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <BlocRecevoir id="titre-recevoir" />
        <PlanDuSite />
      </main>
      <PiedLegal sansInscription />
    </div>
  );
}
