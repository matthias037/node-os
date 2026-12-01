import type { Course } from "./types";

/**
 * Organiser la fabrication avec l'atelier de la gestion.
 *
 * ── Créé le 19/10/2026 ──────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». L'atelier (postes, gammes, nomenclatures, ordres de
 * fabrication, et la GPAO livrée du 13 au 18/10/2026) n'avait aucun cours.
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`config/erp.ts`,
 *     `config/accompagnement.ts`, `components/erp/fiche-atelier.tsx`,
 *     `components/erp/gpao/*`, `app/pointage/page.tsx`) et les faits du journal
 *     des Nouveautés ;
 *   • cinq EXERCICES, un par fiche qui décrit l'atelier, vérifiés dans les
 *     données ; « Montrez-moi » y guide ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, un examen en SITUATIONS.
 *
 * ── Qui peut faire les exercices ────────────────────────────────────────────
 *
 * Postes, opérations, gammes, nomenclatures et ordres de fabrication sont
 * ouverts au rôle Frappe `Manufacturing User` (« Atelier & stock »), et au
 * Dirigeant (`Accounts Manager` l'implique) — pas au rôle de base d'un
 * Collaborateur (« Gestionnaire Stock & Achats », `Stock User`). Le cours le
 * dit dès la première étape. `audience: "everyone"` : le geste n'est pas
 * réservé au Dirigeant, c'est le métier des gens d'atelier.
 *
 * `ecran` : le cours n'est proposé que si le métier affiche les ordres de
 * fabrication — un cabinet de conseil ne fabrique pas.
 */
