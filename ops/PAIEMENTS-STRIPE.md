# Paiements Stripe — ce que le webhook fait d'un événement

> Ce que NØDE OS applique quand Stripe annonce un paiement, ce qu'il laisse
> « à reprendre », et quoi regarder quand un client dit avoir payé sans rien
> recevoir.
>
> La mise en production de Stripe elle-même (clés, prix, création du point de
> terminaison) n'est pas ici.

---

## Les événements écoutés

Stripe n'envoie à `https://node-os.fr/api/stripe/webhook` **que les types
auxquels le point de terminaison est abonné**. La liste se règle chez Stripe
(tableau de bord → Développeurs → Webhooks → le point de terminaison → les
événements écoutés), pas dans le code.

<!-- evenements -->
| Événement | Ce que la route en fait |
|---|---|
| `checkout.session.completed` | Fin d'un parcours de paiement. **Recharge** : livrée si elle est payée. **Abonnement** : le forfait est appliqué, le client Stripe gardé, la bienvenue envoyée. |
| `checkout.session.async_payment_succeeded` | Un paiement différé (prélèvement, virement) a abouti : la recharge est livrée. |
| `checkout.session.async_payment_failed` | Un paiement différé a échoué : rien n'est livré. |
| `customer.subscription.updated` | Changement de forfait, de périodicité ou d'état : la base suit. En retard de paiement, rien n'est retiré : le délai de grâce décide. |
| `customer.subscription.deleted` | Résiliation de l'abonnement de l'entreprise : retour au Freemium. |
| `invoice.paid` | Échéance d'abonnement payée : forfait renouvelé, crédits du mois remis à plein une fois par période, impayé soldé, reçu envoyé. |
| `invoice.payment_failed` | Échéance refusée de l'abonnement de l'entreprise : le délai de grâce de 3 jours s'ouvre, le Dirigeant est prévenu. |
<!-- /evenements -->

Tout autre type est acquitté sans rien faire.

⚠️ **Les deux événements `async_payment_*`** n'étaient pas traités avant ce
correctif (écrit le 12/10/2026). Ils
**doivent être cochés chez Stripe AVANT de livrer ce correctif** — voir
« Avant de livrer », plus bas. Les recharges ne se réglant plus que par carte,
ils ne devraient ensuite plus arriver : ils restent le filet du jour où un
moyen de paiement différé serait accepté.

