import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GUIDES } from "@/config/guides";
import { urlPublique } from "@/lib/site-url";

const TITRE = "Guides — la gestion d'une PME française, question par question";
const DESCRIPTION =
  "Des réponses précises aux questions qu'on se pose avant d'acheter un logiciel de gestion : facture électronique, échéances, données.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: `${urlPublique()}/guides` },
  openGraph: { title: TITRE, description: DESCRIPTION, url: `${urlPublique()}/guides`, type: "website" },
};

export default function PageGuides() {
  return (
    <>
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-ink">Guides</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
        Une question par page, répondue avec des dates et des faits vérifiables — y compris
        ce que NØDE OS ne fait pas.
      </p>

      <ul className="mt-8 space-y-4">
        {GUIDES.map((g) => (
          <li key={g.slug}>
            <Link
              href={`/guides/${g.slug}`}
              className="group block rounded-xl border border-line bg-surface p-5 transition-colors hover:border-line-strong"
            >
              <h2 className="text-[17px] font-semibold tracking-tight text-ink">{g.h1}</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">{g.chapeau}</p>
              <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-accent">
                Lire
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
