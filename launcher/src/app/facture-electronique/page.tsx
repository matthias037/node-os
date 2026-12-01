import type { Metadata } from "next";
import Link from "next/link";
import { Send, Inbox, CalendarClock, FileCheck2, Info } from "lucide-react";
import { Reveal } from "@/components/vitrine/reveal";
import { TEINTES } from "@/components/vitrine/icones";
import { BoutonPrincipal, EnTete } from "@/components/vitrine/gabarit";
import { BandeauNuit, BoutonNuit, ConclusionNuit, QuestionsFrequentes } from "@/components/vitrine/page-publique";
import { LIMITES } from "@/config/vitrine";
import { urlPublique } from "@/lib/site-url";

/**
 * `/facture-electronique` — la page d'atterrissage de la facture électronique
 * (20/10/2026).
 *
 * Demande de l'éditeur : capter « logiciel facture électronique », « relié à
 * SUPER PDP », « facture électronique 2027 ». Le guide répond à la question
 * « quand et quoi faire » ; cette page dit ce que NØDE OS fait — et ne fait pas.
 *
 * ⚠️  Vocabulaire : NØDE OS est une « solution compatible », RELIÉE à une
 *     plateforme agréée (SUPER PDP). Il n'est ni agréé ni certifié, et la page
 *     le dit. « PDP » est l'ancien nom des plateformes agréées : il n'apparaît
 *     que dans le nom de SUPER PDP.
 * ⚠️  Les limites viennent de `LIMITES` (vitrine) : elles ne dérivent pas.
 */

const TITRE =
  "Facture électronique 2027 : logiciel compatible, relié à SUPER PDP — NØDE OS (Node OS)";
const DESCRIPTION =
  "Envoyer et recevoir ses factures électroniques depuis ses devis, par la plateforme agréée SUPER PDP, NØDE OS s'installe chez vous. Prêt pour septembre 2027.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: `${urlPublique()}/facture-electronique` },
  openGraph: { title: TITRE, description: DESCRIPTION, url: `${urlPublique()}/facture-electronique`, type: "website" },
  twitter: { card: "summary_large_image", title: TITRE, description: DESCRIPTION },
};

const ETAPES = [
  { icone: FileCheck2, titre: "Le devis devient la facture", texte: "Accepté, il se convertit sans rien retaper. Les mentions et le SIREN du client sont contrôlés avant l'envoi." },
  { icone: Send, titre: "Elle part d'un clic", texte: "Par la plateforme agréée SUPER PDP, au format de la réforme. Le raccordement se fait à l'installation." },
  { icone: CalendarClock, titre: "Vous suivez son trajet", texte: "Déposée, émise, reçue par la plateforme du client, encaissée : les étapes remontent sur la fiche." },
  { icone: Inbox, titre: "Vos fournisseurs arrivent seuls", texte: "Leurs factures électroniques entrent en brouillon d'achat, fournisseur reconnu par son SIREN. Une personne relit et valide." },
];

const QUESTIONS = [
  {
    q: "NØDE OS est-il une plateforme agréée ?",
    r: "Non. NØDE OS est une solution compatible, reliée à la plateforme agréée SUPER PDP, immatriculée par l'administration. C'est elle qui transmet les factures ; NØDE OS les prépare, les envoie et en suit les étapes.",
  },
  {
    q: "Quand la facture électronique devient-elle obligatoire pour une PME ?",
    r: "La réception l'est pour toutes les entreprises depuis le 1er septembre 2026. L'émission le devient pour les PME et les micro-entreprises le 1er septembre 2027.",
  },
  {
    q: "Comment se met-elle en place ?",
    r: "NØDE OS s'installe chez vous, et nous le raccordons à SUPER PDP pendant l'installation. Votre entreprise ouvre son propre compte chez la plateforme, et votre serveur doit avoir accès à Internet.",
  },
  {
    q: "Qu'est-ce qui n'est pas encore couvert ?",
    r: "La déclaration des ventes aux particuliers et à l'étranger (e-reporting), les devises autres que l'euro, et la saisie automatique des avoirs reçus des fournisseurs.",
  },
];

export default function PageFactureElectronique() {
  const limite = LIMITES.find((l) => l.titre === "Ce que la facture électronique ne couvre pas encore");
  const base = urlPublique();
  const donnees = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: QUESTIONS.map((q) => ({ "@type": "Question", name: q.q, acceptedAnswer: { "@type": "Answer", text: q.r } })),
    url: `${base}/facture-electronique`,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(donnees).replace(/</g, "\\u003c") }} />

      <BandeauNuit
        fil={[{ libelle: "Facture électronique" }]}
        pastille="Solution compatible · reliée à SUPER PDP"
        titre="La facture électronique 2027, depuis vos devis"
        texte="Envoyer et recevoir vos factures électroniques par une plateforme agréée, sans changer d'outil. La réception est obligatoire depuis le 1er septembre 2026 ; l'émission le sera pour les PME le 1er septembre 2027."
        enfants={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <BoutonPrincipal href="/demo" grand>
              Réserver une démo
            </BoutonPrincipal>
            <BoutonNuit href="/outils/verifier-facture">Vérifier mes factures</BoutonNuit>
          </div>
        }
      />

      <section className="bg-surface" aria-labelledby="titre-etapes-fe">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-etapes-fe" chapeau="Comment ça marche" titre="Du devis à l'encaissement" suite="sans rien retaper" mesure="moyen" />
          </Reveal>
          <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {ETAPES.map((e, i) => {
              const I = e.icone;
              return (
                <li key={e.titre}>
                  <Reveal delai={i * 80} className="h-full">
                    <div className="flex h-full flex-col rounded-2xl border border-line bg-canvas p-6">
                      <span className={`grid size-11 place-items-center rounded-xl text-white ${TEINTES[(i * 2) % TEINTES.length]}`}>
                        <I className="size-5" strokeWidth={2} />
                      </span>
                      <p className="mt-4 text-[13px] font-semibold text-[var(--color-accent-strong)]">{`Étape ${i + 1}`}</p>
                      <h3 className="mt-1 text-[16.5px] font-medium leading-snug text-ink">{e.titre}</h3>
                      <p className="mt-2 text-[14.5px] leading-relaxed text-ink-muted">{e.texte}</p>
                    </div>
                  </Reveal>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="bg-canvas" aria-labelledby="titre-questions-fe">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-questions-fe" chapeau="Questions" titre="Ce qu'on nous demande" mesure="moyen" />
          </Reveal>
          {limite ? (
            <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-line bg-surface p-6">
              <p className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Info className="size-4 text-[var(--color-accent-strong)]" />
                {limite.titre}
              </p>
              <p className="mt-2 text-[14.5px] leading-relaxed text-ink-muted">{limite.texte}</p>
            </div>
          ) : null}
          <QuestionsFrequentes questions={QUESTIONS} />
          <p className="mt-8 text-center text-[14px] text-ink-muted">
            <Link href="/guides/facture-electronique-2026-2027" className="font-medium text-[var(--color-accent-strong)] hover:underline">
              Le guide : qui, quand, quoi faire
            </Link>
          </p>
        </div>
      </section>

      <ConclusionNuit
        id="titre-fe-fin"
        titre="Prêt pour septembre 2027"
        texte="Le devis devient la facture, la facture part en électronique, celles de vos fournisseurs arrivent seules."
      />
    </>
  );
}
