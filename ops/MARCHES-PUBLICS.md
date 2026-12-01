# Les marchés publics du CRM

« Marchés publics », dans le menu du CRM (`/crm/marches`) : les appels d'offres
ouverts, triés d'après le métier de l'entreprise. Livré le 12/10/2026 ; le
dossier d'un marché, les étapes de la réponse, puis l'acheteur et son contact,
le même jour.

| Geste | Ce qu'il fait |
|---|---|
| **Ouvrir le dossier** | la page d'un marché (`/crm/marches/<numéro>`) : tout ce que l'avis dit, rangé — montant, durée, lots, critères et leurs poids, pièces à remettre, règles du jeu, où télécharger le dossier de consultation, où déposer, l'acheteur et le contact qu'il publie. Gratuit, sans modèle |
| **Suivre** | crée une affaire dans le CRM : l'acheteur (inscrit au carnet s'il n'y est pas), l'état « Qualification », l'échéance posée sur la date limite de réponse, une note avec le lien vers l'avis — et **les étapes de la réponse**, une relance chacune, datées à rebours de la date limite |
| **L'acheteur** (un volet du dossier) | sa fiche au registre des entreprises — forme, effectif, année de création — et **les marchés qu'il a attribués depuis trois ans** : à qui, à quel prix, contre combien d'offres. Lu quand on déplie le volet. Gratuit, sans modèle |
| **Ajouter à mes interlocuteurs** | recopie le contact que l'acheteur publie dans l'avis dans le carnet de l'entreprise, et le rattache à l'affaire si le marché est suivi |
| **Écrire** (un volet du dossier) | l'assistant rédige le **brouillon** d'un e-mail : une question à l'acheteur, une demande de visite, de prix, une proposition de réponse commune, une demande des motifs d'un rejet, une relance. **1 crédit**, remboursé si rien n'est rendu. Le brouillon s'ouvre dans la messagerie : rien ne part tout seul |
| **Qui gagne** (un onglet de la liste) | les entreprises le plus souvent retenues depuis deux ans sur les marchés de VOS métiers, dans VOTRE zone, et les derniers résultats publiés. Lu quand on ouvre l'onglet. Gratuit, sans modèle |
| **La pastille du menu** (là où la veille est ouverte) | le nombre de marchés parus depuis votre dernière visite, et de marchés suivis qui ont bougé. Elle retombe à zéro quand vous ouvrez la liste. Aucun e-mail |
| **L'affaire suit les rectificatifs** (là où la veille est ouverte) | quand l'acheteur change la date limite d'un marché suivi, l'échéance de l'affaire et ses relances pas encore faites sont recalées, et une note dit ce qui a changé — voir « La veille » |
| **Écarter** | « pas pour nous » : l'annonce disparaît de la liste de toute l'équipe, et se retrouve sous « Écartés » |
| **Résumer** | l'assistant lit l'avis et rend ses rubriques (lots, jugement des offres, pièces à remettre, dates…). **2 crédits**, remboursés si rien n'est rendu. Compter 10 à 40 secondes : l'écran le dit |

## D'où viennent les annonces

Du **BOAMP** (Bulletin officiel des annonces de marchés publics), par le portail
de données ouvertes de la DILA. Relevé le 12/10/2026 :

