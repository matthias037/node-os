# Recevoir dans NØDE OS les messages d'une boîte Microsoft 365

> Ce que fait la relève d'une boîte Microsoft 365, comment l'éprouver sur une
> vraie boîte, comment l'ouvrir, et quoi regarder quand elle casse.
>
> Elle s'appuie sur la boîte d'envoi décrite dans
> [`COURRIER-MICROSOFT-365.md`](COURRIER-MICROSOFT-365.md) et sur la liaison du
> compte décrite dans [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) : même
> application, même adresse de retour, même accord de l'administrateur.
> Lisez-les d'abord.

---

## Pourquoi cela existe

Une boîte Microsoft 365 ne faisait qu'**envoyer** : les réponses des clients
arrivaient dans Outlook, et rien n'en revenait dans NØDE OS. « Lire votre
messagerie Outlook dans NØDE OS » figurait sous « Pas encore » de l'écran des
connecteurs.

Désormais, le **titulaire** d'une boîte Microsoft 365 peut demander que ses
messages reçus soient **copiés** dans la messagerie de NØDE OS, depuis
**Paramètres → Boîtes mail**, carte « Recevoir vos messages ici ».

| | Boîte par mot de passe (Gmail, OVH…) | Boîte Microsoft 365 |
|---|---|---|
| Qui relève | Frappe, en IMAP, toutes les dix minutes | le launcher, par l'API de Microsoft, toutes les cinq minutes |
| Qui le demande | celui qui déclare la boîte | son **titulaire**, par un geste à part |
| Ce qui est relevé | la boîte de réception | la boîte de réception |
| Première relève | les cent derniers messages | les cent derniers messages |
| Ce qui change chez l'hébergeur | selon l'hébergeur | **rien** : ni « lu », ni déplacé, ni supprimé |
| Pièces jointes | toutes | jusqu'à **10 Mo** chacune, vingt par message ; pas les images du texte |
| Boîte partagée (contact@) | oui | **non** — personnelle seulement |
| Autorisation | le mot de passe | `Mail.Read`, en plus de l'envoi |

**À dire tel quel à un client** : c'est une **copie** de sa boîte de réception.
Ce qu'il fait ici — lire, classer, jeter — ne change rien dans Outlook, et
l'inverse. Ce qu'il envoie depuis Outlook n'apparaît pas ici. Un message qu'une
règle Outlook range dans un autre dossier n'est pas copié.

---

## Où passe un message

```
ordonnanceur (5 min) ──▶ /api/internal/releves-microsoft ──▶ une passe par boîte
                                                               │
        Microsoft Graph ◀── jeton du TITULAIRE ────────────────┤
        (boîte de réception, pièces jointes)                   │
                                                               ▼
                                     Frappe du client : un `Communication` par message,
                                     rattaché au compte de messagerie de la boîte
```

1. **la passe** (`launcher/src/lib/mail/releve-service.ts`) prend le jeton du
   titulaire, vérifie qu'il porte encore `Mail.Read`, et lit la boîte de
   réception à partir du **curseur** — la date de réception du dernier message
   traité (`mail_releves_microsoft`). Vingt messages par tour, six tours au
   plus : les cent messages d'une mise en service arrivent en quelques minutes,
   pas en vingt-cinq ;
2. **chaque message** (`lib/mail/releve.ts`) est reconnu à son `Message-ID` :
   déjà chez Frappe pour cette boîte, il est laissé tel quel. Sinon il est
   enregistré chez Frappe (`lib/mail/releve-frappe.ts`), avec ses pièces
   jointes ;
3. **la réponse** à un message parti de NØDE OS est rangée dans le même fil, et
   sur le même document (devis, facture, piste) — c'est ce que Frappe fait de
   lui-même pour une boîte relevée en IMAP ;
4. le curseur avance, et l'écran dit ce que la passe a fait.

Chez Frappe, la boîte garde son **point d'ancrage** : un compte de messagerie
éteint dans les deux sens. Frappe ne relève rien ; c'est le launcher qui écrit.
Les messages copiés sont des messages comme les autres : la liste, le tri par
onglets, la recherche et les fiches du CRM les voient sans rien savoir de leur
origine.

### Ce qui ne peut pas être copié est DIT, jamais tu

| Cas | Ce que le message montre |
|---|---|
| une pièce de plus de 10 Mo, ou au-delà de la vingtième | « n pièce(s) jointe(s) n'ont pas pu être copiée(s)… Vous les retrouvez dans Outlook. » |
| un PDF que Frappe refuse (mal formé, ou qui porte du code) | idem — mesuré : Frappe lève une erreur à chaque essai |
| un message joint, un lien vers un fichier OneDrive | idem |
| un texte de plus de 500 000 caractères | coupé, et « ce message était trop long… Il est entier dans Outlook. » |
| un message que Frappe refuse en entier | une fiche « Message à lire dans Outlook », à l'heure de sa réception |

