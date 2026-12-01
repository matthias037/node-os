import type { Course } from "./types";

/**
 * Mettre en place la borne de pointage — réservé au Dirigeant.
 *
 * ── Refait le 19/10/2026 ────────────────────────────────────────────────────
 *
 * Demande du propriétaire : « refaire les formations pour une meilleure
 * performance de formation, de meilleures informations, avec de vrais
 * exercices ». Ce qui a changé :
 *
 *   • les MOTS DE L'ÉCRAN, relevés dans le code (`app/(shell)/settings/
 *     pointage/page.tsx`, `app/pointage/page.tsx`, `config/accompagnement.ts`) :
 *     « Installer une borne », « J'ai noté, masquer », « Installer cette
 *     borne », « Codes des salariés », « Sans code », « Activer l'assiduité »,
 *     « Convertir maintenant », « Pointage de production » ;
 *   • RETIRÉ, parce que faux : les codes « attribués depuis la fiche du
 *     salarié » (ils se créent dans Réglages › Pointage), la révocation d'un
 *     « jeton » (c'est la BORNE qui se désactive), le « numéro de l'affaire »
 *     en production (c'est celui d'une production : projet, tâche, fiche de
 *     travail) ;
 *   • AJOUTÉ : l'absence posée chaque nuit pour un salarié rattaché qui n'a pas
 *     pointé — l'écran le dit, le cours ne le taisait pas moins ;
 *   • des EXERCICES vérifiés : une vraie borne installée, une vraie journée
 *     corrigée ; des QUESTIONS ÉCLAIR, un examen en SITUATIONS.
 *
 * Public : le Dirigeant. `app/api/settings/pointage/route.ts` exige
 * `requireManager` : distribuer les codes, c'est distribuer l'identité de ses
 * collègues.
 */
