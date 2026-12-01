# La lecture des dossiers par l'assistant — Google Drive et OneDrive

> Ce que fait la lecture des dossiers, comment l'éprouver sur un vrai compte,
> comment l'ouvrir, ce qu'elle coûte, et quoi regarder quand elle casse.
>
> Elle réutilise le parcours de liaison décrit dans
> [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) — même application, même adresse de
> retour, même accord de l'administrateur chez Microsoft — avec un autre usage
> (`dossiers`) et une autre autorisation.

---

## Ce que c'est

Une **personne** — Dirigeant ou salarié, chacun pour soi — ouvre **IA →
Connecteurs**, touche la tuile **« Lecture de vos dossiers »**, relie son Google
Drive ou son OneDrive **en lecture**, puis **coche les dossiers** où son
assistant a le droit de chercher et de lire. À partir de là, dans n'importe
quelle conversation avec un assistant, elle peut demander « cherche le devis
Martin dans mes dossiers », « que dit le contrat cadre sur les pénalités ? ».

C'est le **sens inverse** du rangement des documents. Le rangement DÉPOSE les
devis et les factures chez le Dirigeant, et n'y lit rien ; ici, NØDE OS **lit**
ce qui est chez la personne. Les deux sont indépendants.

| | L'autorisation demandée | Ce qu'elle permet |
|---|---|---|
| **Google Drive** | `drive.readonly` | voir et télécharger **tous** les fichiers du Drive. Ni créer, ni modifier, ni supprimer. Google la classe « **restreinte** ». |
| **OneDrive** | `Files.Read` | lire les fichiers de la personne connectée. Ni créer, ni modifier, ni supprimer. |

⚠️  **Dans les deux cas, l'autorisation couvre TOUT le stockage.** Ni Google ni
Microsoft ne proposent d'autorisation qui ouvre un dossier choisi sur notre
écran. C'est donc **notre code** qui s'en tient aux dossiers cochés, et c'est
écrit sur l'écran avant que la personne ne parte chez le fournisseur.

**Ce que ce n'est pas** — à dire tel quel à un client :

- **pas un index** : rien n'est copié, rien n'est préparé d'avance. L'assistant
  cherche et lit chez le fournisseur au moment où on le lui demande ;
- **pas « l'assistant connaît votre Drive »** : il ne voit que les dossiers
  cochés, et ce qu'ils contiennent ;
- **pas les dossiers de l'équipe** : chacun ouvre les siens. Le Dirigeant ne
  voit ni les dossiers ni les lectures d'un salarié, et il n'existe aucun
  réglage pour le lui permettre ;
- **pas d'écriture** : l'assistant ne crée, ne modifie, ne déplace et ne
  supprime rien dans le stockage ;
- **pas Dropbox** : notre application y est déclarée « dossier de
  l'application », elle n'y voit que le sien. Lire les dossiers d'une personne
  demanderait une autre déclaration chez Dropbox ;
- **pas SharePoint, pas les lecteurs partagés** : le OneDrive de la personne
  (`/me/drive`) et son « Mon Drive ». Un raccourci vers un dossier partagé par
  quelqu'un d'autre n'est pas suivi ;
- **pas dans les tâches planifiées** : les outils ne sont déclarés que dans une
  conversation où la personne est là.

---

## Comment cela tourne

```
la personne coche un dossier                           (écran des connecteurs)
  └─ POST /api/dossiers { ouvrir }
       └─ le dossier est RELU chez le fournisseur : il existe, c'est un dossier, voici son nom
            └─ une ligne dans `dossiers_ouverts` : son identifiant, son nom, c'est tout

la personne parle à un assistant
  └─ au début de chaque travail : a-t-elle au moins un dossier ouvert ?   (une requête)
       └─ oui → trois outils sont déclarés au modèle, sinon AUCUN
            ├─ chercher_dans_mes_dossiers   les dossiers ouverts, et ce qu'ils contiennent
            ├─ lister_un_dossier            ses fichiers et ses sous-dossiers
            └─ lire_un_fichier              son texte, par parties
```

- **L'enclos** (`lib/dossiers/enclos.ts`). Tout ce que l'assistant voit ou lit
  est d'abord **resitué** : on remonte de l'élément à son dossier, de ce dossier
  au sien, jusqu'à rencontrer un dossier ouvert — ou la racine. Par les
  identifiants, jamais par les noms. L'identifiant que le modèle fournit n'est
  **jamais cru** : c'est le fournisseur qui dit, à l'instant, où se trouve
  l'élément. Dans le doute — parent inconnu, élément introuvable — c'est dehors,
  et le refus ne dit pas si le fichier existe ailleurs.
