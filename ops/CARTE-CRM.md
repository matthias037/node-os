# La carte du CRM, la couleur et l'adresse des pistes

Trois choses livrées ensemble le 12/10/2026 :

- **une couleur par piste** — six couleurs, posées d'un clic en tête de la
  fiche, visibles en liste, au tableau et sur la carte, filtrables ; elles n'ont
  pas de sens imposé, c'est l'équipe qui le leur donne ;
- **une adresse par piste** — adresse, code postal, ville, sous « Modifier » ;
- **la carte** (`/crm/carte`, « Carte » dans le menu du CRM) — chaque piste à son
  adresse, colorée par son état ou par sa couleur, sur le fond « Plan IGN ».

**L'écran et le fond ont été refaits le jour même**, sur le retour du
propriétaire (« pas du tout fluide et pas belle du tout ») : voir « La carte
elle-même », plus bas.

## Ce qui est ajouté chez Frappe

Quatre champs personnalisés sur `CRM Lead` : `nodeos_couleur`, `nodeos_adresse`,
`nodeos_code_postal`, `nodeos_ville` (`launcher/src/config/crm-champs.ts`).

⚠️  **Un champ absent fait échouer toute la liste des pistes** (Frappe répond
« Field not permitted in query »). Ils sont donc facultatifs partout :

| | |
|---|---|
| Espace neuf | posés au provisionnement (`provision_tenant`) |
| Espace existant | posés à la première ouverture du CRM (`POST /api/crm/champs`), et d'un coup sur tous les sites le jour de la livraison |
| Champ manquant quand même | la liste se relit sans eux ; la carte dit qu'elle n'est pas prête |

Vérifier un site : `Custom Field` où `dt = CRM Lead` et `fieldname like nodeos_%`
— quatre lignes.

**La position n'est pas un champ de la piste.** L'écrire aurait changé sa date
de modification, donc « Dernier échange » et l'ordre de la liste.

## D'où viennent les points

1. L'écran lit les pistes chez Frappe, avec les droits de la personne.
2. Il envoie leurs **adresses seules** à `POST /api/crm/positions` — pas un nom.
3. Le serveur rend ce qu'il connaît (`positions_adresses`, migration 074) et
   demande le reste au service de géocodage de l'IGN, vingt-quatre adresses
   nouvelles par appel. L'écran redemande tant qu'il en reste.

Ce que la base garde : une **empreinte** de l'adresse (SHA-256, mêlée à
l'identifiant de l'entreprise), la précision, deux coordonnées. Pas l'adresse.
Une ligne qui n'a plus été demandée depuis 13 mois est détruite par
`ops/purger-donnees-perimees.sh` (`POSITIONS_MOIS`).

Trois précisions :

| | |
|---|---|
| `adresse` | le service a reconnu la rue (note ≥ 0,7, bon code postal) |
| `commune` | rue non reconnue ou absente : le point est au centre de la ville, et l'écran le dit |
| `introuvable` | rien de sûr ; redemandée au bout de 30 jours |

Jamais un point au hasard : une rue sans ville n'est pas envoyée, et une
commune dont le nom existe plusieurs fois n'est pas placée sans code postal.

## La carte elle-même

Deux cartes, dont une seule s'affiche :

| | |
|---|---|
| **La carte dessinée** (`carte-vectorielle.tsx`) | Le « Plan IGN » en tracés, dessiné par le navigateur avec MapLibre GL (bibliothèque libre, version figée dans `package.json`) : zoom continu, élan au lâcher, texte net à toute échelle. C'est elle qui s'ouvre. |
| **La carte en images** (`carte.tsx`) | La première version : des images de 256 pixels, un niveau à la fois. Elle ne s'ouvre que si l'autre ne le peut pas — poste sans WebGL, bibliothèque ou style qui n'arrivent pas en douze secondes. Jamais un cadre vide. |

