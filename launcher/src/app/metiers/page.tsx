import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PAGES_METIERS } from "@/config/pages-metiers";
import { metierDe } from "@/config/metiers";
import { urlPublique } from "@/lib/site-url";
import { Reveal } from "@/components/vitrine/reveal";
import { BandeauNuit, ConclusionNuit } from "@/components/vitrine/page-publique";

/**
 * `/metiers` — une page par métier de l'ERP.
 *
 * La section « Métiers » de l'accueil (`/#metiers`) présente le logiciel par
 * grandes familles ; ces pages-ci donnent à CHAQUE métier sa propre adresse,
 * parce qu'un moteur classe une page sur ce qu'elle dit d'un bout à l'autre :
 * « logiciel carrosserie » ne se gagne pas avec un onglet de l'accueil.
 */

const TITRE = "NØDE OS (Node OS) par métier — atelier, bâtiment, carrosserie, négoce, services";
const DESCRIPTION =
  "Le même logiciel de gestion, réglé pour votre métier : les écrans, les chiffres et les mots de l'usinage, du bâtiment, de la carrosserie ou du conseil.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: `${urlPublique()}/metiers` },
  openGraph: { title: TITRE, description: DESCRIPTION, url: `${urlPublique()}/metiers`, type: "website" },
};

export default function PageMetiers() {
  return (
    <>
      <BandeauNuit
        fil={[{ libelle: "Métiers" }]}
        pastille={`${PAGES_METIERS.length} métiers`}
        titre="Un logiciel réglé pour votre métier"
        texte="À l'ouverture, vous choisissez votre métier : l'ERP n'affiche que vos écrans, avec vos mots et vos chiffres."
        cretes={7}
      />

      <section className="bg-canvas" aria-label="Les métiers">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PAGES_METIERS.map((p, i) => {
              const m = metierDe(p.metier);
              const Icone = m.icone;
              return (
                <li key={p.slug}>
                  <Reveal delai={Math.min(i, 7) * 45} className="h-full">
                    <Link
                      href={`/metiers/${p.slug}`}
                      className="group flex h-full gap-4 rounded-2xl border border-line bg-surface p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]"
                    >
                      <span
                        className={`grid size-11 shrink-0 place-items-center rounded-xl text-white transition-transform duration-300 group-hover:scale-[1.06] ${m.degrade}`}
                      >
                        <Icone className="size-5" strokeWidth={2} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[15.5px] font-semibold leading-snug text-ink">{m.libelle}</span>
                        <span className="mt-1 block text-[13.5px] leading-relaxed text-ink-muted">{m.exemples}</span>
                        <span className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-accent-strong)]">
                          Sa page
                          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </span>
                    </Link>
                  </Reveal>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <ConclusionNuit
        cretes={23}
        id="titre-metiers-fin"
        titre="Votre métier n'est pas dans la liste ?"
        texte="« Autre activité » ouvre tout l'ERP, sans rien retirer. Les écrans se masquent ensuite un par un. La démonstration, gratuite, se fait sur votre métier."
      />
    </>
  );
}