| | |
|---|---|
| Adresse | `https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records` |
| Clé | aucune ; « L'API BOAMP est utilisable gratuitement » ([boamp.fr](https://www.boamp.fr/pages/api-boamp/)) |
| Licence | licence ouverte (`fr-lo`, [data.gouv.fr](https://www.data.gouv.fr/fr/datasets/boamp/)) ; l'écran cite la source et l'heure de lecture |
| Fraîcheur | des annonces chaque jour (57 le 12/10 à midi, 300 à 560 par jour ouvré) |
| Bornes | 100 lignes par appel ; un quota journalier **partagé** entre tous les appelants anonymes |
| État | la page de l'API la dit « en version bêta » |

Ce jour-là : 7 652 avis ouverts, dont 131 dans le Calvados.

**Notre serveur seul** parle au portail (`launcher/src/lib/marches/boamp.ts`).
Il n'envoie que des codes — métiers, départements, genres de marchés : ni le nom
de l'entreprise, ni son SIREN, ni l'adresse de la personne.

Chaque question est gardée **vingt minutes en mémoire** : dix entreprises du
même métier dans la même région font un appel, pas dix. Rien n'est écrit en
base ; un redémarrage du launcher vide cette mémoire.

## Le jour et l'heure limites

⚠️  Le champ `datelimitereponse` du portail a l'air d'un instant
(« 2026-11-03T12:00:00+00:00 ») et n'en est pas toujours un. Relevé le
12/10/2026 sur 300 avis ouverts, en comparant ce champ à la date écrite dans le
corps de chaque avis :

| Avis | Ce que vaut le champ | Ce que l'écran en fait |
|---|---|---|
| nationaux (familles `FNS`, `MAPA` — 59 avis) | l'heure saisie par l'acheteur, étiquetée UTC : « midi » s'écrit `12:00+00:00`. Convertie à Paris, elle affichait **13 h pour un dépôt à midi** | lue telle qu'écrite : juste 59 fois sur 59 |
| européens (famille `JOUE` — 241 avis) | un vrai instant, mais calculé avec le décalage que la plateforme de l'acheteur a posé — souvent `+02:00` (l'heure d'été du jour de la saisie) pour une échéance de novembre. Heure juste pour 155 avis, fausse d'une heure ou plus pour 86 | le **jour** seul (juste 238 fois sur 241 ; les trois autres portent une date par lot) |

Règle (`echeanceDe`, `lib/marches/annonce.ts`) : une heure qu'on ne sait pas
juste ne s'affiche pas. La note posée sur l'affaire écrit alors « l'heure exacte
est sur l'avis officiel ». Le **résumé**, lui, lit l'heure dans le corps de
l'avis (`echeanceEcrite`) et l'annonce « telle qu'écrite dans l'avis » — c'est
l'heure locale de l'acheteur.

## Le dossier d'un marché

`GET /api/crm/marches/avis/<numéro>` lit l'avis au BOAMP et le range
(`lib/marches/dossier.ts`). Trois formulaires sans rien de commun — européen
(`EFORMS`), national (`FNSimple`), adapté (`MAPA`) — rendent la même forme.
Mesuré sur 300 avis réels le 12/10/2026 : aucune erreur de lecture ; l'acheteur,
l'échéance avec son heure et les règles du jeu lus sur tous ; le lien vers le
dossier de consultation sur 99 % des avis européens.

| | |
|---|---|
| Un champ vide | est un champ que l'avis n'écrit pas. Rien n'est déduit ni complété : un avis qui renvoie au règlement de la consultation donne un dossier pauvre, et la page mène au règlement |
| Les mots | sont ceux du formulaire officiel, relevés sur boamp.fr le 12/10/2026 (`lib/marches/formulaires.ts`). Une case ou un code jamais vu sur une page officielle est écrit avec ses propres mots, jamais interprété |
| La date limite | est celle que l'avis écrit, avec l'heure saisie par l'acheteur (`echeanceEcrite`) — pas le champ de la liste |
| Le contact | est celui que l'acheteur publie pour ce marché. Lu à la demande, montré à la personne connectée, gardé nulle part, jamais envoyé à un modèle |
| Un lien | n'est suivi que s'il commence par `http://` ou `https://` |

⚠️  **La même case ne veut pas dire la même chose d'un formulaire à l'autre.**
`variantes › non` : « Refus des variantes » dans un avis adapté, mais
« L'acheteur exige la présentation de variantes : Non » dans un avis national —
où elles ne sont donc pas interdites. Avant de toucher à un libellé : ouvrir un
avis de ce formulaire sur boamp.fr, « Voir l'annonce complète », et comparer.

La fiche d'une affaire née d'un marché porte un bandeau qui ramène à son
dossier (`GET /api/crm/marches/suivis?affaire=<nom>`).

## Les étapes de la réponse

Créées dès « Suivre », dans les relances de l'affaire (`CRM Task`), où elles se
cochent une à une (`lib/marches/etapes.ts`). La page du dossier les montre
**avant** : on sait ce qu'on déclenche.

| Étape | Quand | Ce que son détail reprend de l'avis |
|---|---|---|
| Récupérer le dossier de consultation | demain | l'adresse où le télécharger |
| Décider : on y va ? | sous 3 jours | montant, durée, lots, règles du jeu |
| Visite du site | sous 3 jours — **seulement si l'avis la dit obligatoire** | ce que l'avis en écrit |
| Poser nos questions à l'acheteur | 12 jours avant | où les poser |
| Réunir les pièces de la candidature | 6 jours avant | les pièces demandées, et à part celles dues seulement si l'on est retenu |
| Mémoire technique et prix | 3 jours avant | les critères et leurs poids |
| Déposer l'offre sur la plateforme | la veille | la date et l'heure limites, l'adresse de dépôt |
| Résultat : demander les motifs en cas de rejet | 30 jours après | — |

⚠️  **Seule la date limite vient de l'avis.** Les autres échéances sont nos
rappels, choisis avec le propriétaire : pas des délais légaux. La vraie date
limite des questions et celle de la visite sont dans le règlement de la
consultation — le détail de ces deux étapes le dit.

- Délai court : les rappels se tassent sans jamais passer la veille de la date
  limite, ni se croiser. Marché déjà clos : il ne reste que « Résultat ». Avis
  sans date limite : un plan sur trois semaines.
- C'est le **navigateur** qui écrit, avec la session de la personne : qui n'a
  pas le droit de créer une affaire n'en crée pas par ici.
- L'affaire d'abord, puis la note, puis les étapes l'une après l'autre. Une
  note ou une étape refusée ne défait rien : l'affaire existe, le suivi est
  acquis, et l'écran dit ce qui manque.
- Si l'avis ne se relit pas au moment de « Suivre », les étapes sont posées
  quand même, sans détail, datées d'après la liste.

## L'acheteur : à qui l'on a affaire

`GET /api/crm/marches/avis/<numéro>/acheteur`, appelée quand on déplie le volet
« L'acheteur » (pas avant : elle coûte deux appels au BOAMP et un au registre).
Là où le tableau de bord est ouvert, elle est appelée à chaque dossier — ses
tuiles en vivent — et pose une question de plus (voir « Le tableau de bord d'un
marché »).
Le nom et le SIRET de l'acheteur viennent de **l'avis, relu par le serveur** —
jamais du navigateur : la requête ne porte que le numéro de l'avis.

### Sa fiche au registre

`recherche-entreprises.api.gouv.fr`, interrogé avec le SIREN (les neuf premiers
chiffres du SIRET). On en lit ce qui décrit l'ORGANISME : forme juridique,
activité, adresse du siège, tranche d'effectif et son année, année de création,
établissements ouverts, cessation (`lib/registre/fiche.ts`).

| | |
|---|---|
| ⚠️  Ce qui n'est JAMAIS lu | les personnes. Le registre rend les dirigeants d'une société et — relevé sur la fiche d'une commune — ses 55 élus avec leur année de naissance. Le module n'y touche pas (un essai le tient), et l'appel ne les DEMANDE plus : `minimal=true&include=siege` — ni dirigeants, ni élus ne transitent par notre serveur |
| Les libellés | le registre rend des codes (« 7210 », « 42 », « 43.32A »). Leurs libellés sont dans `lib/registre/nomenclatures.ts` : 16 tranches, 260 catégories juridiques, 732 codes d'activité, recopiés le 12/10/2026 des fichiers que ce service de l'État publie lui-même (`annuaire-entreprises-data-gouv-fr/search-api`, `app/labels`). Ne pas compléter de mémoire : un code absent rend un champ vide |
| ⚠️  Pas de SIRET, pas de fiche | relevé sur 300 avis : 16 avis adaptés n'en écrivent pas, et 83 avis européens sur 222 rangent dans cette case le **numéro interne** de la plateforme de l'acheteur (« 8011 »). Le dossier l'affichait « SIRET 8011 » : ce qui n'a ni 14 ni 9 chiffres n'est plus pris pour un identifiant. L'écran dit alors que l'avis ne donne pas le SIRET — on ne cherche pas par le nom, qui ramènerait un homonyme |
| Ce fichier pèse 60 Ko | il n'est lu que par le serveur ; un essai refuse qu'un écran l'importe |

### Ses marchés déjà attribués

Les résultats de marché du BOAMP (`nature="ATTRIBUTION"`), trois ans en arrière,
les dix plus récents avec leur corps — c'est lui qui porte le prix et le nombre
d'offres (`lib/marches/attribution.ts`).

- **Le BOAMP n'a pas d'identifiant d'acheteur** dans sa liste : seulement le nom
  sous lequel il publie, comparé à la lettre près, casse comprise (« Ville de
  Caen » 328 résultats, « VILLE DE CAEN » 4). On demande le nom tel qu'écrit, en
  capitales et en minuscules. Un acheteur qui a publié sous un **autre** nom
  (« Conseil Général du Calvados », « DEPARTEMENT DU CALVADOS ») n'est pas
  retrouvé : l'écran le dit sous la liste. Chercher un SIRET dans le texte des
  avis ne rend rien.
- ⚠️  Ce nom entre dans la requête **échappé** (`litteral`, `requete.ts`). Mesuré
  sur le portail : laissé tel quel, `x" or "1"="1` rend les 1 715 343 lignes.
- **Avis européens** : une chaîne de renvois — le résultat d'un lot désigne
  l'offre retenue, qui porte son montant et désigne son auteur, qui désigne ses
  membres. Sur 32 avis réels : 53 lots attribués, 51 nommés, 51 avec un prix ;
  les noms lus concordent avec le champ `titulaire` du BOAMP 31 fois sur 31.
  « Offres en ligne » n'est pas « offres reçues » : sans le total, l'écran dit
  lequel des deux il a. Un accord-cadre à plusieurs titulaires n'a pas « un »
  prix : seul son plafond est donné.
- **Avis nationaux** : un texte libre, et le champ `titulaire` du BOAMP y est
  toujours vide. Sur 200 textes réels, 67 suivent le gabarit d'une plateforme
  (« Marché n° … / l'entreprise, son adresse / Montant Ht : … ») et sont lus
  bloc par bloc ; 13 écrivent « Nom du titulaire : … » ; les 120 autres sont
  rendus **tels quels**, repliés sous « Ce que l'acheteur a écrit ».

Rien n'est gardé : ni en base, ni en mémoire. Le BOAMP en panne ne prive pas de
la fiche du registre, et inversement.

## Qui gagne dans votre métier

`GET /api/crm/marches/gagnants`, appelée quand on ouvre l'onglet « Qui gagne »
de la liste. Le même profil que la liste (réglé par le Dirigeant, sinon déduit) ;
rien d'autre que des codes de métiers et de départements ne part au BOAMP.

- Les résultats de marchés (`nature="ATTRIBUTION"`) des **24 derniers mois** qui
  citent un des métiers du tri, dans sa zone. **Soixante au plus** sont lus avec
  leur corps (trois appels de vingt) : le classement est compté là-dessus, et
  l'écran dit combien le BOAMP en a en tout. Relevé le 12/10/2026 : menuiserie en
  Normandie, 120 résultats ; informatique en Île-de-France, 950.
- Le classement (`classement`, `attribution.ts`) compte une entreprise **une fois
  par résultat**, quel que soit le nombre de lots qu'elle y emporte.
- ⚠️  **Ce sont des noms lus dans des avis, pas un registre.** Deux écritures du
  même nom sont rapprochées (casse, accents, forme juridique, adresse à la suite
  du nom : `cleDEntreprise`) ; deux homonymes sont comptés comme un ; et un
  marché à plusieurs lots cite tous ses titulaires, y compris ceux d'un autre
  métier. Un résultat sur trois ne nomme personne. L'écran le dit sous le
  classement.
- Rien n'est gardé.

## Le contact de l'avis, au carnet

« Ajouter à mes interlocuteurs » (`lib/marches/contact.ts`, `carnet.ts`) : c'est
la personne connectée qui recopie ce contact dans SON carnet ; le navigateur
écrit chez Frappe avec sa session. Nous n'en gardons rien.

- Ce qu'un avis appelle « contact » (300 avis) : une personne une fois sur deux
  seulement ; un tiers sont des services (« Service de la commande publique »),
  certains une fonction (« Monsieur le Maire »), 76 n'ont pas de nom. Une
  personne est rangée en prénom et nom (le NOM en capitales se reconnaît, avant
  ou après le prénom) ; un service garde son libellé entier ; sans nom, la
  fiche s'appelle « Contact marchés publics ».
- ⚠️  Frappe refuse un contact **en entier** pour un téléphone de plus de vingt
  caractères ou portant autre chose que des chiffres et `+ - . ( )` (« 02… /
  06… », « poste 14 »), pour une adresse mal formée, ou pour un champ de plus de
  140 caractères. Tout est mis aux bornes avant d'écrire ; ce qui ne passe pas
  est laissé, le reste s'écrit. Sans adresse ni téléphone utilisables, le
  bouton n'existe pas.
- Cherché d'abord par son adresse : deux marchés du même acheteur ne font pas
  deux fiches. ⚠️  `add_contact` rattache DEUX fois un contact donné deux fois :
  l'affaire est relue avant.
- Le nom d'une PERSONNE désignée comme contact est aussi retiré du texte envoyé
  au modèle pour un résumé (`sansLeContact`), même redit dans une phrase libre.

## Comment le tri connaît le métier

Par les **descripteurs** du BOAMP : 375 mots de métier (« Menuiserie »,
« Charpente », « Nettoyage de locaux »…) que chaque annonce porte.

1. **Déduit**, tant que le Dirigeant n'a rien réglé :
   - le SIREN de « Paramètres de l'entreprise », s'il y est, est demandé au
     registre public (`recherche-entreprises.api.gouv.fr`) : son code d'activité
     donne les métiers (`lib/marches/metiers.ts`), son siège donne la région ;
   - à défaut, les mots du nom de l'entreprise (« Menuiserie des Deux Marées »).
2. **Réglé** par le Dirigeant (« Régler le tri ») : ses métiers, sa zone, les
   genres de marchés. Dès lors plus rien n'est déduit à sa place.

L'écran dit toujours lequel des deux a servi. Si rien ne se déduit, il demande
le métier au lieu d'afficher une liste au hasard.

L'ordre : d'abord l'annonce qui parle le plus des métiers de l'entreprise et le
moins des autres, puis celle de son département, puis celle qui laisse le temps
de répondre (`lib/marches/tri.ts`). Ce n'est pas une chance de gagner.

⚠️  La table des codes d'activité ne couvre pas toute la nomenclature : le
bâtiment d'abord, puis les services et fournitures courants. Un code absent ne
propose rien.

⚠️  Un département s'écrit comme dans les annonces : `1` et non `01`, `20A` et
`20B` pour la Corse. Tout passe par `departementBoamp`.

## Ce qui est gardé

| Table | Contenu | Durée |
|---|---|---|
| `marches_profils` | le réglage du Dirigeant : des codes | tant qu'il existe |
| `marches_suivis` | l'identifiant de l'avis, « suivie » ou « écartée », le nom de l'affaire, la date limite **en vigueur** ; avec la veille : les numéros des avis qui lui font suite et dont on a tenu compte, quand il a bougé pour la dernière fois et pourquoi (un mot parmi quatre) | 13 mois après la date limite (`ops/purger-donnees-perimees.sh`) |
| `marches_vus` (veille) | par personne : les numéros des avis qui lui ont été affichés (600 au plus) et l'heure de sa dernière visite | 13 mois après sa dernière visite (même script), ou avec la personne |
| `marches_fiches`, `marches_pertinences`, `marches_metiers` (assistant) | ce que l'assistant écrit d'un avis — trois lignes et des faits, sans personne —, ce qu'il en dit pour une entreprise, et la phrase de son métier : voir « L'assistant », « Ce qui est gardé » | 4 mois après la date limite du marché |

**Aucune annonce n'est gardée**, ni qui a décidé. Le corps d'un avis porte le
nom et l'adresse e-mail de l'agent public qui le suit : la DILA rappelle que ce
sont des données personnelles. Le dossier d'un marché les **montre** à la
personne connectée, à la demande, sans rien en écrire chez nous. Ce que
« Suivre » écrit — l'affaire, sa note, ses étapes — l'est dans le CRM de
l'entreprise, pas dans notre base, et n'en reprend pas le contact : il n'entre
au carnet que si la personne clique « Ajouter à mes interlocuteurs ». La fiche
de l'acheteur et ses marchés attribués ne sont gardés nulle part non plus. Pour
un résumé, les rubriques de contact sont
retirées avant l'envoi au modèle (`lib/marches/texte-annonce.ts`) et les
adresses ou téléphones restés dans une phrase sont masqués par le bouclier du
point de sortie. Ce que ce filtre ne peut pas faire : retirer un nom écrit en
toutes lettres dans une phrase libre (relevé : 3 avis sur 300) — la consigne
interdit au modèle de le recopier. Le résumé lui-même n'est gardé nulle part :
le redemander le refacture. (La fiche de l'assistant, elle, **est** gardée :
c'est pourquoi elle part d'un texte plus court encore, et qu'une réponse qui
porterait la trace d'une personne est refusée — voir « L'assistant ».)

**Le texte d'un rectificatif n'est jamais gardé ni recopié** — ni en base, ni
dans une note, ni dans un journal. Il porte des noms et des adresses d'agents
(vu sur une rubrique « Visite sur site »). On en tire un jour et une heure, et
rien d'autre ; la note laissée sur l'affaire est faite de dates, de numéros
d'avis, de nos phrases et d'un lien vers le BOAMP.

`marches_vus` est la seule donnée de cette page rattachée à une PERSONNE : elle
est dite dans la politique de confidentialité (« Si vous ouvrez les marchés
publics du CRM… »). Le rôle d'exploitation n'y lit que l'entreprise et l'heure,
pas les numéros.

## Le résumé

Ce qui part au modèle est le corps de l'avis **mis à plat**
(`preparerLeCorps`) : une ligne « étiquette : valeur » par information. Trois
formulaires, relevés sur 300 avis réels : européen (`EFORMS`, 241), national
(`FNSimple`, 47), adapté (`MAPA`, 12). Une mise à plat naïve perd ce qui compte ;
ce qui est gardé exprès :

| | |
|---|---|
| l'unité d'une durée, la monnaie d'un montant | écrites en attribut par les avis européens : « 12 » redevient « 12 mois » |
| le poids d'un critère | écrit en UNE ligne avec son libellé — deux critères à 40 % donnaient deux lignes identiques |
| à quel lot une ligne appartient | « Commun à tous les lots », puis chaque lot sous le titre que l'acheteur lui donne |
| les cases cochées des avis nationaux | des éléments vides, dont la présence parle — écrites avec la phrase du formulaire officiel : « À produire avec la candidature : Formulaire DC1 — … », « L'acheteur exige la présentation de variantes : Non » |
| le sens d'un code européen | « Présentation par voie électronique : requise », comme boamp.fr l'écrit ; un code jamais vu sur une page officielle garde le nom de sa liste, « (esubmission) : required » — sans lui, « required » a été lu « remise physique obligatoire » |

La réponse du modèle est ensuite **relue** (`lireResume`) et **confrontée à
l'avis** (`fonder`) — parce qu'une consigne ne suffit pas :

- le modèle rend des objets là où l'on attend des phrases : ils sont remis en
  phrases, pas jetés ;
- « non précisé », « pas de visite exigée », le Markdown : retirés ;
- un **critère** rendu alors qu'aucune étiquette de l'avis ne parle de critère
  est retiré ; un **montant** de quatre chiffres ou plus qui n'est pas dans
  l'avis emporte sa ligne ; le plafond d'un lot ne passe pas pour le montant de
  l'ensemble.

Deux défauts de l'ENTRÉE, trouvés en repassant deux avis nationaux par le vrai
modèle après le lot du dossier :

- un **« Non » qui ne dit qu'une absence** ne part plus (`nonUtile`,
  `formulaires.ts`) : de « Groupement de commandes : Non », qui parle de
  l'acheteur, le modèle écrivait « sans groupement obligatoire ». Deux « Non »
  restent, parce qu'ils apprennent quelque chose : l'acheteur négociera ; tous
  les documents ne sont pas sur son profil ;
- un champ se nomme d'après son **parent** : `nbJours` sous `validite` est le
  délai de validité de l'offre, pas la durée du marché (« Durée en mois : 9 »
  puis « Durée en jours : 150 » se lisait comme un chantier de 150 jours).

Ce contrôle retire, il ne corrige pas. **Le résumé reste une aide à la
lecture** : sur les essais du 12/10/2026 le modèle ajoute encore parfois une
ligne générale (« respecter la procédure »). L'écran le dit sous chaque résumé :
seul l'avis officiel fait foi.

Mesuré sur le vrai modèle (niveau « moyen ») : 2 000 à 5 600 jetons envoyés,
500 à 1 100 reçus, soit **0,05 à 0,12 centime par résumé**, en **10 à 40
secondes**. Le texte est borné à 30 000 caractères (un avis sur 300 dépasse) ;
au-delà, le résumé le dit en tête de « À surveiller ».

Rejouer : `./ops/banc-marches.sh --estimer <avis>…` (gratuit : ce qui partirait,
et son prix), puis sans `--estimer` (payant, borné à 3 centimes).

## Les e-mails de l'assistant

`POST /api/crm/marches/courrier` — `{ annonce, genre, precision }` — rend un
objet et un corps (`lib/marches/courrier.ts`). Six genres, ceux des étapes de la
réponse (`courrier-genres.ts`).

⚠️  **Un brouillon, jamais un envoi.** La route n'envoie rien et ne garde rien.
L'écran ouvre le brouillon dans la messagerie de la personne
(`/mail?composer=1&a=…&objet=…&corps=…`), ou dans son logiciel de courrier si
le forfait n'a pas la messagerie ; elle le relit, le corrige et l'envoie — ou
non. Un message à un acheteur public engage l'entreprise, et les questions sur
une consultation se posent le plus souvent sur la plateforme de l'acheteur :
l'écran le rappelle sous chaque brouillon.

| Ce qui part au modèle | Ce qui n'y part pas |
|---|---|
| quelques faits de l'avis, relu par le serveur : objet, acheteur, numéro, référence, date limite écrite dans l'avis, titres des lots (douze au plus), lieu | le corps de l'avis ; le contact de l'acheteur (c'est l'écran qui adresse le message) |
| le nom de l'entreprise | le nom de la personne : la signature est ajoutée APRÈS le modèle |
| ce que la personne tape (600 caractères au plus) ; une adresse ou un téléphone y sont masqués par le bouclier, puis rétablis dans le brouillon | |

Ce que le **vrai modèle** a fait (18 brouillons puis 18 autres, le 12/10/2026),
et ce qui en découle :

- il **signe** du nom de l'entreprise malgré la consigne (10 fois sur 18) : avec
  notre signature, le nom apparaissait deux fois. Sa signature est retirée
  (`sansSignature`) ;
- il **prête à l'entreprise une spécialité** que personne n'a écrite (« notre
  entreprise, spécialisée dans les solutions d'isolation… », 3 fois), et
  **choisit un lot** à sa place (« notamment pour le Lot 1 »). La consigne le lui
  interdit ; comme elle ne suffit pas (2 fois sur 18 encore), c'est **signalé** ;
- il appelle « marché n° » le numéro de l'avis : remis d'aplomb (`numeroDAvis`,
  qui suit l'article — « du marché » devient « de l'avis »).

Ce qui est **signalé** au-dessus du brouillon, sous « À relire avant d'envoyer »
(`aVerifier`) — rien n'est retiré, une phrase ôtée laisserait un trou dans la
lettre : un nombre de quatre chiffres ou plus, une date ou une heure que ni
l'avis ni la personne n'ont écrits ; un article de loi cité ; un passage laissé
entre crochets ; une qualité prêtée à l'entreprise ; un lot nommé alors que la
personne n'en nommait aucun.

Mesuré : 450 à 530 jetons envoyés, 130 à 200 reçus, soit **0,011 à 0,015
centime par brouillon**, en 4 à 11 secondes. Rejouer :
`./ops/banc-marches.sh --courrier --estimer <avis>` (gratuit), puis sans
`--estimer` (payant ; `--genre=question` pour un seul genre). Le banc affiche
aussi ce que le modèle a rendu **avant** toute relecture.

## La veille : du nouveau, et des dates qui bougent

Demandé par le propriétaire le 12/10/2026 : être prévenu des nouveaux marchés
sans avoir à « venir voir » (son choix : une pastille dans le CRM, **pas
d'e-mail**), et qu'une affaire **suive les rectificatifs** de son avis (son
choix : elle se met à jour seule).

### Pourquoi

Mesuré sur le BOAMP le 12/10/2026 :

- en trente jours, 997 avis rectificatifs pour 7 284 appels d'offres : **un
  marché sur huit change après sa parution**, le plus souvent sa date limite ;
- la ligne de l'avis d'ORIGINE n'est **jamais** corrigée. Elle garde l'ancienne
  date, sans lien vers ce qui la rectifie : le lien ne va que de la suite vers
  l'avis (`annonce_lie`). Une liste qui ne lit que lui affiche une échéance
  fausse, puis fait disparaître le marché à l'ancienne date ;
- un avis EUROPÉEN modifié reparaît **en entier, sous un autre numéro**. Le
  BOAMP l'étiquette « RECTIFICATIF » une fois sur deux, « INITIAL » l'autre :
  sur 391 appels d'offres parus en un mois qui en désignent un autre, tous
  désignent un appel d'offres ; sur 120 liens relus, 112 portent le même
  acheteur et le même objet, 7 le même acheteur et un objet retouché, 1 un
  autre acheteur. Neuf fois sur dix, l'avis reparaît AVANT la date limite de la
  version précédente. Sans la veille, la liste montre donc la même consultation
  DEUX fois, l'une avec l'ancienne date (relevé : 6 doublons sur 123 avis
  ouverts dans la Manche, 9 sur 202 marchés de services dans le Rhône).

### Ce que la liste et le dossier montrent

- la date limite **en vigueur**, avec une marque : « Repoussé · avant : 30
  oct. » ou « Avancé · … » quand la nouvelle date est sûre ; « Avis rectifié »
  quand un rectificatif est paru sans que sa date se lise — l'échéance affichée
  est alors celle de l'avis d'origine, à vérifier sur l'avis ;
- d'une consultation republiée, la **dernière version seule** ; ce que l'équipe
  avait décidé de l'ancienne (suivie, écartée) suit la nouvelle ;
- un avis **annulé** sort de la liste « Pour vous » (il reste, marqué, sous
  « Suivis ») ; un marché **repêché** — clos d'après sa propre ligne, mais
  repoussé par un rectificatif — y revient ;
- en tête du dossier, un bandeau : « Date limite rectifiée : 13 novembre 2026
  à 12:00, au lieu du 30 octobre 2026 », avec le lien vers l'avis rectificatif
  (ou vers le dossier de la nouvelle version) ;
- si les rectificatifs n'ont pas pu être lus, la liste et le dossier **le
  disent** (« vérifiez les dates limites sur les avis officiels ») : ils sont
  alors ceux des avis d'origine.

Coût : une à trois questions de plus au BOAMP par lecture de liste (0,5 à 2 s),
gardées vingt minutes comme la liste.

### La pastille

Sur l'entrée « Marchés publics » du menu du CRM : le nombre de marchés ouverts
de votre métier que vous n'aviez pas sous les yeux à votre dernière visite (et
que l'équipe n'a ni suivis ni écartés), plus le nombre de marchés suivis qui ont
bougé depuis. Sur un téléphone, où l'entrée est dans le tiroir, un point rouge
sur les deux boutons qui l'ouvrent.

- Elle **compte, et ne retient rien** : c'est l'ouverture de la liste « Pour
  vous » qui note ce que vous avez vu, et la remet à zéro.
- Dans la liste, les marchés parus depuis votre dernière visite sont marqués
  « Nouveau » et passent devant, le temps de cette visite ; un bandeau nomme les
  marchés suivis qui ont bougé.
- **La première fois**, vous n'avez « rien vu » : la pastille affiche tous les
  marchés ouverts de votre métier, et retombe à zéro dès que vous ouvrez la
  page. Rien n'y est alors marqué « Nouveau » — tout le serait.
- Elle se relit à l'ouverture du CRM, puis toutes les vingt minutes tant que
  l'onglet est sous les yeux. Un onglet caché ne demande rien.
- Le BOAMP ne date ses avis qu'au JOUR : « paru depuis ce matin » ne se lit pas
  dans une date. On se souvient donc des numéros vus (`marches_vus`).

### Ce que la tâche de fond fait

Toutes les deux heures (`ops/scheduler.sh`, `MARCHES_INTERVAL_SECONDS`), pour
chaque entreprise à qui la veille est ouverte et qui suit au moins un marché,
elle demande au BOAMP ce qui fait suite aux avis suivis depuis moins de quatre
mois après leur date limite, puis :

| Ce qui est paru | Ce qu'elle fait dans le CRM |
|---|---|
| un rectificatif qui **change la date limite** | recale l'affaire et ses relances, pose une note « Avis rectifié (n° …) — date limite : … » : avant → après, ce qui a suivi |
| un rectificatif sans date lisible, ou qui redit la même | une note « à lire », rien d'autre |
| une **annulation**, un **résultat** | une note ; les relances sont laissées (à l'équipe de les clore) |
| un nouvel avis de la consultation paru **après** la date limite | une note qui donne sa date, et **rien n'est déplacé** : rouverte ou relancée autrement (un lot infructueux), ce n'est pas à nous de trancher. Un cas sur dix des avis republiés |

Ce qui bouge dans l'affaire :

- son **échéance** et sa prochaine étape — si ce sont encore celles que
  « Suivre » avait posées ;
- les **relances datées d'après la date limite** (questions, pièces, mémoire et
  prix, dépôt, résultat) et pas encore faites. Restée où le plan l'avait mise,
  une relance prend sa place dans le nouveau plan (douze jours avant, six,
  trois, la veille) ; déplacée à la main, elle garde son écart à la date limite.
  Jamais avant aujourd'hui, jamais après la veille de la nouvelle date ;
- le détail de la relance de dépôt, qui dit la nouvelle date en tête.

Ce qui ne bouge jamais :

- une affaire **gagnée ou perdue** (elle ne reçoit plus que la note du
  résultat) ; une relance **faite ou annulée** ; les trois premières étapes
  (dossier, décision, visite), datées du jour du suivi ; une relance que
  l'équipe a écrite elle-même ; une échéance changée à la main ;
- quoi que ce soit, quand seul l'**horaire** change : seul le détail du dépôt
  le dit. Une relance en retard reste en retard.

Elle est **rejouable** : une suite n'est retenue qu'après les écritures ; si
Frappe refuse en route, la passe suivante reprend sans rien décaler deux fois
ni redoubler la note (reconnue à son titre, qui porte le numéro de la suite).

Elle écrit avec le **compte de service**, dans le site de l'entreprise, par le
chemin des tâches de fond (`lib/frappe-sync/frappe-writer`) : trois types de
documents — l'affaire que l'équipe a elle-même rattachée au marché, ses
relances, une note.

Ce qui était **déjà paru** quand l'équipe a suivi le marché n'est pas une
nouvelle : « Suivre » retient lui-même les suites qu'il a sous les yeux.

### Trois façons de dire une nouvelle date

| Avis | Où la date est écrite | Lecture |
|---|---|---|
| européen | l'avis est republié en entier ; la date est dans sa colonne | sûre, sans heure (comme pour tout avis européen) |
| adapté (« MAPA ») | un bloc rangé (« délai de réception des offres : lire telle date »), ou un texte libre | sûre pour le bloc |
| national (« FNS ») | un texte libre : « la date limite de remise des offres est reportée au… » | voir ci-dessous |

Une date lue dans un texte libre **déplace des rappels**. Elle n'est retenue
que si la phrase parle de la remise des offres (pas des questions, d'une
visite, de l'ouverture des plis), dit laquelle des dates est la nouvelle
(« lire », « reportée au », « au lieu de »…) et tombe entre la parution du
rectificatif et quatorze mois plus tard (une faute de frappe de l'acheteur sur
l'année a été vue). Dans le doute — deux dates différentes, une par lot —
**rien** : l'affaire ne bouge pas, et une note « à lire » renvoie à l'avis.
Mesuré sur 600 rectificatifs réels : une date est lue sur 234 avis nationaux
sur 300 et 250 avis adaptés sur 300 ; soixante-dix lectures relues une à une,
toutes justes.

### Ouvrir la veille

Réglage `MARCHES_VEILLE_ESPACES` du `.env` du serveur, même grammaire que
`MARCHES_PUBLICS_ESPACES` (vide, des identifiants, ou `*`). Il ne s'ouvre que
là où les marchés publics le sont. Après un changement :
`docker compose -f docker-compose.prod.yml up -d --no-deps launcher`.

Fermée, rien de ce qui précède n'existe : la liste est celle des avis
d'origine, sans pastille, et la tâche de fond n'écrit rien.

**En production : `*` depuis le 12/10/2026 (20:40 UTC)** — ouverte à TOUS les
espaces, à la demande du propriétaire (« ouvre la veille à tous les espaces »).
Elle l'avait d'abord été à son seul espace (20:13 UTC, migration 076), le temps
de l'éprouver sur un vrai Frappe. Elle écrit dans le CRM d'une entreprise sans
qu'une personne ait cliqué : c'est pourquoi son ouverture se demande, et se
règle à part des marchés publics.

Pour la restreindre : remettre l'identifiant d'un ou de plusieurs espaces à la
place de l'étoile (ou vider la ligne pour la fermer à tous), puis relancer le
launcher. Refermer n'efface rien : les affaires déjà recalées le restent, leurs
notes aussi ; ce que chacun a vu reste en base jusqu'à la purge habituelle.

Ce que l'ouverture à tous change pour un espace qui n'avait rien demandé :

- en ouvrant le CRM, chaque personne voit une pastille sur « Marchés publics »
  — la première fois, le nombre de marchés ouverts du métier de l'entreprise
  (réglé, ou déduit de son SIREN et de son nom) ; rien si aucun métier ne se
  déduit. Elle retombe à zéro à la première ouverture de la page ;
- le menu demande donc ce compte à notre serveur à chaque ouverture du CRM, et
  notre serveur au BOAMP toutes les vingt minutes au plus par métier. Le quota
  annoncé par le portail, lu depuis le serveur le 12/10/2026 : deux millions
  d'appels par jour (il en restait 1,4 million à 22 h 40) ;
- tant qu'une entreprise ne SUIT aucun marché, la tâche de fond n'a rien à lire
  ni à écrire chez elle.

### La surveiller

- L'ordonnanceur alerte sur `marches-veille` (la route ne répond plus) et
  `marches-veille-en-echec` (des marchés n'ont pas pu être veillés à la
  dernière passe : Frappe ou le BOAMP ont refusé).
- Forcer une passe :
  `docker exec node-os-scheduler sh -c 'curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" http://launcher:3000/api/internal/marches'`
  — la réponse porte le bilan de la passe PRÉCÉDENTE (des comptes, jamais un
  avis ni une affaire) ; le détail est dans le journal du launcher, préfixe
  `[marches-veille]`.

## Le tableau de bord d'un marché

Demandé par le propriétaire le 13/10/2026 : « il y a des projets mais je ne
comprends pas le but, et quand je clique sur un projet ça serait bien de faire
un vrai dashboard de suivi avec les infos ext ». La page d'un marché était une
pile de volets à déplier : on n'y voyait ni où l'on en était de sa réponse, ni
à qui l'on avait affaire. Réglage à part (`MARCHES_TABLEAU_ESPACES`) : là où il
est fermé, la page d'avant reste telle quelle.

### Ce que la page montre

De haut en bas, sans rien déplier :

1. **L'en-tête** — l'échéance, l'objet, l'acheteur, les métiers reconnus ; pour
   un marché suivi, **où en est la réponse** : « 2 étapes faites sur 7 », la
   barre, et la prochaine étape avec sa date (en rouge si elle est dépassée).
   Le compte vient des relances de l'affaire, que leur panneau lit déjà : les
   cocher fait avancer la barre. Une relance que l'équipe a écrite elle-même
   n'est pas une étape ; une étape annulée sort du compte.
2. **Quatre tuiles** — montant, durée, concurrence, jugement.
3. **L'assistant** — le résumé (2 crédits) et le raccourci vers « Écrire ».
4. **L'acheteur et la concurrence** — qui il est (registre), combien de marchés
   il a attribués en trois ans, combien du même métier, et **un marché voisin**
   avec son prix, son titulaire et ses offres. « Qui gagne dans votre métier ? »
   n'est lu que si la personne le demande : soixante résultats avec leur corps,
   près d'un méga-octet, pour quatre noms qui ne dépendent pas du marché.

Les volets (étapes, pièces, critères, lots, règles, dates, acheteur) restent en
dessous, repliés. Une carte y amène : « Tous ses marchés » ouvre « L'acheteur »
et y descend.

**Rien n'est estimé.** Une tuile sans donnée dit « Non écrit » ou « Inconnue »,
jamais un nombre ; le prix d'un autre marché porte le mot « voisin », et la
carte donne son objet pour que chacun juge de la ressemblance.

### Ce qui fait un marché « voisin »

Un avis ne dit pas toujours son montant : 5 sur 14 seulement dans la liste du
propriétaire ce jour-là. Le prix auquel le même acheteur a attribué un achat du
même genre est alors le seul repère publié.

Première idée, écartée après mesure : rapprocher deux objets par leurs mots.
Sur 58 avis réels, cela donnait pour voisin d'une pose de volets roulants la
fourniture des repas de la même école (« groupe », « scolaire », son nom), et
pour voisin d'un marché informatique l'achat du carburant de la même
agglomération (le nom de l'acheteur, que tous ses marchés portent).

Ce qui est retenu (`lib/marches/tableau.ts`, `syntheseDeLAcheteur`) :

1. **le même métier** — les candidats viennent d'une question posée au BOAMP
   sur les descripteurs de l'avis (`clauseDesVoisinsDe`) : c'est le classement
   du portail, pas le nôtre ;
2. attribué **avant** la parution de l'avis, avec un prix et un titulaire — le
   résultat du marché lui-même, une fois publié, n'est pas son propre voisin ;
3. **le mot principal de l'un est dans l'autre** — le premier mot du sujet d'un
   objet dit ce qu'on achète (« logiciel », « magazine », « canalisation ») ; un
   mot partagé plus loin ne suffit pas (un magazine « d'information » n'est pas
   voisin d'un système « d'information ») ;
4. à plusieurs, celui qui partage le plus de mots, le plus récent à égalité.

Ne comptent jamais comme mots du sujet : les mots du nom de l'acheteur, les
gestes (rénover, remplacer, entretenir, déployer…), les qualificatifs
passe-partout (technique, général…), les nombres.

Un marché **alloti** a un prix par lot : c'est le titre du lot qui est comparé,
il doit parler surtout de l'objet (plus de la moitié de ses mots), et la carte
le nomme. Conséquence assumée : un marché découpé par secteurs géographiques
(« lot 1 : secteur nord ») n'est jamais retenu, même s'il achète la même chose
— on ne sait pas le distinguer d'un marché découpé par corps de métier.

Mesuré le 13/10/2026 sur 118 avis réels de cinq profils (informatique en
Normandie, travaux dans le Calvados et la Manche, services en Bretagne,
fournitures dans le Sud-Ouest, travaux à Lyon et Marseille) : **14 voisins,
relus un à un — aucun d'absurde**, deux discutables (deux « solutions »
logicielles sans rapport, des tissus et des objets confectionnés). Un marché
sur huit a donc un voisin ; les autres disent « Voir le règlement ».

### La concurrence, en une tuile

Du chiffre qui parle le plus de ce genre d'achat à celui qui en parle le moins :
ce que l'acheteur reçoit d'habitude **pour ce métier** (médiane, trois lots au
moins) ; sinon les offres du **marché voisin** ; sinon son habitude tous achats
confondus ; sur un ou deux lots, le chiffre et sur combien il est compté ;
sinon « Inconnue ». Sur 58 avis réels, 48 ont un chiffre.

### Le jugement, en une tuile

Le poids du critère le plus lourd en grand, puis son nom et les deux suivants,
leur poids après leur nom (« 57 % — Valeur technique, puis Coût global 30 %,
Délais 10 % »). Les noms sont ramenés à un mot quand tout le monde les écrit à
sa façon (« Performances en matière de protection de l'environnement » →
« Environnement »), et deux critères du même nom s'additionnent (la valeur
technique détaillée en trois lignes pèse leur somme).

- **Avis européen** : quand l'acheteur a écrit la *définition* de son critère à
  la place de son nom (« Définition et appréciation du critère : ce critère est
  noté selon la formule… »), c'est le genre que l'avis donne au critère — prix,
  qualité, coût — qui est écrit. Le dossier garde ce genre (`CritereDuDossier.type`).
- **Avis national** : les critères tiennent dans une phrase libre. Elle n'est
  lue que si elle se lit sûrement : chaque morceau est un nom et son poids, et
  le total fait 100 — tout ou rien. Mesuré sur 190 phrases réelles : 64 lues en
  poids, 103 simples renvois (« énoncé dans le Rc » : la tuile dit « Non
  écrit »), 23 trop libres (« À lire », et le volet les montre).
- **Marché alloti jugé lot par lot** : « Selon le lot », jamais les critères du
  premier.

Sur 120 avis réels des trois formulaires : 85 n'écrivent pas leurs critères,
22 donnent des poids, 9 sont « à lire », 3 « selon le lot ».

### Ce que cela coûte

La page lit désormais l'acheteur à chaque ouverture (avant : seulement quand
son volet s'ouvrait), et pose une question de plus au BOAMP — ses marchés du
même métier. Soit, par marché ouvert : l'avis (gardé vingt minutes), un appel
au registre, deux au BOAMP en parallèle. Mesuré : une demi-seconde en médiane,
la page n'attend pas. Rien n'est gardé (un titulaire peut être un entrepreneur
individuel) ; rien ne part à un modèle.

La question de plus n'est posée que là où le tableau de bord est ouvert : la
route de l'acheteur rend aux autres espaces exactement sa réponse d'avant.

### Ouvrir le tableau de bord

Réglage `MARCHES_TABLEAU_ESPACES` du `.env` du serveur, même grammaire (vide,
des identifiants, ou `*`). Il ne s'ouvre que là où les marchés publics le sont.
Après un changement :
`docker compose -f docker-compose.prod.yml up -d --no-deps launcher`.

Fermé, rien de ce qui précède n'existe : la page d'un marché est celle d'avant.
Refermer n'efface rien — le tableau de bord ne garde rien.

Le même réglage ouvre **l'assistant** (la section suivante) : c'est lui qui
garde quelque chose, et lui qui dépense.

**En production : le seul espace du propriétaire, depuis le 13/10/2026
(08:28 UTC)** — son choix (« Mon espace d'abord »). Les six autres espaces
gardent la page d'avant ; l'ouvrir à d'autres se demande à nouveau. Pour
l'ouvrir à tous : `*` sur la ligne `MARCHES_TABLEAU_ESPACES`, puis relancer le
launcher.

## L'assistant : chaque marché expliqué, et jugé pour vous

Demandé par le propriétaire le 13/10/2026 : « il y a des projets mais je ne
comprends pas le but ». L'objet d'un avis est écrit pour un juriste
(« Accord-cadre à bons de commande relatif à des prestations de… ») : on n'y
lit ni ce qui s'achète, ni si c'est pour soi. Ses trois choix du même jour :
des explications **écrites d'avance et comprises** dans le forfait (pas un
bouton à crédits), des essais payants du vrai modèle **jusqu'à un euro**, et
une livraison **à son espace d'abord**.

Même réglage que le tableau de bord (`MARCHES_TABLEAU_ESPACES`) : là où il est
fermé, rien de ce qui suit n'existe — ni à l'écran, ni en base, ni en dépense.

### Ce que l'écran montre

Dans la liste, chaque marché devient une carte :

- **un titre en mots de tous les jours** (« Entretien des parcs de la
  commune »), à la place de l'objet ;
- **une phrase** : qui achète ou fait faire quoi ;
- **« Pour … »** : le genre d'entreprise qui fait ce travail ;
- **des puces** — le montant, la durée, le nombre de lots, le premier critère
  et son poids, « Visite obligatoire » — pour ce que l'avis écrit, et rien
  pour ce qu'il n'écrit pas ;
- **une pastille** : « Votre métier », « À regarder » ou « Pas votre métier »,
  avec sa raison en quelques mots ;
- **« Relance du lot 3 »**, « Lot 5 » : quand l'objet de l'avis dit qu'il ne
  porte que sur un lot (voir « Qui écrit quoi »).

La liste « Les plus proches de votre métier » passe alors les « Votre métier »
devant et les « Pas votre métier » à la fin ; un marché pas encore jugé reste
au milieu — ne rien savoir n'est pas un « non ». Sous l'explication, la carte
rappelle l'objet officiel, en petit (« L'avis dit : … ») ; la page du marché le
dit en toutes lettres : **seul l'avis officiel fait foi**.

Le Dirigeant peut **dire son métier en une phrase** (« Dire mon métier », qui
ouvre le réglage du tri : la phrase s'y enregistre à part) : quatre cents
caractères, ce qu'il fait et ce qu'il ne fait pas. Sans elle, l'assistant juge
d'après les métiers cochés pour le tri.

Sur la page d'un marché, l'en-tête du tableau de bord prend le titre et la
phrase de l'assistant, rappelle l'objet officiel (« L'avis dit : … ») et porte
la même pastille.

« Pas votre métier », et non « Pas pour vous » : c'est **tout** ce que
l'assistant juge. Ni le montant, ni la distance, ni les chances de gagner.

### Qui écrit quoi

Le modèle n'écrit que des **mots** : le titre, la phrase, « Pour … », et la
raison d'un avis. Tout ce qui se **compte** — montant, durée, lots, critères,
visite — est lu par le code dans l'avis (`faitsDuDossier`, les mêmes lectures
que le dossier et le tableau de bord). C'est sur ces chiffres qu'on décide, et
un modèle les arrondit ou les invente.

**Le lot que l'avis désigne** est lu par le code aussi, dans l'objet
(`lotVise`). Relevé sur le vrai modèle : « Réhabilitation et extension de la
SMAC … - relance du lot 3 » devenait « Réhabilitation et extension d'une salle
de musique » — le projet entier, pour un avis qui n'en relance qu'un lot (la
consigne interdit au modèle le mot « lot », qui est du vocabulaire de
procédure). La carte porte donc une puce « Relance du lot 3 », d'autant que
l'objet officiel y est coupé à une ligne. Éprouvé sur cent objets réels qui
parlent d'un lot : 54 puces, et **rien dans le doute** — ni pour la liste des
lots d'un marché (« Lot 1 : Bois - Lot 2 : Plâtre »), ni pour un compte
(« 7 lots »), ni pour une suite qu'on ne sait pas lire (« lots 1 à 6 »,
« lots 7 8 10 11 »), ni pour « Lot-et-Garonne ».

### Ce qui part au modèle

Pour la fiche : l'objet, le nom de l'acheteur, le genre de marché, sa
catégorie, la description, les titres des lots (douze au plus). **Pas l'avis
entier**, et pas :

- **le contact** que l'avis désigne — ses rubriques ne partent pas ; son nom,
  redit dans une phrase libre, est remplacé par « le contact de l'acheteur » ;
  une adresse ou un téléphone restés dans le texte sont masqués par le
  bouclier du point de sortie ;
- **les mots-clés du BOAMP** — essayés en tête puis en queue, dits
  « approximatifs » : le vrai modèle décrivait quand même le travail d'après
  eux (« entretenir les serveurs et les réseaux » pour un logiciel classé
  « maintenance serveurs et réseaux ») ;
- **la mécanique de la procédure** — les phrases de la description qui ne
  parlent que d'accord-cadre, de bons de commande, de prix fermes, de
  reconduction : le vrai modèle en tirait « sans prix fixe par envoi » pour
  des prix… fermes, et « les cours peuvent être répétés trois fois » pour un
  marché reconductible trois fois.

⚠️ **L'objet part ENTIER** (depuis le 13/10/2026, consigne n° 2). La liste du
BOAMP coupe l'objet vers deux cents caractères, en plein mot et sans le dire :
« … ses processus d'état des li ». Le vrai modèle a complété — « le suivi des
liaisons » — quand l'avis disait « états des lieux sur l'espace portuaire » :
une explication fausse, relevée dans un vrai espace. L'intitulé entier se lit
dans l'avis lui-même (`Dossier.intitule`) ; quand il commence par l'objet de la
liste, c'est lui qui part au modèle (`objetEntier`, `lib/marches/affichage.ts`),
et que la page du marché affiche sous « L'avis dit ». Un objet que la liste dit
coupé (ses points de suspension), sans intitulé pour le compléter, perd son
dernier morceau de mot et finit par « […] ». La consigne interdit de compléter
un texte coupé.

Pour l'avis « votre métier ? » : la phrase du Dirigeant, les métiers de son
tri, puis les **fiches** à juger (titre, phrase, « Pour … ») et les mots-clés
du BOAMP, donnés à part. Jamais l'avis lui-même. Huit marchés par demande :
au-delà, le modèle confond les numéros.

### Ce qu'on retire de sa réponse

Malgré la consigne, le vrai modèle brode. Relevé le 13/10/2026, et retiré par
le code (`lib/marches/fiche.ts`) :

| Ce qu'il écrit | Ce qu'on en fait |
|---|---|
| « des outils bureautiques (comme Word, Excel, PowerPoint) » | la parenthèse d'exemples est ôtée, et les exemples « à la suite » aussi |
| « …et peut-être la diffusion si c'est inclus » | la phrase qui suppose part entière |
| une seconde phrase (« Elle existe déjà. ») | une seule phrase est gardée |
| un nombre que l'avis n'écrit pas | la fiche entière est **refusée** |
| un nom, une adresse, un téléphone, une arobase, un jeton de masquage revenu | la fiche entière est **refusée** — jamais réparée à la main |
| « non précisé dans l'avis » | refusée aussi : dire son absence n'est pas une information |
| une raison d'avis qui suppose (« développement logiciel possible », « peut inclure… ») | la raison est retirée, l'avis « à regarder » reste (consigne n° 2 du 13/10/2026) |

Une fiche refusée garde quand même **les faits lus par le code** : la carte
montre alors l'objet officiel et ses puces, sans titre ni phrase de
l'assistant.

Le jeton de masquage n'est **jamais rétabli** : la réponse du modèle est lue
telle qu'elle revient. Une adresse masquée à l'aller ne peut donc pas revenir
dans une fiche gardée.

### Quand c'est écrit

Deux déclencheurs, aucun bouton :

1. **l'ordonnanceur, toutes les quinze minutes** (`ops/scheduler.sh` → route
   interne `/api/internal/marches/assistant`) : pour chaque entreprise à qui
   c'est ouvert, qui a **réglé** son tri et qui regarde ses marchés (une
   visite depuis trente jours, ou un marché suivi), la liste de son métier et
   ses marchés suivis. Les fiches sont alors prêtes avant qu'on ouvre la page ;