- **Chercher, chez Google** : Drive ne sait pas chercher « sous un dossier ». On
  relève donc d'abord les sous-dossiers des dossiers ouverts (150 au plus), puis
  la recherche ne nomme QUE ces dossiers-là. Aucune requête ne sort de l'enclos.
  Au-delà de 150 sous-dossiers, la recherche est dite « partielle ».
- **Chercher, chez Microsoft** : la recherche est adressée au dossier ouvert, et
  chaque résultat est resitué quand même (voir « ce qu'un vrai compte doit
  trancher »). Dix dossiers ouverts interrogés au plus par recherche.
- **Lire** : PDF, Word (`.docx`), Excel (`.xlsx`), CSV, texte ; Google Docs,
  Sheets et Slides, par export. Un fichier se lit **par parties** — vingt mille
  caractères, ou six pages de PDF — et chaque réponse dit où l'on en est.
- **Ce qui est lu est le texte d'un tiers** — une facture reçue, un cahier des
  charges, jusqu'au nom d'un fichier. La boucle le sait : après une telle
  lecture, l'assistant ne fait plus rien seul, toute écriture passe par
  l'accord de la personne.
- **Le jeton** ne part que chez le fournisseur. Chez Google, une redirection de
  téléchargement est jugée : le jeton ne suit que chez `www.googleapis.com`.
  Chez Microsoft, le téléchargement se fait à l'adresse déjà autorisée que Graph
  remet, **sans** le jeton.

### Ce qui est gardé — et ce qui ne l'est pas

| Gardé | Où | Jusqu'à |
|---|---|---|
| Le jeton du compte relié, chiffré | `comptes_relies` | la déliaison |
| La liste des dossiers cochés : identifiant, nom | `dossiers_ouverts` | leur fermeture |
| La date du dernier regard, le nombre de fichiers lus | `dossiers_ouverts` | leur fermeture |
| Ce que l'assistant a lu | la conversation | sa suppression |
| Le coût des pages de PDF lues | `llm_usage` (`feature = dossiers`) | comme le reste |

**Jamais gardé** : un fichier, le nom d'un fichier, la liste de ce qu'un dossier
contient, les mots d'une recherche. Aucun journal ne les porte : une erreur est
journalisée par son nom, jamais par son contenu.

Le rôle d'exploitation ne lit pas `dossiers_ouverts` (`REVOKE ALL`) : il n'a pas
à savoir quels dossiers quelqu'un a ouverts, ni comment ils s'appellent.

### Ce que cela coûte

- **Un PDF se paie à la page** chez le service de lecture de documents
  (`mistral-ocr-latest`, 4 $ les mille pages au 04/10/2026). Une tranche = six
  pages au plus = **environ 2 centimes**. Seules les pages de la tranche
  demandée sont lues : le nombre de pages est compté dans la structure du PDF,
  sans l'envoyer nulle part. Tout le reste (Word, Excel, texte, exports Google)
  est lu par notre code, sans frais.
- **Deux freins, par personne et par jour** (`lib/rate-limit.ts`) :
  `dossiersPdf` — 20 tranches de PDF, soit 40 centimes au pire ;
  `dossiersLecture` — 80 fichiers. Au-delà, l'outil le dit dans la
  conversation ; ce n'est jamais un 429.
- Le coût réel se lit dans l'espace d'exploitation, avec le reste de l'IA.

⚠️  Le PDF part chez Mistral **tel quel** — on ne masque pas une image. C'est
dit sur l'écran (« Ce qui part chez l'IA ») et dans la politique de
confidentialité.

---

## Ce qu'il y a à faire dans les consoles

### Google

1. **« Google Drive API »** doit être activée dans le projet (elle l'est depuis
   le rangement des documents).
2. `drive.readonly` est une autorisation **restreinte** (relevé dans la
   documentation de Google le 10/10/2026). Tant que l'application n'est pas
   validée pour elle, l'écran de Google affiche « Google n'a pas validé cette
   application » ; il faut cliquer « Paramètres avancés », puis « Accéder à
   NØDE OS ». C'est acceptable pour **votre** espace, **pas pour un client**.
