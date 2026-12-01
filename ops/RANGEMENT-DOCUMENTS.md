# Ranger ses documents — Google Drive, OneDrive et Dropbox

> Ce que fait le rangement des documents, comment l'éprouver sur un vrai compte,
> comment l'ouvrir, et quoi regarder quand il casse.
>
> Il réutilise le parcours de liaison décrit dans
> [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) — même application, même adresse de
> retour, même accord de l'administrateur chez Microsoft — avec un autre usage
> (`fichiers`) et une autre autorisation.
>
> **Dropbox** (depuis le 08/10/2026) suit le même parcours, mais avec SA propre
> application à déclarer, et un compte qui ne sert qu'à cela : voir
> [« Dropbox — ce qu'il a de différent »](#dropbox--ce-quil-a-de-différent).

---

## Ce que c'est

Un **Dirigeant** ouvre **IA → Connecteurs**, touche la tuile **« Vos
documents »**, relie son Google Drive (ou son OneDrive, ou son Dropbox), coche
ce qu'il veut y ranger, puis **« Commencer à ranger »**. À partir de là, le PDF de chaque
**facture de vente** et de chaque **devis** *validés* est déposé tout seul dans
son stockage, dans les cinq minutes :

```
NØDE OS/                              ← Google : à la racine du Drive
  Factures/2026/ACC-SINV-2026-00012 - Dupont Charpente.pdf
  Devis/2026/SAL-QTN-2026-00007 - Atelier du Nord.pdf
```

Chez Microsoft, le dossier est celui que OneDrive réserve à l'application :
`Apps/<nom de l'application dans Entra>`. Chez Dropbox de même :
`Applications/<nom de l'application>` (« Apps » sur un compte en anglais).

| | Ce que NØDE OS peut faire dans le stockage |
|---|---|
| **Google Drive** — `drive.file` | créer des fichiers, et voir ceux qu'il a créés. Rien d'autre n'est visible : ni les autres dossiers, ni les autres fichiers. C'est Google qui le refuse. Seule autorisation de Drive qui ne soit ni « sensible » ni « restreinte ». |
| **OneDrive** — `Files.ReadWrite.AppFolder` | lire et écrire dans UN dossier, celui de l'application. « The service automatically limits access to a single folder » (documentation de Graph, relevée le 07/10/2026). |
| **Dropbox** — application « App folder », `files.content.write` + `files.metadata.read` | déposer dans UN dossier, celui de l'application, et y constater qu'un nom existe. `files.content.read` n'est pas demandée : NØDE OS ne peut **ouvrir aucun fichier**, pas même là. C'est le type de l'application chez Dropbox qui limite au dossier ; il ne se change pas après coup. |

**Ce que ce n'est pas** — à dire tel quel à un client :

- **pas une sauvegarde** : seuls les PDF des devis et des factures de vente y
  vont. Les sauvegardes restent faites par nos soins, chaque nuit ;
- **pas une synchronisation** : NØDE OS dépose, il ne lit rien, ne modifie
  rien, ne supprime rien. Un fichier supprimé du dossier n'y revient pas ;
- **pas un accès de l'assistant à ses dossiers** : aucun assistant ne lit quoi
  que ce soit dans ce stockage ;
- **pas pour chacun** : c'est le rangement de l'ENTREPRISE, réglé par un
  Dirigeant, et il y en a **un seul** par entreprise. Les fichiers vont dans
  SON stockage ; à lui de partager le dossier avec son comptable.

---

## Comment cela tourne

`ops/scheduler.sh` appelle `POST /api/internal/rangements` toutes les cinq
minutes. La route lance la passe (`lib/rangement/service.ts`) et répond ; pour
chaque entreprise dont le rangement est en service :

1. le Dirigeant est-il toujours Dirigeant ? son compte toujours relié, avec
   l'autorisation des fichiers ? Sinon : **arrêt**, et l'écran dit pourquoi ;
2. le dossier existe-t-il encore ? (Google : supprimé ou à la corbeille →
   **arrêt** ; Microsoft le recrée de lui-même ; Dropbox : le supprimer
   **coupe la liaison**, et c'est elle qui est dite rompue) ;
3. les dépôts à reprendre d'abord, puis ce que Frappe liste comme validé
   (`docstatus = 1`) et modifié depuis le curseur — **douze documents au plus
   par passe**, du plus ancien au plus récent ;
4. pour chacun : une ligne en base avec une clé, le PDF demandé à Frappe par le
   compte de service, le dépôt, puis la note.

**Un document n'est jamais déposé deux fois** : la ligne est écrite AVANT le
dépôt, et un dépôt coupé avant d'avoir été noté est retrouvé à la passe
suivante (Google : par la clé posée sur le fichier ; Microsoft et Dropbox : par
son nom, le dépôt remplace).

**Un PDF qui ne sort pas ne bloque pas les autres** : il est réessayé trois
passes de suite, puis une fois par jour, dix fois en tout. Au-delà, l'écran le
nomme (« 1 document n'a pas pu être rangé »).

**« Depuis quand »** : le repère est la dernière *modification* du document —
Frappe ne garde pas l'instant de la validation. Une facture ancienne que l'on
règle après l'activation change, et est donc rangée elle aussi, dans le dossier
de son année.

### Les devis, et le compte de service

Le compte de service lit et imprime les factures d'origine, **pas les devis**
(mesuré le 07/10/2026 sur `test1`, avec ses rôles exacts : `PermissionError`).
Avant de lister les devis, la passe pose donc la règle qui existe déjà pour
l'envoi d'un devis par e-mail (`lib/mail/droit-ecriture.ts`,
`assurerEnvoiDesDocuments`) : le rôle dédié du compte de service reçoit
*lire, imprimer, envoyer* sur `Quotation`. Une fois par site.

---

## Ce qu'il y a à faire dans les consoles

### Google — **activer une API** (deux minutes, une seule fois)

Dans la console Google Cloud du projet qui porte la connexion par Google :
*API et services* → *Bibliothèque* → **Google Drive API** → *Activer*.

Sans cela, tout dépôt est refusé (`accessNotConfigured`). C'est rangé « notre
réglage » : le rangement du client n'est **pas** arrêté, l'écran lui dit « nous
regardons pourquoi », et l'alerte `rangements-en-echec` part chez nous.

`drive.file` n'est pas une autorisation « sensible » : pas de validation de
Google à attendre pour elle. Ajouter la portée sur l'écran de consentement
(*Accès aux données*) reste à faire, comme pour l'agenda.

### Microsoft — rien

La même inscription que la connexion, la même adresse de retour. L'autorisation
`Files.ReadWrite.AppFolder` est demandée au moment de relier ; l'administrateur
du client l'approuve avec les autres (le lien d'approbation de l'écran la
porte dès que le rangement est ouvert à son espace).

### Dropbox — **déclarer une application** (dix minutes, une seule fois)

NØDE OS n'a aucune application chez Dropbox pour la connexion : celle du
rangement se déclare à part, sur <https://www.dropbox.com/developers/apps>,
avec le compte Dropbox de l'éditeur.

1. **Create app** → *Scoped access* (selon la version de la console, ce premier
   choix peut porter un autre nom) → **App folder** (et PAS « Full Dropbox » :
   ce choix ne se change plus ensuite) → un nom, puis accepter les conditions de
   l'API de Dropbox — c'est à l'éditeur de le faire. **Ce nom est celui du
   dossier** que chaque client verra dans son Dropbox : « NØDE OS » si Dropbox
   l'accepte, sinon « NODE OS » ;
2. onglet **Permissions** : cocher `files.content.write`, vérifier que
   `files.metadata.read` et `account_info.read` le sont aussi, puis **Submit**
   en bas de page — sans lui, rien n'est enregistré (une bannière de cookies
   peut masquer le bouton). Ne RIEN cocher d'autre — surtout pas
   `files.content.read` ;
3. onglet **Settings** → *OAuth 2* → *Redirect URIs* : saisir exactement
   `https://node-os.fr/api/auth/dropbox/callback`, puis **Add**. Dropbox
   compare au caractère près : c'est l'adresse que le serveur a servie de
   l'extérieur le 08/10/2026 (410 sans état, comme prévu) ;
4. même onglet : relever **App key** et **App secret**, et les poser :

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh DROPBOX_APP_KEY DROPBOX_APP_SECRET
```

Sans les DEUX, le bouton n'est proposé à personne, quel que soit le réglage
d'ouverture.

**L'application naît « en développement »** : elle ne se relie qu'au compte qui
l'a déclarée, puis — après « Enable additional users » — à un nombre limité de
comptes. Au cinquantième compte relié, Dropbox laisse deux semaines pour
demander son approbation (« Apply for production »), faute de quoi plus aucun
nouveau compte ne se relie (relevé dans le guide des développeurs de Dropbox,
le 08/10/2026). **À demander avant d'ouvrir à des clients**, pas après.

---

## L'ouverture — fermée par défaut

Trois réglages du serveur, un par fournisseur, **à part de tous les autres** :

| Réglage | Ouvre |
|---|---|
| `GOOGLE_DRIVE_ESPACES` | le rangement dans Google Drive |
| `MICROSOFT365_FICHIERS_ESPACES` | le rangement dans OneDrive |
| `DROPBOX_ESPACES` | le rangement dans Dropbox |

Même grammaire que les autres liaisons : vide = personne ; des identifiants
d'entreprise séparés par des virgules = elles seules (et l'essai) ; `*` = tous ;
`ferme` pour refermer.

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh
```

Ni l'agenda ni l'import des contacts n'ouvrent le rangement, et un stockage
n'ouvre pas l'autre. Refermer n'efface rien : les passes s'arrêtent, les
fichiers déposés restent chez la personne, le réglage reste en base.

---

## L'éprouver sur un vrai compte — avant de l'ouvrir à qui que ce soit

Tout a été écrit contre les documentations (Drive v3, Microsoft Graph) et
éprouvé contre des doubles (`launcher/tests/donnees/faux-stockages.ts`).
**Aucun vrai fichier n'a encore été déposé dans un vrai stockage.** Le côté
Frappe, lui, a été rejoué sur un vrai site (`test1`, en lecture seule) : la
liste des factures validées, le tri, et le PDF d'une facture.

**Avec Google** — n'importe quel compte Google :

1. activer « Google Drive API » (plus haut), poser l'identifiant de l'espace
   dans `GOOGLE_DRIVE_ESPACES` ;
2. **IA → Connecteurs** : une tuile « Vos documents » → « Relier Google
   Drive » ;
3. sur l'écran de Google : choisir le compte ; si « Google n'a pas validé cette
   application » s'affiche, *Paramètres avancés* → *Accéder à NØDE OS* ;
   **laisser cochée** la ligne de Google Drive ;
4. de retour : « Google Drive relié : votre adresse ». Cocher, choisir
   « À partir d'aujourd'hui », **« Commencer à ranger »** ;
5. **« Déposer un fichier d'essai »** : ouvrir le dossier (« Ouvrir le
   dossier ») — un dossier « NØDE OS » à la racine du Drive, et dedans
   « Essai de rangement NØDE OS.txt » ;