⚠️ **Un message ne bloque jamais la boîte.** Un refus qui ne changera pas
(`RefusDefinitif`) laisse passer la suite ; seule une **panne** arrête la
passe, qui reprend au même message cinq minutes plus tard.

### Jamais un message manqué parce qu'il est arrivé « dans le désordre »

La relève suit une **date** : la réception du dernier message traité. Deux
choses échappent à une date, et chacune a sa parade :

- un message peut devenir visible chez Microsoft quelques secondes **après** un
  message plus récent que lui. Chaque passe relit donc aussi les **deux
  minutes** d'avant son curseur ; ce qui y est déjà copié est reconnu ;
- un message peut **entrer** dans la boîte de réception longtemps après sa
  réception — sorti du courrier indésirable, remis là depuis un autre dossier.
  Il porte sa date d'origine, loin derrière le curseur. Une fois par **heure**,
  un **rattrapage** survole les trois derniers jours de la boîte, sans les
  textes (cinq cents messages au plus, les plus récents d'abord), et copie ce
  que Frappe n'a pas. « Relever maintenant » le fait tout de suite.

Sans le rattrapage, la réponse d'un client repêchée dans les indésirables
n'arriverait jamais ici — et une séquence Growth continuerait de le relancer.
Une boîte par mot de passe n'a pas ce problème : en IMAP, un message remis dans
la boîte y reçoit un numéro neuf.

**Le plancher** : rien de ce qui a été reçu avant le départ de la relève (le
centième message le plus récent, à la mise en service) n'est copié — ni par la
passe, ni par le rattrapage. Après un long arrêt, la relève saute aux cent
derniers messages, et son plancher avec elle.

Une rafale — plus de messages dans la même minute qu'une page n'en contient —
fait **élargir** la page plutôt que conclure « rien de neuf ».

### Jamais deux fois, jamais à moitié

- la relève peut être rejouée autant qu'on veut : le `Message-ID` reconnaît ce
  qui est déjà là ;
- un message **avec pièces** est d'abord enregistré sous un identifiant
  provisoire (`releve-en-cours:…`), reçoit ses pièces, puis son identifiant
  définitif. Une passe qui meurt au milieu laisse un message provisoire : la
  suivante le retire et le refait en entier.

### Ce que Frappe fait de lui-même, à savoir

- **une fiche de contact** est créée pour un correspondant inconnu — comme pour
  une boîte par mot de passe ;
- **un devis auquel un client répond repasse à « Ouvert »** (statut `Open`),
  même s'il était « Commandé » ou « Perdu ». C'est le comportement de Frappe
  pour toute boîte (`update_parent_document_on_communication`), vrai aussi pour
  les boîtes par mot de passe ; il n'a pas été changé ici. Une piste ou une
  opportunité repassent « Ouverte » de même ;
- la date d'un message est celle de sa **réception chez Microsoft**, à l'heure
  de Paris.

---

## La relève s'arrête d'elle-même — et le dit

Quand c'est au titulaire d'agir, la relève s'arrête **d'office**
(`arret_motif`), la boîte cesse d'être « relevée » pour le reste du produit, et
la carte affiche le motif avec le bouton « Remettre la réception en service ».

| Motif | Cause |
|---|---|
| « Microsoft ne laisse plus NØDE OS lire votre boîte… » | l'autorisation `Mail.Read` a été retirée, ou Microsoft répond 403 |
| « Votre compte Microsoft n'est plus relié… » | liaison rompue (mot de passe réinitialisé, accès révoqué) |
| « Votre compte Microsoft a été délié… » | le titulaire a délié son compte (écran Connecteurs) |
| « Un autre compte Microsoft a été relié… » | il a relié un AUTRE compte : son jeton lit une autre boîte |
| « Ce compte Microsoft n'a plus de boîte Exchange Online… » | licence retirée |
| « Le titulaire de cette boîte n'a plus de compte actif… » | compte NØDE OS désactivé |

Pourquoi « d'office » et pas « en échec » : **Growth** s'en remet au drapeau
« boîte relevée » pour tenir « Arrêter dès qu'on répond ». Une boîte restée
« relevée » alors que plus rien n'y arrive ferait relancer quelqu'un qui a déjà
répondu. La séquence est donc mise en pause, avec le motif.

Une relève remise en service reprend **où elle s'était arrêtée**, sans remonter
plus loin que les cent derniers messages.

---

## L'ouverture — fermée par défaut, et à part de l'envoi

Un réglage dans le `.env` du serveur : `MICROSOFT365_RECEPTION_ESPACES`, à la
même grammaire que les autres (vide ou `ferme` = personne ; `id,id` = ces
entreprises ; `*` = tous).

- **l'envoi ouvert n'ouvre pas la réception** : lire une boîte est une autre
  décision, et une autre autorisation ;
- **la réception suppose l'envoi** : un espace n'y a droit que s'il figure
  aussi dans `MICROSOFT365_COURRIER_ESPACES`.

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh MICROSOFT365_RECEPTION_ESPACES
```

Fermée, la carte n'apparaît pas, la ligne reste sous « Pas encore », et aucune
passe ne tourne. **Refermer après coup ne défait rien** : les relèves en place
sont suspendues (l'écran le dit, et permet toujours d'arrêter), et repartent le
jour où l'on rouvre.

---

## L'éprouver sur une vraie boîte — avant de l'ouvrir à qui que ce soit

Tout a été écrit contre la documentation de Microsoft Graph (`list messages`,
`message`, `attachment`) et éprouvé contre un double de Microsoft. Ce qui
s'écrit chez Frappe, lui, a été éprouvé sur un **vrai** Frappe
(`./ops/essai-reception-frappe.sh`). **Rien n'a été vu lire une vraie boîte.**

Il faut un compte Microsoft 365 **professionnel** avec une boîte Exchange
Online, dont on peut approuver une application.

1. poser l'identifiant de l'espace dans `MICROSOFT365_RECEPTION_ESPACES` (il
   doit déjà être dans `MICROSOFT365_COURRIER_ESPACES`) ;
2. **Paramètres → Boîtes mail** → relier sa boîte si ce n'est pas fait, puis
   « Recevoir mes messages ici » ; chez Microsoft, cocher le consentement
   **pour l'organisation**. L'écran de Microsoft doit annoncer la **lecture**
   du courrier, pas son écriture ;
3. de retour : « Votre boîte est reliée, et la réception est en service », et
   la carte dit « Dernière relève le … — n messages copiés ; la relève
   continue » ;
4. ouvrir **Messagerie** : les derniers messages de la boîte y sont, avec le
   bon expéditeur, la bonne heure, le bon texte. **S'ils n'y sont pas, ne pas
   ouvrir, et me le dire** ;
5. s'envoyer, depuis une adresse **extérieure**, un message avec un PDF :
   il arrive en moins de cinq minutes, le PDF s'ouvre ;
6. envoyer un devis depuis NØDE OS par cette boîte, y **répondre** depuis
   l'adresse extérieure : la réponse apparaît dans la messagerie **et** sur la
   fiche du devis ;
7. dans Outlook, vérifier que rien n'a bougé : les messages copiés ne sont ni
   marqués lus, ni déplacés ;
8. « Ne plus recevoir ici » : la carte repasse à « Pas en service », les
   messages déjà copiés restent dans la messagerie.

Ce que l'essai doit trancher, et que la documentation ne dit pas assez :

- Microsoft rend-il les **en-têtes** d'un message (`internetMessageHeaders`)
  dans une **liste** ? S'il ne les rend que message par message, les réponses
  arrivent mais ne se rangent pas dans leur fil (étape 6) ;
- Microsoft garde-t-il **notre** `Message-ID` à l'envoi ? S'il le remplace, la
  réponse d'un client cite un identifiant que nous ne connaissons pas : elle
  arrive, mais pas sur la fiche du devis (étape 6 encore) ;
- le consentement : `Mail.Read` se donne-t-il sans l'administrateur ? Nous
  supposons que **non** ;
- la première relève : cent messages copiés en combien de temps ?
- sortir un message du courrier indésirable, puis « Relever maintenant » :
  arrive-t-il ici ? (C'est le rattrapage ; en passe de fond, il faut compter
  jusqu'à une heure.)

---

## L'éprouver sans compte Microsoft

Ce que la relève écrit chez Frappe, sur le Frappe du poste — messages, pièces
jointes, PDF mal formé, reprise après une panne, fil de réponse sur un devis :

```bash
cd "chemin/vers/node-os" && ./ops/essai-reception-frappe.sh
```

L'état de la relève en base, son cloisonnement et ses arrêts d'office, contre
une base PostgreSQL jetable :

```bash
cd "chemin/vers/node-os" && ESSAIS=reception ./ops/essai-connecteurs.sh
```

---

## Les pannes et leur cause

| Ce que la personne lit | Cause | Correction |
|---|---|---|
| « Microsoft n'a pas répondu comme attendu… » | panne ou limite de débit chez Microsoft | rien : la relève reprend seule |
| « La messagerie de NØDE OS n'était pas joignable… » | le site Frappe du client ne répond pas | regarder le site ; la relève reprend seule |
| « … par un défaut de notre côté… » | **chez nous** — l'ordonnanceur alerte (`releves-microsoft-en-echec`) | lire le journal `[releve-microsoft]` |
| pastille « À vérifier » | trois relèves manquées de suite | idem |
| « Une relève est déjà en cours… » | la passe de fond tient la boîte | attendre une minute |
| « Le compte Microsoft relié n'est pas celui de cette boîte… » | un autre compte a été relié | relier le compte qui possède cette adresse |

Ce que dit le journal, **sans jamais une adresse ni un objet de message** :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 30m node-os-launcher 2>&1 | grep -E "\[releve-microsoft\]|\[comptes-relies\]" | tail -20'
```

| Dans le journal | Ce que c'est |
|---|---|
| `requête refusée par Microsoft (400 …)` | notre requête (filtre, champs) : notre code |
| `l'application NØDE OS est refusée par Microsoft` | notre inscription ou notre secret |
| `Frappe refuse l'écriture au compte de service (403)` | les rôles du compte de service sur ce site |
| `Frappe refuse jusqu'à la fiche de renvoi` | le point d'ancrage de la boîte a disparu de Frappe : relier de nouveau la boîte le recrée |
| `passe abandonnée après 240 s` | une boîte dont la passe ne revient pas |

Combien de boîtes sont relevées, et lesquelles sont arrêtées — sans rien lire
d'un message :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec node-os-postgres psql -U nodeos_admin -d nodeos -c "SELECT (arret_motif IS NOT NULL) AS arretee, count(*), max(derniere_passe_le) AS derniere_passe, max(echecs_de_suite) AS echecs FROM mail_releves_microsoft GROUP BY 1"'
```

---

## Ce qui tient la sécurité — à ne pas défaire

- **Chacun ne met en service que la sienne.** Aucune route ne prend de « pour
  qui » ; le Dirigeant lui-même ne met pas en service la réception d'un autre.
- **La boîte du compte, et aucune autre.** C'est Microsoft qui dit de quelle
  boîte le compte relié est le compte (`/me`), et la relève n'est mise en
  service que sur la boîte de la messagerie qui porte cette adresse. Relier un
  autre compte **arrête** la relève : sans cela, le courrier d'une boîte serait
  copié dans une autre.
- **Lecture seule chez Microsoft.** `Mail.Read` ne permet ni de modifier, ni de
  déplacer, ni de supprimer ; nous ne demandons pas `Mail.ReadWrite`.
- **Tout ce qui vient d'un message vient d'un inconnu.** Une adresse n'est
  gardée que si elle en a la forme ; un objet tient sur une ligne ; un nom de
  fichier perd son chemin ; le texte passe par le nettoyage de Frappe, puis
  s'affiche dans un cadre isolé, sans script ni image distante.
- **Affichés au seul titulaire** — règle d'affichage (`lib/mail/visibilite.ts`),
  pas un coffre : les messages sont sur le site de l'entreprise, dont le
  Dirigeant est administrateur. Les textes disent « affichés à vous seul »,
  jamais « vous seul les lisez ».
- **La route interne ne rend que des comptes** : ni adresse, ni objet.
- **Le rôle d'exploitation** ne lit de `mail_releves_microsoft` que de quoi
  savoir quelles boîtes relever : ni curseur, ni détail d'une passe.
- **Le jeton** ne sort jamais vers le navigateur ni dans un journal, et ne part
  que chez Microsoft.

## Ce qui reste, et qu'il faut savoir

- **Arrêter ne retire rien** : les messages déjà copiés restent chez Frappe, et
  l'autorisation reste notée chez Microsoft tant que la personne ne retire pas
  NØDE OS de ses applications (myapps.microsoft.com). L'écran le dit.
- **Retirer la boîte** de la liste retire la relève ; les messages copiés
  restent chez Frappe, sur leurs fiches, mais ne figurent plus dans la
  messagerie — comme pour toute boîte retirée.
- **Pas de dossiers, pas d'état « lu » partagé, pas de boîte partagée.**
- **Un message vieux de plus de trois jours** qu'on remet dans la boîte de
  réception n'est pas copié : le rattrapage ne remonte pas plus loin.
- **Supprimer un message dans Outlook ne le retire pas d'ici** : c'est une
  copie.

Tenu par des tests : `npm test` (`reception-microsoft`, `releve`,
`releve-frappe`), `ESSAIS=reception ./ops/essai-connecteurs.sh` (contre une
vraie base) et `./ops/essai-reception-frappe.sh` (contre un vrai Frappe).
