import type { Metadata } from "next";
import { MENTION_FRANCHISE_TVA, identiteEditeur } from "@/config/legal";
import { Liste, Section, TitrePage } from "@/components/rgpd/prose";

export const metadata: Metadata = {
  title: "Conditions générales",
  description:
    "Conditions de vente de NØDE OS, installé chez le client : devis, installation, maintenance, données, responsabilité.",
  alternates: { canonical: "/conditions-generales" },
};

export const dynamic = "force-dynamic";

/**
 * Conditions générales d'utilisation et de vente.
 *
 * ⚠️  Rédigées pour une vente ENTRE PROFESSIONNELS. Si le service venait à être
 *     vendu à des consommateurs, il faudrait y ajouter le droit de rétractation
 *     de quatorze jours et la médiation de la consommation, tous deux
 *     obligatoires et absents ici.
 *
 * ── Révision du 17/09/2026 ──────────────────────────────────────────────────
 *
 * L'article 8 promettait « récupérables 30 jours, puis supprimées de manière
 * irréversible ». Le logiciel ne faisait ni l'un ni l'autre : la fin d'un
 * abonnement payant ramène l'espace à l'offre gratuite SANS rien effacer, et la
 * fermeture d'un espace (`bench drop-site`) ARCHIVE la base au lieu de la
 * détruire, sans qu'aucune tâche ne purge jamais cette archive. Le texte dit
 * désormais ce qui se passe, et `ops/purger-donnees-perimees.sh` tient le délai
 * de 90 jours qu'il annonce.
 *
 * Ajoutés parce que le produit les porte et que le texte n'en disait rien :
 * les crédits d'IA, la prospection, l'enregistrement des réunions, les clés
 * Autopilot, la réserve sur la paie, la facturation électronique, les licences
 * des logiciels libres embarqués, la force majeure, et les engagements de
 * sous-traitant de l'article 28 du RGPD — « la politique vaut accord » ne les
 * énonçait pas.
 *
 * ── Ajout du 19/10/2026 : article 11, l'affiliation ─────────────────────────
 *
 * Les chiffres viennent de `config/parrainage.ts`, que lit aussi la page
 * `/affiliation` : la page et le contrat ne peuvent pas se contredire. Les
 * articles 11 à 13 sont devenus 12 à 14 (aucun renvoi ne les citait). Le
 * parrainage entre clients, publié le même jour dans cet article, en a été
 * retiré quelques heures plus tard : aucune invitation n'avait été envoyée.
 *
 * ── Refonte du 25/11/2026 : NØDE OS s'installe chez le client ──────────────
 *
 * Plus d'abonnement en ligne : les articles 1 à 6, 8, 9, 12 et 13 décrivent une
 * vente sur devis et une installation sur le matériel du client. L'article 11
 * dit le sort des espaces ouverts avant cette date, qui restent hébergés : il
 * garde la règle des 90 jours que tient `ops/purger-donnees-perimees.sh`.
 * L'affiliation (ancien article 11) a été RETIRÉE le même jour, à la demande
 * de l'éditeur, avec la page /affiliation : les articles suivants ont remonté
 * d'un rang.
 * ⚠️  Aucun prix, aucun délai, aucune durée de licence n'est écrit ici : tout
 *     renvoie au devis. Ne pas en ajouter sans décision de l'éditeur.
 *
 * ⚠️  Ce texte a été écrit avec soin mais PAS par un avocat. Le faire relire
 *     avant le premier client payant, en particulier les articles 7, 8 et 9.
 */
