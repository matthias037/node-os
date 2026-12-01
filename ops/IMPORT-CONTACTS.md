# Importer ses contacts — Google Contacts et Outlook

> Ce que fait l'import des contacts, comment l'éprouver sur un vrai carnet,
> comment l'ouvrir, et quoi regarder quand il casse.
>
> Il réutilise le parcours de liaison décrit dans
> [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) — même application, même adresse de
> retour, même accord de l'administrateur chez Microsoft — avec une différence
> de fond : **rien n'est gardé de l'accès**.

---

## Ce que c'est

Une personne ouvre **IA → Connecteurs**, touche la tuile **« Vos contacts »**,
puis **« Depuis Google »** (ou « Depuis Outlook »). Elle donne chez le fournisseur une autorisation de **lecture seule**,
NØDE OS lit son carnet **une fois**, et le lui présente. Elle coche les
contacts qui deviennent des **pistes** du CRM. Le reste est effacé.

| | Import par fichier (existant) | Import depuis le compte |
|---|---|---|
| Geste | exporter un fichier, le déposer à l'assistant du CRM | un clic, puis cocher |
| Ce que NØDE OS lit | le fichier déposé | six champs par contact : prénom, nom, organisation, fonction, **une** adresse e-mail, **un** téléphone |
| Accès gardé | aucun | **aucun** : ni jeton, ni de quoi en redemander un |
| Ce qui entre dans le CRM | ce que la personne confirme | ce que la personne coche — **rien n'est coché d'avance** |
| Comptes personnels | — | Google : oui ; Microsoft : non (comptes professionnels) |

**Ce que ce n'est pas** — à dire tel quel à un client :

- **pas une synchronisation** : c'est une copie à un instant donné. Ce qui
  change ensuite dans le carnet ne revient pas dans NØDE OS, et ce qui change
  dans le CRM ne repart pas dans le carnet ;
- NØDE OS **n'écrit rien** dans le compte ;
- il ne lit ni adresse postale, ni anniversaire, ni note, ni photo : la requête
  **nomme** les champs qu'elle veut, les autres ne traversent pas le réseau ;
- chez Google, ni les « autres contacts » que Google collecte de lui-même, ni
  l'annuaire de l'organisation ; chez Microsoft, **le dossier « Contacts »
  seulement**, pas ses sous-dossiers ni les carnets partagés.

Un contact ajouté devient **une piste comme les autres** : les personnes de
l'entreprise qui ont accès au CRM la voient. Le carnet relu, lui, n'est visible
que de la personne — ni d'un collègue, ni de son Dirigeant, ni de nous.

---

## Où passe un carnet

1. `GET /api/contacts/<fournisseur>/lire` : la personne connectée, l'import
   ouvert à son espace, l'écran des pistes non retiré — sinon refus **avant** le
   départ. L'état de la liaison est noté avec l'usage `contacts` ;
2. chez le fournisseur : `contacts.readonly` chez Google avec
   `access_type=online` ; `Contacts.Read` chez Microsoft **sans**
   `offline_access`. Dans les deux cas, le fournisseur ne remet **aucun jeton
   de renouvellement** : l'accès s'éteint de lui-même au bout d'une heure ;
3. au retour (`lib/comptes-relies/retour.ts`), **avant tout enregistrement de
   compte** : le carnet est lu, nettoyé (doublons, contacts sans moyen de les
   joindre), déposé dans `contacts_imports` — et le jeton abandonné. La table
   `comptes_relies` n'est pas touchée : relire son carnet ne crée pas de
   liaison, et ne remplace pas celle de l'agenda ;
