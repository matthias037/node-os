# « Compléter » une piste ou une entreprise depuis le registre

Sur la fiche d'une **piste** et d'une **entreprise** du CRM, un bandeau
« Registre des entreprises » : ce que le registre de l'État dit de cette
entreprise — son activité, son effectif, son chiffre d'affaires, qui la dirige,
où elle est — et un bouton pour le recopier sur la fiche. Livré le 12/10/2026,
avec les marchés publics (`ops/MARCHES-PUBLICS.md`).

| Geste | Ce qu'il fait |
|---|---|
| **Compléter** | cherche l'entreprise au registre et affiche sa fiche. Gratuit, sans modèle. Rien n'est demandé au registre tant qu'on n'a pas cliqué : ouvrir une fiche n'envoie le nom de personne nulle part |
| **Ajouter à la fiche** | remplit les champs que personne n'a remplis (effectif, chiffre d'affaires, adresse) et, sur une piste, dépose une note « Registre des entreprises ». L'écran dit AVANT le clic ce qui sera écrit, et après ce qui l'a été |
| **Ce n'est pas elle** | revient au choix, avec un champ pour chercher un autre nom ou un SIREN |

## D'où viennent les données

Du **registre des entreprises** de l'État, par l'« API Recherche d'entreprises »
(`https://recherche-entreprises.api.gouv.fr/search`). Relevé le 12/10/2026 :

| | |
|---|---|
| Clé | aucune : le service est ouvert |
| Bornes | 7 demandes par seconde par adresse, 30 pour tout un hébergeur : un refus est possible depuis un serveur partagé. L'écran dit alors « le registre ne répond pas », jamais « aucune entreprise » |
| Ce qu'on demande | `minimal=true`, `include=siege,dirigeants,finances`, cinq résultats |
| Ce qu'on ne demande PAS | `complements` : c'est là que le registre range les **élus** d'une collectivité, avec leur année de naissance. Ce qu'on n'a pas reçu ne peut pas fuir. La fiche d'un acheteur public (`ops/MARCHES-PUBLICS.md`) ne demande, elle, que le siège |
| Qui appelle | NOTRE serveur (`GET /api/crm/registre`) : le registre ne voit ni l'adresse de la personne, ni son nom, ni son entreprise |

## Comment l'entreprise est retrouvée

1. **Par le SIREN d'une note**, quand la piste en porte une qui le dit
   (« SIREN : 123 456 789 » — les listes importées l'écrivent). Avec lui, pas
   d'homonyme : la fiche s'affiche directement.
2. Sinon **par le nom de l'entreprise** de la fiche, dans le code postal de la
   piste si elle en a un.
3. Sans résultat dans ce code postal, la recherche repart **sans lui** : le
   registre filtre sur les établissements, et l'adresse saisie n'en est pas
   toujours un.
4. Une seule entreprise : sa fiche. Plusieurs : on choisit — celles qui sont
   **en activité d'abord**, la commune avant l'activité. Aucune : un champ pour
   écrire un autre nom, ou un SIREN.

⚠️  Le nom d'une PERSONNE ne part jamais au registre : une piste sans nom
d'entreprise ne cherche rien, et demande ce nom.

⚠️  Interrogé avec neuf chiffres qu'il ne connaît pas, le registre cherche un
nom et rend autre chose : pour un SIREN, seule l'entreprise qui le porte est
gardée.

## Ce qui est affiché

- quatre tuiles au plus : **activité** (libellé officiel et code), **effectif**
  (la tranche et l'année où elle a été relevée — souvent deux ans plus tôt),
  **chiffre d'affaires** (le dernier publié, avec son année), **création** ;
- **trois dirigeants au plus** : un prénom, un nom, une qualité. Ceux qui
  mènent l'entreprise (gérant, président, directeur général, liquidateur)
  passent devant les administrateurs ;
- l'adresse du siège, le SIREN, et un lien vers sa fiche officielle
  (`annuaire-entreprises.data.gouv.fr`) ;
- « Le registre la dit cessée », en rouge, quand c'est le cas.

Ce qui n'est **jamais** lu : l'année et le mois de naissance d'un dirigeant, sa
nationalité ; les commissaires aux comptes (ils contrôlent l'entreprise, ils ne
la dirigent pas) ; les dirigeants d'un organisme de droit public (ce seraient
ses élus) ; ceux d'une entreprise qui a refusé la diffusion de ses données.

## Ce qui est écrit sur la fiche

| | Règle |
|---|---|
| **Effectif** | la tranche du registre, rangée dans une des six cases du CRM (tableau plus bas). Écrite si le champ est vide **ou s'il porte « 1 à 10 »** ; tout autre choix est gardé |
| **Chiffre d'affaires annuel** | le dernier chiffre publié, s'il est positif. Écrit si le champ est vide ou à zéro ; un autre montant est gardé |
| **Adresse, code postal, ville** (pistes) | entière sur une piste sans adresse ; complétée (la rue, la ville) quand la piste est dans la **même commune** ; intouchée ailleurs — mêler sa ville à la rue du siège ferait une adresse qui n'existe pas. Elle place la piste sur la carte (`ops/CARTE-CRM.md`) |
| **Note** (pistes) | « Registre des entreprises » : une ligne par fait — activité et code, forme, effectif, chiffre d'affaires, création, dirigeants, adresse, SIREN, source et date de lecture. Un second clic la **met à jour**, il ne la redouble pas |

Ce qui n'est **pas touché** : le **secteur** (c'est un rangement que l'équipe
fait à la main ; le libellé officiel irait se poser à côté de ses mots), le nom
du contact, celui de l'entreprise, le site web. Une entreprise du carnet ne
reçoit que l'effectif et le chiffre d'affaires : elle n'a ni adresse ni notes
dans nos écrans.

