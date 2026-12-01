import type { Metadata } from "next";
import { HEBERGEUR, identiteEditeur } from "@/config/legal";
import { Liste, Section, TitrePage } from "@/components/rgpd/prose";

export const metadata: Metadata = {
  title: "Politique de confidentialité",
  description:
    "NØDE OS installé chez vous : vos données restent sur votre matériel. Ce que traitent ce site et les espaces en ligne existants, et vos droits.",
  alternates: { canonical: "/politique-confidentialite" },
};

export const dynamic = "force-dynamic";

/**
 * Politique de confidentialité.
 *
 * ── Révision du 17/09/2026 : la page décrivait le logiciel du 1er septembre ──
 *
 * En deux semaines, six traitements étaient apparus sans y figurer : la photo de
 * profil, les demandes de support, les Discussions, l'audio des réunions, les
 * listes de prospection, les pointages. Et une ligne était devenue FAUSSE : les
 * conversations avec les assistants y étaient « conservées le temps du
 * traitement », alors qu'elles sont enregistrées en base depuis le 04/09
 * (migration 040) pour suivre la personne d'un appareil à l'autre.
 *
 * ⚠️  Chaque durée ci-dessous correspond à un MÉCANISME, pas à une intention :
 *       • journal d'accès, 30 jours   → `roll_keep_for 720h` (Caddyfile.commun)
 *       • blocage, 7 jours au plus    → `bantime.maxtime = 1w` (ops/fail2ban)
 *       • sauvegardes serveur, 14 j   → `RETENTION_DAYS` (ops/backup.sh)
 *       • copie hors serveur, 60 j    → `RETENTION_JOURS` (ops/recuperer-sauvegardes.sh)
 *       • conversations IA, 30 j    → `CONVERSATIONS_JOURS` (ops/purger-donnees-perimees.sh)
 *       • archive d'un espace fermé et lettre d'information, 90 j et 3 ans
 *                                     → ops/purger-donnees-perimees.sh
 *       • demande de démo, 3 ans après la demande → `DEMANDES_DEMO_ANNEES`
 *                                     (ops/purger-donnees-perimees.sh), sur
 *                                     `demandes_demo.recue_le` (migration 085).
 *       • candidature d'affilié, 3 ans → `CANDIDATURES_ANNEES` (migration 089)
 *                                     La piste ouverte dans le CRM de l'éditeur
 *                                     suit SON suivi commercial : aucune tâche
 *                                     ne l'efface — dit tel quel ci-dessous
 *       • carnet de contacts relu, 24 h → `expire_le` (migration 063) : un
 *                                     carnet périmé n'est plus servi
 *                                     (`lib/contacts/depot.ts`), et il est
 *                                     retiré toutes les cinq minutes par
 *                                     `purgerCarnetsExpires`
 *                                     (`/api/internal/agendas`, ops/scheduler.sh)
 *                                     — et il n'entre dans aucune
 *                                     sauvegarde (`TABLES_SANS_CONTENU`,
 *                                     ops/lib/sauvegarde-postgres.sh) : sans
 *                                     cela, les 14 et 60 jours des deux lignes
 *                                     du dessus l'emporteraient sur ses 24 h
 *       • rangement des documents, jusqu'au retrait → `rangements` et
 *                                     `rangement_fichiers` (migration 065) :
 *                                     supprimées en cascade avec le compte
 *                                     relié et avec l'entreprise, et par
 *                                     `retirerRangement` (`lib/rangement`)
 *       • Documents d'entreprise, jusqu'au retrait → `retirer`
 *                                     (`lib/documents-entreprise/service.ts`)
 *                                     efface le document, ses passages et son
 *                                     original ; la cascade (migration 092) et
 *                                     `effacerLesOriginauxDe` (`/api/tenant`)
 *                                     les emportent avec l'entreprise ; les
 *                                     sauvegardes (ops/backup.sh) les gardent
 *                                     jusqu'à leur rotation, 14 et 60 jours
 *       • position d'une adresse sur la carte du CRM, 13 mois sans demande →
 *                                     `POSITIONS_MOIS` (ops/purger-donnees-perimees.sh),
 *                                     sur `positions_adresses.demandee_le`
 *                                     (migration 074) ; supprimée en cascade
 *                                     avec l'entreprise
 *       • marchés publics déjà vus, 13 mois sans visite →
 *                                     `MARCHES_MOIS` (ops/purger-donnees-perimees.sh),
 *                                     sur `marches_vus.vu_le` (migration 076) :
 *                                     des numéros d'avis publics et une date,
 *                                     par personne ; supprimée en cascade avec
 *                                     la personne et avec l'entreprise
 *       • numéro d'un téléphone prévenu par WhatsApp, jusqu'au « STOP » →
 *                                     `couperCanalWhatsApp`
 *                                     (`lib/connecteurs/whatsapp/depot.ts`)
 *                                     efface le numéro et ses empreintes dès
 *                                     que la personne répond STOP ; le reste
 *                                     part avec le canal (suppression par le
 *                                     Dirigeant) et avec l'entreprise
 *       • journal des messages WhatsApp, 90 j → `WHATSAPP_JOURS`
 *                                     (ops/purger-donnees-perimees.sh) : un
 *                                     identifiant de message, une date, un
 *                                     état — jamais un texte ni un numéro
 *       • invitation WhatsApp, 1 jour après son échéance → retirée à la
 *                                     création de la suivante
 *                                     (`creerInvitation`) et par la purge
 *       • dossiers ouverts à l'assistant, jusqu'à leur fermeture → la ligne
 *                                     de `dossiers_ouverts` (migration 070) :
 *                                     l'identifiant et le nom du dossier, une
 *                                     date, un compteur — jamais un fichier.
 *                                     Supprimée par `fermerDossier` et
 *                                     `fermerLesDossiers` (`lib/dossiers`), en
 *                                     cascade avec le compte relié et avec
 *                                     l'entreprise
 *       • rendez-vous lus, jamais conservés → aucune table ne porte un
 *                                     rendez-vous ; `rendezvous_lectures`
 *                                     (migration 066) ne garde que la demande
 *                                     et la trace de la dernière lecture (une
 *                                     date, un nombre, un mot), supprimées par
 *                                     `cesserLaLecture` (`lib/agenda`), en
 *                                     cascade avec le compte relié et avec
 *                                     l'entreprise
 *       • relève d'une boîte Microsoft 365, jusqu'à l'arrêt → la ligne de
 *                                     `mail_releves_microsoft` (migration 067)
 *                                     est supprimée par `arreterReleve`
 *                                     (`lib/mail/releve-depot.ts`), en cascade
 *                                     avec la boîte et avec l'entreprise. Les
 *                                     messages copiés, eux, sont chez Frappe
 *                                     comme ceux de toute boîte : rien ne les
 *                                     retire à l'arrêt, et la page le dit
 *     Changer l'un sans l'autre fait mentir cette page. Toute nouvelle donnée
 *     personnelle s'ajoute ICI avant d'être collectée.
 */
