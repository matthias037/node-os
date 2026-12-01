import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Box, FileCheck2 } from "lucide-react";
import { ICONES_OUTILS } from "@/components/outils/icones-outils";
import { OUTILS } from "@/config/outils";
import { TUILE_NODE_CAD } from "@/config/node-cad";
import { urlPublique } from "@/lib/site-url";
import { Reveal } from "@/components/vitrine/reveal";
import { TEINTES } from "@/components/vitrine/icones";
import { BandeauNuit, ConclusionNuit } from "@/components/vitrine/page-publique";

const TITRE = "Outils gratuits pour les PME et les artisans — NØDE OS (Node OS)";
const DESCRIPTION =
  "Vérifier sa facture avant 2027, trouver le taux de TVA d'un chantier, télécharger un modèle de devis bâtiment. Gratuit, sans compte.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: `${urlPublique()}/outils` },
  openGraph: { title: TITRE, description: DESCRIPTION, url: `${urlPublique()}/outils`, type: "website" },
};

export default function PageOutils() {
  return (
    <>
      <BandeauNuit
        fil={[{ libelle: "Outils gratuits" }]}
        pastille="Gratuit · sans compte"
        titre="Des outils gratuits pour les PME et les artisans"
        texte="Ce que vous saisissez reste dans votre navigateur : rien n'est envoyé, aucune inscription n'est demandée."
      />

      <section className="bg-canvas" aria-label="Les outils">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <ul className="grid gap-5 md:grid-cols-3">
            {OUTILS.map((o, i) => {
              const I = ICONES_OUTILS[o.slug] ?? FileCheck2;
              return (
                <li key={o.slug}>
                  <Reveal delai={i * 80} className="h-full">
                    <Link
                      href={`/outils/${o.slug}`}
                      className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-6 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]"
                    >
                      <span
                        className={`grid size-11 place-items-center rounded-xl text-white transition-transform duration-300 group-hover:scale-[1.06] ${TEINTES[(i * 3) % TEINTES.length]}`}
                      >
                        <I className="size-5" strokeWidth={2} />
                      </span>
                      <p className="mt-5 text-[13px] font-semibold text-[var(--color-accent-strong)]">{o.badge}</p>
                      <h2 className="mt-1 text-[19px] font-medium leading-snug tracking-[-0.02em] text-ink">{o.h1}</h2>
                      <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-ink-muted">{o.chapeau}</p>
                      <span className="mt-5 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-accent-strong)]">
                        Ouvrir
                        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  </Reveal>
                </li>
              );
            })}
            {/* NØDE CAD (24/10/2026) : un logiciel plutôt qu'un outil d'une page, mais
                gratuit et sans compte dans le navigateur — sa place est ici. */}
            <li>
              <Reveal delai={OUTILS.length * 80} className="h-full">
                <Link
                  href={TUILE_NODE_CAD.href}
                  className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-6 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-carte-hover)]"
                >
                  <span className="grid size-11 place-items-center rounded-xl bg-[var(--color-nuit)] text-white transition-transform duration-300 group-hover:scale-[1.06]">
                    <Box className="size-5" strokeWidth={2} />
                  </span>
                  <p className="mt-5 text-[13px] font-semibold text-[var(--color-accent-strong)]">{TUILE_NODE_CAD.badge}</p>
                  <h2 className="mt-1 text-[19px] font-medium leading-snug tracking-[-0.02em] text-ink">{TUILE_NODE_CAD.h1}</h2>
                  <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-ink-muted">{TUILE_NODE_CAD.chapeau}</p>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--color-accent-strong)]">
                    Découvrir NØDE CAD
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </Reveal>
            </li>
          </ul>
        </div>
      </section>

      <ConclusionNuit
        id="titre-outils-fin"
        titre="Et pour tout le reste, le logiciel"
        texte="Devis, factures, facture électronique, CRM et planning sur une seule base, avec un assistant qui lit vos dossiers."
      />
    </>
  );
}