6. valider une facture de vente, attendre cinq minutes (ou « Ranger
   maintenant ») : `Factures/<année>/<numéro> - <client>.pdf` est dans le
   dossier, et **s'ouvre** ;
7. faire de même avec un devis ; recommencer « Ranger maintenant » : rien n'est
   déposé une seconde fois ;
8. mettre le dossier « NØDE OS » à la corbeille, « Ranger maintenant » :
   l'écran dit « Le dossier a été supprimé… le rangement s'est arrêté ».

**Avec Microsoft** — un compte Microsoft 365 **professionnel** qui a un
OneDrive, dont on peut approuver une application. Les mêmes étapes, avec
`MICROSOFT365_FICHIERS_ESPACES` ; à l'étape 3, cocher le consentement « pour le
compte de votre organisation ».

**Avec Dropbox** — n'importe quel compte Dropbox, gratuit compris ; tant que
l'application est « en développement », celui qui l'a déclarée :

1. déclarer l'application et poser sa clé (plus haut), poser l'identifiant de
   l'espace dans `DROPBOX_ESPACES` ;
2. **IA → Connecteurs**, depuis un **navigateur** (pas l'application de
   bureau) : « Vos documents » → « Relier Dropbox » ;
3. sur l'écran de Dropbox : *Autoriser* ;
4. de retour : « Dropbox relié : votre adresse », et un bouton « Délier » à
   côté. Cocher, « Commencer à ranger » ;
