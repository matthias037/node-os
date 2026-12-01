# Envoyer depuis une boîte Microsoft 365

> Ce que fait l'envoi par Microsoft 365, comment l'éprouver sur une vraie boîte,
> comment l'ouvrir, et quoi regarder quand il casse.
>
> Il s'appuie sur la liaison du compte Microsoft décrite dans
> [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) : même application, même adresse de
> retour, même accord de l'administrateur. Lisez-le d'abord.

---

## Pourquoi cela existe

Microsoft a retiré l'authentification par mot de passe de ses boîtes. La
messagerie de NØDE OS se raccorde par IMAP et SMTP, avec un mot de passe : une
boîte Microsoft 365 la refuse. Une entreprise sous Microsoft 365 ne pouvait donc
envoyer **ni devis, ni facture, ni relance** depuis NØDE OS — et Autopilot comme
Growth, qui partent de la boîte du client, y restaient muets.

Désormais, une personne relie **sa** boîte depuis **Paramètres → Boîtes mail**.
Ses messages partent par l'API de Microsoft, de son adresse, et se retrouvent
dans ses « Éléments envoyés ».

| | Boîte par mot de passe (Gmail, OVH…) | Boîte Microsoft 365 |
|---|---|---|
| Ce qui s'y connecte | Frappe, en IMAP et SMTP | le launcher, par l'API de Microsoft |
| Secret gardé | le mot de passe, chez Frappe | un jeton, chiffré, dans `comptes_relies` |
| Envoi | oui | oui |
| **Réception dans NØDE OS** | oui | **à part**, à la demande du titulaire — voir [`RECEPTION-MICROSOFT-365.md`](RECEPTION-MICROSOFT-365.md). Sans elle, les réponses arrivent dans Outlook |
| Envoi programmé | oui | **non**, refusé en le disant |
| Pièces jointes | selon l'hébergeur | **1,8 Mo au total** |
| Boîte partagée (contact@) | oui | **non** — personnelle seulement |
| Qui consent | personne | l'administrateur Microsoft 365, une fois |