2. **la liste et le dossier eux-mêmes**, quand il leur manque une fiche ou un
   avis : la route **répond d'abord** avec ce qui est déjà écrit, et la passe
   de l'entreprise part ensuite. L'écran l'annonce et revient voir (toutes les
   douze secondes, huit fois au plus). C'est le seul chemin pour un tri
   **déduit** — la déduction lit ERPNext avec la session de la personne, ce
   qu'une tâche de fond ne peut pas faire. Pas deux passes en quarante-cinq
   secondes pour une même entreprise.

Aucune route ne demande quoi que ce soit au modèle avant de répondre : une
page n'attend jamais l'assistant.

### Rien n'est redemandé sans fin

Chaque demande est payante ; une demande qui échouerait à l'identique ne
repart donc pas indéfiniment.

- Une **fiche refusée** (illisible, une personne, un chiffre inventé — ou que
  la base refuse, voir « Ce qui est gardé ») compte un essai. **Deux essais**
  par consigne, pas davantage : la carte garde ses faits, sans texte.
- Un **marché resté sans avis** (oublié par le modèle, jugé deux fois, jugé
  d'un mot inconnu) est gardé comme tel, et redemandé **une** fois.
- Seul ce qui est **passager** se redemande sans compter : le BOAMP muet, le
  modèle saturé ou injoignable, la clé refusée, la base qui ne répond pas. Une
  panne du fournisseur ne coûte pas un essai à chaque marché du parc.
- Chaque appel est borné à soixante secondes : un appel qui ne finirait pas ne
  tient pas le verrou des passes.

Changer la consigne (`VERSION_DE_FICHE`, `VERSION_DE_PERTINENCE` dans
`lib/marches/fiche.ts`) fait **tout réécrire ou rejuger**, pour toutes les
entreprises : c'est voulu, et cela se paie — voir ci-dessous.

### Ce que cela coûte

Mesuré sur le vrai modèle le 13/10/2026 (`ministral-14b-2512`, le niveau
« moyen », le même que « Résumer ») :

| | Coût | Durée |
|---|---|---|
| Une fiche | 0,010 à 0,018 centime | 2 à 4 s |
| Un avis « votre métier ? » | 0,003 centime par marché | 5 à 13 s le paquet de huit |

Soit, pour une liste de quinze marchés neufs : un quart de centime. **Aucun
crédit n'est débité** à l'entreprise ; la dépense est la nôtre, imputée à
l'entreprise pour laquelle on écrit (`llm_usage`, fonctions `marches-fiche` et
`marches-pertinence`, sans personne) — elle se lit donc dans la marge
(`./ops/marge-ia.sh`). Une fiche n'est écrite **qu'une fois** pour tous les
espaces : un second espace du même métier ne paie que ses avis.