5. « Déposer un fichier d'essai » : dans son Dropbox, **Applications** (ou
   **Apps**) → le dossier de l'application → « Essai de rangement NØDE OS.txt » ;
6. valider une facture dont le client porte un **accent** (« Société… ») :
   `Factures/<année>/<numéro> - <client>.pdf` y arrive, sous le bon nom, et
   **s'ouvre** ;
7. « Retirer » : l'écran annonce que Dropbox sera délié ; ensuite, dans
   <https://www.dropbox.com/account/connected_apps>, NØDE OS **n'y figure
   plus**, et le dossier et ses fichiers sont toujours là ;
8. relier de nouveau, remettre en service, puis **supprimer le dossier de
   l'application** dans Dropbox, « Ranger maintenant » : l'écran doit dire
   « La liaison avec Dropbox ne vaut plus… ».

Ce que l'essai doit trancher, et que la documentation ne dit pas assez :

- **Dropbox** : le nom « NØDE OS » est-il accepté pour l'application (donc
  pour le dossier) ? Sinon l'écran dit déjà « le dossier de NØDE OS », sans
  supposer son nom ;
- **Dropbox** : supprimer le dossier coupe-t-il vraiment la liaison (c'est ce
  que répond l'équipe de Dropbox sur son forum, pas sa documentation) ? Si
  Dropbox le recréait au dépôt suivant, le rangement continuerait simplement —
  et la phrase « cela arrive quand le dossier est supprimé » serait à retirer ;
- **Dropbox** : « Retirer » fait-il bien disparaître NØDE OS des applications
  reliées (révocation par un jeton d'accès obtenu pour l'occasion) ?
- **Dropbox** : l'écran d'autorisation s'ouvre-t-il dans l'application de
  bureau ? Il est tenu pour « navigateur seulement », comme Google : si
  l'essai montre le contraire, le bouton peut y être proposé ;

- Google affiche-t-il une **case à cocher** pour Drive ? (Décochée, la personne
  lit « Vous avez décoché l'accès à Google Drive » : le vérifier une fois.)
- le PDF déposé **s'ouvre-t-il** dans l'aperçu de Drive et de OneDrive ?
- chez Microsoft : `Files.ReadWrite.AppFolder` est-elle bien acceptée pour un
  compte **professionnel**, et le dossier apparaît-il sous `Apps/` ? La page de
  référence des autorisations ne la cite que pour les comptes personnels ;
  l'article « Using app folder in OneDrive and SharePoint » dit qu'elle vaut
  pour les deux. **C'est le point le moins sûr du lot.**
- le nom du dossier chez Microsoft est celui de l'application dans Entra :
  est-ce bien « NØDE OS », ou un nom technique à changer dans le portail ?

**Si un fichier manque, ne s'ouvre pas, ou arrive ailleurs que dans le dossier :
ne pas ouvrir, et me le dire.**

---

## Les essais sans compte

```bash
cd "chemin/vers/node-os/launcher" && npm test
```

```bash
cd "chemin/vers/node-os" && ESSAIS=rangement ./ops/essai-connecteurs.sh
```

```bash
cd "chemin/vers/node-os" && ESSAIS=dropbox ./ops/essai-connecteurs.sh
```

Les deux derniers montent une base PostgreSQL jetable et y font tourner le vrai
code du rangement sous les vrais rôles : le cloisonnement entre entreprises, ce
que le rôle d'exploitation peut lire, les reprises, les arrêts d'office, la
reprise par un autre Dirigeant, le changement de compte — et, pour Dropbox, la
contrainte qui l'admet, le compte délié avec le rangement, et le retour arrière
de la migration 068.

---

## Ce qui reste chez le fournisseur

Tout. Les fichiers sont dans le stockage de la personne : arrêter le rangement,
le retirer, délier son compte ou fermer son espace **n'en retire aucun**. NØDE
OS ne garde chez lui que la liste de ce qu'il a déposé (le numéro du document,
le nom du fichier, son identifiant chez le fournisseur) — jamais le PDF.

Délier son compte (panneau de l'agenda, « Retirer la liaison ») emporte le
rangement : il s'appuie sur ce compte.

---

## Dropbox — ce qu'il a de différent

- **Un compte qui ne sert qu'à cela.** Un compte Google ou Microsoft 365 sert
  aussi à l'agenda, aux rendez-vous, au courrier ; un compte Dropbox, au
  rangement seulement (`FournisseurDeCompte`, `lib/comptes-relies/fournisseurs.ts`).
  La base refuse d'ouvrir chez lui une liaison d'un autre usage (migration 068).
- **Il ne survit pas au rangement.** « Retirer » le rangement, le passer chez
  Google Drive ou OneDrive, ou cliquer « Délier » : le compte Dropbox est
  supprimé de chez nous **et** son accès révoqué chez Dropbox
  (`delierStockageSeul`). Aucun autre écran ne le montrerait.
- **Sa propre application, sa propre adresse de retour**
  (`/api/auth/dropbox/callback`), qui ne reçoit que des liaisons.
- **Le secret de l'application, pas PKCE** : c'est le parcours que Dropbox
  documente pour un serveur (`lib/dropbox/oauth.ts` dit pourquoi).
- **Pas de lien « Ouvrir le dossier »** : Dropbox ne donne pas l'adresse du
  dossier de l'application. L'écran dit où il est.
- **Les dossiers se désignent par leur chemin** : un sous-dossier *renommé*
  n'est pas suivi — le dépôt suivant recrée « Factures » à côté (chez Google et
  Microsoft, un dossier renommé garde son identifiant).
- **Un jeton vaut quatre heures.** Quand Dropbox refuse un jeton tenu pour
  valide, la passe le fait renouveler **tout de suite** : c'est ainsi qu'une
  liaison rompue est dite dans les cinq minutes, et non quatre heures plus tard
  (cela vaut désormais pour les trois stockages).

---

## Les pannes et leur cause

Le journal du launcher, sans rien d'un client :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 30m node-os-launcher 2>&1 | grep -E "\[rangement\]|\[comptes-relies\]" | tail -20'
```

Combien de rangements, et comment ils se portent (le rôle d'exploitation ne lit
que ces colonnes) :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec node-os-postgres psql -U nodeos_admin -d nodeos -c "SELECT count(*) AS rangements, count(*) FILTER (WHERE actif) AS en_service, max(derniere_passe_le) AS derniere_passe, sum(echecs_de_suite) AS echecs FROM rangements"'
```

| Ce qu'on lit | Ce que c'est | Qui agit |
|---|---|---|
| alerte `rangements-en-echec`, journal `requête refusée par Google Drive (403 accessNotConfigured)` | « Google Drive API » n'est pas activée dans notre projet | nous |
| journal `lecture refusée par Frappe au compte de service — devis` | la règle de lecture des devis n'a pas pu être posée sur ce site | nous (`[mail] permissions`) |
| journal `passe abandonnée après 240 s` | Frappe ou le fournisseur ne répondait plus | nous, si cela dure |
| écran : « Votre Google Drive est plein » | le stockage du client | le client |
| écran : « Le dossier « NØDE OS » a été supprimé » | le client l'a supprimé | le client (« Remettre en service ») |
| écran : « La liaison ne vaut plus » | accès retiré chez le fournisseur, ou six mois sans usage — chez Dropbox : NØDE OS retiré des applications reliées, ou **son dossier supprimé** | le client (relier de nouveau) |
| journal `l'application NØDE OS est refusée par Dropbox (invalid_client)` | la clé ou le secret de l'application Dropbox sont faux, ou l'application a été supprimée | nous (`set-vps-keys.sh`) |
| journal `échange dropbox refusé (portees_manquantes)` | `files.content.write` n'est pas cochée (ou pas « Submit ») dans l'onglet Permissions de l'application | nous (console Dropbox) |
| un client ne parvient pas à relier son Dropbox, sans rien dans nos journaux | l'application est encore « en développement », et son compte n'est pas de ceux qu'elle admet | nous (« Enable additional users », puis « Apply for production ») |
| écran : « n'est plus Dirigeant » | la personne a changé de rôle | un Dirigeant le remet en service chez lui |
| alerte `rangements` (HTTP ≠ 200) | la passe ne part plus | nous |

---

## Ce qui tient la sécurité — à ne pas défaire

- **Les deux autorisations sont les plus petites qui existent.** `drive.file`
  et `Files.ReadWrite.AppFolder` : NØDE OS ne voit que son dossier. Passer à
  `drive` ou à `Files.ReadWrite` « pour simplifier » ouvrirait tous les
  fichiers de la personne. **Chez Dropbox, c'est le TYPE de l'application**
  (« App folder ») qui tient cette limite : une application « Full Dropbox »
  verrait tout, avec les mêmes autorisations — et `files.content.read` n'est
  jamais à cocher.
- **Un nom de fichier ne sort pas de son dossier, chez Dropbox non plus** : le
  chemin y est une concaténation, donc une barre ou un « .. » y sont refusés
  une seconde fois, là où il se construit (`cheminDans`, `lib/dropbox/dropbox.ts`).
- **Réservé au Dirigeant, trois fois** : à la route qui envoie chez le
  fournisseur, au retour (relu dans la base), et à **chaque passe** — les
  factures de l'entreprise ne continuent pas d'arriver chez quelqu'un qui n'en
  est plus le Dirigeant.
- **Le compte chez qui l'on range vient de la session**, jamais du navigateur.
- **Un salarié ne reçoit rien** du rangement : ni l'adresse du compte, ni le
  nombre de documents, ni même s'il existe.
- **Le nom d'un client ne peut pas changer de dossier** : le nom du fichier est
  nettoyé (`lib/rangement/nommage.ts`), et l'extension `.pdf` est posée par
  nous, après nettoyage.
- **Le jeton ne part que chez le fournisseur** : chaque adresse est construite
  par nous et revérifiée avant l'appel ; aucune redirection n'est suivie.
- **Le rôle d'exploitation** ne lit de `rangements` que de quoi savoir qui
  relever, et rien de `rangement_fichiers`.
- **Rien d'un fournisseur ni d'un document n'entre dans un journal** : un
  statut, un code, le nom du site.