Pour les ajouter par l'API plutôt que par le tableau de bord : `POST
/v1/webhook_endpoints/<identifiant>` avec **la liste entière** dans
`enabled_events[]` — ce paramètre est la liste voulue, pas un ajout. Écrit
d'après la référence de l'API de Stripe ; jamais essayé sur le compte.

---

## Avant de livrer ce correctif

> **Fait le 12/10/2026, à la livraison**, par l'API de Stripe depuis le serveur
> (lecture seule pour les contrôles 1 et 3) : aucune recharge en suspens — un
> seul parcours de paiement en quatre jours, payé ; les deux événements
> `async_payment_*` ajoutés au point de terminaison avec l'accord de Matthias
> (7 événements écoutés) ; le point de terminaison ne fixe pas de version, il
> suit celle du compte, `2026-05-27.dahlia` — la forme actuelle des factures.
> Ce qui suit reste la marche à suivre si le point de terminaison devait être
> recréé, ou ce correctif relivré sur un autre compte.

Trois contrôles chez Stripe, dans cet ordre. Ils se lisent dans le tableau de
bord, ou par l'API depuis le serveur.

1. **Aucune recharge en cours de paiement différé.** Dans les paiements du
   compte, aucune recharge dont l'issue est encore attendue (un prélèvement, un
   virement). L'ancien code livrait dès la fin du parcours, sous la référence
   de son événement ; si un tel paiement aboutissait après la livraison,
   l'événement `async_payment_succeeded` livrerait **une seconde fois** — la
   garde décrite plus bas ne reconnaît pas cet autre événement. S'il y en a
   une : attendre son issue avant de livrer.
2. **Cocher les deux `async_payment_*`** sur le point de terminaison. Une
   session de paiement vit 24 heures par défaut (référence de l'API,
   `expires_at`). Ouverte par l'ancien code, qui ne restreignait pas les moyens
   de paiement, elle peut encore se finir en prélèvement après la livraison :
   le nouveau code attend alors `async_payment_succeeded` pour livrer, et sans
   cet abonnement la recharge payée ne serait jamais livrée.
3. **Relever la version d'API du point de terminaison** (sa fiche, ou `GET
   /v1/webhook_endpoints/<identifiant>`, champ `api_version` ; vide, c'est la
   version par défaut du compte). Stripe rend ses événements dans cette
   version, et elle ne se change pas sur un point de terminaison existant. Le
   code lit les deux formes d'une facture — voir plus bas — : la relever dit
   laquelle arrive, rien d'autre n'est à faire.

---

## Une recharge de crédits

- **Par carte seulement** (`payment_method_types: ["card"]` à l'ouverture du
  paiement) : une recharge promet ses crédits tout de suite.
- **Livrée seulement payée.** `checkout.session.completed` dit que le client a
  fini le parcours, pas qu'il a payé : la route lit `payment_status`. Seuls
  `paid` et `no_payment_required` livrent — la règle du guide de Stripe, qui
  livre tout ce qui n'est pas `unpaid`.
- **Une vente seulement si quelque chose a été payé.** Un total nul livre ses
  crédits et n'écrit aucune vente. La documentation de Stripe ne dit pas quel
  état porte une commande à coût zéro ; la caisse n'ouvre de toute façon ni
  remise ni code de réduction.
- **Une fois par session de paiement.** Les crédits et la vente portent la
  référence `stripe_session:<identifiant de la session>` : deux événements qui
  parlent du même paiement ne livrent qu'une fois, même traités en même temps
  (un index unique refuse la seconde écriture ; son événement reste à
  reprendre, et son rejeu ne livre rien).
- **Les achats livrés avant ce correctif** portent `stripe_event:<identifiant
  de l'événement>`. Rejoué, un tel événement garde sa référence et ne livre pas
  deux fois. ⚠️ Un **autre** événement pour le même achat d'avant ne serait pas
  reconnu : c'est le premier contrôle d'« Avant de livrer ».
- **Sur le client Stripe de l'entreprise.** Le premier paiement en crée un ; le
  webhook l'écrit dans `tenants.stripe_customer_id`, les suivants le
  réutilisent. Une recharge ne remplace jamais un identifiant déjà là ; une
  souscription, elle, le remplace — c'est par son client que viendront les
  échéances.

---

## Une facture : d'un abonnement, d'autre chose, ou illisible

Depuis que les recharges sont rattachées au client Stripe de l'entreprise,
leur facture arrive avec une entreprise connue. `invoice.paid` et
`invoice.payment_failed` regardent donc d'où vient la facture avant d'agir.

| Ce que porte la facture | Ce que la route en fait |
|---|---|
| `parent.subscription_details.subscription` (API depuis `2025-03-31.basil`), ou `subscription` à la racine (avant) | Une échéance d'**abonnement** : elle est traitée. |
| `parent: null`, ou `subscription: null` — et un `billing_reason` qui ne commence pas par `subscription` | **Autre chose** (une recharge) : close sans rien appliquer. |
| Ni l'un ni l'autre, ou les deux qui se contredisent | **Illisible** : rien n'est appliqué, l'événement reste `processing`. |