export const POINTAGE_COURSE: Course = {
  id: "logiciel-pointage",
  title: "Installer la borne de pointage",
  outcome:
    "Installer une borne à l'entrée, distribuer les codes, activer l'assiduité sans créer de fausses absences, et retrouver les heures là où elles servent.",
  level: "Intermédiaire",
  duration: "30 min",
  requiredFeature: "rh",
  audience: "manager",
  track: "logiciel",
  prerequisiteIds: ["logiciel-rh"],
  chapters: [
    // ── 1 ────────────────────────────────────────────────────────────────────
    {
      id: "principe",
      title: "Le principe",
      summary: "Un écran à l'entrée, un code par personne — et ce que la loi demande avant.",
      steps: [
        {
          id: "borne",
          title: "Ce que fait la borne",
          objective: "Savoir ce que le salarié voit et fait devant la borne.",
          blocks: [
            {
              kind: "text",
              content:
                "La borne est la page /pointage de votre espace, ouverte en plein écran sur un PC ou une tablette de l'entrée. Elle montre le nom de l'entreprise, celui de la borne et l'heure : rien d'autre. Chacun tape son code ; un lecteur de badge, qui se comporte comme un clavier, fonctionne aussi.",
            },
            {
              kind: "text",
              content:
                "En « Présence », la borne sait seule si c'est une arrivée ou un départ : « Arrivée enregistrée » ou « Départ enregistré », avec l'heure. Un second pointage dans les deux minutes n'est pas compté deux fois.",
            },
            {
              kind: "key",
              title: "La borne est un appareil, pas une session",
              content:
                "Elle s'installe une fois avec un jeton et n'ouvre la session de personne. Un écran à l'entrée, accessible à tous, n'a rien à montrer d'autre que l'heure et la confirmation.",
            },
            {
              kind: "question",
              question: "Un salarié pointe, puis repointe aussitôt, croyant s'être trompé. Que compte la borne ?",
              options: [
                "Une arrivée puis un départ",
                "Une erreur, et la borne se bloque",
                "Deux arrivées",
                "Un seul pointage : c'était déjà fait il y a moins de deux minutes",
              ],
              reponse: 3,
              explication:
                "La borne le dit à l'écran : rien n'a été compté deux fois. Sans cela, un double appui ferait un départ à 8 h 01.",
            },
          ],
        },
        {
          id: "loi",
          title: "Ce que la loi demande",
          objective: "Mettre le pointage en place dans les règles.",
          blocks: [
            {
              kind: "text",
              content:
                "L'écran Réglages › Pointage le rappelle en tête : le pointage est un traitement de données encadré. Informez vos salariés de sa mise en place et de sa finalité, et inscrivez-le à votre registre des traitements.",
            },
            {
              kind: "pitfall",
              title: "Demander l'empreinte digitale",
              content:
                "Elle n'est pas proposée : la CNIL l'encadre par un règlement type qui exige une justification que le contrôle horaire ne fournit pas. Un code suffit, et il se change.",
            },
            {
              kind: "checklist",
              title: "Avant d'ouvrir la borne à l'équipe",
              items: [
                "Les salariés sont informés du pointage et de sa finalité",
                "Le pointage est inscrit au registre des traitements",
                "Chacun a reçu son code de la main à la main",
                "La tablette est fixée à l'entrée et ne sert à rien d'autre",
              ],
            },
            {
              kind: "question",
              question: "Avant la mise en service, que vous rappelle l'écran ?",
              options: [
                "De déclarer la borne à l'URSSAF",
                "D'informer vos salariés et d'inscrire le pointage à votre registre des traitements",
                "De recueillir l'empreinte de chacun",
                "De faire signer un avenant à chaque contrat",
              ],
              reponse: 1,
              explication:
                "Information des salariés et registre des traitements : c'est ce que l'écran demande, au moment même de la mise en place.",
            },
          ],
        },
      ],
    },
    // ── 2 ────────────────────────────────────────────────────────────────────
    {
      id: "installer",
      title: "Installer",
      summary: "La borne, puis les codes.",
      steps: [
        {
          id: "installer-borne",
          title: "Installer une borne",
          objective: "Rendre une borne opérationnelle sur l'appareil de l'entrée.",
          blocks: [
            {
              kind: "text",
              content:
                "Dans Réglages › Pointage, section « Bornes » : nommez la borne (« Entrée principale ») et cliquez « Installer une borne ». Le « Jeton de la borne » s'affiche une seule fois : notez-le (ou « Copier »), puis « J'ai noté, masquer ».",
            },
            {
              kind: "text",
              content:
                "Sur l'appareil de l'entrée, ouvrez l'adresse de votre espace suivie de /pointage. « Installer cette borne » : saisissez le jeton, puis « Installer ». L'appareil s'en souvient ; laissez la page ouverte en plein écran.",
            },
            {
              kind: "key",
              title: "Un jeton qu'on ne retrouve pas",
              content:
                "Il n'est conservé qu'en version scellée : personne, pas même le support, ne peut le relire. Perdu avant l'installation, supprimez la borne et installez-en une autre. Il évite O, 0, I, 1 et l, qui se confondent quand on recopie.",
            },
            {
              kind: "text",
              content:
                "Chaque borne de la liste dit qui l'a installée et son dernier pointage, ou « jamais utilisée ». Le bouton marche-arrêt la désactive d'un clic — une tablette perdue — puis la réactive ; la corbeille la supprime.",
            },
            {
              kind: "exercice",
              id: "installer-borne",
              titre: "Installez la vraie borne de l'entrée",
              consigne:
                "Sur le vrai poste de l'entrée (ou celui qui le sera), installez la borne : nommez-la, notez le jeton, puis saisissez-le sur l'appareil, dans /pointage.",
              gestes: [
                "Ouvrez Réglages › Pointage. Dans « Bornes », nommez la borne (« Entrée principale »).",
                "Cliquez « Installer une borne ». Notez le jeton, puis « J'ai noté, masquer ».",
                "Sur l'appareil, ouvrez l'adresse de votre espace suivie de /pointage.",
                "« Installer cette borne » : saisissez le jeton, puis « Installer ».",
              ],
              guide: "pointage",
              verification: { base: "pointage" },
            },
            {
              kind: "question",
              question: "La tablette de l'entrée a disparu. Le geste immédiat ?",
              options: [
                "Changer le code de tous les salariés",
                "Rien : elle ne montre rien",
                "Désactiver cette borne dans Réglages › Pointage",
                "Désactiver le module RH",
              ],
              reponse: 2,
              explication:
                "La borne se désactive d'un clic : l'appareil ne peut plus pointer. Les codes des salariés restent valables sur les autres bornes.",
            },
          ],
        },
        {
          id: "codes",
          title: "Distribuer les codes",
          objective: "Donner à chaque salarié un code, et choisir sa longueur.",
          blocks: [
            {
              kind: "text",
              content:
                "Section « Codes des salariés » : sous « Sans code », un bouton « + » devant chaque salarié en poste. Un clic crée son « Code de pointage », affiché une seule fois, à lui remettre de la main à la main. « Nouveau code » le remplace : l'ancien ne fonctionne plus.",
            },
            {
              kind: "text",
              content:
                "« Réglages de la borne », « Longueur du code » : de 2 à 6 chiffres. Court, il se tape vite mais se devine vite ; à 3 chiffres ou moins, l'écran le réserve à une petite équipe. La borne se suspend après dix essais ratés.",
            },
            {
              kind: "pitfall",
              title: "Aucun salarié à qui donner un code",
              content:
                "Les codes se donnent aux fiches RH « En poste ». Sans fiche, l'écran affiche « Aucun salarié lisible » : créez d'abord les fiches dans RH › Salariés.",
            },
            {
              kind: "question",
              question: "Un salarié a oublié son code. Vous ne pouvez pas le relire. Que faites-vous ?",
              options: [
                "« Nouveau code » devant son nom, et vous lui remettez le nouveau",
                "Vous demandez au support de le retrouver",
                "Vous lui donnez le code d'un collègue",
                "Vous désactivez la borne",
              ],
              reponse: 0,
              explication:
                "Un code n'est affiché qu'une fois et n'est jamais relisible. « Nouveau code » en crée un autre et rend l'ancien inutilisable.",
            },
          ],
        },
      ],
    },
    // ── 3 ────────────────────────────────────────────────────────────────────
    {
      id: "quotidien",
      title: "Au quotidien",
      summary: "Des pointages aux présences, et à l'atelier, des pointages aux feuilles de temps.",
      steps: [
        {
          id: "assiduite",
          title: "L'assiduité, sans fausses absences",
          objective: "Activer l'assiduité et corriger une journée.",
          blocks: [
            {
              kind: "text",
              content:
                "Section « Horaires et assiduité » : le « Début » et la « Fin » de la journée, puis « Activer l'assiduité ». Chaque nuit, les pointages deviennent des journées dans RH › Présences. « Dernière conversion » dit quand elle a tourné ; « Convertir maintenant » la lance.",
            },
            {
              kind: "pitfall",
              title: "Rattacher quelqu'un qui ne pointe pas",
              content:
                "Pour un salarié rattaché, chaque jour ouvré sans pointage devient une absence, et ce n'est pas désactivable. Ne rattachez que ceux qui pointent : « activer l'assiduité » ou « assiduité activée — retirer », devant son code.",
            },
            {
              kind: "text",
              content:
                "Les samedis et dimanches sont exclus d'office ; les jours fériés, non : ajoutez-les à la liste « Jours de repos ». Un oubli de code se corrige dans RH › Présences.",
            },
            {
              kind: "exercice",
              id: "presence-corrigee",
              titre: "Corrigez une vraie journée de présence",
              consigne:
                "Un salarié a oublié de pointer, ou travaillait ailleurs : enregistrez sa vraie journée dans RH › Présences, avec son vrai statut et ses heures.",
              gestes: [
                "Ouvrez RH › Présences, puis cliquez « Nouvelle présence ».",
                "Choisissez le « Salarié » et la « Date » de la journée.",
                "« Statut » : « Présent », « Demi-journée », « Télétravail »… ; dans « Options », les « Heures travaillées ».",
                "Cliquez « Enregistrer ».",
              ],
              ecran: { href: "/rh/presences", libelle: "Ouvrir Présences" },
              verification: { fiche: "Attendance", mot: ["présence enregistrée", "présences enregistrées"] },
            },
            {
              kind: "question",
              question: "Le 8 mai tombe un vendredi. Sans rien faire, que verrez-vous pour vos salariés rattachés ?",
              options: [
                "Rien : les jours fériés sont exclus d'office",
                "Une absence pour chacun : le jour férié n'est pas dans « Jours de repos »",
                "Une présence « Présent » pour chacun",
                "Un congé décompté",
              ],
              reponse: 1,
              explication:
                "Seuls les week-ends sont exclus d'office. Un jour férié absent de la liste « Jours de repos » est un jour ouvré sans pointage : une absence.",
            },
          ],
        },
        {
          id: "production",
          title: "Le pointage de production",
          objective: "Savoir ce que l'atelier pointe, et où ce temps arrive.",
          blocks: [
            {
              kind: "text",
              content:
                "« Pointage de production » ajoute deux registres à la borne : « Production » et « Temps masqué ». En production, l'opérateur tape son code puis le « Numéro de production » ; le même geste referme, en demandant les « Pièces bonnes » puis les « Pièces rebutées ».",
            },
            {
              kind: "text",
              content:
                "Les heures partent dans une feuille de temps, laissée en brouillon pour que vous la corrigiez avant de la valider. Sur une fiche de travail, la dernière pièce bonne pointée termine la fiche et entre les pièces finies en stock.",
            },
            {
              kind: "key",
              title: "Temps masqué : jamais additionné",
              content:
                "« La machine tourne seule, sans vous » : un début, une fin. Ce temps compte pour la production, jamais pour les heures de l'opérateur ; le tableau « Productions » montre « Opérateur » et « Temps masqué » côte à côte, sans total.",
            },
            {
              kind: "question",
              question: "Un opérateur lance une machine qui tourne seule une heure, et passe sur une autre production. Comment pointe-t-il la machine ?",
              options: [
                "Il ne pointe rien",
                "En « Présence »",
                "En « Temps masqué », début puis fin",
                "En « Production », sans pièces",
              ],
              reponse: 2,
              explication:
                "Le temps masqué compte pour la production de la machine, pas pour ses heures : il peut avancer deux choses à la fois sans facturer deux heures d'homme.",
            },
          ],
        },
      ],
    },
  ],
  quiz: [
    {
      id: "q1",
      question: "Vous installez la borne. Le jeton s'affiche ; vous fermez la fenêtre sans l'avoir noté. Que faites-vous ?",
      options: [
        "Vous le redemandez au support",
        "Vous le relisez dans la liste des bornes",
        "Vous attendez qu'il soit renvoyé par e-mail",
        "Vous supprimez cette borne et en installez une autre",
      ],
      answerIndex: 3,
      explanation:
        "Le jeton n'est affiché qu'une fois et n'est conservé que scellé : personne ne peut le retrouver. Une nouvelle borne en donne un nouveau.",
    },
    {
      id: "q2",
      question: "Un salarié demande à pointer avec son empreinte, « plus pratique qu'un code ». Votre réponse ?",
      options: [
        "Ce n'est pas proposé : la CNIL l'encadre, et le contrôle horaire ne le justifie pas",
        "Oui, en l'activant dans les réglages",
        "Oui, s'il signe son accord",
        "Oui, avec un lecteur de badge",
      ],
      answerIndex: 0,
      explanation:
        "L'écran le dit : le règlement type de la CNIL exige une justification que le contrôle horaire ne fournit pas. Un code ou un badge suffit.",
    },
    {
      id: "q3",
      question: "La tablette de l'entrée a été volée ce week-end. Que faites-vous lundi matin ?",
      options: [
        "Vous changez le code de tous les salariés",
        "Vous désactivez cette borne dans Réglages › Pointage",
        "Vous retirez l'assiduité à tout le monde",
        "Rien : elle ne montre rien",
      ],
      answerIndex: 1,
      explanation:
        "Désactivée, la borne ne pointe plus. Les codes restent valables : ce n'est pas eux qui ont été volés.",
    },
    {
      id: "q4",
      question: "Votre commercial est presque toujours chez les clients et ne passe pas par l'entrée. Activez-vous son assiduité ?",
      options: [
        "Oui, pour avoir ses heures",
        "Oui, la borne le comprendra",
        "Non : chaque jour ouvré sans pointage deviendrait une absence",
        "Oui, en lui donnant un code plus court",
      ],
      answerIndex: 2,
      explanation:
        "Un salarié rattaché qui ne pointe pas récolte une absence chaque nuit. Ne rattachez que ceux qui pointent vraiment.",
    },
    {
      id: "q5",
      question: "Ce matin, RH › Présences n'a aucune journée d'hier. Où regardez-vous d'abord ?",
      options: [
        "Dans la liste des bornes",
        "Dans RH › Jours fériés",
        "Dans les codes des salariés",
        "« Dernière conversion », dans Réglages › Pointage — et « Convertir maintenant »",
      ],
      answerIndex: 3,
      explanation:
        "« Dernière conversion » dit si la conversion de nuit a tourné ; « Convertir maintenant » la relance. Sans horaire activé, les pointages ne deviennent pas des journées.",
    },
    {
      id: "q6",
      question: "Avec 25 salariés, vous voulez des codes à 2 chiffres « pour aller vite ». Que dit l'écran ?",
      options: [
        "Rien : la longueur est libre",
        "Que 2 chiffres sont impossibles",
        "Que c'est rapide mais se devine vite : à réserver à une petite équipe",
        "Que les codes courts désactivent la production",
      ],
      answerIndex: 2,
      explanation:
        "Cent combinaisons seulement. La borne se suspend après dix essais ratés, mais un code plus long protège mieux une équipe de cette taille.",
    },
    {
      id: "q7",
      question: "Un opérateur a pointé la fin de sa production. Où sont ses heures, et dans quel état ?",
      options: [
        "Dans une feuille de temps en brouillon, à corriger puis valider",
        "Dans RH › Présences, validées",
        "Nulle part avant la fin du mois",
        "Sur la borne, dans l'historique",
      ],
      answerIndex: 0,
      explanation:
        "La borne prépare la feuille de temps et la laisse en brouillon : vous la relisez, puis vous la validez.",
    },
  ],
};
