import type { Course } from "./types";

/**
 * Se servir des RH — salariés, congés, notes de frais, présences.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`config/rh.ts`,
 *     `config/accompagnement.ts`, `components/rh/fiche.tsx`) : « Nouveau
 *     salarié », « Soldes de congés », « Nouvelle attribution », « Valider »,
 *     « Approuver », « Refuser », « Rembourser … ». La version précédente parlait
 *     de « Nouveau », d'« Attributions de congés », d'une note « soumise » —
 *     des mots qu'on ne trouvait pas à l'écran ;
 *   • les dates pré-remplies de la fiche salarié, qui faisaient refuser la
 *     fiche sans que personne comprenne pourquoi ;
 *   • des EXERCICES faits dans le vrai RH et vérifiés dans les données : un
 *     solde, une demande de congé, une note de frais — toujours de VRAIES
 *     données, jamais un salarié ou une dépense inventés ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, un examen en SITUATIONS.
 *
 * ⚠️  La paie n'est PAS enseignée : les bulletins du logiciel ne sont pas
 *     conformes à la paie française (`config/rh.ts`, `conformite`). Le cours le
 *     dit, et s'arrête là.
 *
 * Public : tout le monde. Un Collaborateur reçoit « Gestionnaire RH » (HR User)
 * à son arrivée (`lib/tenancy/provisioning.ts`, `defaultAppRoles`) : il crée
 * soldes, demandes et notes de frais. Le planning d'équipe, lui, est réservé
 * au Dirigeant (`lib/planning/service.ts`) : il est décrit, sans exercice.
 */
