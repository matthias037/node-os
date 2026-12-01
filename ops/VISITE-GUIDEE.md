# Visites guidées

L'écran se floute, sauf ce qu'on montre. Quinze visites :

- **le tour de l'accueil**, à la première connexion : cinq bulles, on regarde ;
- **une visite par logiciel**, à sa première ouverture ;
- **la visite de l'assistant**, dans les quatre logiciels de gestion, à la
  venue suivante : comment lui donner un fichier Excel, avec un vrai classeur
  d'exemple (ajoutée le 12/10/2026 — **préparée, pas encore livrée**).

| Logiciel | Visite | Ce qu'elle fait faire |
|---|---|---|
| CRM | `crm-premiere-piste` | créer une vraie piste |
| Gestion | `erp-premier-client` | créer un vrai client |
| RH | `rh-premier-salarie` | ouvrir la fiche d'un salarié — **sans l'enregistrer** |
| Projets | `gantt-premier-projet` | créer un vrai projet |
| Messagerie | `mail-courrier` | rien : on regarde |
| Conversation IA | `conversation-assistant` | rien : on regarde |
| Sessions IA | `sessions-enregistrer` | ouvrir « Nouvel enregistrement », sans rien enregistrer |
| Autopilot | `autopilot-collegue` | rien : on regarde |
| MarketSeek | `marketseek-etude` | ouvrir « Nouvelle étude », **sans la lancer** |
| Growth Engine | `growth-sequence` | ouvrir « Nouvelle séquence », **sans l'activer** |

Dans les quatre logiciels de gestion, c'est le vrai clic qui fait avancer, et ce
qui est créé est réel. Dans les six autres, **aucune visite ne dépense un crédit
ni n'envoie un message** : au plus un clic, sur un bouton « Nouveau… », et la
bulle écrit que rien n'est lancé. Un test le garde.

## L'assistant de chaque logiciel, avec un Excel concret

Demande du 12/10/2026 : « il faudrait que la visite guidée montre comment
utiliser l'agent IA de chaque logiciel avec un Excel concret ».

| Logiciel | Visite | Le fichier d'exemple | Ce qu'on fait écrire |
|---|---|---|---|
| CRM | `crm-assistant` | `exemple-prospects.xlsx` — 8 prospects | « Importe en pistes le tableau que je joins » |
| Gestion | `erp-assistant` | `exemple-tarif.xlsx` — 8 articles | « Crée les articles du tableau que je joins » |
| Projets | `gantt-assistant` | `exemple-chantier.xlsx` — 8 tâches datées | « Crée les tâches du tableau que je joins » |
| RH | `rh-assistant` | aucun | « Qui est absent cette semaine ? » |

Quatre bulles : le bouton de l'assistant (le seul clic — il ouvre le panneau),
le trombone avec **les trois premières lignes du classeur d'exemple et un lien
pour le télécharger**, la saisie avec la demande à écrire, le prix d'une étape.

- **Elle montre, elle ne fait rien faire.** Rien n'est joint, rien n'est écrit,
  rien n'est envoyé : une demande à l'assistant coûte des crédits. Le lien de
  la bulle télécharge le fichier ; c'est la personne qui le donnera à
  l'assistant, si elle veut.
- **Elle se propose à tout le monde**, y compris à ceux qui ont déjà suivi la
  première visite du logiciel : c'est une AUTRE visite, sous un autre nom. Mais
  jamais coup sur coup — elle attend la venue suivante dans le logiciel.
- **« Visite guidée »**, sous « Tous mes logiciels », déplie les deux titres :
  on revoit celle qu'on veut.
- **Le RH n'a pas de fichier** : l'assistant n'ajoute pas de salariés depuis un
  tableur (un salarié engage une personne — l'outil d'import le refuse). Sa
  visite montre une question.
- **Un panneau déjà ouvert** ne fait pas échouer la visite : l'étape du bouton
  est passée au bout de deux secondes.

### Les fichiers d'exemple

`launcher/public/exemples/`, servis à tout le monde. Leur contenu est écrit une
fois, dans `launcher/src/config/exemples-visite.ts` ; les classeurs en sont
fabriqués par :

```bash
cd launcher && node --import ./tests/resolution.mjs scripts/fabriquer-exemples.mts
```

Un essai relit chaque classeur avec le lecteur de l'assistant et le compare à
ce module et à ce que la bulle montre.

⚠️  **Tout y est inventé, et rien ne peut joindre quelqu'un** : des adresses
e-mail en `.example` (un domaine réservé, qui ne peut pas exister), **aucun
numéro de téléphone** (les tranches réservées à la fiction n'ont pas pu être
confirmées à la source), aucune rue, aucun SIREN. Un nom d'entreprise inventé
peut avoir un homonyme réel : c'est pourquoi rien d'autre n'y est plausible.
Importés pour de bon, ce sont huit fiches à supprimer ensuite.

