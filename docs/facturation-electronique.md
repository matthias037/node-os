# Facturation électronique — cahier des charges de l'intégration SUPER PDP

Décision de Matthias du 17/09/2026 : la plateforme agréée de NØDE OS est
**SUPER PDP** (superpdp.tech, immatriculée définitivement le 22/12/2025).
Ce document dit ce qu'on construit, dans quel ordre, et ce qui ne peut pas être
fait par le code. Il s'appuie sur la documentation et la référence OpenAPI
`1.30.0.beta` de la plateforme, lues le 17/09/2026.

## 1. Où on en est

| Brique | État |
|---|---|
| Modèle de facture EN 16931, contrôle avant envoi, unités, SIREN | **Fait et testé** — `launcher/src/lib/facturation-electronique/`, 25 tests sur de vraies factures de test1 |
| Compte SUPER PDP, applications de bac à sable, Node-tech inscrite en réception | **Fait par Matthias le 17/09/2026** |
| Essai de bout en bout en bac à sable (`./ops/essai-superpdp.sh`) | **Fait** — facture, avoir et franchise de TVA déclarés valides (140 à 145 contrôles, 0 échec, 0 avertissement) ; facture déposée de Burger Queen vers Tricatel |
| Application OAuth de PRODUCTION | À faire par Matthias, au lot 6 seulement (§ 3) |
| SIREN sur la société, les clients et les fournisseurs ; régime de TVA ; nature de l'activité (lot 1) | **Fait et déployé le 17/09/2026** — cinq champs personnalisés posés sur Node-tech et test1, vérifiés par bench |
| Connexion d'une entreprise cliente (OAuth, PKCE, jeton tournant renouvelé sous verrou) | **Fait le 17/09/2026** — Paramètres → Facturation électronique ; à éprouver en bac à sable (§ 7) |
| Émission depuis une facture validée | **Fait le 17/09/2026** — panneau sur la fiche d'une facture de vente ; contrôle, conversion, validation, envoi sous verrou |
| Statuts du cycle de vie sur la fiche, et signalement de l'encaissement (`fr:212`) | **Fait le 17/09/2026** — relève toutes les 5 minutes par l'ordonnanceur |
| Réception → facture d'achat en brouillon | **Fait le 17/09/2026** — fournisseur retrouvé par SIREN ou créé ; les avoirs sont refusés avec un message, à saisir à la main |
| Déclaration des ventes aux particuliers | À faire (§ 4.6) |
| Ajout aux sous-traitants, article 7 des conditions générales | **Fait le 17/09/2026** (SUPER G SAS) |
| Label « Solution compatible » | Après la mise en production (§ 6) |

L'ancien générateur `lib/erp/facturx.ts` (XML CII, profil BASIC WL, sans lignes)
n'était branché à aucun écran et produit un profil que la réforme refuse. Il est
remplacé par le modèle JSON ; à supprimer quand l'émission sera en service.

## 2. Ce que l'API permet, et ce qu'elle impose

- **Base** `https://api.superpdp.tech/v1.beta/` ; OAuth sous `/oauth2/`. Bac à
  sable et production partagent les mêmes adresses : c'est la **clé** qui décide
  du mode. Une clé de bac à sable ne peut pas toucher la production.
