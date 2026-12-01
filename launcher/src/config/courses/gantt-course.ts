import type { Course } from "./types";

/**
 * Se servir de Projets — projets, tâches, planning, temps passé.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`config/gantt.ts`,
 *     `config/accompagnement.ts`, `components/gantt/*`, `lib/gantt/fiche.ts`) :
 *     « Nouveau projet », « Nouvelle tâche », « Démarrer », « Terminer »,
 *     « Saisir du temps », les vues « Semaine », « Mois » et « Gantt des
 *     projets », « Poser le créneau » ;
 *   • RETIRÉ : le chapitre sur les dépendances. La version précédente disait
 *     que le planning décale seul la suite quand une tâche glisse, et faisait
 *     poser une dépendance depuis `/app/task`. Rien de tel à l'écran : le Gantt
 *     ne trace pas les dépendances (`components/gantt/diagramme.tsx`) et nos
 *     formulaires ne les saisissent pas ;
 *   • des EXERCICES dans le vrai logiciel, vérifiés dans les données : un vrai
 *     projet, ses tâches datées, le temps réellement passé ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, un examen en SITUATIONS.
 *
 * Public : tout le monde. Un Collaborateur reçoit « Membre de Projet »
 * (Projects User) à son arrivée (`lib/tenancy/provisioning.ts`). Le planning
 * d'équipe est réservé au Dirigeant (`gardeDirigeant`, `lib/planning/service.ts`,
 * et la page `/gantt/equipe`) : il est enseigné, sans exercice, pour que le
 * cours reste faisable par tous.
 */