Trois bornes :

| Borne | Valeur | Où |
|---|---|---|
| Fiches par passe et par entreprise | 40 | `FICHES_PAR_PASSE` |
| Fiches par **jour**, pour tout le parc | 300 par défaut (quatre à cinq centimes) | `MARCHES_FICHES_PAR_JOUR` du `.env` |
| Essais par fiche, par avis | 2 | `ESSAIS_MAX` |

`MARCHES_FICHES_PAR_JOUR=0` **arrête l'assistant** : ni fiche, ni avis, et
l'écran n'attend plus rien ; ce qui est déjà écrit reste lisible. Atteint dans
la journée, le plafond fait attendre les fiches au lendemain — et
l'ordonnanceur **alerte** (`marches-assistant-plafond`) : si le parc a grandi,
le relever (cinq mille au plus). Ce jour-là, la liste annonce encore « L'assistant
explique n marchés » pour des explications qui n'arriveront que le lendemain :
c'est le défaut connu de ce plafond, et la raison de l'alerte.

Les essais du banc ont coûté **0,018 €** sur l'euro accordé.

### Ce qui est gardé

C'est la nouveauté : jusqu'ici, rien de ce que l'assistant disait d'un avis
n'était conservé (migration 079).

| Table | Contenu | Durée |
|---|---|---|
| `marches_fiches` | par **avis**, pour tous les espaces : le titre, la phrase, « Pour … », les faits lus par le code, la date limite, le numéro de la consigne, le nombre d'essais | 4 mois après la date limite du marché (`FICHES_MOIS`, `ops/purger-donnees-perimees.sh`) ; sans date limite, depuis son écriture |
| `marches_pertinences` | par **entreprise** et par avis : l'avis (ou « aucun »), sa raison, l'empreinte du métier d'après lequel il est rendu, le nombre d'essais | avec sa fiche (même script), ou avec l'entreprise |
| `marches_metiers` | par entreprise : la phrase du métier | celle de l'entreprise ; une phrase vide l'efface |