| Tranche du registre | Case du CRM |
|---|---|
| 1 ou 2, 3 à 5, 6 à 9 salariés | 1 à 10 |
| 10 à 19, 20 à 49 | 11 à 50 |
| 50 à 99, 100 à 199 | 51 à 200 |
| 200 à 249, 250 à 499 | 201 à 500 |
| 500 à 999 | 501 à 1 000 |
| 1 000 et plus | Plus de 1 000 |
| « 0 salarié », « sans salarié déclaré », inconnue | rien n'est écrit |

Trois tranches chevauchent une borne d'une unité (dix, deux cents, cinq cents
salariés tout juste) : la note garde, elle, les mots exacts du registre.

La note est lue par la **recherche par métier** de l'assistant
(`lib/atelier/activite.ts`) : sa ligne « Activité : … » y dit le métier ;
« Dirigeant », « Adresse », « SIREN », « Source » y sont écartées — un gérant
nommé CHARPENTIER n'est pas un charpentier. Un essai tient les deux d'accord.

## Ce que les vrais services ont montré (12/10/2026)

Mesuré sur le registre (une centaine d'entreprises du Calvados, de la Manche et
de l'Orne, douze organismes publics) et sur un vrai Frappe 15 :

- **Un chiffre d'affaires de « 0 » n'est pas zéro euro.** Trois entreprises sur
  neuf qui publient leurs comptes portaient `ca: 0` à côté d'un résultat net de
  77 674 € ou de 220 371 € : leur compte de résultat n'est pas public. Seul un
  chiffre positif est retenu.
- **« NN » n'est pas une tranche d'effectif** : « unité non employeuse, ou
  présumée telle faute de déclaration ». Plus d'une petite entreprise sur deux
  la porte. L'écran dit « sans salarié déclaré », et n'écrit rien dans le
  champ.
- **Les commissaires aux comptes sont rangés parmi les dirigeants**, comme les
  administrateurs et les représentants des salariés.
- **Frappe pose « 1 à 10 » sur toute fiche neuve.** L'effectif est une liste
  SANS ligne vide : son premier choix est donné d'office à toute piste et toute
  entreprise créées sans le préciser — une liste importée le porte sur toutes
  ses lignes. Rien ne le distingue d'un choix : il est traité comme un champ
  vide. Sans cette règle, l'effectif n'aurait jamais été rempli.
- **Frappe ne rend que les champs qu'on lui demande**, et une fiche lue par
  l'API ne rend pas ses champs vides. Le nom d'une note est donc demandé, pas
  supposé ; et c'est en demandant un champ d'adresse qu'on sait si le site le
  porte.
- **Le code postal filtre sur les établissements**, pas sur le siège : une
  entreprise cherchée à Lille peut avoir son siège à Marcq-en-Barœul.
- **Un siège sur plusieurs numéros** s'écrit « 59-61 RUE … » : les deux sont
  gardés.
- Les organismes de droit public (commune, département, région,
  intercommunalité, chambre consulaire) ne rendent **aucun** dirigeant quand on
  ne demande pas `complements`.
- **Les libellés du registre pèsent 60 Ko**, et un écran les embarque dès qu'il
  prend une FONCTION dans `fiche.ts` ou `candidat.ts` — vu dans la construction
  de production, où le bandeau pesait 76 Ko. Les écrans n'en prennent que les
  types ; leurs outils sont dans `siren.ts` et `termes.ts`. Un essai suit les
  imports de chaque écran et refuse que les tables en soient atteintes.

## Ce qui est gardé

Chez nous : **rien** — ni les termes cherchés, ni la réponse du registre, ni en
base, ni en mémoire, ni au journal. Ce que la personne recopie va dans SON CRM,
avec ses droits, depuis son navigateur.

⚠️  Écrire un champ sur une piste change sa date de dernière modification —
celle que la liste affiche sous « Dernier échange ». C'est le cas de toute
modification faite à la main ; un second clic qui n'a plus rien à écrire ne la
touche pas (vérifié).

## Ouvrir

Le même réglage que les marchés publics : `MARCHES_PUBLICS_ESPACES`
(`ops/MARCHES-PUBLICS.md`, « Ouvrir »). « Compléter » a été demandé et livré
avec eux, pour l'espace du propriétaire d'abord : un seul réglage ouvre les
deux. Là où il est fermé, le bandeau n'existe pas et la route répond
« introuvable ».

**En production : ouvert à tous les espaces depuis le 12/10/2026 (17:41 UTC)**,
à la demande du propriétaire.

## Ce qui a été vu, et ce qui ne l'a pas été

| | |
|---|---|
| L'écran, ses quatorze états, bureau et téléphone | **vu**, sur la planche de charte (`/admin/design`, « CRM — « Compléter » une piste depuis le registre »), avec des entreprises inventées |
| Le registre, par le vrai code | **vu** : 64 entreprises réelles relues sans anomalie, depuis le poste de développement |
| Les écritures chez Frappe | **vues** sur le Frappe du poste (`./ops/essai-marches-frappe.sh`) : effectif, chiffre d'affaires, adresse, note créée puis mise à jour, saisie gardée, les six choix d'effectif acceptés — avec le compte de SERVICE |
| Le bandeau dans un espace connecté, avec les droits d'une personne | **pas vu** : personne ne s'est connecté pour le faire — ni dans l'espace du propriétaire, ni dans celui d'un autre client |
| Le registre appelé depuis le SERVEUR de production | **vu une fois**, à la livraison (12/10/2026) : 200, sans les compléments. Son hébergeur partage une borne de 30 demandes par seconde avec d'autres : un refus reste possible, et s'afficherait « le registre ne répond pas » |

## Où c'est écrit

| | |
|---|---|
| `launcher/src/lib/registre/fiche.ts` | la fiche d'une entreprise au registre (aucune personne) |
| `launcher/src/lib/registre/siren.ts`, `termes.ts` | ce que les ÉCRANS prennent du registre sans tirer ses tables : le SIREN d'un identifiant, les bornes d'une recherche |
| `launcher/src/lib/registre/dirigeants.ts` | les dirigeants : ce qu'on en lit, et pourquoi ici seulement |
| `launcher/src/lib/registre/candidat.ts` | une entreprise proposée : rue, case d'effectif, chiffre d'affaires |
| `launcher/src/lib/registre/registre.ts` | les deux appels au registre — les seuls du logiciel |
| `launcher/src/lib/registre/completer.ts` | ce qu'on cherche, ce qu'on écrit, la note, ce que l'écran dit |
| `launcher/src/lib/registre/gestes.ts` | les gestes du navigateur : chercher, relire le SIREN d'une note, ajouter |
| `launcher/src/app/api/crm/registre/route.ts` | la route |
| `launcher/src/components/crm/registre-de-la-fiche.tsx` | le bandeau |
| `launcher/src/components/crm/fiche.tsx` | où il est monté (pistes, entreprises) |
| `launcher/tests/registre-completer.test.mts` | les essais |
| `launcher/scripts/essai-marches-frappe.mts`, `ops/essai-marches-frappe.sh` | l'essai sur un vrai Frappe |

```bash
cd "chemin/vers/node-os/launcher" && npm test
```

```bash
cd "chemin/vers/node-os" && ./ops/essai-marches-frappe.sh
```
