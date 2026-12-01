# Connexion par compte Google — mise en service

> Procédure complète, de la console Google au bouton qui fonctionne.
> Comptez trente minutes. Les valeurs entre `« »` sont à recopier **au
> caractère près** : la moitié des échecs vient d'une URI qui diffère d'un `/`.

---

## Ce que vous mettez en service

Un bouton « Continuer avec Google » sur `/login` et sur l'inscription. La
personne choisit son compte Google, et NØDE OS ouvre sa session — sans mot de
passe à retenir, sans mot de passe à réinitialiser.

**Cette application Google sert à la connexion — et, depuis le 7 octobre 2026,
à relier Google Agenda** (fermé tant que ce n'est pas éprouvé : voir
[`AGENDAS-RELIES.md`](AGENDAS-RELIES.md)). Les connecteurs Google d'origine
(Agenda, Contacts, Drive) ont été retirés du produit le 6 octobre 2026 — ils ne
pouvaient pas aboutir, et aucun client ne les avait jamais reliés. La liaison
de l'agenda qui les remplace revient par **la même adresse de retour** que la
connexion : vous n'en déclarez donc toujours qu'**une**.

---

## Ce qui est déjà fait (rien à faire)

- Le parcours complet côté logiciel : `/api/auth/google/start`, `callback`, le
  ticket à usage unique qui porte la session vers le sous-domaine du client.
- `GOOGLE_OAUTH_REDIRECT_URI` est déjà renseigné sur le serveur.
- Le module Frappe `nodeos_sso` est présent dans le bench.

## Ce qu'il reste (les quatre étapes ci-dessous)

1. Créer l'application dans la console Google et récupérer les deux clés.
2. Poser ces clés sur le serveur.
3. Installer `nodeos_sso` sur les sites existants.
4. Vérifier de bout en bout.

---

## Étape 1 — La console Google

### 1.1 Ouvrir la bonne page

Allez sur **<https://console.cloud.google.com/auth/clients>** avec le compte
Google qui doit posséder l'application (un compte de l'entreprise, pas un compte
personnel — il survivra au départ d'une personne).

En haut à gauche, **sélectionnez le projet** (ou créez-en un, nommé par exemple
`node-os`). Tout ce qui suit se passe dans ce projet.

> Depuis 2025, cette section s'appelle **Google Auth Platform** et non plus
> « Écran de consentement OAuth ». Elle a quatre onglets : **Personnalisation**
> (Branding), **Audience**, **Accès aux données** (Data access), **Clients**.

### 1.2 Configurer l'application (une seule fois)

Si la console affiche un assistant **« Commencer » / « Get started »**,
remplissez-le :

| Champ | Valeur |
|---|---|
| Nom de l'application | `NØDE OS` |
| E-mail d'assistance utilisateur | votre adresse de support |
| Audience | **Externe** |
| Coordonnées | votre adresse e-mail |

Puis, dans l'onglet **Audience**, cliquez sur **Publier l'application**.

⚠️ **Tant que l'application est « en test », seuls les comptes ajoutés en
utilisateurs de test peuvent se connecter.** C'est la cause la plus fréquente
d'un « accès bloqué » chez un client qui vient de s'inscrire.

### 1.3 Créer le client OAuth

Onglet **Clients** → **Créer un client**.

| Champ | Valeur |
|---|---|
| Type d'application | **Application Web** |
| Nom | `NØDE OS — production` |

**Origines JavaScript autorisées** → *Ajouter une URI* :

```
https://node-os.fr
```

**URI de redirection autorisés** → *Ajouter une URI* :

```
https://node-os.fr/api/auth/google/callback
```

Si vous aviez aussi déclaré `https://node-os.fr/api/connectors/oauth/callback`,
vous pouvez la retirer : plus rien n'y répond depuis le 6 octobre 2026. Une seule
adresse de retour suffit pour **tous** vos clients : Google refuse les jokers
(`*.node-os.fr`), le retour se fait donc sur le domaine principal, puis un
ticket à usage unique porte la session vers le sous-domaine du client.

Cliquez sur **Créer**.

### 1.4 Récupérer les deux clés

Une fenêtre affiche :

- **ID client** — ressemble à `1234567890-abc…apps.googleusercontent.com`.
  Ce n'est pas un secret ; il est visible dans les URL.
- **Code secret du client** — commence par `GOCSPX-`.

⚠️ **Le secret n'est affiché qu'une seule fois.** Copiez-le tout de suite dans
votre gestionnaire de mots de passe. Perdu, il ne se retrouve pas : il faut en
créer un autre (voir 1.5).

Ne le collez ni dans un e-mail, ni dans une conversation, ni dans un fichier du
dépôt.

### 1.5 Faire tourner un secret (et retirer l'ancien)

⚠️ **À faire maintenant si un client OAuth existait déjà** : le secret
`GOCSPX-6V5e…` de l'application précédente a circulé en clair (dans le
`docker-compose.yml`, puis dans des échanges). Considérez-le comme public.

Sur la page **Clients**, ouvrez le client concerné :

1. **Ajouter un secret** — un nouveau secret apparaît, copiez-le ;
2. mettez-le en service (étape 2 ci-dessous) et vérifiez que la connexion
   fonctionne ;
3. revenez, et sur l'ancien secret (celui dont la date de création est la plus
   ancienne) : **Désactiver** ;
4. quelques jours plus tard, quand rien n'a cassé : **Supprimer**.

Si l'ancienne application ne sert plus à rien, supprimez-la entièrement.

### 1.6 Ce qui exige une validation Google — et ce qui ne l'exige pas

