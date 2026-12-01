# WhatsApp — prévenir l'équipe d'une entreprise

> Ce que fait la fonction, ce qu'il faut déclarer chez Meta avant qu'elle
> existe, comment l'éprouver sur un vrai téléphone, comment l'ouvrir, et quoi
> regarder quand elle casse.
>
> Écrite le 08/10/2026 (« vasi fait whatsapp maintenant », choix : prévenir
> l'équipe). **Jamais vue sur un vrai téléphone** : tout est écrit contre la
> documentation de Meta et éprouvé contre un double.

---

## Ce que c'est

Ce qui s'annonce déjà dans Slack ou Teams — une nouvelle piste, une affaire
gagnée, une facture émise, un paiement reçu — arrive **aussi sur le WhatsApp des
membres de l'équipe qui l'ont demandé**. C'est un genre de canal de plus dans
**IA → Connecteurs → « Les salons de l'équipe »**.

Trois choses le distinguent de tous les autres canaux :

1. **Un seul expéditeur : le numéro WhatsApp Business de NØDE OS.** L'entreprise
   cliente n'a rien à créer chez Meta. C'est NOUS que Meta facture.
2. **Personne ne saisit un numéro de téléphone.** Le Dirigeant crée une
   *invitation* (un prénom, des événements) ; la personne ouvre le lien sur son
   téléphone, WhatsApp s'ouvre sur un message tout prêt, elle l'envoie. C'est
   son accord — WhatsApp l'exige — et la preuve que le numéro est le sien.
3. **Elle en sort d'un mot.** « STOP » coupe tous ses canaux, dans toutes les
   entreprises, et **efface son numéro**.

Ce que la fonction **n'est pas** : un moyen d'écrire aux *clients* d'une
entreprise, ni depuis *son* numéro. Cela exigerait que Meta habilite NØDE OS
comme prestataire (« Tech Provider ») ; ce n'est pas fait, et l'écran le dit
sous « Pas encore ».

## Ce qui part sur un téléphone

Un message par événement et par relève (deux minutes), par le **modèle** déclaré
chez Meta :

```
Bonjour, voici du nouveau pour Dupont SARL : 🎉 Affaire gagnée — Martin Bâtiment · 12 400,00 €

À voir dans NØDE OS : https://dupont.node-os.fr/crm/affaires/CRM-DEAL-2026-00012

Ce message est automatique.
Répondez STOP pour ne plus recevoir ces messages.
```

Plusieurs fiches du même événement font **un** message (« 12 nouvelles pistes —
A, B, C et 9 autres »), avec le lien de la liste. Ni adresse e-mail ni téléphone
d'un client n'y figure, comme pour un salon.

## Ce que cela coûte

Meta facture chaque notification **remise** : de l'ordre de **trois centimes** en
France pour la catégorie « utility » (grille de Meta relevée le 08/10/2026). Les
réponses libres — l'accueil, la confirmation d'un « STOP » — ne partent qu'en
réponse à quelqu'un qui vient de nous écrire.

> ⚠️  Deux prestataires (YCloud, respond.io) écrivent que, depuis le
> 1er octobre 2026, les réponses libres sont elles aussi facturées au-delà de
> mille par numéro et par mois. **Je ne l'ai pas retrouvé sur la page de Meta
> que j'ai lue** : à vérifier sur la première facture.

Deux bornes protègent la facture :

| Borne | Valeur | Où |
|---|---|---|
| Notifications par entreprise et par mois | **300** (≈ 9 € au pire) | `WHATSAPP_PLAFOND_MENSUEL` |
| Réponses libres à un même téléphone | 5 par jour | `lib/rate-limit.ts` |
| Réponses libres, tous téléphones | 300 par jour | idem |

Le plafond atteint, plus rien ne part avant le 1er du mois : l'écran du
Dirigeant le dit, et ses autres salons continuent de recevoir.

> ⚠️  Il n'y a **pas** de plafond global, toutes entreprises confondues. Tant
> que la fonction n'est ouverte qu'à quelques espaces, 300 par espace suffit. À
> ajouter **avant** de passer `WHATSAPP_ESPACES` à `*`.

---

## Ce qu'il y a à faire chez Meta — une fois

Ce sont **vos** gestes : créer un compte, accepter des conditions, enregistrer
un numéro, poser un moyen de paiement. Les intitulés de la console de Meta
changent souvent ; ce qui compte est ce que chaque étape **produit**.

| # | Étape | Ce qu'elle produit |
|---|---|---|
| 1 | Un **portefeuille d'entreprise** Meta (business.facebook.com) au nom de Node-tech | — |
| 2 | Un compte développeur, puis une **application** de type « Business » avec le produit **WhatsApp** (developers.facebook.com) | `WHATSAPP_APP_SECRET` (la « clé secrète » de l'application, dans ses paramètres généraux) |
| 3 | Un **compte WhatsApp Business** rattaché au portefeuille | `WHATSAPP_BUSINESS_ACCOUNT_ID` |
| 4 | Un **numéro de téléphone** ajouté à ce compte, nom affiché « NØDE OS » | `WHATSAPP_PHONE_NUMBER_ID` (un identifiant en chiffres — **pas** le numéro) |
| 5 | Un **utilisateur système** du portefeuille, avec accès à l'application et au compte WhatsApp, et un **jeton sans expiration** portant `business_management`, `whatsapp_business_messaging` et `whatsapp_business_management` | `WHATSAPP_ACCESS_TOKEN` |
| 6 | Un **moyen de paiement** sur le compte WhatsApp Business | les messages partent |
| 7 | Le **webhook** de l'application : adresse `https://node-os.fr/api/whatsapp/webhook`, le mot convenu, et l'abonnement au champ **`messages`** | nous recevons les inscriptions et les « STOP » |

**Le numéro (étape 4).** Il doit pouvoir recevoir un SMS ou un appel, et ne pas
être déjà utilisé dans l'application WhatsApp ou WhatsApp Business d'un
téléphone — sinon il faut d'abord y supprimer le compte. Un numéro réservé à cet
usage, donc. Meta fournit aussi un **numéro d'essai**, qui n'écrit qu'aux
quelques numéros que vous lui déclarez : suffisant pour l'essai ci-dessous.

**Le mot convenu (étape 7).** C'est vous qui le choisissez : seize signes au
moins, lettres et chiffres. Posez-le d'abord chez nous (ci-dessous), puis
saisissez le même chez Meta — Meta appelle aussitôt notre adresse pour le
vérifier, et refuse si le serveur ne le connaît pas encore.

**Tant que le portefeuille n'est pas vérifié par Meta**, le numéro ne peut
écrire qu'à 250 personnes différentes par 24 heures. C'est très au-delà de
l'essai, et d'une première ouverture.

Sources : la documentation de Meta, « WhatsApp Cloud API — Get started »,
« Webhooks », « Templates », « Phone numbers » (developers.facebook.com/docs/whatsapp).

## Les réglages chez nous

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh WHATSAPP_PHONE_NUMBER_ID WHATSAPP_BUSINESS_ACCOUNT_ID WHATSAPP_ACCESS_TOKEN WHATSAPP_APP_SECRET WHATSAPP_VERIFY_TOKEN
```

**Les cinq, ou rien** : un seul qui manque, et la fonction n'existe pour
personne — pas de bouton, pas d'envoi, et l'adresse de réception répond 404.
Envoyer sans pouvoir recevoir les « STOP » serait pire que ne rien envoyer.

Puis, pour voir où l'on en est (aucun secret n'est affiché) :

```bash
cd "chemin/vers/node-os" && ./ops/whatsapp.sh
```

## Le modèle de message

Meta n'accepte une notification que par un **modèle** qu'il a relu. Il se
déclare d'une commande — elle le crée dans VOTRE compte WhatsApp Business, et
attend votre « oui » :

```bash
cd "chemin/vers/node-os" && ./ops/whatsapp.sh modele
```

Meta le relit (de quelques minutes à un jour). `./ops/whatsapp.sh` montre son
état : **rien ne part tant qu'il n'est pas « APPROVED »**, et il doit rester en
catégorie **« UTILITY »**.

Le texte est dans `launcher/src/lib/connecteurs/whatsapp/modele.ts`. Le modifier
là ne change **rien** à ce qui part : c'est la copie de Meta qui compose le
message. Pour le changer, il faut déclarer un nouveau modèle sous un autre nom,
et poser ce nom dans `WHATSAPP_MODELE`.

À la main, si la commande échoue : WhatsApp Manager → Modèles de message →
Créer ; catégorie « Utilitaire », langue « Français », variables **nommées**
`espace`, `resume`, `lien` ; corps et pied recopiés de `modele.ts`.

---

## L'ouverture — fermée par défaut

`WHATSAPP_ESPACES` suit la grammaire des autres liaisons : vide = personne, des
identifiants d'entreprise = elles, `*` = tous.

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh WHATSAPP_ESPACES
```

Là où c'est ouvert, la tuile « Les salons de l'équipe » propose WhatsApp à côté
de Slack et de Teams, et la ligne « WhatsApp, pour prévenir votre équipe »
quitte « Pas encore ». Ailleurs, rien ne change.

## L'éprouver sur un vrai téléphone — avant de l'ouvrir à qui que ce soit

1. `./ops/whatsapp.sh` : cinq réglages présents, le numéro lu, le modèle
   « APPROVED ».
2. Dans votre espace : **IA → Connecteurs → Les salons de l'équipe → Brancher un
   salon → WhatsApp**. Un prénom, deux événements, **« Créer l'invitation »**.
3. **« Ouvrir WhatsApp »** depuis votre téléphone (ou copiez le lien et
   ouvrez-le dessus). Envoyez le message tout prêt.
4. Sur le téléphone : « ✅ C'est noté. Vous recevrez ici… ». Sur l'écran, en
   quelques secondes : « C'est branché », et le canal apparaît. Dans la minute,
   son dernier envoi passe de « WhatsApp a accepté notre réponse » à
   **« Remis sur le téléphone. »** — c'est la preuve que les états de remise
   nous reviennent.
5. Créez une piste dans le CRM. Dans les deux minutes, la notification arrive.
   **Touchez le lien** : il doit ouvrir la fiche.
6. **« Envoyer un essai »** sur le canal : un message arrive, et le compteur
   « messages ce mois-ci » monte d'un cran au rechargement de la page.
7. Répondez **STOP**. Confirmation sur le téléphone ; sur l'écran, le canal est
   « Coupé d'office », son aperçu dit « numéro effacé », et il n'a plus ni
   bouton d'essai ni bouton « Rallumer ».

**Ce que seul un vrai téléphone peut trancher** (à regarder pendant l'essai) :

- Une piste nommée `Voir exemple.fr/test` : dans le message reçu, ce nom **ne
  doit pas être un lien**. C'est ce que fait `pourWhatsApp`
  (`lib/connecteurs/messages.ts`) en remplaçant le point — écrit d'après ce que
  WhatsApp reconnaît comme une adresse, jamais constaté.
- Le nom « NØDE OS » est-il accepté comme nom affiché du numéro ?
- Meta garde-t-il le modèle en « UTILITY » ?
- Le lien d'invitation ouvre-t-il bien la conversation avec le message
  pré-rempli, sur iPhone comme sur Android ?

## Les essais sans compte

```bash
cd "chemin/vers/node-os" && ESSAIS=whatsapp ./ops/essai-connecteurs.sh
```

Une vraie base PostgreSQL jetable, la vraie migration, et un double de l'API de
Meta : une inscription entière, un « STOP », le plafond, les états de remise, et
ce que le rôle d'exploitation peut lire. `launcher/tests/whatsapp-equipe.test.mts`
couvre le reste sans base.

---

## Comment cela tourne

| Quoi | Où |
|---|---|
| Les réglages, l'ouverture, le plafond | `launcher/src/lib/connecteurs/whatsapp/reglages.ts` |
| Le modèle et les réponses | `…/whatsapp/modele.ts` |
| Les appels à Meta | `…/whatsapp/api.ts` |
| Ce que veut dire une réponse de Meta | `…/whatsapp/verdict.ts` |
| Ce qu'on fait d'un message reçu | `…/whatsapp/reception.ts` |
| La base | `…/whatsapp/depot.ts`, migration `069_whatsapp` |
| L'adresse de réception | `launcher/src/app/api/whatsapp/webhook/route.ts` |
| L'envoi, dans la relève des connecteurs | `launcher/src/lib/connecteurs/passe.ts` |

Trois tables neuves : `whatsapp_invitations` (le code n'y est pas, seulement son
empreinte), `whatsapp_destinataires` (l'empreinte du numéro, pour retrouver les
canaux de qui répond « STOP »), `whatsapp_messages` (un identifiant de message,
une date, un état — ni texte ni numéro ; purgé à 90 jours par
`ops/purger-donnees-perimees.sh`). Le numéro lui-même est dans
`connecteurs_canaux.adresse_chiffree`, chiffré.

## Les pannes et leur cause

| Ce qu'on voit | Cause la plus probable |
|---|---|
| Meta refuse le branchement du webhook | Le mot convenu n'est pas (encore) celui du serveur ; ou les cinq réglages ne sont pas tous posés — l'adresse répond alors 404. |
| Le message part du téléphone, rien ne se passe sur l'écran | L'application n'est pas abonnée au champ `messages`, ou pas reliée au compte WhatsApp Business. Le journal du launcher n'a alors aucune ligne `[whatsapp] … message(s) reçu(s)`. |
| Journal de Caddy : 401 (puis 403) sur `/api/whatsapp/webhook` | `WHATSAPP_APP_SECRET` n'est pas le secret de CETTE application. Le reposer ; Meta réessaie de lui-même, et le 403 cesse cinq minutes après la dernière signature fausse. |
| L'invitation dit « notre réponse n'est pas partie » | Le jeton, le paiement ou le numéro : `./ops/whatsapp.sh`, et le journal (`[whatsapp] accueil non parti — …`). |
| Les canaux disent « suspendu de notre côté (code …) » | Un refus de NOTRE compte : jeton expiré (190), modèle pas approuvé (132001), suspendu (132015), paiement (131042), numéro d'essai hors liste (131030). L'ordonnanceur alerte (`connecteurs-en-echec`). |
| « Le plafond de 300 messages… » | Voulu. `WHATSAPP_PLAFOND_MENSUEL` pour le changer. |
| Un canal « Coupé d'office » | La personne a répondu STOP, ou plus rien ne lui a été remis pendant trois jours. Il lui faut une nouvelle invitation. |

## Ce qui tient la sécurité — à ne pas défaire

- **Aucun champ ne reçoit un numéro.** Un destinataire ne vient que d'un message
  signé par Meta. La route de création des canaux refuse le genre `whatsapp`.
- **La signature avant tout.** Rien n'est lu d'une notification dont
  `X-Hub-Signature-256` ne vaut pas ; elle se calcule sur les octets reçus.
- **Jamais de 429 sur la réception, à personne.** Le pare-feu bannit pour des
  heures une adresse qui en reçoit quelques-uns — et si le secret de
  l'application était mal saisi, cette adresse serait celle de Meta. Au-delà de
  vingt signatures fausses en cinq minutes, une adresse reçoit 403, sans que
  son corps soit lu.
- **Un refus de notre compte n'est pas compté contre un canal.** Sinon, une
  panne de jeton couperait tous les canaux au bout de trois jours — et un canal
  WhatsApp coupé ne revient que par une nouvelle inscription.
- **Un canal coupé ne reçoit plus rien**, pas même un essai, et ne se rallume
  pas s'il a été coupé d'office. Le « STOP » efface le numéro.
- **Le code d'invitation** n'est écrit nulle part ; il vaut un quart d'heure
  (la base refuse plus d'une heure), une fois, et un téléphone n'en essaie que
  dix par heure.
- **Les lectures en travers des entreprises** (retrouver à qui est un code, un
  numéro, un message) passent par un rôle qui ne lit que trois colonnes par
  table, et ne sait pas écrire.
