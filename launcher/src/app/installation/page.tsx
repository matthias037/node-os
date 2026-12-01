import type { Metadata } from "next";
import { CalendarCheck, FileText, HardDrive, GraduationCap } from "lucide-react";
import { Reveal } from "@/components/vitrine/reveal";
import { TEINTES } from "@/components/vitrine/icones";
import { BoutonPrincipal, EnTete } from "@/components/vitrine/gabarit";
import { BandeauNuit, BoutonNuit, ConclusionNuit, QuestionsFrequentes } from "@/components/vitrine/page-publique";
import { INSTALLATION } from "@/config/vitrine";
import { urlPublique } from "@/lib/site-url";

/**
 * `/installation` — NØDE OS installé chez le client (25/11/2026).
 *
 * Décision de l'éditeur : plus d'abonnement en ligne, plus d'inscription, plus
 * d'hébergement. Le logiciel s'installe sur le matériel du client, après une
 * démonstration, sur devis. Cette page dit comment cela se passe.
 *
 * ⚠️  Aucun prix, aucun délai, aucun engagement de disponibilité : rien de cela
 *     n'est fixé, et tout se lit dans le devis de chaque client. Les textes
 *     viennent de `INSTALLATION` (vitrine) : l'accueil dit la même chose.
 */

const TITRE = "NØDE OS installé chez vous : démonstration, devis, installation";
const DESCRIPTION =
  "NØDE OS s'installe sur votre serveur ou un ordinateur dédié : vos données restent chez vous. Démonstration gratuite, puis installation sur devis.";

export const metadata: Metadata = {
  title: { absolute: `${TITRE} — NØDE OS` },
  description: DESCRIPTION,
  alternates: { canonical: `${urlPublique()}/installation` },
  openGraph: { title: TITRE, description: DESCRIPTION, url: `${urlPublique()}/installation`, type: "website" },
  twitter: { card: "summary_large_image", title: TITRE, description: DESCRIPTION },
};

const ICONES = [CalendarCheck, FileText, HardDrive, GraduationCap];

const QUESTIONS = [
  {
    q: "Faut-il acheter un serveur ?",
    r: "Pas forcément. NØDE OS s'installe sur un serveur si vous en avez un, ou sur un ordinateur dédié qui reste allumé. Nous regardons votre matériel pendant la démonstration, et le devis dit ce qu'il faut.",
  },
  {
    q: "Mes équipes doivent-elles installer quelque chose sur leurs postes ?",
    r: "Non. Une fois NØDE OS installé sur la machine de l'entreprise, chacun l'ouvre dans le navigateur de son poste, sur votre réseau.",
  },
  {
    q: "Combien cela coûte-t-il ?",
    r: "Le prix est établi sur devis, après la démonstration : il dépend des logiciels retenus, du nombre de postes, de vos données à reprendre et de l'accompagnement souhaité. Rien n'est facturé avant votre accord.",
  },
  {
    q: "Proposez-vous encore une version en ligne ?",
    r: "Non. Nous ne vendons plus d'abonnement en ligne et nous n'hébergeons plus les données de nos clients : NØDE OS s'installe chez vous.",
  },
  {
    q: "Les assistants d'intelligence artificielle fonctionnent-ils chez moi ?",
    r: "Oui, si vous les activez. Ils s'appuient sur les modèles de Mistral AI : les questions qui leur sont posées partent donc chez ce prestataire, par Internet. Tout le reste du logiciel fonctionne sans eux.",
  },
  {
    q: "Qui s'occupe des sauvegardes et des mises à jour ?",
    r: "Cela se décide avec vous à l'installation et s'écrit dans le devis : le support de sauvegarde, son rythme, et la façon dont les mises à jour vous sont apportées.",
  },
];

export default function PageInstallation() {
  const base = urlPublique();
  const donnees = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: QUESTIONS.map((q) => ({ "@type": "Question", name: q.q, acceptedAnswer: { "@type": "Answer", text: q.r } })),
    url: `${base}/installation`,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(donnees).replace(/</g, "\\u003c") }} />

      <BandeauNuit
        fil={[{ libelle: "Installation" }]}
        pastille="Installé chez vous · sur devis"
        titre="NØDE OS s'installe chez vous"
        texte="Sur votre serveur ou un ordinateur dédié, dans vos locaux. Vos données restent sur votre matériel, et nous venons mettre le logiciel en place avec vous."
        enfants={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <BoutonPrincipal href="/demo?depuis=installation" grand>
              Réserver une démo
            </BoutonPrincipal>
            <BoutonNuit href="/logiciels">Voir les logiciels</BoutonNuit>
          </div>
        }
      />

      <section className="bg-surface" aria-labelledby="titre-etapes-installation">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-etapes-installation" chapeau="Comment ça se passe" titre="De la démonstration" suite="à la prise en main" mesure="moyen" />
          </Reveal>
          <ol className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {INSTALLATION.etapes.map((e, i) => {
              const I = ICONES[i] ?? FileText;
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
          </ol>
        </div>
      </section>

      <section className="bg-canvas" aria-labelledby="titre-compris">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-compris" chapeau="Ce que nous faisons" titre="Une installation complète," suite="pas un téléchargement" mesure="moyen" />
          </Reveal>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {INSTALLATION.compris.map((c, i) => (
              <Reveal key={c.titre} delai={i * 80} className="h-full">
                <div className="flex h-full flex-col rounded-2xl border border-line bg-surface p-7">
                  <h3 className="text-[18px] font-medium leading-snug text-ink">{c.titre}</h3>
                  <p className="mt-2.5 text-[14.5px] leading-relaxed text-ink-muted">{c.texte}</p>
                </div>
              </Reveal>
            ))}
          </div>
          <Reveal>
            <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-line bg-surface p-6">
              <p className="text-[14.5px] font-semibold text-ink">Ce qu&apos;il faut de votre côté</p>
              <ul className="mt-3 space-y-2 text-[14.5px] leading-relaxed text-ink-muted">
                {INSTALLATION.prerequis.map((p) => (
                  <li key={p} className="flex gap-2.5">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="bg-surface" aria-labelledby="titre-questions-installation">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-20">
          <Reveal>
            <EnTete id="titre-questions-installation" chapeau="Questions" titre="Ce qu'on nous demande" mesure="moyen" />
          </Reveal>
          <QuestionsFrequentes questions={QUESTIONS} />
        </div>
      </section>

      <ConclusionNuit
        id="titre-installation-fin"
        titre="Commencez par une démonstration"
        texte="Gratuite, à distance ou dans vos locaux, sur des cas de votre métier. Vous décidez ensuite."
      />
    </>
  );
}
