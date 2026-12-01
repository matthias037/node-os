# Connexion par compte Microsoft 365 — mise en service

> Procédure complète, du centre d'administration Entra au bouton qui fonctionne.
> Comptez vingt minutes. Les valeurs entre `« »` se recopient **au caractère
> près**.
>
> Le parcours Google est décrit dans [`CONNEXION-GOOGLE.md`](CONNEXION-GOOGLE.md) ;
> les deux sont indépendants, et un client peut n'en avoir qu'un.

---

## Ce qui est déjà fait (rien à faire)

- Tout le parcours côté logiciel : `/api/auth/microsoft/start`, le retour sur
  `/api/auth/microsoft/callback`, et le ticket à usage unique qui porte la
  session vers le sous-domaine du client.
- Le bouton **« Continuer avec Microsoft »**, sur la connexion **et** sur la
  création d'espace, où il pré-remplit l'adresse et le nom. Il ne s'affiche que
  si les deux identifiants sont renseignés — sinon il mènerait à un écran
  Microsoft qui échouerait *après* le consentement, donc pour rien.
- Le départ depuis un sous-domaine est ramené sur le domaine principal, sans
  quoi le cookie d'état serait posé au mauvais endroit et le retour refusé sans
  un mot (défaut corrigé le 07/09/2026, sur le parcours Google d'abord).

## Ce qu'il reste

Deux valeurs à récupérer, une commande à lancer. **Une seule adresse de retour à
déclarer**, contrairement à Google qui en demande deux.

---

## Étape 0 — ⚠️ Avoir un annuaire Entra (le mur le plus courant)

**Un compte Microsoft personnel ne suffit pas.** Avec un compte sans annuaire,
la connexion au portail échoue ainsi :

> Le compte d'utilisateur sélectionné n'existe pas dans le client
> « Microsoft Services » et ne peut pas accéder à l'application
> « 74658136-… » dans ce client.

Ce n'est pas une panne : un compte personnel est rattaché à un locataire
partagé, nommé « Microsoft Services », où l'on ne peut rien créer. Il faut un
annuaire à soi. Trois cas :

| Votre situation | Ce qu'il faut faire |
|---|---|
| L'entreprise a Microsoft 365 | Se connecter avec le compte **professionnel**, pas le personnel |
| Un annuaire existe mais le portail ouvre le mauvais | Sélecteur de locataire, en haut à droite — ou se déconnecter de tous les comptes Microsoft du navigateur, puis recommencer |
| Aucun annuaire | Créer un compte Azure (voir ci-dessous) |

### ⚠️ `AADSTS50058` — « a silent sign-in request was sent but no user is signed in »

Autre mur, sur le même chemin, mais d'une tout autre nature : **c'est le
navigateur**, pas le compte. Le portail renouvelle son jeton en arrière-plan,
dans un cadre invisible ; si le navigateur n'y joint pas les cookies de session
Microsoft, la demande part sans identité et Entra la refuse.

La cause est presque toujours un blocage de cookies tiers :

| Navigateur | Ce qui bloque |
|---|---|
| **Safari** (macOS) | **« Empêcher le suivi entre sites »**, activé par défaut — Réglages → Confidentialité |
| Firefox | Protection renforcée en mode « Stricte » |
| Brave / Chrome durci | Boucliers, ou cookies tiers refusés |
| Tous | Bloqueur de publicité ou de pisteurs sur `login.microsoftonline.com` |

Dans l'ordre, du plus rapide au plus sûr :

1. se déconnecter de **tous** les comptes Microsoft :
   <https://login.microsoftonline.com/common/oauth2/v2.0/logout>
2. vider les cookies de `microsoftonline.com`, `microsoft.com`, `azure.com`
3. recommencer dans une fenêtre **normale** de Chrome ou d'Edge, sans extension
   de blocage — c'est le chemin le moins accidenté

⚠️ Corriger ceci vous ramène au mur précédent, il ne le franchit pas : sans
annuaire, le portail refusera toujours. Les deux se traitent l'un après l'autre.

**Créer l'annuaire.** Microsoft l'écrit dans les prérequis de l'inscription
d'application : « un compte Azure avec un abonnement actif ». Le niveau
**gratuit** suffit — l'inscription d'application relève d'Entra ID Free, et
NØDE OS ne consomme aucun service Azure. La création d'un compte Azure demande
en revanche **une carte bancaire pour vérifier l'identité** ; rien n'est prélevé
pour ce que nous utilisons.

1. <https://azure.microsoft.com/free>, s'inscrire avec le même compte Microsoft
2. Un **« Default Directory »** est créé au passage : c'est l'annuaire
3. <https://entra.microsoft.com> ouvre alors normalement, et **Inscriptions
   d'application** apparaît

⚠️ Dans un annuaire *par défaut*, certaines actions d'administration sont
bridées. Si l'inscription est refusée, créez votre propre locataire :
**Entra ID** → **Vue d'ensemble** → **Gérer les locataires** → **Créer**. Son
domaine sera de la forme `<nom>.onmicrosoft.com` — invisible pour vos clients,
qui ne voient que le nom de l'application à l'écran de consentement.

> **Ce n'est pas urgent.** La connexion Google fonctionne, et le code Microsoft
> est déployé : le bouton reste simplement caché tant que les clés sont vides.
> Rien ne se dégrade à attendre.

## Étape 1 — Inscrire l'application dans Entra

### 1.1 Ouvrir le bon écran

Allez sur **<https://entra.microsoft.com>**, avec un compte **professionnel ou
scolaire** (voir l'étape 0) autorisé à inscrire des applications — tout
utilisateur par défaut ; sinon, le rôle **Développeur d'applications**.

Puis : **Entra ID** → **Inscriptions d'application** → **Nouvelle inscription**.

> L'ancien nom était « Azure Active Directory » : les captures d'écran que vous
> trouverez ailleurs peuvent encore le montrer.

### 1.2 Remplir l'inscription

| Champ | Valeur |
|---|---|
| **Nom** | `NØDE OS` — c'est ce que vos clients liront à l'écran de consentement |
| **Types de comptes pris en charge** | l'option **multi-locataires SANS les comptes personnels** (voir ci-dessous) |
| **URI de redirection** | plateforme **Web**, puis : `https://node-os.fr/api/auth/microsoft/callback` |

Le champ d'adresse est annoncé « facultatif » : il ne l'est pas pour nous. Sans
lui, le retour de Microsoft n'a nulle part où aller.

⚠️ **Le libellé de l'option varie d'un portail à l'autre** — « Plusieurs
locataires Entra ID », « Tout locataire Entra ID »… Le critère est stable, lui :
prenez celle qui parle de **plusieurs / tout locataire Entra ID** et qui **ne
mentionne PAS « compte personnel Microsoft »**. Les quatre options se lisent
ainsi :

| Option | Verdict |
|---|---|
| … ce locataire uniquement | ❌ vos clients ne pourraient pas se connecter |
| … tout / plusieurs locataires Entra ID | ✅ **celle-ci** |
| … tout / plusieurs locataires **+ compte personnel Microsoft** | ❌ voir ci-dessous |
| … comptes personnels Microsoft uniquement | ❌ |

> Une SECONDE application, celle des boîtes outlook.com, prend justement cette
> dernière option — elle ne sert jamais à la connexion. Voir
> [`COURRIER-MICROSOFT-365.md`](COURRIER-MICROSOFT-365.md), « Les boîtes
> Outlook.com ».

C'est une décision de sécurité, pas de périmètre commercial :

- Google fournit une revendication `verified_email` : on sait si l'adresse est
  prouvée, et on refuse quand elle ne l'est pas. Microsoft, lui, **avertit que
  sa revendication `email` n'est pas garantie vérifiée**.
- Or c'est sur cette adresse que NØDE OS ouvre une session **sans mot de
  passe**. Sur un compte personnel, quelqu'un peut porter une adresse qu'il ne
  contrôle pas — et entrer dans l'espace d'autrui.
- Un compte professionnel appartient forcément à un annuaire Entra, et un
  domaine ne s'y ajoute qu'après une preuve de propriété DNS. C'est ce
  contrôle-là qui remplace la vérification d'adresse.

Le logiciel refuse en plus, à l'exécution, le locataire réservé aux comptes
personnels (`9188040d-6c67-4c5b-b112-36a304b66dad`) : même si l'inscription
était élargie par erreur, ces comptes seraient rejetés. Ceinture et bretelles.

Cliquez sur **Inscrire**.

### 1.3 Relever l'ID d'application

Sur la page **Vue d'ensemble** de l'application, copiez **ID d'application
(client)** — de la forme `11111111-2222-3333-4444-555555555555`. Ce n'est pas un
secret.

### 1.4 Créer le secret client

**Gérer** → **Certificats et secrets** → onglet **Secrets client** → **Nouveau
secret client**.

| Champ | Valeur |
|---|---|
| Description | `NØDE OS — production` |
| Expire | la durée la plus longue proposée (24 mois au maximum) |

⚠️ **Copiez la colonne « Valeur », pas « ID secret ».** La valeur n'est affichée
**qu'une seule fois** : quittez la page et elle est perdue — il faut alors en
créer une autre. Rangez-la dans votre gestionnaire de mots de passe.

⚠️ **NOTEZ LA DATE D'EXPIRATION DANS VOTRE AGENDA, avec un rappel un mois
avant.** Le jour venu, la connexion Microsoft s'arrête **d'un coup**, sans autre
signal qu'un échec à l'échange, et rien dans l'interface ne l'annonce à
l'avance : le client vous dira seulement que « le bouton ne marche plus ». C'est
la panne la plus prévisible du produit, et la plus facile à éviter. La rotation
se fait avec les mêmes gestes : nouveau secret (1.4), puis étape 2.

### 1.5 Aucune autorisation d'API à ajouter

L'inscription reçoit `User.Read` par défaut ; NØDE OS **ne s'en sert pas**. Les
portées demandées sont `openid`, `email`, `profile` — de quoi savoir qui se
présente, rien de plus. L'identité est lue dans le jeton d'identité renvoyé par
Microsoft, jamais par un appel à Microsoft Graph : c'est pourquoi aucune
autorisation Graph n'est nécessaire.

Il n'y a **ni écran de consentement à publier, ni validation Microsoft à
obtenir** : la connexion fonctionne dès les clés posées.

⚠️ Cela vaut pour la **connexion**. Deux fonctions se servent de la même
application pour demander davantage — au moment où une personne **relie** son
compte, jamais à la connexion, et toujours sans rien déclarer ici :

- son agenda Outlook (`Calendars.ReadWrite`) : [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) ;
- l'envoi depuis sa boîte (`User.Read`, `Mail.Send`) : [`COURRIER-MICROSOFT-365.md`](COURRIER-MICROSOFT-365.md).

Pour celles-là, l'avertissement de la section suivante est un vrai mur :
l'administrateur du Microsoft 365 du client doit approuver NØDE OS, une fois.

### 1.6 « Éditeur non vérifié » — ce que c'est, et pourquoi ça ne bloque pas

Après l'inscription, le portail avertit :

> *End users cannot grant consent to newly registered multitenant apps without
> verified publishers.*

Lu tel quel, cela ressemble à un mur. Ce n'en est pas un **pour nous**, et la
condition exacte est écrite dans la documentation de Microsoft : la restriction
vise les applications *« qui demandent des autorisations allant au-delà de la
connexion de base et de la lecture du profil utilisateur »*.

NØDE OS demande `openid`, `email`, `profile` — c'est-à-dire **exactement** la
connexion de base et la lecture du profil, rien de plus. Le consentement des
utilisateurs reste donc possible sans vérification d'éditeur. C'est une raison
de plus de ne jamais élargir ces portées à la légère : le jour où l'on
ajouterait la moindre autorisation Graph, cette phrase deviendrait un vrai
blocage commercial.

**Ce qu'il en coûte quand même :** l'écran de consentement affichera
**« Éditeur non vérifié »** à vos prospects. Cela n'empêche rien, mais cela se
voit, au pire moment.

⚠️ **Ne perdez PAS de temps sur le « domaine de l'éditeur ».** Le portail
propose de vérifier `node-os.fr` en hébergeant un
`microsoft-identity-association.json`. Pour une application multi-locataires
inscrite **après le 30 novembre 2020** — donc la nôtre — la documentation de
Microsoft est nette : *« seul l'état de vérification de l'éditeur est affiché
dans l'invite de consentement »*, et si l'application n'est pas vérifiée,
*« aucune information relative au domaine de l'éditeur n'apparaît »*.

Autrement dit : vérifier le domaine **ne change rien à ce que voient vos
clients**. C'est seulement un prérequis du badge. Tenté le 07/09/2026, il a
d'ailleurs échoué (`Property publisherDomain has an invalid value`) — et
l'échec était sans conséquence.

Le document est tout de même servi par le launcher, à
`/.well-known/microsoft-identity-association.json`, engendré depuis
`MICROSOFT_OAUTH_CLIENT_ID` : il ne coûte rien et il servira le jour où le
badge sera visé.

**Pour obtenir le badge bleu, plus tard** — c'est **gratuit**, Microsoft ne
facture pas la vérification d'éditeur, mais elle exige trois choses :

1. un compte **Microsoft AI Cloud Partner Program** (ex-MPN) vérifié ;
2. `node-os.fr` ajouté comme **domaine personnalisé vérifié par DNS** dans le
   locataire — un domaine `*.onmicrosoft.com` est explicitement refusé ;
3. ⚠️ l'application doit avoir été inscrite avec un **compte professionnel ou
   scolaire**. Microsoft l'écrit noir sur blanc : *« les applications inscrites
   avec un compte Microsoft ne peuvent pas être vérifiées. »* Une inscription
   faite depuis un annuaire par défaut, avec un compte personnel, devra donc
   être **refaite** depuis un compte de l'annuaire — et le `client_id`
   changera. Ce n'est pas grave tant qu'on le sait à l'avance.

Rien de tout cela n'est nécessaire pour que la connexion fonctionne.

> Un point à connaître pour le support : dans une entreprise cliente qui a
> **désactivé le consentement utilisateur** (réglage courant chez les grands
> comptes), la première personne à cliquer verra « Approbation requise » et
> devra faire valider l'application par son administrateur Entra. C'est une
> décision *chez le client*, pas un réglage de notre côté.

---

## Étape 2 — Poser les clés sur le serveur

Depuis le dépôt, **dans un vrai terminal** (le script demande les valeurs au
clavier : lancé autrement, il ne reçoit rien et conclut « aucune valeur
saisie ») :

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh MICROSOFT_OAUTH_CLIENT_ID MICROSOFT_OAUTH_CLIENT_SECRET
```

Le script lit sans écho, transmet par l'entrée standard de `ssh` (jamais en
argument, qui serait visible dans `ps`), sauvegarde le `.env` du serveur, puis
recrée le conteneur du launcher — sans quoi il ne relirait pas le fichier.

---

## Étape 3 — Vérifier

**Avant même de toucher au navigateur**, une seule commande dit si les clés sont
lues :

```bash
curl -s -o /dev/null -D - "https://node-os.fr/api/auth/microsoft/start" | grep -i "^location:"
```

| Ce qui s'affiche | Ce que ça veut dire |
|---|---|
| `…/login?erreur=microsoft_indisponible` | les clés ne sont pas lues — reprendre l'étape 2 |
| `https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?…` | **c'est en place** |

Dans le second cas, contrôlez trois choses dans l'adresse :

- le mot **`organizations`** — s'il y a `common`, la garde a sauté ;
- votre `client_id` ;
- `redirect_uri=https%3A%2F%2Fnode-os.fr%2Fapi%2Fauth%2Fmicrosoft%2Fcallback`.

Puis, dans le navigateur :

1. <https://node-os.fr/login> **et** <https://node-os.fr/register> affichent le
   bouton **« Continuer avec Microsoft »** à côté de celui de Google.
2. Sur la connexion, cliquez avec un compte **professionnel** dont l'adresse est
   exactement celle d'un espace NØDE OS existant : vous devez arriver sur
   `/apps`, connecté.
3. Sur la création d'espace, le même bouton doit revenir avec l'adresse et le
   nom déjà remplis, et la mention « adresse vérifiée par Microsoft ».

---

## Les pannes et leur cause

| Ce que vous voyez | Cause | Correction |
|---|---|---|
| Pas de bouton Microsoft sur `/login` | `MICROSOFT_OAUTH_CLIENT_ID` ou `_SECRET` vide | Étape 2 |
| « La connexion par compte Microsoft n'est pas disponible » | idem | Étape 2 |
| `AADSTS50011` — l'URI de réponse ne correspond pas | l'URI déclarée diffère d'un caractère | Recopier exactement celle de 1.2 |
| `AADSTS7000215` — secret client incorrect | la colonne « ID secret » copiée au lieu de « Valeur » | Nouveau secret, copier **Valeur** (1.4) |
| `AADSTS700016` — « application introuvable dans l'annuaire … » à la connexion d'un client | **l'application est en LOCATAIRE UNIQUE.** Elle n'existe que chez nous, donc pas chez le client | Entra → l'application → **Authentification** → **Types de comptes pris en charge** → « Plusieurs locataires Entra ID » |
| Le même code, mais l'inscription semblait pourtant multi-locataires | **deux inscriptions coexistent** et la clé posée est celle de la mauvaise | Comparer le `client_id` de la redirection avec l'`appId` de l'application ouverte dans le portail |
| « n'existe pas dans le client Microsoft Services » à la connexion au portail | compte Microsoft **personnel**, sans annuaire | Étape 0 |
| `AADSTS65001` / « Approbation requise » | le client a désactivé le consentement utilisateur | Son administrateur Entra approuve l'application |
| « Les comptes Microsoft personnels ne sont pas acceptés » | compte `outlook.com`, `hotmail.fr`… | Attendu : compte professionnel exigé (voir 1.2) |
| La connexion cesse du jour au lendemain, sans rien changer | **le secret a expiré** | Nouveau secret (1.4), puis étape 2 |
| « Aucun espace NØDE OS n'est rattaché à l'adresse de ce compte » | l'adresse du compte Microsoft n'est celle d'aucun espace — le plus souvent, le mauvais compte a été choisi | Reprendre avec le bon compte, ou créer l'espace |

Les refus sont journalisés côté serveur, sans l'adresse :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 10m node-os-launcher 2>&1 | grep -i "sso-microsoft" | tail -10'
```

---

## Ce que Microsoft partage avec Google, et ce qui diffère

| | Google | Microsoft |
|---|---|---|
| Adresses de retour à déclarer | **une** (connexion) | **une** (connexion) |
| Écran de consentement à publier | oui | non |
| Validation du fournisseur | jamais pour la connexion | jamais |
| Secret | n'expire pas de lui-même | **expire, 24 mois au plus** |
| Comptes personnels | acceptés si l'adresse est vérifiée | **refusés**, par conception |

Le reste est commun : même ticket inter-domaines, même point d'arrivée
`/api/auth/sso/finish` sur le sous-domaine, mêmes messages d'erreur, et la même
règle — l'adresse doit correspondre exactement à celle d'un espace existant.

## L'adresse que Microsoft renvoie : ce qui la rend digne de confiance

Relu dans la documentation de Microsoft le 11/10/2026.

NØDE OS reconnaît quelqu'un par son **adresse** : celle que Microsoft met dans
son jeton (`email`), ou à défaut son identifiant de connexion. Or `email` vient
de l'attribut `mail` de l'annuaire, que l'administrateur d'un annuaire peut
régler sur **n'importe quelle adresse**, y compris d'un domaine qui n'est pas
le sien. Microsoft écrit que les applications « ne doivent jamais utiliser la
revendication email pour autoriser », et que le risque vise précisément les
applications ouvertes à plusieurs annuaires — la nôtre.

Ce qui nous protège est un **comportement par défaut de Microsoft** : il retire
du jeton les adresses dont le propriétaire du domaine n'est pas vérifié, sauf
pour les applications à annuaire unique et celles qui avaient déjà de telles
connexions. Notre inscription d'application n'est dans aucune des deux
exceptions.

**À ne jamais faire** : régler `authenticationBehaviors.removeUnverifiedEmailClaim`
à `false` sur l'inscription d'application. N'importe qui pourrait alors ouvrir
la session d'un autre, en réglant son propre annuaire.

Pour constater le réglage (portail Entra → Graph Explorer, ou `az rest`) :

```
GET https://graph.microsoft.com/v1.0/applications(appId='<ID d'application>')/authenticationBehaviors
```

`removeUnverifiedEmailClaim` absent ou `true` : bon. `false` : à corriger
aussitôt.

**Recommandé, cinq minutes dans le portail** : demander à Microsoft de dire
lui-même si le propriétaire du domaine est vérifié. Inscription d'application →
*Configuration du jeton* → *Ajouter une revendication facultative* → type *ID*
→ cocher `email` et `xms_edov`. Le code le lit déjà : un `xms_edov` à `false`
est un refus (« Microsoft n'a pas confirmé que cette adresse vous
appartient »), pour entrer comme pour s'inscrire. Tant que la revendication
n'est pas demandée, Microsoft ne l'envoie pas et rien ne change.

Le remède de fond serait de reconnaître quelqu'un par son identifiant immuable
chez Microsoft (`tid` + `oid`), gardé à sa première connexion, et non par son
adresse. Ce n'est pas fait.

## S'inscrire par Microsoft (ou Google) : sans mot de passe

Depuis le 11/10/2026, qui crée son espace par « Continuer avec Microsoft » ou
« Continuer avec Google » ne compose plus de mot de passe : son compte est créé
sans, il entre par son fournisseur, et peut en créer un quand il veut par
« Mot de passe oublié » (l'application de bureau en demande un).

- C'est la **preuve en base** qui en décide (`email_verifications`, empreinte
  vide = prouvée par un fournisseur), jamais l'adresse de la page.
- La preuve ne vaut que dans le **navigateur qui l'a obtenue** : un témoin
  signé (`nodeos_preuve`, une heure, illisible par la page) est exigé par
  `/api/auth/register`. Il demande `LAUNCHER_ENCRYPTION_KEY` (32 octets) ;
  sans elle l'inscription marche encore, sans cette attache, et le journal le
  dit.
- Le retour de Microsoft **dépose désormais la preuve** : avant cette date,
  aucune inscription par Microsoft ne pouvait aboutir (« cette adresse n'a pas
  été vérifiée » au dernier écran).

Essais : `tests/inscription-fournisseur.test.mts`, et sur une vraie base
`ESSAIS=inscription ./ops/essai-connecteurs.sh`.