4. `/ia/connecteurs/contacts` : la personne relit, cherche, filtre (« sans doute
   professionnels » — proposé, jamais appliqué d'office), coche, ajoute ;
5. chaque piste est créée **par le navigateur, avec la session de la personne**
   (`lib/agents/executer-proposition.ts`, le même code que le copilote du CRM) :
   c'est Frappe qui juge de ce qu'elle a le droit d'écrire, les doublons sont
   écartés (même e-mail, sinon même nom et même entreprise), et un e-mail ou un
   téléphone que Frappe refuserait est écarté **en le disant** ;
6. « L'effacer maintenant » le retire aussitôt. Sinon il expire.

**Vingt-quatre heures, tenues par quatre mécanismes** — c'est ce que disent les
pages légales :

- `expire_le` vaut `now() + 24 h` à chaque dépôt (migration 063) ;
- un carnet périmé **n'est plus servi**, même s'il est encore en base : chaque
  lecture filtre sur l'échéance (`lib/contacts/depot.ts`) ;
- il est retiré toutes les cinq minutes par `purgerCarnetsExpires`, appelé par
  la passe des agendas (`/api/internal/agendas`, `ops/scheduler.sh`).
- il n'entre dans **aucune sauvegarde** : `pg_dump` garde la table et laisse
  son contenu (`TABLES_SANS_CONTENU`, `ops/lib/sauvegarde-postgres.sh`). Sans
  cela, un carnet en attente à 03:17 serait resté quatorze jours sur le serveur
  et soixante hors du serveur. Éprouvé sur une base jetable par
  `./ops/essai-sauvegarde.sh` : le carnet déposé ne se lit nulle part dans le
  fichier, et la table revient vide à la restauration.

**L'ajout ne s'acharne pas** (`lib/contacts/relecture.ts`) : un refus n'arrête
pas la suite, mais **cinq refus de suite** arrêtent tout — la cause est alors
commune (session expirée, pas le droit de créer une piste, serveur qui demande
de ralentir), et insister ferait bannir l'adresse par fail2ban (vingt réponses
429 en cinq minutes). Une ligne refusée reste cochée : on corrige, on reclique.

---

## Ce qu'il y a à faire dans les consoles

### Google — **activer une API** (deux minutes, une seule fois)

Même application et même adresse de retour que la connexion. Mais Google exige
que l'API soit **activée pour le projet** :

1. <https://console.cloud.google.com/apis/library/people.googleapis.com>, avec
   le projet qui porte les identifiants de la connexion Google ;
2. cliquer **Activer**.

Sans cela, la lecture répond `SERVICE_DISABLED` : la personne lit « La lecture
des contacts n'est pas encore activée de notre côté… », et le journal porte
`[contacts] lecture google refusée (requete 403 SERVICE_DISABLED)`. **Aucune
alerte ne part** : ce refus-là ne se voit que dans le journal, ou parce que la
personne nous l'écrit.

