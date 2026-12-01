# L'accompagnement de la mise en route

Demandé par le propriétaire le 19/10/2026 : quand une entreprise se crée, une
fenêtre en bas à droite l'accompagne, une étape à la fois, dans le paramétrage
et le remplissage de chaque logiciel de son forfait. On la met en pause et on y
revient à tout moment. Et, précisé en voyant la première version : « pas trop de
texte, il faut surtout que ça guide comme il faut l'utilisateur sur ce qu'il
doit faire, un peu comme le système de flou et de pop-up ».

| Geste | Ce qu'il fait |
|---|---|
| **Montrez-moi** | ouvre le bon écran, floute tout sauf le bouton ou le champ à utiliser, et une bulle dit quoi faire — clic, saisie, enregistrement — jusqu'au bout. Le moteur des visites guidées, avec les guides de `config/accompagnement-guides.ts` |
| **Plus de détails** | le pas-à-pas écrit et le « Bon à savoir », repliés par défaut |
| **Se coche toute seule** | une étape est faite quand on le CONSTATE dans les données (un premier client, un SIREN, une boîte raccordée), quel que soit le chemin pris — la fenêtre relit l'étape à chaque changement d'écran |
| **C'est fait / Passer** | pour ce que le logiciel ne peut pas vérifier, ou ce qui ne concerne pas l'entreprise |
| **–** (pause) | la fenêtre se replie en « Reprendre l'accompagnement · 7/31 », au-dessus du bouton de l'assistant ; elle reprend à la même étape, même sur un autre appareil |
| **Sommaire** | toutes les étapes et leur état ; un clic mène à l'une d'elles |
| **Je n'en ai plus besoin** | la ferme ; elle se rouvre par le menu du compte, « Accompagnement » |

## Pour qui

- Le **Dirigeant** : ce sont ses écrans (réglages, équipe, facturation).
- Pas avant le **choix du forfait** : sans forfait, l'espace n'a rien à remplir.
- **D'office** à une entreprise créée depuis moins de 30 jours ; les autres la
  lancent depuis le menu.
- Les étapes sont celles du **forfait** (Essentiel : CRM et assistant ;
  Starter : la gestion, les RH, les projets, la messagerie ; Pro : Autopilot,
  MarketSeek, Growth), moins les écrans que le **métier** retire : un cabinet
  de conseil n'a ni stock ni fabrication, un négociant n'a pas de fabrication.
  Le métier choisi, la fenêtre relit le parcours entier.
- Trois étapes ne valent que sous **condition** (`seulementSi`, tranchée par la
  route) : la facturation électronique si la plateforme agréée est branchée et
  ouverte à l'espace ; les dossiers véhicules pour la carrosserie ; les marchés
  publics si `MARCHES_PUBLICS_ESPACES` les ouvre.

| Forfait, métier | Étapes |
|---|---|
| Essentiel | 11 |
| Starter, conseil | 31 |
| Starter, bâtiment / carrosserie | 33 |
| Starter, négoce | 34 |
| Starter, industrie (ou métier pas encore choisi) | 39 |
| Pro, industrie | 42 |

## Ce qu'il couvre

Tout ce qui se renseigne dans le logiciel a son étape, ou une raison écrite de
ne pas en avoir (`ECRANS_SANS_ETAPE`, dans `config/accompagnement.ts`) : les
bons de livraison naissent de la commande, les fiches de travail du lancement
d'un ordre, le plan comptable est installé avec l'entreprise… Le test
`accompagnement-contenu` passe en revue chaque écran du logiciel : un écran
ajouté demain sans étape ni raison le fait échouer.

| Chapitre | Étapes |
|---|---|
| L'entreprise | identité (SIREN, TVA, coordonnées), métier, facturation électronique |
| L'équipe | invitations, droits |
| Les e-mails | la boîte raccordée |
| La gestion | clients, articles, fournisseurs, dossiers véhicules, devis, commandes, factures, encaissements, factures d'achat, commandes fournisseur |
| Le stock | le stock de départ |
| La fabrication | postes de travail, opérations, gammes, nomenclatures, ordres de fabrication |
| Le CRM | pistes, affaires, relances, marchés publics |
| Les RH | salariés, jours fériés, soldes de congés, notes de frais, borne de pointage |
| Les projets | projets, tâches, temps passé, planning de l'équipe |
| L'assistant | une première tâche, ses réglages |
| Plus loin | l'agenda, les enregistrements, Autopilot, MarketSeek, Growth, les formations |

