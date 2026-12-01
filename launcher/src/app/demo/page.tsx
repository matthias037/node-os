import type { Metadata } from "next";
import { CalendarCheck, Clock, Video } from "lucide-react";
import { identiteEditeur } from "@/config/legal";
import { PLANS } from "@/config/plans";
import { LOGICIELS } from "@/config/vitrine";
import { Entete } from "@/components/vitrine/entete-publique";
import { Chapeau, PlanDuSite } from "@/components/vitrine/gabarit";
import { ReservationDemo } from "@/components/vitrine/reservation-demo";
import { PiedLegal } from "@/components/rgpd/pied-legal";

const TITRE = "Réserver une démo de NØDE OS";
const DESCRIPTION =
  "Trente minutes en visio, sur vos propres cas : devis, facture électronique, CRM, pointage, planning. Répondez à six questions et proposez deux créneaux.";

export const metadata: Metadata = {
  title: { absolute: `${TITRE} — NØDE OS` },
  description: DESCRIPTION,
  alternates: { canonical: "/demo" },
  openGraph: { title: TITRE, description: DESCRIPTION, type: "website", locale: "fr_FR" },
};

export const dynamic = "force-dynamic";

/**
 * /demo — réserver une démonstration (16/10/2026).
 *
 * Ouverte à tous (`OUVERTES_A_TOUS`, proxy.ts) : un client connecté qui veut
 * montrer NØDE OS à un collègue doit pouvoir y venir. `?depuis=` dit d'où
 * vient la personne (le bouton du forfait Enterprise, une page de logiciel) ;
 * il est noté sur la piste, rien de plus.
 */
export default async function PageDemo({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const editeur = identiteEditeur();
  const parametres = await searchParams;
  const depuis = typeof parametres.depuis === "string" ? parametres.depuis.slice(0, 60) : "";
  const menu = LOGICIELS.map((l) => ({ id: l.id, nom: l.nom, accroche: l.accroche, forfait: PLANS[l.forfait].labelFr }));

  return (
    <div className="min-h-screen bg-canvas">
      <Entete logiciels={menu} telephone={editeur.telephone || null} />
      <main>
        <section className="bg-[var(--color-nuit)] text-white" aria-labelledby="titre-demo">
          <div className="mx-auto max-w-3xl px-5 pb-10 pt-10 sm:px-6 sm:pt-14">
            <Chapeau nuit>Démonstration</Chapeau>
            <h1 id="titre-demo" className="mt-3 text-balance text-[clamp(2rem,3.8vw,2.9rem)] font-medium leading-[1.05] tracking-[-0.03em]">
              Voyez NØDE OS sur vos propres cas
            </h1>
            <ul className="mt-6 flex flex-wrap gap-2 text-[13px] text-[var(--color-nuit-ink)]">
              <li className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5">
                <Clock className="size-3.5" /> 30 minutes
              </li>
              <li className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5">
                <Video className="size-3.5" /> En visio
              </li>
              <li className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5">
                <CalendarCheck className="size-3.5" /> Confirmée sous un jour ouvré
              </li>
            </ul>
          </div>
        </section>

        <section className="bg-canvas">
          <div className="mx-auto -mt-2 max-w-3xl px-5 py-10 sm:px-6">
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-8">
              <ReservationDemo origine={depuis} />
            </div>
          </div>
        </section>

        <PlanDuSite />
      </main>
      <PiedLegal />
    </div>
  );
}
