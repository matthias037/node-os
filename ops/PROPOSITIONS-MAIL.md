# NØDE Mail — les actions proposées par l'IA

> Ce que fait la proposition « Ajouter à l'agenda », comment l'ouvrir et la
> refermer, ce qu'elle coûte, ce qui part chez le prestataire d'IA, et ce qui
> n'a pas encore été vu sur un vrai compte.

---

## Ce que c'est

Une personne ouvre un message **reçu** dans NØDE Mail. S'il **fixe** un
rendez-vous — une réunion, une visite de chantier, un appel, une livraison à
date convenue, un salon où elle est invitée (sur plusieurs jours s'il le
faut) —, une carte apparaît sous l'en-tête du message, une seconde environ
après lui :

```
[📅]  Visite de chantier avec M. Leroy      ✨ Proposé par l'IA
      vendredi 16 octobre · 10 h · rue des Lilas, Bayeux     [Ajouter à mon agenda ▾]
```

**« Ajouter à mon agenda » ENREGISTRE le rendez-vous dans NØDE OS** (depuis le
15/10/2026, à la demande du propriétaire : « que ça mette à jour le calendrier
qu'il y a déjà sur NØDE OS », puis « Les deux ») :

- il apparaît dans la vue **« Calendrier » de Projets** (`/gantt?vue=calendrier`),
  avec son heure, en tête de sa case ; un clic l'ouvre (lieu, visio, « Voir
  l'e-mail ») et permet de le **retirer** ;
- il part dans l'**agenda « NØDE OS »** de la personne — le miroir chez Google
  ou Microsoft, relancé dans la foulée, et le lien d'abonnement `.ics` — par la
  source **« Mes rendez-vous »**. Un agenda réglé AVANT cette source la reçoit
  au premier rendez-vous enregistré : le geste dit qu'elle le veut.

Le chevron ouvre les **autres agendas** : l'événement prérempli dans Google
Agenda, Outlook (Microsoft 365) ou Outlook.com — un nouvel onglet, la personne
enregistre là-bas — ou un fichier `.ics`. Utile à qui n'a relié aucun agenda.

C'est la règle du bloc des actions proposées depuis l'affaire des quarante-sept
prospects : **proposé, jamais fait**. La carte « n'a pas encore de fiche dans
votre CRM » est passée au même endroit, sous l'en-tête, avec le même dessin.

**Ce que ce n'est pas** — à dire tel quel à un client :

- **pas une écriture dans son agenda PRINCIPAL** : NØDE OS n'écrit que dans
  son agenda « NØDE OS » (le miroir des échéances), et ne demande aucune
  autorisation de plus. Retirer le rendez-vous dans NØDE OS le retire de là ;
- **pas un événement Frappe** : le doctype `Event` rendrait un rendez-vous
  privé invisible au miroir, et enverrait chaque matin un e-mail en anglais
  (lu dans son source, migration 081) ;
- **pas une lecture de toute la boîte** : seul le message qu'on OUVRE est lu,
  et seulement s'il porte une date ou une heure ;
- **pas une invitation acceptée** : l'organisateur n'est pas prévenu. Pour
  répondre « oui » à une invitation Teams ou Google, il faut toujours le faire
  depuis Outlook ou Gmail.

---

## Comment cela tourne

```
la personne ouvre un message reçu
  └─ la page (serveur) : ouvert à cet espace ? message reçu ? une date ou une heure dans le texte ?
       ├─ non → rien n'est préparé, rien ne part
       └─ oui → le message s'affiche TOUT DE SUITE, la carte arrive après (même réponse, <Suspense>)
            ├─ déjà lu depuis moins de six heures → la même lecture, sans appel
            └─ sinon → un appel au modèle « faible », sans outil, réponse en JSON
                 └─ relecture : chaque jour, heure, lieu doit être ÉCRIT dans l'e-mail
```

- **Le modèle lit, nous vérifions.** Un jour que l'e-mail n'écrit pas
  (« 16 octobre », « 16/10 », « jeudi », « demain ») fait tomber la
  proposition ; une heure qu'il n'écrit pas la ramène à la journée ; un lieu
  inventé est effacé. Le modèle reçoit un calendrier des quatre semaines qui
  suivent le message : il recopie « jeudi prochain », il ne le calcule pas.
- **Le lien de visio est trouvé par nous**, dans le message, et seulement chez
  les services reconnus à leur nom d'hôte exact (Google Meet, Teams, Zoom,
  Webex, Whereby). Jamais écrit par le modèle.
- **Le modèle n'a aucun outil.** Le texte d'un e-mail est écrit par un tiers :
  il ne peut, au pire, que rendre une proposition fausse — que la relecture
  écarte, et que la personne voit avant d'enregistrer.
- **Un échec ne se voit pas** : modèle saturé, délai dépassé, réponse
  illisible — le message s'affiche sans carte, comme avant. Personne n'avait
  rien demandé.