**À dire tel quel à un client** : relier sa boîte, c'est **envoyer** ; cela ne
**lit** rien. Pour l'envoi, nous ne demandons à Microsoft que le droit d'envoyer
(`Mail.Send`) et de lire le profil de la personne (`User.Read`, pour connaître
l'adresse de sa boîte). C'est aussi pourquoi les pièces jointes sont
plafonnées : au-delà, Microsoft exige un droit de lecture et d'écriture sur la
boîte entière, que nous ne demandons pas.

Recevoir ses messages ici est un **second geste**, que son titulaire fait ou ne
fait pas, et qui demande une autorisation de plus (`Mail.Read`) :
[`RECEPTION-MICROSOFT-365.md`](RECEPTION-MICROSOFT-365.md).

---

## Où passe un message

Tout envoi du produit traverse une seule fonction, `expedier()`
(`launcher/src/lib/mail/envoi.ts`) : l'écran de la messagerie, l'envoi d'un
devis ou d'une facture, Autopilot, Growth, l'Atelier. C'est là, et là seulement,
qu'une boîte `microsoft` est aiguillée vers `lib/mail/envoi-microsoft.ts` :

1. le jeton du **titulaire** de la boîte, les pièces, leur taille — tout ce qui
   peut refuser est vérifié avant d'écrire quoi que ce soit ;
2. le message est enregistré chez Frappe, marqué « en cours d'envoi » ;
3. il est remis à Microsoft ;
4. accepté → « envoyé » ; refusé → l'enregistrement est retiré et la personne
   lit pourquoi ; **pas de réponse** → il reste, « en cours », et la personne
   est prévenue qu'il est *peut-être* parti.

Chez Frappe, la boîte n'a qu'un **point d'ancrage** : un compte de messagerie
éteint dans les deux sens, qui ne relève rien et n'envoie rien. Il n'existe que
pour que les messages envoyés aient une boîte à laquelle se rattacher.

⚠️ **Growth** : « Arrêter dès qu'on répond » se lit dans les messages *reçus*.
Une boîte Microsoft 365 n'en reçoit ici que si son titulaire a mis la réception
en service. Sans elle — ou si elle s'est arrêtée d'office — une séquence qui
porte cette règle et part de cette boîte est **mise en pause**, avec le motif :
sans cela, elle relancerait quelqu'un qui a déjà répondu dans Outlook.

---

## En passant : l'envoi d'un DEVIS était refusé pour tout le monde

Trouvé le 7 octobre 2026 en vérifiant ce chemin sur un vrai Frappe, et **sans
rapport avec Microsoft** : cela touchait toutes les boîtes.

Tout envoi part avec le compte de service de l'espace. Frappe exige, pour
envoyer un document par e-mail, le droit « e-mail » **sur ce document**. Le
compte de service l'a sur les factures (rôle « Accounts User »), **pas sur les
devis**. « Envoyer la facture par e-mail » marchait ; « Envoyer le devis par
e-mail » était refusé (`PermissionError`) — mesuré avec les rôles exacts du
serveur. Aucun test ne le voyait : aucun ne parle à un vrai Frappe.

Corrigé dans `launcher/src/lib/mail/droit-ecriture.ts`
(`assurerEnvoiDesDocuments`) : au premier envoi d'un devis sur un site, le
launcher donne au rôle dédié « NodeOS Mail Service » le droit de **lire,
imprimer et envoyer** un devis — rien d'autre — par le gestionnaire de
permissions de Frappe. Les règles d'origine du doctype sont copiées telles
quelles ; les commerciaux gardent les leurs.

Le constater sur un site, en lecture seule (remplacer `SITE`) :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec -i crm-frappe-1 sh -c "cd /home/frappe/frappe-bench/sites && ../env/bin/python - 2>/dev/null"' <<'PY'
import frappe
frappe.init(site="SITE.node-os.fr", sites_path="."); frappe.connect()
frappe.set_user("nodeos-service@nodeos.local")
print({d: {p: bool(frappe.has_permission(d, p)) for p in ("read", "print", "email")} for d in ("Quotation", "Sales Invoice")})
frappe.destroy()
PY
```

Avant le premier envoi d'un devis : `Quotation` à `False` partout. Après :
`True` partout. Un **nouveau** bouton « envoyer par e-mail » sur un autre type
de document demande la même vérification (`DOCUMENTS_A_OUVRIR`).

---

## L'ouverture — fermée par défaut, et à part de l'agenda

Un réglage dans le `.env` du serveur : `MICROSOFT365_COURRIER_ESPACES`, à la
même grammaire que `MICROSOFT365_ESPACES` (vide ou `ferme` = personne ;
`id,id` = ces entreprises, et l'essai y est proposé ; `*` = tous).

**L'un n'ouvre pas l'autre.** L'agenda peut avoir fait ses preuves avant
l'envoi d'e-mails ; chacun a son réglage.

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh MICROSOFT365_COURRIER_ESPACES
```

Fermé, l'écran ne montre rien — ni bouton, ni lien. Il dit seulement, à qui
saisit une adresse hébergée chez Microsoft 365, qu'un mot de passe serait
refusé par Microsoft (reconnu aux serveurs saisis ou à l'enregistrement MX du
domaine, `lib/mail/hebergeur.ts`).

---

## L'éprouver sur une vraie boîte — avant de l'ouvrir à qui que ce soit

Tout a été écrit contre la documentation de Microsoft (`user: sendMail`, format
MIME) et éprouvé contre des doubles. **Rien n'a été vu partir d'une vraie
boîte.** Il faut un compte Microsoft 365 **professionnel** avec une boîte
Exchange Online, dont on peut approuver une application (un essai gratuit de
Microsoft 365 Business Basic en donne un).

1. poser l'identifiant de l'espace dans `MICROSOFT365_COURRIER_ESPACES` ;
2. **Paramètres → Boîtes mail** → « Relier ma boîte Microsoft 365 » ; sur
   l'écran de Microsoft, cocher le consentement **pour l'organisation** ;
3. de retour : « Votre boîte Microsoft 365 est reliée », et la boîte figure dans
   la liste, à **l'adresse de la boîte** (pas forcément l'identifiant de
   connexion) ;
4. **« M'envoyer un message d'essai »** : Microsoft dit s'il l'a pris ; c'est en
   le voyant arriver dans Outlook qu'on sait qu'il est parti. **S'il n'arrive
   pas, ne pas ouvrir, et me le dire** ;
5. envoyer un vrai devis à une adresse **extérieure** (Gmail), avec son PDF :
   il arrive, le PDF s'ouvre, l'expéditeur est la bonne adresse, et le message
   figure dans « Éléments envoyés » d'Outlook **et** sur la fiche du devis ;
6. si une autre boîte de l'espace est relevée : répondre depuis NØDE OS, par la
   boîte Microsoft 365, à un message qu'elle a reçu. Chez le destinataire, la
   réponse s'affiche-t-elle dans le fil du message d'origine ?
7. joindre un fichier de 3 Mo : refusé **avant** l'envoi, avec les deux tailles.

Ce que l'essai doit trancher, et que la documentation ne dit pas assez :

- Microsoft garde-t-il **notre** identifiant de message (`Message-ID`) ? S'il le
  remplace, le chaînage des réponses ne tiendra pas chez nous ;
- la limite de taille **réelle** d'une requête (nous nous arrêtons à 3,5 Mo de
  corps, sous les 4 Mo annoncés) ;