Une étape peut porter une explication de plus (l'ampoule), sur les fonctions
qui ne se devinent pas.

## À qui elles se proposent

**À chaque personne, chaque visite, une fois** — nouveaux comptes comme anciens.

| | |
|---|---|
| Proposée d'office | à la première ouverture de l'écran, une seule fois |
| Passer | « Pas maintenant », la croix, ou Échap — elle ne sera plus proposée |
| Refaire | le bouton **« Visite guidée »** : sous « Tous mes logiciels » dans chaque logiciel, en haut de la Messagerie, et dans le menu en haut à droite pour l'accueil |
| Par une adresse | l'adresse du logiciel suivie de `?visite=<nom>`, par exemple `https://<espace>.node-os.fr/erp?visite=erp-premier-client` |

Refaire une visite n'efface rien : ce qui a été suivi reste suivi.

Une visite ne se propose pas si l'écran n'a pas son premier repère — un salarié
qui n'a pas le droit de créer un client ne voit pas « Créez votre premier
client ».

## Ouvrir

Réglage `VISITES_GUIDEES_ESPACES` du `.env` du serveur, même grammaire que les
autres ouvertures :

| Valeur | Effet |
|---|---|
| vide | fermées à tous : rien ne se propose, le bouton n'existe pas |
| `id, id` | ouvertes à ces entreprises (leur identifiant) |
| `*` | ouvertes à tous |

Après un changement : `docker compose -f docker-compose.prod.yml up -d --no-deps launcher`.

## Ce qui a été vu, et ce qui ne l'a pas été

Le moteur — voile, bulle, clic, saisie, explication — a été regardé sur la
planche de design (`/admin/design`, section « Visite guidée »), sur un décor.
Les quatre visites de l'assistant ont été jouées jusqu'au bout dans un
navigateur sans fenêtre, sur le VRAI panneau posé dans le gabarit du CRM —
ordinateur, tablette, téléphone, panneau déjà ouvert — mais sans session :
l'assistant n'y répond pas.
Les repères de chaque écran sont gardés par un test : une cible qu'aucun écran
ne pose fait échouer `npm test`.

**Aucune des quinze visites n'a été suivie sur un vrai écran connecté.** À faire
une fois, dans un espace où elles sont ouvertes :

1. Ouvrir l'accueil : « Le tour de votre espace » doit apparaître. « Commencer »,
   puis « Suivant » cinq fois. Chaque fois, la zone montrée est nette et le
   reste flou.
2. Menu en haut à droite → « Visite guidée » : elle repart.
3. Ouvrir la Gestion : « Créer un client » se propose. « Commencer » : la liste
   des clients s'ouvre, « Nouveau client » est entouré. Le cliquer, écrire un
   nom, « Suivant », puis « Enregistrer ». « C'est fait » ne doit apparaître
   **qu'une fois la fiche ouverte**.
4. Même essai avec un champ obligatoire vidé : « C'est fait » ne doit **pas**
   apparaître.
5. Revenir dans la Gestion : la visite ne se repropose plus. « Visite guidée »,
   sous « Tous mes logiciels », la relance.
6. Chacun des neuf autres logiciels, de la même façon. Dans MarketSeek et Growth
   Engine, vérifier qu'à la fin **rien n'est lancé**.
7. Sur un téléphone : le tour de l'accueil (la barre montrée est celle du bas).
8. Revenir dans le CRM après y avoir suivi « Créer une piste » : « Un Excel
   devient des pistes » se propose. Le bouton de l'assistant est entouré ; le
   cliquer ; la bulle du trombone montre trois lignes de `exemple-prospects.xlsx`.
   « Télécharger l'exemple » doit enregistrer le fichier **sans rien joindre**
   au panneau. À la fin : aucun fichier joint, rien d'écrit, aucun crédit débité.
9. Pour de vrai, ensuite, hors visite : donner le fichier téléchargé à
   l'assistant avec la demande de la bulle. Il doit proposer huit fiches et
   attendre l'accord. **Cet essai-là coûte des crédits et n'a jamais été fait**
   — ni pour les prospects, ni pour le tarif, ni pour le chantier.

## Où c'est écrit

| | |
|---|---|
| Les visites et leurs textes | `launcher/src/config/visites.ts` |
| Les fichiers d'exemple | `launcher/src/config/exemples-visite.ts`, `launcher/public/exemples/`, `launcher/scripts/fabriquer-exemples.mts` |
| Les repères de l'assistant | `launcher/src/components/ia/copilote.tsx` (`copilote-bouton`, `-joindre`, `-saisie`, `-cout`) |
| Le calcul (quelle visite, voile, bulle) | `launcher/src/lib/visites/parcours.ts` |
| L'écran | `launcher/src/components/visite/visite-guidee.tsx` |
| Le bouton pour la refaire | `launcher/src/components/visite/bouton-visite.tsx` |
| Ce que chacun a vu | table `visites_guidees` (migration 072), `launcher/src/lib/visites/suivi.ts` |

Une étape montre un élément par son attribut `data-visite`. Ajouter une visite,
c'est poser ce repère sur l'écran et l'écrire dans la configuration.

⚠️  Le nom d'une visite ne change jamais : c'est lui que la base garde. Le
renommer la reproposerait à tous ceux qui l'ont déjà suivie.

Essais : `cd launcher && npm test` ; sur une vraie base :
`ESSAIS=visites ./ops/essai-connecteurs.sh`.