- **Aucune personne dans ces tables.** Le code refuse d'écrire une fiche qui
  en porterait la trace, et la base le refuse **une seconde fois** pour ce qui
  se reconnaît à sa forme (une arobase, un jeton de masquage). Le code refuse
  au moins tout ce que la base refuse : sinon la même fiche serait redemandée
  à chaque passe.
- **Toujours aucun corps d'avis.** Une fiche fait trois lignes.
- Les fiches sont des informations **publiques** sur des marchés publics :
  aucune entreprise cliente n'y figure, la table n'est pas cloisonnée
  (comme `audience_sources`). Les avis et le métier le sont, et forcés.
- L'**empreinte** du métier : huit chiffres tirés de la phrase, des métiers du
  tri et du numéro de la consigne. Le métier change, l'empreinte change, les
  avis d'avant ne se montrent plus et sont rejugés.
- Le rôle d'exploitation **compte** les avis et les métiers écrits ; il ne lit
  ni la phrase d'une entreprise, ni pourquoi un marché lui a été dit sien, ni
  lesquels. Il lit les fiches, qui sont publiques.
- L'application ne supprime jamais une fiche : c'est la purge.

### Régler, arrêter, surveiller

| Pour | Faire |
|---|---|
| Ouvrir ou refermer | `MARCHES_TABLEAU_ESPACES` (le réglage du tableau de bord), puis relancer le launcher |
| Arrêter la dépense sans fermer l'écran | `MARCHES_FICHES_PAR_JOUR=0`, puis relancer le launcher |
| Relever le plafond | `MARCHES_FICHES_PAR_JOUR=600` (cinq mille au plus) |
| Tout faire réécrire après une consigne revue | incrémenter `VERSION_DE_FICHE` ou `VERSION_DE_PERTINENCE`, livrer |