**Ce que le logiciel ne permet pas encore de renseigner**, et que
l'accompagnement ne peut donc pas guider : le **logo** de l'entreprise et ses
**coordonnées bancaires** (IBAN) sur les factures — aucun écran ne les saisit.
La formation « Prise en main » dit pourtant qu'ils se règlent dans Réglages ›
Entreprise : c'est faux aujourd'hui.

## Ouvrir

Réglage `ACCOMPAGNEMENT_ESPACES` du `.env` du serveur (transmis au launcher par
les deux `docker-compose`) :

| Valeur | Effet |
|---|---|
| vide | fermé à tous : rien ne s'affiche, l'entrée du menu non plus |
| `id, id` | ouvert à ces entreprises (leur identifiant) |
| `*` | ouvert à tous |

Puis la migration 090 (`--profile tools run --rm migrate up`) et
`docker compose -f docker-compose.prod.yml up -d --no-deps launcher`.

Les guides (« Montrez-moi ») ne dépendent PAS de `VISITES_GUIDEES_ESPACES` :
ils ne se lancent que d'un clic dans l'accompagnement, jamais d'eux-mêmes.

## Ce qui est gardé

Table `accompagnement` (migration 090), une ligne par personne : l'état de la
fenêtre, l'étape à l'écran, les étapes déclarées faites ou passées À LA MAIN,
et celles CONSTATÉES faites. Aucune donnée saisie dans les logiciels — des noms
d'étapes. RLS forcée, clé étrangère sur la personne ET son entreprise, pas de
DELETE ; le rôle d'exploitation n'y lit que l'état et les dates. La ligne part
avec la personne.

## Ce que ça coûte au logiciel

Constater, c'est compter (les clients, les devis…) dans le logiciel de gestion.
Pour que l'accompagnement ne ralentisse jamais la page ouverte :

- une étape constatée faite est **retenue** (`constatees`) : elle ne se
  recompte plus jamais ; au fil du parcours, il reste de moins en moins à
  compter ;
- **rien ne se compte** quand la fenêtre est en pause ou fermée : la pastille
  se contente de ce qui est retenu ;
- au changement d'écran, seule **l'étape à l'écran** se relit, et seulement si
  elle n'est pas déjà faite ;
- les comptes passent **trois par trois** (`LECTURES_FRAPPE_SIMULTANEES`), et
  la première lecture attend que la page soit servie.

## Ce qui a été vu, et ce qui ne l'a pas été

**Sur de vrais écrans, le 19/10/2026.** Le vrai launcher (`next dev`), une
base PostgreSQL jetable migrée jusqu'à 088, une entreprise neuve et sa
Dirigeante, et un Frappe simulé en mémoire (il liste, crée, valide et compte les
fiches comme ERPNext). Un navigateur (Playwright) a joué chaque « Montrez-moi »
comme une personne : cliquer ce qui est montré, écrire, choisir dans les
listes, remplir les lignes, enregistrer, valider — sur ordinateur (1440 px) et
sur téléphone (390 px). Résultat : 38 guides sur 40 vont jusqu'à « C'est
fait », sur ordinateur comme sur téléphone ; les 2 autres ne pouvaient pas
s'ouvrir dans l'espace d'essai (plus bas).

Ce que ces essais ont trouvé, et qui est corrigé :