Les pistes y sont des **ronds** (`lib/carte/ronds.ts`) : un point seul est une
pastille de sa couleur ; plusieurs trop proches forment un anneau, qui dit de
quels états le groupe est fait, avec leur nombre. Toucher un anneau l'ouvre
(la carte s'approche) ; s'il réunit des pistes au même endroit — même adresse,
ou centre de la même commune — il donne leur liste.

⚠️  **Chaque piste est dans un rond, et un seul.** La première écriture en
comptait certaines deux fois (121 ronds pour 119 pistes, vu à l'écran) : c'est
un essai, désormais, à tous les niveaux de zoom.

La carte prend **toute la hauteur de l'écran** : la page ne défile plus sous la
molette. Ses hauteurs se déduisent du gabarit du CRM (`app/crm/layout.tsx`) et
sont écrites en tête de `carte-pistes.tsx` ; un gabarit qui change les fait
mentir, et un essai le dit.

## Le service de l'IGN

Géoplateforme, sans clé ni compte — relevé le 12/10/2026 :

- fond dessiné : le style
  `https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/attenue.json`,
  ses polices et ses pictogrammes, puis les tuiles
  `https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf`, niveaux 0 à 18.
  Chargé **par le navigateur** de la personne, sans l'adresse de la page ;
- fond en images (repli) : `https://data.geopf.fr/wmts`, couche
  `GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2`, grille `PM`, niveaux 0 à 19. Chargé
  **par le navigateur** aussi ;
- géocodage : `https://data.geopf.fr/geocodage/search`, 50 requêtes par seconde
  et par adresse IP, refus 429 pendant 5 secondes au-delà. Appelé **par notre
  serveur**.

⚠️  **Le service de tuiles se trompe par moments.** Le 12/10/2026 vers 9 h
(temps universel), il a répondu 400 « Layer PLAN.IGN unknown » à des tuiles qui
existent — treize refus relevés en quelques minutes, la même tuile acceptée
l'instant d'après —, puis plus aucun sur 390 demandes un quart d'heure plus
tard. Ce refus arrive avec 21 jours de conservation. La carte redemande donc
une tuile refusée, trois fois au plus, sans relire ce que le navigateur a gardé
(`chargerLaTuile`, dans `lib/carte/fond.ts`). Un 404 — la mer, un pays voisin —
n'est pas redemandé. **La carte en images n'a pas cette reprise** : une image
refusée y laisse un carré vide jusqu'au prochain déplacement.

Les deux sont dits dans la politique de confidentialité et dans la liste des
sous-traitants. Si le service sature, la carte montre ce qu'elle a et dit
d'actualiser plus tard ; rien n'est noté « introuvable » à tort.

La route `/api/crm/positions` ne rend **jamais 429** (une personne qui ouvre la
carte se ferait bannir par fail2ban) : au-delà de 120 appels au service en dix
minutes pour une entreprise, elle rend « reportée ».

## Ce qui n'y est pas

- Les entreprises du carnet créées sans piste, et les affaires : la carte montre
  les pistes (une piste convertie y reste, à l'état « Convertie »).
- Les adresses hors de France : le service ne couvre que la France.
- Au-delà de 5 000 pistes, seules les 5 000 premières sont sur la carte, et
  l'écran le dit.

## Où c'est écrit

| | |
|---|---|
| Les champs et les couleurs | `launcher/src/config/crm-champs.ts` |
| Ce qu'on croit d'une réponse de l'IGN | `launcher/src/lib/crm/position.ts` |
| L'appel au service, le cache | `launcher/src/lib/crm/geocodage.ts`, `positions.ts` |
| Quelles pistes, de quelle couleur | `launcher/src/lib/crm/carte.ts` |
| La géométrie de la carte | `launcher/src/lib/carte/mercator.ts` |
| Les ronds : qui se rassemble, ce qu'ils montrent, le cadrage | `launcher/src/lib/carte/ronds.ts` |
| Le fond de l'IGN, et le chargeur de tuiles qui insiste | `launcher/src/lib/carte/fond.ts` |
| La carte dessinée, la carte en images | `launcher/src/components/carte/carte-vectorielle.tsx`, `carte.tsx` |
| L'écran : légende, tiroir, ce qui n'est pas sur la carte | `launcher/src/components/crm/carte-pistes.tsx` |

Essais : `cd launcher && npm test` (`carte-ronds`, `carte-mercator`,
`crm-carte`) ; sur une vraie base : `ESSAIS=positions ./ops/essai-connecteurs.sh`.
La planche de design (`/admin/design`) montre la carte avec 130 pistes
inventées.

Ce qu'aucun essai automatique ne voit : le dessin lui-même. Il a été regardé
dans un navigateur sans fenêtre (ordinateur, tablette, téléphone, sans WebGL),
jamais sur un espace connecté — voir « Ce qui n'a pas été vu », ci-dessous.

## Ce qui n'a pas été vu

- La carte sur un vrai espace, avec de vraies pistes : la planche et une page
  d'essai locale seulement.
- Un vrai téléphone : les gestes au doigt ont été simulés.
- Un poste lent : la fluidité a été mesurée sur un Mac récent (60 images par
  seconde avec 5 000 pistes).