**Seul l'abonnement que l'entreprise a aujourd'hui** (`tenants.stripe_subscription_id`)
peut lui retirer quelque chose. Un autre abonnement du même client Stripe —
une souscription abandonnée en route, l'ancien abonnement d'un client qui
s'est réabonné — ne rétrograde pas, n'ouvre pas de délai de grâce, et sa fin
ne retire rien : l'événement est clos, et le journal le dit (`n'est pas celui
du tenant`). Ce qui **donne** n'est pas bridé : un abonnement en règle
s'applique, et devient celui de l'entreprise.

---

## Un abonnement : en règle, en retard, ou fini

Ce que le webhook fait de l'abonnement de l'entreprise dépend de l'état que
Stripe lui donne (`lib/billing/abonnement.ts`, d'après le tableau des états de
la documentation de Stripe, relue le 13/10/2026).

| État chez Stripe | Ce que le webhook en fait | Ce que la caisse en fait |
|---|---|---|
| `active`, `trialing` | Le forfait s'applique. | Elle **modifie** cet abonnement. |
| `past_due`, `unpaid` | **Rien n'est retiré.** Le délai de grâce s'ouvre s'il ne court pas déjà. | Elle n'ouvre **aucun** paiement : elle renvoie vers l'échéance à régler. |
| `incomplete` | Retour au Freemium. | Elle n'ouvre rien : un paiement est en cours. |
| `canceled`, `incomplete_expired` | Retour au Freemium. | Une souscription neuve. |
| Tout autre état | Retour au Freemium. | Elle n'ouvre rien, et le journal le dit. |

**Le délai de grâce — trois jours — est le seul à retirer un forfait pour
impayé.** Il s'ouvre au premier paiement refusé (`invoice.payment_failed`) ou,
à défaut, quand Stripe dit l'abonnement en retard. Le Dirigeant est prévenu
tout de suite, puis relancé à J+1 et J+2. Au bout de trois jours, la tâche de
relance (`lib/billing/dunning.ts`, toutes les cinq minutes) annule l'abonnement
chez Stripe ; Stripe annonce sa fin, et c'est **cette annonce** qui remet
l'entreprise en Freemium. Une échéance payée entre-temps arrête tout.

⚠️ Avant le 13/10/2026, `customer.subscription.updated` à l'état `past_due`
rétrogradait aussitôt : l'entreprise perdait son forfait quelques minutes après
avoir lu « vous avez 3 jours ». Le délai n'existait pas.

**Une entreprise n'a qu'un abonnement.** La caisse (`api/stripe/checkout`)
n'ouvre une souscription neuve que si Stripe dit l'ancien abonnement fini, ou
ne le connaît plus (`resource_missing`). Une lecture manquée, une modification
refusée, un retard de paiement : elle répond, et n'ouvre rien. Elle ouvrait
auparavant un second abonnement dans tous ces cas, et l'ancien restait vivant
chez Stripe — payé à son tour, le client était prélevé deux fois.

Le client en retard qui clique sur un forfait reçoit le lien de **la facture à
régler** (la page que Stripe héberge pour elle). ⚠️ Cette page ne remplace pas
la carte enregistrée quand il y en a déjà une (documentation de Stripe, « Page
de facture hébergée », « Persistance du moyen de paiement ») : si sa carte a
changé, il la met aussi à jour depuis « Gérer mon abonnement », sans quoi
l'échéance suivante sera refusée de la même façon.

### Les crédits compris : un plein par période

Les crédits du forfait sont remis à plein **une fois par période de
facturation et par forfait**. Leur ligne au journal des crédits porte
`stripe_periode:<abonnement>:<début de période>:<forfait>`.

- Inviter ou retirer un collègue, changer de carte : rien ne bouge. Avant le
  13/10/2026, chacun de ces événements remettait le mois à plein.
- L'échéance suivante ouvre une période neuve : le plein revient.
- Changer de forfait en cours de mois donne aussitôt les crédits du nouveau.
- Revenir, dans la même période, à un forfait déjà servi ne redonne rien : ce
  qui a été accordé reste acquis jusqu'à l'échéance. Une entreprise repassée du
  Pro Business au Starter garde donc jusque-là ce qui lui restait du Pro
  Business, et son écran affiche encore ce compris-là.
- Sans période lisible sur l'abonnement, la référence retombe sur l'événement
  (`stripe_event:…`), comme avant : un client qui paie reçoit ses crédits,
  quitte à les recevoir une fois de trop.

Les abonnements **annuels** n'y changent rien : leur plein mensuel vient de la
tâche de renouvellement (`credits_mensuels:AAAA-MM`).

---

## « Traité » ou « à reprendre »

Chaque événement reçu a sa ligne dans `stripe_events`.

- **`done`** — tout ce que l'événement demandait est appliqué, ou il ne
  demandait rien (la facture d'une recharge, un paiement différé encore en
  attente, un abonnement qui n'est pas celui de l'entreprise). Renvoyé depuis
  Stripe, il est ignoré : aucun reçu ne repart, aucune rétrogradation ne
  rejoue.
- **`processing`** — l'événement n'a pas été mené au bout. Soit le traitement a
  échoué en route (`last_error` dit pourquoi, et Stripe réessaie de lui-même
  pendant trois jours), soit l'événement est sorti avant la fin :

| Ce que dit le journal du launcher | Ce que cela veut dire |
|---|---|
| `client cus_… sans tenant connu` | Aucune entreprise ne porte ce client Stripe. |
| `prix non reconnu` / `forfait indéterminable` | Le prix de l'abonnement n'est ni dans les `STRIPE_PRICE_*` du serveur, ni étiqueté `nodeos_id`. **Le client a payé et n'a pas son forfait.** |
| `facture dont l'origine ne se lit pas` | Une facture que le code ne sait pas rattacher. Si elles le sont **toutes**, plus aucun abonnement n'est renouvelé : Stripe a changé la forme de ses factures. |
| `sans client_reference_id` | Un paiement qui ne vient pas de NØDE OS (un lien de paiement créé à la main). |
| `recharge réglée sans nombre de crédits lisible` | Une recharge payée, non livrée. |
| `recharge au paiement non acquis` | Un événement de recharge incohérent : rien n'est livré. |