export const GANTT_COURSE: Course = {
  id: "logiciel-gantt",
  title: "Tenir un planning de projet",
  outcome:
    "Découper un projet en tâches datées, voir sur le planning ce qui glisse, saisir le temps passé — et savoir comment se pose le planning de l'équipe.",
  level: "Intermédiaire",
  duration: "40 min",
  requiredFeature: "gantt",
  audience: "everyone",
  track: "logiciel",
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "projets-taches",
      title: "Projets et tâches",
      summary: "Un projet, des tâches datées, et les gestes qui les font avancer.",
      steps: [
        {
          id: "projet",
          title: "Créer un projet",
          objective: "Créer un projet daté, rattaché à son client.",
          blocks: [
            {
              kind: "text",
              content:
                "Le menu de Projets range tout en trois groupes : « Planning » (Projets, Tâches), « Suivi du temps » (Feuilles de temps) et « Réglages » (Types d'activité). En tête, « Planning » ouvre le calendrier et le Gantt.",
            },
            {
              kind: "text",
              content:
                "Dans Projets › Projets, « Nouveau projet ». Obligatoires : « Nom du projet » et « État » (« En cours », déjà choisi). Posez le « Début prévu » et la « Fin prévue » ; dans « Options », la « Priorité », le « Client » et des « Notes ».",
            },
            {
              kind: "key",
              title: "Le client relie le temps à la facture",
              content:
                "Un projet rattaché à un client relie le temps passé à ce qui sera facturé. Sans client, vous saurez ce que le projet a coûté, pas à qui le facturer.",
            },
            {
              kind: "text",
              content:
                "Enregistré, le projet porte « Nouvelle tâche » et « Saisir du temps » ; fini, « Terminer le projet » (« Rouvrir » s'il le faut). La liste a ses onglets « En cours », « En attente », « Terminés », et une vue « Tableau ».",
            },
            {
              kind: "exercice",
              id: "projet-reel",
              titre: "Créez le projet d'un vrai chantier",
              consigne:
                "Un vrai chantier ou une vraie mission, en cours ou à venir : créez son projet avec ses dates prévues et, s'il y en a un, son client.",
              gestes: [
                "Ouvrez Projets › Projets, puis cliquez « Nouveau projet ».",
                "« Nom du projet » : le chantier ou la mission.",
                "« Début prévu » et « Fin prévue » ; dans « Options », le « Client ».",
                "Cliquez « Enregistrer ».",
              ],
              guide: "projets",
              verification: { fiche: "Project", mot: ["projet créé", "projets créés"] },
            },
            {
              kind: "question",
              question: "Vous voulez savoir, à la fin, combien d'heures facturer à un client pour ce chantier. Quel champ ne pas oublier ?",
              options: ["« Priorité »", "« Notes »", "« Client », dans « Options »", "« État »"],
              reponse: 2,
              explication:
                "Le client relie le temps passé sur le projet à ce qui sera facturé. La priorité et les notes ne servent qu'à vous.",
            },
          ],
        },
        {
          id: "decouper",
          title: "Découper en tâches datées",
          objective: "Produire des tâches suivables, qui apparaissent sur le planning.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur la fiche du projet, « Nouvelle tâche » (ou Projets › Tâches, « Nouvelle tâche ») : l'« Intitulé », le « Projet », le « Début prévu », la « Fin prévue » et l'« État » (« À faire »). Dans « Options » : « Priorité », « Tâche parente », « Jalon », « Avancement (%) », « Description ».",
            },
            {
              kind: "key",
              title: "Sans date, pas de planning",
              content:
                "Une tâche sans date de début ni de fin n'apparaît ni dans la semaine, ni dans le mois, ni sur le Gantt. Le planning compte les tâches sans date : cliquez ce nombre pour les dater.",
            },
            {
              kind: "compare",
              badLabel: "Trop gros",
              bad: "« Refonte du site » — six semaines. Le retard se découvre en semaine cinq.",
              goodLabel: "Suivable",
              good: "« Maquettes des trois pages », « Intégration de l'accueil », « Reprise des contenus » — quelques jours chacune : un glissement se voit tout de suite.",
            },
            {
              kind: "text",
              content:
                "« Tâche parente » découpe un gros lot en sous-tâches, listées sur la fiche du lot. « Jalon » marque une échéance sans durée : une livraison, une réception.",
            },
            {
              kind: "exercice",
              id: "taches-datees",
              titre: "Découpez un vrai projet en tâches datées",
              consigne:
                "Sur un de vos vrais projets, créez les deux ou trois prochaines tâches, chacune avec un « Début prévu » et une « Fin prévue » réalistes.",
              gestes: [
                "Ouvrez la fiche du projet, puis cliquez « Nouvelle tâche ».",
                "« Intitulé » : ce qu'il y a à faire, en livrable qu'on peut montrer.",
                "Vérifiez le « Projet » ; posez « Début prévu » et « Fin prévue ».",
                "Cliquez « Enregistrer ». Recommencez pour la tâche suivante.",
              ],
              guide: "taches",
              verification: { fiche: "Task", filtres: [["exp_end_date", "is", "set"]], mot: ["tâche datée", "tâches datées"] },
            },
            {
              kind: "question",
              question: "Une tâche existe dans la liste, mais vous ne la voyez nulle part sur le planning. Pourquoi ?",
              options: [
                "Elle n'a pas de date de début ni de fin",
                "Elle est « À faire »",
                "Elle n'a pas de tâche parente",
                "Elle n'est pas un jalon",
              ],
              reponse: 0,
              explication:
                "Le planning est un axe de temps : sans date, une tâche n'y a pas de place. Le planning compte les tâches sans date, et ce nombre se clique pour les dater.",
            },
          ],
        },
        {
          id: "avancer",
          title: "Faire avancer une tâche",
          objective: "Tenir l'état des tâches à jour d'un clic.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur la fiche d'une tâche « À faire » : « Démarrer » la passe « En cours », « Terminer » la clôt. En cours : « Terminer », ou « À relire » si quelqu'un doit vérifier ; à relire : « Terminer » ou « Reprendre ». Terminée : « Rouvrir ».",
            },
            {
              kind: "text",
              content:
                "« Terminée le » se pose seul quand la tâche est terminée depuis sa fiche. Dans la liste, la vue « Tableau » range les tâches en colonnes — « À faire », « En cours », « À relire », « Terminée », « En retard » — et une carte se glisse d'une colonne à l'autre.",
            },
            {
              kind: "pitfall",
              title: "Laisser des tâches dépassées sans décision",
              content:
                "Un planning qu'on ne relit pas devient faux en quelques semaines. Chaque semaine, pour chaque tâche dépassée : terminée, replanifiée à une vraie date, ou abandonnée.",
            },
            {
              kind: "question",
              question: "Vous commencez ce matin une tâche « À faire ». Le bon geste ?",
              options: [
                "Changer sa « Fin prévue »",
                "« Démarrer » sur sa fiche",
                "La passer « À relire »",
                "Rien jusqu'à ce qu'elle soit finie",
              ],
              reponse: 1,
              explication:
                "« Démarrer » la passe « En cours » : l'équipe voit qu'elle est prise. « À relire » sert quand le travail est fait et doit être vérifié.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "planning",
      title: "Le planning",
      summary: "La semaine, le mois, le Gantt — et vos rendez-vous au même endroit.",
      steps: [
        {
          id: "vues",
          title: "Trois vues, trois questions",
          objective: "Choisir la vue qui répond à la question posée.",
          blocks: [
            {
              kind: "text",
              content:
                "Projets › Planning s'ouvre sur la « Semaine », heure par heure, du lundi au vendredi ou sur « 7 jours ». « Mois » montre le mois case par case. « Gantt des projets » aligne les tâches sur un axe de temps, de 4 à 16 semaines.",
            },
            {
              kind: "compare",
              badLabel: "Mauvaise vue",
              bad: "Chercher dans le Gantt ce que vous faites jeudi : il faut suivre chaque barre jusqu'à la colonne du jour.",
              goodLabel: "Bonne vue",
              good: "« Semaine » pour « que fais-je jeudi ? » ; « Gantt des projets » pour « qu'est-ce qui déborde, qu'est-ce qui se chevauche ? ».",
            },
            {
              kind: "text",
              content:
                "Chaque source a sa couleur : « Mon planning », « Rendez-vous », « Relances CRM », « Tâches », « Congés », « Absences de l'équipe ». « Rendez-vous » ouvre « Nouveau rendez-vous » ; « Importer » reprend un fichier .ics de Google Agenda, d'Outlook ou d'Apple, sans doublon.",
            },
            {
              kind: "pitfall",
              title: "Attendre du Gantt qu'il trace les dépendances",
              content:
                "Il ne les dessine pas, et ne décale rien seul. Quand une tâche glisse, c'est à vous de replanifier celles qui l'attendent.",
            },
            {
              kind: "question",
              question: "Le client demande si la livraison tient au 15. Quelle vue ouvrez-vous ?",
              options: ["« Semaine »", "« Mois »", "Le « Tableau » des tâches", "« Gantt des projets », filtré sur son projet"],
              reponse: 3,
              explication:
                "Le Gantt montre les durées côte à côte : ce qui déborde après le 15 se voit d'un coup d'œil. « Filtrer par projet » isole le chantier.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "temps",
      title: "Le temps passé",
      summary: "Ce qu'un projet a vraiment coûté, en heures.",
      steps: [
        {
          id: "feuille",
          title: "Saisir une feuille de temps",
          objective: "Saisir et valider le temps passé sur un projet.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur la fiche d'un projet, « Saisir du temps » : le projet est déjà rempli. « Temps passé » : une ligne par activité — l'« Activité », la « Tâche », le « Début » et les « Heures ». Choisissez le « Salarié » si la feuille est à son nom.",
            },
            {
              kind: "key",
              title: "Une feuille compte une fois validée",
              content:
                "« Enregistrer » la garde en brouillon, à corriger ; « Valider » la fait compter dans le temps passé du projet. La liste range les feuilles : « Brouillons », « Validées ».",
            },
            {
              kind: "text",
              content:
                "Les activités courantes sont déjà là (Planification, Recherche, Exécution, Communication…) ; d'autres se règlent dans Réglages › Types d'activité. À l'atelier, la borne de pointage de production prépare les feuilles toute seule, en brouillon.",
            },
            {
              kind: "exercice",
              id: "temps-passe",
              titre: "Saisissez le temps réellement passé",
              consigne:
                "Le temps que vous avez réellement passé hier ou aujourd'hui sur un projet : saisissez-le ligne par ligne, puis validez la feuille.",
              gestes: [
                "Ouvrez la fiche du projet, puis cliquez « Saisir du temps ».",
                "« Salarié » : votre fiche, si vous en avez une.",
                "« Temps passé » : l'« Activité », la « Tâche », le « Début » et les « Heures ».",
                "Cliquez « Enregistrer », puis « Valider ».",
              ],
              guide: "temps",
              verification: { fiche: "Timesheet", mot: ["feuille de temps", "feuilles de temps"] },
            },
            {
              kind: "question",
              question: "La borne de production a préparé une feuille de temps pour un opérateur. Où en est-elle ?",
              options: [
                "Validée : elle compte déjà",
                "En brouillon, pour que vous la corrigiez avant de la valider",
                "Supprimée chaque nuit",
                "Envoyée au client",
              ],
              reponse: 1,
              explication:
                "La borne laisse la feuille en brouillon : vous la corrigez si besoin, et c'est « Valider » qui la fait compter.",
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "equipe",
      title: "Le planning d'équipe",
      summary: "Qui travaille où, et quand — posé par le Dirigeant, reçu par chacun.",
      steps: [
        {
          id: "creneaux",
          title: "Poser les créneaux de l'équipe",
          objective: "Savoir comment se pose le planning d'équipe, et où chacun retrouve le sien.",
          blocks: [
            {
              kind: "text",
              content:
                "Projets › Planning d'équipe : une ligne par salarié en poste, une colonne par jour. Le Dirigeant seul l'organise ; chacun retrouve ses créneaux dans sa « Semaine » du Planning, et dans son agenda s'il l'a relié.",
            },
            {
              kind: "text",
              content:
                "Le « + » d'une case ouvre « Nouveau créneau » : le genre (Chantier, Atelier, Bureau, Déplacement…), « De » et « À » ou un horaire type (« Journée 8 h – 17 h »…). « Pour » le rattache à une affaire, un projet ou un ordre de fabrication ; « Répéter » le pose sur d'autres jours. Puis « Poser le créneau ».",
            },
            {
              kind: "text",
              content:
                "Un créneau se glisse vers un autre jour ou un autre salarié ; « Copier une semaine » recopie une semaine dans celle affichée, qui doit être vide. Les congés validés et les heures pointées à la borne s'affichent à côté.",
            },
            {
              kind: "key",
              title: "Les alertes préviennent, elles n'empêchent rien",
              content:
                "Chevauchement, congé, repos de moins de 11 heures, semaine de plus de 48 heures : l'écran le signale, et c'est le Dirigeant qui décide.",
            },
            {
              kind: "question",
              question: "Un créneau signale un repos de moins de 11 heures avec la veille. Que fait le logiciel ?",
              options: [
                "Il refuse le créneau",
                "Il le décale au lendemain",
                "Il l'affiche en alerte et laisse le Dirigeant décider",
                "Il prévient le salarié par e-mail",
              ],
              reponse: 2,
              explication:
                "Les alertes préviennent, elles n'empêchent rien. Le repos quotidien reste une obligation : c'est au Dirigeant de corriger.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous ouvrez un chantier qui sera facturé au temps passé. À la création du projet, qu'est-ce qui compte le plus ?",
      options: [
        "Son « Client », pour relier le temps à la facture",
        "Sa « Priorité » « Haute »",
        "Des « Notes » détaillées",
        "Un « État » « En attente »",
      ],
      answerIndex: 0,
      explanation:
        "Le client relie le temps passé à ce qui sera facturé. Le reste aide à s'organiser, pas à facturer.",
    },
    {
      id: "q2",
      question: "Un collègue se plaint : « mes tâches n'apparaissent pas sur le planning ». Que vérifiez-vous ?",
      options: [
        "Qu'elles ont une tâche parente",
        "Qu'elles sont « En cours »",
        "Qu'elles portent un « Début prévu » ou une « Fin prévue »",
        "Qu'elles sont des jalons",
      ],
      answerIndex: 2,
      explanation:
        "Sans date, une tâche n'a pas de place sur un axe de temps. Le planning les compte, et ce nombre se clique pour les dater.",
    },
    {
      id: "q3",
      question: "« Refonte du site », une seule tâche de six semaines. Que lui reprochez-vous ?",
      options: [
        "Rien, c'est plus simple à suivre",
        "Elle devrait être un jalon",
        "Elle devrait être « Urgente »",
        "Son retard ne se verra qu'à la fin : découpez-la en tâches de quelques jours",
      ],
      answerIndex: 3,
      explanation:
        "Une tâche courte qui glisse se voit tout de suite. « Tâche parente » garde le lot, et ses sous-tâches se suivent une à une.",
    },
    {
      id: "q4",
      question: "Vous avez fini une tâche ; un collègue doit vérifier avant livraison. Le bon état ?",
      options: ["« Terminée »", "« À relire »", "« À faire »", "« Annulée »"],
      answerIndex: 1,
      explanation:
        "« À relire » dit que le travail est fait et attend une vérification ; le relecteur clique ensuite « Terminer » ou « Reprendre ».",
    },
    {
      id: "q5",
      question: "Une tâche prend trois jours de retard ; deux autres ne peuvent commencer qu'après elle. Que fait le planning ?",
      options: [
        "Rien seul : c'est à vous de replanifier les deux suivantes",
        "Il décale seul les deux suivantes",
        "Il bloque les deux suivantes",
        "Il prévient le client",
      ],
      answerIndex: 0,
      explanation:
        "Le Gantt ne trace pas les dépendances et ne décale rien. La revue de la semaine sert à ça.",
    },
    {
      id: "q6",
      question: "Vous voulez savoir ce que vous avez jeudi : rendez-vous, tâches, relances. Quelle vue ?",
      options: ["« Gantt des projets »", "La liste des tâches", "La « Semaine » du Planning", "Les feuilles de temps"],
      answerIndex: 2,
      explanation:
        "La semaine réunit, heure par heure et en couleurs, rendez-vous, tâches, relances du CRM, congés et votre planning.",
    },
    {
      id: "q7",
      question: "Vous avez saisi votre feuille de temps et cliqué « Enregistrer ». Le temps n'apparaît pas sur le projet. Pourquoi ?",
      options: [
        "Il faut attendre la nuit",
        "La tâche n'est pas terminée",
        "Le projet n'a pas de client",
        "La feuille est en brouillon : il manque « Valider »",
      ],
      answerIndex: 3,
      explanation:
        "Une feuille enregistrée reste en brouillon. Validée, elle compte dans le temps passé du projet.",
    },
    {
      id: "q8",
      question: "Vous êtes salarié et voulez savoir où vous travaillez lundi. Où regardez-vous ?",
      options: [
        "Dans votre « Semaine » du Planning, ou votre agenda relié",
        "Dans Planning d'équipe, que vous modifiez",
        "Dans vos feuilles de temps",
        "Dans RH › Présences",
      ],
      answerIndex: 0,
      explanation:
        "Le Dirigeant pose les créneaux de l'équipe ; chacun reçoit les siens dans sa semaine, et dans son agenda s'il l'a relié.",
    },
  ],
};