- **Authentification : OAuth 2.1.** Deux modes. *Client credentials* pour son
  propre compte. ***Authorization code* pour nous** : chaque entreprise cliente
  autorise l'application OAuth de NØDE OS à agir sur SON compte SUPER PDP. La
  route d'enrôlement `POST /companies` est réservée aux experts-comptables —
  la documentation dit explicitement qu'un éditeur multi-entreprises doit passer
  par *authorization code*.
  - Jeton d'accès : 30 minutes. Jeton de rafraîchissement : 1 an, **remplacé à
    chaque usage** (rotation obligatoire d'OAuth 2.1).
  - Paramètres de préremplissage de l'écran de consentement : `login_hint`
    (e-mail), `superpdp_company_number` + `superpdp_company_number_scheme=fr_siren`,
    `superpdp_send_and_receive=any|send|receive`.
- **Émettre** : `POST /invoices` accepte du CII ou de l'UBL (XML), ou un
  Factur-X (PDF). `POST /invoices/convert?from=en16931&to=cii|ubl|factur-x`
  convertit notre **JSON au modèle EN 16931** ; en multipart, il marie notre PDF
  lisible et la facture pour rendre un Factur-X. `POST /validation_reports`
  applique les schematrons en vigueur **avant** l'envoi. `external_id` porte
  notre numéro de facture.
- **Suivre** : `GET /invoice_events?starting_after_id=` — séquence strictement
  croissante, pagination par `has_after`. Ce n'est PAS une machine à états : une
  facture accumule des événements (`api:uploaded`, `api:validated`, `api:sent`,
  `fr:200`… `fr:212`).
- **Signaler** : `POST /invoice_events` avec `fr:204` à `fr:212` ou `fr:220`.
  `fr:212` = **Encaissée**, et c'est lui qui alimente la déclaration des
  paiements pour les prestations de services.
- **Recevoir** : `GET /invoices?starting_after_id=` rend les factures `in` avec
  leur contenu déjà au modèle `en_invoice`. Pas de webhook : on interroge.
- **Annuaire** : `GET /french_directory/companies` et `/entries` pour vérifier
  l'adresse d'un acheteur avant d'envoyer ; `POST /directory_entries` ouvre la
  ligne de réception du client (adresse = son SIREN).
- **Déclaration** : une facture B2B envoyée vaut déclaration. Une facture à un
  particulier s'envoie de la même façon (note `BAR` = `B2C`) : elle n'est pas
  acheminée, la plateforme en extrait les données. Ventes sans facture :
  `POST /b2c_transactions` et `/b2c_payments`, à la journée.

## 3. Ce que Matthias doit faire lui-même

Créer un compte et manier des identifiants ne se délègue pas.

1. Créer un compte sur superpdp.tech. Il arrive avec deux entreprises fictives,
   *Burger Queen* et *Tricatel*, en bac à sable.
2. Dans **Applications**, créer l'application OAuth de NØDE OS, avec pour
   adresse de retour **`https://node-os.fr/api/facturation-electronique/retour`**
   (une seule adresse, sur le domaine racine — cf. § 4.2).
3. Poser `client_id` et `client_secret` dans le `.env` du serveur, sous
   `SUPERPDP_CLIENT_ID` et `SUPERPDP_CLIENT_SECRET`, par un script `ops/set-*.sh`
   comme pour les autres clés. Ne jamais les coller dans une conversation.
4. Rattacher Node-tech elle-même, en réception : c'est l'obligation en vigueur
   depuis le 01/09/2026, et le compte en ligne est gratuit sous 1 000 factures
   par mois.
5. Demander à SUPER PDP leur accord de sous-traitance (RGPD) et le lieu
   d'hébergement : nécessaire pour la page des sous-traitants.

## 4. Ce qu'on construit

### 4.1 Le SIREN, partout

Une facture électronique se route par le SIREN de l'acheteur. ERPNext n'a de
champ SIREN ni sur `Company` ni sur `Customer` (relevé sur test1).

- Champ personnalisé `siren` sur `Customer` et `Supplier`, posé par
  `ensureErpInvariants` ; saisi dans nos formulaires, contrôlé par clé de Luhn
  (`sirenValide`), déduit du numéro de TVA français quand il existe
  (`sirenDepuisTva`).
- SIREN de l'entreprise dans les paramètres de l'entreprise, à côté du numéro
  de TVA déjà contrôlé.
- Régime de TVA de l'entreprise (dont la franchise en base) : il règle le
  calendrier de déclaration et l'exonération de toute la facture.
- Nature de ce que vend l'entreprise — biens, services, les deux — par défaut
  sur la société, surchargeable par facture : elle fixe le cadre de facturation
  (`B1`, `S1`, `M1`) et décide si les encaissements se déclarent.

### 4.2 Connecter une entreprise

Écran **Paramètres → Facturation électronique** : état de la connexion, bouton
« Connecter à SUPER PDP », choix émettre / recevoir.

- Le retour OAuth n'a **qu'une adresse**, et nos clients vivent chacun sur son
  sous-domaine : le retour arrive sur le domaine racine puis repasse au
  sous-domaine par un ticket à usage unique, exactement le mécanisme du SSO
  Google (`sso_tickets`). Le paramètre `state` porte l'entreprise et un aléa.
- Jetons chiffrés en base avec `LAUNCHER_ENCRYPTION_KEY`, table sous RLS.
- ⚠️ **La rotation du jeton de rafraîchissement est le piège de cette
  intégration.** Deux rafraîchissements concurrents — l'écran et la tâche de
  fond — et le second présente un jeton déjà consommé : la connexion est
  perdue, le client doit la refaire. Le rafraîchissement se fait donc sous
  verrou (`SELECT … FOR UPDATE` sur la ligne de l'entreprise), et le nouveau
  jeton est écrit AVANT d'être utilisé.
- Seul le Dirigeant connecte et déconnecte. Déconnecter révoque le jeton
  (`/oauth2/revoke`).

### 4.3 Émettre

Sur la fiche d'une facture **validée** : action « Envoyer par la plateforme ».

1. `depuisSalesInvoice` + `controlerFacture` : ce qui bloque s'affiche dans la
   langue de celui qui doit corriger, avec le lien vers la fiche à compléter.
   Rien ne part tant que la liste n'est pas vide.
2. `POST /validation_reports` sur le document converti : le validateur de la
   plateforme reste le juge.
3. Conversion en Factur-X, en mariant le PDF d'impression d'ERPNext et nos
   données : le client reçoit un document lisible ET structuré.
4. `POST /invoices` avec `external_id` = numéro de la facture. L'identifiant
   rendu est rangé sur la facture (champ personnalisé) : il est la clé de tout
   le suivi.

L'envoi est idempotent : une facture qui porte déjà un identifiant de
plateforme ne repart pas. Un avoir part comme un 381 aux montants positifs,
citant sa facture d'origine.

### 4.4 Suivre

Tâche de fond (`/api/internal/facturation-electronique`, appelée par
l'ordonnanceur) : pour chaque entreprise connectée, `GET /invoice_events` depuis
le dernier identifiant connu, rangé par entreprise. Sur la fiche : la frise des
événements, en français — déposée, validée, transmise, reçue, refusée,
encaissée. Un refus ou un rejet remonte dans les notifications du Dirigeant.

À l'encaissement d'une facture dans NØDE OS, envoi de `fr:212` : c'est ce qui
déclare le paiement pour les prestations de services.

### 4.5 Recevoir

Même tâche : `GET /invoices` direction `in`. Chaque facture reçue devient une
**facture d'achat en brouillon**, fournisseur retrouvé par son SIREN ou proposé
à la création, lignes et TVA reprises du `en_invoice`, fichier d'origine joint.
Jamais validée automatiquement : un agent propose, une personne valide.

C'est l'argument commercial immédiat — la réception est obligatoire pour tous
depuis le 1er septembre 2026.

### 4.6 Déclarer les ventes aux particuliers

Les factures à des particuliers partent par le même chemin, marquées `B2C`.
Pour un client qui encaisse sans facturer, envoi quotidien agrégé par taux de
TVA. À ne construire que lorsqu'un client en a besoin ; l'obligation d'émission
et de déclaration des TPE commence le 1er septembre 2027.

## 5. Ordre de réalisation

| Lot | Contenu | Dépend de |
|---|---|---|
| 1 | SIREN, régime de TVA, nature de l'activité (§ 4.1) | rien |
| 2 | Connexion OAuth et stockage des jetons (§ 4.2) | § 3, étapes 1 à 3 |
| 3 | Émission et validation, en bac à sable (§ 4.3) | lots 1 et 2 |
| 4 | Suivi des événements et encaissement (§ 4.4) | lot 3 |
| 5 | Réception en facture d'achat (§ 4.5) | lot 2 |
| 6 | Passage en production, label, pages légales (§ 6) | lots 3 à 5 éprouvés |

Le lot 1 peut commencer tout de suite. Les lots 3 à 5 s'éprouvent entre les
deux entreprises fictives du bac à sable : Burger Queen facture Tricatel.

## 6. Avant d'ouvrir aux clients

- **Sous-traitants** : SUPER PDP reçoit les factures, donc des données
  personnelles et commerciales. L'ajouter à `SOUS_TRAITANTS` et prévenir les
  comptes existants **30 jours avant** la mise en service — c'est écrit dans nos
  propres conditions générales.
- **Conditions générales, article 7** : remplacer « NØDE OS n'est pas une
  plateforme agréée » par ce qui sera devenu vrai — le logiciel transmet par une
  plateforme agréée, que le client autorise lui-même.
- **Label « Solution compatible – Facturation électronique »** : d'usage libre
  et gratuit dès que le logiciel émet ou reçoit aux formats de la réforme ET est
  raccordé à une plateforme immatriculée (charte DGFiP du 30/07/2025). Pas
  avant : l'afficher aujourd'hui serait un usage illicite, que l'État contrôle.
- **Prix** : 0,01 € HT par facture jusqu'à 10 000 par mois, 2 € HT de
  vérification par entreprise, 10 € HT de minimum annuel. À décider : absorbé
  dans le forfait, ou refacturé.
- **Nos propres factures d'abonnement** : à faire passer par la plateforme
  avant le 1er septembre 2027, le PDF de Stripe ne suffira plus.

## 7. Mise en service, et qui y a accès

**Trois gardes, posées l'une sur l'autre.**

1. **Le forfait.** Toutes les routes passent par `lib/facturation-electronique/garde.ts`,
   qui exige la fonctionnalité `erp`. Un espace Freemium n'a pas d'ERPNext : il
   n'a ni facture à envoyer ni achats où ranger ce qu'il recevrait. Le retour
   d'OAuth relit le forfait en base, et la passe de fond saute les entreprises
   dont le forfait n'inclut plus la gestion (leur connexion reste, intacte).
2. **L'ouverture progressive.** `SUPERPDP_ESPACES` (identifiants d'entreprise,
   séparés par des virgules) réserve la fonction à quelques espaces ; vide, elle
   est ouverte à tous les forfaits avec gestion. **À garder resserré tant que la
   clé est celle du bac à sable** : un client qui relierait son espace tomberait
   sur des entreprises fictives.
3. **Le rôle.** Relier, couper le lien, relancer une facture d'achat : le
   Dirigeant seul. Envoyer une facture : toute personne qu'ERPNext laisse lire
   la facture — elle est lue avec SA session.

**Poser les identifiants** : `./ops/set-superpdp.sh`. Il vérifie le couple
auprès de SUPER PDP avant d'écrire, dit si la clé est de bac à sable ou de
production (et exige de taper « production » dans ce cas), liste les espaces
éligibles, écrit le `.env`, recrée le launcher et vérifie que le conteneur voit
bien la plateforme. Le secret ne passe que par des entrées standard.

**La relève** : `ops/scheduler.sh` appelle `POST /api/internal/facturation-electronique`
toutes les 5 minutes (`FE_INTERVAL_SECONDS`). La route répond aussitôt et la
passe continue derrière elle, une seule à la fois. Une plateforme non
configurée répond 200 `configuree:false` : ce n'est pas une panne.

**En bac à sable**, les entreprises fictives n'ont pas de SIREN : à l'envoi, le
vendeur et l'acheteur sont ceux de la facture de référence de la plateforme, et
le numéro reçoit le suffixe `-ESSAI-…`. Tout le reste est celui de la vraie
facture. Un brouillon d'achat né d'une réception d'essai porte la mention
« ESSAI » dans ses remarques.

**Un environnement illisible vaut PRODUCTION** (`entrepriseCourante`) : se
croire à tort en essai déposerait une fausse facture dans le vrai système.

**Une réception en échec ne se retente pas seule** : la cause est presque
toujours une donnée à corriger. C'est le bouton « Créer la facture d'achat » de
l'écran qui relance.

**Éprouvé en production le 17/09/2026, sur test1, en bac à sable.** Liaison par
OAuth (PKCE accepté) : c'est la personne qui choisit l'entreprise au
consentement — test1 s'est lié à Tricatel, bien que l'application ait été créée
sous Burger Queen. Réception : la facture n° 622056 rangée en brouillon d'achat
`ACC-PINV-2026-00003` (1 200 HT, 240 de TVA, 1 440 TTC) à la première passe.
Émission : `ACC-SINV-2026-00003` déposée sous le n° 626579, étapes
`api:uploaded`, `fr:200`, `fr:201`, `fr:202` remontées par la relève. Encaissement : un règlement posé sur la facture → `fr:212` accepté par la
plateforme, l'événement provisoire remplacé par le confirmé à la relève
suivante. Jeton : deux renouvellements consécutifs réussis ; un refus simulé
marque la connexion rompue, et plus aucun appel ne part ensuite. Reste à
éprouver : la garde de forfait avec une vraie session Freemium (la décision,
`decisionAcces`, est pure et testée pour chaque forfait).