| Usage | Portées demandées | Validation Google |
|---|---|---|
| **Connexion** (ce runbook) | `openid`, `email`, `profile` | **Non** — portées non sensibles |
| **Écrire dans l'agenda que NØDE OS crée** ([`AGENDAS-RELIES.md`](AGENDAS-RELIES.md)) | `calendar.app.created` | **À demander avant d'ouvrir aux clients** — voir ci-dessous |
| Lire l'agenda de la personne, ses contacts — *n'existe pas dans le produit* | `calendar`, `contacts` | Oui, portées sensibles |
| Lire la boîte Gmail — *n'existe pas dans le produit* | `gmail.readonly`, `gmail.modify` | Oui, portées **restreintes** (audit de sécurité) |

Autrement dit : **la connexion Google fonctionne immédiatement.** La liaison de
l'agenda demande la plus étroite des autorisations d'agenda — elle ne couvre que
les agendas que NØDE OS crée lui-même —, mais tant que Google ne l'a pas validée
pour notre application, l'écran « Google n'a pas validé cette application »
s'affiche et l'usage reste plafonné à cent comptes. C'est tenable pour l'essai,
pas pour un client : la demande de validation est à déposer avant l'ouverture.

Les deux dernières lignes disent ce qu'il faudrait obtenir de Google AVANT de
construire une lecture de l'agenda ou des contacts. C'est un dossier séparé, à
instruire le jour où on les construit.

---

## Étape 2 — Poser les clés sur le serveur

Depuis le dépôt, sur votre machine :

```bash
./ops/set-vps-keys.sh GOOGLE_OAUTH_CLIENT_ID GOOGLE_OAUTH_CLIENT_SECRET
```

Le script demande chaque valeur **sans l'afficher**, la transmet par l'entrée
standard de `ssh` (jamais en argument, qui serait visible dans `ps`), sauvegarde
le `.env` du serveur, puis recrée le conteneur du launcher — sans quoi il ne
relirait pas le fichier.

Laisser une valeur vide = ne pas toucher à la ligne existante.

---

## Étape 3 — Installer `nodeos_sso` sur les sites existants

Frappe n'offre **aucun moyen d'ouvrir une session sans mot de passe** : ce petit
module est la pièce qui le permet. Sans lui, Google renvoie bien la personne
vers NØDE OS, mais la session ne s'ouvre pas — l'échec arrive *après* le
consentement, ce qui rend le diagnostic pénible.

Il est présent dans le bench et prévu pour les **nouveaux** sites (`SITE_APPS`),
mais il doit être installé une fois sur chaque site **déjà créé** :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'for s in $(docker exec crm-frappe-1 bash -lc "ls /home/frappe/frappe-bench/sites | grep node-os.fr"); do docker exec crm-frappe-1 bash -lc "cd /home/frappe/frappe-bench && bench --site $s install-app nodeos_sso"; done'
```

Puis, **obligatoirement**, redémarrer le conteneur Frappe :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker restart crm-frappe-1'
```

⚠️ Un `pkill -HUP` sur gunicorn **ne suffit pas** : les workers gardent leur
chemin d'import et répondent `ModuleNotFoundError` sur *toutes* les requêtes —
Frappe devient indisponible (c'est arrivé). Comptez une minute d'interruption du
CRM et de l'ERP : faites-le à une heure creuse.

Vérification :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec crm-frappe-1 bash -lc "cd /home/frappe/frappe-bench && bench --site node-tech.node-os.fr list-apps" | grep nodeos_sso'
```

---

## Étape 4 — Vérifier

1. Ouvrez <https://node-os.fr/login> : le bouton **« Continuer avec Google »**
   doit apparaître. **S'il est absent**, les clés ne sont pas lues — la page ne
   rend le bouton que si l'identifiant *et* le secret sont renseignés.
2. Cliquez, choisissez un compte Google déjà titulaire d'un espace NØDE OS.
3. Vous devez arriver sur `/apps`, connecté, sur le sous-domaine de l'entreprise.
4. Contrôle des journaux, en cas de doute :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 5m node-os-launcher 2>&1 | grep -i "google\|sso" | tail -20'
```

---

## Les pannes et leur cause

| Ce que vous voyez | Cause | Correction |
|---|---|---|
| Pas de bouton Google sur `/login` | `GOOGLE_OAUTH_CLIENT_ID` ou `_SECRET` vide | Étape 2 |
| `redirect_uri_mismatch` | L'URI déclarée diffère d'un caractère | Recopier exactement les deux URI de 1.3 |
| « Accès bloqué : cette application n'a pas terminé la procédure de validation » | Application restée « en test » | Publier l'application (1.2) |
| Google accepte, puis NØDE OS affiche une erreur de session | `nodeos_sso` absent du site | Étape 3 |
| La connexion cesse du jour au lendemain | Secret désactivé ou supprimé trop tôt | Ajouter un secret (1.5) et le poser |
| Une personne se connecte et n'a pas d'espace | Compte Google inconnu de NØDE OS | Elle doit d'abord s'inscrire, ou être invitée |

---

## Microsoft 365, le second fournisseur

Le même parcours existe pour Microsoft (`MICROSOFT_OAUTH_CLIENT_ID`,
`MICROSOFT_OAUTH_CLIENT_SECRET`, `MICROSOFT_OAUTH_TENANT`). Deux différences à
connaître :

- **une seule URI à déclarer** dans la console Entra : le callback ;
- l'autorité est `organizations`, **jamais** `common` : Microsoft n'affirme pas
  qu'une adresse de compte personnel est vérifiée, et NØDE OS ouvre une session
  sans mot de passe. Un compte professionnel, lui, appartient à un annuaire dont
  le domaine a été prouvé par DNS.

⚠️ **Le secret Entra expire** (24 mois au maximum). Le jour venu, la connexion
Microsoft s'arrête d'un coup. Notez la date d'expiration dans votre agenda dès
la création.