export const RH_COURSE: Course = {
  id: "logiciel-rh",
  title: "Tenir vos ressources humaines",
  outcome:
    "Tenir les fiches du personnel, ouvrir les soldes, poser et statuer les congés, rembourser une note de frais — et savoir d'où viennent les présences.",
  level: "Débutant",
  duration: "40 min",
  requiredFeature: "rh",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "personnel",
      title: "Le personnel",
      summary: "La fiche salarié, d'où part tout le reste, et ce qu'on en fait quand quelqu'un part.",
      steps: [
        {
          id: "salarie",
          title: "Une fiche salarié acceptée du premier coup",
          objective: "Créer une fiche salarié sans qu'elle soit refusée.",
          blocks: [
            {
              kind: "text",
              content:
                "Le RH range tout en trois groupes : « Personnel » (Salariés, Services, Postes), « Temps & absences » (Congés, Soldes de congés, Présences, Jours fériés) et « Paie & frais » (Bulletins de paie, Notes de frais). Tout part de la fiche salarié : congés, pointage, planning et notes de frais s'y rattachent.",
            },
            {
              kind: "text",
              content:
                "Dans RH › Salariés, « Nouveau salarié ». Obligatoires : « Prénom », « Genre », « Date de naissance », « Date d'entrée » et « Statut » (« En poste », déjà choisi). Dans « Options » : le « Poste », le « Service », l'« E-mail professionnel » et le « Téléphone ».",
            },
            {
              kind: "pitfall",
              title: "Les deux dates pré-remplies",
              content:
                "« Date de naissance » et « Date d'entrée » arrivent remplies avec la date du jour. Tant que la date de naissance n'est pas la vraie, la fiche est refusée : corrigez les deux avant d'enregistrer.",
            },
            {
              kind: "key",
              title: "Le poste et le service se tapent",
              content:
                "Tapez le nom d'un poste ou d'un service qui n'existe pas encore : la liste propose de le créer. Inutile de remplir Services et Postes d'abord.",
            },
            {
              kind: "text",
              content:
                "Enregistrée, la fiche porte « Demande de congé », « Note de frais », « Attribuer des congés » et « Pointer », avec les soldes, les demandes, les frais et les présences du salarié. Une liste du personnel en tableur ? « Importer un fichier » crée toutes les fiches.",
            },
            {
              kind: "question",
              question: "Vous enregistrez une fiche salarié : elle est refusée. Le plus probable ?",
              options: [
                "Le service n'existait pas encore",
                "L'e-mail professionnel manque",
                "La date de naissance est restée sur la date du jour",
                "Il faut d'abord créer le poste",
              ],
              reponse: 2,
              explication:
                "Les deux dates arrivent pré-remplies avec la date du jour, et la fiche est refusée tant que la date de naissance n'est pas la vraie. Le poste et le service se créent en tapant leur nom ; l'e-mail est facultatif.",
            },
          ],
        },
        {
          id: "depart",
          title: "Un départ, une suspension",
          objective: "Tenir le statut à jour sans perdre l'historique.",
          blocks: [
            {
              kind: "text",
              content:
                "Le « Statut » vaut « En poste », « Inactif », « Suspendu » ou « Parti ». Les onglets de la liste en découlent : « En poste », « Inactifs » (Inactif et Suspendu), « Partis ».",
            },
            {
              kind: "key",
              title: "On ne supprime pas, on passe « Parti »",
              content:
                "Un départ : « Statut » sur « Parti », et sa « Date de sortie », que le logiciel exige dès ce statut. Ses congés, ses frais et ses présences restent consultables.",
            },
            {
              kind: "pitfall",
              title: "Croire que la fiche ferme l'accès au logiciel",
              content:
                "La fiche RH tient le dossier ; l'accès à NØDE OS se règle à part, dans les Paramètres. Un départ demande les deux gestes.",
            },
            {
              kind: "question",
              question: "Une salariée quitte l'entreprise à la fin du mois. Sur sa fiche, vous…",
              options: [
                "Passez son « Statut » sur « Parti » et renseignez sa « Date de sortie »",
                "Supprimez la fiche pour libérer la place",
                "Passez son statut sur « Inactif »",
                "Ne touchez à rien : la fiche se ferme avec son compte",
              ],
              reponse: 0,
              explication:
                "« Parti » avec sa date de sortie garde l'historique et la sort des effectifs. Supprimer effacerait ses congés et ses frais ; « Inactif » dit autre chose qu'un départ.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "conges",
      title: "Les congés",
      summary: "D'abord un solde, ensuite une demande, puis une décision.",
      steps: [
        {
          id: "soldes",
          title: "Ouvrir un solde de congés",
          objective: "Attribuer et valider un solde, sans lequel aucun congé ne se pose.",
          blocks: [
            {
              kind: "text",
              content:
                "Sans solde attribué, un salarié ne peut poser aucun congé. Dans RH › Soldes de congés, « Nouvelle attribution » (ou « Attribuer des congés » sur sa fiche) : le « Salarié », le « Type de congé », « Du » et « Au », et les « Jours attribués ».",
            },
            {
              kind: "key",
              title: "Enregistrer, puis Valider",
              content:
                "Une attribution enregistrée n'est qu'un brouillon. C'est « Valider » qui ouvre le solde : avant, aucune demande ne peut s'y imputer.",
            },
            {
              kind: "text",
              content:
                "« Type de congé » affiche les noms du logiciel RH, en anglais ; les listes les montrent en français : « Casual Leave » est « Congés payés », « Compensatory Off » « Récupération », « Leave Without Pay » « Sans solde ». « Du » est pré-rempli au jour même : changez-le si la période commence plus tôt.",
            },
            {
              kind: "text",
              content:
                "Le calendrier « Jours fériés » de l'année a été créé avec votre espace : les jours fériés français et les week-ends ne sont pas décomptés des congés. Pour l'année suivante, RH › Jours fériés, « Nouveau calendrier ».",
            },
            {
              kind: "exercice",
              id: "attribution-conges",
              titre: "Ouvrez un vrai solde de congés",
              consigne:
                "Pour un vrai salarié qui n'a pas encore de solde sur ce type et cette période — un nouvel arrivant, ou un type pas encore ouvert —, attribuez ses jours réels et validez.",
              gestes: [
                "Ouvrez RH › Soldes de congés, puis cliquez « Nouvelle attribution ».",
                "Choisissez le « Salarié » et le « Type de congé ».",
                "« Du » et « Au » : la période ; « Jours attribués » : son vrai solde.",
                "Cliquez « Enregistrer », puis « Valider ».",
              ],
              guide: "conges",
              verification: { fiche: "Leave Allocation", mot: ["solde attribué", "soldes attribués"] },
            },
            {
              kind: "question",
              question: "Un nouvel arrivant veut poser trois jours la semaine prochaine. Rien ne lui est ouvert. Par quoi commencez-vous ?",
              options: [
                "Par sa demande de congé, le solde suivra",
                "Par une présence « En congé » sur chaque jour",
                "Par un nouveau calendrier de jours fériés",
                "Par une attribution sur ce type de congé, enregistrée puis validée",
              ],
              reponse: 3,
              explication:
                "Une demande s'impute sur un solde ouvert : sans attribution validée sur ce type et cette période, il n'y a rien à décompter.",
            },
          ],
        },
        {
          id: "demandes",
          title: "Poser et statuer une demande",
          objective: "Poser une demande de congé, et l'approuver ou la refuser d'un clic.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans RH › Congés, « Nouvelle demande de congé » (ou « Demande de congé » sur la fiche) : le « Salarié », le « Type de congé », « Du », « Au » et la « Date de la demande ». Dans « Options » : « Demi-journée » (une seule, sur le premier jour) et le « Motif ».",
            },
            {
              kind: "text",
              content:
                "La liste range les demandes : « À statuer », « Approuvées », « Refusées ». Sur une demande à statuer, « Approuver » ou « Refuser » : la décision est enregistrée et la demande validée dans la foulée. La fiche affiche le solde du salarié sur ce type.",
            },
            {
              kind: "pitfall",
              title: "Laisser des demandes « À statuer »",
              content:
                "Elles ne décomptent rien et le salarié ne sait pas s'il part. Passez l'onglet « À statuer » en revue chaque semaine.",
            },
            {
              kind: "exercice",
              id: "demande-conge",
              titre: "Posez une vraie demande de congé",
              consigne:
                "Votre prochaine absence réelle, ou celle qu'un collègue vous a demandé de poser : saisissez la demande sur le bon type de congé, avec ses vraies dates.",
              gestes: [
                "Ouvrez RH › Congés, puis cliquez « Nouvelle demande de congé ».",
                "Choisissez le « Salarié » et le « Type de congé ».",
                "« Du » et « Au » : les vraies dates ; « Motif » dans « Options » si utile.",
                "Cliquez « Enregistrer ». La demande attend dans « À statuer ».",
              ],
              ecran: { href: "/rh/conges", libelle: "Ouvrir Congés" },
              verification: { fiche: "Leave Application", mot: ["demande de congé", "demandes de congé"] },
            },
            {
              kind: "question",
              question: "Vous cliquez « Approuver » sur une demande. Que se passe-t-il ?",
              options: [
                "Elle passe « Approuvée » et elle est validée dans la foulée",
                "Elle reste en brouillon jusqu'à un second clic",
                "Le salarié doit confirmer",
                "Le Dirigeant reçoit une demande d'accord",
              ],
              reponse: 0,
              explication:
                "Approuver pose l'état puis valide la demande, d'un seul clic. Elle quitte l'onglet « À statuer » pour « Approuvées ».",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "frais-presences",
      title: "Frais, présences et paie",
      summary: "Rembourser une dépense, lire les présences, et savoir ce que les bulletins ne sont pas.",
      steps: [
        {
          id: "notes-frais",
          title: "Une note de frais, de la saisie au remboursement",
          objective: "Saisir, approuver et rembourser une note de frais.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur la fiche du salarié, « Note de frais » (ou RH › Notes de frais, « Nouvelle note de frais »). « Dépenses » : pour chacune, sa « Nature », sa « Date », un « Détail » et le « Montant ». Le total se calcule à l'enregistrement.",
            },
            {
              kind: "text",
              content:
                "Sur la note, « Approuver » ou « Refuser » : elle est validée dans la foulée, avec le montant accordé. Une fois payée au salarié, « Rembourser … » affiche le montant restant et enregistre le paiement. Les comptes de chaque nature sont réglés d'office.",
            },
            {
              kind: "key",
              title: "« Rembourser » quand l'argent est parti",
              content:
                "Ce bouton enregistre un paiement dans la comptabilité, sur le compte bancaire par défaut. Cliquez-le quand le virement est fait, pas quand vous comptez le faire.",
            },
            {
              kind: "exercice",
              id: "note-frais",
              titre: "Saisissez une vraie note de frais",
              consigne:
                "Une vraie dépense avancée par un salarié — un repas, un déplacement : saisissez-la avec son justificatif sous les yeux. Approuvez-la si c'est votre rôle ; sinon, laissez-la à statuer.",
              gestes: [
                "Ouvrez RH › Notes de frais, puis cliquez « Nouvelle note de frais ».",
                "Choisissez le « Salarié ».",
                "« Dépenses » : la « Nature », la « Date », un « Détail » et le « Montant ».",
                "Cliquez « Enregistrer ». Puis « Approuver », ou laissez-la « À statuer ».",
              ],
              guide: "notes-frais",
              verification: { fiche: "Expense Claim", mot: ["note de frais", "notes de frais"] },
            },
            {
              kind: "question",
              question: "Une note est approuvée ; le virement partira vendredi. Aujourd'hui, vous…",
              options: [
                "Cliquez « Rembourser … » pour ne pas oublier",
                "Attendez vendredi et le virement fait pour cliquer « Rembourser … »",
                "La refusez puis la recréez vendredi",
                "Supprimez la ligne de dépense",
              ],
              reponse: 1,
              explication:
                "« Rembourser … » enregistre un paiement en comptabilité. Cliqué trop tôt, la comptabilité dit payé ce qui ne l'est pas.",
            },
          ],
        },
        {
          id: "presences",
          title: "D'où viennent les présences",
          objective: "Savoir ce que la borne remplit, et corriger l'exception.",
          blocks: [
            {
              kind: "text",
              content:
                "Avec la borne de pointage et l'assiduité activée, les pointages deviennent chaque nuit une journée dans RH › Présences : « Présent », « Absent », « En congé », « Demi-journée » ou « Télétravail », avec les heures. Vous ne saisissez rien ; vous corrigez l'exception.",
            },
            {
              kind: "pitfall",
              title: "Un oubli de code devient une absence",
              content:
                "Pour un salarié rattaché à l'assiduité, chaque jour ouvré sans pointage devient « Absent ». Un oubli se corrige dans RH › Présences, ou par « Pointer » sur sa fiche.",
            },
            {
              kind: "text",
              content:
                "Le « Planning d'équipe », dans Projets, se remplit avec vos fiches salariés en poste et montre, à côté des créneaux, les congés validés et les heures pointées. Le Dirigeant seul l'organise ; chacun retrouve ses créneaux dans sa semaine.",
            },
            {
              kind: "question",
              question: "Un salarié rattaché à l'assiduité a oublié de pointer mardi. Que verrez-vous, et que faites-vous ?",
              options: [
                "Rien : mardi n'apparaîtra pas",
                "Une présence « Présent » posée par défaut",
                "Une journée « Absent » : vous la corrigez dans RH › Présences",
                "Une alerte qui bloque la borne",
              ],
              reponse: 2,
              explication:
                "Chaque jour ouvré sans pointage devient une absence pour un salarié rattaché. C'est à vous de corriger la journée.",
            },
          ],
        },
        {
          id: "paie",
          title: "Les bulletins de paie : ce qu'ils ne sont pas",
          objective: "Savoir pourquoi la paie reste chez l'expert-comptable.",
          blocks: [
            {
              kind: "text",
              content:
                "L'écran RH › Bulletins de paie existe, mais il porte cet avertissement : « Ces bulletins ne sont pas conformes à la paie française ». Ni barèmes URSSAF, ni prélèvement à la source, ni bulletin clarifié, et aucune DSN ne peut en être produite.",
            },
            {
              kind: "key",
              title: "Le danger : un document qui ressemble à un bulletin",
              content:
                "Remis à un salarié, il ne remplit pas votre obligation, et c'est l'employeur qui en répond. Confiez la paie à votre expert-comptable ou à un logiciel agréé ; le RH tient les absences et les frais dont il a besoin.",
            },
            {
              kind: "question",
              question: "Un collègue propose d'imprimer les bulletins du RH pour éviter le cabinet ce mois-ci. Vous répondez…",
              options: [
                "D'accord, si le net à payer est juste",
                "D'accord, après relecture par le Dirigeant",
                "D'accord, mais seulement pour les CDD",
                "Non : ils ne sont pas conformes, la paie reste chez l'expert-comptable",
              ],
              reponse: 3,
              explication:
                "Sans barèmes URSSAF, sans prélèvement à la source et sans DSN, ce document n'est pas un bulletin de paie, même avec un net exact.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous créez la fiche d'une nouvelle recrue : le logiciel refuse d'enregistrer. Que vérifiez-vous d'abord ?",
      options: [
        "Que son poste existe dans « Postes »",
        "Que son e-mail professionnel est rempli",
        "Que la « Date de naissance » n'est pas restée sur la date du jour",
        "Que vous êtes Dirigeant",
      ],
      answerIndex: 2,
      explanation:
        "Les deux dates arrivent pré-remplies avec la date du jour, et la fiche est refusée tant que la date de naissance n'est pas la vraie. Un poste se crée en tapant son nom.",
    },
    {
      id: "q2",
      question: "Un salarié a démissionné, son dernier jour est vendredi. Que faites-vous de sa fiche ?",
      options: [
        "« Statut » sur « Parti », avec sa « Date de sortie » ; l'accès au logiciel se retire à part",
        "Vous la supprimez après son départ",
        "Vous la passez « Suspendu »",
        "Rien : son départ se déduit des présences",
      ],
      answerIndex: 0,
      explanation:
        "« Parti » garde l'historique et exige la date de sortie. La fiche ne ferme pas son accès à NØDE OS : c'est un second geste, dans les Paramètres.",
    },
    {
      id: "q3",
      question: "Une salariée ne peut pas imputer sa demande sur ses congés payés. Son attribution existe, mais en « Brouillon ». Que manque-t-il ?",
      options: [
        "Un calendrier de jours fériés",
        "Une seconde attribution",
        "Que le Dirigeant approuve la demande d'abord",
        "« Valider » sur l'attribution",
      ],
      answerIndex: 3,
      explanation:
        "Une attribution enregistrée n'est qu'un brouillon. « Valider » ouvre le solde, et les demandes peuvent s'y imputer.",
    },
    {
      id: "q4",
      question: "Dans « Type de congé », vous ne trouvez pas « Congés payés ». Que choisissez-vous ?",
      options: [
        "« Privilege Leave »",
        "« Casual Leave », que les listes affichent « Congés payés »",
        "« Leave Without Pay »",
        "Vous créez un type « Congés payés »",
      ],
      answerIndex: 1,
      explanation:
        "Le formulaire affiche les noms du logiciel RH, en anglais ; les listes les montrent en français. « Privilege Leave » s'affiche « Congés exceptionnels », « Leave Without Pay » « Sans solde ».",
    },
    {
      id: "q5",
      question: "Lundi matin, cinq demandes attendent dans l'onglet « À statuer ». Comment les traitez-vous ?",
      options: [
        "Vous les laissez : elles se valident seules à la date du congé",
        "Vous les supprimez et demandez de les reposer",
        "Vous ouvrez chacune et cliquez « Approuver » ou « Refuser »",
        "Vous créez une présence « En congé » pour chaque jour",
      ],
      answerIndex: 2,
      explanation:
        "Une demande se statue d'un clic, là où on la lit ; elle est validée dans la foulée. Rien ne se valide seul.",
    },
    {
      id: "q6",
      question: "Une note de frais est approuvée. Le virement au salarié vient de partir. Dernier geste ?",
      options: [
        "« Rembourser … » sur la note",
        "Une nouvelle note, au montant négatif",
        "Une écriture à saisir dans l'ERP",
        "Rien : l'approbation suffit",
      ],
      answerIndex: 0,
      explanation:
        "« Rembourser … » enregistre le paiement sur le compte bancaire par défaut, et la note n'a plus rien à rembourser. Approuver ne paie rien.",
    },
    {
      id: "q7",
      question: "Un salarié rattaché à l'assiduité a oublié son code jeudi ; il était bien là. Que faites-vous ?",
      options: [
        "Rien : la borne le saura",
        "Vous corrigez sa journée dans RH › Présences",
        "Vous lui donnez un nouveau code",
        "Vous désactivez l'assiduité pour tout le monde",
      ],
      answerIndex: 1,
      explanation:
        "Pour un salarié rattaché, un jour ouvré sans pointage devient « Absent ». La correction se fait dans RH › Présences.",
    },
    {
      id: "q8",
      question: "Le Dirigeant hésite à remettre les bulletins de paie du RH à ses salariés. Que lui dites-vous ?",
      options: [
        "Qu'ils sont valables s'il les signe",
        "Qu'il suffit d'y ajouter le logo",
        "Qu'ils sont valables pour les temps partiels",
        "Qu'ils ne sont pas conformes : la paie reste chez l'expert-comptable ou un logiciel agréé",
      ],
      answerIndex: 3,
      explanation:
        "L'écran le dit lui-même : ni barèmes URSSAF, ni prélèvement à la source, ni DSN. Remis comme bulletins, ils exposent l'employeur.",
    },
  ],
};
