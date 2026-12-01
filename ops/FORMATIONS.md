# Les formations : apprendre en faisant

Demandé par le propriétaire le 19/10/2026 : « que les visites guidées et l'accompagnement à l'ouverture du compte soient directement accessibles depuis l'onglet Formations », et « refaire [les formations] pour avoir une meilleure performance de formation et de meilleures informations, avec de vrais exercices ».

## Ce qui a changé

| | Avant | Maintenant |
|---|---|---|
| Visites guidées | se proposaient d'elles-mêmes, seulement là où `VISITES_GUIDEES_ESPACES` les ouvre | aussi lançables d'un clic depuis Formations, « Apprendre en faisant », partout |
| Accompagnement | dans la fenêtre en bas à droite et dans le menu du compte | aussi une carte dans Formations : son avancée et « Reprendre l'accompagnement » (Dirigeant) |
| Exercices | des « À vous » à lire, des cases à cocher soi-même | des **exercices dans le vrai logiciel**, vérifiés dans les données |
| Au fil du cours | du texte | des **questions éclair**, corrigées aussitôt |
| Examen | 86 bonnes réponses sur 100 étaient la 2e | la bonne réponse change de place (un test l'impose) ; des situations, pas des définitions |
| Validée | examen réussi | examen réussi **et** exercices faits |
| Libellés | souvent ceux d'une ancienne version | ceux des écrans, relevés dans le code |

## Un exercice

Une consigne (« Créez la piste d'un vrai prospect »), puis trois gestes :

- **Montrez-moi** : le guide de l'accompagnement joue sur le vrai écran (voile, bulle, geste par geste). À la dernière bulle, il ramène à l'étape de la formation.
- **Ouvrir l'écran** : le même écran, dans un nouvel onglet.
- **Vérifier** : on regarde dans les données. La fiche doit exister, avoir été créée **par la personne**, et **depuis l'ouverture de l'exercice**. De retour de « Montrez-moi », l'exercice se vérifie seul.

Pour une fiche du logiciel de gestion, on compte les fiches de ce type dont la personne est l'auteur (`owner`), créées depuis l'ouverture moins trois heures. Ces trois heures couvrent l'écart entre l'heure de Paris, où Frappe date ses fiches, et l'heure UTC. Pour le reste (une boîte raccordée, un créneau, une conversation avec un assistant), on compte la ligne de la base de NØDE OS, à son nom, datée d'après l'ouverture. Voir `lib/formations/exercices.ts`.

**Jamais de fiction comptable.** Un exercice de facturation porte sur une vraie pièce, ou s'arrête au brouillon : une facture validée ne se supprime plus. Un test l'impose.

## Vu sur de vrais écrans (19/10/2026)

Le vrai launcher, une base jetable migrée jusqu'à 091, un Frappe simulé, un navigateur :

- **Les 20 cours** s'ouvrent sans erreur : 47 exercices en tout.
  - MarketSeek n'en a pas : la seule action vérifiable y coûte 60 crédits.
- **« Apprendre en faisant »** : la carte de l'accompagnement et les 12 visites, sur ordinateur et sur téléphone.
- **Un exercice de bout en bout** :
  - « Vérifier » répond d'abord « Pas encore » ;
  - « Montrez-moi » guide la création de l'affaire ;
  - le guide ramène à l'étape de la formation ;
  - l'exercice se vérifie seul : « Fait · 1 affaire ouverte ».
- **Deux défauts trouvés, et corrigés** :
  - l'exercice ne se vérifiait pas au retour ;
  - la fenêtre de l'accompagnement couvrait le cours (elle se replie désormais en pastille sur les Formations).

## Ce qui est gardé

La table `cours_exercices` (migration **091**) : une ligne par personne, par cours et par exercice. Elle contient :
- l'heure d'ouverture ;
- l'heure où l'exercice a été constaté fait ;
- ce qui a été vu (« 1 piste créée »).

Rien de ce que la personne a saisi dans ses logiciels n'y est copié. La RLS est forcée et il n'y a pas de DELETE. L'exploitation et la sauvegarde la lisent, comme la progression des cours. La ligne part avec la personne.

Une formation est **validée** (`course_progress.completed_at`) quand son examen est réussi ET que tous ses exercices sont faits. Une validation acquise ne se reprend jamais : les formations validées avant le 19/10/2026 le restent.

## Mise en production

```
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate up
docker compose -f docker-compose.prod.yml up -d --build --no-deps launcher
```

Aucun réglage à ajouter : les formations sont ouvertes à tous. La carte de l'accompagnement ne s'affiche que là où `ACCOMPAGNEMENT_ESPACES` l'ouvre.

## Où c'est écrit

| | |
|---|---|
| Les cours | `launcher/src/config/courses/*.ts` (modèle : `crm-course.ts`) |
| Les blocs `exercice` et `question` | `launcher/src/config/courses/types.ts` |
| La vérification | `launcher/src/lib/formations/exercices.ts` |
| L'avancée et la validation | `launcher/src/lib/formations/suivi.ts`, migration 091 |
| Les routes | `api/ia/cours/exercice`, `api/ia/cours/progress` |
| Le lecteur, l'exercice, la question | `launcher/src/components/ia/cours/` |
| « Apprendre en faisant », le lanceur de guides | `launcher/src/components/formations/` (le lanceur est monté dans `app/layout.tsx`) |

Essais :
- `cd launcher && npm test` (`tests/formation.test.mts`, `tests/formations-exercices.test.mts`) ;
- sur une vraie base : `ESSAIS=formations ./ops/essai-connecteurs.sh`.