Refermer n'efface rien : fiches, avis et métier restent en base jusqu'à la
purge. Le journal du launcher dit chaque passe qui a travaillé
(`[marches-assistant] entreprise … : n fiche(s) écrite(s), n refusée(s), n en
attente, n avis rendu(s), n sans avis, n erreur(s)`). Trois alertes de
l'ordonnanceur : `marches-assistant` (la route ne répond plus),
`marches-assistant-en-echec` (plus de cinq erreurs à la dernière passe),
`marches-assistant-plafond` (le plafond du jour est atteint).

**En production : le seul espace du propriétaire, depuis le 13/10/2026
(11:50 UTC)** — par le réglage du tableau de bord, resté tel quel. Première
passe de la tâche de fond à 11:51 UTC : 14 fiches écrites en douze secondes,
0 refusée, 14 avis rendus d'après les métiers de son tri (il n'a pas encore
écrit sa phrase) — 6 « votre métier », 5 « à regarder », 3 « pas votre
métier » —, 0 erreur. Dépense inscrite : 0,18 centime (14 appels
`marches-fiche`, 2 `marches-pertinence`, sans personne). Les six autres espaces
n'ont ni fiche à leur nom, ni avis, ni dépense ; l'ouvrir à d'autres se demande
à nouveau, après les trois points de « Avant d'ouvrir à d'autres espaces ».

### Le banc

`./ops/banc-fiches.sh` rejoue la consigne sur de vrais avis **avant** tout
changement — c'est lui qui a montré chaque broderie du tableau plus haut.

```bash
cd "chemin/vers/node-os" && ./ops/banc-fiches.sh --estimer
```

`--estimer` ne dépense rien : il compte ce que la demande coûterait.
`--depense` dit ce qui a été dépensé depuis le début. Le banc tient son propre
compte (`~/.config/nodeos/banc-fiches.micros`) et **refuse de partir au-delà
d'un euro**. Chaque essai payant s'annonce avant.

### Avant d'ouvrir à d'autres espaces

- **Le dire dans la politique de confidentialité**, section « Intelligence
  artificielle » : là où c'est ouvert, les avis de la liste — publics, sans le
  contact que l'acheteur y désigne — et la phrase du métier sont transmis au
  prestataire d'IA **sans qu'une personne ait cliqué**, et l'explication est
  gardée quatre mois après la date limite. La page n'est pas modifiée par
  cette livraison : c'est un texte public, à valider par le propriétaire.
