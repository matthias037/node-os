import type { Metadata } from "next";
import { Section, TitrePage } from "@/components/rgpd/prose";
import { ReglagesCookies } from "@/components/rgpd/reglages-cookies";
import { DUREE_CONSENTEMENT_JOURS } from "@/lib/rgpd/consentement";

export const metadata: Metadata = {
  title: "Cookies",
  description:
    "Quels cookies NØDE OS dépose, à quoi ils servent, et comment accepter ou refuser chacun d'eux.",
  alternates: { canonical: "/cookies" },
};

export const dynamic = "force-dynamic";

/**
 * Page « Cookies ».
 *
 * ── Les réglages sont EN HAUT, avant les explications ───────────────────────
 *
 * Quelqu'un qui arrive ici vient presque toujours changer un choix, pas lire un
 * cours. Reléguer les interrupteurs sous trois écrans de texte reviendrait à
 * rendre le retrait plus difficile que l'acceptation — ce que la réglementation
 * interdit précisément.
 */
export default function CookiesPage() {
  return (
    <>
      <TitrePage
        titre="Cookies et traceurs"
        chapeau="Vous décidez, finalité par finalité. Vos choix prennent effet immédiatement et peuvent être modifiés à tout moment."
      />

      <div className="mb-10">
        <ReglagesCookies />
      </div>

      <Section titre="Ce qu'est un cookie, en une phrase">
        <p>
          Un petit fichier déposé par un site dans votre navigateur, qu&apos;il peut
          relire lors de vos visites suivantes — pour vous garder connecté, ou pour
          compter les visites.
        </p>
      </Section>

      <Section titre="Notre règle">
        <p>
          Rien qui ne soit strictement nécessaire n&apos;est déposé avant que vous
          ayez choisi. Il n&apos;y a pas de « consentement implicite » : continuer à
          naviguer ne vaut pas acceptation, et fermer le bandeau sans choisir
          équivaut à un refus.
        </p>
        <p>
          Nous n&apos;utilisons aucun cookie publicitaire, aucun traceur de réseau
          social, et aucun dispositif permettant de vous suivre sur d&apos;autres
          sites.
        </p>
      </Section>

      {/* ── Dit par nous, et d'abord ──────────────────────────────────────
          La phrase ci-dessus — « aucun dispositif permettant de vous suivre » —
          serait lue comme contredite par un pixel dans un e-mail, même si les
          deux ne visent pas les mêmes personnes : l'une parle de vous sur ce
          site, l'autre du destinataire d'un client. Mieux vaut lever
          l'ambiguïté nous-mêmes que d'avoir à l'expliquer après coup. */}
      <Section titre="Le suivi d'ouverture des e-mails de nos clients">
        <p>
          NØDE OS propose à ses clients une option de suivi d&apos;ouverture sur
          les e-mails qu&apos;ils envoient depuis le logiciel : une image
          invisible, dont le chargement signale que le message a été affiché.
          Elle ne concerne pas votre navigation sur ce site, et rien de tel
          n&apos;est déposé ici.
        </p>
        <p>
          <strong>Elle est désactivée par défaut</strong>, boîte par boîte.
          C&apos;est l&apos;entreprise cliente qui l&apos;active, pour ses propres
          messages : elle en est alors responsable de traitement et doit en
          informer ses destinataires. NØDE OS ne l&apos;active jamais de sa propre
          initiative, ne consulte pas ces signaux et ne les agrège pas.
        </p>
        <p>
          Dans l&apos;autre sens, notre lecteur d&apos;e-mails bloque les images
          distantes des messages que vous recevez : ouvrir un message dans NØDE OS
          ne signale rien à son expéditeur.
        </p>
      </Section>

      <Section titre="Durée de votre choix">
        <p>
          Votre décision est conservée {DUREE_CONSENTEMENT_JOURS} jours, soit
          environ six mois, puis la question vous est reposée. Nous conservons la
          date et le détail de votre choix : c&apos;est ce qui nous permet de
          prouver, si on nous le demande, ce que vous aviez accepté et quand.
        </p>
      </Section>

      <Section titre="Supprimer les cookies déjà posés">
        <p>
          Refuser une finalité empêche tout nouveau dépôt et coupe immédiatement la
          collecte. En revanche, les cookies qu&apos;un tiers a déjà déposés ne
          peuvent être effacés que depuis votre navigateur, dans les réglages de
          confidentialité — souvent sous « Données de sites » ou « Cookies ».
        </p>
        <p className="text-[13px]">
          Attention : supprimer tous les cookies efface aussi votre session et le
          présent choix, qui vous sera donc redemandé.
        </p>
      </Section>

      <Section titre="Une question ?">
        <p>
          Le détail des données traitées, des durées et de vos droits figure dans la{" "}
          <a
            href="/politique-confidentialite"
            className="underline underline-offset-2 hover:text-ink"
          >
            politique de confidentialité
          </a>
          .
        </p>
      </Section>
    </>
  );
}
