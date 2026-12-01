import { MOIS_OFFERTS_ANNUEL } from "@/config/plans";
import { LIMITES } from "@/config/vitrine";

/**
 * Les nouveautés : le fil public de ce qui change dans NØDE OS.
 *
 * Demandé le 16/10/2026 : « une page qui annonce les nouvelles fonctionnalités
 * ajoutées au logiciel, en fait une newsletter où on mélange l'actualité du
 * logiciel avec les mises à jour ». Rendu sur `/nouveautes`, une page par
 * entrée, et un flux RSS (`/nouveautes/rss.xml`).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * À CHAQUE LIVRAISON : AJOUTER SON ENTRÉE EN TÊTE DE LISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Et seulement quand les trois conditions sont réunies :
 *
 *   1. c'est EN PRODUCTION — pas sur une branche, pas « prêt à livrer » ;
 *   2. c'est OUVERT À TOUS les espaces que le forfait concerne. Une fonction
 *      en ouverture progressive (un réglage `…_ESPACES` qui ne vaut que pour
 *      un espace) n'a rien à faire ici : la page porte le SIRET de l'éditeur,
 *      et annoncer ce qu'un client ne peut pas ouvrir est une pratique
 *      commerciale trompeuse (art. L121-2 du code de la consommation) ;
 *   3. la date est celle de la MISE EN LIGNE, relevée dans la notice de
 *      livraison — jamais une date estimée. ⚠️  Pour septembre 2026, les
 *      notices ne datent pas chaque livraison : la date est celle du commit
 *      sur `main`, qui était alors l'image de la production (livrée le jour
 *      même ou le lendemain). Le lancement est daté du 2 septembre, jour où
 *      les espaces clients sont passés sur node-os.fr (`f17dd54`).
 *
 * ⚠️  Écartées volontairement le 16/10/2026, parce qu'ouvertes au seul espace
 *     de l'éditeur ou sans réglage posé : la lecture des rendez-vous, le
 *     rangement des documents dans Drive / OneDrive / Dropbox, la réception
 *     Microsoft 365, les boîtes Outlook.com, WhatsApp, la lecture des dossiers
 *     par l'assistant, le tableau de bord d'un marché, l'explication des
 *     marchés par l'assistant, « Ajouter à l'agenda » dans NØDE Mail, l'import
 *     des contacts. NØDE Discussions, encore « bientôt disponible » au
 *     catalogue (`apps.config`). (La GPAO de l'atelier, citée ici le 16/10 au matin,
 *     a été livrée ouverte à tous le même jour : son entrée est datée du 16/10.)
 *     Elles entreront ici le jour où
 *     elles seront ouvertes à tous — avec la date de CE jour-là.
 *
 * ── Les règles de rédaction, celles de la vitrine (`docs/brief-vitrine.md`) ─
 *
 *   • un titre court, une phrase de résumé (160 caractères au plus, testé :
 *     c'est la description que montre un moteur), trois points au plus ;
 *   • ce que la fonction NE fait PAS va dans `limites` : une annonce qui ne
 *     dirait que le bon côté transmettrait la promesse ;
 *   • jamais « agréé » ni « certifié » pour NØDE OS, jamais de superlatif,
 *     jamais la paie (tout cela est testé) ;
 *   • `preuves` : les commits qui l'ont livrée. Ils ne s'affichent pas : ils
 *     disent où pointer, dans le code, ce que l'entrée affirme.
 */

export type TypeNouveaute = "nouveaute" | "amelioration" | "actualite";

export const TYPES_NOUVEAUTE: Record<TypeNouveaute, { libelle: string; pluriel: string }> = {
  nouveaute: { libelle: "Nouveauté", pluriel: "Nouveautés" },
  amelioration: { libelle: "Amélioration", pluriel: "Améliorations" },
  actualite: { libelle: "Actualité", pluriel: "Actualités" },
};

export type IconeNouveaute =
  | "guide"
  | "visite"
  | "liste"
  | "cle"
  | "prise"
  | "prix"
  | "ordinateur"
  | "recherche"
  | "import"
  | "profil"
  | "bouclier"
  | "formation"
  | "telephone"
  | "aide"
  | "lancement";

export type ExtraitNouveaute =
  | "devis"
  | "lignes"
  | "tableau"
  | "affaires"
  | "messagerie"
  | "compte-rendu"
  | "automatisation"
  | "etude"
  | "sequence"
  | "borne"
  | "facture-electronique";

export interface Nouveaute {
  slug: string;
  /** Date de MISE EN LIGNE, `AAAA-MM-JJ`. */
  date: string;
  type: TypeNouveaute;
  /** Le logiciel concerné (identifiant de `LOGICIELS`), pour sa tuile et sa page. */
  logiciel?: string;
  /** Sans logiciel : l'icône de la tuile. */
  icone?: IconeNouveaute;
  titre: string;
  /** Une phrase. 160 caractères au plus : c'est la description des moteurs. */
  resume: string;
  /** Le petit texte de la page : un ou deux paragraphes courts, en mots simples. */
  description: string[];
  /** Ce qui change, en trois points au plus. */
  points: string[];
  /** Ce que la fonction ne fait pas, ou ne fait pas encore. */
  limites?: string[];
  /** Où le lire plus longuement. Un chemin du site public, jamais du logiciel. */
  lien?: { href: string; libelle: string };
  /**
   * Un extrait d'écran de la vitrine (`components/vitrine/ecrans.tsx`) : le
   * dessin de l'écran réel, avec des données d'exemple. Jamais une capture d'un
   * espace client — elle montrerait les données d'une entreprise.
   */
  extrait?: ExtraitNouveaute;
  /** Les commits de la livraison. Non affichés. */
  preuves: string[];
}

function limiteDeLaVitrine(titre: string): string {
  const limite = LIMITES.find((l) => l.titre === titre);
  if (!limite) throw new Error(`Limite de la vitrine introuvable : ${titre}`);
  return limite.texte;
}

