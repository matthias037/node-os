import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, FileText, Lock } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { getSessionOrNull } from "@/lib/auth/session";
import { planAllows, planOf } from "@/config/plans";
import { DocumentsEntreprise } from "@/components/ia/documents-entreprise";
import { MOYENS_REELS, documentsOuverts, etatDesDocuments } from "@/lib/documents-entreprise/service";

export const metadata: Metadata = {
  title: "Documents d'entreprise",
};

/**
 * Documents d'entreprise.
 *
 * ── Deux pages en une ───────────────────────────────────────────────────────
 *
 * Là où la fonction est ouverte — forfait Pro Business ET réglage
 * `DOCUMENTS_ENTREPRISE_ESPACES` (`lib/documents-entreprise/service.ts`) —, la
 * vraie page : dépôt, liste, retrait. Partout ailleurs, une annonce.
 *
 * ── L'annonce dit ce qui est vrai pour CET espace (lot 5, 20/10/2026) ───────
 *
 * La fonction existe — dépôt, recherche, Conversation IA, assistants — mais
 * s'ouvre d'abord à quelques espaces, puis à tous les Pro Business. D'où deux
 * annonces, et aucune ne promet ce qui n'est pas sûr :
 *
 *   • un forfait SANS la fonction : « réservée au forfait Pro Business, en
 *     cours d'ouverture ». Jamais « comprise » seul : un client qui monterait
 *     au Pro Business pour elle aujourd'hui pourrait ne pas l'avoir encore —
 *     la page le lui dit avant qu'il paie ;
 *   • un forfait AVEC, un espace pas encore ouvert : « votre forfait la
 *     comprend ; elle s'ouvre d'abord à quelques espaces ». Pas de bouton vers
 *     les forfaits : il n'y a rien à acheter.
 *
 * Aucune ne dit « nous vous préviendrons » : rien ne préviendrait.
 *
 * Le jour où elle s'ouvre à tous (`*`), la seconde ne s'affiche plus, et la
 * première perd « en cours d'ouverture » — décision de Matthias : une fonction
 * des forfaits payants.
 */

const EXPECTED = [
  "Catalogues produits et grilles tarifaires",
  "Conditions générales et modèles de contrat",
  "Procédures internes et fiches techniques",
  "Argumentaires commerciaux et réponses types",
];

/** Le forfait qui comprend la fonction. */
const TARGET_PLAN = "pro_business" as const;

export default async function CompanyDocumentsPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  if (documentsOuverts(session, MOYENS_REELS)) {
    return (
      // L'explorateur prend la largeur (21/10/2026) : un arbre et des vignettes ne tiennent pas dans 3xl.
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          title="Documents d'entreprise"
          description="Vos conditions générales, tarifs et procédures : vos assistants y cherchent, et citent le document d'où vient leur réponse."
        />
        <DocumentsEntreprise initial={await etatDesDocuments(session)} />
      </div>
    );
  }

  const target = planOf(TARGET_PLAN);
  const compris = planAllows(session.plan, "documents");

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        title="Documents d'entreprise"
        description="Vos conditions générales, tarifs et procédures : vos assistants y cherchent, et citent le document d'où vient leur réponse."
      />

      {/* ── Annonce ───────────────────────────────────────────────────────── */}
      <div className="animate-rise space-y-4 rounded-2xl border border-accent/25 bg-accent/5 p-6 [--delay:60ms]">
        <div className="flex items-start gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-full bg-accent/10 text-accent">
            <Lock className="size-4" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-ink">
              {compris ? "Pas encore ouverte à votre espace" : `Réservée au forfait ${target.labelFr}, en cours d'ouverture`}
            </h3>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {compris
                ? `Votre forfait ${planOf(session.plan).labelFr} la comprend. Elle s'ouvre d'abord à quelques espaces, puis à tous : vous n'avez rien à faire.`
                : `Elle s'ouvre d'abord à quelques espaces ${target.labelFr}, puis à tous. Passer au forfait ${target.labelFr} aujourd'hui ne la donne donc pas encore à coup sûr.`}
            </p>
          </div>
        </div>

        {compris ? null : (
          <div className="flex flex-wrap items-center gap-3 border-t border-accent/20 pt-4">
            <Link
              href="/settings/billing"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-accent-hover"
            >
              Voir les forfaits
              <ArrowUpRight className="size-4" />
            </Link>
            <span className="text-[11px] text-ink-faint">Votre forfait actuel : {planOf(session.plan).labelFr}</span>
          </div>
        )}
      </div>

      {/* ── À quoi cela servira ───────────────────────────────────────────── */}
      <section className="animate-rise space-y-3 [--delay:120ms]">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          Ce que vous pourrez y déposer
        </h3>
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface text-sm shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {EXPECTED.map((item) => (
            <li key={item} className="px-5 py-3 text-ink-muted">
              {item}
            </li>
          ))}
        </ul>
      </section>

      <div className="animate-rise flex items-start gap-3 rounded-2xl border border-dashed border-line-strong bg-surface-2/60 p-5 [--delay:180ms]">
        <FileText className="mt-0.5 size-4 shrink-0 text-ink-faint" />
        <p className="text-[13px] leading-relaxed text-ink-muted">
          L&apos;objectif : que l&apos;IA cite vos propres tarifs et procédures plutôt
          que des généralités. En attendant, le champ{" "}
          <Link href="/ia/configuration" className="font-medium text-accent hover:underline">
            « Contexte métier »
          </Link>{" "}
          de la configuration IA dit l&apos;essentiel de votre entreprise à la
          Conversation IA — il est inclus dans tous les forfaits.
        </p>
      </div>
    </div>
  );
}