- **Relever le plafond du jour** à la mesure du parc.
- **La consigne « votre métier ? »** a été vue le 13/10/2026 sur un vrai
  métier, devant sa vraie liste (l'espace du propriétaire, treize marchés) :
  les pastilles se refont en quinze secondes après l'enregistrement de la
  phrase. Ses raisons supposaient (« développement logiciel possible ») : la
  consigne n° 2 leur fait nommer la partie qui est le métier et celle qui ne
  l'est pas, et le code retire une raison qui suppose encore. Elle n'a été
  vue que sur CE métier.

## Ouvrir

Réglage `MARCHES_PUBLICS_ESPACES` du `.env` du serveur :

| Valeur | Effet |
|---|---|
| vide | fermés à tous : pas d'entrée au menu, page introuvable |
| `id, id` | ouverts à ces entreprises (leur identifiant) |
| `*` | ouverts à tous |

Après un changement : `docker compose -f docker-compose.prod.yml up -d --no-deps launcher`.

**En production : `*` depuis le 12/10/2026 (17:41 UTC)** — ouverts à tous les
espaces, à la demande du propriétaire ; jusque-là, à son seul espace. Pour
refermer : remettre l'identifiant de son espace à la place de l'étoile (ou vider
la ligne pour fermer à tous), puis relancer le launcher. Refermer n'efface
rien : ce que les espaces ont réglé, suivi ou écarté reste en base, jusqu'à la
purge habituelle (« Ce qui est gardé »).

Compris dans tous les forfaits qui ont le CRM. Un salarié à qui le Dirigeant a
retiré les **affaires** ne voit pas la page.

Le même réglage ouvre **« Compléter »** — le bandeau « Registre des
entreprises » sur la fiche d'une piste et d'une entreprise du CRM
(`ops/COMPLETER-CRM.md`). Il a été demandé et livré avec les marchés publics :
un seul réglage ouvre les deux.

## Si le BOAMP ne répond pas

L'écran affiche « Le BOAMP ne répond pas » avec « Réessayer » — jamais une
liste vide, qui se lirait « aucun marché ». Ce que l'équipe suit n'est pas
perdu : les affaires sont dans le CRM.

Si le quota partagé s'épuise souvent, la DILA propose un compte sur son portail,
qui donne un quota propre : à demander par l'exploitant.

## Ce qui a été vu, et ce qui ne l'a pas été

- **Vu** : la requête, la lecture et le tri sur le vrai portail (une menuiserie
  du Calvados : 22 avis le 12/10/2026) ; le registre des entreprises sur un vrai
  SIREN ; les trois tables sur une vraie base PostgreSQL
  (`ESSAIS=marches ./ops/essai-connecteurs.sh`, 36 vérifications alors, 66
  depuis l'assistant) ; l'écran sur
  la planche de design (`/admin/design`, « CRM — les marchés publics » et
  « CRM — le dossier d'un marché »), à largeur de bureau et de téléphone ; la
  mise à plat et le garde-fou des données personnelles sur 300 avis réels
  (aucun envoi bloqué) ; **le résumé par le vrai modèle**, sur quatre avis réels
  des trois formulaires (`./ops/banc-marches.sh`) ; **le dossier** lu sur les
  mêmes 300 avis ; **« Suivre » et ses étapes sur un vrai Frappe**, celui du
  poste (`./ops/essai-marches-frappe.sh` : l'affaire, sa note, huit relances
  relues comme la fiche les relit, le contact inscrit au carnet et rattaché une
  seule fois — puis tout retiré, et le site contrôlé table par table) ;
  **l'acheteur** sur douze avis ouverts réels des trois formulaires (fiche du
  registre et marchés attribués, 0,4 à 2,8 s), la lecture des résultats sur 40
  avis d'attribution et 200 textes nationaux réels ; **« qui gagne »** sur
  quatre profils réels de métiers (1,2 à 1,8 s, 21 à 54 résultats nommés sur 60) ;
  **les e-mails de l'assistant** par le vrai modèle : les six genres sur trois
  avis réels des trois formulaires, deux passes (36 brouillons) ; le résumé de
  deux avis nationaux relu après les changements du jour.
- **La veille — vu** : le vrai code contre le vrai portail sur quatre profils
  (le 12/10/2026 : « travaux, Calvados » 27 avis → 29, trois dates corrigées,
  deux marchés repêchés ; « tout, Manche » 123 → 119, six doublons retirés ;
  « services, Rhône » 202 → 195, douze dates corrigées ; 0,5 à 2 s de plus à
  froid) ; la lecture des dates sur 600 rectificatifs réels ; la migration 076,
  le cloisonnement de `marches_vus` et ce que la tâche de fond retient, sur une
  vraie base ; la sauvegarde avec la nouvelle table (`./ops/essai-sauvegarde.sh`) ;
  la pastille du vrai menu, la liste et le dossier sur la planche de design, à
  largeur de bureau et de téléphone.
- **La veille — vu sur un vrai Frappe**, celui du poste, le 12/10/2026 au soir
  (`./ops/essai-marches-frappe.sh`, huit vérifications de plus, avec les vrais
  gestes de la veille et le compte de service) : Frappe ACCEPTE ce qu'elle
  réécrit — l'échéance et la prochaine étape de l'affaire, la date de cinq
  relances, le détail du dépôt, une note rattachée ; une seconde passe ne
  touche à rien (ni l'affaire ni une relance ne changent d'heure de
  modification) ; rejouée de zéro, rien n'est décalé deux fois ; une relance
  faite ne bouge pas, une relance déplacée à la main garde son écart ; une
  annulation ne pose qu'une note ; une affaire close — gagnée au premier
  passage, perdue au second — ne bouge plus et reçoit la note du résultat. Puis
  tout est retiré, et le site contrôlé table par table. L'essai n'avait pas pu
  tourner AVANT la livraison (le moteur Docker du poste ne répondait plus) : il
  l'a été vingt minutes après, Docker redémarré, sans rien trouver à corriger
  dans le produit.
  Ce que l'essai a montré en passant, et qui ne tient pas à la veille : **une
  affaire passée à « gagnée » fait créer un client (`Customer`) par Frappe**
  dans la gestion commerciale. L'essai clôt donc son affaire « perdue ».
- **La veille — vu en production** (12/10/2026, lecture seule) : le réglage
  relu dans le conteneur (un identifiant) ; le code servi, comparé à l'image
  d'avant ; les refus sans session (pastille et liste : 401 ; page : renvoi à
  la connexion ; route interne : introuvable depuis Internet, 401 sans jeton
  depuis le réseau interne) ; la table `marches_vus` cloisonnée et forcée, le
  rôle de sauvegarde qui lit toujours tout ; la purge à blanc ; et **deux
  passes de la tâche de fond** (20:14 et 20:15 UTC : 1 entreprise, 1 marché
  suivi examiné au BOAMP, rien de nouveau, 0 erreur) — qui n'ont donc rien eu à
  écrire dans le CRM.
- **La veille — jamais vu** : la pastille, la liste corrigée et le bandeau du
  dossier dans un espace connecté ; en production, une passe qui recale la
  vraie affaire d'un client (les deux premières n'avaient rien à écrire).
- **Le tableau de bord — vu** (13/10/2026) : le vrai code contre le vrai
  portail, sur les 14 marchés de la liste du propriétaire puis sur 118 avis de
  cinq profils (les voisins relus un à un, la tuile de la concurrence, deux
  appels au BOAMP en parallèle : une demi-seconde en médiane) ; la lecture des
  critères sur 190 phrases d'avis nationaux et 120 avis des trois formulaires ;
  l'écran sur la planche de design (« CRM — le dossier d'un marché », bascule
  « Tableau de bord / Page d'avant »), à largeur de bureau et de téléphone, avec
  ses gestes (cocher une étape fait avancer la barre, « Tous ses marchés »
  ouvre le volet et y descend, « Qui gagne » ne se lit que sur demande).
  En production, en lecture seule : le réglage relu dans le conteneur (un
  identifiant, celui de son espace), le nouvel écran présent dans l'image
  servie et absent de celle d'avant, les refus sans session (401 sur les trois
  routes, renvoi à la connexion pour la page), le journal sans erreur.
- **Le tableau de bord — jamais vu** : la page dans un espace connecté — donc
  la barre d'avancement nourrie par les vraies relances d'une affaire, et les
  tuiles nourries par la vraie route. C'est le propriétaire qui la verra le
  premier.