- le consentement : `Mail.Send` se donne-t-il sans l'administrateur dans une
  organisation réglée par défaut ? Nous supposons que **non**.

---

## Les boîtes Outlook.com (outlook, hotmail, live, msn)

Écrit le 14/10/2026, à la demande de Matthias. **Jamais vu sur un vrai compte.**

Microsoft n'accepte plus de mot de passe sur ces boîtes depuis le 16/09/2024
(ni IMAP, ni SMTP) : elles se relient comme une boîte Microsoft 365, par le
compte, et deviennent la même chose chez nous — une ligne de `mail_boites` au
transport `microsoft`, qui envoie par `/me/sendMail` et reçoit, sur demande, par
la même relève. Ce qui change :

| | Microsoft 365 | Outlook.com |
|---|---|---|
| Application chez Microsoft | celle de la connexion | une **seconde**, « comptes personnels uniquement » |
| Porte | `organizations` | `consumers` |
| Réglages | `MICROSOFT_OAUTH_CLIENT_ID/_SECRET` | `MICROSOFT_OUTLOOK_CLIENT_ID/_SECRET` |
| Annuaire gardé avec la liaison | celui de l'entreprise | `9188040d-6c67-4c5b-b112-36a304b66dad`, le même pour tous |
| Adresse de la boîte | `mail`, et rien d'autre | `mail`, sinon l'identifiant de connexion — Graph laisse `mail` vide pour ces comptes |
| Administrateur | peut devoir approuver | aucun |

**Pourquoi une seconde application.** La connexion à NØDE OS reste fermée aux
comptes personnels, et c'est une décision de sécurité
([`CONNEXION-MICROSOFT.md`](CONNEXION-MICROSOFT.md), étape 1.2) : on ne touche
ni à son application, ni à sa porte. Relier une boîte n'ouvre aucune session —
l'adresse qui compte est celle que Graph rend, et Microsoft n'envoie que depuis
elle. C'est l'annuaire gardé avec la liaison qui dit, à chaque renouvellement,
quelle application reprendre (`lib/comptes-relies/registre.ts`).

**Ouverte là où l'envoi par Microsoft 365 l'est** (`MICROSOFT365_COURRIER_ESPACES`,
et `MICROSOFT365_RECEPTION_ESPACES` pour recevoir), **et seulement si la seconde
application est posée** : sans elle, aucun bouton.

### Inscrire la seconde application

Dans **<https://entra.microsoft.com>**, avec le compte qui a inscrit la première
(même annuaire) : **Entra ID** → **Inscriptions d'application** → **Nouvelle
inscription**.

| Champ | Valeur |
|---|---|
| **Nom** | `NØDE OS — Outlook.com` — ce que vos clients liront à l'écran de Microsoft ; distinct de la première, pour ne pas renouveler le secret de la mauvaise dans 24 mois |
| **Types de comptes pris en charge** | **Comptes Microsoft personnels uniquement** |
| **URI de redirection** | plateforme **Web**, puis : `https://node-os.fr/api/auth/microsoft/callback` — la même que la première |

Puis, comme pour la première :

1. **Vue d'ensemble** → copier **ID d'application (client)** ;
2. **Certificats et secrets** → **Nouveau secret client** (24 mois) → copier la
   colonne **« Valeur »**, pas « ID secret » (le script refuse un « ID secret ») ;
   **noter la date d'expiration avec un rappel un mois avant** ;
3. **aucune autorisation d'API à ajouter** : elles sont demandées au moment où
   une personne relie sa boîte (`User.Read`, `Mail.Send`, et `Mail.Read` si elle
   veut recevoir).