export default function ConfidentialitePage() {
  const e = identiteEditeur();
  const contact = e.contactRgpd || e.email;

  return (
    <>
      <TitrePage
        titre="Politique de confidentialité"
        chapeau="Ce que nous faisons de vos données, pourquoi, et ce que vous pouvez exiger de nous."
      />

      {/* ── 25/11/2026 : NØDE OS s'installe chez le client ──────────────────
          Les espaces en ligne existent toujours (plus aucune inscription) : le
          tableau ci-dessous reste donc VRAI pour eux et pour ce site, et rien
          n'en a été retiré. Ce qui est nouveau, c'est le cas d'une installation
          chez le client, où ces données ne sont pas chez nous — dit ici d'abord. */}
      <Section titre="Si NØDE OS est installé chez vous">
        <p>
          Depuis le 25 novembre 2026, NØDE OS s&apos;installe sur le matériel de
          l&apos;entreprise, dans ses locaux.{" "}
          <strong className="font-medium text-ink">
            Vos données sont alors chez vous, pas chez nous
          </strong>{" "}
          : comptes, mots de passe, clients, devis, salariés et conversations sont
          enregistrés sur votre serveur. Nous n&apos;en gardons aucune copie, et
          les durées de conservation comme les sauvegardes sont celles que vous
          décidez.
        </p>
        <Liste
          items={[
            <>
              <strong className="font-medium text-ink">Vous en êtes responsable de traitement.</strong>{" "}
              Nous ne voyons vos données que lors d&apos;une intervention que vous
              demandez — installation, reprise de données, maintenance,
              assistance. Nous agissons alors en <em>sous-traitant</em>, sur votre
              instruction, sans rien emporter sans votre accord écrit.
            </>,
            <>
              <strong className="font-medium text-ink">Ce qui sort de chez vous, seulement si vous l&apos;activez.</strong>{" "}
              Les assistants transmettent vos demandes au prestataire d&apos;IA ; la
              facture électronique transmet vos factures à la plateforme agréée ;
              une recherche sur le web confie ses mots aux moteurs ; les services
              que vous reliez vous-même reçoivent ce que vous leur envoyez. La page
              des sous-traitants les nomme.
            </>,
            <>
              <strong className="font-medium text-ink">Ce que nous gardons de vous.</strong>{" "}
              Les coordonnées de votre entreprise, nos échanges, le devis et les
              factures : c&apos;est la relation commerciale, dont nous sommes
              responsables de traitement.
            </>,
          ]}
        />
        <p>
          La suite de cette page décrit ce que traite le site node-os.fr —
          demande de démonstration, mesure de fréquentation — et les espaces
          ouverts en ligne avant le 25 novembre 2026, qui restent hébergés par nos
          soins.
        </p>
      </Section>

      <Section titre="Sur ce site et dans les espaces en ligne : deux rôles">
        <p>
          NØDE OS y traite deux familles de données, sous deux statuts différents. La
          distinction n&apos;est pas théorique : elle décide de qui répond de quoi.
        </p>
        <Liste
          items={[
            <>
              <strong className="font-medium text-ink">
                Les données de votre compte
              </strong>{" "}
              — votre nom, votre adresse e-mail, votre entreprise, votre abonnement.
              Nous en sommes <em>responsables de traitement</em> : nous décidons
              pourquoi et comment elles sont traitées.
            </>,
            <>
              <strong className="font-medium text-ink">
                Les données que vous saisissez dans les logiciels
              </strong>{" "}
              — vos clients, vos devis, vos salariés, vos projets. Nous n&apos;en
              sommes que <em>sous-traitants</em> : c&apos;est vous qui décidez,
              nous ne faisons qu&apos;exécuter vos instructions. Nous ne les
              consultons pas, ne les revendons pas, et ne les utilisons pour aucune
              autre finalité.
            </>,
          ]}
        />
      </Section>

      <Section titre="Ce que nous collectons, et pourquoi">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-ink-faint">
                <th className="py-2 pr-3 font-medium">Données</th>
                <th className="py-2 pr-3 font-medium">Finalité</th>
                <th className="py-2 pr-3 font-medium">Base légale</th>
                <th className="py-2 font-medium">Conservation</th>
              </tr>
            </thead>
            <tbody className="align-top">
              {[
                [
                  "Nom, adresse e-mail, entreprise",
                  "Créer et tenir votre compte",
                  "Exécution du contrat",
                  "Durée du contrat, puis 3 ans",
                ],
                [
                  "Photo de profil, si vous en ajoutez une",
                  "Vous reconnaître au sein de votre équipe",
                  "Exécution du contrat",
                  "Jusqu'à son retrait, ou la fin du compte",
                ],
                [
                  "Mot de passe (haché, jamais lisible)",
                  "Vous authentifier",
                  "Exécution du contrat",
                  "Durée du contrat",
                ],
                [
                  "Coordonnées de facturation",
                  "Établir et encaisser les factures",
                  "Obligation légale",
                  "10 ans (code de commerce)",
                ],
                [
                  "Adresse IP et journal d'accès",
                  "Sécurité, blocage des tentatives répétées",
                  "Intérêt légitime",
                  "30 jours ; un blocage, 7 jours au plus",
                ],
                [
                  "Demandes adressées au support",
                  "Vous répondre et suivre la demande",
                  "Exécution du contrat",
                  "Durée du contrat",
                ],
                [
                  "Conversations avec les assistants",
                  "Produire la réponse, et vous laisser la retrouver",
                  "Exécution du contrat",
                  "30 jours après le dernier message, ou avant si vous les supprimez. Une conversation épinglée est conservée tant qu'elle l'est",
                ],
                // ⚠️  Les Documents d'entreprise (20/10/2026, migrations 092 et
                //     093). Ouverts espace par espace : la ligne le dit, sans
                //     quoi elle décrirait chez tous un traitement qui n'a lieu
                //     que chez certains.
                [
                  "Documents d'entreprise que le Dirigeant dépose, au forfait Pro Business là où la fonction est ouverte : le fichier d'origine, son texte et son découpage pour la recherche",
                  "Permettre aux assistants de l'entreprise d'y chercher et de citer le document d'où vient leur réponse",
                  "Exécution du contrat",
                  "Jusqu'à leur retrait par le Dirigeant, ou la suppression de l'espace, fichier d'origine compris ; puis jusqu'à la rotation des sauvegardes",
                ],
                [
                  "Crédits d'IA consommés, par personne",
                  "Facturer, et laisser le Dirigeant suivre la consommation",
                  "Exécution du contrat",
                  "Durée du contrat",
                ],
                [
                  "Demande de démonstration : coordonnées professionnelles, réponses au questionnaire et créneaux proposés",
                  "Préparer la démonstration et vous recontacter",
                  "Mesures précontractuelles prises à votre demande",
                  "La demande : 3 ans après son envoi. La fiche ouverte dans notre suivi commercial : jusqu'à ce que vous demandiez sa suppression, ou 3 ans après notre dernier échange",
                ],
                // ⚠️  25/11/2026 : la vente sur devis. Aucune table nouvelle : la
                //     fiche vit dans le suivi commercial de l'éditeur (même
                //     règle que la demande de démonstration), les factures
                //     suivent la ligne « Coordonnées de facturation ».
                [
                  "Devis et commande d'une installation : coordonnées professionnelles, échanges, devis, factures",
                  "Établir le devis, réaliser l'installation, facturer",
                  "Mesures précontractuelles, puis exécution du contrat ; obligation légale pour les factures",
                  "Les factures : 10 ans (code de commerce). La fiche de notre suivi commercial : jusqu'à ce que vous demandiez sa suppression, ou 3 ans après notre dernier échange",
                ],
                [
                  "Candidature d'affilié reçue avant la fermeture du programme, le 25 novembre 2026 : coordonnées professionnelles et réponses au questionnaire",
                  "Avoir étudié la candidature ; plus aucune n'est recueillie",
                  "Mesures précontractuelles prises à votre demande",
                  "3 ans après son envoi",
                ],
                // ⚠️  Le compte NØDE CAD (24/10/2026, migration 097) : une adresse
                //     prouvée, sans espace. La durée est tenue par
                //     `ops/purger-donnees-perimees.sh`.
                [
                  "Compte NØDE CAD : adresse e-mail confirmée par un code, dates d'ouverture et de dernier téléchargement, nombre de téléchargements",
                  "Ouvrir le téléchargement gratuit de NØDE CAD, et vous prévenir d'une mise à jour importante du logiciel",
                  "Exécution du contrat",
                  "3 ans après votre dernier téléchargement ou votre dernier code confirmé",
                ],
                // ⚠️  NØDE IA dans NØDE CAD (24/10/2026, migration 098), RETIRÉ
                //     le 25/11/2026 : plus aucune question n'est transmise. Les
                //     compteurs des mois passés restent jusqu'à leur durée.
                [
                  "NØDE IA dans NØDE CAD, retiré le 25 novembre 2026 : état de l'abonnement ou de l'essai et consommation des mois passés (nombre de demandes, volume traité, pages lues). Plus aucune question ni aucun fichier n'est transmis",
                  "Garder la trace des essais et abonnements passés, et facturer ce qui était dû",
                  "Exécution du contrat",
                  "3 ans après la fin du dernier abonnement ou essai",
                ],
                // La liaison d'une IA à NØDE CAD (25/11/2026, `/api/cad/mcp`) :
                // tout passe en mémoire, rien n'est écrit.
                [
                  "Liaison de votre IA à NØDE CAD : les demandes de votre IA et les réponses de votre onglet, transmises entre les deux",
                  "Faire passer les demandes de l'IA que vous avez branchée à votre onglet NØDE CAD",
                  "Exécution du contrat",
                  "Non conservées : la liaison n'existe qu'en mémoire, tant que votre onglet est ouvert",
                ],
                [
                  "Adresse e-mail et adresse IP à l'inscription à la lettre d'information",
                  "Vous l'envoyer, et prouver votre accord",
                  "Consentement",
                  "Jusqu'à la désinscription, puis 3 ans comme preuve",
                ],
                // ⚠️  Ces deux lignes disent ce que la mesure enregistre
                //     (migrations 026 et 071) ET pour combien de temps — tenu
                //     par `ops/purger-donnees-perimees.sh`. « 30 jours » était
                //     écrit ici jusqu'au 11/10/2026 sans que rien n'efface : la
                //     durée est désormais de 13 mois (décision de l'éditeur), et
                //     un mécanisme la tient.
                [
                  "Étape atteinte à l'inscription, ce qui y a été tenté (une adresse envoyée, un bouton Google ou Microsoft cliqué — jamais leur contenu) et le site d'où vous arriviez, sous un identifiant aléatoire sans lien avec vous",
                  "Repérer où le parcours bloquait, et quel canal amenait des inscriptions. Plus rien n'est enregistré depuis la fermeture des inscriptions en ligne, le 25 novembre 2026",
                  "Intérêt légitime (mesure anonyme)",
                  "13 mois",
                ],
                [
                  "Compteurs par jour du site public : pages consultées, nombre de jours où un même navigateur revient (un témoin qui ne porte que ce nombre et deux dates), provenance des visites (le nom du site d'origine, jamais la page ni la recherche), refus rencontrés à l'inscription — des totaux, sans aucun identifiant",
                  "Mesurer la fréquentation et corriger ce qui bloque",
                  "Intérêt légitime (mesure anonyme)",
                  "13 mois",
                ],
                [
                  "Écrans ouverts, par entreprise et par jour",
                  "Savoir quels modules servent",
                  "Intérêt légitime",
                  "13 mois",
                ],
                // ⚠️  Le temps passé (29/10/2026, migration 101). La table ne
                //     garde que deux totaux par entreprise et par jour ; ce qui
                //     distingue les personnes vit en mémoire et n'est jamais
                //     écrit (`lib/admin/presence.ts`). Purge à 13 mois.
                [
                  "Temps passé dans le logiciel et nombre de personnes actives, par entreprise et par jour — des totaux, sans nom ni heure",
                  "Savoir combien le logiciel sert, et à combien de personnes",
                  "Intérêt légitime",
                  "13 mois",
                ],
                // ⚠️  La carte du CRM (12/10/2026). Ce que NØDE OS garde n'est
                //     PAS l'adresse : une empreinte, la précision obtenue et
                //     deux coordonnées (`positions_adresses`, migration 074).
                //     L'adresse elle-même reste dans la fiche de la piste, chez
                //     le client. La durée est tenue par la purge quotidienne.
                [
                  "Si vous ouvrez la carte du CRM : pour chaque adresse de piste déjà placée, une empreinte de cette adresse et ses deux coordonnées — sans l'adresse elle-même, ni le nom de la piste. L'adresse est envoyée une fois au service de géocodage de l'IGN, par notre serveur",
                  "Ne pas redemander chaque adresse à chaque ouverture de la carte",
                  "Exécution du contrat",
                  "13 mois après la dernière ouverture de la carte qui l'a demandée, ou la fin du compte",
                ],
                // ⚠️  La veille des marchés publics (12/10/2026). Pour dire ce qui
                //     est NOUVEAU depuis la dernière visite, il faut se souvenir
                //     de ce qui avait été montré : des numéros d'avis du BOAMP —
                //     publics — et une date, par personne (`marches_vus`,
                //     migration 076). Ni le contenu des avis, ni ce que la
                //     personne en a lu. La durée est tenue par la purge quotidienne.
                [
                  "Si vous ouvrez les marchés publics du CRM : la date de votre dernière visite et les numéros des avis qui vous ont été affichés — des numéros d'avis publics, pas leur contenu",
                  "Vous signaler les marchés parus depuis votre dernière visite",
                  "Exécution du contrat",
                  "13 mois après votre dernière visite, ou la fin du compte",
                ],
                [
                  "Date de la dernière lecture de votre lien d'agenda, et famille de l'application qui l'a lu (« Google Agenda », « Outlook »…)",
                  "Vous montrer que votre abonnement d'agenda fonctionne",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous renouveliez ou coupiez le lien, ou la fin du compte",
                ],
                [
                  "Si vous reliez votre compte Microsoft 365 ou Google : son adresse, le jeton d'accès que le fournisseur nous remet (chiffré), et la liste des échéances écrites dans votre agenda",
                  "Tenir vos échéances à jour dans votre agenda Outlook ou Google Agenda",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous déliiez le compte — le jeton est alors détruit aussitôt — ou la fin du compte",
                ],
                [
                  "Si vous reliez votre boîte Microsoft 365 ou Outlook.com pour envoyer : son adresse, et le jeton d'accès que Microsoft nous remet (chiffré). Les messages envoyés sont conservés avec vos autres messages",
                  "Envoyer vos devis, vos factures et vos relances depuis votre adresse",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous déliiez le compte — le jeton est alors détruit aussitôt — ou la fin du compte",
                ],
                [
                  "Si vous demandez à recevoir dans NØDE OS les messages de votre boîte Microsoft 365 ou Outlook.com : les messages reçus dans votre boîte de réception — expéditeur, destinataires, objet, texte, pièces jointes — copiés dans votre messagerie ; et, pour suivre la relève, la date du dernier message copié, le nombre de messages copiés et le bilan de la dernière relève",
                  "Vous faire lire et traiter votre courrier dans NØDE OS, et rattacher la réponse d'un client au devis ou à la facture qu'elle concerne",
                  "Exécution du contrat",
                  "Le suivi de la relève : jusqu'à ce que vous arrêtiez la réception — il est alors effacé aussitôt — ou la fin du compte. Les messages copiés font partie de ce que vous confiez au logiciel (ci-dessous) : ils restent dans votre espace tant qu'il existe",
                ],
                [
                  "Si vous faites relire votre carnet de contacts Google ou Outlook : le nom, l'organisation, la fonction, une adresse e-mail et un téléphone de chaque contact. Aucun jeton d'accès n'est conservé",
                  "Vous laisser cocher les contacts à ajouter aux pistes de votre CRM",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous ayez fini — le carnet relu est alors effacé — et 24 heures au plus. Les contacts que vous ajoutez deviennent des données de votre CRM",
                ],
                [
                  "Si le Dirigeant fait ranger les devis et les factures de l'entreprise dans son Google Drive ou son OneDrive : l'adresse de son compte, le jeton d'accès que le fournisseur nous remet (chiffré), et la liste de ce qui a été déposé — le numéro du document et le nom du fichier, qui porte celui du client. Le PDF lui-même n'est pas conservé chez nous",
                  "Déposer vos documents dans votre stockage, et ne jamais les y déposer deux fois",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous retiriez le rangement ou déliiez le compte — la liste et le jeton sont alors détruits aussitôt — ou la fin du compte. Les fichiers déposés sont chez Google ou Microsoft : c'est vous qui les y supprimez",
                ],
                [
                  "Si vous demandez l'affichage de vos rendez-vous : l'adresse de votre compte Google ou Microsoft 365, le jeton d'accès que le fournisseur nous remet (chiffré), la date de votre demande et celle de la dernière lecture. Vos rendez-vous eux-mêmes ne sont pas conservés : ils sont lus à l'ouverture de votre accueil, affichés, puis oubliés",
                  "Vous montrer, sur votre accueil, vos rendez-vous d'aujourd'hui et de demain",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous retiriez votre demande ou déliiez le compte — la demande est alors effacée aussitôt, et le jeton détruit si le compte ne servait qu'à cela — ou la fin du compte",
                ],
                [
                  "Si vous ouvrez des dossiers de votre Google Drive ou de votre OneDrive à votre assistant : l'adresse de votre compte, le jeton d'accès que le fournisseur nous remet (chiffré), la liste des dossiers que vous avez cochés — leur nom et leur identifiant —, la date du dernier regard et le nombre de fichiers lus. Vos fichiers eux-mêmes ne sont pas conservés : ce que votre assistant en lit figure dans la conversation où vous le lui avez demandé, et nulle part ailleurs",
                  "Laisser votre assistant chercher et lire dans les dossiers que vous avez choisis, quand vous le lui demandez",
                  "Exécution du contrat",
                  "Jusqu'à ce que vous refermiez le dossier ou déliiez le compte — la liste est alors effacée aussitôt, et le jeton détruit si le compte ne servait qu'à cela — ou la fin du compte. Ce qui a été lu suit le sort de la conversation",
                ],
                [
                  "Si le Dirigeant organise le planning de l'équipe : pour chaque créneau, le salarié (le nom de sa fiche), le jour, les heures, la pause, le genre de travail, un titre, un lieu, une note du Dirigeant et, s'il y en a un, le document servi (une affaire, un projet, un ordre de fabrication). Le salarié retrouve ses propres créneaux dans sa semaine et, s'il l'a relié, dans son agenda — sans la note du Dirigeant",
                  "Organiser le travail de l'équipe, et donner à chacun son emploi du temps",
                  "Exécution du contrat",
                  "13 mois après le jour du créneau, ou la fin du compte",
                ],
                [
                  "Si vous vous inscrivez aux notifications WhatsApp de votre entreprise : votre numéro de téléphone, ou l'identifiant que WhatsApp vous attribue, tel que WhatsApp nous le transmet quand vous nous écrivez (chiffré) ; et, pour chaque message qui vous est envoyé, son identifiant, sa date et son état de remise — jamais son texte, ni l'heure à laquelle vous l'avez lu",
                  "Vous prévenir sur votre téléphone de ce que le Dirigeant a choisi d'annoncer, et ne pas dépasser le nombre de messages du mois",
                  "Votre consentement : c'est vous qui envoyez le message d'inscription, depuis votre téléphone",
                  "Votre numéro : jusqu'à ce que vous répondiez STOP — il est alors effacé aussitôt — ou que le Dirigeant supprime ce branchement, ou la fin du compte. La trace des messages : 90 jours",
                ],
              ].map((l) => (
                <tr key={l[0]} className="border-b border-line last:border-0">
                  <td className="py-2 pr-3 text-ink">{l[0]}</td>
                  <td className="py-2 pr-3">{l[1]}</td>
                  <td className="py-2 pr-3">{l[2]}</td>
                  <td className="py-2">{l[3]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[13px]">
          La mesure d&apos;usage des écrans et du temps passé est comptée{" "}
          <strong className="font-medium text-ink">par entreprise et par jour</strong>,
          jamais par personne : aucun identifiant de salarié n&apos;est enregistré.
          Il est donc impossible, y compris pour nous, de savoir qui a ouvert quoi,
          ni qui a passé combien de temps. Pour compter les personnes connectées en
          ce moment sans en compter une deux fois, le serveur garde en mémoire,
          deux minutes au plus, une empreinte de chaque compte actif : elle
          n&apos;est jamais écrite en base et disparaît à chaque redémarrage.
        </p>
      </Section>

      <Section titre="Ce que vous confiez au logiciel">
        <p>
          Tout ce que vous et vos collaborateurs saisissez : fiches clients et
          prospects, devis et factures, salariés, congés, notes de frais, présences
          et pointages, projets et temps passés, messages échangés dans Discussions,
          boîtes e-mail rattachées, listes de prospection, études de marché,
          réunions enregistrées. Ces données restent dans votre espace tant
          qu&apos;il existe ; vous en supprimez ce que vous voulez, quand vous
          voulez.
        </p>
        <p>
          Vous en êtes le responsable de traitement. Informer vos salariés, vos
          clients et vos prospects de ce que vous faites de leurs données vous
          revient, et trois usages demandent une attention particulière :
        </p>
        <Liste
          items={[
            <>
              <strong className="font-medium text-ink">La prospection.</strong>{" "}
              Les séquences du Growth Engine s&apos;adressent à des professionnels,
              pour une offre en rapport avec leur fonction. Chaque message porte un
              lien de désinscription que le logiciel impose et honore aussitôt.
              Quand un assistant relève, à votre demande, l&apos;adresse
              professionnelle qu&apos;une entreprise publie sur son site, le
              message qu&apos;il prépare dit au destinataire où cette adresse a été
              lue et porte ce même lien ; rien ne part sans votre accord. Une
              adresse désinscrite n&apos;est plus démarchée par une séquence, et un
              assistant qui la retrouve sur le web ne lui écrit plus.
            </>,
            <>
              <strong className="font-medium text-ink">
                L&apos;enregistrement des réunions.
              </strong>{" "}
              Sessions ne démarre pas tant que le consentement des participants
              n&apos;a pas été recueilli. La décision d&apos;enregistrer, elle, est la
              vôtre.
            </>,
            <>
              <strong className="font-medium text-ink">Le pointage.</strong>{" "}
              La borne identifie un salarié par un code, jamais par une empreinte ni
              par un visage : aucune donnée biométrique n&apos;est traitée.
            </>,
          ]}
        />
      </Section>

      <Section titre="Où sont hébergés ce site et les espaces en ligne">
        <p>
          Une installation chez vous est hébergée par vous, sur votre matériel.
          Ce site et les espaces ouverts en ligne avant le 25 novembre 2026 le
          sont, eux, sur des serveurs situés en{" "}
          <strong className="font-medium text-ink">{HEBERGEUR.paysServeurs}</strong>,
          chez {HEBERGEUR.denomination}. Chaque entreprise cliente dispose de sa
          propre base de données, isolée des autres par trois barrières
          indépendantes : le nom de domaine, la base applicative, et un cloisonnement
          appliqué par le moteur de base de données lui-même.
        </p>
        <p>
          Les sauvegardes sont quotidiennes. Celles du serveur sont gardées
          14 jours ; une copie chiffrée est conservée hors du serveur, en France,
          sous le seul contrôle de l&apos;éditeur, pendant 60 jours. Lorsqu&apos;un
          espace est fermé, l&apos;archive technique de sa base est détruite au plus
          tard 90 jours après.
        </p>
      </Section>

      <Section titre="Qui d'autre y accède">
        <p>
          Uniquement les prestataires strictement nécessaires au fonctionnement du
          service, chacun lié par contrat et n&apos;ayant accès qu&apos;à ce que sa
          mission exige. La liste complète, avec les pays concernés et les garanties
          applicables, est publiée sur la page{" "}
          <a
            href="/sous-traitants"
            className="underline underline-offset-2 hover:text-ink"
          >
            sous-traitants
          </a>
          . Elle distingue ceux que nous avons choisis des services que vous
          branchez vous-même — votre messagerie, votre agenda, votre compte
          Microsoft 365 ou Google, un salon Teams, Slack, Discord ou Google Chat, un outil
          d&apos;automatisation — et qui
          n&apos;agissent alors que sur votre instruction.
        </p>
        <p>
          <strong className="font-medium text-ink">
            Nous ne vendons aucune donnée, et n&apos;en cédons à aucun annonceur.
          </strong>
        </p>
      </Section>

      {/* ── Ce que Google exige de lire ici (11/10/2026) ─────────────────────
          Pour valider l'application, Google relit cette page et y cherche
          comment nous accédons aux données de SES utilisateurs, ce que nous en
          faisons, où elles sont gardées et à qui elles vont — puis
          l'engagement à respecter ses règles (« Google API Services User Data
          Policy », exigences d'« utilisation limitée »).

          ⚠️  Chaque phrase décrit ce que le code fait, fonction par fonction
              (`lib/agenda/`, `lib/contacts/`, `lib/google-drive/`,
              `lib/dossiers/`). Une fonction Google de plus = une phrase de
              plus ICI, avant de la demander à Google.
          ⚠️  L'engagement final est une promesse publique : ne jamais
              l'affaiblir, et ne rien livrer qui le contredise (publicité,
              revente, entraînement d'un modèle sur ces données). */}
      <Section titre="Les données reçues de Google">
        <p>
          Quand vous reliez un compte Google, NØDE OS ne demande à Google que ce
          que la fonction choisie exige, et vous l&apos;accordez sur l&apos;écran
          de Google, fonction par fonction : votre adresse et votre nom pour vous
          connecter ; vos rendez-vous d&apos;aujourd&apos;hui et de demain pour les
          afficher sur votre accueil ; votre carnet de contacts pour vous laisser
          choisir ceux à copier dans votre CRM ; les seuls agendas et fichiers que
          NØDE OS crée lui-même, pour y écrire vos échéances et y déposer vos devis
          et vos factures ; et, si vous l&apos;ouvrez, la lecture des dossiers que
          vous cochez pour votre assistant.
        </p>
        <p>
          Ces informations ne servent qu&apos;à vous rendre ces fonctions, visibles
          à l&apos;écran. Vos rendez-vous sont affichés sans être conservés ; votre
          carnet est gardé vingt-quatre heures au plus, le temps de votre choix ;
          ce que votre assistant lit dans un dossier n&apos;est transmis à notre
          prestataire d&apos;IA que pour produire la réponse que vous demandez.
          Elles ne sont ni vendues, ni cédées, ni utilisées pour de la publicité, ni
          pour entraîner un modèle d&apos;intelligence artificielle, et personne chez
          NØDE ne les lit, sauf pour traiter une demande de support ou un incident
          de sécurité avec votre accord, ou si la loi l&apos;exige. Délier votre
          compte, depuis l&apos;écran des connecteurs, efface l&apos;autorisation.
        </p>
        <p>
          L&apos;utilisation par NØDE OS des informations reçues des API de Google,
          et leur transfert vers toute autre application, respectent les règles de
          Google relatives aux données des utilisateurs (Google API Services User
          Data Policy), y compris ses exigences d&apos;utilisation limitée (Limited
          Use requirements).
        </p>
      </Section>

      <Section titre="Intelligence artificielle">
        <p>
          Les demandes adressées aux assistants sont transmises à notre prestataire
          d&apos;IA pour produire la réponse. Elles ne servent pas à entraîner de
          modèle. L&apos;historique de vos conversations est conservé dans votre
          espace, pour que vous le retrouviez d&apos;un appareil à l&apos;autre ;
          vous pouvez effacer chaque conversation.
        </p>
        {/* ⚠️  Écrit d'après le code (lib/ia/conversations.ts), pas d'après une
            intention. Le partage (`tenants.ai_conversations_shared`) vaut TRUE
            par défaut et AUCUN écran ne le modifie : ne pas réécrire « dans les
            paramètres » tant qu'il n'existe pas. L'accès de l'éditeur est une
            règle d'exploitation, pas une barrière technique (25/09/2026). */}
        <p>
          <strong className="font-medium text-ink">Qui peut les lire.</strong>{" "}
          Chacun ne voit que ses propres conversations, à une exception près : le
          Dirigeant voit aussi celles de son équipe tant que le partage des
          conversations est actif, ce qui est le réglage par défaut. Un salarié, lui,
          ne voit jamais que les siennes. Le Dirigeant peut nous demander de couper ce
          partage. NØDE, qui administre les serveurs, peut techniquement accéder aux
          conversations : nous ne le faisons que pour traiter une demande de support
          ou un incident de sécurité, avec l&apos;accord de la personne concernée,
          sauf obligation légale.
        </p>
        <p>
          <strong className="font-medium text-ink">
            Une conversation s&apos;efface d&apos;elle-même 30 jours après son dernier
            message.
          </strong>{" "}
          Ce que l&apos;on confie à un assistant — des chiffres, des noms, une
          difficulté — n&apos;a pas à s&apos;accumuler indéfiniment. Le délai court
          depuis le dernier message, non depuis le premier : une conversation que vous
          reprenez ne disparaît pas. Pour en garder une plus longtemps, épinglez-la :
          les conversations épinglées ne sont jamais effacées automatiquement. La même
          règle vaut pour les échanges avec les agents du CRM.
        </p>
        <p>
          Lorsqu&apos;un assistant ou une étude de marché cherche sur le web, seuls
          les mots de la recherche quittent NØDE OS : notre serveur les confie à
          son moteur de recherche, un logiciel libre que nous hébergeons, qui les
          transmet à quatre moteurs : Google, Bing, DuckDuckGo et Yahoo. Ni votre
          compte, ni votre adresse IP ne les accompagnent.
          Lorsque ces moteurs refusent de répondre, la recherche peut être confiée
          à Brave Search, directement ou par l&apos;intermédiaire de Mistral AI. Comme pour les autres
          moteurs, seuls les mots de la recherche partent : ni votre compte, ni
          l&apos;adresse IP de votre poste.
          Ces moteurs étant établis aux États-Unis ou y transférant des données,
          évitez d&apos;y faire chercher le
          nom d&apos;une personne si vous ne souhaitez pas qu&apos;il quitte
          l&apos;Union européenne.
        </p>
        <p>
          Les réunions enregistrées via le module Sessions ne le sont
          qu&apos;après recueil du consentement explicite des participants, bloquant
          tant qu&apos;il n&apos;est pas donné. L&apos;enregistrement est transmis au
          même prestataire d&apos;IA pour être transcrit, puis conservé dans votre
          espace avec sa transcription jusqu&apos;à ce que vous supprimiez la
          session.
        </p>
        <p>
          Au forfait Pro Business, là où la fonction est ouverte, le Dirigeant peut
          déposer des Documents d&apos;entreprise : conditions générales, tarifs,
          procédures. Un PDF ou une image est transmis tel quel au même prestataire
          d&apos;IA pour en lire le texte ; un fichier Word, Excel ou texte est lu sur
          nos serveurs. Le fichier d&apos;origine et son texte sont conservés dans
          votre espace, cloisonnés des autres entreprises, jusqu&apos;à ce que le
          Dirigeant les retire — ou jusqu&apos;à la suppression de l&apos;espace. Les
          assistants de tous les membres de l&apos;entreprise y cherchent ; les
          extraits qu&apos;ils en reçoivent sont masqués de leurs adresses e-mail,
          numéros de téléphone, IBAN et clés d&apos;API avant chaque envoi au modèle.
        </p>
        <p>
          Un assistant propose, et c&apos;est une personne qui valide. Une tâche
          Autopilot n&apos;agit que dans le cadre que son auteur a programmé, avec
          ses droits et jamais davantage. Aucune décision produisant des effets
          juridiques à l&apos;égard d&apos;une personne n&apos;est prise de manière
          automatisée.
        </p>
      </Section>

      <Section titre="Vos droits">
        <p>
          Vous disposez des droits d&apos;accès, de rectification, d&apos;effacement,
          de limitation, d&apos;opposition et de portabilité prévus par le règlement
          général sur la protection des données.
        </p>
        <Liste
          items={[
            <>
              Pour les données de votre compte, écrivez à{" "}
              {contact ? (
                <a
                  href={`mailto:${contact}`}
                  className="underline underline-offset-2 hover:text-ink"
                >
                  {contact}
                </a>
              ) : (
                "l'adresse de contact de l'éditeur"
              )}
              . Nous répondons sous un mois.
            </>,
            <>
              Pour les données saisies dans les logiciels, adressez-vous
              d&apos;abord à l&apos;entreprise qui vous emploie : c&apos;est elle qui
              en décide. Nous l&apos;assistons dans sa réponse.
            </>,
            <>
              En cas de désaccord persistant, vous pouvez saisir la{" "}
              <a
                href="https://www.cnil.fr/fr/plaintes"
                target="_blank"
                rel="noreferrer noopener"
                className="underline underline-offset-2 hover:text-ink"
              >
                CNIL
              </a>
              .
            </>,
          ]}
        />
      </Section>

      <Section titre="Sécurité">
        <p>
          Les mots de passe sont hachés et jamais stockés en clair. Les échanges sont
          chiffrés par TLS, et le cookie de session n&apos;est transmis que sur une
          connexion chiffrée. Les secrets des connecteurs sont chiffrés au repos, et
          une vérification refuse leur enregistrement si le chiffrement ne peut pas
          être garanti. Les adresses qui multiplient les tentatives de connexion
          sont bloquées automatiquement.
        </p>
        <p>
          Les sauvegardes sont quotidiennes, une copie chiffrée en est tenue hors du
          serveur, et leur restauration est éprouvée chaque semaine.
        </p>
        <p>
          En cas de violation de données susceptible d&apos;engendrer un risque pour
          vos droits, nous notifions la CNIL dans les 72 heures et vous informons
          sans délai lorsque le risque est élevé.
        </p>
      </Section>

      <Section titre="Modifications">
        <p>
          Toute modification substantielle de cette politique est notifiée par
          e-mail aux clients et aux Dirigeants des espaces en ligne, au moins
          30 jours avant son entrée en vigueur. Dernière révision : 25 novembre
          2026, lorsque NØDE OS a cessé d&apos;être proposé par abonnement en
          ligne.
        </p>
      </Section>
    </>
  );
}