export const ATELIER_COURSE: Course = {
  id: "logiciel-atelier",
  title: "Organiser la fabrication à l'atelier",
  outcome:
    "Décrire vos machines, la façon dont une pièce se fait et ce qui la compose, puis lancer une fabrication, la pointer et la déclarer — en sachant ce qu'elle coûte.",
  level: "Intermédiaire",
  duration: "50 min",
  requiredFeature: "erp",
  audience: "everyone",
  track: "logiciel",
  ecran: "erp/ordres-fabrication",
  prerequisiteIds: ["logiciel-erp"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "decrire",
      title: "Décrire l'atelier",
      summary: "Les postes, les opérations qui s'y font, et la gamme qui les enchaîne.",
      steps: [
        {
          id: "postes",
          title: "Les postes de travail",
          objective: "Déclarer une machine avec son coût horaire et ses horaires.",
          blocks: [
            {
              kind: "text",
              content:
                "Tout part des postes : ce qu'ils coûtent chiffre chaque opération, leurs horaires planifient l'atelier. Dans l'ordre ensuite : les opérations, la gamme, la nomenclature, puis l'ordre de fabrication.",
            },
            {
              kind: "key",
              title: "Le rôle qu'il faut",
              content:
                "Ces fiches se créent avec le rôle ERP « Atelier & stock », ou en Dirigeant. Le rôle de base d'un collaborateur, « Gestionnaire Stock & Achats », ne le permet pas : demandez-le à votre Dirigeant avant les exercices.",
            },
            {
              kind: "text",
              content:
                "Gestion › Postes de travail (« Presses & machines » en plasturgie). « Nom du poste », « Main-d'œuvre, par heure », puis « Horaires d'ouverture, chaque jour ouvré » : « De (hh:mm) », « À (hh:mm) ». Sous « Options » : énergie, outils, amortissement par heure, et « Fabrications en parallèle ».",
            },
            {
              kind: "pitfall",
              title: "Un poste sans horaires",
              content:
                "Le pilotage compte alors 7 h par jour, et l'affiche : « Horaires non saisis ». Vos dates de fin ne valent que ce que valent ces heures. Saisissez les vraies plages — 08:00 à 12:00, puis 13:30 à 17:00.",
            },
            {
              kind: "exercice",
              id: "poste-travail",
              titre: "Déclarez une vraie machine de l'atelier",
              consigne:
                "Une machine ou un poste réel de votre atelier : déclarez-le avec son coût de main-d'œuvre par heure et ses vraies plages d'ouverture.",
              gestes: [
                "Ouvrez Gestion › Postes de travail, puis cliquez le bouton de création.",
                "« Nom du poste » et « Main-d'œuvre, par heure ».",
                "« Horaires d'ouverture » : au moins une plage, « De (hh:mm) » et « À (hh:mm) ».",
                "Cliquez « Enregistrer » : le « Coût horaire total » se calcule.",
              ],
              guide: "postes-travail",
              verification: { fiche: "Workstation", mot: ["poste déclaré", "postes déclarés"] },
            },
            {
              kind: "question",
              question: "Une opération part chez un traiteur de surface. Comment la déclarer ?",
              options: [
                "Comme un poste ordinaire, avec un coût horaire élevé",
                "Un poste avec « Poste sous-traité » coché, et le délai du sous-traitant",
                "Elle ne se déclare pas",
                "Comme un article acheté",
              ],
              reponse: 1,
              explication:
                "Un poste sous-traité prend son délai au planning sans charger vos machines ; laissez ses coûts horaires à zéro, c'est la facture du sous-traitant qui porte le prix.",
            },
          ],
        },
        {
          id: "operations",
          title: "Les opérations",
          objective: "Nommer les gestes de l'atelier et les rattacher à leur poste.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Opérations, « Nouvelle opération ». « Nom de l'opération » (« Tournage », « Contrôle »…) et son « Poste habituel ». Une opération par geste d'atelier, pas une par pièce.",
            },
            {
              kind: "text",
              content:
                "Sous « Options », « Fiches de travail par lots » : une fiche par lot de pièces, chaque lot fini se déclarant sans attendre la fin de l'ordre. Réglez la taille du lot dans la gamme — laissée à 1, c'est une fiche par pièce.",
            },
            {
              kind: "exercice",
              id: "operation",
              titre: "Nommez une opération de votre atelier",
              consigne:
                "Un geste que votre atelier fait vraiment — tournage, soudure, contrôle : créez l'opération et rattachez-la au poste où elle se fait d'habitude.",
              gestes: [
                "Ouvrez Gestion › Opérations, puis cliquez « Nouvelle opération ».",
                "« Nom de l'opération » : le geste, en un ou deux mots.",
                "« Poste habituel » : le poste où elle se fait.",
                "Cliquez « Enregistrer ».",
              ],
              guide: "operations",
              verification: { fiche: "Operation", mot: ["opération nommée", "opérations nommées"] },
            },
          ],
        },
        {
          id: "gammes",
          title: "La gamme",
          objective: "Décrire dans quel ordre, sur quel poste et en combien de minutes une pièce se fait.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Gammes, « Nouvelle gamme ». « Nom de la gamme » : la pièce ou la famille. Puis « Opérations, dans l'ordre » : sur chaque ligne l'« Opération », le « Poste » et les « Minutes » — les deux derniers sont exigés.",
            },
            {
              kind: "text",
              content:
                "« Réglage » coché : les minutes comptent une fois par ordre, pas par pièce. « Lot » : les pièces faites ensemble dans ces minutes — « 12 min, lot 5 », c'est 5 pièces en 12 minutes.",
            },
            {
              kind: "compare",
              badLabel: "Réglage compté par pièce",
              bad: "60 minutes de mise en route ajoutées à chaque pièce : une série de 5 et une série de 500 ont le même coût unitaire, faux pour les deux.",
              goodLabel: "Réglage coché",
              good: "Les 60 minutes comptent une fois par ordre : la grande série devient moins chère à la pièce, comme dans la réalité.",
            },
            {
              kind: "exercice",
              id: "gamme",
              titre: "Décrivez la gamme d'une vraie pièce",
              consigne:
                "Une pièce que vous fabriquez : décrivez sa gamme, opération par opération, avec le poste et les minutes que vous constatez vraiment.",
              gestes: [
                "Ouvrez Gestion › Gammes, puis cliquez « Nouvelle gamme ».",
                "« Nom de la gamme » : la pièce, ou sa famille.",
                "Une ligne par opération, dans l'ordre : « Opération », « Poste », « Minutes ».",
                "Cochez « Réglage » pour un temps de mise en route.",
                "Cliquez « Enregistrer ».",
              ],
              guide: "gammes",
              verification: { fiche: "Routing", mot: ["gamme décrite", "gammes décrites"] },
            },
            {
              kind: "question",
              question: "Dans une gamme, vous tapez un nom d'opération qui n'existe pas encore. Que se passe-t-il ?",
              options: [
                "La ligne est refusée",
                "L'opération est ignorée",
                "La liste propose de la créer",
                "La gamme s'enregistre sans elle",
              ],
              reponse: 2,
              explication:
                "Le champ propose de créer l'opération, comme le poste : inutile de tout déclarer d'avance.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "composer",
      title: "Ce que vous fabriquez",
      summary: "La nomenclature : les composants d'un produit, et son coût de revient.",
      steps: [
        {
          id: "nomenclatures",
          title: "La nomenclature",
          objective: "Décrire les composants d'un produit et lire son coût de revient.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Nomenclatures (« Recettes » en agroalimentaire) : l'« Article à fabriquer », un article déjà créé, et la « Quantité produite » — 1, ou la taille d'un lot. Dans « Composants », chaque matière ou pièce avec sa « Qté » ; sous « Options », la « Gamme ».",
            },
            {
              kind: "key",
              title: "Le coût de revient se lit sur la fiche",
              content:
                "« Coût matière » + « Coût des opérations » = « Coût de revient ». La matière vient du « Coût unitaire » des composants : sans lui, elle vaut zéro, et le coût n'est plus que du temps machine.",
            },
            {
              kind: "text",
              content:
                "« Perte de fabrication (%) » dit la matière qui ne finit pas en produit : 8 % de perte, une recette de 100 kg en donne 92. « Enregistrer », puis « Valider » : seule une nomenclature validée sert aux ordres de fabrication.",
            },
            {
              kind: "exercice",
              id: "nomenclature",
              titre: "Décrivez la composition d'un vrai produit",
              consigne:
                "Un produit que vous fabriquez réellement : décrivez ses composants et leurs quantités, rattachez sa gamme, puis validez la nomenclature si elle est juste.",
              gestes: [
                "Ouvrez Gestion › Nomenclatures, puis cliquez le bouton de création.",
                "« Article à fabriquer » et « Quantité produite ».",
                "« Composants » : chaque matière ou pièce, et sa « Qté ».",
                "Dans « Options » : la « Gamme ».",
                "Cliquez « Enregistrer », puis « Valider ».",
              ],
              guide: "nomenclatures",
              verification: { fiche: "BOM", mot: ["nomenclature décrite", "nomenclatures décrites"] },
            },
            {
              kind: "question",
              question: "Le « Coût matière » de votre nomenclature affiche 0 €. La cause la plus probable ?",
              options: [
                "La gamme n'est pas rattachée",
                "La nomenclature n'est pas validée",
                "La quantité produite vaut 1",
                "Les composants n'ont pas de « Coût unitaire »",
              ],
              reponse: 3,
              explication:
                "Le coût matière lit le « Coût unitaire » des composants tant qu'ils n'ont pas de stock valorisé. La gamme, elle, alimente le coût des opérations.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "fabriquer",
      title: "Lancer, pointer, déclarer",
      summary: "De l'ordre de fabrication aux pièces finies en stock.",
      steps: [
        {
          id: "ordres",
          title: "Lancer un ordre de fabrication",
          objective: "Créer un ordre et le lancer pour que l'atelier puisse pointer.",
          blocks: [
            {
              kind: "text",
              content:
                "Le plus simple : sur une nomenclature validée, « Lancer une fabrication ». Sinon, Gestion › Ordres de fabrication, « Nouvel ordre de fabrication » : « Article à fabriquer », « Nomenclature », « Quantité à produire », « Début prévu ». Les deux entrepôts sont déjà remplis.",
            },
            {
              kind: "text",
              content:
                "« Enregistrer », puis « Lancer la fabrication » : une fiche de travail par opération de la gamme. Un brouillon ne se modifie pas — il se supprime et se recrée. La liste range les ordres en « À lancer », « En cours », « Terminés », « En pause », « Clos ».",
            },
            {
              kind: "exercice",
              id: "ordre-fabrication",
              titre: "Préparez l'ordre d'une vraie fabrication",
              consigne:
                "Une fabrication que l'atelier va vraiment faire : créez son ordre avec la bonne quantité et la date de début. Ne cliquez « Lancer la fabrication » que si elle part en production.",
              gestes: [
                "Sur la nomenclature validée, cliquez « Lancer une fabrication » — ou Gestion › Ordres de fabrication, « Nouvel ordre de fabrication ».",
                "« Quantité à produire » et « Début prévu ».",
                "Cliquez « Enregistrer ».",
                "Si la production démarre : « Lancer la fabrication ».",
              ],
              guide: "ordres-fabrication",
              verification: { fiche: "Work Order", mot: ["ordre de fabrication créé", "ordres de fabrication créés"] },
            },
            {
              kind: "question",
              question: "Vous ne trouvez pas votre nomenclature dans le champ « Nomenclature » de l'ordre. Pourquoi ?",
              options: [
                "Elle est encore en brouillon : seules les validées sont proposées",
                "Elle n'a pas de gamme",
                "Son article n'est pas stocké",
                "Il faut d'abord un devis",
              ],
              reponse: 0,
              explication:
                "Une nomenclature en brouillon est refusée au moment de préparer l'ordre : le champ ne propose donc que les nomenclatures validées.",
            },
          ],
        },
        {
          id: "pointer-declarer",
          title: "Pointer, puis déclarer la production",
          objective: "Suivre le temps réel et faire entrer les pièces finies en stock.",
          blocks: [
            {
              kind: "text",
              content:
                "À la borne : « Production », « Votre code », puis le « Numéro de production » de la fiche suiveuse ; en fin de travail, les « Pièces bonnes » et les « Pièces rebutées ». Au bureau, la fiche de travail offre « Pointer », puis « Terminer ».",
            },
            {
              kind: "key",
              title: "Le temps pointé fait le coût réel",
              content:
                "Le temps pointé, au coût horaire du poste, donne le « Coût réel des opérations » de l'ordre, à côté du « Coût prévu ». C'est là que se voit l'écart entre la gamme et l'atelier.",
            },
            {
              kind: "text",
              content:
                "Quand la borne reçoit les dernières pièces bonnes d'une fiche, elle la termine et les pièces entrent en stock. Sinon, sur l'ordre : « Déclarer la production », puis « Confirmer » — la matière sort, les pièces entrent.",
            },
            {
              kind: "pitfall",
              title: "« Terminer » une fiche avant la fin",
              content:
                "Les pièces non pointées sont comptées perdues, et leur matière consommée quand même. L'écran le dit et demande « Terminer quand même » : lisez avant de confirmer.",
            },
            {
              kind: "question",
              question: "Une panne arrête une fabrication pour deux jours. Le bon geste sur l'ordre ?",
              options: [
                "« Clore l'ordre »",
                "« Annuler le document »",
                "Rien : les opérateurs ne pointeront pas",
                "« Mettre en pause », puis « Reprendre la fabrication »",
              ],
              reponse: 3,
              explication:
                "La pause garde les fiches intactes, et la borne refuse tout pointage pendant ce temps. Un ordre clos, lui, ne se rouvre pas.",
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "piloter",
      title: "Piloter l'atelier",
      summary: "Les retards, ce qu'il faut fabriquer et acheter, l'entretien des machines, les lots.",
      steps: [
        {
          id: "pilotage-besoins",
          title: "Pilotage atelier et calcul des besoins",
          objective: "Voir ce qui ne tiendra pas sa date, et préparer fabrications et achats d'après les commandes.",
          blocks: [
            {
              kind: "text",
              content:
                "« Pilotage atelier » : qui passe quand sur chaque machine. Onglets « Planning », « Machines », « Charge », « Retards », « En direct ». Chaque retard dit sa cause, et l'écran propose quoi décaler — c'est vous qui déplacez.",
            },
            {
              kind: "text",
              content:
                "« Calcul des besoins » part de vos commandes clients : ce qu'il faut fabriquer et acheter, et pour quand. « Lancer » crée et lance l'ordre ; « Créer la commande » prépare une commande fournisseur en brouillon, par fournisseur habituel — relisez les prix avant de l'envoyer.",
            },
            {
              kind: "question",
              question: "Le calcul des besoins range un achat sous « Sans fournisseur habituel ». Que faire ?",
              options: [
                "Choisir son fournisseur : l'article rejoint sa commande",
                "Créer la commande à la main, à chaque fois",
                "Ignorer la ligne",
                "Lancer une fabrication à la place",
              ],
              reponse: 0,
              explication:
                "Choisi ici, ou dans le « Fournisseur habituel » de l'article, le fournisseur regroupe ses achats en une commande prête à relire.",
            },
          ],
        },
        {
          id: "maintenance-tracabilite",
          title: "Maintenance et traçabilité",
          objective: "Tenir le carnet de chaque machine, et retrouver d'où vient un lot.",
          blocks: [
            {
              kind: "text",
              content:
                "« Maintenance » : l'état de chaque machine, ses entretiens — tous les N jours, ou toutes les N heures pointées — et ses pannes. « Déclarer une panne » sort la machine du planning et compte le temps d'arrêt jusqu'à sa remise en service.",
            },
            {
              kind: "text",
              content:
                "« Traçabilité » : tapez un numéro de lot ou de série, et l'écran dit « D'où il vient » et « Où il est allé » — clients, fabrications. Il faut pour cela « Suivi par lot » ou « Suivi par numéro de série » coché sur l'article, avant son premier mouvement.",
            },
            {
              kind: "question",
              question: "Un client signale un défaut sur un lot livré. Où chercher les autres clients concernés ?",
              options: [
                "Dans la liste des factures de vente",
                "Dans « Traçabilité », par le numéro du lot",
                "Dans « Pilotage atelier »",
                "Dans la fiche du poste de travail",
              ],
              reponse: 1,
              explication:
                "La traçabilité suit le lot de ses entrées à ses sorties : ce qui a servi à le faire, et chez qui il est parti.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous installez une nouvelle presse. Avant de planifier quoi que ce soit dessus, que renseignez-vous ?",
      options: [
        "Seulement son nom",
        "Son coût horaire et ses horaires d'ouverture",
        "Sa marque et son numéro de série",
        "La liste des opérateurs",
      ],
      answerIndex: 1,
      explanation:
        "Le coût horaire chiffre les opérations ; les horaires donnent la capacité que le pilotage compare à la charge. Sans horaires, il compte 7 h par jour.",
    },
    {
      id: "q2",
      question: "Une mise en route de 45 minutes précède chaque série. Comment la porter dans la gamme ?",
      options: [
        "Ajouter 45 minutes au temps de chaque pièce",
        "Ne pas la compter",
        "Créer une gamme par taille de série",
        "Une ligne de 45 minutes avec « Réglage » coché",
      ],
      answerIndex: 3,
      explanation:
        "« Réglage » compte les minutes une fois par ordre. Par pièce, une grande série paraîtrait aussi chère à l'unité qu'une petite.",
    },
    {
      id: "q3",
      question: "Vous lancez un ordre de fabrication. Qu'est-ce qui apparaît pour l'atelier ?",
      options: [
        "Une fiche de travail par opération de la gamme",
        "Une facture en brouillon",
        "Un mouvement de stock validé",
        "Rien tant que la production n'est pas déclarée",
      ],
      answerIndex: 0,
      explanation:
        "« Lancer la fabrication » crée les fiches de travail : c'est sur elles que l'atelier pointe, à la borne ou sur leur fiche.",
    },
    {
      id: "q4",
      question: "Le coût de revient d'une pièce ne compte que du temps machine. Que vérifiez-vous ?",
      options: [
        "Les horaires des postes",
        "Le « Début prévu » de l'ordre",
        "Le « Coût unitaire » de ses composants",
        "Le rôle de la personne qui a créé la nomenclature",
      ],
      answerIndex: 2,
      explanation:
        "Sans « Coût unitaire » sur les composants, le coût matière vaut zéro. La gamme, elle, fait déjà le coût des opérations.",
    },
    {
      id: "q5",
      question: "Un opérateur veut arrêter sa fiche de travail alors que 3 pièces ne sont pas pointées. Que se passe-t-il s'il clique « Terminer » ?",
      options: [
        "Les 3 pièces sont ajoutées au stock",
        "La fiche reste ouverte",
        "Le Dirigeant reçoit une alerte",
        "L'écran avertit qu'elles comptent perdues et demande « Terminer quand même »",
      ],
      answerIndex: 3,
      explanation:
        "Terminer avant la fin compte en perte ce qui n'est pas pointé, matière consommée comprise. C'est dit et confirmé avant d'écrire.",
    },
    {
      id: "q6",
      question: "Un collaborateur au rôle ERP de base veut créer une gamme et n'y arrive pas. Que faire ?",
      options: [
        "Lui donner le rôle Dirigeant",
        "Lui donner le rôle ERP « Atelier & stock »",
        "Créer la gamme à sa place à chaque fois",
        "Changer le métier de l'entreprise",
      ],
      answerIndex: 1,
      explanation:
        "« Atelier & stock » lance et suit les fabrications, pointe les fiches, tient le stock et les articles — ni devis, ni factures. Le rôle Dirigeant ouvre bien plus que l'atelier.",
    },
    {
      id: "q7",
      question: "Vos commandes clients de la semaine demandent de la matière que vous n'avez pas. Le plus rapide ?",
      options: [
        "« Calcul des besoins », puis « Créer la commande » pour chaque fournisseur",
        "Une commande fournisseur par article, à la main",
        "Attendre que le stock passe à zéro",
        "« Pilotage atelier », onglet « Retards »",
      ],
      answerIndex: 0,
      explanation:
        "Le calcul des besoins regroupe les achats par fournisseur habituel et prépare chaque commande en brouillon, à relire avant de l'envoyer.",
    },
    {
      id: "q8",
      question: "Une machine tombe en panne ce matin. Comment l'enlever du planning ?",
      options: [
        "Supprimer son poste de travail",
        "Mettre ses horaires à zéro",
        "« Maintenance », puis « Déclarer une panne »",
        "Clore les ordres qui passent dessus",
      ],
      answerIndex: 2,
      explanation:
        "C'est le geste prévu : la machine sort du planning, et le temps d'arrêt se compte jusqu'à sa remise en service.",
    },
  ],
};