**La validation par Google** vient ensuite, avant d'ouvrir aux clients :
`contacts.readonly` est une autorisation que Google classe « sensible ». Écran
de consentement → *Accès aux données* → ajouter
`https://www.googleapis.com/auth/contacts.readonly`, puis demander la
validation. Tant qu'elle n'est pas faite, Google affiche « Google n'a pas
validé cette application » et limite à cent comptes : acceptable pour l'essai
(l'écran dit quoi cliquer), pas pour un client.

### Microsoft — rien

Aucune autorisation n'est à déclarer d'avance : `Contacts.Read` est demandée au
moment de la lecture. Mais, comme pour l'agenda, **l'administrateur du
Microsoft 365 du client doit approuver NØDE OS une fois** : notre application
n'étant pas celle d'un éditeur « vérifié », une personne ne peut lui accorder
seule que la simple connexion. Le bloc le dit avant le clic et donne le lien à
transmettre — le même que pour l'agenda (`/api/microsoft365/approbation`), qui
fait approuver d'un coup toutes les fonctions ouvertes à l'entreprise.

---

## L'ouverture — fermée par défaut

Deux réglages dans le `.env` du serveur, un par fournisseur :
`GOOGLE_CONTACTS_ESPACES` et `MICROSOFT365_CONTACTS_ESPACES`. Même grammaire que
les autres (vide ou `ferme` = personne ; `id,id` = ces entreprises ; `*` = tous).

**Aucun n'ouvre l'autre, et l'agenda n'ouvre pas le carnet** : relier son
agenda et faire lire son carnet sont deux accords différents.

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh GOOGLE_CONTACTS_ESPACES
```

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh MICROSOFT365_CONTACTS_ESPACES
```

Fermé, l'écran ne montre ni intertitre ni bouton : c'est « Pas encore » qui en
parle. Le bloc n'apparaît pas non plus à qui le Dirigeant a retiré l'écran des
**pistes** — ses contacts n'auraient nulle part où aller.

Refermer l'import ne retire pas les carnets déjà lus : la personne peut encore
les relire et les effacer jusqu'à leur échéance.

---

## L'éprouver sur un vrai carnet — avant de l'ouvrir à qui que ce soit

Tout a été écrit contre les documentations (People API, Microsoft Graph) et
éprouvé contre des doubles. **Aucun vrai carnet n'a encore été lu.** La forme
d'un refus de Google, elle, a été relevée sur le vrai service le 7 octobre 2026.

**Avec Google** — n'importe quel compte Google qui a des contacts :

1. activer « People API » (plus haut), poser l'identifiant de l'espace dans
   `GOOGLE_CONTACTS_ESPACES` ;
2. **IA → Connecteurs** : une tuile « Vos contacts » apparaît à côté de
   l'agenda → la toucher, puis « Depuis Google » ;
3. sur l'écran de Google : choisir le compte ; si « Google n'a pas validé cette
   application » s'affiche, *Paramètres avancés* → *Accéder à NØDE OS* ;
4. de retour : **« N contacts lus dans votre carnet Google »**, rien de coché ;
5. comparer avec <https://contacts.google.com> : le nombre est-il plausible
   (les contacts sans e-mail ni téléphone, et les doublons, sont écartés) ? les
   noms, entreprises et fonctions sont-ils dans les bonnes colonnes ? le numéro
   est-il le bon quand un contact en a plusieurs ?
6. cocher deux ou trois contacts, « Ajouter » : ils sont dans **CRM → Pistes**,
   avec leurs champs ; recommencer sur les mêmes : « Déjà dans vos pistes » ;
7. « L'effacer maintenant », puis revenir sur Connecteurs : plus de
   carnet en attente.

**Avec Microsoft** — un compte Microsoft 365 **professionnel** avec une boîte
Exchange Online, dont on peut approuver une application. Les mêmes étapes, avec
`MICROSOFT365_CONTACTS_ESPACES` ; à l'étape 3, cocher le consentement « pour le
compte de votre organisation ».

Ce que l'essai doit trancher, et que la documentation ne dit pas assez :

- Google affiche-t-il une **case à cocher** pour la lecture des contacts ? (S'il
  la décoche, la personne lit « L'autorisation de lire vos contacts n'a pas été
  donnée » : le vérifier une fois.)
- les réponses réelles portent-elles bien `metadata.primary` et
  `canonicalForm` comme le code le suppose ?
- un carnet de plus de mille contacts est-il bien lu en entier (la lecture se
  fait par pages de mille chez Google, de cent chez Microsoft) ?
- chez Microsoft : une demande sans `offline_access` revient-elle bien **sans**
  jeton de renouvellement, même quand l'administrateur a approuvé l'agenda ?

**S'il manque des contacts, ou si une colonne est fausse : ne pas ouvrir, et me
le dire.**

---

## Ce qui reste chez le fournisseur

NØDE OS ne garde aucun jeton. Mais l'**accord** donné reste inscrit dans le
compte de la personne — chez Google sous *Compte → Sécurité → Applications
tierces*, chez Microsoft dans *Mes applications* ou, pour l'accord de
l'administrateur, dans Entra. Sans jeton, cet accord ne nous sert à rien : pour
relire, il faut que la personne repasse elle-même par le bouton.

⚠️ **Nous ne le révoquons pas nous-mêmes, et c'est voulu.** Chez Google, révoquer
un jeton retire l'accord de **toute** l'application pour ce compte : la liaison
de l'agenda de la même personne tomberait avec. Une personne qui retire NØDE OS
de ses applications tierces doit donc s'attendre à devoir relier de nouveau son
agenda.

---

## Les pannes et leur cause

| Ce que la personne lit | Cause | Correction |
|---|---|---|
| Pas de tuile « Vos contacts » | l'espace n'est pas dans le réglage, les clés de la connexion sont vides, ou l'écran des pistes lui a été retiré | le réglage ci-dessus ; *Paramètres → Accès aux écrans* |
| « La lecture des contacts n'est pas encore activée de notre côté… » | « People API » n'est pas activée pour le projet Google | « Ce qu'il y a à faire dans les consoles » |
| « L'autorisation de lire vos contacts n'a pas été donnée… » | la personne a décoché la ligne sur l'écran de Google | recommencer en la laissant cochée |
| « Vous êtes revenu sans donner l'autorisation » | fenêtre refermée, ou « Annuler » — chez Microsoft, aussi : « Approbation requise » puis retour | recommencer ; chez Microsoft, faire approuver par l'administrateur |
| « … l'administrateur de votre organisation bloque les applications tierces, ou doit approuver NØDE OS » | Google Workspace ou Microsoft 365 réglé ainsi | l'administrateur autorise NØDE OS (lien d'approbation chez Microsoft) |
| « Ce carnet ne contient aucun contact que l'on puisse joindre » | carnet vide, ou contacts sans e-mail ni téléphone | rien à importer |
| « Ce compte Microsoft n'a pas de boîte Exchange Online » | licence sans messagerie : pas de carnet | une licence avec Exchange Online |
| « La lecture doit se terminer dans le navigateur où elle a commencé » | autre navigateur, navigation privée, cookies bloqués | recommencer dans le même navigateur |
| Dans l'application de bureau, pas de bouton Google | Google refuse son écran de connexion dans une application | relire depuis un navigateur |
| « 5 refus de suite : l'ajout s'est arrêté… » | la cause est commune — le motif est sur les lignes | la corriger (session, droit de créer une piste), puis recliquer |
| « Écarté, car illisible : le téléphone … » sur une ligne | Frappe n'admet dans un téléphone que chiffres, espaces et `+ - . ( )`, vingt caractères au plus | la piste est créée sans ce numéro ; le compléter à la main |
| « Ce carnet est plus long que ce que NØDE OS relit en une fois » | plus de 5 000 contacts utilisables, ou plus de 10 000 fiches | importer par fichier ce qui manque |

Les journaux — jamais un jeton, une adresse de compte ni un contact :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 30m node-os-launcher 2>&1 | grep -E "\[contacts\]|\[comptes-relies\]" | tail -20'
```

Combien de carnets attendent, et jusqu'à quand — les deux seules colonnes que
le rôle d'exploitation peut lire :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec node-os-postgres psql -U nodeos_admin -d nodeos -c "SELECT count(*) AS carnets_en_attente, count(DISTINCT tenant_id) AS entreprises, max(expire_le) AS derniere_echeance FROM contacts_imports"'
```

---

## Ce qui tient la sécurité — à ne pas défaire

- **Rien n'est gardé de l'accès.** La demande ne porte rien qui permette de le
  renouveler, l'échange est fait en mode « ponctuel », et le carnet est lu
  **avant** tout enregistrement de compte. ⚠️ Ne jamais déplacer cette branche
  sous `enregistrerCompte` : la liaison de l'agenda de la personne serait
  remplacée par un jeton qui ne sait que lire des contacts.
- **La lecture seule, et la plus étroite.** `contacts.readonly` et
  `Contacts.Read` : jamais l'écriture, jamais les carnets partagés, jamais les
  « autres contacts ». Relier son agenda ou sa boîte ne redemande jamais la
  lecture des contacts.
- **Le jeton ne part que vers la lecture du carnet** : chez Google, l'adresse
  est revérifiée avant chaque page (`adresseGoogleSure`) et la pagination se
  fait par jeton de page, jamais par une adresse rendue ; chez Microsoft, par le
  client Graph et sa propre garde.
- **Le carnet n'est qu'à la personne** : chaque requête filtre sur elle, la
  table est cloisonnée par entreprise, et le rôle d'exploitation n'en lit que
  deux colonnes (migration 063). Aucune route ne prend de « pour qui ».
- **Rien n'entre dans le CRM sans avoir été coché**, et c'est Frappe, avec la
  session de la personne, qui accepte chaque piste — jamais le compte de
  service.
- **Aucune route ne sert le carnet** : la page de relecture le rend côté
  serveur, à la personne connectée ; la seule route est celle qui l'efface.

Tenu par des tests : `npm test` (`contacts-import`) et
`./ops/essai-connecteurs.sh` (le vrai code contre un vrai PostgreSQL).