Poser les deux clés — après la livraison du code qui les lit :

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh MICROSOFT_OUTLOOK_CLIENT_ID MICROSOFT_OUTLOOK_CLIENT_SECRET
```

Facultatif, ensuite : **Personnalisation et propriétés** → **Domaine de
l'éditeur** → `node-os.fr`. Le fichier de preuve
(`/.well-known/microsoft-identity-association.json`) liste les deux applications
dès que les clés sont posées.

### L'éprouver

1. **Paramètres → Boîtes mail** : deux boutons, « Relier ma boîte Microsoft 365 »
   et « Relier ma boîte Outlook.com » ;
2. « Relier ma boîte Outlook.com », se connecter avec une adresse outlook ou
   hotmail, accepter ;
3. de retour : « Votre boîte Outlook est reliée », et la boîte figure dans la
   liste **à la bonne adresse** ;
4. « M'envoyer un message d'essai » : il arrive dans la boîte outlook.com, et
   figure dans ses « Éléments envoyés » ;
5. « Recevoir mes messages ici » : les derniers messages arrivent.

Ce que l'essai doit trancher :

- Graph rend-il bien `mail` vide, et l'adresse dans `userPrincipalName` ? Si la
  boîte figure sous une autre adresse que la bonne : **ne pas ouvrir, me le dire** ;
- un compte Microsoft ouvert avec une adresse **Gmail** : nous supposons
  qu'Outlook.com refuse l'envoi (`ErrorSendAsDenied`, comme Exchange) plutôt
  que d'envoyer sous cette adresse ;
- l'écran de Microsoft pour une application à l'éditeur « non vérifié » : il
  avertit ; nous supposons qu'il laisse accepter.

### Une personne n'a qu'UNE liaison Microsoft

`comptes_relies` est unique par personne et par fournisseur. Une boîte
outlook.com **ne prend jamais la place** d'un compte Microsoft 365 déjà relié
(agenda, rendez-vous, dossiers s'arrêteraient) : la route de départ refuse, le
retour le revérifie, l'écran le dit (`deja_pro`). L'écran ne montre d'ailleurs
que le bouton qui va au compte déjà relié.

---

## Les pannes et leur cause

| Ce que la personne lit | Cause | Correction |
|---|---|---|
| « L'autorisation d'envoyer des e-mails n'a pas été donnée… » | compte relié pour l'agenda seulement, ou accord retiré | relier de nouveau la boîte ; l'administrateur approuve si Microsoft le demande |
| « Microsoft refuse d'envoyer depuis … avec le compte relié » (`ErrorSendAsDenied`) | l'adresse de la boîte a changé, ou le compte relié n'est pas le bon | relier le compte qui possède cette adresse |
| « Ce compte n'a pas de boîte Exchange Online » | licence sans messagerie | une licence avec Exchange Online |
| « Microsoft bloque les envois de cette boîte pour l'instant » | limite d'envoi de Microsoft atteinte (Growth, surtout) | elle se lève seule ; espacer la séquence |
| « Microsoft demande de ralentir » | trop d'envois en peu de temps | réessayer après l'attente indiquée |
| « … le message est peut-être parti » | Microsoft n'a pas répondu | regarder « Éléments envoyés » avant de renvoyer |
| « Les pièces jointes pèsent … » | plus de 1,8 Mo au total | alléger, ou envoyer un lien |
| « L'envoi programmé n'existe pas encore pour une boîte Microsoft 365 » | attendu | envoyer maintenant, ou d'une autre boîte |
| Growth : séquence en pause, « … n'est pas relevée par NØDE OS » | « Arrêter dès qu'on répond » depuis une boîte en envoi seul | mettre la réception en service sur cette boîte, choisir une boîte relevée, ou décocher la règle en connaissance de cause |
| La boîte affiche « … n'est plus relié / ne reconnaît plus la liaison » | compte délié, ou liaison rompue chez Microsoft | son titulaire la relie de nouveau |

Les journaux, sans jamais un jeton, une adresse de destinataire ni un objet :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 30m node-os-launcher 2>&1 | grep -E "\[courrier-microsoft\]|\[comptes-relies\]" | tail -20'
```

Combien de boîtes Microsoft 365, par état :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec node-os-postgres psql -U nodeos_admin -d nodeos -c "SELECT transport, etat, count(*) FROM mail_boites GROUP BY 1, 2 ORDER BY 1, 2"'
```

---

## Ce qui tient la sécurité — à ne pas défaire

- **Chacun ne relie que la sienne.** Aucune route ne prend de « pour qui » ; la
  boîte est personnelle (contrainte de la migration 062), et c'est le jeton de
  son **titulaire** qui envoie.
- **L'adresse vient de Microsoft**, pas de la personne : relier son compte ne
  peut pas donner la main sur une adresse déjà déclarée par quelqu'un d'autre,
  ni sur un compte Frappe en service.
- **L'expéditeur est l'adresse de la boîte, et elle seule** — écrite par nous
  dans le message, et revérifiée par Microsoft.
- **Rien ne s'injecte dans un en-tête** : chaque adresse est contrôlée avant de
  composer, un objet ne peut pas porter de saut de ligne, et le compositeur n'a
  le droit de lire ni le disque du serveur, ni une adresse.
- **L'essai n'écrit qu'à soi** : son destinataire est l'adresse de la boîte,
  jamais un paramètre.
- **Une boîte outlook.com ne passe jamais par la porte de la connexion**, ni
  l'inverse : chaque porte refuse l'autre sorte de compte (`compte_personnel`,
  `compte_professionnel`), et la marque « compte personnel » voyage dans l'état
  de la liaison, que la base ne rend qu'à l'identique.
- **Le jeton** ne sort jamais vers le navigateur ni dans un journal, et ne part
  que chez Microsoft (`adresseSure`, redirections interdites).

Tenu par des tests : `npm test` (`microsoft365-courrier`, `mail-envoi-microsoft`,
`boite-microsoft`) et `./ops/essai-connecteurs.sh`.