3. **Avant d'ouvrir à des clients**, trois choses, dans cet ordre :
   - ajouter la portée à l'écran de consentement OAuth, et demander la
     **validation** (justification de l'usage, vidéo de démonstration) ;
   - passer l'**évaluation de sécurité** annuelle (CASA) par un laboratoire
     agréé — payante, à partir d'environ 500 € par an d'après le tarif public
     d'un laboratoire, et son acceptation n'est pas garantie : Google réserve
     les autorisations restreintes de Drive à certaines catégories
     d'applications ;
   - écrire, dans la politique de confidentialité, l'engagement d'« usage
     limité » que Google exige pour ces données.

   Rien de tout cela n'est fait, et rien ne doit l'être sans décision : c'est
   un coût récurrent.

### Microsoft

Rien à déclarer. `Files.Read` est une autorisation déléguée que Microsoft ne
réserve pas, par défaut, à l'administrateur — mais une organisation peut
réserver à son administrateur tout accord donné à un éditeur non vérifié, ce
qui est notre cas. Le lien d'approbation de l'écran demande `Files.Read` dès que
la fonction est ouverte à l'espace.

---

## L'ouverture — fermée par défaut

Deux réglages, un par fournisseur, à part de tous les autres :

```
GOOGLE_DOSSIERS_ESPACES=
MICROSOFT365_DOSSIERS_ESPACES=
```

Même grammaire que le reste : vide = personne ; des identifiants d'entreprise
séparés par des virgules = elles (et l'essai) ; `*` = tous. Ils se posent avec :

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh
```

⚠️  **Le rangement ouvert n'ouvre pas la lecture**, et l'inverse. Déposer des
factures chez soi et laisser lire ses dossiers sont deux décisions.

Fermée à un espace : pas de tuile, aucun outil déclaré, plus aucune lecture —
même pour qui avait ouvert des dossiers. « Pas encore » en parle à la place.
Chacun peut toujours **refermer** ses dossiers.

---

## L'éprouver sur un vrai compte — avant de l'ouvrir à qui que ce soit

Sur votre espace, avec votre compte. Huit gestes :

1. **Connecteurs → « Lecture de vos dossiers » → « Relier mon Google Drive en
   lecture »** (dans un navigateur : Google refuse son écran dans
   l'application de bureau). L'écran de Google doit parler de voir et de
   télécharger vos fichiers Drive — et de rien d'autre de nouveau.
2. Au retour : la carte dit **« À choisir »**, pas « Branché », et l'explorateur
   montre les dossiers de la racine de votre Drive.
3. Cochez **un** dossier qui contient un PDF, un Google Docs, un tableur — et
   un sous-dossier. La carte passe à « 1 ouvert ».
4. Dans l'Atelier : « quels dossiers m'as-tu d'ouverts ? », puis « liste ce
   qu'il y a dans … ».
5. « Cherche … » avec un mot qui figure **dans le texte** d'un fichier du
   dossier, puis avec un mot qui ne figure **que** dans un fichier d'un AUTRE
   dossier : le second ne doit rien rendre.
6. « Lis … » sur le PDF (la réponse doit dire « pages 1 à N sur M »), sur le
   Google Docs, sur le tableur. Puis sur un PDF de plus de six pages : « lis la
   suite ».
7. Demandez-lui de lire un fichier que vous savez être AILLEURS, par son nom :
   il doit répondre qu'il ne le trouve pas dans les dossiers ouverts.
8. Décochez le dossier, et reposez la question 4 dans une NOUVELLE consigne : il
   ne doit plus avoir l'outil. Puis « Tout refermer » : si le compte ne servait
   qu'à cela, il est délié.

Refaire les gestes 1 à 7 avec un compte **Microsoft 365 professionnel**.

### Ce qu'un vrai compte doit trancher

Écrit contre les documentations, éprouvé contre des doubles
(`tests/donnees/faux-dossiers.ts`) : **aucun vrai Drive, aucun vrai OneDrive
n'a encore été lu par ce code.** Ce que seul un vrai compte dira :

- **Google** : le téléchargement (`alt=media`) répond-il directement, ou par une
  redirection ? Les deux sont prévues ; une cible inattendue serait refusée
  (« adresse_refusee » dans le journal) plutôt que suivie.
- **Google** : la recherche plein texte trouve-t-elle un mot d'un PDF numérisé,
  d'un fichier tout juste déposé ? (Son index n'est pas instantané.)
- **Microsoft** : la recherche adressée à un dossier
  (`/me/drive/items/{id}/search`) est-elle acceptée, et s'y limite-t-elle ? Sa
  documentation annonce la recherche « sur l'arborescence d'un dossier » mais ne
  liste que des adresses partant de la racine. Si elle rendait tout le
  OneDrive, l'enclos jette ce qui est ailleurs — mais la recherche serait plus
  lente (une remontée par résultat). Si elle était refusée, l'assistant le
  dirait (« OneDrive n'a pas répondu ») : il faudrait alors chercher depuis la
  racine et s'en remettre à l'enclos seul.
- **Microsoft** : les résultats d'une recherche portent-ils leur parent ? Sinon
  chacun est relu avant d'être jugé — c'est prévu, et cela coûte un appel de
  plus par résultat.
- **Mistral** : le service de lecture accepte-t-il la liste de pages telle
  qu'on la lui donne, et ne facture-t-il que celles-là ? À lire sur la première
  ligne de `llm_usage` après un PDF.
- **Les PDF protégés** : un PDF dont on ne sait pas compter les pages est lu par
  tranches de six quand même ; s'il est chiffré, le service de lecture le
  refusera probablement, et l'assistant le dira.

---

## Les essais sans compte

```bash
cd "chemin/vers/node-os" && ESSAIS=dossiers ./ops/essai-connecteurs.sh
```

Une vraie base PostgreSQL jetable, les vraies migrations, le vrai code — contre
les doubles de Drive et de OneDrive. Ce qu'il prouve : le cloisonnement par
entreprise ET par personne, la borne des vingt dossiers, ce qui part quand on
délie ou qu'on relie un autre compte, la trace, et l'enclos de bout en bout.

Les tests : `tests/dossiers.test.mts` (l'enclos, la recherche, la lecture par
parties, le chemin du jeton) et `tests/dossiers-ecran.test.mts` (l'ouverture,
l'écran, les routes, ce que disent les pages publiques).

---

## Les pannes et leur cause

| Ce qu'on voit | Ce que c'est |
|---|---|
| La tuile n'existe pas | la fonction n'est pas ouverte à l'espace, ou nos identifiants manquent |
| « À vérifier » sur la carte | la liaison est rompue, ou le compte ne porte plus l'autorisation de lire : « Relier de nouveau » |
| L'assistant dit qu'aucun dossier n'est ouvert | la personne a tout refermé — ou a relié un AUTRE compte (ses dossiers étaient ceux de l'ancien) |
| « introuvable dans les dossiers ouverts » | le fichier est ailleurs, a été déplacé, ou l'identifiant a été recopié de travers |
| « n'a pas répondu » | panne du fournisseur, quota de NOTRE application, ou API non activée dans la console de Google |
| `[dossiers] … erreur inattendue` dans le journal | à lire : seul le NOM de l'erreur y figure, jamais un contenu |
| « La limite de lectures … est atteinte » | l'un des deux freins de la journée |

---

## Ce qui tient la sécurité — à ne pas défaire

- **Tout passe par l'enclos.** Aucun outil, aucune route ne remet à un
  assistant un élément qui n'a pas été resitué. L'écran où l'on coche, lui,
  parcourt le stockage sans enclos — c'est la personne qui regarde chez elle —
  mais ne rend que des noms de dossiers, à elle seule, et n'en garde rien.
- **Chaque requête porte la personne** (`user_id`). La base cloisonne par
  entreprise, pas par personne.
- **Le nom d'un dossier vient du fournisseur**, jamais du navigateur : le
  dossier est relu avant d'être enregistré.
- **La racine ne se coche pas.**
- **Les outils n'existent que pour qui a ouvert des dossiers**, et revérifient
  en s'exécutant ce qui est ouvert à l'instant.
- **Aucune route de ce branchement ne répond 429** : le pare-feu bannirait
  l'adresse de toute une entreprise pour des dossiers dépliés trop vite.
- **Le rangement ne reprend que les dossiers que NØDE OS a créés**
  (`isAppAuthorized`, `lib/google-drive/drive.ts`) : avec la lecture, le même
  compte Google voit désormais tous les dossiers, y compris un « NØDE OS » ou un
  « Factures » que la personne aurait créé elle-même.
- **Cesser la lecture des rendez-vous ne délie plus un compte qui lit des
  dossiers**, et l'inverse (`porteQueLaLecture`, `porteQueLesDossiers`).