Les voir :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec node-os-postgres psql -U nodeos_admin -d nodeos -c "SELECT event_id, type, attempts, processed_at, left(last_error, 80) AS erreur FROM stripe_events WHERE status = '"'"'processing'"'"' ORDER BY processed_at DESC LIMIT 20"'
```

La cause corrigée, l'événement se **renvoie depuis Stripe** : bouton « Renvoyer »
du tableau de bord jusqu'à 15 jours après l'événement, `stripe events resend`
jusqu'à 30 jours.

⚠️ **« Pas mené au bout » ne veut pas dire « rien de fait »**, et un renvoi
rejoue le traitement entier :

- une échéance payée dont le prix n'est pas reconnu a déjà arrêté le compte à
  rebours de l'impayé avant de s'arrêter ;
- renvoyer un événement d'abonnement **réapplique le forfait**, d'après
  l'abonnement tel qu'il est chez Stripe au moment du renvoi — pas tel qu'il
  était le jour de l'événement. Les crédits compris, eux, ne sont remis à plein
  que si la période en cours n'a **pas encore été servie** : un renvoi ne rend
  plus à une entreprise les crédits du mois qu'elle a déjà dépensés. Avant de
  renvoyer une vieille ligne, regarder quand même l'entreprise : si son forfait
  a changé depuis, c'est celui d'aujourd'hui qui s'applique.

**Une ligne `processing` n'est pas toujours un incident.** À une première
souscription, Stripe remet souvent `invoice.paid` et
`customer.subscription.updated` avant `checkout.session.completed` : le client
n'est pas encore connu, ces deux-là sortent « sans tenant connu », et c'est le
troisième qui applique le forfait. Regarder l'entreprise avant de s'inquiéter —
et ne pas les renvoyer.

---

## L'éprouver

```bash
cd "chemin/vers/node-os" && ESSAIS=paiements ./ops/essai-connecteurs.sh
```

La vraie route, une vraie base jetable, des événements signés comme Stripe les
signe. **Aucun appel ne sort de la machine** : ce que Stripe envoie vraiment
n'y est pas éprouvé — seulement ce que la route fait des événements tels que la
documentation les décrit.