Le code : `launcher/src/lib/mail/rendez-vous-propose.ts` (pur : consigne,
relecture, liens, fichier), `launcher/src/lib/mail/propositions.ts` (l'appel,
la mémoire, la borne), `launcher/src/components/mail/propositions-ia.tsx` et
`rendez-vous-propose.tsx` (l'écran). Les essais :
`launcher/tests/mail-propositions.test.mts`.

---

## Ouvrir, refermer

Réglage `MAIL_PROPOSITIONS_ESPACES` du `.env` du serveur, même grammaire que les
autres ouvertures :

| Valeur | Effet |
|---|---|
| vide | fermé à tous (le défaut) |
| `id, id, …` | ouvert à ces entreprises (leur identifiant) |
| `*` | ouvert à tous |

Puis relancer le launcher (`docker compose -f docker-compose.prod.yml up -d
--no-deps launcher`). Refermer = vider la ligne et relancer : plus rien ne part
dès la page suivante.

⚠️ **Avant `*`, ou avant un espace client** : la page de confidentialité doit
dire que le texte d'un message ouvert part chez le prestataire d'IA sans qu'on
clique. La phrase proposée est en bas de ce document ; elle n'est pas encore
dans la page.

---

## Ce que ça coûte, et à qui

- **Aucun crédit débité** : personne n'a cliqué — comme l'assistant des
  marchés. Le coût est le nôtre, imputé à l'entreprise dans la marge
  (`feature = mail_propositions`, `./ops/marge-ia.sh`).
- Le niveau « faible » (Ministral 8B, repli Ministral 3B), au tarif relevé de
  0,15 $ le million de jetons (`config/llm-pricing.ts`). **Mesuré le
  15/10/2026** : 1 300 à 1 370 jetons envoyés (consigne, calendrier de cinq
  semaines, message), 8 à 70 rendus, **0,017 à 0,018 centime par message lu**
  — moins de 0,20 € pour mille. Un message long (le texte est coupé à 6 000
  caractères) peut aller jusqu'à 0,04 centime. Un message qui n'a ni date ni
  heure ne coûte rien.
- **Bornes** : une lecture par message (gardée six heures en mémoire, deux
  minutes après un échec), 300 lectures par personne et par jour.

---

## Ce qui part chez le prestataire d'IA, et ce qui est gardé

- **Part** : l'objet, le texte du message et le **nom** de l'expéditeur — pas
  son adresse. Le texte passe par le bouclier (`lib/llm/egress.ts`) : adresses
  e-mail, téléphones, IBAN sont remplacés par des jetons AVANT l'envoi, et la
  réponse n'est pas démasquée.
- **Gardé, tant qu'on n'a rien cliqué** : la proposition relue, dans la
  mémoire du serveur, six heures au plus. Rien en base, rien dans les journaux
  (un échec n'y écrit que son motif, jamais l'objet ni le texte).
- **Gardé, après « Ajouter à mon agenda »** : le rendez-vous enregistré, dans
  `rendez_vous` (migration 081) — titre, jour(s), heure, lieu, lien de visio,
  une phrase d'origine, l'identifiant du message. À la personne seule (ni
  collègue, ni Dirigeant), cloisonné par entreprise, illisible au rôle
  d'exploitation. **Purgé 90 jours après son dernier jour**
  (`ops/purger-donnees-perimees.sh`, `RENDEZ_VOUS_JOURS`), ou avec la personne.
  Essai contre une vraie base : `ESSAIS=enregistres ./ops/essai-connecteurs.sh`.

---

## Vérifié, pas vérifié

**Vérifié** (`npm test`) : la relecture (jours, heures, lieux fondés ou non,
changement d'heure, rendez-vous finis, plusieurs jours), les liens de visio,
les trois liens d'agenda, le fichier `.ics` (CR LF, lignes de 75 octets, textes
échappés, fin d'une journée exclue), la mémoire, la borne, la panne du modèle.

**Mesuré sur le vrai modèle** (`./ops/banc-propositions-mail.sh`, le
15/10/2026, accord du propriétaire : 5 centimes au plus) — seize e-mails
inventés, chacun avec ce qu'on attend : visite de chantier, invitations Teams
et Google, livraison sur un créneau, rappel médical, salon sur quatre jours,
rendez-vous déplacé dans un fil, « le 14 à 16 h » sans mois, appel confirmé en
anglais ; et ce qui ne doit RIEN donner — créneaux au choix, question, annonce
publicitaire, facture, annulation, consigne glissée dans le message. Premier
passage 13/16 (salon, question, « le 14 ») → consigne corrigée → **16/16 deux
fois de suite**. Réponse en 0,3 à 1 seconde. 1,2 centime dépensés en tout.

**Pas vérifié — à faire avant de l'ouvrir à un client** :

- **de vrais messages** : le banc n'a lu que des e-mails écrits pour lui. Les
  vrais sont plus longs, plus bruyants (signatures, fils, publicités) ;
- **les liens sur de vrais comptes** : le lien Google Agenda (`render?
  action=TEMPLATE`) et le lien Outlook (`deeplink/compose`) n'ont **aucune
  documentation officielle** — leur forme est celle que relèvent les
  générateurs de liens. Un clic sur chacun avec un vrai compte, et regarder la
  date, l'heure, le lieu, la description ;
- **le fichier `.ics`** ouvert dans le Calendrier d'Apple et dans Outlook ;
- **Outlook sur téléphone** : des développeurs signalent un écran noir avec ce
  lien dans le navigateur d'un téléphone.

---

## La phrase de confidentialité (proposée, pas encore publiée)

À ajouter à la section « Intelligence artificielle » de
`launcher/src/app/(legal)/politique-confidentialite/page.tsx` avant d'ouvrir à
un client :

> Quand vous ouvrez un message reçu dans NØDE Mail, son objet, son texte et le
> nom de son expéditeur peuvent être transmis à notre prestataire d'IA, pour
> vous proposer d'ajouter à votre agenda le rendez-vous qu'il fixe. Les
> adresses e-mail et les numéros de téléphone en sont ôtés avant l'envoi. La
> proposition n'est gardée que quelques heures, en mémoire, et rien n'est
> ajouté à votre agenda sans que vous l'ayez demandé. Un rendez-vous que vous
> ajoutez est conservé dans votre espace, visible de vous seul, et effacé
> 90 jours après sa date.