| Ce qui coinçait | Corrigé par |
|---|---|
| Un champ montré en « suivant » restait sous la vitre : impossible d'y écrire le SIREN, le genre d'un salarié, les lignes d'un devis — et l'enregistrement était refusé | le geste « remplir » : le champ est libre, « Suivant » ouvert |
| La liste de choix d'un champ (le client d'un devis) s'ouvrait sous la vitre, floue et incliquable | la liste ouverte fait partie de ce qu'on montre |
| Un « Enregistrer » refusé laissait la personne devant un formulaire flouté | la vitre se lève, la bulle dit « Il manque quelque chose » ; le refus se lit au bouton redevenu cliquable, pas à une minuterie |
| « À vous : cliquez dessus » sur un bouton grisé (rien à enregistrer) | « Suivant » prend sa place |
| Autopilot : « Programmer » grisé, son nom et son action sous la vitre ; sur téléphone, aucun bouton pour créer une automatisation hors du tiroir du menu | une bulle « remplir » ; le bouton aussi dans l'état vide |
| Un bouton centré à l'arrivée, puis poussé sous le bas de l'écran par un panneau qui finit de charger | pendant 2,5 s, la cible sortie de l'écran y est ramenée |
| Les paiements ouvraient un brouillon (qui ne s'encaisse pas) ; le planning montrait toute la grille | l'onglet « À encaisser » ; le « + » d'une case libre |

Et ce que la fenêtre fait vraiment, vu au même endroit : elle s'ouvre seule
pour la Dirigeante d'une entreprise neuve, coche « Fait » ce qui existe déjà,
se met en pause, se rouvre à la même étape après un rechargement, et son
sommaire tient sur un téléphone. Son coût, mesuré : 22 lectures dans Frappe à
la première ouverture, 14 à la suivante (ce qui est fait ne se recompte plus),
une seule (la session) en pause ou pour relire une étape faite.

**Pas vu, faute de pouvoir l'ouvrir dans l'espace d'essai** : la facturation
électronique (la plateforme agréée n'y est pas branchée), les marchés publics
(fermés par `MARCHES_PUBLICS_ESPACES`) ; l'envoi réel d'un e-mail, le
raccordement réel d'une boîte, un enregistrement au micro, une étude MarketSeek
menée jusqu'au bout — les guides y montrent bien les bons boutons, mais ces
services ne répondaient pas. Et un **vrai** ERPNext : le Frappe simulé ne
refuse pas ce qu'ERPNext refuserait (une date incohérente, un compte manquant).

À faire une fois, dans un espace où l'accompagnement est ouvert : « Montrez-moi »
sur « Créez vos clients », puis « Faites votre premier devis », jusqu'au bout ;
« – », puis rouvrir depuis un autre navigateur : même étape.

## Où c'est écrit

| | |
|---|---|
| Les étapes, leurs textes, le filtre par forfait et par condition, les écrans sans étape | `launcher/src/config/accompagnement.ts` |
| Les guides sur l'écran (« Montrez-moi ») | `launcher/src/config/accompagnement-guides.ts` ; moteur `components/visite/visite-guidee.tsx` (`MoteurDeVisite`, option `directe`) |
| Les repères posés sur les écrans | `data-visite` / `visite=` : `liste-nouveau`, `champ-<nom>`, `formulaire-enregistrer`, `document-valider`, `document-lignes`, `liste-lignes`, `facture-encaisser`, `liste-onglet-<clé>`, `entreprise-*`, `metier-*`, `fe-relier`, `equipe-*`, `messagerie-*`, `pointage-*`, `planning-*`, `carrosserie-*`, `marches-suivre`, `note-approuver`, `connecteurs-<tuile>`, `agenda-creer-lien`, `growth-enregistrer`, `ia-contexte`, `autopilot-*` |
| Les règles du parcours (pur) | `launcher/src/lib/accompagnement/parcours.ts` |
| Ce qui se constate | `launcher/src/lib/accompagnement/constats.ts` |
| L'avancée en base | `launcher/src/lib/accompagnement/suivi.ts`, migration 090 |
| La route | `launcher/src/app/api/accompagnement/route.ts` |
| La fenêtre | `launcher/src/components/accompagnement/` (montée dans `app/layout.tsx`) |

Essais : `cd launcher && npm test` (`tests/accompagnement-*.test.mts`) ; sur
une vraie base : `ESSAIS=accompagnement ./ops/essai-connecteurs.sh`.