export default function ConditionsPage() {
  const e = identiteEditeur();
  const contact = e.email;

  return (
    <>
      <TitrePage
        titre="Conditions générales"
        chapeau="Conditions de vente de NØDE OS, installé chez le client, applicables entre professionnels."
      />

      <Section titre="1. Objet">
        <p>
          Les présentes conditions régissent la fourniture du logiciel de gestion
          NØDE OS, installé par l&apos;éditeur sur le matériel du client, dans ses
          locaux, ainsi que les prestations qui l&apos;accompagnent : installation,
          reprise des données, prise en main, maintenance et développement sur
          mesure. Elles forment, avec le devis accepté, l&apos;intégralité de
          l&apos;accord entre les parties ; en cas de contradiction, le devis
          l&apos;emporte.
        </p>
        <p>
          NØDE OS n&apos;est plus proposé par abonnement en ligne depuis le
          25 novembre 2026. Les espaces ouverts en ligne avant cette date relèvent
          de l&apos;article 11.
        </p>
        <p>
          Le logiciel s&apos;adresse aux professionnels. Le client déclare commander
          pour les besoins de son activité.
        </p>
      </Section>

      <Section titre="2. Démonstration, devis et commande">
        <Liste
          items={[
            "La démonstration est gratuite et n'engage à rien.",
            "Chaque installation fait l'objet d'un devis écrit, qui précise les logiciels retenus, les prestations, le prix, les modalités de paiement, et ce que comprend la maintenance s'il en est convenu une.",
            "La commande est ferme à l'acceptation écrite du devis par le client. Ce qui n'y figure pas n'est pas dû, et toute demande ultérieure fait l'objet d'un devis complémentaire.",
          ]}
        />
      </Section>

      <Section titre="3. Prix et paiement">
        <Liste
          items={[
            "Le prix et son échéancier sont ceux du devis accepté.",
            <>
              Les prix indiqués sont les prix dus, sans taxe à y ajouter :
              l&apos;éditeur relève de la franchise en base de TVA. La mention
              «&nbsp;{MENTION_FRANCHISE_TVA}&nbsp;» figure sur chaque facture, et
              aucune TVA n&apos;est donc déductible par le client.
            </>,
            "Les factures sont payables à l'échéance qu'elles indiquent. Conformément au code de commerce, tout retard donne lieu de plein droit à des pénalités au taux de trois fois l'intérêt légal et à une indemnité forfaitaire de recouvrement de 40 €.",
            "En cas de retard de paiement, l'éditeur peut suspendre ses prestations après en avoir averti le client par écrit. Le logiciel installé et les données du client restent en place : la suspension ne détruit rien.",
          ]}
        />
      </Section>

      <Section titre="4. Installation">
        <p>
          L&apos;éditeur installe les logiciels retenus sur le matériel du client,
          reprend les données convenues au devis et accompagne la prise en main.
          L&apos;installation suppose, du côté du client :
        </p>
        <Liste
          items={[
            "un ordinateur ou un serveur qui reste allumé, relié à son réseau, dont il a la garde ;",
            "un accès à Internet pour les fonctions qui en dépendent — facture électronique, envoi des e-mails, assistants — s'il les active ;",
            "une personne de l'entreprise disponible pour décrire ses clients, ses articles et sa façon de travailler, et pour vérifier les données reprises.",
          ]}
        />
        <p>
          Les dates annoncées sont indicatives, sauf engagement exprès du devis.
          Elles dépendent de ce que le client fournit : matériel, accès, fichiers à
          reprendre. Le client vérifie les données reprises et signale sans tarder
          ce qui ne lui paraît pas conforme.
        </p>
      </Section>

      <Section titre="5. Maintenance, mises à jour et assistance">
        <p>
          Le logiciel fonctionne sur le matériel et le réseau du client :
          l&apos;éditeur ne peut donc pas s&apos;engager sur sa disponibilité.
          Les mises à jour, la maintenance et l&apos;assistance sont assurées dans
          les conditions et pour la durée prévues au devis ; au-delà, elles se
          commandent à part.
        </p>
        <p>
          Lorsqu&apos;une intervention se fait à distance, elle n&apos;a lieu
          qu&apos;à la demande du client, par l&apos;accès qu&apos;il ouvre à cet
          effet et qu&apos;il peut refermer à tout moment.
        </p>
      </Section>

      <Section titre="6. Obligations du client">
        <Liste
          items={[
            "Utiliser le logiciel conformément aux lois et règlements, notamment en matière de protection des données et de facturation.",
            "Assurer la garde du matériel où le logiciel est installé, la sécurité de son réseau et le secret des identifiants de ses collaborateurs. Chaque compte est nominatif.",
            "Sauvegarder ses données, ou vérifier que la sauvegarde convenue au devis s'exécute. Hors d'une prestation de sauvegarde expressément commandée, l'éditeur ne détient aucune copie des données du client et ne peut pas les restituer après une perte.",
            "Informer ses propres salariés et clients des traitements qu'il opère au moyen du logiciel.",
            "Réserver les séquences de prospection à des professionnels, pour une offre en rapport avec leur fonction, et respecter toute désinscription. Le lien de désinscription que le logiciel ajoute à chaque message ne doit pas être retiré.",
            "N'enregistrer une réunion qu'avec l'accord de chacun de ses participants. Le logiciel le demande avant de démarrer ; la décision d'enregistrer, et ce qui en découle, appartiennent au client.",
            "Garder secrètes les clés d'accès Autopilot. Une clé agit avec les droits de la personne qui l'a créée : ce qui est fait avec elle est réputé fait par elle.",
          ]}
        />
      </Section>

      <Section titre="7. Responsabilité">
        <p>
          L&apos;éditeur répond des dommages directs résultant d&apos;un manquement
          prouvé à ses obligations. Sa responsabilité totale est plafonnée aux
          sommes effectivement versées par le client au cours des douze mois
          précédant le fait générateur.
        </p>
        <p>
          Sont exclus les dommages indirects, notamment la perte de chiffre
          d&apos;affaires ou d&apos;image. Aucune limitation ne s&apos;applique en
          cas de faute lourde, de dol, ou d&apos;atteinte aux personnes.
        </p>
        <p>
          Le logiciel produit des documents comptables et commerciaux à partir des
          données saisies.{" "}
          <strong className="font-medium text-ink">
            Le client demeure seul responsable de l&apos;exactitude de ses
            déclarations fiscales et sociales
          </strong>{" "}
          et de la conformité des documents qu&apos;il émet. Trois limites du
          logiciel doivent être connues avant de s&apos;y fier :
        </p>
        <Liste
          items={[
            <>
              <strong className="font-medium text-ink">La paie.</strong>{" "}
              Le module de bulletins est un outil de consultation et de simulation.
              Il n&apos;applique ni les barèmes de cotisations, ni le prélèvement à
              la source, et ne produit pas la déclaration sociale nominative ; un
              avertissement le rappelle à l&apos;écran. Il ne remplace ni un
              logiciel de paie, ni un expert-comptable.
            </>,
            <>
              <strong className="font-medium text-ink">
                La facturation électronique.
              </strong>{" "}
              NØDE OS n&apos;est pas une plateforme agréée par l&apos;administration
              fiscale — ce que la réforme appelait d&apos;abord «&nbsp;plateforme de
              dématérialisation partenaire&nbsp;». Il établit les factures et le
              fichier des écritures comptables. Le client peut relier son
              installation à la plateforme agréée
              partenaire désignée sur la page des sous-traitants : NØDE OS lui
              transmet alors les factures que le client décide d&apos;envoyer, et
              relève celles qu&apos;il reçoit. L&apos;acheminement, l&apos;annuaire et
              la transmission à l&apos;administration relèvent de cette plateforme,
              auprès de laquelle le client détient son propre compte et dont il
              accepte les conditions. Le client reste responsable du choix de sa
              plateforme de réception, de l&apos;exactitude de ses factures et du
              respect de son calendrier d&apos;obligations ; il demeure libre
              d&apos;utiliser toute autre plateforme agréée.
            </>,
            <>
              <strong className="font-medium text-ink">
                L&apos;intelligence artificielle.
              </strong>{" "}
              Les réponses des assistants sont produites par un modèle et peuvent
              être inexactes : elles se vérifient avant toute décision. Un assistant
              propose ; c&apos;est une personne qui valide.
            </>,
          ]}
        />
      </Section>

      <Section titre="8. Données, confidentialité et sous-traitance">
        <p>
          <strong className="font-medium text-ink">
            Les données du client restent chez lui.
          </strong>{" "}
          Elles sont enregistrées sur son matériel ; l&apos;éditeur n&apos;en garde
          aucune copie et n&apos;y accède pas en dehors d&apos;une intervention que
          le client demande. Le client en demeure propriétaire et peut à tout
          moment les exporter dans un format ouvert et exploitable.
        </p>
        <p>
          Lorsqu&apos;il intervient sur l&apos;installation — mise en place, reprise
          de données, maintenance, assistance — l&apos;éditeur peut voir des données
          personnelles. Il agit alors en sous-traitant au sens de l&apos;article 28
          du RGPD et s&apos;engage à :
        </p>
        <Liste
          items={[
            "ne traiter ces données que sur instruction du client, pour la prestation demandée, et jamais pour son propre compte ;",
            "soumettre à la confidentialité toute personne qui y accède ;",
            "n'en emporter aucune copie hors de l'installation du client sans son accord écrit, et détruire toute copie de travail à la fin de l'intervention ;",
            "aider le client à répondre aux demandes des personnes concernées, et à ses propres obligations de sécurité et d'analyse d'impact ;",
            "l'avertir dans les meilleurs délais de toute violation de données dont il aurait connaissance ;",
            "tenir à sa disposition les informations nécessaires pour démontrer le respect de ces engagements.",
          ]}
        />
        <p>
          Certaines fonctions, si le client les active, envoient des données hors
          de son installation : les assistants (vers le prestataire d&apos;IA), la
          facture électronique (vers la plateforme agréée), l&apos;envoi des
          e-mails et les services qu&apos;il relie lui-même. La{" "}
          <a
            href="/politique-confidentialite"
            className="underline underline-offset-2 hover:text-ink"
          >
            politique de confidentialité
          </a>{" "}
          et la page des{" "}
          <a
            href="/sous-traitants"
            className="underline underline-offset-2 hover:text-ink"
          >
            sous-traitants
          </a>{" "}
          les décrivent.
        </p>
      </Section>

      <Section titre="9. Propriété intellectuelle et logiciels libres">
        <p>
          L&apos;éditeur concède au client un droit d&apos;utilisation de NØDE OS
          non exclusif et non cessible, pour ses besoins internes, sur
          l&apos;installation décrite au devis et pour la durée qu&apos;il prévoit.
          Le client n&apos;acquiert aucun droit sur le code propre à l&apos;éditeur,
          la marque ou les contenus de formation au-delà de cet usage. Un
          développement sur mesure suit le même régime, sauf stipulation contraire
          du devis.
        </p>
        <p>
          NØDE OS s&apos;appuie sur des logiciels libres : Frappe Framework (licence
          MIT), ERPNext et Frappe HR (GNU GPL version 3), Frappe CRM (GNU AGPL
          version 3). Ces composants restent régis par leur propre licence, qui
          prévaut pour ce qui les concerne et dont le client bénéficie
          directement. Le code source de ces composants tels qu&apos;ils sont
          installés chez le client, modifications comprises, lui est communiqué
          sur simple demande à l&apos;adresse de contact ci-dessous.
        </p>
      </Section>

      <Section titre="10. Force majeure">
        <p>
          Aucune des parties ne répond d&apos;un manquement dû à un événement qui
          échappe à son contrôle raisonnable : panne générale d&apos;un réseau,
          décision d&apos;une autorité, sinistre. La partie
          empêchée en informe l&apos;autre sans délai. Si l&apos;empêchement dure
          plus de trente jours, chacune peut résilier sans indemnité ; les sommes
          versées pour une période non servie sont alors remboursées au prorata.
        </p>
      </Section>

      <Section titre="11. Espaces ouverts en ligne avant le 25 novembre 2026" id="espaces-en-ligne">
        <p>
          Aucun nouvel espace ne peut être créé en ligne. Les espaces ouverts avant
          le 25 novembre 2026 restent hébergés par l&apos;éditeur, en France, et
          accessibles à leurs utilisateurs. Aucun nouvel abonnement n&apos;y est
          vendu.
        </p>
        <p>
          Pour ces espaces, l&apos;éditeur agit en sous-traitant au sens de
          l&apos;article 28 du RGPD, avec les engagements de l&apos;article 8 et
          les prestataires de la page des sous-traitants. Le client peut à tout
          moment exporter ses données.
        </p>
        <p>
          <strong className="font-medium text-ink">
            La fermeture d&apos;un espace est décidée par son Dirigeant,
          </strong>{" "}
          depuis ses paramètres. Elle est immédiate : l&apos;accès est coupé et les
          données du compte sont supprimées. Pour parer à une fermeture par erreur,
          l&apos;éditeur conserve une archive technique de la base, hors de portée
          de quiconque ; elle est détruite au plus tard 90 jours après, de même que
          les sauvegardes, sauf obligation légale de conservation.
        </p>
        <p>
          Si l&apos;éditeur décide d&apos;arrêter l&apos;hébergement de ces espaces,
          il en avertit chaque Dirigeant par e-mail au moins 30 jours avant, afin
          que les données puissent être exportées ou reprises dans une installation
          chez le client.
        </p>
      </Section>

      <Section titre="12. Durée et résiliation">
        <p>
          La licence et les prestations courent pour la durée prévue au devis. Une
          maintenance souscrite pour une période se résilie à son échéance, selon
          le préavis du devis. Chaque partie peut résilier en cas de manquement
          grave de l&apos;autre, après mise en demeure restée sans effet pendant
          quinze jours. Les prestations déjà réalisées restent dues.
        </p>
        <p>
          La fin du contrat ne retire rien au client de ses données : elles sont
          sur son matériel, et il les exporte librement.
        </p>
      </Section>

      <Section titre="13. Modification des conditions">
        <p>
          Les conditions applicables à une commande sont celles en vigueur au jour
          de l&apos;acceptation du devis. Pour les espaces de l&apos;article 11,
          toute modification est notifiée 30 jours à l&apos;avance.
        </p>
      </Section>

      <Section titre="14. Droit applicable et différends">
        <p>
          Les présentes conditions sont soumises au droit français. En cas de
          différend, les parties rechercheront une solution amiable avant toute
          action ; à défaut, le litige relèvera des tribunaux compétents du siège de
          l&apos;éditeur.
        </p>
        <p className="text-[13px]">
          Toute question sur ces conditions :{" "}
          {contact ? (
            <a
              href={`mailto:${contact}`}
              className="underline underline-offset-2 hover:text-ink"
            >
              {contact}
            </a>
          ) : (
            "adresse de contact de l'éditeur"
          )}
          .
        </p>
      </Section>
    </>
  );
}
