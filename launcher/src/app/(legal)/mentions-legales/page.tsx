import type { Metadata } from "next";
import {
  HEBERGEUR,
  MENTION_FRANCHISE_TVA,
  champsManquants,
  identiteEditeur,
} from "@/config/legal";
import {
  AvertissementIncomplet,
  Fiche,
  Section,
  TitrePage,
} from "@/components/rgpd/prose";

export const metadata: Metadata = {
  title: "Mentions légales",
  description:
    "Identité de l'éditeur, hébergement du site et propriété intellectuelle du logiciel NØDE OS.",
  alternates: { canonical: "/mentions-legales" },
};

export const dynamic = "force-dynamic";

export default function MentionsLegalesPage() {
  const e = identiteEditeur();
  const manquants = champsManquants();

  return (
    <>
      <TitrePage
        titre="Mentions légales"
        chapeau="Informations exigées par l'article 6-III de la loi pour la confiance dans l'économie numérique."
      />

      <AvertissementIncomplet manquants={manquants} />

      <Section titre="Éditeur du service">
        <Fiche
          lignes={[
            ["Dénomination", e.denomination],
            ["Enseigne commerciale", e.enseigne],
            ["Forme juridique", e.formeJuridique],
            // Une entreprise individuelle n'a pas d'existence distincte de la
            // personne qui l'exerce : c'est elle que la loi veut voir nommée.
            ["Entrepreneur individuel", e.responsable],
            ["Capital social", e.capital],
            ["Siège", e.adresse],
            ["Immatriculation", e.rcs],
            ["SIRET", e.siret],
            ["TVA intracommunautaire", e.tvaIntracom],
            ["Régime de TVA", MENTION_FRANCHISE_TVA],
            ["Adresse électronique", e.email],
            ["Téléphone", e.telephone],
            ["Site web", e.siteWeb],
            ["Directeur de la publication", e.directeurPublication],
          ]}
        />
      </Section>

      <Section titre="Hébergement">
        <p>
          Le site node-os.fr, et les espaces ouverts en ligne avant le
          25 novembre 2026, sont hébergés par {HEBERGEUR.denomination},{" "}
          {HEBERGEUR.adresse}.
        </p>
        <p>
          Ces serveurs sont situés en{" "}
          <strong className="font-medium text-ink">{HEBERGEUR.paysServeurs}</strong>.
          Les données qui s&apos;y trouvent ne quittent pas l&apos;Union européenne
          du fait de l&apos;hébergement.
        </p>
        <p>
          NØDE OS installé chez un client est hébergé par ce client, sur son propre
          matériel : l&apos;éditeur n&apos;en est pas l&apos;hébergeur.
        </p>
        <p className="text-[13px]">
          Site de l&apos;hébergeur :{" "}
          <a
            href={HEBERGEUR.site}
            target="_blank"
            rel="noreferrer noopener"
            className="underline underline-offset-2 hover:text-ink"
          >
            {HEBERGEUR.site}
          </a>
        </p>
      </Section>

      <Section titre="Propriété intellectuelle">
        <p>
          Le logiciel NØDE OS, son interface, ses textes, sa charte graphique et sa
          documentation sont protégés par le droit d&apos;auteur. La licence
          accordée au client confère un droit d&apos;usage non exclusif du
          logiciel ; elle n&apos;emporte aucune cession de droits.
        </p>
        <p>
          Le logiciel s&apos;appuie sur des logiciels libres, dont Frappe et ERPNext,
          distribués sous leurs licences respectives. Ces licences demeurent
          applicables à ces composants.
        </p>
        <p>
          <strong className="font-medium text-ink">
            Les données que vous saisissez restent les vôtres.
          </strong>{" "}
          L&apos;éditeur n&apos;acquiert aucun droit de propriété sur vos fichiers,
          vos écritures ni vos documents commerciaux, et ne les exploite pas à ses
          propres fins.
        </p>
      </Section>

      <Section titre="Signalement d'un contenu illicite">
        <p>
          Tout contenu manifestement illicite hébergé sur ce site ou dans un
          espace en ligne peut être
          signalé à l&apos;adresse {e.email || "de contact de l'éditeur"}, en
          précisant l&apos;adresse de la page concernée et le motif du signalement.
        </p>
      </Section>

      <Section titre="Droit applicable">
        <p>
          Le présent site est soumis au droit français. Les conditions de vente
          du logiciel et le règlement des différends sont détaillés dans les{" "}
          <a
            href="/conditions-generales"
            className="underline underline-offset-2 hover:text-ink"
          >
            conditions générales
          </a>
          .
        </p>
      </Section>
    </>
  );
}