- **L'assistant — vu** (13/10/2026) : **le vrai modèle**, par le banc
  (`./ops/banc-fiches.sh`), sur les quatorze marchés de la liste du
  propriétaire et des avis des trois formulaires — cinq versions de la
  consigne, chaque broderie relevée puis retirée par le code (0,018 € dépensés
  sur l'euro accordé) ; l'avis « votre métier ? » sur ces marchés et une phrase
  de métier **inventée**, celle d'une menuiserie devant la liste d'une agence
  web (à la dernière passe, treize marchés : 1 « votre métier », 2 « à
  regarder », 10 « pas votre métier », chacun avec sa raison en quelques
  mots) ; les trois tables sur une vraie base PostgreSQL
  (`ESSAIS=marches ./ops/essai-connecteurs.sh`, 66 vérifications) — dont **la
  tâche de fond de bout en bout**, le vrai service et le vrai point de sortie
  devant un faux BOAMP et un faux fournisseur qui comptent ce qu'on leur
  demande (chaque fiche demandée une fois, les avis par huit, le plafond du
  jour tenu, rien redemandé à la passe suivante, la dépense inscrite pour
  l'entreprise) ; les deux appels au modèle contre un faux fournisseur (ce qui
  part, ce qui est refusé, ce qui est passager) ; l'écran sur la planche de
  design (« Avec l'assistant », « L'assistant écrit »), à largeur de bureau et
  de téléphone.
- **L'assistant — vu en production** (13/10/2026, en lecture seule) : le
  réglage relu dans le conteneur (inchangé : un identifiant ; le plafond du
  jour, vide, vaut 300) ; le code servi, comparé à l'image d'avant (la route du
  métier : 31 fichiers, 0 avant) ; les refus sans session (le métier : 401 ; la
  route interne : introuvable depuis Internet, 401 sans jeton depuis le réseau
  interne) ; les trois tables (cloisonnement forcé sur deux, droits de chaque
  rôle, le rôle de sauvegarde qui lit toujours tout) ; la purge à blanc (deux
  lignes de plus, rien à retirer) ; l'ordonnanceur redémarré, la même empreinte
  de script dans le conteneur que sur le disque ; et **la première passe**,
  dite plus haut. Ses quatorze fiches relues une à une — ce sont des
  informations publiques : aucune personne, les faits là où l'avis les écrit,
  et trois tournures un peu lâches (« son ordinateur » pour un parc
  informatique, « réparer et améliorer » pour une maintenance). C'est pour
  elles que la carte garde « L'avis dit : … ».
- **L'assistant — jamais vu** : la liste ni la page d'un marché dans un espace
  connecté, donc une carte expliquée nourrie par la vraie route, la liste qui
  se complète toute seule, la phrase du métier enregistrée depuis l'écran ;
  **la justesse de l'avis « votre métier ? »** — les quatorze avis rendus en
  production n'ont été que comptés, et le banc ne l'a jugé que sur une phrase
  inventée, devant la liste d'un autre métier ; le plafond du jour atteint
  pour de bon.
- **Vu par le propriétaire, dans son espace** (son retour du 12/10/2026, sur la
  première version : « c'est parfait pour le marché public […] je peux
  suivre ») : la liste et « Suivre ».
- **Jamais vu par qui a écrit le code** : la page de la liste ni celle du
  dossier dans un espace connecté ; « Ajouter à mes interlocuteurs » **depuis
  l'écran**, avec les droits d'une personne (l'essai sur Frappe écrit avec le
  compte de service) ; un résumé ou un brouillon d'e-mail affichés à l'écran,
  crédits débités ; un brouillon ouvert dans la messagerie depuis le dossier.
- **Jamais vu du tout : l'espace d'un AUTRE client.** L'ouverture à tous
  repose sur le réglage relu dans le conteneur, sur la règle éprouvée par le
  vrai code (une étoile ouvre à tout espace) et sur l'étanchéité des tables,
  rejouée sur une vraie base (17 vérifications le jour de l'ouverture, 36
  depuis la veille). Pour la VEILLE, ouverte à tous le même soir, s'y ajoutent :
  la règle rejouée par le vrai code (la veille ne s'ouvre jamais sans les
  marchés ; un espace nommé n'ouvre que lui), les 36 vérifications rejouées
  juste avant, et — en lecture seule, sur chacun des sept sites de production —
  le compte de service, actif, avec les six droits que la tâche de fond demande
  (lire et écrire une affaire et une relance, lire et créer une note). Après la
  bascule : réglage relu (une étoile), refus sans session sur l'espace d'un
  autre client (401), une passe de la tâche de fond (une seule entreprise suit
  un marché : 1 examiné, 0 erreur). Aucun autre espace ne suivait de marché ce
  soir-là : rien n'a donc été écrit dans le CRM d'un autre client.

À faire une fois, dans un espace où la page est ouverte :

1. CRM → « Marchés publics » : la liste se remplit, la bande du haut dit d'où
   vient le tri.
2. « Régler le tri » : ajouter un métier, enregistrer — la liste change.
3. Ouvrir un marché : le dossier s'affiche, un volet à la fois ; « Les étapes
   de la réponse » montre ce que « Suivre » créera.
4. Déplier « L'acheteur » : sa fiche au registre, puis ses marchés attribués.
   « Ajouter à mes interlocuteurs » : le contact apparaît dans
   « Interlocuteurs ».
5. « Suivre » : une affaire s'ouvre dans « Affaires », avec son échéance, sa
   note, et ses étapes dans « Relances » — chacune à sa date.
6. « Écarter » un marché, puis le retrouver sous « Écartés ».
   L'onglet « Qui gagne » : un classement, et les derniers résultats dépliés.
7. Déplier « Écrire », choisir « Poser une question à l'acheteur », taper la
   question, « Rédiger · 1 crédit » : un brouillon s'affiche, le compteur de
   crédits baisse de un ; « Ouvrir dans ma messagerie » ouvre le composeur
   pré-rempli, et rien n'est envoyé.
8. « Résumer · 2 crédits » : six rubriques s'affichent, le compteur de crédits
   baisse de deux.

Et la veille, là où elle est ouverte :

9. Ouvrir le CRM : une pastille rouge sur « Marchés publics » (la première
   fois, tous les marchés ouverts de votre métier). Ouvrir la page : elle
   disparaît.
10. Revenir le lendemain : la pastille compte les marchés parus depuis ; dans
    la liste, ils sont marqués « Nouveau » et passent devant.
11. Chercher une carte marquée « Repoussé · avant : … » : sa date est la
    nouvelle ; son dossier dit l'ancienne en tête, avec le lien vers l'avis
    rectificatif.
12. Suivre un marché, puis attendre que l'acheteur le rectifie (un sur huit) :
    dans les deux heures, l'échéance de l'affaire et ses relances changent, une
    note « Avis rectifié (n° …) » dit ce qui a bougé, et la pastille compte un.

Et le tableau de bord, là où il est ouvert :

13. Ouvrir un marché SUIVI : l'en-tête dit « n étapes faites sur 7 » et la
    prochaine étape. Cocher une relance plus bas : la barre avance aussitôt.
14. Lire les quatre tuiles : un montant « Non écrit » montre, s'il existe, le
    prix d'un marché voisin ; la concurrence dit sur quoi elle est comptée.
15. Carte « L'acheteur et la concurrence » : cliquer le marché voisin ouvre son
    avis d'attribution au BOAMP — vérifier qu'il ressemble bien à celui-ci.
    « Tous ses marchés » descend au volet ; « Qui gagne dans votre métier ? »
    affiche quatre noms.

Et l'assistant, là où le tableau de bord est ouvert :

16. Ouvrir la liste : une ligne « L'assistant explique n marchés » ; en moins
    d'une minute, sans recharger, les cartes prennent un titre en clair, une
    phrase et leurs puces.
17. « Dire mon métier » : écrire ce que l'entreprise fait et ne fait pas,
    enregistrer. Revenir à la liste : les pastilles « Votre métier », « À
    regarder », « Pas votre métier » arrivent, et la liste se range.
18. Lire trois cartes en regard de leur ligne « L'avis dit : … » : le titre
    dit-il bien ce qui s'achète, sans rien ajouter ? L'avis de l'assistant
    est-il le vôtre ?
19. Ouvrir un marché : l'en-tête porte le même titre, la même phrase et la
    même pastille.

## Où c'est écrit

| | |
|---|---|
| Le référentiel du BOAMP (descripteurs, départements) | `launcher/src/lib/marches/referentiel.ts` |
| Du métier aux descripteurs | `launcher/src/lib/marches/metiers.ts`, `profil.ts` |
| La question posée au portail, et sa lecture | `requete.ts`, `boamp.ts`, `annonce.ts` |
| Le tri | `tri.ts` |
| Le jour et l'heure limites | `annonce.ts` (`echeanceDe`), `texte-annonce.ts` (`echeanceEcrite`) |
| Lire l'arbre d'un avis, les mots des formulaires officiels | `arbre.ts`, `formulaires.ts` |
| Le dossier d'un marché | `dossier.ts` ; route `avis/[id]/route.ts` ; page `app/crm/marches/[id]/page.tsx` |
| Les étapes de la réponse, et « Suivre » | `etapes.ts`, `suivre.ts`, `gestes.ts` |
| L'acheteur : sa fiche au registre | `launcher/src/lib/registre/` (`fiche.ts`, `registre.ts`, `nomenclatures.ts`) |
| « Compléter » une piste ou une entreprise | `ops/COMPLETER-CRM.md` |
| L'acheteur : ses marchés attribués | `attribution.ts`, `requete.ts` (`clauseDesAttributionsDe`), `boamp.ts` (`attributionsDe`) ; route `avis/[id]/acheteur/route.ts` |
| Le contact de l'avis, au carnet | `contact.ts`, `carnet.ts` ; écran `components/crm/marches/acheteur-du-marche.tsx` |
| Les e-mails de l'assistant | `courrier-genres.ts`, `courrier.ts` ; route `courrier/route.ts` ; écran `courrier-du-marche.tsx` |
| Qui gagne | `attribution.ts` (`classement`), `requete.ts` (`clauseDesGagnants`), `boamp.ts` (`gagnantsDuProfil`) ; route `gagnants/route.ts` ; écran `qui-gagne.tsx` |
| Le résumé | `texte-annonce.ts`, `resume.ts` ; banc d'essai : `scripts/banc-marches.mts` |
| Les routes | `launcher/src/app/api/crm/marches/` (garde commune : `lib/marches/garde.ts`) |
| L'écran | `launcher/src/components/crm/marches/` |
| La base | migrations 075, 076 et 079 ; `lib/marches/suivis.ts`, `fiches-depot.ts` |
| La veille : lire une suite, conclure, corriger la liste | `suites.ts` ; `boamp.ts` (`suitesDe`, `suitesGardees`, `annoncesSuivies`) ; `requete.ts` (`clauseDesSuites`) |
| La veille : ce qui est nouveau, la pastille | `nouveautes.ts`, `pastille.ts`, `use-nouveautes.ts` ; route `nouveautes/route.ts` ; `components/crm/sidebar.tsx` |
| La veille : recaler une affaire | `veille/affaire.ts` (les règles), `veille/passe.ts` (la passe), `veille/service.ts` (le branchement) ; route `api/internal/marches/route.ts` ; `ops/scheduler.sh` |
| Le tableau de bord : avancement, jugement, voisin, concurrence | `tableau.ts` (les règles) ; `requete.ts` (`clauseDesVoisinsDe`), `boamp.ts` (`attributionsDuMetierDe`) ; route `avis/[id]/acheteur/route.ts` ; écran `components/crm/marches/tableau-de-bord.tsx`, branché dans `dossier-du-marche.tsx` ; `ouverture.ts` (`tableauOuvertA`) |
| L'assistant : la fiche, l'avis « votre métier ? » | `fiche.ts` (consignes, ce qui part, ce qu'on garde de la réponse), `fiche-type.ts` (ce que l'écran lit) ; `fiche-ia.ts` (les deux appels au modèle) ; `fiches-depot.ts` (la base) |
| L'assistant : la passe | `assistant/passe.ts` (l'ordre des gestes, ce qu'on s'interdit), `assistant/service.ts` (le branchement, les plafonds) ; routes `api/internal/marches/assistant/route.ts`, `api/crm/marches/metier/route.ts` ; `ops/scheduler.sh` |
| L'assistant : l'écran | `components/crm/marches/carte-expliquee.tsx`, `metier-en-clair.tsx` ; branchés dans `marches-publics.tsx`, `tableau-de-bord.tsx`, `dossier-du-marche.tsx` |
| L'assistant : le banc | `scripts/banc-fiches.mts`, `ops/banc-fiches.sh` |

Essais : `cd launcher && npm test` ; sur une vraie base :
`ESSAIS=marches ./ops/essai-connecteurs.sh` ; sur le Frappe du poste :
`./ops/essai-marches-frappe.sh` (après `docker start crm-mariadb-1 crm-redis-1
crm-frappe-1` ; les arrêter ensuite).