/** Du plus récent au plus ancien (testé). */
export const NOUVEAUTES: Nouveaute[] = [
  {
    slug: "node-cad-liaison-ia-stable",
    date: "2026-12-01",
    type: "amelioration",
    icone: "ordinateur",
    titre: "NØDE CAD : l'adresse de votre IA ne change plus",
    resume:
      "L'adresse MCP donnée à votre IA reste la même après un rechargement de la page. La liaison reprend toute seule.",
    description: [
      "Jusqu'ici, recharger la page de NØDE CAD donnait une nouvelle adresse MCP : il fallait supprimer puis recréer le connecteur dans votre IA. Votre navigateur garde maintenant sa liaison, et l'adresse reste la même.",
      "Quand l'onglet est fermé, votre IA reçoit un message clair qui lui dit de vous demander de le rouvrir. Un nouvel outil « version » lui donne aussi la version exacte de NØDE CAD.",
    ],
    points: [
      "Même adresse après F5 ou la fermeture du navigateur",
      "La liaison reprend sans rien toucher",
      "Message clair quand l'onglet est fermé",
    ],
    limites: [
      "L'adresse reste valable jusqu'à « Couper la liaison » : ne la donnez à personne.",
      "Elle est gardée par navigateur : un autre navigateur ou un autre appareil a sa propre adresse.",
    ],
    lien: { href: "/cad#ia", libelle: "Brancher votre IA" },
    preuves: ["bc23a18"],
  },
  {
    slug: "node-cad-sans-abonnement",
    date: "2026-11-25",
    type: "actualite",
    icone: "ordinateur",
    titre: "NØDE CAD : plus d'abonnement, votre propre IA à la place",
    resume:
      "L'assistant payant NØDE IA est retiré de NØDE CAD. Le logiciel reste gratuit, et vous y branchez votre propre IA par une adresse MCP.",
    description: [
      "NØDE CAD n'a plus d'abonnement : l'assistant intégré NØDE IA, proposé à 29 € HT par mois, est retiré. Le logiciel de CAO reste entièrement gratuit, sans compte.",
      "Pour travailler avec une IA, branchez la vôtre : dans NØDE CAD, Aide, puis Connecter des assistants IA, donne une adresse MCP à coller dans Claude ou une autre IA compatible. Elle construit et modifie la pièce dans votre onglet.",
    ],
    points: [
      "Plus d'abonnement ni d'essai",
      "NØDE CAD reste gratuit, sans compte",
      "Votre propre IA, branchée par MCP",
    ],
    limites: [
      "L'IA branchée est la vôtre : son compte et son coût sont chez son fournisseur, pas chez NØDE.",
    ],
    lien: { href: "/cad#ia", libelle: "Brancher votre IA" },
    preuves: ["f680a61"],
  },
  {
    slug: "node-cad-ia-externe-mcp",
    date: "2026-11-25",
    type: "nouveaute",
    icone: "ordinateur",
    titre: "NØDE CAD : branchez votre IA sur l'onglet du navigateur",
    resume:
      "Claude, ou toute IA qui parle MCP, pilote NØDE CAD ouvert dans le navigateur : une adresse secrète à coller, rien à installer.",
    description: [
      "Dans NØDE CAD en ligne, Aide > Connecter des assistants IA donne une adresse MCP secrète. Collée dans Claude (Réglages > Connecteurs > Ajouter un connecteur personnalisé) ou dans une autre IA compatible MCP, elle lui ouvre les outils de NØDE CAD : l'IA construit, mesure et modifie la pièce dans votre onglet, sous vos yeux.",
      "Le site ne fait que transmettre les messages : le dessin reste dans votre navigateur. Une action qui demanderait votre accord est refusée à l'IA, et elle ne peut pas défaire ce que vous aviez fait avant de la brancher. « Couper la liaison » rend l'adresse inutilisable.",
    ],
    points: [
      "Une adresse MCP secrète, à coller dans l'IA",
      "Les outils de NØDE CAD, exécutés dans votre onglet",
      "Une liaison coupée d'un clic",
    ],
    limites: [
      "L'onglet doit rester ouvert : fermé plus de deux minutes, ou après une mise à jour du site, il faut recopier une nouvelle adresse.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["6087381"],
  },
  {
    slug: "node-cad-0-40",
    date: "2026-11-24",
    type: "amelioration",
    icone: "ordinateur",
    titre: "NØDE CAD 0.40 : un noyau plus juste, tout en français",
    resume:
      "NØDE CAD passe en 0.40 : volumes exacts, perçages et décalages d'esquisse qui ne donnent plus de pièce fausse, interface entièrement en français.",
    description: [
      "La version en ligne de NØDE CAD passe de la 0.21 à la 0.40. Le noyau de calcul rend des volumes exacts et des formes plus propres : un arbre étagé n'a plus de face vide, une face ronde n'est plus coupée en deux.",
      "Des cas qui donnaient une pièce fausse sans prévenir sont corrigés : un perçage sur une face touchée par une autre pièce partait à l'envers, un décalage d'esquisse plus large que la moitié d'un col croisait son contour. Toute l'interface, aides comprises, est traduite en français.",
    ],
    points: [
      "Volumes exacts et formes plus propres",
      "Perçages et décalages d'esquisse corrigés",
      "Interface entièrement en français",
    ],
    limites: [
      "Un congé plus haut que la paroi est construit sans avertissement, au lieu d'être refusé : vérifiez la pièce.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["78a4b5e"],
  },
  {
    slug: "node-cad-cotes-mini-maxi",
    date: "2026-10-31",
    type: "amelioration",
    icone: "ordinateur",
    titre: "NØDE CAD : cotes mini et maxi, réseau sur faces",
    resume:
      "Cote au centre, mini ou maxi d'un cercle, réseau d'une fonction sur des faces choisies, cotes des esquisses reprises dans la mise en plan.",
    description: [
      "Une cote entre deux cercles, un point et un cercle, ou une droite et un cercle, se prend au centre, au bord le plus proche (mini) ou au bord le plus éloigné (maxi). Un clic droit sur la cote change ce choix. L'épaisseur d'une bague se cote directement.",
      "Le réseau sur faces pose une fonction, un perçage par exemple, sur d'autres faces planes, comme les points d'un dé, sans esquisse 3D. La mise en plan reprend les cotes des esquisses sans répéter l'encombrement. Une forme convertie se supprime aussi depuis la vue 3D, et une règle plastique donne sa matière au corps.",
    ],
    points: [
      "Cote au centre, mini ou maxi, à la pose ou après",
      "Réseau d'une fonction sur des faces choisies",
      "Cotes des esquisses reprises dans la mise en plan",
    ],
    limites: [
      "Les cotes d'angle des esquisses ne passent pas encore dans la mise en plan, et le réseau sur faces ne vise que des faces planes.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["8766934"],
  },
  {
    slug: "versions-des-logiciels",
    date: "2026-10-26",
    type: "amelioration",
    icone: "lancement",
    titre: "Chaque logiciel affiche sa vraie version",
    resume:
      "Sur l'accueil, la version de chaque logiciel suit désormais ses mises à jour publiées ici. Au survol, la date de la dernière.",
    description: [
      "Les tuiles de l'accueil affichaient toutes « v1.0 ». Chaque logiciel porte désormais sa version réelle, comptée dans ce fil : le deuxième chiffre monte à chaque nouveauté, le troisième à chaque amélioration. Au survol, la date de la dernière mise à jour et leur nombre.",
    ],
    points: [
      "Une version par logiciel, tenue à jour d'elle-même",
      "La date de la dernière mise à jour au survol",
      "Deux nouvelles icônes pour les logiciels et les outils IA",
    ],
    limites: [
      "Les actualités (tarifs, annonces) ne changent pas de version, ni les corrections invisibles.",
    ],
    preuves: ["962ac06"],
  },
  {
    slug: "erp-navigation",
    date: "2026-10-26",
    type: "amelioration",
    logiciel: "erp",
    titre: "L'ERP se parcourt plus vite : recherche, menu rangé, « À faire »",
    resume:
      "Ctrl+K trouve un client, un numéro ou un écran. Le menu est rangé en cinq groupes qui se replient, et l'accueil montre ce qui attend un geste.",
    description: [
      "Une recherche, Ctrl+K ou ⌘K, mène partout : un client, un fournisseur, un article, un devis ou une facture par son numéro, un écran, ou une création comme « nouveau devis ». Vide, elle propose les documents ouverts récemment.",
      "Le menu suit le trajet d'une affaire, de la vente à la comptabilité ; ses groupes se replient et les écrans s'épinglent. Le bouton « + » crée un devis ou une facture sans passer par la liste. L'accueil montre ce qui attend : factures en retard, devis sans réponse, commandes à livrer.",
    ],
    points: [
      "Recherche Ctrl+K : documents, écrans, créations",
      "Menu en cinq groupes repliables, écrans épinglés",
      "Accueil « À faire » et documents repris récemment",
    ],
    limites: [
      "Les groupes repliés, les écrans épinglés et les documents récents sont gardés dans le navigateur utilisé : un autre poste repart du menu par défaut.",
    ],
    preuves: ["99b8f20"],
  },
  {
    slug: "feuilles-atelier-a-imprimer",
    date: "2026-10-26",
    type: "amelioration",
    logiciel: "erp",
    titre: "Les feuilles d'atelier, imprimées en un clic",
    resume:
      "Sur un ordre de fabrication ou une fiche de travail, « Imprimer » sort le suivi des pièces, le bon de préparation matière ou la fiche de contrôle.",
    description: [
      "Tous les ateliers ne travaillent pas encore sur écran. Le bouton « Imprimer » d'un ordre de fabrication ou d'une fiche de travail sort trois feuilles prêtes à remplir au stylo : le suivi des pièces au poste, le bon de préparation matière à cocher, et la fiche de contrôle avec ses cotes.",
      "La feuille de suivi reprend les gestes de la borne : le numéro à taper en gros, les pièces bonnes et rebutées, et les causes d'arrêt numérotées comme sur ses tuiles. L'opérateur note au poste, puis reporte à la borne.",
    ],
    points: [
      "Suivi des pièces, une page par fiche de travail",
      "Bon de préparation matière, ligne par ligne",
      "Fiche de contrôle avec les cotes de l'article",
    ],
    limites: [
      "Les feuilles s'impriment vierges : ce qui y est noté entre dans NØDE par la borne. Les cotes viennent du modèle de contrôle qualité de l'article ; sans modèle, les lignes restent à remplir.",
    ],
    preuves: ["d104fb5"],
  },
  {
    slug: "node-cad-mise-en-plan",
    date: "2026-10-26",
    type: "nouveaute",
    icone: "ordinateur",
    titre: "NØDE CAD fait la mise en plan",
    resume:
      "NØDE CAD a son espace Mise en plan : les vues de la pièce sur une feuille, cotées, avec leur cartouche, en PDF, SVG ou DXF.",
    description: [
      "L'espace Mise en plan place les vues de face, de dessus, de côté et isométrique sur une feuille de l'A4 à l'A0, à une échelle normalisée. Il cote l'encombrement et les perçages, trace les traits cachés et les axes, et remplit le cartouche : la matière et la masse viennent du modèle.",
      "Quand la pièce change, la mise en plan se met à jour d'un clic. Elle s'exporte en PDF pour l'atelier, en SVG, ou en DXF avec un calque par type de trait. Et NØDE IA la fait pour vous : « fais la mise en plan de cette pièce ».",
    ],
    points: [
      "Vues normalisées, cotes d'encombrement et de perçages, cartouche",
      "Mise à jour d'un clic après une modification de la pièce",
      "Export PDF, SVG et DXF, et NØDE IA qui fait la mise en plan",
    ],
    limites: [
      "Pas encore de coupes, de vues de détail, de nomenclature ni de cotes posées à la main ; NØDE IA est un abonnement à part (29 € HT par mois, essai sur demande), NØDE CAD reste gratuit.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["2b1eced", "f9aeba0"],
  },
  {
    slug: "arrets-et-rendement-machines",
    date: "2026-10-26",
    type: "nouveaute",
    logiciel: "erp",
    titre: "Les arrêts des machines et leur rendement (TRS)",
    resume:
      "À la borne, « Arrêt machine » et la cause en une tuile : matière, réglage ou panne. L'ERP calcule le rendement de chaque machine et classe ce qui l'arrête.",
    description: [
      "Quand une machine s'arrête, l'opérateur le dit à la borne : « Arrêt machine », son code, le numéro de sa fiche de travail, puis la cause en une tuile (attente matière, réglage, panne, outil, contrôle qualité, plan ou consigne). Le même geste la fait repartir. Une panne s'inscrit aussi au carnet de maintenance de la machine.",
      "La nouvelle page « Rendement machines » calcule le TRS de l'atelier et de chaque machine : disponibilité, performance contre le temps prévu, qualité. Elle classe les causes d'arrêt de la plus coûteuse à la moins coûteuse, sur 7 ou 30 jours, et montre les machines à l'arrêt en ce moment.",
    ],
    points: [
      "Sept causes d'arrêt, choisies d'un doigt à la borne",
      "Le TRS de chaque machine et de l'atelier",
      "Les causes d'arrêt classées, en heures perdues",
    ],
    limites: [
      "Le calcul repose sur ce qui est pointé à la borne : une machine sans fiche ouverte n'est pas comptée, et une fiche sans temps prévu ne donne pas de performance.",
    ],
    preuves: ["b52845d"],
  },
  {
    slug: "tableau-de-bord-modulable",
    date: "2026-10-26",
    type: "nouveaute",
    icone: "liste",
    titre: "Votre tableau de bord, composé comme vous le voulez",
    resume:
      "Déplacez et agrandissez les blocs, partez d'un modèle, ajoutez des graphiques, des notes, un fichier Excel ou une page en ligne. Chacun a le sien.",
    description: [
      "Le tableau de bord se compose désormais comme une page Notion. « Modifier le tableau » montre une poignée sur chaque bloc pour le déplacer, un coin pour l'agrandir, et un bouton pour en ajouter : un chiffre, un logiciel entier, un graphique, une note, l'activité ou les crédits.",
      "Quatre modèles sont prêts : l'essentiel, dirigeant, commercial, atelier et projets. On peut aussi importer un tableau Excel ou CSV, montré en tableau ou en graphique, ou intégrer une page en ligne comme un tableur Google. Tout s'enregistre seul, pour chaque personne.",
    ],
    points: [
      "Blocs déplaçables et redimensionnables",
      "Quatre modèles prêts, et un retour à l'origine",
      "Graphiques, notes, fichiers Excel et pages intégrées",
    ],
    limites: [
      "Les graphiques couvrent le chiffre d'affaires, les devis, les pistes, les affaires et les crédits ; un fichier importé est limité à 500 lignes, et certains sites refusent d'être intégrés.",
    ],
    preuves: ["660d617"],
  },
  {
    slug: "marketseek-questions",
    date: "2026-10-26",
    type: "amelioration",
    logiciel: "marketseek",
    titre: "MarketSeek répond à vos questions de dirigeant, avec un verdict",
    resume:
      "Quatre questions prêtes : vos prix, vos concurrents, une nouvelle activité, une nouvelle zone. Chaque étude finit par un verdict en une phrase.",
    description: [
      "MarketSeek propose désormais quatre questions prêtes, composées avec votre métier : mes prix sont-ils au bon niveau, qui sont mes concurrents près de chez moi, faut-il me lancer sur une nouvelle activité, faut-il travailler dans une nouvelle zone. Il suffit de préciser une zone ou une activité.",
      "Chaque étude se termine désormais par un verdict en une phrase, affiché en tête, avant la synthèse et les actions. La demande envoyée reste visible et modifiable, et l'étude libre est toujours là.",
    ],
    points: [
      "Quatre questions prêtes, sans rien rédiger",
      "Un verdict en une phrase en tête de l'étude",
      "Chaque chiffre toujours cité et vérifié",
    ],
    limites: [
      "Une étude coûte 60 crédits, remboursés si elle échoue ; le verdict dépend des sources trouvées, et l'étude dit ce qu'elles ne permettent pas de savoir. Les études plus anciennes n'ont pas de verdict.",
    ],
    extrait: "etude",
    preuves: ["59d276b"],
  },
  {
    slug: "node-cad-fao-simulation",
    date: "2026-10-26",
    type: "nouveaute",
    icone: "ordinateur",
    titre: "NØDE CAD programme et simule l'usinage",
    resume:
      "NØDE CAD sait maintenant préparer l'usinage d'une pièce : outils, montage, surfaçage, contour, poche et perçage, simulation d'usinage et G-code pour la machine.",
    description: [
      "L'onglet Fabrication de NØDE CAD prépare l'usinage en 2,5 axes : une bibliothèque d'outils, le montage et son brut, puis le surfaçage, le contournage, les poches et les perçages, avec des entrées en plongée, en rampe ou en hélice.",
      "La simulation d'usinage déroule le programme avec l'outil à sa taille réelle, enlève la matière du brut et signale les collisions : outil qui entame la pièce, queue qui touche, rapide dans la matière. Le G-code sort pour une commande Fanuc, Haas ou Grbl. Et NØDE IA le fait pour vous : « usine cette poche avec une fraise de 6 ».",
    ],
    points: [
      "Surfaçage, contour, poche et perçage en 2,5 axes",
      "Simulation d'usinage avec contrôle des collisions",
      "G-code Fanuc, Haas ou Grbl, et NØDE IA qui programme l'usinage",
    ],
    limites: [
      "Pas encore de 3 axes en surfaces gauches ni de 4 ou 5 axes, et la simulation ne tient pas compte du porte-outil ni du bridage ; NØDE IA est un abonnement à part (29 € HT par mois, essai sur demande), NØDE CAD reste gratuit.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["88e229b", "b2832e0"],
  },
  {
    slug: "autopilot-routines",
    date: "2026-10-26",
    type: "amelioration",
    logiciel: "autopilot",
    titre: "Autopilot veille sur votre entreprise, avec trois routines prêtes",
    resume:
      "Trois routines s'activent d'un clic : ce qui demande votre attention chaque matin, les factures impayées le lundi, le bilan de la semaine le vendredi.",
    description: [
      "Autopilot travaille quand vous ne lui demandez rien. Trois routines sont prêtes : chaque matin, ce qui demande votre attention ; chaque lundi, les factures échues qui restent à payer ; chaque vendredi, le bilan de votre semaine et les relances prioritaires.",
      "Chacune s'active d'un seul geste, avec votre adresse pour destinataire, et se met en pause de la même façon. Autopilot ne vous écrit que s'il y a quelque chose à faire, et l'écran dit combien de vérifications il a menées ce mois-ci.",
    ],
    points: [
      "Trois routines prêtes, activées d'un clic",
      "Aucun message quand tout va bien",
      "Le point du matin et les impayés ne consomment pas d'intelligence artificielle",
    ],
    limites: [
      "Une routine s'active par le dirigeant, et part de la boîte mail raccordée ; le bilan du vendredi consomme quelques crédits, affichés après chaque envoi.",
    ],
    preuves: ["76ac85c"],
  },
  {
    slug: "growth-missions",
    date: "2026-10-26",
    type: "amelioration",
    logiciel: "growth",
    titre: "Growth relance vos devis et vos anciens clients en un clic",
    resume:
      "Growth montre les devis sans réponse et les clients qui ne commandent plus, les relance de votre boîte, s'arrête dès qu'on répond et compte ce qui revient.",
    description: [
      "Growth propose désormais quatre missions prêtes : faire signer les devis sans réponse, faire revenir les anciens clients, débloquer les affaires qui n'avancent plus, recontacter les nouvelles pistes. Chacune dit tout de suite combien de personnes attendent, avec leurs noms, et ce qui est en jeu.",
      "Les messages sont déjà écrits et se relisent avant de partir. Un bouton lance la relance ; Growth écrit ensuite seul, aux heures de bureau, s'arrête dès qu'on vous répond, et affiche les devis signés et les commandes revenues après relance.",
    ],
    points: [
      "Quatre missions prêtes, sans rien rédiger ni régler",
      "Les vrais destinataires et le montant en jeu avant de lancer",
      "Ce que les relances ont rapporté, compté dans vos données",
    ],
    limites: [
      "Le montant affiché constate ce qui s'est passé après la relance, il ne prouve pas qu'elle en est la cause ; les messages partent de votre boîte raccordée, 1 crédit par message envoyé.",
    ],
    extrait: "sequence",
    preuves: ["69adbeb"],
  },
  {
    slug: "ecrans-pliables",
    date: "2026-10-25",
    type: "amelioration",
    icone: "telephone",
    titre: "Le grand écran des téléphones pliables, utilisé en entier",
    resume:
      "Déplié, un téléphone pliable comme l'iPhone Duo reçoit la mise en page tablette de NØDE OS : deux colonnes au tableau des affaires au lieu d'une.",
    description: [
      "L'écran intérieur de l'iPhone Duo mesure 626 points de large, juste sous les 640 à partir desquels NØDE OS passait à la mise en page tablette : déplié, il recevait la version téléphone, simplement étirée.",
      "Ce seuil descend à 600 points, celui des tablettes Android. Déplié, l'écran montre deux colonnes entières dans les tableaux, les boutons côte à côte et des listes plus larges ; plié, rien ne change.",
    ],
    points: [
      "Deux colonnes entières au tableau, écran ouvert",
      "La mise en page tablette dès 600 points de large",
      "Plié, la version téléphone reste la même",
    ],
    limites: [
      "Vérifié aux dimensions exactes des deux écrans du Duo dans un navigateur qui les imite, pas encore sur l'appareil lui-même ; sous 1 024 points, la navigation reste celle du téléphone (barre du bas et menu).",
    ],
    extrait: "affaires",
    preuves: ["9af4634"],
  },
  {
    slug: "node-cad-ia-navigateur",
    date: "2026-10-25",
    type: "amelioration",
    icone: "ordinateur",
    titre: "NØDE IA modélise avec vous dans le navigateur",
    resume:
      "NØDE CAD s'utilise dans le navigateur, sans rien installer, et NØDE IA y modélise avec vous : il suffit de vous connecter avec votre compte NØDE CAD.",
    description: [
      "NØDE IA, l'assistant de NØDE CAD, fonctionne maintenant dans la version web : il construit la pièce que vous lui décrivez, la mesure et la vérifie avec les mêmes outils que sur ordinateur, et chaque message s'annule en une seule étape.",
      "La connexion se fait dans le logiciel, dans Préférences puis Assistant, avec l'adresse e-mail de votre compte NØDE CAD et un code à six chiffres, sans mot de passe. NØDE CAD s'utilise désormais dans le navigateur ; les versions à installer reviendront plus tard.",
    ],
    points: [
      "NØDE IA dans le navigateur, sans installation",
      "Connexion par adresse e-mail et code, sans mot de passe",
      "Les mêmes outils et les mêmes contrôles que sur ordinateur",
    ],
    limites: [
      "NØDE IA est un abonnement à part (29 € HT par mois, essai sur demande), NØDE CAD reste gratuit ; dans le navigateur, elle ne lit pas encore les fichiers joints et refuse les actions qui demanderaient votre accord.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["5e97058", "da25b7b"],
  },
  {
    slug: "node-cad-ia-atelier",
    date: "2026-10-25",
    type: "amelioration",
    icone: "ordinateur",
    titre: "NØDE IA assemble des pièces et prépare l'atelier dans NØDE CAD",
    resume:
      "Dans NØDE CAD, NØDE IA monte des assemblages, perce et lame à la norme, donne la masse et signale ce qu'une fraise ne peut pas usiner.",
    description: [
      "NØDE IA, l'assistant de NØDE CAD, construit maintenant des assemblages avec leurs liaisons (pivots, glissières, vis normalisées) et contrôle seul les pièces libres et les recouvrements avant de conclure.",
      "Pour l'atelier, elle taraude, lame et fraise selon les normes ISO, donne la masse selon la matière et relève les coins vifs et les perçages trop profonds ; pour le bureau d'études, elle modifie une pièce existante et décline des familles de pièces.",
    ],
    points: [
      "Assemblages vérifiés : liaisons, pièces libres, recouvrements",
      "Perçages normalisés, matière, masse et contrôle d'usinabilité",
      "Modifications et familles de pièces sans tout reconstruire",
    ],
    limites: [
      "NØDE IA est un abonnement à part (29 € HT par mois, essai sur demande), NØDE CAD reste gratuit ; pas encore de mise en plan ni de FAO, et une pièce complexe peut demander plusieurs essais.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["bff5ddd", "bc53af8"],
  },
  {
    slug: "node-cad",
    date: "2026-10-24",
    type: "nouveaute",
    icone: "ordinateur",
    titre: "NØDE CAD, un logiciel de CAO 3D gratuit et open source",
    resume:
      "Esquisses cotées, pièces, assemblages, export STEP : NØDE CAD s'essaie dans le navigateur sans compte et se télécharge pour Mac avec un compte gratuit.",
    description: [
      "NØDE CAD est un logiciel de conception 3D paramétrique : on cote une esquisse, on construit la pièce, et une cote changée reconstruit tout l'historique. Les pièces partent en STEP vers l'atelier ou un sous-traitant.",
      "Il est gratuit, son code est public sous licence Apache 2.0, et un agent IA peut modéliser avec vous grâce à son serveur MCP. Il ne demande pas d'espace NØDE OS.",
    ],
    points: [
      "Version web sans compte, application Mac avec un compte gratuit",
      "Code public sous licence Apache 2.0",
      "Un serveur MCP pour modéliser avec un agent IA",
    ],
    limites: [
      "Pas encore de mise en plan 2D, de FAO ni de version Windows à installer ; NØDE CAD ne lit ni n'écrit rien dans votre espace NØDE OS.",
    ],
    lien: { href: "/cad", libelle: "La page de NØDE CAD" },
    preuves: ["3d922e7"],
  },
  {
    slug: "pages-metiers-detaillees",
    date: "2026-10-23",
    type: "amelioration",
    icone: "guide",
    titre: "Une page détaillée par métier, avec ses écrans",
    resume:
      "De l'usinage à l'immobilier, chacun des treize métiers a sa page : ses écrans étape par étape, ses réglages et les questions qu'on nous pose.",
    description: [
      "Les treize pages métier montrent le logiciel tel qu'il s'affiche pour chaque métier : le tableau de bord à ses quatre chiffres, le catalogue sous son nom, et ses écrans propres — chiffrage d'une pièce, dossiers véhicules, traçabilité d'un lot.",
      "Chaque page dit aussi ce que le logiciel ne fait pas pour ce métier.",
    ],
    points: ["Les écrans dans l'ordre du travail", "Six questions au moins par métier", "Les métiers voisins à un clic"],
    limites: [
      "Les écrans sont ceux du logiciel, avec des données d'exemple ; les vraies captures ne couvrent pour l'instant que l'industrie, les projets et le CRM.",
    ],
    lien: { href: "/metiers", libelle: "Les métiers" },
    preuves: ["1bf866a"],
  },
  {
    slug: "metier-immobilier",
    date: "2026-10-23",
    type: "nouveaute",
    logiciel: "erp",
    titre: "Un métier « Immobilier » dans l'ERP, et les métiers dans le menu",
    resume:
      "Les agences immobilières ont leur métier : l'ERP n'affiche que leurs écrans. Et le menu « Métiers » du site mène à la page de chaque secteur.",
    description: [
      "Une agence immobilière choisit « Immobilier » : l'ERP n'affiche que les clients, les prestations, les devis, les factures d'honoraires et les encaissements, sans stock ni fabrication.",
      "Sur le site, le menu « Métiers » liste les treize métiers, chacun vers sa page.",
    ],
    points: [
      "Prestations et honoraires, sans écrans d'atelier",
      "Proposé aux entreprises de l'immobilier d'après leur code d'activité",
      "Treize métiers dans le menu du site",
    ],
    limites: [
      "Ni mandats, ni gestion locative, ni copropriété, ni diffusion des annonces vers les portails : le logiciel n'est pas un outil de transaction immobilière.",
    ],
    lien: { href: "/metiers/logiciel-gestion-agence-immobiliere", libelle: "La page du métier Immobilier" },
    preuves: ["3170f59"],
  },
  {
    slug: "affiliation-simulateur-condition",
    date: "2026-10-23",
    type: "amelioration",
    icone: "profil",
    titre: "Affiliation : un simulateur par taille d'entreprise, et une règle claire",
    resume:
      "Choisissez la taille des entreprises que vous présentez et leur nombre : le simulateur donne votre commission par mois, la première année et sur trois ans.",
    description: [
      "Le simulateur de la page Affiliation a deux curseurs : le nombre de personnes par entreprise et le nombre d'entreprises. Le forfait se déduit de la taille de l'équipe.",
      "La commission reste de 25 %, à vie, jusqu'à ce que le client résilie, à une condition : présenter au moins un nouveau client par année de contrat.",
    ],
    points: [
      "Par mois, la première année et sur trois ans",
      "Le forfait choisi selon la taille de l'équipe",
      "La condition écrite dans les conditions générales",
    ],
    limites: [
      "Une année sans nouveau client arrête les commissions à venir ; celles déjà gagnées restent dues. Les montants supposent que les entreprises restent clientes.",
    ],
    preuves: ["165da67"],
  },
  {
    slug: "assistant-projets-agenda",
    date: "2026-10-23",
    type: "amelioration",
    logiciel: "projets",
    titre: "L'assistant des Projets tient mieux votre agenda",
    resume:
      "« Mercredi prochain » tombe au bon jour, un rendez-vous se corrige au lieu d'être ajouté deux fois, et l'assistant lit vos e-mails.",
    description: [
      "Demandez « décale-le à 17 h » ou « précise que c'est en visio » : l'assistant corrige le rendez-vous déjà posé, sans en créer un second.",
      "Il lit la date dans un calendrier au lieu de la calculer, et ne dit qu'un rendez-vous part dans Google ou Outlook que si votre agenda est relié.",
    ],
    points: [
      "Les jours nommés posés à la bonne date",
      "Un rendez-vous corrigé ou retiré, jamais dédoublé",
      "« Regarde mon dernier mail » depuis les Projets",
    ],
    limites: [
      "Les doublons déjà créés restent dans votre agenda : retirez-les depuis votre semaine. Retirer un rendez-vous par l'assistant demande votre accord.",
    ],
    preuves: ["43468c1"],
  },
  {
    slug: "discussions-ouvertes",
    date: "2026-10-23",
    type: "nouveaute",
    logiciel: "discussions",
    titre: "NØDE Discussions : discuter entre collègues, par projet",
    resume:
      "Ouvrez une discussion, rattachez-la à un projet et choisissez qui en fait partie. Les messages arrivent en direct, sur ordinateur comme sur téléphone.",
    description: [
      "Un nom, un projet si vous voulez, et les personnes : la discussion est prête. Ceux qui n'en font pas partie ne la voient pas.",
      "Chacun peut ouvrir celle de son chantier, sans demander au Dirigeant.",
    ],
    points: [
      "Un nom, un projet, les personnes choisies",
      "Les messages en direct",
      "Ouvert dès le forfait Starter, sans crédit",
    ],
    limites: [
      "Le Dirigeant voit toutes les discussions de l'entreprise. Pas d'appel vocal ni de fichier joint pour l'instant.",
    ],
    preuves: ["97e3a81"],
  },
  {
    slug: "connecteurs-par-logiciel",
    date: "2026-10-23",
    type: "amelioration",
    icone: "prise",
    titre: "Les connecteurs, rangés par logiciel",
    resume:
      "Les connecteurs montrent directement vos logiciels : Google, Outlook, Apple, Teams, Slack. Touchez-en un pour voir ce qu'il fait avec NØDE OS.",
    description: [
      "Plus besoin de chercher « votre agenda » ou « vos salons » : chaque logiciel a sa tuile, avec son logo et son état en un mot. Un seul panneau s'ouvre à la fois.",
    ],
    points: [
      "Une tuile par logiciel, avec son état",
      "Tout ce qu'un logiciel fait, dans un seul panneau",
      "Le reste replié en bas d'écran",
    ],
    limites: [
      "Teams, Slack et les automatisations se branchent par le Dirigeant, pour toute l'entreprise : un salarié ne voit que ses agendas.",
    ],
    preuves: ["9ead205", "2186066"],
  },
  {
    slug: "conversation-ia-refaite",
    date: "2026-10-21",
    type: "amelioration",
    icone: "liste",
    titre: "Une conversation IA plus vivante",
    resume:
      "L'écran de l'assistant gagne un fond qui bouge doucement, et son logo s'anime pendant qu'il réfléchit, pour savoir qu'une réponse arrive.",
    description: [
      "Pendant que l'assistant prépare sa réponse, son logo tourne et « Réflexion en cours » s'affiche : on sait qu'il travaille. Le reste du temps, il reste immobile.",
      "L'écran gagne un fond discret qui dérive lentement, vos propres initiales à côté de vos messages, et une colonne allégée.",
    ],
    points: [
      "On voit quand l'assistant réfléchit",
      "Un fond animé, discret",
      "Vos initiales à côté de vos messages",
    ],
    limites: ["Les connecteurs ne s'ouvrent plus depuis la conversation : ils se règlent dans les Paramètres. Le fond reste immobile si votre appareil demande moins d'animations."],
    logiciel: "conversation",
    preuves: ["c69bbca"],
  },
  {
    slug: "pistes-contactees",
    date: "2026-10-21",
    type: "amelioration",
    icone: "liste",
    titre: "Une piste à qui vous écrivez devient « Contactée »",
    resume:
      "Dès qu'un e-mail part vers une piste encore « Nouvelle », elle passe d'elle-même à « Contactée », dans les listes comme sur la carte.",
    description: [
      "Il fallait changer l'état de chaque piste à la main après l'avoir contactée. Désormais, un message envoyé à son adresse, ou depuis sa fiche, la fait passer « Contactée ».",
      "Cela vaut pour tous les envois : la messagerie, la fiche de la piste, Autopilot et les séquences de relance.",
    ],
    points: [
      "Automatique dès l'envoi d'un e-mail",
      "Une piste plus avancée ne redescend jamais",
      "La carte se colore d'elle-même",
    ],
    limites: [
      "Un e-mail programmé pour plus tard ne change pas l'état, pas plus qu'un appel passé hors de NØDE OS : changez-le alors à la main.",
    ],
    logiciel: "crm",
    preuves: ["fc35024", "89ddb52"],
  },
  {
    slug: "etats-en-francais-besoins-rapides",
    date: "2026-10-21",
    type: "amelioration",
    icone: "liste",
    titre: "Des états en français, un calcul des besoins instantané",
    resume:
      "Congés, affaires, projets et tâches affichent leur état en français, et le calcul des besoins s'ouvre en moins d'une seconde.",
    description: [
      "Quelques états restaient en anglais : « Open », « Lost », « Cancelled ». Ils se disent désormais dans les mots de chaque document : une demande de congé « À statuer », une affaire « Perdue », une tâche « À faire ».",
      "Le calcul des besoins lit vos commandes par paquets au lieu de les ouvrir une à une : avec trois cents commandes en cours, il s'affiche en moins d'une seconde au lieu d'une vingtaine.",
    ],
    points: [
      "États traduits selon le type de document",
      "Calcul des besoins : moins d'une seconde",
      "Heure des réponses de l'assistant à votre heure",
    ],
    limites: ["Le calcul porte toujours sur les trois cents commandes à livrer les plus proches ; au-delà, l'écran le dit."],
    logiciel: "erp",
    preuves: ["2cdf3ec"],
  },
  {
    slug: "vraies-captures-logiciels",
    date: "2026-10-21",
    type: "amelioration",
    icone: "ordinateur",
    titre: "Les logiciels montrés tels qu'ils sont",
    resume:
      "Les pages des logiciels montrent maintenant de vrais écrans : la carte du CRM, les marchés publics, l'atelier en 3D, le tableau de bord, l'assistant.",
    description: [
      "Sur chaque page de logiciel, les fonctions phares s'accompagnent d'une capture réelle de NØDE OS, prise sur l'espace de démonstration.",
      "La page des logiciels présente aussi l'intelligence artificielle en quatre points, le support et les paramètres, avec leurs écrans.",
    ],
    points: [
      "CRM, ERP, RH, projets, assistant et Autopilot en images",
      "L'atelier en 3D et le pilotage de la production",
      "Le support et les paramètres, montrés aussi",
    ],
    limites: ["Les captures portent les données fictives de l'espace de démonstration : aucun client réel n'y figure."],
    lien: { href: "/logiciels", libelle: "Les logiciels" },
    preuves: ["371a289"],
  },
  {
    slug: "echange-gratuit",
    date: "2026-10-21",
    type: "amelioration",
    icone: "aide",
    titre: "Un échange gratuit de trente minutes",
    resume:
      "Sur le site, une proposition d'échange en visio : trente minutes pour examiner votre première priorité, sans engagement.",
    description: [
      "Au fil de la visite, une petite fenêtre propose un échange gratuit : on examine votre besoin, les outils concernés et les points à approfondir.",
      "Elle ne s'affiche qu'une fois, se ferme d'un geste, et mène à la page de réservation, où la démonstration passe aussi à trente minutes.",
    ],
    points: ["Trente minutes en visio", "Sans engagement", "Une seule fois par visiteur"],
    limites: ["La fenêtre ne réserve rien d'elle-même : l'horaire vous est confirmé par téléphone ou par e-mail sous un jour ouvré."],
    lien: { href: "/demo", libelle: "Réserver un échange" },
    preuves: ["f4cbdac", "fd27936"],
  },
  {
    slug: "icones-des-logiciels",
    date: "2026-10-21",
    type: "amelioration",
    icone: "liste",
    titre: "Chaque logiciel a son icône",
    resume:
      "Les icônes des logiciels sont redessinées : un objet propre à chacun, sur une couleur pleine, dans le site comme dans votre espace.",
    description: [
      "La fiche contact pour le CRM, la facture réglée pour l'ERP, le badge pour les RH, les barres du planning, le chronomètre de la borne : chaque logiciel se reconnaît d'un coup d'œil.",
      "Les dégradés font place à une couleur pleine par logiciel, la même dans le menu, sur l'écran d'accueil de votre espace et sur le site. Les quatorze réglages des Paramètres ont aussi leurs icônes, dans le même style.",
    ],
    points: [
      "Douze icônes dessinées pour NØDE OS",
      "Une couleur pleine par logiciel",
      "Les mêmes partout : site, espace, menu, Paramètres",
    ],
    limites: ["Seule l'apparence change : les logiciels, leurs écrans et leurs adresses restent les mêmes."],
    lien: { href: "/", libelle: "L'accueil" },
    preuves: ["38fbc24", "472edb8"],
  },
  {
    slug: "export-fec-conforme",
    date: "2026-10-21",
    type: "amelioration",
    icone: "bouclier",
    titre: "Un export FEC relu contre le texte de loi",
    resume:
      "Le fichier des écritures comptables suit désormais l'article A. 47 A-1 à la lettre : numérotation continue, reprise des soldes, ordre de validation.",
    description: [
      "Le FEC commence par la reprise des soldes de l'exercice précédent, numérote les écritures sans trou et les classe dans l'ordre où elles ont été validées, comme l'exige le texte.",
      "Avant le téléchargement, le fichier est contrôlé comme le ferait l'administration : un compte sans numéro ou une écriture déséquilibrée est signalé, et le fichier n'est pas livré tant qu'il serait rejeté.",
    ],
    points: [
      "Reprise des soldes en tête, client par client",
      "Écritures numérotées en continu",
      "Fichier contrôlé avant d'être téléchargé",
    ],
    limites: [
      "Le FEC transcrit votre comptabilité sans l'auditer. Le lettrage n'y figure pas, et le résultat non affecté est repris en 120/129 et en report à nouveau.",
    ],
    logiciel: "erp",
    preuves: ["1962daf"],
  },
  {
    slug: "accueil-film-de-lancement",
    date: "2026-10-21",
    type: "amelioration",
    icone: "liste",
    titre: "Un accueil plus léger, avec le film de NØDE OS",
    resume:
      "En haut de node-os.fr, un film de 33 secondes montre un devis devenu facture puis l'assistant au travail. Le menu ne garde que l'essentiel.",
    description: [
      "Le film remplace la démonstration d'une minute : un devis devient facture en un clic, sans rien ressaisir, puis l'assistant répond à une question en lisant les données. Il démarre sans le son ; un bouton l'active.",
      "La barre du haut ne garde que Logiciels, Métiers, Tarifs, Questions et Affiliation. Le titre est posé sur un fond clair qui ondule doucement, avec une nouvelle typographie et des boutons plus lisibles.",
    ],
    points: [
      "Le film de 33 secondes, le son au choix",
      "Une barre de navigation allégée",
      "Une nouvelle typographie et des boutons plus nets",
    ],
    limites: [
      "Le film tourne sur les données fictives de l'espace démo. Si votre appareil demande moins d'animations, le fond reste immobile et le film attend votre clic.",
    ],
    lien: { href: "/", libelle: "L'accueil" },
    preuves: ["7914204", "41fd1b4", "a946ac4", "4c302c1"],
  },
  {
    slug: "accueil-plus-court",
    date: "2026-10-20",
    type: "amelioration",
    icone: "liste",
    titre: "Une page d'accueil plus claire et plus courte",
    resume:
      "L'accueil de node-os.fr passe en clair et va à l'essentiel : moins de texte, un fond animé discret, et la démonstration du logiciel filmée en haut de page.",
    description: [
      "Plusieurs visiteurs trouvaient la page trop longue. Chaque section garde son titre et ses tuiles ; les explications détaillées sont passées sur les pages dédiées : logiciels, facture électronique, confiance, métiers.",
      "En haut de page, une minute de démonstration montre les vrais écrans, sur les données fictives de l'espace démo : tableau de bord, factures, devis, assistant, projets et borne de pointage.",
    ],
    points: [
      "Près de moitié moins de texte",
      "La démonstration filmée en haut de page, sans le son",
      "Une page en clair, plus sobre",
    ],
    limites: ["Le contenu des logiciels ne change pas : seule la page d'accueil est raccourcie, et le menu passe en clair sur tout le site."],
    lien: { href: "/", libelle: "L'accueil" },
    preuves: ["6885087"],
  },
  {
    slug: "diagnostic-gratuit",
    date: "2026-10-20",
    type: "actualite",
    icone: "aide",
    titre: "Un diagnostic gratuit de 45 minutes, dans vos locaux",
    resume:
      "Pour les entreprises du Calvados : montrez-nous la tâche qui vous prend le plus de temps, nous vous montrons comment la réduire. Gratuit, sans engagement.",
    description: [
      "Nous venons dans vos locaux pendant 45 minutes. Vous nous montrez la tâche qui revient chaque semaine, nous regardons vos outils tels qu'ils sont, et vous recevez une proposition écrite.",
      "La reprise de vos fichiers et la connexion à vos outils se font ensuite sur devis, si vous le décidez.",
    ],
    points: [
      "45 minutes, dans vos locaux",
      "Une proposition écrite, sans engagement",
      "Mise en place et connexions ensuite sur devis",
    ],
    limites: ["Réservé aux entreprises du Calvados : nous nous déplaçons depuis Bayeux."],
    lien: { href: "/installation", libelle: "L'installation chez vous" },
    preuves: ["9a20d89"],
  },
  {
    slug: "comparateur-outils-dedies",
    date: "2026-10-20",
    type: "nouveaute",
    icone: "prix",
    titre: "Tarifs : la comparaison avec les outils dédiés",
    resume:
      "Sur la page des tarifs, cochez vos besoins : le prix des outils dédiés réunis s'affiche face au forfait NØDE OS qui les couvre, avec nos sources.",
    description: [
      "Choisissez la taille de votre équipe et ce dont vous avez besoin : clients, devis et factures, présences, projets, assistant. La page additionne le prix d'un outil connu pour chaque besoin et le compare au forfait NØDE OS qui les couvre.",
      "Chaque prix vient de la page de tarifs de l'éditeur, avec la date du relevé et ce qui diffère d'une offre à l'autre. Depuis le 21/10, les logiciels comparés (Pipedrive, Pennylane, Combo, monday.com, ChatGPT) sont nommés à l'écran, chacun avec son prix.",
    ],
    points: [
      "Le prix le plus bas de chaque outil, hors taxes",
      "L'économie par mois et par an, ou l'écart quand l'outil dédié coûte moins",
      "Les sources et leurs dates, dans le détail",
    ],
    limites: [
      "Les prix des autres éditeurs sont relevés à la main et peuvent avoir changé depuis la date indiquée.",
      "La messagerie et la paie ne sont pas comparées.",
    ],
    lien: { href: "/installation", libelle: "L'installation chez vous" },
    preuves: ["b396303", "f6be9a3"],
  },
  {
    slug: "outils-gratuits",
    date: "2026-10-20",
    type: "nouveaute",
    icone: "guide",
    titre: "Trois outils gratuits : facture 2027, TVA des travaux, devis",
    resume:
      "Vérifier les mentions de ses factures avant 2027, trouver le taux de TVA d'un chantier, télécharger un modèle de devis bâtiment : gratuit et sans compte.",
    description: [
      "Trois outils ouverts à tous sur node-os.fr, clients ou non. Ce que vous y saisissez reste dans votre navigateur : rien n'est envoyé.",
      "Chaque règle cite son texte : décret de 2022 pour les nouvelles mentions, articles du code général des impôts pour la TVA.",
    ],
    points: [
      "Vérifier sa facture : ce qui manque, dont les quatre mentions de la facture électronique",
      "TVA des travaux : 5,5, 10 ou 20 %, la mention à porter sur le devis et le calcul TTC",
      "Un modèle de devis bâtiment en Excel, totaux par taux calculés",
    ],
    limites: [
      "Les outils orientent : ils ne lisent pas votre facture et ne tranchent pas un cas limite. Pour cela, votre expert-comptable.",
    ],
    lien: { href: "/outils", libelle: "Les outils gratuits" },
    preuves: ["2b683e8"],
  },
  {
    slug: "mail-images-visibles",
    date: "2026-10-20",
    type: "amelioration",
    logiciel: "mail",
    titre: "NØDE Mail : les logos et les images s'affichent",
    resume:
      "Les images des e-mails reçus s'affichent à nouveau. Elles passent par notre serveur : l'expéditeur ne voit ni votre adresse IP ni votre navigateur.",
    description: [
      "Les logos, photos et visuels des messages reçus s'affichent dès l'ouverture, sans clic, y compris le logo glissé dans la signature de l'expéditeur.",
      "Notre serveur va chercher chaque image à votre place : l'expéditeur ne voit que lui. Les pixels invisibles qui servent à pister l'ouverture sont retirés.",
    ],
    points: [
      "Logos et images visibles dès l'ouverture",
      "Votre adresse IP et votre navigateur restent cachés à l'expéditeur",
      "Les pixels espions sont retirés",
    ],
    limites: [
      "Un expéditeur peut encore savoir que le message a été ouvert, et à peu près quand, s'il glisse une image propre à chaque destinataire.",
      "Les images au format SVG ne s'affichent pas : ce format peut porter du code, nous ne le servons jamais.",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    preuves: ["d11c0fc", "812927b"],
  },
  {
    slug: "affiliation-a-vie-et-projets",
    date: "2026-10-20",
    type: "amelioration",
    icone: "profil",
    titre: "Affiliation : 25 % à vie, et une part des projets",
    resume:
      "Les affiliés touchent désormais 25 % de ce que paient les clients qu'ils présentent, à vie, et 10 % de leurs projets de mise en place ou sur mesure.",
    description: [
      "La commission n'a plus de fin : tant que le client que vous avez présenté reste abonné, 25 % de chaque facture vous reviennent. Avant, c'était 20 % pendant douze mois.",
      "Si ce client commande aussi une mise en place ou un développement sur mesure, vous touchez 10 % du montant hors taxes, une fois le projet payé.",
    ],
    points: [
      "25 % de l'abonnement, tant que le client reste",
      "10 % des projets de mise en place ou de développement sur mesure",
      "Un versement chaque trimestre, sur facture",
    ],
    limites: [
      "Les affiliés n'ont pas d'écran de suivi : ils reçoivent un relevé chaque trimestre.",
      "La commission porte sur ce que le client paie réellement : elle s'arrête s'il résilie.",
    ],
    preuves: ["8932095"],
  },
  {
    slug: "mail-nouveaux-et-ouverts",
    date: "2026-10-20",
    type: "amelioration",
    logiciel: "mail",
    titre: "NØDE Mail : les messages pas encore ouverts se voient",
    resume:
      "Dans la liste, un point et du gras signalent les messages que vous n'avez pas encore ouverts. Marquez-les lus ou non lus, plusieurs à la fois.",
    description: [
      "Un message que vous n'avez pas encore ouvert porte un point de couleur, et son expéditeur et son objet sont en gras. Dès que vous l'ouvrez, il repasse en texte normal.",
      "C'est propre à chacun : sur une boîte partagée, ouvrir un message ne le fait pas passer « lu » chez vos collègues. Cochez des messages pour les marquer lus, ou non lus.",
    ],
    points: [
      "Un point et du gras sur les messages pas encore ouverts",
      "« Marquer comme lu » ou « comme non lu », sur les messages cochés",
      "Chacun son état, même sur une boîte partagée",
    ],
    limites: [
      "L'état n'existe que dans NØDE OS : un message ouvert ici n'est pas marqué lu dans Gmail ni dans Outlook.",
      "À la première ouverture d'une boîte, ses anciens messages ne sont pas marqués nouveaux.",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    preuves: ["25660fb"],
  },
  {
    slug: "pointage-codes-verifies",
    date: "2026-10-19",
    type: "amelioration",
    logiciel: "pointage",
    icone: "cle",
    titre: "Pointage : chaque code dit s'il fonctionne",
    resume:
      "L'écran du pointage signale un code que la borne refuse (salarié parti, fiche supprimée) et affiche de nouveau l'horaire de la journée.",
    description: [
      "Un code de pointage survit à la fiche du salarié : quand quelqu'un quitte l'entreprise ou que sa fiche est supprimée du RH, la borne refuse son code. L'écran du pointage le dit désormais sur la ligne du code, avec la raison, au lieu d'afficher une liste vide juste au-dessus.",
      "Les heures de début et de fin de journée s'affichent de nouveau dans leurs champs, et l'écran indique où rattacher un salarié au calcul de l'assiduité.",
    ],
    points: [
      "La raison d'un code refusé, sur sa ligne",
      "Un code ne se donne qu'à un salarié actif",
      "L'horaire de la journée de nouveau lisible",
    ],
    limites: [
      "Un code refusé n'est pas retiré tout seul : c'est au Dirigeant de le supprimer.",
      "Réservé au Dirigeant de l'entreprise.",
    ],
    lien: { href: "/logiciels/pointage", libelle: "Pointage & atelier" },
    preuves: ["b66b05a"],
  },
  {
    slug: "parametres-par-theme",
    date: "2026-10-19",
    type: "amelioration",
    icone: "guide",
    titre: "Les paramètres, rangés par thème",
    resume:
      "Les réglages ne tiennent plus sur une longue page : un sommaire en tuiles, rangé par thème, et une page pour chaque réglage.",
    description: [
      "La page des paramètres s'ouvre sur un sommaire en quatre thèmes : votre compte, l'équipe, l'abonnement et l'entreprise. Une tuile, un titre : chacune mène à sa page, sans chercher en faisant défiler.",
      "Sur ordinateur, le menu des thèmes reste à gauche de chaque page de réglage : on passe de l'un à l'autre d'un clic.",
    ],
    points: [
      "Quatre thèmes, une tuile par réglage",
      "Une page pour chaque réglage : membres, accès, consommation…",
      "Le menu des thèmes toujours à portée, sur ordinateur",
    ],
    limites: [
      "Un collaborateur ne voit que les réglages qui le concernent ; ceux du Dirigeant n'apparaissent pas.",
    ],
    preuves: ["1a9d98d", "a84aea2"],
  },
  {
    slug: "formations-exercices-verifies",
    date: "2026-10-19",
    type: "amelioration",
    icone: "formation",
    titre: "Formations : de vrais exercices dans le logiciel",
    resume:
      "Les vingt formations refaites : des exercices faits dans le vrai logiciel et vérifiés dans vos données, des questions éclair, des examens en situations.",
    description: [
      "Chaque formation propose des exercices à faire dans vos propres écrans : « Créez la piste d'un vrai prospect », par exemple. « Montrez-moi » joue le geste sur l'écran, et « Vérifier » regarde dans vos données si c'est fait.",
      "Les visites guidées se lancent aussi depuis Formations, d'un clic. Une formation est validée quand son examen est réussi et ses exercices faits.",
    ],
    points: [
      "47 exercices, vérifiés dans vos données",
      "Des questions éclair au fil du cours, des examens en situations",
      "Les visites guidées lancées depuis Formations",
    ],
    limites: [
      "La formation MarketSeek n'a pas d'exercice : la seule action vérifiable y coûte des crédits.",
      "Un exercice de facturation porte sur une vraie pièce ou s'arrête au brouillon : rien n'est inventé dans vos comptes.",
      "Les formations validées avant le 19/10/2026 le restent.",
    ],
    preuves: ["b8a3b9f"],
  },
  {
    slug: "assistants-arreter-le-travail",
    date: "2026-10-19",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Arrêtez l'assistant en plein travail",
    resume:
      "Un bouton « Arrêter » coupe l'assistant pendant qu'il travaille, et « Ne rien faire » sur une carte l'arrête aussitôt, sans crédit de plus.",
    description: [
      "Pendant que l'assistant travaille, le bouton d'envoi devient « Arrêter ». L'étape en cours se termine, puis rien d'autre ne part. Une étape coupée pendant que l'assistant prépare sa réponse vous est rendue.",
      "Sur une carte d'accord, « Ne rien faire » arrête désormais le travail : l'assistant ne cherche plus autre chose à faire, et aucun crédit n'est débité.",
    ],
    points: [
      "« Arrêter » dans le panneau des assistants et dans Autopilot",
      "Les envois accordés qui ne sont pas encore partis attendent de nouveau votre accord",
      "« Ne rien faire » : aucune étape ni aucun crédit de plus",
    ],
    limites: [
      "Une écriture ou un envoi déjà lancé va jusqu'au bout : l'arrêt prend effet juste après.",
      "Ce qui a déjà été fait reste fait : arrêter n'annule rien.",
    ],
    preuves: ["889a256"],
  },
  {
    slug: "credits-un-travail-par-ligne",
    date: "2026-10-19",
    type: "amelioration",
    icone: "liste",
    titre: "Historique des crédits : un travail de l'assistant sur une ligne",
    resume:
      "Dans Facturation & Crédits IA, chaque travail de l'assistant tient sur une ligne : ce qu'il a coûté au total, et ses étapes, dont celles rendues.",
    description: [
      "L'assistant compte un crédit par étape de travail, et rend celles qui n'ont rien produit. L'historique montrait une ligne par étape : « −1 » huit fois pour une seule demande. Il réunit désormais les étapes d'un même travail, avec son total, puis « 5 étapes de travail, dont 1 rendue ».",
    ],
    points: [
      "Une ligne par travail de l'assistant, avec son total",
      "Le nombre d'étapes, et celles qui ont été rendues",
      "Le niveau choisi reste indiqué",
    ],
    limites: [
      "Le détail étape par étape ne s'affiche plus : seul le total d'un travail l'est. Rien n'est effacé du journal des crédits.",
    ],
    preuves: ["63162d5"],
  },
  {
    slug: "programme-affiliation",
    date: "2026-10-19",
    type: "nouveaute",
    icone: "profil",
    titre: "Un programme d'affiliation pour ceux qui conseillent les entreprises",
    resume: "Agences, consultants, formateurs : recommandez NØDE OS à vos clients et touchez 20 % de ce qu'ils paient, pendant 12 mois.",
    description: [
      "Vous accompagnez des entreprises ? Présentez-leur NØDE OS : 20 % de ce que paie chaque client que vous amenez vous revient, pendant ses 12 premiers mois. Cinq questions suffisent pour candidater ; on se parle, puis on signe un contrat d'une page.",
    ],
    points: [
      "20 % de ce que paie le client, pendant 12 mois",
      "Une candidature en cinq questions",
      "Un versement chaque trimestre, sur facture",
    ],
    limites: [
      "Les affiliés n'ont pas d'écran de suivi : ils reçoivent un relevé chaque trimestre.",
      "La commission s'arrête après les 12 premiers mois de l'abonnement du client.",
    ],
    preuves: ["7e05724", "bcd0f15"],
  },
  {
    slug: "essentiel-800-credits",
    date: "2026-10-19",
    type: "amelioration",
    icone: "prix",
    titre: "Essentiel : 800 crédits IA chaque mois",
    resume:
      "Le forfait Essentiel comprend désormais 800 crédits IA par mois au lieu de 200, au même prix.",
    description: [
      "Les crédits compris dans Essentiel passent de 200 à 800 par mois. De quoi poser bien plus de questions à l'assistant, sans recharger.",
    ],
    points: [
      "800 crédits renouvelés chaque mois",
      "Même prix, mêmes logiciels",
      "Les recharges restent possibles, et n'expirent pas",
    ],
    limites: [
      "Les crédits du forfait ne se reportent pas d'un mois sur l'autre.",
    ],
    preuves: ["b500cb1"],
  },
  {
    slug: "abonnement-refait",
    date: "2026-10-19",
    type: "amelioration",
    icone: "prix",
    titre: "Votre abonnement, sur une seule page claire",
    resume:
      "Votre forfait, ce qu'il coûte et les crédits qu'il vous reste, en un coup d'œil. Le forfait du dessus et les recharges à portée de clic.",
    description: [
      "La page de l'abonnement s'ouvre sur une carte : votre forfait, le montant réellement prélevé pour toute l'équipe, la date de renouvellement et les crédits IA qu'il vous reste ce mois-ci.",
      "Juste en dessous, le forfait supérieur : ce qu'il ajoute et son prix pour votre équipe, au mois ou à l'année. Les recharges de crédits tiennent en quatre tuiles, et l'historique se déplie quand vous en avez besoin.",
    ],
    points: [
      "Le forfait, le prix et les crédits restants en un coup d'œil",
      "Le forfait supérieur chiffré pour votre équipe",
      "Carte, factures et résiliation toujours à un clic",
    ],
    limites: [
      "Seul le Dirigeant de l'entreprise peut changer de forfait ou passer à l'année.",
      "Le forfait Enterprise ne s'y souscrit pas : il se discute avec nous.",
    ],
    preuves: ["15599f2"],
  },
  {
    slug: "mail-liens-cliquables",
    date: "2026-10-19",
    type: "amelioration",
    logiciel: "mail",
    titre: "NØDE Mail : les liens des messages s'ouvrent",
    resume:
      "Un clic sur un lien d'un e-mail l'ouvre dans un nouvel onglet. Le message reste isolé : aucun script, aucune image espion.",
    description: [
      "Les liens d'un message reçu ou envoyé (un site, une adresse, un document en ligne) ne répondaient pas au clic. Ils s'ouvrent désormais dans un nouvel onglet, sans quitter votre messagerie.",
    ],
    points: [
      "Un clic sur un lien l'ouvre dans un nouvel onglet",
      "Votre messagerie reste ouverte derrière",
      "Le message ne peut toujours rien exécuter",
    ],
    limites: [
      "Un lien s'ouvre toujours dans un nouvel onglet, jamais dans le message lui-même.",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    preuves: ["d1f3250"],
  },
  {
    slug: "crm-carte-liens-fiche",
    date: "2026-10-19",
    type: "amelioration",
    logiciel: "crm",
    titre: "Carte du CRM : un e-mail envoyé depuis une piste la relie",
    resume:
      "Un e-mail envoyé depuis la fiche d'une piste, ou sa réponse, la relie sur la carte, même si l'adresse n'est pas inscrite sur sa fiche.",
    description: [
      "Jusqu'ici, la carte ne reconnaissait une piste que par l'adresse inscrite sur sa fiche. Un message rattaché à la piste suffit désormais : celui que vous lui envoyez depuis sa fiche, comme la réponse qui arrive dans le même fil.",
    ],
    points: [
      "Relié dès l'envoi depuis la fiche de la piste",
      "La réponse dans le même fil compte aussi",
      "Plus besoin de recopier l'adresse sur la fiche",
    ],
    limites: [
      "Un message qui n'est rattaché à aucune piste ne relie que par l'adresse ou le domaine, comme avant.",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["d1f3250"],
  },
  {
    slug: "crm-carte-liens-echanges",
    date: "2026-10-19",
    type: "nouveaute",
    logiciel: "crm",
    titre: "Carte du CRM : vos pistes reliées à vous dès le premier e-mail",
    resume:
      "Une piste qui vous écrit se relie d'un trait à votre entreprise sur la carte : rouge si elle a répondu ce mois-ci, plus épais à chaque échange.",
    description: [
      "La carte part désormais de votre entreprise. Chaque piste avec qui un e-mail a été échangé s'y relie d'un trait, sans rien saisir : par son adresse, ou par le domaine de son entreprise quand c'est un collègue qui écrit.",
      "Le trait est rouge si la piste vous a écrit ces trente derniers jours, gris sinon, et s'épaissit avec les échanges. Au survol, le nombre de messages reçus et envoyés, et la date du dernier.",
    ],
    points: [
      "Relié automatiquement dès le premier e-mail",
      "Rouge pour un retour récent, plus épais à chaque échange",
      "Le détail des échanges quand on touche une piste sur la carte",
    ],
    limites: [
      "Seul le courrier des boîtes que vous lisez dans NØDE Mail compte, sur les douze derniers mois.",
      "Une adresse Gmail, Orange ou d'un autre fournisseur grand public ne relie que la piste qui la porte exactement.",
      "Votre entreprise doit avoir une adresse dans ses paramètres pour servir de point de départ.",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["8cea181"],
  },
  {
    slug: "bouton-retour",
    date: "2026-10-19",
    type: "amelioration",
    icone: "ordinateur",
    titre: "Un bouton « Retour » dans chaque logiciel",
    resume:
      "Revenez à la page d'avant d'un clic, sans repasser par « Tous mes logiciels » : en haut de chaque logiciel, dans la messagerie et les réglages.",
    description: [
      "Une fiche ouverte depuis une liste, un message ouvert depuis le CRM, un réglage ouvert depuis la messagerie : « Retour » vous ramène exactement d'où vous venez.",
      "Ouvert depuis un lien, sans page d'avant, il remonte d'un cran : la fiche vers sa liste, la liste vers l'accueil du logiciel.",
    ],
    points: [
      "En haut de la colonne de chaque logiciel",
      "Dans le bandeau de NØDE Mail et des réglages",
      "Remonte d'un cran quand il n'y a pas de page d'avant",
    ],
    limites: ["Le retour ne se souvient que des pages vues dans l'onglet ouvert."],
    preuves: ["30aa5b8"],
  },
  {
    slug: "mail-dossiers",
    date: "2026-10-18",
    type: "nouveaute",
    logiciel: "mail",
    titre: "NØDE Mail : des dossiers pour ranger vos e-mails",
    resume:
      "Créez vos dossiers — Fournisseurs, Litige Dupont, Comptabilité — et rangez-y vos messages : ils quittent la boîte de réception.",
    description: [
      "Chaque boîte a ses dossiers, communs à tous ceux qui la lisent : sur contact@, l'équipe range au même endroit. Cochez un ou plusieurs messages, puis « Ranger dans un dossier » ; ils quittent la réception et se retrouvent dans le dossier.",
      "Un dossier se renomme ou se supprime depuis son en-tête. Le supprimer remet ses messages dans la boîte de réception : aucun n'est effacé.",
    ],
    points: [
      "Des dossiers par boîte, partagés par ceux qui la lisent",
      "Ranger plusieurs messages d'un coup, ou les retirer du dossier",
      "Renommer ou supprimer sans perdre un message",
    ],
    limites: [
      "Les dossiers n'existent que dans NØDE OS : ils n'apparaissent pas dans Gmail ni dans Outlook.",
      "Un message n'est que dans un seul dossier à la fois.",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    preuves: ["6993f42"],
  },
  {
    slug: "planning-d-equipe",
    date: "2026-10-18",
    type: "nouveaute",
    logiciel: "projets",
    titre: "Le planning d'équipe : qui travaille où, et quand",
    resume:
      "Une ligne par salarié, un créneau par chantier, affaire ou ordre de fabrication, les congés et les heures pointées à côté. Chacun reçoit sa semaine.",
    description: [
      "Le Dirigeant pose les créneaux de son équipe semaine par semaine : un clic dans une case, un horaire type, et le créneau est posé. Il se répète, se glisse vers un autre jour ou un autre salarié, et la semaine précédente se recopie d'un geste.",
      "Chaque créneau peut servir une affaire du CRM, un projet ou un ordre de fabrication. Les congés validés et les heures pointées à la borne s'affichent à côté, et chaque salarié retrouve ses créneaux dans sa semaine et dans son agenda relié.",
    ],
    points: [
      "Horaires types, répétition, glisser-déposer et copie d'une semaine",
      "Alertes : chevauchement, congé, repos de moins de 11 heures, semaine de plus de 48 heures",
      "Heures prévues et heures pointées, salarié par salarié",
    ],
    limites: [
      "Les alertes préviennent, elles n'empêchent rien : c'est le Dirigeant qui décide.",
      "Un créneau tient dans une journée : un poste de nuit qui passe minuit se pose en deux créneaux.",
      "Un salarié sans compte NØDE OS relié à sa fiche ne voit pas son planning.",
    ],
    lien: { href: "/logiciels/projets", libelle: "Projets" },
    preuves: ["4f457c4"],
  },
  {
    slug: "calendrier-semaine-et-import",
    date: "2026-10-18",
    type: "amelioration",
    logiciel: "projets",
    titre: "Calendrier : la semaine heure par heure, et votre agenda importé",
    resume:
      "Une vue Semaine en couleurs, un rendez-vous posé d'un clic, un fichier d'agenda importé, et les relances du CRM et les congés au même endroit.",
    description: [
      "Le Planning de Projets s'ouvre désormais sur la semaine, heure par heure ; l'ancienne chronologie devient le « Gantt des projets ». Chaque logiciel a sa couleur : rendez-vous, tâches, relances du CRM, congés. Un clic sur un créneau vide pose un rendez-vous.",
      "Un fichier d'agenda exporté de Google Agenda, d'Outlook ou du Calendrier d'Apple s'importe en un geste : vous voyez ses rendez-vous avant de les ajouter, et l'importer deux fois ne crée pas de doublon.",
    ],
    points: [
      "Vue Semaine, du lundi au vendredi ou sur sept jours",
      "Import d'un fichier .ics, à l'heure de Paris",
      "Relances, congés et tâches dans la même grille, chacun avec son lien",
    ],
    limites: [
      "Les événements répétés d'un fichier importé ne sont pas repris : l'écran les compte et le dit.",
      "Un rendez-vous de plus de deux semaines n'est pas importé.",
    ],
    lien: { href: "/logiciels/projets", libelle: "Projets" },
    preuves: ["ea76d82"],
  },
  {
    slug: "borne-termine-et-declare",
    date: "2026-10-18",
    type: "amelioration",
    logiciel: "pointage",
    titre: "La borne termine la fiche de travail et entre les pièces en stock",
    resume:
      "Quand l'opérateur pointe la dernière pièce bonne d'une fiche, la fiche se termine seule et les pièces finies entrent en stock, sans clic au bureau.",
    description: [
      "L'opérateur tape le numéro de sa fiche, puis ses pièces bonnes à la fin. Si ce sont les dernières, la fiche de travail se termine, et ce que l'ordre de fabrication permet entre aussitôt en stock : un lot fini, ou tout l'ordre.",
      "Rien n'est deviné : une pièce manquante, une perte à compter, un ordre en pause ou un contrôle exigé laissent la fiche au responsable, comme avant.",
    ],
    points: [
      "La dernière pièce pointée termine la fiche",
      "Les pièces finies entrent en stock, lot par lot",
      "La borne affiche ce qu'elle a terminé et déclaré",
    ],
    limites: [
      "Une fiche où manque une pièce n'est jamais terminée par la borne : c'est le responsable qui décide si elle est perdue.",
      "Un ordre sans opérations se déclare toujours depuis l'écran de l'ordre.",
    ],
    lien: { href: "/logiciels/pointage", libelle: "Pointage & atelier" },
    preuves: ["d5f7844"],
  },
  {
    slug: "atelier-lots-pause-et-jours-feries",
    date: "2026-10-18",
    type: "nouveaute",
    logiciel: "erp",
    titre: "Atelier : déclarer par lots, mettre un ordre en pause",
    resume:
      "Chaque lot terminé entre en stock sans attendre la fin de l'ordre ; un ordre se met en pause et se reprend ; le planning saute les jours fériés.",
    description: [
      "Une opération peut se faire par lots : l'ordre de fabrication crée une fiche de travail par lot, et chaque lot fini sur toutes ses opérations se déclare aussitôt. Les pièces partent en stock, prêtes à livrer, pendant que les lots suivants avancent.",
      "Un ordre se met en pause d'un bouton — la borne refuse alors tout pointage, avec un message clair — puis se reprend. Le planning de l'atelier ne place plus rien un jour férié, et les rebuts saisis à la borne s'affichent sur la fiche de travail.",
    ],
    points: [
      "Une fiche de travail par lot, déclarée dès qu'elle est finie",
      "Pause et reprise d'un ordre de fabrication",
      "Jours fériés français exclus du planning",
    ],
    limites: [
      "Un lot qui porte déjà une perte attend la fin de l'ordre pour être déclaré.",
      "Les jours fériés sont ceux de la métropole : l'Alsace-Moselle et l'outre-mer ne sont pas encore pris en compte.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["020454e"],
  },
  {
    slug: "erp-commandes-achats-et-unites",
    date: "2026-10-18",
    type: "amelioration",
    logiciel: "erp",
    titre: "ERP : de la commande au paiement, sans accroc",
    resume:
      "Une pièce fabriquée se commande depuis le devis ; les achats proposés partent au bon prix, TVA comprise ; unités et entrepôts se lisent en français.",
    description: [
      "Nous avons joué toute la chaîne d'un atelier, du devis au paiement, et corrigé ce qui bloquait. Un devis pour une pièce que vous fabriquez devient une commande d'un clic : la pièce part du stock des produits finis.",
      "Les commandes fournisseur préparées par le calcul des besoins reprennent le dernier prix payé et la TVA déductible, regroupées par fournisseur habituel. Unités, familles et entrepôts s'affichent et se cherchent en français : « mètre » trouve le mètre.",
    ],
    points: [
      "Commande d'une pièce fabriquée, et sa livraison, depuis le devis",
      "Achats proposés au prix connu, TVA comprise, par fournisseur habituel",
      "Temps de gamme par lot : prix et planning d'accord avec l'ordre",
    ],
    limites: [
      "Le prix proposé se relit : c'est le dernier payé, ou à défaut le coût de la fiche article.",
      "Les noms que vous avez créés vous-même ne sont pas traduits : ils restent tels que vous les avez écrits.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["d4cd305"],
  },
  {
    slug: "erp-carrosserie-automobile-et-industrielle",
    date: "2026-10-17",
    type: "nouveaute",
    logiciel: "erp",
    titre: "ERP : la carrosserie, automobile et industrielle",
    resume:
      "Dossiers véhicules : chiffrage par chocs, assurance et expert, photos, documents à signer ; et pour le carrossier industriel, la fabrication sur châssis.",
    description: [
      "Deux métiers s'ajoutent au choix du métier. Le carrossier automobile ouvre un dossier par véhicule : plaque, chiffrage par chocs (pièces, tôlerie, peinture, ingrédients), assureur, expert et franchise, photos prises au téléphone, puis un devis et une facture ordinaires.",
      "Le carrossier industriel suit aussi ses fabrications sur châssis : arrivée du châssis, commande et ordre de fabrication, contrôle avant livraison en huit points, pesée et charge utile, homologation. Les poids lourds et les machines agricoles se réparent avec leur compteur d'heures.",
    ],
    points: [
      "Un dossier par véhicule, de l'arrivée à la facture, étape par étape",
      "La part de l'assureur et celle du client, cession de créance comprise",
      "Ordre de réparation, PV de pesée, déclaration CE et PV de livraison en PDF",
    ],
    limites: [
      "Les temps ne viennent pas des barèmes des constructeurs : vous les saisissez.",
      "Rien n'est échangé avec les assureurs ni avec l'administration : les documents se remettent ou s'envoient par vos soins.",
      "Les documents à signer sont des modèles types : faites-les relire avant le premier usage.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["aa23bf5", "a65cb62", "041378e"],
  },
  {
    slug: "assistants-corriger-avant-d-accepter",
    date: "2026-10-17",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Corrigez une proposition de l'assistant avant de l'accepter",
    resume:
      "Une carte d'envois attend votre accord ? Écrivez « ajoute le lien de notre site à chaque e-mail » : l'assistant refait les envois et vous les repropose.",
    description: [
      "Quand l'assistant prépare des envois, vous n'êtes plus obligé d'accepter ou de tout refuser. Écrivez-lui ce qu'il faut changer : il refait les messages et vous montre une nouvelle carte. L'ancienne ne peut plus être acceptée.",
      "Chaque message proposé se lit en entier avant l'accord, et son objet comme son texte se modifient à la main.",
    ],
    points: [
      "Un message écrit pendant la carte la remplace par une nouvelle",
      "« Tout lire » montre chaque message en entier ; « Modifier le message » change l'objet ou le texte",
      "Rien ne part sans votre accord",
    ],
    limites: [
      "Le destinataire et l'adresse d'envoi ne se modifient pas à la main : demandez-le à l'assistant, qui refait l'envoi.",
    ],
    preuves: ["8f1b418"],
  },
  {
    slug: "atelier-3d-amenager-et-simuler",
    date: "2026-10-17",
    type: "amelioration",
    logiciel: "erp",
    titre: "Atelier en 3D : dessinez votre atelier, puis rejouez dix jours de production",
    resume:
      "La pièce, les murs, le nom et les caractéristiques de chaque machine, leurs liens. Puis les dix jours de production à venir se rejouent, pannes comprises.",
    description: [
      "Dessinez votre atelier : la taille de la pièce, les murs, les cloisons, et pour chaque machine son nom, sa marque, ce qu'elle sait faire et ce qui la relie aux autres (convoyeur, chariot, temps de transport).",
      "Lancez la simulation : vos ordres de fabrication passent de machine en machine selon leurs gammes, aux horaires de vos machines, avec l'entretien prévu et des pannes au rythme relevé dans leur carnet. Essayez une heure de plus ou une machine de plus, et voyez les retards changer.",
    ],
    points: [
      "Pièce, murs, cloisons et zones à vos dimensions ; machines nommées et décrites",
      "Liens entre machines, dont le temps de transport compte dans la simulation",
      "Dix jours rejoués, et des essais « Et si » comparés au déroulé de référence",
    ],
    limites: [
      "La simulation ne tient compte ni des opérateurs, ni des ruptures de matière, ni des rebuts.",
      "Sans panne relevée dans le carnet d'une machine, la simulation ne lui en invente pas.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["7fe84fb"],
  },
  {
    slug: "atelier-capacite-maintenance-3d",
    date: "2026-10-17",
    type: "nouveaute",
    logiciel: "erp",
    titre: "Atelier : des dates qui tiennent, la maintenance des machines, et l'atelier en 3D",
    resume:
      "Le planning sait qu'une machine ne fait qu'une série à la fois et dit pourquoi un ordre est en retard. Et l'entretien des machines, et l'atelier en 3D.",
    description: [
      "Deux ordres sur le même tour, le même lundi : l'un attend l'autre. Le planning le calcule désormais, machine par machine. Chaque retard dit sa cause, et l'écran propose quoi décaler. Avant d'enregistrer un déplacement, vous voyez son effet sur tout l'atelier.",
      "Chaque machine a son carnet d'entretien et ses pannes. Une machine en panne sort du planning. L'atelier en 3D montre les machines à leur place, et rejoue les dix prochains jours de production.",
    ],
    points: [
      "Retards expliqués, et une proposition qui ne retarde aucun autre ordre",
      "Entretiens, pannes, disponibilité et temps moyen de réparation de chaque machine",
      "Séries regroupées, prix par quantité, et temps réel comparé à la gamme",
    ],
    limites: [
      "Le planning compte des heures par jour, sans horaires précis, et ne devine ni les pannes ni la date d'une réparation.",
      "La 3D dessine des volumes simples par type de machine, pas vos machines exactes.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["5c21da3"],
  },
  {
    slug: "pages-des-logiciels",
    date: "2026-10-17",
    type: "amelioration",
    icone: "guide",
    titre: "Une page détaillée pour chaque logiciel",
    resume:
      "Chaque logiciel a sa page refaite : ce qu'il règle, ce qu'il fait en tuiles, ses écrans, une journée type, et les questions qu'on nous pose.",
    description: [
      "Avant d'essayer un logiciel, on veut savoir ce qu'il fait vraiment. Chaque page le montre désormais en détail : les agacements qu'il règle, ses fonctions une par une, ses écrans avec des données d'exemple, et une journée type.",
      "Chaque page dit aussi ce qui le relie aux autres logiciels, et ce qu'il ne fait pas.",
    ],
    points: [
      "Les fonctions en tuiles, et les principales avec leur écran",
      "Une journée type, et ce qui passe d'un logiciel à l'autre",
      "Les questions fréquentes, et ce que le logiciel ne fait pas",
    ],
    limites: ["Les écrans montrés portent des données d'exemple : ce ne sont pas des captures d'un espace client."],
    lien: { href: "/logiciels", libelle: "Les logiciels" },
    preuves: ["e594506"],
  },
  {
    slug: "gpao-atelier",
    date: "2026-10-16",
    type: "nouveaute",
    logiciel: "erp",
    titre: "GPAO : planning de l'atelier, calcul des besoins et traçabilité",
    resume:
      "Le planning des ordres de fabrication, la charge des postes, ce qu'il faut fabriquer et acheter pour vos commandes, et le suivi des lots.",
    description: [
      "Pour les ateliers : le planning de vos ordres de fabrication sur six semaines, la charge de chaque poste, et les ordres qui ne tiendront pas leur date.",
      "Le calcul des besoins part de vos commandes clients et dit ce qu'il faut fabriquer et acheter, et pour quand. La borne de pointage écrit le temps sur la fiche de travail : le coût réel de l'ordre suit.",
    ],
    points: [
      "Planning, charge des postes et retards",
      "Ce qu'il faut fabriquer et acheter, avec les commandes fournisseur en brouillon",
      "Coûts prévu et réel, contrôle qualité, lots et numéros de série, sous-traitance",
    ],
    limites: ["Ces écrans s'affichent quand les ordres de fabrication sont au menu de l'ERP (métiers industriels)."],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["bb5b207", "1ed95db", "2ee197e"],
  },
  {
    slug: "erp-documents-joindre-et-creer",
    date: "2026-10-16",
    type: "nouveaute",
    logiciel: "erp",
    titre: "Joindre et créer des documents sur chaque fiche de l'ERP",
    resume:
      "Plans, photos, fichiers du fournisseur joints à la fiche ; fiche suiveuse, PV de contrôle ou attestation de conformité créés en PDF depuis un modèle.",
    description: [
      "Chaque fiche de l'ERP — commande, ordre de fabrication, article, lot… — a désormais ses documents. Un fichier se joint d'un clic ou en le glissant, avec sa catégorie : plan, programme, PV, photo.",
      "Cinq modèles se remplissent depuis la fiche : fiche suiveuse avec le numéro à taper à la borne, PV de contrôle avec les cotes et leur tolérance, attestation de conformité pour le client, étiquette de lot, document libre. Vous relisez, puis le PDF est rangé avec la fiche.",
    ],
    points: [
      "Joindre un fichier d'un clic ou en le glissant, avec sa catégorie",
      "Cinq modèles préremplis depuis la fiche, rangés en PDF",
      "Le PV de contrôle dit lui-même si une cote est hors tolérance",
    ],
    limites: [
      "Un fichier de plus de 10 Mo n'est pas accepté.",
      "Les documents créés ne se signent pas électroniquement : la signature se fait sur papier.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["2ee197e"],
  },
  {
    slug: "erp-metiers-industriels",
    date: "2026-10-16",
    type: "amelioration",
    logiciel: "erp",
    titre: "ERP : cinq métiers de l'industrie, et le temps de réglage",
    resume:
      "Usinage, chaudronnerie, assemblage, plasturgie, agroalimentaire : l'ERP prend les mots, les réglages et les documents de votre métier.",
    description: [
      "Un usineur, un chaudronnier qui travaille à l'affaire et une conserverie n'ont ni les mêmes mots ni le même suivi. Cinq métiers de l'industrie s'ajoutent au choix du métier : chacun montre l'atelier avec ses mots (« Recettes » en agroalimentaire), ses réglages et ses documents.",
      "Dans une gamme, le temps de réglage se compte une fois par ordre, pas par pièce : une série de 5 et une série de 500 n'ont plus le même coût unitaire. Une opération confiée à un sous-traitant prend son délai au planning sans charger vos machines, et sa commande se prépare depuis la fiche de travail.",
    ],
    points: [
      "Cinq métiers industriels, proposés d'après votre code d'activité",
      "Le temps de réglage compté une fois par ordre de fabrication",
      "La sous-traitance au planning, et sa commande en brouillon",
    ],
    limites: [
      "Un métier ne ferme rien : le Dirigeant coche ou décoche lui-même chaque écran.",
      "Le planning montre une surcharge, il ne la résout pas seul : c'est vous qui déplacez un ordre.",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["1f7f673", "2ee197e"],
  },
  {
    slug: "relances-par-projet-et-couleurs",
    date: "2026-10-16",
    type: "amelioration",
    logiciel: "crm",
    titre: "Relances : triées par projet, et une couleur par importance",
    resume:
      "Les relances se rangent par affaire ou par piste, et un point rouge, orange ou bleu dit lesquelles passent en premier.",
    description: [
      "Quand on suit plusieurs affaires à la fois, les relances se mélangeaient. Elles se rangent maintenant par projet — l'affaire ou la piste qui les porte — et se filtrent d'un clic.",
      "Chaque relance porte un point de couleur selon son importance : rouge, orange ou bleu. Le même point se retrouve sur le tableau et sur la fiche.",
    ],
    points: [
      "Une colonne et un filtre « Projet »",
      "Un point rouge, orange ou bleu selon l'importance",
    ],
    limites: ["Le projet est l'affaire ou la piste qui porte la relance, pas un projet du planning."],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["ecb077a"],
  },
  {
    slug: "marches-publics-assistant-et-etapes",
    date: "2026-10-16",
    type: "nouveaute",
    logiciel: "crm",
    titre: "Marchés publics : l'assistant les cherche, et la réponse se suit pas à pas",
    resume:
      "Demandez « des marchés de menuiserie en Normandie » : l'assistant du CRM cherche au BOAMP et lit l'avis. Puis la réponse se suit, étape par étape.",
    description: [
      "Répondre à un marché public fait peur quand on ne l'a jamais fait. L'assistant du CRM sait désormais chercher les marchés ouverts au BOAMP d'après votre métier et votre région, et lire un avis en entier pour vous le résumer.",
      "Une fois le marché suivi, la réponse se découpe en huit étapes. Seule celle en cours est ouverte : pourquoi elle compte, deux ou trois gestes, et ce que l'avis dit pour ce marché-là.",
    ],
    points: [
      "L'assistant cherche les marchés par métier et par région, et lit un avis en entier, lots compris",
      "Les étapes de la réponse se suivent une à une : seule l'étape en cours est ouverte, avec ses gestes",
      "« C'est fait » coche l'étape et ouvre la suivante",
    ],
    limites: ["L'assistant lit les marchés et vous guide : il ne dépose aucune réponse à votre place."],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["540b6a4", "849d9b5"],
  },
  {
    slug: "guide-facture-electronique",
    date: "2026-10-16",
    type: "actualite",
    icone: "guide",
    titre: "Premier guide : la facture électronique, qui, quand, quoi faire",
    resume:
      "Deux dates, deux obligations. Un guide pour savoir ce qui vous concerne déjà, et ce qu'il faut préparer pour la suite.",
    description: [
      "Premier d'une série de guides qui répondent, avec des dates et des faits, aux questions qu'on se pose avant d'acheter un logiciel de gestion.",
      "Celui-ci explique la réforme : ce qui est déjà obligatoire, ce qui arrive en 2027, et ce qu'une petite entreprise doit préparer.",
    ],
    points: [
      "Recevoir des factures électroniques est obligatoire depuis le 1er septembre 2026",
      "Les TPE et PME émettent à partir du 1er septembre 2027",
      "Le guide dit aussi ce que NØDE OS ne couvre pas",
    ],
    lien: { href: "/guides/facture-electronique-2026-2027", libelle: "Lire le guide" },
    preuves: ["5f57951"],
  },
  {
    slug: "crm-echanges-sur-la-fiche",
    date: "2026-10-15",
    type: "amelioration",
    logiciel: "crm",
    titre: "CRM : les e-mails échangés apparaissent sur la fiche",
    resume:
      "Sur une piste, une affaire ou un contact, les messages échangés avec son adresse se retrouvent sur la fiche, sans rien rattacher à la main.",
    description: [
      "Jusqu'ici, un e-mail n'apparaissait sur une fiche que s'il y avait été rattaché à la main, ce qui n'arrivait presque jamais. La fiche retrouve maintenant d'elle-même les messages échangés avec l'adresse de la piste, de l'affaire ou du contact.",
    ],
    points: [
      "Les messages sont retrouvés par l'adresse e-mail de la fiche",
      "Chacun ne voit que les messages des boîtes auxquelles il a accès",
      "Les messages déjà rattachés à la fiche restent visibles",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["3e4136b"],
  },
  {
    slug: "mail-actualiser-et-nouveaux-messages",
    date: "2026-10-15",
    type: "amelioration",
    logiciel: "mail",
    titre: "NØDE Mail : le courrier relevé d'un clic, et les nouveaux messages signalés",
    resume:
      "Un bouton « Actualiser » relève vos boîtes tout de suite. Une pastille, un avis et, si vous le voulez, une notification signalent les nouveaux messages.",
    description: [
      "Le courrier était relevé toutes les dix minutes : on attendait parfois un message qui était déjà arrivé. Le bouton « Actualiser » le relève à la demande, et la relève se fait aussi à l'ouverture de l'écran.",
      "Une pastille et un avis disent combien de messages sont arrivés depuis votre dernier passage ; chaque personne a les siens.",
    ],
    points: [
      "« Actualiser » relève vos boîtes sans attendre la relève suivante",
      "Une pastille sur la tuile et sur chaque boîte compte les messages arrivés depuis votre dernier passage",
      "Une notification du système, si vous l'activez — aussi dans l'application Mac et Windows",
    ],
    limites: ["La pastille compte les messages arrivés depuis votre dernier passage, pas les messages non lus."],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    extrait: "messagerie",
    preuves: ["27e4336", "aafd0d1"],
  },
  {
    slug: "assistants-demande-en-plusieurs-etapes",
    date: "2026-10-15",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Les assistants mènent une demande en plusieurs étapes jusqu'au bout",
    resume:
      "« Prépare un e-mail pour ces pistes, puis mets-les en orange sur la carte » : après votre accord pour l'envoi, l'assistant fait l'étape suivante.",
    description: [
      "Une demande comme « écris-leur, puis classe-les » demande deux choses. L'assistant prépare le message, attend votre accord pour l'envoyer, puis fait la seconde étape sans qu'il faille la redemander.",
    ],
    points: [
      "Rien ne part sans votre accord",
      "L'étape qui suit l'envoi est faite, puis redite une fois",
    ],
    preuves: ["c9ec881", "da68258"],
  },
  {
    slug: "assistants-entreprises-autour-d-un-lieu",
    date: "2026-10-14",
    type: "nouveaute",
    logiciel: "crm",
    titre: "Les entreprises autour d'un lieu, d'après le registre de l'État",
    resume:
      "« Les entreprises du bâtiment à 10 km de Bayeux » : l'assistant interroge le registre officiel et écarte celles qui sont déjà dans votre CRM.",
    description: [
      "Pour prospecter près de chez soi : l'assistant interroge le registre officiel des entreprises autour d'une ville, filtre par métier et par distance, et ne vous montre que celles qui ne sont pas déjà dans votre CRM.",
    ],
    points: [
      "Une recherche par métier, par lieu et par distance",
      "Les entreprises déjà dans votre CRM sont écartées",
      "Vos propres pistes se cherchent aussi autour d'un lieu, comme sur la carte",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["2c7683e", "ce520a7"],
  },
  {
    slug: "tva-par-defaut-selon-le-regime",
    date: "2026-10-14",
    type: "amelioration",
    logiciel: "erp",
    titre: "Devis et factures : la TVA par défaut suit votre régime",
    resume:
      "Changez le régime de TVA dans les paramètres : le taux proposé d'office suit. En franchise, vos devis partent exonérés ; au régime réel, à 20 %.",
    description: [
      "Une entreprise en franchise de TVA voyait « TVA 20 % » proposée d'office sur chaque devis. Le taux par défaut suit maintenant le régime choisi dans les paramètres de l'entreprise.",
    ],
    points: [
      "Le régime se choisit dans les paramètres de l'entreprise",
      "Un devis créé ensuite part avec la bonne TVA",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    extrait: "lignes",
    preuves: ["e78fa3a"],
  },
  {
    slug: "assistants-reformulent-et-controlent",
    date: "2026-10-14",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Les assistants redisent ce qu'ils ont compris, et chaque action a son bouton",
    resume:
      "Avant d'agir, l'assistant reformule votre demande ; chaque action proposée a son bouton, et une écriture est contrôlée avant d'être faite.",
    description: [
      "Tiré des vraies conversations de nos utilisateurs : l'assistant redit d'abord ce qu'il a compris, propose chaque action avec son propre bouton, et vérifie une écriture avant de la faire.",
      "Il n'invente plus d'adresse ni de lien : ce qui n'a été lu nulle part ne finit pas dans un message.",
    ],
    points: [
      "Une liste vide dit pourquoi elle est vide",
      "Ni adresse d'annuaire ni lien inventés dans un message",
    ],
    preuves: ["a350009", "ee6cb5b", "5f4d639", "5b4536d"],
  },
  {
    slug: "mail-assistant-adresses-manquantes",
    date: "2026-10-14",
    type: "nouveaute",
    logiciel: "mail",
    titre: "L'assistant de NØDE Mail cherche les adresses manquantes",
    resume:
      "« Trouve les adresses e-mail de mes pistes de Bayeux » : l'assistant de la messagerie cherche sur le web, entreprise par entreprise.",
    description: [
      "Des pistes sans adresse e-mail ? L'assistant de la messagerie les cherche sur le web, quelques entreprises à la fois, et prépare un brouillon que vous relisez avant tout envoi.",
    ],
    points: [
      "Cinq recherches par tour, puis la suite proposée",
      "Son brouillon s'ouvre dans la messagerie, et l'envoi reste votre décision",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    preuves: ["c130d6b", "2a09dbe"],
  },
  {
    slug: "recherche-web-moteur-libre",
    date: "2026-10-14",
    type: "amelioration",
    icone: "recherche",
    titre: "Recherche web : un moteur libre, installé chez NØDE OS",
    resume:
      "Les recherches des assistants passent par un moteur libre hébergé sur nos serveurs, qui interroge Google, Bing, DuckDuckGo et Yahoo.",
    description: [
      "Quand un assistant cherche sur le web, la recherche passe désormais par un moteur libre, installé sur nos serveurs. Il interroge les grands moteurs à sa place et renvoie les résultats sans doublon.",
    ],
    points: [
      "Les moteurs reçoivent la recherche de notre serveur, pas de votre poste",
      "Si ce moteur ne répond pas, DuckDuckGo et Yahoo prennent le relais",
    ],
    limites: ["Les mots cherchés partent bien vers ces moteurs : la politique de confidentialité le dit."],
    lien: { href: "/sous-traitants", libelle: "Les sous-traitants" },
    preuves: ["d104783"],
  },
  {
    slug: "erp-finitions-stock-paiements",
    date: "2026-10-14",
    type: "amelioration",
    logiciel: "erp",
    titre: "ERP : mouvements de stock en français, et paiements à jour",
    resume:
      "Les types de mouvements de stock se lisent en français, le panneau des paiements suit le document, et un formulaire ouvert depuis une fiche le dit.",
    description: [
      "Des finitions relevées en se servant du logiciel : les mots de l'écran de stock, le suivi des paiements d'une facture, et les formulaires ouverts depuis une autre fiche.",
    ],
    points: [
      "Un formulaire ouvert depuis une fiche reprend ce qu'il faut de cette fiche",
    ],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["9540e19"],
  },
  {
    slug: "atelier-chiffrer-et-fabriquer",
    date: "2026-10-13",
    type: "nouveaute",
    logiciel: "erp",
    titre: "Atelier : chiffrer une pièce, puis lancer et suivre sa fabrication",
    resume:
      "Pour les ateliers d'usinage : postes de travail, gammes et coût de revient d'une pièce, puis ordres de fabrication et fiches de travail.",
    description: [
      "Pour les ateliers d'usinage : décrivez vos postes de travail et les opérations d'une pièce, et l'ERP calcule son coût de revient.",
      "Puis lancez un ordre de fabrication : il se suit fiche de travail par fiche de travail, jusqu'à la quantité produite.",
    ],
    points: [
      "Postes, opérations et gammes : le coût de revient d'une pièce se calcule",
      "Un ordre de fabrication se lance, puis se suit fiche de travail par fiche de travail",
      "La quantité produite se déclare sur l'ordre",
    ],
    limites: ["Ces écrans s'affichent pour le métier « Atelier » choisi dans l'ERP."],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["448c254", "05ad804"],
  },
  {
    slug: "roles-responsable",
    date: "2026-10-13",
    type: "amelioration",
    icone: "cle",
    titre: "Rôles : un membre promu « Responsable » garde tous ses droits",
    resume:
      "Nommé « Responsable » depuis l'écran de l'équipe, un membre pouvait perdre des droits qu'il avait la veille. Le calcul des rôles est désormais le même partout.",
    description: [
      "Les rôles d'une personne se calculaient de quatre façons, selon l'écran. Un seul calcul les remplace : promouvoir quelqu'un ne lui retire plus jamais un droit.",
    ],
    points: [
      "Un rôle « Atelier & stock » permet de lancer une fabrication sans être Dirigeant",
    ],
    preuves: ["6acc39a"],
  },
  {
    slug: "erp-selon-votre-metier",
    date: "2026-10-12",
    type: "nouveaute",
    logiciel: "erp",
    titre: "L'ERP se compose d'après votre métier",
    resume:
      "Atelier, bâtiment, négoce, conseil, assurance : choisissez votre métier, et le menu, le tableau de bord et les mots de l'ERP suivent.",
    description: [
      "Un cabinet de conseil n'a pas besoin d'ordres de fabrication, un atelier n'a pas le tableau de bord d'un courtier. Le Dirigeant choisit le métier de l'entreprise, et l'ERP montre les écrans, les chiffres et les mots qui vont avec.",
      "Le métier est proposé d'après le code d'activité lu au registre ; rien n'est appliqué sans vous.",
    ],
    points: [
      "Un cabinet de conseil voit des « Prestations », un atelier ses ordres de fabrication",
      "Le tableau de bord montre les quatre chiffres de votre métier",
      "Un métier est proposé d'après votre code d'activité, jamais appliqué sans vous",
    ],
    limites: ["Un métier ne ferme rien : le Dirigeant coche ou décoche lui-même chaque écran."],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    extrait: "tableau",
    preuves: ["40020a7"],
  },
  {
    slug: "marches-publics-boamp",
    date: "2026-10-12",
    type: "nouveaute",
    logiciel: "crm",
    titre: "Marchés publics : les annonces du BOAMP dans le CRM, et leur veille",
    resume:
      "Les appels d'offres publiés au BOAMP, triés d'après votre métier. Suivez un marché : il devient une affaire, avec les étapes de la réponse.",
    description: [
      "Le CRM lit les appels d'offres publiés au BOAMP et les trie d'après votre métier. Suivre un marché le transforme en affaire, avec les étapes de la réponse déjà posées.",
      "Le dossier d'un marché montre l'acheteur, ses marchés passés et les entreprises le plus souvent retenues dans votre métier. La veille signale les nouveaux marchés et les rectificatifs.",
    ],
    points: [
      "Les annonces sont triées d'après votre métier ; suivre ou écarter, d'un geste",
      "Pour chaque marché : l'acheteur, ses marchés passés, et qui gagne le plus souvent dans votre métier",
      "Une pastille dans le menu signale les nouveaux marchés, et l'affaire suit les rectificatifs",
    ],
    limites: ["La veille se lit dans le logiciel : elle n'envoie pas d'e-mail."],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["3b57a1e", "ea62c94", "22719f1", "d50acd0", "2c01dff", "9a4377a"],
  },
  {
    slug: "completer-depuis-le-registre",
    date: "2026-10-12",
    type: "nouveaute",
    logiciel: "crm",
    titre: "« Compléter » une fiche depuis le registre de l'État",
    resume:
      "Sur une piste ou une entreprise, un bouton lit le registre officiel : activité, effectif, dirigeants, adresse du siège. Gratuit, sans IA.",
    description: [
      "Plus besoin de recopier une fiche entreprise : « Compléter » cherche l'entreprise au registre de l'État et propose son activité, son effectif, son chiffre d'affaires, ses dirigeants et l'adresse du siège.",
      "Seuls les champs vides se remplissent, et l'écran dit avant le clic ce qui sera écrit.",
    ],
    points: [
      "L'écran dit avant le clic ce qui sera écrit, et après ce qui l'a été",
      "Seuls les champs vides sont remplis : rien de ce que vous avez saisi n'est écrasé",
      "Le secteur, le nom du contact et celui de l'entreprise restent les vôtres",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["fe18e66", "194cdc9"],
  },
  {
    slug: "carte-du-crm",
    date: "2026-10-12",
    type: "nouveaute",
    logiciel: "crm",
    titre: "CRM : une couleur et une adresse par piste, et la carte",
    resume:
      "Donnez une couleur à vos pistes, notez leur adresse, et retrouvez-les sur la carte, sur le plan de l'IGN.",
    description: [
      "Chaque piste peut avoir une couleur et une adresse. La carte les montre toutes sur le plan de l'IGN, dessiné par votre navigateur : zoom continu et texte net à toute échelle.",
    ],
    points: [
      "Couleur et adresse sont facultatives",
      "Zoom continu, plein écran, texte net à toute échelle",
      "L'IGN ne reçoit pas l'adresse de votre espace",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["8ac57cd", "8d6e309", "f7a3edd"],
  },
  {
    slug: "visites-guidees",
    date: "2026-10-12",
    type: "nouveaute",
    icone: "visite",
    titre: "Une visite guidée pour chaque logiciel",
    resume:
      "À la première ouverture, une courte visite montre l'essentiel de chaque logiciel. Proposée une fois à chacun, elle se refait quand on veut.",
    description: [
      "À la première ouverture de chaque logiciel, une courte visite montre l'essentiel et propose un vrai premier geste. Elle se refait quand on veut, depuis le logiciel.",
    ],
    points: [
      "Le tour de l'accueil, puis un vrai geste par logiciel",
      "Les visites de l'assistant montrent un exemple avec un tableur, sans dépenser de crédit",
    ],
    preuves: ["b195637", "3a6bdbb", "139ae1a"],
  },
  {
    slug: "listes-entieres-par-pages",
    date: "2026-10-12",
    type: "amelioration",
    icone: "liste",
    titre: "Listes : tout se lit, par pages, et la recherche porte sur tout",
    resume:
      "Les listes du CRM, de l'ERP, des RH et des projets lisent toutes vos fiches, s'affichent par pages de cent, et la recherche porte sur la liste entière.",
    description: [
      "« J'en ai 458 et j'en vois 100 » : les listes s'arrêtaient à cent fiches. Elles lisent désormais tout, s'affichent par pages de cent, et la recherche et le tri portent sur la liste entière.",
    ],
    points: [
      "« 101-200 sur 458 » en pied de liste, au bureau comme au téléphone",
      "Cocher une page entière propose d'étendre la sélection aux autres",
    ],
    limites: ["Au-delà de 5 000 fiches, la liste s'arrête et le dit à l'écran."],
    preuves: ["6f977c1"],
  },
  {
    slug: "commercial-d-une-piste",
    date: "2026-10-12",
    type: "amelioration",
    logiciel: "crm",
    titre: "CRM : qui crée une piste en devient le commercial",
    resume:
      "Un commercial ne voit que ses pistes : celle qu'il crée lui est désormais attribuée d'office, et l'écran de l'équipe dit ce que chaque rôle laisse voir.",
    description: [
      "Un commercial ne voit que les pistes dont il est le commercial : celles qu'il créait lui devenaient invisibles. Il en devient maintenant le commercial à la création, et l'écran de l'équipe dit ce que chaque rôle laisse voir.",
    ],
    points: [
      "Un commercial choisi n'est jamais remplacé",
      "Une piste créée par le Dirigeant reste « à répartir »",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["2b3b411"],
  },
  {
    slug: "reprise-des-donnees-plus-rapide",
    date: "2026-10-12",
    type: "amelioration",
    icone: "import",
    titre: "Reprise des données : plus rapide, et les salariés compris",
    resume:
      "Le paramétrage assisté lit un tableur par colonnes, en quelques secondes ; il crée aussi les salariés, et l'écran dit ce qui reste à faire.",
    description: [
      "Le paramétrage assisté reprend vos données depuis un tableur, un PDF ou un export SQL. Il lit désormais un tableur colonne par colonne, ce qui le rend bien plus rapide, et crée aussi vos salariés.",
    ],
    points: [
      "Un tableur se lit par colonnes, et non plus ligne à ligne",
      "Les salariés se créent comme les clients et les articles",
      "Rien n'est importé sans votre validation",
    ],
    preuves: ["d4bf068", "5ff1301"],
  },
  {
    slug: "marches-publics-e-mails-en-brouillon",
    date: "2026-10-12",
    type: "nouveaute",
    logiciel: "crm",
    titre: "Marchés publics : les e-mails de la réponse, rédigés en brouillon",
    resume:
      "Question à l'acheteur, demande de prix, relance… : l'assistant rédige six sortes de messages. Vous relisez, vous envoyez.",
    description: [
      "Dans le dossier d'un marché, l'assistant rédige les messages de la réponse : question à l'acheteur, demande de visite, demande de prix, relance… Il les ouvre en brouillon dans votre messagerie : vous relisez, vous envoyez.",
    ],
    points: [
      "Un brouillon, jamais un envoi",
      "Il s'ouvre dans votre messagerie, et rien n'est gardé",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["9de0395"],
  },
  {
    slug: "recherche-par-activite",
    date: "2026-10-12",
    type: "nouveaute",
    logiciel: "crm",
    titre: "« Qui fait de l'usinage ? » : chercher les entreprises par métier",
    resume:
      "Les assistants cherchent un métier dans le secteur, le nom et les notes de vos fiches, en une seule fois.",
    description: [
      "Le métier d'une entreprise est souvent écrit dans les notes d'une fiche importée, pas dans un champ. Les assistants cherchent maintenant un métier à la fois dans le secteur, le nom et les notes, en une seule recherche.",
    ],
    points: [
      "Plusieurs façons de dire un métier : « couvreur », « toiture »…",
      "La colonne « Secteur » s'affiche dans la liste des pistes",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["e087d07", "5f51776", "4c265b5"],
  },
  {
    slug: "raccorder-une-boite",
    date: "2026-10-12",
    type: "amelioration",
    logiciel: "mail",
    titre: "Raccorder une boîte : la raison d'un refus est dite",
    resume:
      "Quand une boîte refuse la connexion, l'écran dit pourquoi. Et Hostinger fait partie des hébergeurs proposés.",
    description: [
      "Quand une boîte refusait la connexion, l'écran affichait un simple code d'erreur. Il dit maintenant la raison, et distingue un mot de passe refusé d'un serveur qui ne répond pas.",
    ],
    points: [
      "Mot de passe refusé ou serveur injoignable : ce n'est pas le même message",
    ],
    preuves: ["26eeb70"],
  },
  {
    slug: "inscription-google-microsoft-sans-mot-de-passe",
    date: "2026-10-11",
    type: "amelioration",
    icone: "cle",
    titre: "Créer son espace avec Google ou Microsoft, sans mot de passe à inventer",
    resume:
      "Qui s'inscrit avec son compte Google ou Microsoft n'a plus de mot de passe à composer : il entre ensuite par ce même compte.",
    description: [
      "Quatre personnes sur sept qui s'inscrivaient avec Google s'arrêtaient devant l'écran qui leur demandait d'inventer un mot de passe. Il n'existe plus : on entre ensuite par son compte Google ou Microsoft.",
    ],
    points: [
      "L'adresse est prouvée par le fournisseur, et cette preuve reste attachée à votre navigateur",
      "Un mot de passe peut toujours se créer ensuite, par « Mot de passe oublié »",
    ],
    preuves: ["85d4ded"],
  },
  {
    slug: "teams-et-bouton-whatsapp",
    date: "2026-10-07",
    type: "nouveaute",
    icone: "prise",
    titre: "Microsoft Teams dans les salons, et un bouton WhatsApp sur les fiches",
    resume:
      "Les événements commerciaux peuvent arriver dans un canal Teams. Et un bouton sur les fiches du CRM et de l'ERP ouvre WhatsApp avec le contact.",
    description: [
      "Teams rejoint Slack, Discord et Google Chat parmi les salons. Sur une fiche, le bouton WhatsApp ouvre directement une conversation avec le portable du contact.",
    ],
    points: [
      "Un canal Teams n'est enregistré qu'après que vous avez vu arriver le message d'essai",
      "Le bouton WhatsApp ouvre la conversation : c'est un lien, pas un envoi",
    ],
    limites: ["Microsoft répond « accepté » même quand un flux jette le message : c'est pourquoi l'écran vous demande de confirmer."],
    preuves: ["34a97bb"],
  },
  {
    slug: "connecteurs-agenda-salons-automatisations",
    date: "2026-10-06",
    type: "nouveaute",
    icone: "prise",
    titre: "Connecteurs : votre agenda, les salons de l'équipe, vos automatisations",
    resume:
      "Vos relances, tâches et congés dans Google Agenda, Outlook ou Apple ; vos affaires dans Slack, Discord ou Google Chat ; des webhooks pour Zapier, Make ou n8n.",
    description: [
      "Les connecteurs ont été refaits pour fonctionner pour de bon. Vos relances, tâches et congés apparaissent dans votre agenda par simple abonnement ; les événements commerciaux arrivent dans le salon de votre équipe ; et un webhook ouvre NØDE OS à Zapier, Make ou n8n.",
      "L'écran les présente en tuiles, chacune avec son état.",
    ],
    points: [
      "L'agenda par abonnement : un lien à coller, rien à installer",
      "Un message dans un salon sur vos événements commerciaux ; un salon n'est enregistré que si son message d'essai est arrivé",
      "Un écran en tuiles : chaque branchement, son état, en un coup d'œil",
    ],
    limites: ["L'agenda par abonnement va dans un seul sens, au rythme où votre agenda le relit."],
    preuves: ["658c50f", "bea179f"],
  },
  {
    slug: "assistant-marketing-et-recherche-web",
    date: "2026-10-05",
    type: "nouveaute",
    logiciel: "growth",
    titre: "Un assistant Marketing, et des assistants qui cherchent sur le web",
    resume:
      "Un assistant dans Growth Engine, et des recherches sur le web pour ceux du CRM et de l'Atelier : trouver des contacts, lire une page, chercher.",
    description: [
      "Growth Engine a son assistant, et les assistants du CRM et de l'Atelier savent chercher sur le web : trouver les contacts d'une entreprise, lire une page, faire une recherche.",
      "Ce qui entre dans un message vient de ce qui a été lu, et rien ne part sans votre accord.",
    ],
    points: [
      "Une adresse ou un chiffre n'entre dans un message que s'il a été lu quelque part",
      "Un message envoyé à une adresse trouvée sur le web dit où elle a été lue, et porte un lien de désinscription",
      "Rien ne part sans votre accord",
    ],
    lien: { href: "/logiciels/growth", libelle: "Growth Engine" },
    preuves: ["5a633aa"],
  },
  {
    slug: "sessions-ia-comptes-rendus",
    date: "2026-10-05",
    type: "amelioration",
    logiciel: "sessions",
    titre: "Sessions IA : des comptes-rendus refaits",
    resume:
      "Une synthèse par sujet, des suites à donner qui ne sont pas toutes des tâches, et l'écoute du passage d'où vient chaque point.",
    description: [
      "Le compte-rendu d'une réunion est réorganisé par sujet. Les suites à donner ne sont plus seulement des tâches : une relance, un message, un devis ou une piste, chacun ouvert dans le bon écran.",
      "Chaque point renvoie au passage de l'enregistrement où il a été dit : on peut l'écouter.",
    ],
    points: [
      "La synthèse se lit sujet par sujet",
      "Une suite devient une tâche, une relance, un message, un devis ou une piste",
      "Chaque point renvoie au passage de l'enregistrement qui le dit",
    ],
    lien: { href: "/logiciels/sessions", libelle: "Sessions IA" },
    extrait: "compte-rendu",
    preuves: ["b1de6be"],
  },
  {
    slug: "assistants-boucle-d-outils",
    date: "2026-10-01",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Les assistants travaillent par lots, et vérifient ce qu'ils écrivent",
    resume:
      "Les assistants des six logiciels suivent la même mécanique : ils travaillent par lots, relisent ce qu'ils ont écrit, et un tour abandonné n'est pas décompté.",
    description: [
      "Les assistants des six logiciels fonctionnent désormais de la même façon : ils traitent une demande par lots, relisent ce qu'ils ont écrit, et un tour qui n'aboutit pas n'est pas décompté de vos crédits.",
    ],
    points: [
      "Les crédits se comptent au tour, et un tour jeté n'est pas facturé",
      "Une écriture est contrôlée avant d'être faite",
    ],
    preuves: ["5589632"],
  },
  {
    slug: "facture-electronique-ouverte-a-tous",
    date: "2026-09-30",
    type: "actualite",
    logiciel: "erp",
    titre: "La facture électronique, ouverte à tous les espaces avec l'ERP",
    resume:
      "NØDE OS est relié à SUPER PDP, plateforme agréée. Chaque entreprise dont le forfait comprend l'ERP la relie depuis ses paramètres.",
    description: [
      "NØDE OS est relié à SUPER PDP, une plateforme agréée par l'administration. Depuis le 30 septembre, toute entreprise dont le forfait comprend l'ERP peut relier son compte et envoyer ou recevoir ses factures électroniques.",
      "Chaque facture montre où elle en est : déposée, transmise, reçue, acceptée ou refusée.",
    ],
    points: [
      "Envoyer et recevoir les factures entre entreprises, par la plateforme",
      "Le logotype « Solution compatible » de la DGFiP, pour l'envoi et la réception",
    ],
    limites: [limiteDeLaVitrine("Ce que la facture électronique ne couvre pas encore")],
    lien: { href: "/guides/facture-electronique-2026-2027", libelle: "Le guide" },
    extrait: "facture-electronique",
    preuves: ["8a1df02", "d5215eb", "d0c78bd"],
  },
  {
    slug: "copilote-crm-notes-et-brouillon",
    date: "2026-09-30",
    type: "amelioration",
    logiciel: "crm",
    titre: "CRM : des notes lisibles, et le brouillon de l'assistant",
    resume:
      "Les notes d'une fiche s'affichent proprement, avec leurs retours à la ligne et leurs liens. Le brouillon d'e-mail de l'assistant s'ouvre prérempli.",
    description: [
      "Les notes des pistes importées montraient leur code en clair. Elles se lisent maintenant comme du texte, et une adresse web y devient cliquable.",
    ],
    points: [
      "Rien ne part : vous relisez et vous envoyez",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["00c0992"],
  },
  {
    slug: "tarifs-degressifs",
    date: "2026-09-29",
    type: "actualite",
    icone: "prix",
    titre: "Des prix dégressifs : plus l'équipe grandit, moins chaque place coûte",
    resume:
      "Chaque personne paie le prix de sa tranche. Le curseur « Combien êtes-vous ? » des tarifs donne le total de votre équipe.",
    description: [
      "Le prix d'une place baisse par tranches à mesure que l'équipe grandit. Le curseur « Combien êtes-vous ? » de la page des tarifs montre le prix de chaque place et le total.",
    ],
    points: [
      "Le prix d'une place baisse par tranches, à mesure que l'équipe grandit",
      "Le curseur montre le prix de chaque place et le total",
    ],
    lien: { href: "/installation", libelle: "L'installation chez vous" },
    preuves: ["a733e65", "0f18b69"],
  },
  {
    slug: "nodeia-faits-verifies",
    date: "2026-09-26",
    type: "amelioration",
    logiciel: "conversation",
    titre: "L'assistant répond juste sur lui-même",
    resume:
      "Quel modèle, où sont traitées les données, qui peut lire les conversations : l'assistant donne des réponses fixes et vérifiées, au lieu d'improviser.",
    description: [
      "Un testeur avait obtenu de l'assistant des réponses inventées sur son propre fonctionnement. Les questions sensibles ont désormais une réponse exacte et toujours la même.",
    ],
    points: [
      "Ces réponses sont tenues par le code, pas laissées au modèle",
    ],
    lien: { href: "/confiance", libelle: "Confiance et conformité" },
    preuves: ["72f06ae"],
  },
  {
    slug: "tri-de-la-boite-de-reception",
    date: "2026-09-21",
    type: "nouveaute",
    logiciel: "mail",
    titre: "NØDE Mail range votre boîte de réception",
    resume:
      "Principale, Notifications, Promotions, Réseaux : la boîte de réception se trie d'elle-même, par règles, et chaque règle se voit et se retire.",
    description: [
      "La boîte de réception se range en quatre onglets, comme dans les grandes messageries : Principale, Notifications, Promotions, Réseaux. Le tri suit des règles simples, que vous voyez et pouvez retirer.",
    ],
    points: [
      "Le tri suit des règles simples : aucun message n'est confié à une IA pour cela",
      "Un écran montre vos règles de tri, et chacune se retire",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    extrait: "messagerie",
    preuves: ["fb99882", "9ec8f75"],
  },
  {
    slug: "conversations-effacees-apres-30-jours",
    date: "2026-09-18",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Vos conversations avec les assistants s'effacent après 30 jours",
    resume:
      "Ce que vous confiez à un assistant ne s'accumule pas : une conversation s'efface 30 jours après son dernier message, sauf si vous l'épinglez.",
    description: [
      "Ce qu'on confie à un assistant n'a pas à s'accumuler. Une conversation s'efface trente jours après son dernier message ; une conversation épinglée est gardée.",
    ],
    points: [
      "Le délai court depuis le dernier message, pas le premier",
      "La règle est écrite à l'écran, sous la liste",
    ],
    preuves: ["a80a60c"],
  },
  {
    slug: "selection-multiple",
    date: "2026-09-16",
    type: "amelioration",
    icone: "liste",
    titre: "Cocher plusieurs lignes, et agir d'un coup",
    resume:
      "Dans les listes du CRM, de l'ERP, des RH et des projets : valider, changer l'état ou modifier un champ sur plusieurs fiches à la fois.",
    description: [
      "Dans toutes les listes de gestion, cochez plusieurs lignes et agissez d'un coup : valider, changer l'état, modifier un champ. Les règles qui pourraient bloquer sont dites avant d'agir.",
    ],
    points: [
      "Maj + clic coche toutes les lignes entre deux",
      "Les règles de Frappe sont dites avant d'agir, et la série continue après un refus",
    ],
    preuves: ["1a707ad"],
  },
  {
    slug: "fiches-qui-font-les-gestes",
    date: "2026-09-16",
    type: "amelioration",
    logiciel: "erp",
    titre: "Des fiches où l'on travaille, dans chaque logiciel",
    resume:
      "Transformer une piste en affaire, suivre un devis jusqu'à la facture et son encaissement, approuver un congé : les gestes sont sur la fiche.",
    description: [
      "Les fiches avaient des champs, pas de gestes. Elles portent maintenant les actions du métier : transformer une piste en affaire, suivre un devis jusqu'à la facture et l'encaisser, approuver un congé ou une note de frais.",
    ],
    points: [
      "Une entreprise citée par vos pistes se reprend d'un clic",
      "Une facture s'encaisse depuis sa fiche",
      "Congés et notes de frais s'approuvent",
    ],
    extrait: "devis",
    preuves: ["65c67a9", "6485648", "2be3e88"],
  },
  {
    slug: "mon-profil",
    date: "2026-09-16",
    type: "amelioration",
    icone: "profil",
    titre: "Mon profil : nom, mot de passe et photo, dans NØDE OS",
    resume:
      "Votre profil a sa page dans NØDE OS : votre nom, votre mot de passe et votre photo se changent au même endroit.",
    description: [
      "Votre profil a sa propre page dans NØDE OS : changer son nom, son mot de passe ou sa photo ne demande plus de passer par un autre écran.",
    ],
    points: [
      "La photo est gardée dans NØDE OS",
    ],
    preuves: ["9a474e8", "1d9ecc5"],
  },
  {
    slug: "sauvegardes-hors-du-serveur",
    date: "2026-09-15",
    type: "actualite",
    icone: "bouclier",
    titre: "Vos données sauvegardées chaque nuit, chiffrées, et copiées ailleurs",
    resume:
      "Les sauvegardes nocturnes sont chiffrées, puis copiées hors du serveur de production : une panne de la machine n'emporte plus les données avec elle.",
    description: [
      "Chaque nuit, les données de chaque entreprise sont sauvegardées, chiffrées, puis copiées hors du serveur de production. Une panne de la machine n'emporterait plus les données et leurs sauvegardes d'un coup.",
    ],
    points: [
      "Le serveur sait chiffrer une sauvegarde, pas la déchiffrer",
      "La restauration est rejouée pour vérifier qu'elle marche",
    ],
    lien: { href: "/confiance", libelle: "Confiance et conformité" },
    preuves: ["e56ea21", "531feb5"],
  },
  {
    slug: "crm-import-liste-excel",
    date: "2026-09-15",
    type: "nouveaute",
    logiciel: "crm",
    titre: "CRM : déposez une liste Excel, l'assistant crée les pistes",
    resume:
      "Déposez une liste de prospects dans l'assistant du CRM : il associe les colonnes, vérifie les doublons, et crée les pistes après votre accord.",
    description: [
      "Une liste de prospects ne donnait aucun bouton pour ajouter les entreprises. L'assistant les propose maintenant, prêtes à être créées : ce qu'il a mal compris est écarté et signalé.",
    ],
    points: [
      "Une fiche déjà présente est signalée, pas recréée",
      "Une piste importée se supprime avec ses notes, et la confirmation le dit",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    preuves: ["d8b4de5", "5cb6aab"],
  },
  {
    slug: "application-mac-et-windows",
    date: "2026-09-11",
    type: "nouveaute",
    icone: "ordinateur",
    titre: "NØDE OS pour Mac et Windows",
    resume:
      "L'application de bureau : sa propre fenêtre, sa place dans le Dock ou la barre des tâches, et la session gardée d'un lancement à l'autre.",
    description: [
      "NØDE OS s'installe sur Mac et sur Windows : sa propre fenêtre, sa place dans le Dock ou la barre des tâches, et la session gardée d'un lancement à l'autre.",
      "C'est le même logiciel qu'en ligne : chaque nouveauté y arrive le jour de sa livraison.",
    ],
    points: [
      "Chaque nouveauté y arrive le jour de sa livraison : rien à mettre à jour",
      "Le micro pour Sessions IA et la dictée, après votre accord",
    ],
    limites: [
      "Elle ne fonctionne pas sans connexion : elle affiche le produit en ligne.",
      "La connexion avec Google n'y est pas possible : connectez-vous par e-mail ou avec Microsoft.",
    ],
    lien: { href: "/telecharger", libelle: "Télécharger" },
    preuves: ["5a5d50e"],
  },
  {
    slug: "abonnement-annuel",
    date: "2026-09-08",
    type: "actualite",
    icone: "prix",
    titre: `Payer à l'année : ${MOIS_OFFERTS_ANNUEL} mois offerts`,
    resume:
      "Au choix : au mois sans engagement, ou à l'année avec des mois offerts. À l'année, les crédits continuent d'arriver chaque mois.",
    description: [
      "En plus du paiement au mois, sans engagement, on peut payer à l'année avec des mois offerts. Les crédits d'IA continuent d'arriver chaque mois.",
    ],
    points: [
      "Les crédits restent mensuels, quelle que soit la façon de payer",
    ],
    lien: { href: "/installation", libelle: "L'installation chez vous" },
    preuves: ["fd8bd39", "39ff017"],
  },
  {
    slug: "pages-logiciels-et-confiance",
    date: "2026-09-08",
    type: "actualite",
    icone: "guide",
    titre: "Une page par logiciel, et une page Confiance",
    resume:
      "Chaque logiciel a sa page, et la page Confiance dit ce que deviennent vos données : RGPD, AI Act, sous-traitants, réversibilité.",
    description: [
      "Chaque logiciel a désormais sa page sur le site. La page Confiance réunit ce que deviennent vos données : RGPD, AI Act, sous-traitants, et ce qui se passerait si l'éditeur cessait son activité.",
    ],
    points: [
      "Ce que le logiciel ne fait pas y est dit aussi",
    ],
    lien: { href: "/confiance", libelle: "Confiance et conformité" },
    preuves: ["197b2a8", "6bbad59"],
  },
  {
    slug: "connexion-google-et-microsoft",
    date: "2026-09-07",
    type: "nouveaute",
    icone: "cle",
    titre: "Se connecter avec Google ou Microsoft",
    resume:
      "Créez votre espace et connectez-vous avec votre compte Google ou votre compte Microsoft 365 professionnel.",
    description: [
      "On peut créer son espace et se connecter avec son compte Google ou son compte Microsoft 365 professionnel, sans retenir un mot de passe de plus.",
    ],
    points: [
      "Le bouton n'apparaît que si le fournisseur est en service : jamais d'erreur après le clic",
    ],
    limites: ["Dans l'application de bureau, la connexion avec Google n'est pas possible : Google l'interdit."],
    preuves: ["f0b4257", "9e90eb1"],
  },
  {
    slug: "marketseek-etudes-de-marche",
    date: "2026-09-06",
    type: "nouveaute",
    logiciel: "marketseek",
    titre: "NØDE MarketSeek : des études de marché, sources citées",
    resume:
      "Un plan de recherche, six sections documentées sur des pages lues, une synthèse : chaque chiffre renvoie à la source d'où il vient.",
    description: [
      "Une étude de marché se construit en étapes : un plan de recherche, six sections documentées sur des pages réellement lues, puis une synthèse. Chaque chiffre porte sa référence.",
    ],
    points: [
      "Chaque référence est vérifiée contre les sources lues",
      "L'étude avance étape par étape, et se reprend si une étape échoue",
    ],
    lien: { href: "/logiciels/marketseek", libelle: "NØDE MarketSeek" },
    extrait: "etude",
    preuves: ["8d6fa97"],
  },
  {
    slug: "growth-engine-sequences",
    date: "2026-09-06",
    type: "nouveaute",
    logiciel: "growth",
    titre: "NØDE Growth Engine : des séquences de relance, depuis votre boîte",
    resume:
      "Choisissez une audience du CRM ou de l'ERP, écrivez un à quatre messages : ils partent de votre boîte, aux heures ouvrées.",
    description: [
      "Choisissez une audience lue dans votre CRM ou votre ERP, écrivez un à quatre messages, et Growth Engine les envoie depuis votre boîte, aux heures ouvrées.",
      "Une réponse, un devis accepté ou une désinscription arrêtent l'envoi pour cette personne.",
    ],
    points: [
      "Chaque message est relu avant l'activation",
      "L'envoi s'arrête sur une réponse, un devis accepté ou une désinscription",
    ],
    lien: { href: "/logiciels/growth", libelle: "NØDE Growth Engine" },
    extrait: "sequence",
    preuves: ["705ea27"],
  },
  {
    slug: "formations",
    date: "2026-09-06",
    type: "nouveaute",
    icone: "formation",
    titre: "Des formations dans le logiciel",
    resume:
      "Un cours par logiciel, et un parcours sur l'intelligence artificielle, de la théorie à la pratique — avec un examen à la fin.",
    description: [
      "Des formations intégrées au logiciel : un cours de prise en main par logiciel, et un parcours sur l'intelligence artificielle, avec un examen à la fin de chaque cours.",
    ],
    points: [
      "Un sommaire, des exercices, et une validation du cours",
    ],
    preuves: ["ca86223"],
  },
  {
    slug: "mobile-et-tablette",
    date: "2026-09-06",
    type: "amelioration",
    icone: "telephone",
    titre: "NØDE OS au téléphone et à la tablette",
    resume:
      "Des zones tactiles plus grandes, une barre de raccourcis en bas de chaque logiciel, des menus en tiroir, et le kanban qui se déplace au doigt.",
    description: [
      "NØDE OS s'utilise au doigt : des zones tactiles plus grandes, une barre de raccourcis en bas de chaque logiciel, des menus en tiroir et des tableaux qui défilent sans élargir la page.",
    ],
    points: [
      "Les tableaux défilent dans leur cadre, sans élargir la page",
    ],
    preuves: ["2b4b24e"],
  },
  {
    slug: "autopilot",
    date: "2026-09-05",
    type: "nouveaute",
    logiciel: "autopilot",
    titre: "NØDE Autopilot : un collègue à qui l'on parle, et des tâches planifiées",
    resume:
      "On lui parle, il travaille avec vous et montre ce qu'il fait ; ses tâches tournent à l'heure dite, comme l'alerte des factures en retard.",
    description: [
      "NØDE Autopilot est un collègue à qui l'on parle : il travaille avec vous et montre ce qu'il fait. Une demande réussie se transforme en tâche qui revient chaque semaine.",
      "L'alerte des factures en retard, elle, lit vos factures directement, sans IA, pour donner toujours le même résultat.",
    ],
    points: [
      "L'alerte des factures en retard lit vos factures directement, sans IA",
      "Les messages partent de votre adresse, et vous les voyez avant",
      "Une automatisation enregistrée se modifie",
    ],
    lien: { href: "/logiciels/autopilot", libelle: "NØDE Autopilot" },
    extrait: "automatisation",
    preuves: ["7c4463c", "a60ff63", "3081b0e", "aef5734", "ea8d126", "315c4ef"],
  },
  {
    slug: "crm-refait-et-kanban",
    date: "2026-09-05",
    type: "nouveaute",
    logiciel: "crm",
    titre: "Le CRM refait, avec ses tableaux en colonnes",
    resume:
      "Les écrans du CRM sont désormais ceux de NØDE OS, comme l'ERP et les RH, et les affaires passent d'une colonne à l'autre.",
    description: [
      "Le CRM a désormais les mêmes écrans que l'ERP et les RH. Les affaires, les pistes et les relances se rangent en colonnes, et passent d'une colonne à l'autre d'un geste.",
    ],
    points: [
      "Trois tableaux : les affaires, avec le montant de chaque colonne ; les pistes ; les relances",
      "Un assistant dans le CRM",
    ],
    lien: { href: "/logiciels/crm", libelle: "Le CRM" },
    extrait: "affaires",
    preuves: ["44878b6", "a3d3401", "1cc23a0"],
  },
  {
    slug: "pointage-borne",
    date: "2026-09-05",
    type: "nouveaute",
    logiciel: "pointage",
    titre: "Pointage : une borne à l'entrée",
    resume:
      "Une page en plein écran sur un poste à l'entrée : chacun pointe avec son code ou son badge, et l'assiduité se calcule chaque nuit.",
    description: [
      "Un poste à l'entrée, une page en plein écran : chacun pointe son arrivée et son départ avec un code ou un badge. L'assiduité se calcule chaque nuit, et le temps de production se pointe sur la même borne.",
    ],
    points: [
      "Rien à installer : un lecteur de badge se comporte comme un clavier",
      "La borne est un appareil autorisé, jamais la session du Dirigeant",
      "Le temps passé en production se pointe aussi",
    ],
    lien: { href: "/logiciels/pointage", libelle: "Pointage & atelier" },
    extrait: "borne",
    preuves: ["a4fe36f", "47c9b6b", "24fa2be"],
  },
  {
    slug: "support-client",
    date: "2026-09-05",
    type: "nouveaute",
    icone: "aide",
    titre: "Le support, par demandes suivies",
    resume:
      "Depuis les réglages, une demande au support porte un état et un fil : vous voyez qu'elle a été lue, et la réponse arrive au même endroit.",
    description: [
      "Une demande au support n'est plus un e-mail sans nouvelles : elle a un état, un fil de messages, et la réponse arrive au même endroit que la question.",
    ],
    points: [
      "L'écran d'où vous écrivez part avec la demande",
      "Une demande se clôt, s'archive ou se supprime",
    ],
    preuves: ["832b89b", "640f083"],
  },
  {
    slug: "conversations-sur-le-serveur",
    date: "2026-09-04",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Vos conversations avec les assistants vous suivent",
    resume:
      "Les conversations sont gardées dans votre espace, et non plus dans le navigateur : sur un poste partagé, personne ne lit les vôtres.",
    description: [
      "Vos conversations avec les assistants étaient gardées dans le navigateur. Elles le sont maintenant dans votre espace : vous les retrouvez sur un autre appareil, et personne ne les lit sur un poste partagé.",
    ],
    points: [
      "Elles se retrouvent d'un appareil à l'autre",
      "Supprimer un compte efface ses conversations",
    ],
    preuves: ["5bd18f5"],
  },
  {
    slug: "autopilot-chaque-semaine",
    date: "2026-09-04",
    type: "nouveaute",
    logiciel: "autopilot",
    titre: "Autopilot : « refais-le tous les lundis »",
    resume:
      "Une demande réussie à l'assistant devient une tâche qui revient chaque semaine : trois choix, une heure, une adresse. Aucun réglage compliqué.",
    description: [
      "Sous une conversation aboutie, un bouton propose de la refaire automatiquement. La consigne est rejouée sur les données du jour, jamais sur celles d'origine.",
    ],
    points: [
      "Chaque passage repart de votre consigne, avec les données du jour",
      "Chaque passage laisse sa trace, titrée, dans l'atelier",
    ],
    lien: { href: "/logiciels/autopilot", libelle: "NØDE Autopilot" },
    preuves: ["894ba0a"],
  },
  {
    slug: "modeles-ia-trois-niveaux",
    date: "2026-09-04",
    type: "amelioration",
    logiciel: "conversation",
    titre: "Modèles IA : trois niveaux, et une bascule si l'un ne répond pas",
    resume:
      "Les assistants choisissent parmi trois niveaux de modèle selon la demande, et passent à un autre si le premier refuse, au lieu d'insister.",
    description: [
      "Un modèle indisponible faisait attendre trente secondes avant une erreur. Les assistants basculent désormais aussitôt sur un autre niveau.",
    ],
    points: [
      "Une demande simple coûte moins qu'une demande qui demande du raisonnement",
    ],
    preuves: ["442a3df"],
  },
  {
    slug: "l-abonnement-suit-l-equipe",
    date: "2026-09-03",
    type: "actualite",
    icone: "prix",
    titre: "L'abonnement suit votre équipe",
    resume:
      "Une place se facture quand la personne invitée accepte, jamais à l'invitation ; retirer quelqu'un donne un avoir immédiat.",
    description: [
      "L'abonnement suit le nombre de personnes, sans double étape : une place se facture quand l'invité accepte, et un retrait donne aussitôt un avoir.",
    ],
    points: [
      "Une invitation réserve la place sans la facturer",
    ],
    preuves: ["7182cca"],
  },
  {
    slug: "mail-rediger-programmer-assistant",
    date: "2026-09-03",
    type: "amelioration",
    logiciel: "mail",
    titre: "NØDE Mail : programmer un envoi, quatre vues, et un assistant",
    resume:
      "La messagerie passe à trois colonnes : rédiger, programmer un envoi, quatre vues de la boîte, et un assistant qui lit vos messages.",
    description: [
      "La messagerie passe à trois colonnes. On y rédige, on programme un envoi, on choisit parmi quatre vues, et un assistant lit vos messages avec vous.",
      "Un expéditeur inconnu vous est proposé comme piste ; rien n'est créé d'office.",
    ],
    points: [
      "Un expéditeur sans fiche vous est proposé comme piste, jamais créé d'office",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    extrait: "messagerie",
    preuves: ["af0c52c", "fb69eb6", "d8b42bd"],
  },
  {
    slug: "equipe-retirer-reintegrer",
    date: "2026-09-03",
    type: "amelioration",
    icone: "profil",
    titre: "Équipe : retirer, réintégrer, et renvoyer une invitation",
    resume:
      "Le Dirigeant retire quelqu'un de l'équipe, le réintègre plus tard, ou lui renvoie une invitation valable. Retirer ne supprime rien.",
    description: [
      "Trois gestes manquaient à l'écran de l'équipe. Retirer quelqu'un ferme son accès sans effacer son travail, et se défait.",
    ],
    points: [
      "L'accès se ferme aussitôt et la place est libérée",
      "Devis, factures et comptes-rendus restent attribués à la personne",
    ],
    preuves: ["ad0d568", "7aea703"],
  },
  {
    slug: "mail-vos-boites",
    date: "2026-09-02",
    type: "nouveaute",
    logiciel: "mail",
    titre: "NØDE Mail : les boîtes de l'entreprise, dans NØDE OS",
    resume:
      "Raccordez plusieurs boîtes : pièces jointes, signature, réponse et suivi d'ouverture, sans quitter le logiciel.",
    description: [
      "Raccordez les boîtes de l'entreprise : NØDE Mail les relève et envoie depuis elles, avec pièces jointes, signature et suivi d'ouverture. Devis et factures partent de votre propre adresse.",
    ],
    points: [
      "Les devis et les factures partent de votre propre boîte",
    ],
    lien: { href: "/logiciels/mail", libelle: "NØDE Mail" },
    extrait: "messagerie",
    preuves: ["d9e4017", "1d79263", "6de0436"],
  },
  {
    slug: "sessions-ia",
    date: "2026-09-02",
    type: "nouveaute",
    logiciel: "sessions",
    titre: "Sessions IA : vos réunions enregistrées, et un compte-rendu vérifiable",
    resume:
      "Enregistrez une réunion : transcription, compte-rendu daté, et des suites qui deviennent des tâches, ou des pistes dans le CRM.",
    description: [
      "Enregistrez une réunion ou un entretien : NØDE OS la transcrit, en tire un compte-rendu daté et propose les suites — une tâche, ou une piste quand un futur client est évoqué.",
      "Une session est privée ou partagée selon la règle que fixe le Dirigeant, et chacune de ses écoutes laisse une trace.",
    ],
    points: [
      "Privée ou partagée, selon le type de réunion",
      "Un futur client évoqué en réunion peut devenir une piste",
      "Le compte-rendu s'exporte en PDF",
    ],
    limites: ["L'enregistrement suppose l'accord des participants : l'écran le demande avant de commencer."],
    lien: { href: "/logiciels/sessions", libelle: "Sessions IA" },
    extrait: "compte-rendu",
    preuves: ["dbbc9a9", "ae52c4b", "1342e87", "eb77254"],
  },
  {
    slug: "export-fec",
    date: "2026-09-02",
    type: "nouveaute",
    logiciel: "erp",
    titre: "L'export FEC pour votre expert-comptable",
    resume:
      "Le fichier des écritures comptables, au format que demande l'administration, s'exporte depuis l'ERP.",
    description: [
      "Le fichier des écritures comptables (FEC), que l'administration peut demander lors d'un contrôle, s'exporte depuis l'ERP pour votre expert-comptable.",
    ],
    points: [
      "Toutes les écritures sont lues, page après page : un fichier tronqué n'a pas l'air complet",
    ],
    limites: ["Le SIREN de la société doit être renseigné : l'écran le dit avant l'export."],
    lien: { href: "/logiciels/erp", libelle: "L'ERP" },
    preuves: ["099d153"],
  },
  {
    slug: "lancement",
    date: "2026-09-02",
    type: "actualite",
    icone: "lancement",
    titre: "NØDE OS est en ligne",
    resume:
      "Chaque entreprise a son espace, à son adresse, avec sa propre base : CRM, ERP, RH et projets réunis, et une IA qui lit vos dossiers.",
    description: [
      "NØDE OS ouvre ses espaces sur node-os.fr. Chaque entreprise a son espace, à son adresse, avec sa propre base de données.",
      "Dès le premier jour : le CRM, l'ERP avec ses devis et factures, les RH et les projets ; la reprise des données par l'assistant ; l'accès écran par écran pour chaque salarié et le suivi des crédits par personne ; la vérification d'adresse et le mot de passe oublié.",
    ],
    points: [
      "L'inscription tient en trois écrans",
      "Reprenez vos données depuis Excel, PDF ou un export SQL : rien n'est importé sans votre validation",
      "La conversation IA répond mot à mot, et le modèle affiché est celui qui répond",
    ],
    lien: { href: "/logiciels", libelle: "Les logiciels" },
    extrait: "tableau",
    preuves: ["4c3880d", "f6231a9", "9d2cc22", "f17dd54", "5a9b8a7"],
  },
];

export function nouveauteParSlug(slug: string): Nouveaute | undefined {
  return NOUVEAUTES.find((n) => n.slug === slug);
}

/** La plus récente des dates du fil : celle du plan du site et du flux. */
export function derniereNouveaute(): string {
  return NOUVEAUTES[0]?.date ?? "2026-10-16";
}

/** « 16 octobre 2026 », lu en heure de Paris : une date murale, pas un instant. */
export function dateLisible(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
}

/** « octobre 2026 » : l'intertitre du mois, dans la liste. */
export function moisLisible(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
}

/** Les entrées rangées par mois, dans l'ordre du fil. */
export function parMois(entrees: Nouveaute[]): Array<{ mois: string; entrees: Nouveaute[] }> {
  const groupes: Array<{ mois: string; entrees: Nouveaute[] }> = [];
  for (const e of entrees) {
    const mois = e.date.slice(0, 7);
    const dernier = groupes[groupes.length - 1];
    if (dernier?.mois === mois) dernier.entrees.push(e);
    else groupes.push({ mois, entrees: [e] });
  }
  return groupes;
}
