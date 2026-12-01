import type { Course } from "./types";

/**
 * Se servir de la gestion : vendre, facturer, encaisser, acheter.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`config/erp.ts`,
 *     `config/accompagnement.ts`, `components/erp/fiche-erp.tsx`) : « Nouveau
 *     devis », « Valider », « Convertir en facture », « Encaisser », « Créer un
 *     avoir », « Régler ». La version précédente envoyait vers le Desk de
 *     Frappe (`/app/quotation`), parlait de « Créer », de listes de prix et
 *     d'exercice comptable — rien de cela n'est à l'écran ;
 *   • des EXERCICES faits dans la vraie gestion et vérifiés dans les données :
 *     un client, un devis, une question à l'Assistant Gestion. Tous trois sont
 *     ouverts au Collaborateur (rôle CRM « Commercial », donc `Sales User`, qui
 *     crée clients et devis) ;
 *   • des QUESTIONS ÉCLAIR au fil des étapes, un examen en SITUATIONS.
 *
 * Aucun exercice ne fait valider une facture : une facture validée ne se
 * supprime plus. Le devis d'exercice est un VRAI devis, laissé en brouillon
 * tant qu'il n'est pas prêt à partir.
 */
export const ERP_COURSE: Course = {
  id: "logiciel-erp",
  title: "Devis, factures et achats avec la gestion",
  outcome:
    "Créer un client, chiffrer un devis juste, le transformer en facture sans rien ressaisir, encaisser — et enregistrer ce que vous achetez.",
  level: "Intermédiaire",
  duration: "50 min",
  requiredFeature: "erp",
  audience: "everyone",
  track: "logiciel",
  prerequisiteIds: ["logiciel-crm"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "reperes",
      title: "Les repères",
      summary: "Un menu composé d'après votre métier, et des documents qui passent du brouillon au définitif.",
      steps: [
        {
          id: "menu",
          title: "Un menu à la mesure de votre métier",
          objective: "Savoir pourquoi votre gestion n'affiche pas les mêmes écrans que celle d'un autre.",
          blocks: [
            {
              kind: "text",
              content:
                "Le Dirigeant choisit le métier de l'entreprise, et la gestion n'affiche que ses écrans. Un cabinet de conseil voit des « Prestations » et pas d'ordres de fabrication ; un atelier voit ses machines ; le bâtiment, des « Ouvrages & fournitures ».",
            },
            {
              kind: "text",
              content:
                "Clients, fournisseurs, devis, factures de vente et d'achat, paiements : ce socle est là pour tous les métiers. Les commandes, le stock et la fabrication s'ajoutent selon l'activité.",
            },
            {
              kind: "key",
              title: "Un métier ne ferme rien",
              content:
                "Un écran retiré du menu garde ses données, et revient d'un geste dans « Votre métier ». Ce sont les rôles, pas le menu, qui décident de ce que chacun peut lire ou modifier.",
            },
            {
              kind: "question",
              question: "Un collègue d'un cabinet de conseil ne trouve pas « Commandes » dans son menu. Pourquoi ?",
              options: [
                "Son forfait ne comprend pas la gestion",
                "Le métier « Conseil & services » ne l'affiche pas",
                "Les commandes ont été supprimées",
                "Il doit d'abord créer un devis",
              ],
              reponse: 1,
              explication:
                "Le métier compose le menu : un cabinet facture ses devis directement, sans commande. Rien n'est supprimé — le Dirigeant peut réafficher l'écran dans « Votre métier ».",
            },
          ],
        },
        {
          id: "brouillon-valide",
          title: "Brouillon, puis « Valider »",
          objective: "Savoir à quel moment un document engage l'entreprise, et comment corriger une erreur.",
          blocks: [
            {
              kind: "text",
              content:
                "Un devis, une facture, une commande naissent en brouillon : ils se relisent et se modifient librement. « Valider » les rend définitifs — une facture prend alors son numéro définitif.",
            },
            {
              kind: "key",
              title: "Une facture validée ne se modifie plus",
              content:
                "Elle ne se modifie pas et ne se supprime pas. Une erreur se corrige par « Créer un avoir » : l'avoir naît en brouillon, en négatif de la facture, vous le relisez, puis vous le validez.",
            },
            {
              kind: "text",
              content:
                "Les suites d'un document — envoi par e-mail, conversion en facture ou en commande — ne s'offrent qu'une fois validé. Un brouillon peut encore changer : le PDF parti chez le client ne correspondrait plus à rien.",
            },
            {
              kind: "question",
              question: "Une facture validée hier porte une quantité fausse. Que faites-vous ?",
              options: [
                "Vous la modifiez et la renvoyez",
                "Vous la supprimez et la refaites",
                "« Créer un avoir », puis une nouvelle facture juste",
                "Vous ne faites rien : l'écart se rattrapera",
              ],
              reponse: 2,
              explication:
                "Une facture validée ne se modifie ni ne se supprime. L'avoir l'annule comptablement ; les deux restent, et c'est cette trace qui vous protège.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "socle",
      title: "Clients et articles",
      summary: "Les deux fiches sans lesquelles aucun devis ne se remplit.",
      steps: [
        {
          id: "clients",
          title: "Créer un client",
          objective: "Créer la fiche de facturation d'un client, avec ce qui part sur ses factures.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Clients, « Nouveau client ». Le « Nom du client » est la raison sociale, telle qu'elle figurera sur les factures ; le « Type » est « Entreprise » ou « Particulier ». Sous « Options » : SIREN, N° de TVA intracommunautaire, téléphone, e-mail.",
            },
            {
              kind: "key",
              title: "Le SIREN, l'adresse de la facture électronique",
              content:
                "C'est l'adresse du client dans l'annuaire de la facturation électronique : sans lui, une facture ne peut pas lui être envoyée par la plateforme agréée. Inutile pour un particulier.",
            },
            {
              kind: "text",
              content:
                "Ce n'est pas un doublon du CRM : le CRM suit la vente, la gestion tient la fiche de facturation. Une affaire passée « Gagnée » dans le CRM crée d'ailleurs le client ici, et dans un devis, taper un nom inconnu propose de le créer.",
            },
            {
              kind: "exercice",
              id: "nouveau-client",
              titre: "Créez la fiche d'un vrai client",
              consigne:
                "Un client que vous allez facturer, et qui n'est pas encore dans la gestion : créez sa fiche avec sa raison sociale exacte et, si c'est une entreprise, son SIREN.",
              gestes: [
                "Ouvrez Gestion › Clients, puis cliquez « Nouveau client ».",
                "« Nom du client » : la raison sociale exacte. « Type » : Entreprise ou Particulier.",
                "Dépliez « Options » : le « SIREN », et un téléphone ou un e-mail.",
                "Cliquez « Enregistrer ».",
              ],
              guide: "clients",
              verification: { fiche: "Customer", mot: ["client créé", "clients créés"] },
            },
          ],
        },
        {
          id: "articles",
          title: "Les articles : stockés ou non",
          objective: "Choisir, à la création, si un article se stocke — un choix qui ne se rattrape pas.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Articles (« Prestations » en conseil, « Ouvrages & fournitures » dans le bâtiment), « Nouvel article ». Le « Code article » est votre référence interne ; la « Désignation », son nom en clair ; l'« Unité de mesure », « Pièce » d'office.",
            },
            {
              kind: "text",
              content:
                "Sous « Options » : « Article stocké » (décochez pour une prestation), « Prix de vente indicatif » et « Coût unitaire » — ce que l'article vous coûte, sans lequel son entrée en stock est refusée.",
            },
            {
              kind: "pitfall",
              title: "Laisser la nature de l'article au hasard",
              content:
                "Un article ne change plus de nature après son premier mouvement, et le suivi par lot ou par numéro de série ne s'active plus ensuite. Pour un atelier ou un négoce, « Article stocké » est coché d'office ; ailleurs, l'article est une prestation.",
            },
            {
              kind: "question",
              question: "Vous vendez une journée de formation. L'article doit-il être « Article stocké » ?",
              options: [
                "Non : une prestation n'a pas de stock",
                "Oui, sinon il ne peut pas être facturé",
                "Oui, avec un stock de 365 jours",
                "Peu importe, cela se change à tout moment",
              ],
              reponse: 0,
              explication:
                "Une prestation se facture sans stock. Et la nature d'un article ne se change plus après son premier mouvement : c'est à la création qu'on choisit.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "vendre",
      title: "Vendre : du devis à l'encaissement",
      summary: "Chiffrer, convertir sans ressaisie, facturer, encaisser.",
      steps: [
        {
          id: "devis",
          title: "Établir un devis",
          objective: "Chiffrer un devis juste, avec la bonne TVA et une date de validité.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Devis, « Nouveau devis ». « Adressé à » : Client ou Prospect — un prospect devient client à sa première commande. « Valable jusqu'au » : passé cette date, le devis bascule seul en « Expiré ».",
            },
            {
              kind: "text",
              content:
                "« TVA appliquée » est pré-remplie d'après le régime de TVA de l'entreprise : « TVA 20 % » au régime réel, exonérée en franchise. « Exonéré de TVA » sert aussi à l'export. Dans « Lignes du devis » : « Article », « Qté », « Prix unit. », « Remise % ».",
            },
            {
              kind: "key",
              title: "La remise dans sa colonne",
              content:
                "Une remise saisie dans « Remise % » reste visible sur le devis et se retrouve sur la facture. Baisser le prix à la main efface la trace de ce que vous avez concédé.",
            },
            {
              kind: "text",
              content:
                "« Enregistrer » : le devis part en brouillon. Relu, « Valider » ; puis « Envoyer le devis par e-mail » (PDF joint, une boîte raccordée est nécessaire). La liste range les devis en « Brouillons », « En attente », « Acceptés », « Perdus ».",
            },
            {
              kind: "exercice",
              id: "premier-devis",
              titre: "Préparez un vrai devis, en brouillon",
              consigne:
                "Pour un client réel, préparez le devis que vous lui devez, avec une date de validité. Enregistrez-le en brouillon : ne le validez que s'il est prêt à partir.",
              gestes: [
                "Ouvrez Gestion › Devis, puis cliquez « Nouveau devis ».",
                "« Client ou prospect » : tapez son nom. « Valable jusqu'au » : une vraie date.",
                "Vérifiez « TVA appliquée ».",
                "« Lignes du devis » : « Article », « Qté », « Prix unit. », et « Remise % » s'il y a lieu.",
                "Cliquez « Enregistrer » : le devis est en brouillon.",
              ],
              guide: "devis",
              verification: { fiche: "Quotation", mot: ["devis préparé", "devis préparés"] },
            },
          ],
        },
        {
          id: "facturer",
          title: "Convertir, facturer",
          objective: "Passer d'un devis accepté à la facture sans rien ressaisir.",
          blocks: [
            {
              kind: "text",
              content:
                "Sur un devis validé et accepté : « Convertir en facture », ou « Convertir en commande » si vous livrez. La commande validée offre « Créer la facture » et, pour du stock, « Créer le bon de livraison ».",
            },
            {
              kind: "text",
              content:
                "La facture reprend le client et les lignes du devis. Laissez l'« Échéance » vide : les conditions de paiement du client s'appliquent. Relisez, « Enregistrer », puis « Valider » — elle prend son numéro définitif, et « Envoyer la facture par e-mail » l'adresse au client.",
            },
            {
              kind: "compare",
              badLabel: "Facture refaite à la main",
              bad: "Nouvelle facture de vente, lignes recopiées du devis. Un prix change en route, et plus rien ne relie la facture à ce que le client a accepté.",
              goodLabel: "Facture convertie",
              good: "« Convertir en facture » depuis le devis validé : rien n'est ressaisi, et vous arrivez sur la facture, prête à relire.",
            },
            {
              kind: "question",
              question: "Le bouton « Convertir en facture » n'apparaît pas sur votre devis. La cause la plus probable ?",
              options: [
                "Le client n'a pas de SIREN",
                "Le devis est expiré depuis hier",
                "Vous n'avez pas le bon forfait",
                "Le devis est encore en brouillon",
              ],
              reponse: 3,
              explication:
                "Les conversions ne s'offrent que sur un document validé : un brouillon peut encore changer. « Valider » d'abord, puis convertir.",
            },
          ],
        },
        {
          id: "encaisser",
          title: "Encaisser, et savoir qui vous doit",
          objective: "Enregistrer un paiement reçu et suivre les factures en attente.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Factures de vente, onglet « À encaisser » : les factures validées qui attendent leur paiement. Ouvrez celle qui est réglée, cliquez « Encaisser » : « Montant reçu (€) », « Date », « Mode », « Référence » (n° de virement ou de chèque), puis « Confirmer ».",
            },
            {
              kind: "key",
              title: "Payée, elle sort des relances",
              content:
                "Le paiement est validé et rapproché aussitôt : la facture passe « Payée » quand tout est reçu. Un paiement partiel laisse le reste à encaisser affiché sur la facture.",
            },
            {
              kind: "text",
              content:
                "L'onglet « En retard » montre ce qui est échu. L'Assistant Gestion, en bas à droite, lit vos devis, factures et paiements avec vos droits : il compte par la base, et ne crée un document qu'après votre accord.",
            },
            {
              kind: "exercice",
              id: "assistant-devis",
              titre: "Demandez à l'assistant vos devis sans réponse",
              consigne:
                "Demandez à l'Assistant Gestion quels devis attendent encore une réponse, puis comparez avec l'onglet « En attente » des devis. Compter un ou deux crédits.",
              gestes: [
                "Dans la gestion, cliquez le bouton rond de l'assistant, en bas à droite.",
                "Choisissez « Quels devis attendent encore une réponse ? », ou écrivez-le.",
                "Ouvrez Gestion › Devis, onglet « En attente », et comparez.",
              ],
              ecran: { href: "/erp/devis", libelle: "Ouvrir les devis" },
              verification: { base: "assistant" },
            },
          ],
        },
      ],
    },
    // ── 4 ────────────────────────────────────────────────────────────────────
    {
      id: "acheter",
      title: "Acheter et stocker",
      summary: "Enregistrer ce que vous achetez, le régler, et tenir le stock juste.",
      steps: [
        {
          id: "factures-achat",
          title: "Les factures d'achat",
          objective: "Enregistrer une facture fournisseur pour récupérer sa TVA et savoir quand la régler.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Factures d'achat, « Nouvelle facture d'achat » — ou depuis la fiche du fournisseur, déjà choisi. Recopiez le « N° de facture du fournisseur » : c'est ainsi qu'on la retrouve. « TVA déductible » est pré-remplie ; changez-la si la facture porte un autre taux.",
            },
            {
              kind: "text",
              content:
                "Validée, elle compte dans vos dépenses ; payée, « Régler » enregistre le règlement. Une facture électronique reçue s'enregistre sans rien taper : Facturation électronique, « Factures reçues », « Créer la facture d'achat ».",
            },
            {
              kind: "question",
              question: "Pourquoi recopier le « N° de facture du fournisseur » ?",
              options: [
                "Pour retrouver la facture quand il vous relance, ou en cas de contrôle",
                "Parce que la TVA ne se calcule pas sans lui",
                "Pour que la facture se valide seule",
                "Pour l'envoyer au fournisseur",
              ],
              reponse: 0,
              explication:
                "Vos numéros et les siens ne sont pas les mêmes : sans le sien, impossible de rapprocher sa relance ou son relevé de ce que vous avez enregistré.",
            },
          ],
        },
        {
          id: "commandes-stock",
          title: "Commandes fournisseur et stock",
          objective: "Suivre un achat de la commande à la réception, et poser votre stock de départ.",
          blocks: [
            {
              kind: "text",
              content:
                "Gestion › Commandes fournisseur, « Nouvelle commande fournisseur ». « Réception prévue » : la date annoncée. Validée, elle se suit : à l'arrivée, « Enregistrer la réception » fait entrer les articles en stock ; à la facture, « Saisir la facture » reprend tout.",
            },
            {
              kind: "text",
              content:
                "Le stock de départ se pose une fois : Gestion › Mouvements de stock, « Nouveau mouvement de stock », type « Réception — ce qui entre en stock ». Pour chaque article, la « Qté » et l'entrepôt dans « Vers » ; puis « Enregistrer » et « Valider ».",
            },
            {
              kind: "pitfall",
              title: "Un article stocké sans « Coût unitaire »",
              content:
                "Son entrée en stock est refusée. Renseignez-le dans les « Options » de l'article avant le premier mouvement — avec le suivi par lot ou par série, s'il en faut un.",
            },
            {
              kind: "question",
              question: "Une commande fournisseur est arrivée. Le geste qui fait entrer les articles en stock ?",
              options: [
                "« Saisir la facture »",
                "« Valider » la commande une seconde fois",
                "« Enregistrer la réception »",
                "Un mouvement de stock à la main",
              ],
              reponse: 2,
              explication:
                "La réception fait entrer le stock et reste rattachée à la commande. La facture ne bouge pas le stock ; un mouvement à la main couperait le lien avec la commande.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Un client accepte votre devis par téléphone. Vous devez lui facturer. Que faites-vous ?",
      options: [
        "« Nouvelle facture de vente » et vous recopiez les lignes",
        "Vous dupliquez le devis",
        "Sur le devis validé, « Convertir en facture »",
        "Vous attendez son bon de commande écrit",
      ],
      answerIndex: 2,
      explanation:
        "La conversion reprend le client et les lignes, sans ressaisie, et relie la facture au devis accepté.",
    },
    {
      id: "q2",
      question: "Vous découvrez une erreur de prix sur une facture validée et envoyée. Que faites-vous ?",
      options: [
        "« Créer un avoir », le relire et le valider, puis refaire une facture juste",
        "Modifier la facture et la renvoyer",
        "Supprimer la facture",
        "Corriger le prix sur le devis d'origine",
      ],
      answerIndex: 0,
      explanation:
        "Une facture validée ne se modifie ni ne se supprime. L'avoir naît en brouillon, en négatif : vous le relisez avant de le valider.",
    },
    {
      id: "q3",
      question: "Votre entreprise est en franchise de TVA. Un nouveau devis s'ouvre. Que vaut « TVA appliquée » ?",
      options: [
        "Toujours « TVA 20 % » : à corriger à chaque fois",
        "Vide : à choisir à chaque devis",
        "« TVA 10 % »",
        "Exonérée : le défaut suit le régime de TVA de l'entreprise",
      ],
      answerIndex: 3,
      explanation:
        "Le taux proposé d'office suit le régime choisi dans les paramètres de l'entreprise. Il reste modifiable devis par devis.",
    },
    {
      id: "q4",
      question: "Un client vient de vous virer le montant d'une facture. Où l'enregistrez-vous ?",
      options: [
        "Dans une note sur la fiche du client",
        "Sur la facture : « Encaisser », avec la référence du virement",
        "Dans Gestion › Écritures comptables",
        "Nulle part : la banque s'en charge",
      ],
      answerIndex: 1,
      explanation:
        "« Encaisser » enregistre, valide et rapproche le paiement : la facture passe « Payée » et sort des relances.",
    },
    {
      id: "q5",
      question: "Vous créez une prestation de conseil. Que faites-vous de « Article stocké » ?",
      options: [
        "Vous le cochez, au cas où",
        "Vous le cochez, puis le décochez après la première facture",
        "Vous le laissez décoché : une prestation n'a pas de stock",
        "Vous mettez un stock de départ fictif",
      ],
      answerIndex: 2,
      explanation:
        "La nature d'un article ne change plus après son premier mouvement : on la choisit juste dès la création.",
    },
    {
      id: "q6",
      question: "Vous voulez envoyer une facture par la plateforme agréée à une entreprise cliente. Ce qui doit être sur sa fiche ?",
      options: [
        "Son SIREN",
        "Son numéro de téléphone",
        "Son code article",
        "Rien : la plateforme le trouve seule",
      ],
      answerIndex: 0,
      explanation:
        "Le SIREN est l'adresse du client dans l'annuaire de la facturation électronique. Sans lui, la facture ne peut pas lui être envoyée par la plateforme.",
    },
    {
      id: "q7",
      question: "La facture d'un fournisseur arrive par la facturation électronique. Le plus rapide pour l'enregistrer ?",
      options: [
        "La ressaisir dans « Nouvelle facture d'achat »",
        "« Factures reçues », puis « Créer la facture d'achat »",
        "La transférer par e-mail au comptable",
        "Créer une commande fournisseur après coup",
      ],
      answerIndex: 1,
      explanation:
        "La facture reçue se transforme en facture d'achat sans rien taper. Ressaisir, c'est risquer une erreur de montant ou de TVA.",
    },
    {
      id: "q8",
      question: "Vous mettez en route la gestion d'un négoce avec 200 articles en rayon. Comment poser le stock ?",
      options: [
        "Une facture d'achat fictive par article",
        "Une réception de commande fournisseur par article",
        "Rien : le stock se constituera avec les ventes",
        "Un mouvement de stock « Réception — ce qui entre en stock », validé, après avoir renseigné le « Coût unitaire »",
      ],
      answerIndex: 3,
      explanation:
        "Le stock de départ est un mouvement de réception. Sans « Coût unitaire », l'entrée en stock est refusée ; une facture fictive, elle, ne s'effacerait plus.",
    },
  ],
};
