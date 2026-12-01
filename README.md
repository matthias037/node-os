# NØDE OS

Le logiciel de gestion des PME, en un seul endroit : devis et factures (avec la facture
électronique), CRM, ressources humaines, planning et projets, messagerie, atelier… et dans chaque
écran un assistant IA qui répond à partir des données de l'entreprise.

En service sur [node-os.fr](https://node-os.fr). Le code est ouvert, sous licence **AGPL-3.0**
(voir [LICENSE](LICENSE)).

## Ce que contient ce dépôt

```
launcher/        L'application (Next.js, TypeScript) : interface, API, assistants, tests
ops/             Scripts et notes d'exploitation (déploiement, sauvegardes, connecteurs)
desktop/         L'application de bureau (Electron)
packages/        Bibliothèques partagées
postgres/        Amorçage de la base PostgreSQL
docs/            Notes de conception
docker-compose*.yml, Caddyfile*   L'assemblage des services
```

NØDE OS s'appuie sur [Frappe](https://frappe.io), Frappe CRM et ERPNext, lancés dans leurs propres
conteneurs. Le module `ops/frappe-apps/nodeos_sso` est une application Frappe, publiée comme le
reste sous AGPL-3.0, licence compatible avec la GPL-3.0 de Frappe.

## Héberger sa propre copie

1. Copier `.env.example` en `.env` et le remplir (chaque variable y est expliquée).
2. `docker compose up -d` pour un essai local, `docker-compose.prod.yml` pour un serveur.
3. Les scripts de `ops/` visent un serveur noté `IP_DU_SERVEUR` et une clé SSH
   `~/.ssh/cle_serveur` : remplacez-les par les vôtres.

Le détail de l'architecture, de la configuration et de l'exploitation suit ci-dessous.

## Licence

Copyright © 2026 Matthias Vandewalle (NØDE). Ce programme est un logiciel libre : vous pouvez le
redistribuer et le modifier selon les termes de la GNU Affero General Public License, version 3.
Si vous le proposez comme service en ligne, vous devez publier vos modifications.

---

# Architecture du launcher

Interface unique de connexion et de navigation pour les logiciels métier d'une
PME. L'utilisateur se connecte **une seule fois** ici, puis clique sur une app
pour arriver déjà authentifié dans la vraie interface Frappe CRM ou ERPNext.

Ce n'est **pas** une reconstruction du CRM ou de l'ERP. Le launcher ne fait que
présenter la liste des logiciels et rediriger vers eux.

```
launcher/          Application Next.js (le launcher)
Caddyfile          Reverse proxy — routage par chemin (pièce maîtresse)
docker-compose.yml Service launcher + Caddy optionnel
```

---

## L'architecture en une phrase

**Tout est servi sous un seul nom de domaine**, et c'est ce qui rend le SSO
gratuit.

Un reverse proxy (Caddy) route par chemin :

| Chemin                              | Conteneur      |
| ----------------------------------- | -------------- |
| `/`, `/dashboard`, `/apps`, `/settings`, `/login` | launcher Next.js |
| `/api/credits`                      | launcher Next.js |
| `/api/method/*`, `/api/resource/*`  | Frappe (API)   |
| `/crm`, `/crm/*`                    | Frappe CRM     |
| `/app`, `/app/*`                    | Frappe Desk / ERPNext |
| `/assets/*`, `/files/*`             | Frappe         |
| `/socket.io/*`                      | Frappe temps réel (upstream distinct en dev) |

Conséquences directes :

1. Le formulaire de login appelle `POST /api/method/login` — l'API Frappe
   elle-même, sur la même origine. Pas de CORS, pas de bridge d'authentification.
2. Frappe pose son cookie de session `sid` dans le navigateur.
3. Comme `/crm` et `/app` sont sur la même origine, **le cookie est
   automatiquement valide pour eux**. Cliquer sur une app est une simple
   navigation `<a href="/crm">` : l'utilisateur arrive connecté.

**Vérifié en conditions réelles** contre Frappe v15.116 + CRM 2.0.0-dev +
ERPNext v15.118 : voir « Ce qui a été validé » plus bas.

### Deux règles à ne jamais casser

> **Ne pas mettre le launcher sur un sous-domaine différent des apps Frappe.**
> Le cookie de session ne serait plus partagé et tout l'édifice s'écroule.

> **Ne pas router `/api/*` en entier vers Frappe.** `/api/credits` appartient au
> launcher. Le `Caddyfile` ne route que `/api/method/*`, `/api/resource/*` et
> `/api/v2/*`.

---

## Configuration réseau : les deux topologies

Les upstreams ne pointent **pas** au même endroit selon le type d'instance. Ils
sont paramétrables (variables d'environnement lues par Caddy et compose).

| Variable | Bench dev (`bench start`) | frappe_docker (production) |
| --- | --- | --- |
| `FRAPPE_NETWORK` | `crm_default` | `frappe_default` (à vérifier) |
| `FRAPPE_UPSTREAM` | `frappe:8000` | `frontend:8080` |
| `FRAPPE_SOCKETIO_UPSTREAM` | `frappe:9000` | `frontend:8080` |

En bench dev, **socket.io n'est pas servi par le port 8000** : c'est un
processus Node distinct sur 9000. Sans upstream séparé, le temps réel échoue.

Trouver les vraies valeurs :

```bash
docker network ls
docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

---

## Démarrage en développement

Il n'y a pas de Caddy en local, donc `next dev` simule lui-même l'origine unique
en proxyfiant les routes API vers votre instance Frappe.

```bash
cd launcher
cp .env.example .env.local   # puis ajuster FRAPPE_INTERNAL_URL
npm install
npm run dev
```

En dev, `/crm` et `/app` ne sont **pas** proxyfiés : les cartes d'application
pointeront dans le vide. Pour tester le parcours complet, passer par Docker.

---

## Démarrage en Docker

**Vous avez déjà votre Caddy** — reprendre le contenu du [`Caddyfile`](Caddyfile),
puis :

```bash
docker compose up -d --build launcher
```

**Avec le Caddy fourni**, en visant la stack de dev locale :

```bash
NODE_OS_DOMAIN=":80" NODE_OS_HTTP_PORT=8899 \
FRAPPE_NETWORK=crm_default FRAPPE_UPSTREAM=frappe:8000 FRAPPE_SOCKETIO_UPSTREAM=frappe:9000 \
docker compose --profile with-proxy up -d --build
```

---

## Variables d'environnement

| Variable | Portée | Défaut | Rôle |
| --- | --- | --- | --- |
| `FRAPPE_INTERNAL_URL` | dev uniquement | *(vide)* | URL interne de Frappe pour le proxy de `next dev`. **Laisser vide en production**. |
| `NEXT_PUBLIC_FRAPPE_BASE_URL` | build | *(vide)* | Base URL côté navigateur. **Doit rester vide** : une origine différente casse le partage du cookie `sid`. |
| `FRAPPE_NETWORK` | compose | `crm_default` | Réseau Docker externe de la stack Frappe. |
| `FRAPPE_UPSTREAM` | Caddy | `frappe:8000` | Service HTTP de Frappe. |
| `FRAPPE_SOCKETIO_UPSTREAM` | Caddy | `frappe:9000` | Service temps réel de Frappe. |
| `NODE_OS_DOMAIN` | Caddy | `localhost` | Nom de domaine servi. |

Aucun identifiant n'est codé en dur nulle part.

---

## Doctypes utilisés par le tableau de bord

**Vérifiés sur l'instance réelle** (noms exacts, la casse et les espaces comptent
dans l'API : `/api/resource/CRM%20Deal`).

| Tuile | Doctype | Filtre | Source |
| --- | --- | --- | --- |
| Pistes ouvertes | `CRM Lead` | `{"converted": 0}` | Frappe CRM |
| Affaires en cours | `CRM Deal` | — | Frappe CRM |
| Clients | `Customer` | — | ERPNext |
| Factures impayées | `Sales Invoice` | `{"status": "Unpaid"}` | ERPNext |

Le champ `converted` existe bien sur `CRM Lead`, et `Unpaid` est une valeur
valide du champ `status` de `Sales Invoice` (vérifié via `frappe.get_meta`).

### Les compteurs sont cadrés par utilisateur, et c'est voulu

Frappe CRM déclare des `permission_query_conditions` pour `CRM Lead` et
`CRM Deal` (`crm.permissions.org_hierarchy`). Un utilisateur ne compte donc que
**ses** pistes et affaires, pas celles de toute l'entreprise. Ce n'est pas un
bug : le compteur du dashboard et la liste affichée dans Frappe CRM concordent.

Deux comportements distincts quand la permission manque, tous deux gérés :

- **403** (ex. `Sales Invoice` pour un rôle sans droit) → la tuile affiche `—`.
- **200 avec un compte réduit** (ex. `CRM Lead` cadré par hiérarchie) → la tuile
  affiche le compte réel de l'utilisateur.

### Qui voit quelle piste, et qui en devient le commercial

Un « Commercial » (`Sales User`) ne voit que les pistes et les affaires dont il
est **le commercial** (`lead_owner`, `deal_owner`), ou qu'on lui a attribuées.
Le Dirigeant et le « Responsable Commercial » (`Sales Manager`) voient tout.
Un salarié invité naît « Commercial ».

Mesuré le 12/10/2026 : une piste créée par un Commercial **sans** commercial lui
devenait aussitôt invisible — absente de sa liste, fiche refusée (403) — et nos
écrans ne remplissaient jamais ce champ. Depuis, celui qui crée une piste ou
une affaire sans désigner de commercial **en devient le commercial**, sauf le
Dirigeant, pour qui « sans commercial » veut dire « à répartir »
(`lib/crm/commercial.ts`). La règle s'applique à tout ce que le navigateur crée
(`creerDocument`) et à l'assistant (`completerCommeLEcran`).

Pour ouvrir des pistes à un salarié, deux gestes, tous deux à l'écran :

- **toutes** : Paramètres → Équipe → son rôle sur le CRM, « Responsable
  Commercial » ;
- **certaines** : Pistes → cocher → « Modifier un champ » → « Commercial ».
  Chaque piste confiée crée une tâche à son nom chez Frappe : pour tout un
  portefeuille, le rôle convient mieux.

---

## Identité visuelle

Thème **clair** : fond gris très pâle, cards blanches à coins arrondis, ombres
douces. Tous les tokens vivent dans le bloc `@theme` de
[`launcher/src/app/globals.css`](launcher/src/app/globals.css) — les composants
ne référencent que des noms sémantiques (`bg-surface`, `text-ink`,
`border-line`), donc l'ensemble de l'interface se re-thème depuis ce seul
endroit.

Le **logo** (anneau gris barré de corail) vit dans
[`node-mark.tsx`](launcher/src/components/brand/node-mark.tsx) en SVG inline, et
sert aussi de favicon via `src/app/icon.svg`. Ses deux couleurs sont codées en
dur : une marque ne doit pas bouger si les tokens évoluent. C'est la seule
entorse à la règle « pas de hex hors de `globals.css` ».

L'accent NØDE est un **rose vif** (`#e11d48`), repris de la famille chaude du
logo. Il sert à l'état actif, aux focus et aux actions primaires — jamais aux
icônes d'application, qui portent chacune leur propre dégradé.

Trois précautions liées à cet accent :

- `--color-accent-strong` (`#be123c`) existe pour le **texte** posé sur une
  teinte claire. `--color-accent` sur `--color-accent-soft` ne donne que
  4,28:1, sous le seuil AA ; la variante foncée monte à 5,7:1. Les
  remplissages, eux, gardent `--color-accent`.
- `--color-danger` a été assombri (`#b42318`, brique) pour que « supprimer » ne
  se confonde pas avec « sélectionné », maintenant que l'accent est rouge-rosé.
- Contrastes vérifiés : onglet actif 5,7:1, bouton de connexion (blanc sur
  accent) 4,7:1, danger sur fond `danger-soft` 6,1:1.

Il n'y a pas de mode sombre — le thème clair a remplacé l'ancien thème sombre,
sans code mort.

### Jauge de crédits

La barre change de couleur selon le solde restant, avec un contraste qui
**croît avec l'urgence** — plus la situation se dégrade, plus la barre
s'impose :

| Restant | Couleur | Token | Contraste / rail | Mention écrite |
| --- | --- | --- | --- | --- |
| ≥ 50 % | vert | `--color-ok` `#059669` | 3,27:1 | — |
| 20–50 % | orange | `--color-warn` `#b45309` | 4,36:1 | « Solde faible · N % restants » |
| < 20 % | rouge | `--color-danger` `#b42318` | 5,70:1 | « Solde critique · N % restants » |

Deux contraintes ont dicté ces valeurs :

- **La couleur ne porte jamais l'information seule** (WCAG 1.4.1). Les paliers
  dégradés affichent une mention écrite sous la barre, également reprise dans
  le `aria-label` de la jauge — sans quoi un daltonien ne distinguerait pas
  « confortable » de « critique ».
- **Un remplissage de jauge doit tenir 3:1 contre son rail** (WCAG 1.4.11,
  composants non textuels). L'orange naturel (`amber-600`) plafonnait à 2,7:1
  et a été foncé d'un cran.

Les seuils vivent dans `creditTone()`
([credits-block.tsx](launcher/src/components/credits/credits-block.tsx)).

### Animations

Micro-interactions en CSS pur (pas de librairie) : entrées échelonnées des
cartes, halo coloré au survol, compteurs animés, barre de crédits qui se
remplit. Calibrées court — 150 à 300 ms, courbes *out*, `transform`/`opacity`
uniquement pour rester sur le thread compositeur. Un bloc
`prefers-reduced-motion` neutralise l'ensemble, et `useCountUp` saute
directement à la valeur finale dans ce cas.

---

## Ajouter un logiciel

Une seule entrée dans [`launcher/src/config/apps.config.ts`](launcher/src/config/apps.config.ts) :

```ts
{
  id: "hr",
  name: "RH",
  description: "Employés, congés, notes de frais et paie.",
  href: "/hr",
  icon: "UserCheck",       // clé de APP_ICONS, vérifiée par TypeScript
  status: "coming_soon",   // "active" quand l'app est réellement routée
  version: "v0.1",         // badge discret sur la carte
  accentGradient: "bg-gradient-to-br from-violet-400 to-purple-600",
}
```

`accentGradient` doit être une **chaîne de classes littérale** : Tailwind scanne
les sources pour construire la feuille de style, une classe composée
dynamiquement serait purgée.

Passer le statut à `active` **seulement** après avoir ajouté le chemin
correspondant au matcher `@frappe` du `Caddyfile`.

---

## Les métiers : ce que l'ERP affiche selon ce que fait l'entreprise

L'ERP montrait les mêmes dix-huit écrans à tout le monde. Depuis le 12/10/2026,
le Dirigeant choisit son **métier** (Paramètres → Votre métier) : atelier &
fabrication, bâtiment & travaux, négoce & commerce, conseil & services,
assurance & courtage, ou « autre activité » (tout l'ERP). Un métier dit trois
choses, toutes dans [`launcher/src/config/metiers.ts`](launcher/src/config/metiers.ts) :

- les **écrans** que le menu, le tableau de bord et l'assistant proposent ;
- les **quatre chiffres** du tableau de bord (un atelier regarde ses
  fabrications, un négociant ce qu'il doit livrer, un cabinet ses devis) ;
- les **mots** qui ne sont pas ceux du métier (un cabinet lit « Prestations »,
  pas « Articles »).
- pour deux d'entre eux, une **valeur de départ** : un atelier et un négociant
  créent des articles *stockés* — à l'écran, à la volée depuis une ligne de
  devis, et par l'assistant. ERPNext ne laisse plus changer la nature d'un
  article après son premier mouvement, et seul un article stocké entre en stock
  à la fin d'une fabrication.

Le Dirigeant coche et décoche ensuite chaque écran : son choix est gardé comme
un écart au métier (table `erp_metiers`, migration 077). Un métier lui est
**proposé** d'après le code d'activité lu au registre des entreprises par son
SIREN — proposé, jamais appliqué.

Trois règles à ne pas défaire :

- **Sans réglage, rien ne change** : une entreprise qui n'a pas choisi voit
  tout l'ERP, avec les chiffres d'avant. Aucune reprise des entreprises
  existantes.
- **Un métier ne ferme rien.** Il règle ce que l'interface *propose* ; il ne
  retire aucun droit et aucun document. Un écran hors métier reste joignable
  par un lien (la fiche d'un bon de livraison ouvert depuis une facture). Seuls
  les refus *par personne* ferment une adresse.
- **Il vaut pour toute l'entreprise, Dirigeant compris**, et passe par la même
  liste que les refus par personne (`ecransRetiresPour`) : tout ce qui la lit
  — menus, raccourcis du téléphone, assistant — suit sans rien savoir du
  métier.

### L'atelier : postes, opérations, gammes, et le coût d'une pièce

Les fiches de travail demandaient une opération et un poste qu'aucun écran ne
permettait de créer. Trois écrans, que seul le métier « Atelier & fabrication »
affiche (et « autre activité », qui montre tout) :

- **Postes de travail** (`Workstation`) — une machine ou un poste, et ce que
  coûte une heure dessus, en quatre parts qu'ERPNext additionne ;
- **Opérations** (`Operation`) — tournage, fraisage, contrôle… Elles se
  *nomment à la création* : le formulaire porte un champ `name`, qu'il ne
  renvoie plus en modification ;
- **Gammes** (`Routing`) — la suite des opérations d'une pièce : opération,
  poste, minutes. Le poste et le temps sont obligatoires sur chaque ligne :
  ERPNext enregistre une gamme sans poste, puis refuse la nomenclature qui s'en
  sert.

Une **nomenclature** peut porter une gamme : ERPNext y recopie alors les
opérations, et son coût devient matière + opérations (affichés sur la fiche,
avec le coût de revient). Le coût matière vient du « Coût unitaire » de
l'article tant qu'il n'a pas de stock valorisé. Tout ceci a été relevé sur un
vrai ERPNext ; rien n'y est supposé.

### L'atelier : lancer et suivre une fabrication

Jusqu'au 13/10/2026, un ordre de fabrication créé depuis nos écrans **ne se
validait pas** : ERPNext exige par défaut un entrepôt d'en-cours, que les sites
n'ont pas. Et ses fiches de travail n'existaient pas : un ordre enregistré tel
que saisi n'a aucune opération.

**Le chemin retenu** est celui qu'ERPNext prévoit pour un petit atelier
(`skip_transfer`) : pas d'en-cours, la matière sort du stock *au moment où les
pièces sont déclarées*. Rien à ajouter aux sites.

| Geste | Ce qu'il fait | Où |
|---|---|---|
| **Lancer une fabrication** | depuis la nomenclature validée → le formulaire de l'ordre, prérempli | fiche d'une nomenclature |
| **Enregistrer l'ordre** | ERPNext le *prépare* (`make_work_order`) : opérations de la gamme, matière ; on y pose les deux entrepôts | `creerDocument` (`lib/erp/api.ts`) |
| **Lancer la fabrication** | valide l'ordre : une fiche de travail par opération | fiche de l'ordre |
| **Pointer** | un jour, une heure de début, une heure de fin, des pièces | fiche de travail |
| **Terminer** | clôt la fiche — et *dit avant* que les pièces non pointées seront comptées perdues | fiche de travail |
| **Rouvrir** | annule la fiche ET crée celle qui la remplace, temps repris | fiche de travail |
| **Déclarer la production** | les pièces entrent en stock, la matière sort, le temps pointé entre dans leur valeur | fiche de l'ordre |
| **Clore l'ordre** | l'ordre n'ira pas plus loin ; ce qui est fait reste | fiche de l'ordre |

Les règles sont dans `lib/erp/fabrication.ts`, pures ; les écrans dans
`components/erp/fiche-atelier.tsx`. Ce qu'il faut savoir avant d'y toucher —
tout a été **mesuré** sur un vrai ERPNext 15.118, rien n'est supposé :

- `make_work_order` appelé sans société rend une société *vide* : elle est lue
  sur la nomenclature, et passée ;
- sans entrepôt de matière, les fiches de travail naissent sans entrepôt (champ
  obligatoire) et leur premier pointage est refusé : il est exigé à l'écran ;
- un temps ne compte dans le coût que s'il a un début ET une fin ;
- terminer une fiche à 4 pièces sur 10 est *accepté* : les 6 autres partent en
  perte. D'où la confirmation — et le retrait du bouton « Valider » générique
  et du geste groupé sur ces fiches (`RessourceErp.gestesRetires`) ;
- une fiche annulée ou supprimée laisse son opération sans fiche, et l'ordre
  bloqué : la fiche ne propose que « Rouvrir », qui recrée ;
- un ordre **à opérations se déclare en une fois**, pour toute la quantité
  lancée : ERPNext retranche la perte de l'ordre de *chaque* déclaration ;
- un ordre dont une fiche est terminée ne s'annule plus : il se clôt. La fiche
  n'offre que celui des deux gestes qui peut aboutir ;
- les opérations se font dans l'ordre de la gamme : la fiche de la suivante ne
  se pointe qu'une fois la précédente terminée.

Un état se dit désormais dans les mots de **son** type de document
(`ETATS_PAR_DOCTYPE`, `lib/erp/etats.ts`) : « Open » est un devis *envoyé*, et
une fiche de travail *à faire*.

**Le réglage des sites.** ERPNext planifie par défaut chaque fiche sur son
poste ; tant que cette planification est active, pointer à une heure où une
*autre* fiche est seulement prévue sur le même poste est refusé. Le
provisionneur la désactive sur les sites qu'il crée ou repasse
(`ensure_erpnext_ready`) ; les sites déjà en service se rattrapent par un
script, qui ne fait que lire sans son drapeau :

```bash
cd "chemin/vers/node-os" && ./ops/regler-atelier.sh
```

Le parcours entier fonctionne dans les deux états — c'est essayé.

**Le rôle « Atelier & stock »** (`Manufacturing User`, migration 078) ouvre ces
écrans à un salarié : sans lui, seul le Dirigeant pouvait lancer ou pointer. Il
implique `Stock User` — une personne n'a qu'un rôle par logiciel, et dans un
petit atelier ceux qui fabriquent tiennent le stock.

**Les rôles Frappe d'une personne** se calculent en UN endroit,
`lib/tenancy/roles-frappe.ts`, pour les quatre chemins qui les écrivent
(création d'un espace, changement de forfait, invitation acceptée, écran
Équipe). Les deux derniers envoyaient les rôles tels quels : un membre promu
« Responsable » y *perdait* le droit de créer un client ou de lire une tâche.

L'essai de l'atelier fait tourner le **vrai code du navigateur** contre le vrai
ERPNext du poste, avec les droits d'un salarié « Atelier & stock », dans une
seule transaction annulée à la fin — il ne laisse rien sur le site, et le
contrôle :

```bash
cd "chemin/vers/node-os" && ./ops/essai-atelier-frappe.sh
```

```bash
cd "chemin/vers/node-os" && ESSAIS=roles ./ops/essai-connecteurs.sh
```

### La GPAO : piloter, planifier, calculer les besoins, tracer (16/10/2026)

Au-dessus des fiches, trois écrans en tête du pôle Production — affichés
seulement là où les ordres de fabrication sont au menu :

| Écran | Ce qu'il fait |
|---|---|
| **Pilotage atelier** (`/erp/atelier`) | Planning des ordres ouverts sur six semaines — une barre par ordre, colorée selon qu'il tiendra ou non sa date de livraison, qui se **glisse** (ou se décale au clavier) ; charge de chaque poste semaine par semaine contre ses heures ouvertes ; liste des retards. |
| **Calcul des besoins** (`/erp/besoins`) | Des commandes clients à ce qu'il faut **fabriquer** (sous-ensembles compris, niveau par niveau) et **acheter** (groupé par fournisseur habituel, arrondi au minimum de commande), avec la date de lancement ou de commande. « Lancer » crée ET valide l'ordre, rattaché à la commande ; « Créer la commande » prépare une commande fournisseur en brouillon. |
| **Traçabilité** (`/erp/tracabilite`) | Un lot ou un numéro de série : d'où il vient, ce qui a servi à le faire, chez qui il est parti. Chaque lot cité se clique. |

Et sur les fiches existantes : coûts **prévu / réel** et lots de l'ordre de
fabrication ; **contrôle qualité** sur la fiche de travail ; ordres et « Lancer »
sur la fiche d'une commande client ; commandes et avancement de leur fabrication
sur la fiche CRM d'une entreprise et d'une affaire ; réglages de lots, délai
d'achat, stock de sécurité et minimum de commande sur l'article (métiers qui
stockent) ; **horaires** sur le poste de travail (sa capacité).

**La borne de pointage écrit sur les fiches de travail** : l'opérateur tape le
numéro de la fiche (« 42 » pour `PO-JOB00042`), le temps s'ouvre SUR la fiche
chez ERPNext, et se referme avec les pièces bonnes — l'ordre avance et son coût
réel suit (`lib/pointage/fiches.ts`, migration 084). La borne ne TERMINE jamais
une fiche : terminer compte en perte ce qui n'est pas pointé, c'est au
responsable de le décider sur l'écran de la fiche.

Les calculs sont dans `lib/erp/gpao.ts` (purs, 44 essais) ; les lectures et
écritures dans `lib/erp/gpao-api.ts`. Ce qu'ERPNext impose, mesuré :

- planification à capacité finie coupée (nos sites), ERPNext ne date RIEN :
  charge et planning sont calculés chez nous, avec les horaires des postes
  (7 h par jour comptées, et dites, pour un poste sans horaires) ;
- un ordre validé accepte qu'on change ses dates, rien d'autre — et pas sa fin
  d'office : déplacer un ordre pose les deux ;
- le contrôle qualité n'est ouvert qu'au rôle `Quality Manager`, la création
  d'un lot qu'à `Item Manager` : le rôle « Atelier & stock » les implique
  désormais (sans eux, contrôle refusé à TOUS, et déclaration d'une pièce
  suivie par lot refusée à l'opérateur) ;
- un sous-ensemble fabriqué entre dans l'entrepôt de MATIÈRE, où l'ordre parent
  le prend (rangé avec les produits finis, la déclaration du parent échouait) ;
- un ordre en BROUILLON ne compte pas dans le stock prévisionnel : le calcul
  l'ajoute lui-même, sinon il le reproposerait ;
- l'écart de coût ne se calcule qu'une fois l'ordre terminé ou clos (avant, le
  temps pointé couvre des pièces pas encore déclarées).

```bash
cd "chemin/vers/node-os" && ./ops/essai-gpao-frappe.sh
```

Même mécanique que l'essai de l'atelier (le pont est partagé :
`launcher/scripts/pont-navigateur.ts`) : d'une commande client au lot tracé,
borne, sous-traitance et documents compris, en 21 vérifications, sans rien laisser sur le site.

### La GPAO optimisée : capacité finie, maintenance, atelier en 3D (17/10/2026)

Suite de l'audit du 17/10/2026 (« est-ce vraiment optimisé et pratique pour
l'usinage ? ») :

- **Capacité finie** (`lib/erp/ordonnancement.ts`) : les dates et les retards
  du pilotage viennent d'un ordonnancement où chaque machine fait ses
  opérations l'une après l'autre (en cours, puis début prévu, puis date
  promise). Avant, deux ordres sur le même tour le même lundi finissaient tous
  les deux mardi, « à l'heure ». La charge reste la demande brute.
- **Pilotage** (`/erp/atelier`) en cinq vues : Planning (une bande par
  opération, de la couleur de sa machine ; glisser une barre MONTRE l'effet sur
  tout l'atelier avant « Valider »), Machines (qui passe après qui, maintenance
  en violet), Charge (une case se clique : les ordres qui la remplissent),
  Retards (la cause — « attend Centre 3 axes 2 jours » — et une suggestion
  qui n'ajoute aucun retard, appliquée d'un geste), En direct (qui travaille
  sur quoi, d'après la borne). Tuiles cliquables ; au téléphone, l'écran
  s'ouvre sur les retards.
- **Leviers d'usinage** (`lib/erp/leviers-usinage.ts`) : le calcul des besoins
  propose de **regrouper** une même pièce demandée plusieurs fois en dix jours
  (réglages économisés), et dit sous chaque lancement les heures qu'il ajoute
  à chaque poste et la matière à commander ; la nomenclature affiche le **prix
  par quantité** (réglage amorti, marge sur le prix, « Devis » prérempli) et le
  **temps constaté** sur les fiches terminées ; les coûts d'un ordre comparent
  le temps pointé AU RYTHME des pièces faites (12 h pour 12 pièces sur 40 =
  +100 %, plus « 12 h sur 20 »).
- **Maintenance** (`/erp/maintenance`, `lib/erp/maintenance.ts`) : par machine,
  entretiens tous les N jours ou N heures de marche (temps pointé), panne
  déclarée → poste arrêté (`status: Problem`) pour le planning, remise en
  service, disponibilité, MTTR, MTBF sur 30 jours, journal. Le carnet est un
  champ maison JSON du poste (`nodeos_maintenance`) : pas de migration.
- **Atelier en 3D** (`/erp/atelier-3d`, `lib/erp/plan-atelier.ts`,
  `components/erp/gpao/scene-atelier.ts`, three.js chargé sur cette page
  seulement) : machines dessinées par type à leur place, colonne lumineuse
  d'état, charge au sol ; la **simulation** rejoue les dix prochains jours
  ouvrés (bacs de chaque ordre de machine en machine, files, sous-traitance) ;
  **aménager** : glisser, tourner, changer la forme, enregistrer
  (`nodeos_plan`, champ maison du poste).

Limites, dites à l'écran : temps compté en heures dans la journée sans horaires
précis ; pas de chevauchement d'opérations ; une panne pèse sur le premier jour
ouvré seulement (la réparation ne se devine pas) ; heures de marche = temps
pointé ; la simulation rejoue le planning, sans aléa ; jamais vu sur un vrai
ERPNext ni sur un espace connecté.

### L'atelier en 3D : éditeur et simulation (17/10/2026, migration 086)

« il faut que ce soit une vraie simulation comme un jeu, mais avec des données
de la vraie vie » (Matthias).

- **Plan de l'atelier** (`lib/erp/plan-atelier.ts`, table `atelier_plans`,
  `GET/PUT /api/erp/atelier-plan`) : dimensions de la pièce, hauteur et murs
  affichés, cloisons, zones (stock, expédition, sous-traitance), et pour chaque
  poste sa place, son orientation, sa forme, le nom affiché, marque, modèle,
  année et caractéristiques ; les liens entre machines (flux, convoyeur,
  chariot, robot, pont roulant) avec leur temps de transport. Un document par
  entreprise, borné à la lecture, `version` contre l'écrasement (409). Toute
  personne qui a l'ERP l'édite (ce n'est ni un droit ni une donnée de
  personne). L'ancienne place `nodeos_plan` du poste est reprise au premier
  chargement.
- **Simulation** (`lib/erp/simulation-atelier.ts`) : une horloge au quart
  d'heure sur dix jours ouvrés ; ordres ouverts et opérations restantes,
  horaires et places des postes, priorité du planning, transport des liens,
  sous-traitance, entretien prévu, panne en cours ; pannes aléatoires
  GRAINÉES au MTBF/MTTR réels du carnet (aucune sans panne relevée). Scénarios
  « Et si » (heures sup, machine de plus, aléas) comparés à la référence.
- **Écran** `/erp/atelier-3d` : Simuler (bacs qui circulent, broches qui
  tournent, voyants, fil des événements, compteurs) et Aménager (glisser
  machines, cloisons et zones ; relier deux machines ; fiche machine) ; panne
  et entretien déclarables depuis la 3D.

Limites, dites à l'écran : ni opérateurs, ni ruptures de matière, ni rebuts ;
une panne déclarée dure le MTTR mesuré (ou une journée) ; formes de machines
génériques.

### Métiers industriels, réglage, sous-traitance, documents (16/10/2026)

- **Cinq métiers industriels** dans « Votre métier » — usinage & mécanique,
  chaudronnerie & métallerie, assemblage & série, plasturgie, agroalimentaire —
  plus « Autre atelier ». Chacun : tout l'atelier, ses mots (« Recettes » en
  agroalimentaire, « Presses & machines » en plasturgie), ses valeurs de départ
  (l'agroalimentaire suit tout par lot), ses documents et modèles proposés en
  premier (`ProfilIndustriel`, `config/metiers.ts`), et une proposition d'après
  le code d'activité (25.62 → usinage, 10 → agroalimentaire…). Les réglages
  d'article (lots, séries, délai, sécurité, DLC) ne s'affichent qu'aux métiers
  concernés (`ChampErp.pourMetiers`).
- **Temps de réglage** : colonne « Réglage » des gammes (`fixed_time`), compté
  une fois par ordre — mesuré : 60 min de réglage + 6 min × 10 = 120. Le
  planning et le calcul des besoins le lisent sur la nomenclature.
- **Sous-traitance** : un poste « sous-traité » avec son délai (champs maison,
  `config/erp-champs.ts`, posés par `POST /api/erp/champs`). Au planning, ses
  opérations prennent leur délai sans charger l'atelier ; sur la fiche de
  travail, « Commander au sous-traitant » prépare une commande fournisseur en
  brouillon (prestation « Sous-traitance <opération> », créée une fois), que la
  fiche retrouve ensuite.
- **Documents**, sur TOUTES les fiches de l'ERP et sur un lot
  (`components/erp/documents.tsx`) : joindre un fichier (bouton ou
  glisser-déposer, catégorie : plan, certificat matière, PV…), ou en CRÉER un
  depuis un modèle — fiche suiveuse (avec le numéro de borne de chaque fiche),
  PV de contrôle (cotes et tolérances, verdict), certificat de conformité,
  étiquette de lot, document libre — prérempli depuis la fiche, relu, rangé en
  PDF (moteur de Frappe, `pdfDepuisHtml`). Modèles purs dans `lib/erp/documents.ts`.

⚠️ `report_to_pdf` et l'ajout d'un champ personnalisé **valident la
transaction** (mesuré) : jamais dans un essai « annulé ». L'essai pose les
champs maison AVANT de compter les tables, et n'appelle pas le PDF.

⚠️ **Les espaces existants** ne reçoivent les rôles `Quality Manager` et
`Item Manager` qu'au prochain recalcul des rôles d'une personne (changement de
rôle dans Équipe) : avant, le bouton « Contrôler » ne s'affiche pas et la
déclaration d'une pièce suivie par lot est refusée aux salariés d'atelier.

⚠️ **Ce qui n'est PAS fait.** Les déclarations partielles d'un ordre à
opérations (4 pièces aujourd'hui, 6 demain) ; le chevauchement des opérations
(commencer le fraisage des premières pièces pendant que le tournage continue) ;
arrêter puis reprendre un ordre ; la réception des pièces sous-traitées
(elles se pointent sur la fiche) ; la planification à
capacité FINIE (le planning montre la surcharge, il ne la résout pas : c'est la
personne qui déplace) ; les jours fériés des postes (seuls les week-ends sont
fermés). Les rebuts déclarés à la borne restent dans ses déclarations, pas sur
la fiche de travail. L'assistant ne lit ni ne crée les documents d'atelier. Et l'écriture comptable d'une déclaration — mesurée :
ERPNext porte le coût des opérations au débit du compte de stock de la société
(37, celui des marchandises : les pièces finies n'ont pas le leur) et au crédit
du compte 608 (frais accessoires d'achat), faute de compte de coût
d'exploitation sur la société. La VALEUR des pièces en stock est juste (matière
+ temps pointé) ; les comptes mouvementés sont **à faire valider par un
comptable** avant de s'appuyer sur ces écritures.

**Ajouter un écran à l'ERP** : le ranger dans `config/metiers.ts`, métier par
métier. Absent d'une liste, il n'apparaît pas chez les entreprises de ce métier.
Les essais refusent un écran qu'aucun métier n'affiche, un chiffre qui porte sur
un écran absent, et un document validé qui n'aurait plus de suite.

```bash
cd "chemin/vers/node-os" && ESSAIS=metier ./ops/essai-connecteurs.sh
```

---

## Points d'implémentation à connaître

- **Les cartes d'application utilisent `<a>`, jamais `next/link`.** `/crm` et
  `/app` ne sont pas des routes Next : il faut une vraie navigation navigateur.
- **`proxy.ts`** (l'ancien `middleware.ts`, renommé dans Next 16) fait un
  contrôle *optimiste* sur la présence du cookie `sid`. La vraie vérification est
  `frappe.auth.get_logged_user`, côté client, dans `RequireAuth`. Cette double
  couche est ce qui fait qu'une session expirée redirige proprement vers
  `/login` au lieu d'afficher une page cassée.
- **Le nom affiché vient du cookie `full_name`**, pas d'un appel API.
  `/api/resource/User/<id>?fields=[...]` **ignore le paramètre `fields`** et
  renvoie le document User entier (~8 Ko : 47 rôles, `last_ip`, `last_login`…).
  Frappe pose déjà `full_name` en cookie non-HttpOnly au login — la requête était
  à la fois inutile et bavarde.
- **Les messages d'erreur Frappe sont traduits et nettoyés.** Frappe répond en
  anglais et glisse parfois du HTML dans ses messages (le 403 invité est un bloc
  `<details><summary>…`). `localise()` mappe les messages connus et strippe le
  balisage.
- **Déconnexion en GET** sur `/api/method/logout` : Frappe n'applique sa
  vérification CSRF qu'aux verbes HTTP non sûrs (`POST`, `PUT`, `DELETE`). Une
  tentative de passer le `logout` en `POST` depuis le launcher sans token CSRF
  **échoue avec un statut HTTP 400 (`CSRFTokenError`)** dès que l'utilisateur a
  visité `/app` ou `/crm` (Desk initialise un `csrf_token` dans la session, exigé
  ensuite sur les verbes non sûrs). Le launcher étant un client autonome sans
  accès au token CSRF en mémoire Desk ni endpoint REST dédié pour le lire, le
  `GET` est l'approche requise.
  > **Risque résiduel documenté** : La déconnexion en `GET` est théoriquement
  > vulnérable au déclenchement à l'insu de l'utilisateur via une balise
  > `<img src="/api/method/logout">` ou un lien sur un site tiers. Ce risque est
  > jugé **faible** (il provoque uniquement une fin de session sans modification
  > ni fuite de données), mais il est explicitement assumé et documenté.
- **`package-lock.json` est généré sous Linux.** npm sur macOS produit un
  lockfile incomplet pour les dépendances optionnelles imbriquées de `sharp`, ce
  qui fait échouer `npm ci` dans l'image Docker :
  ```bash
  docker run --rm -v "$PWD/launcher":/w -w /w --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/c node:22-alpine npm install --package-lock-only
  ```

---

## Ce qui a été validé sur l'instance réelle

Contre Frappe v15.116.0 + CRM 2.0.0-dev + ERPNext v15.118.1, avec un compte
**non-administrateur** (rôle `Sales User` uniquement) :

- Login réel, cookie `sid` posé et partagé avec `/crm` et `/app`
- Mauvais mot de passe → HTTP 401, message français, pas de crash
- Session invalidée côté serveur → redirection propre vers `/login`
- Déconnexion puis bouton « précédent » → aucun contenu authentifié en cache
- `/crm` → Frappe CRM ouvert **déjà connecté**, liste des pistes cohérente avec
  le compteur du dashboard
- `/app` → Frappe Desk ouvert **déjà connecté**
- Retour navigateur depuis Frappe vers le launcher → intact
- Dégradation gracieuse : `—` sur `Sales Invoice` (403), compteurs réels ailleurs

### Limites connues (côté Frappe, pas le launcher)

- **Temps réel indisponible derrière le proxy en bench dev.** Le processus
  socket.io tente de valider la session en rappelant `127.0.0.1:<port public>`
  depuis l'intérieur du conteneur, où rien n'écoute → `ECONNREFUSED`. En
  frappe_docker, nginx et socket.io partagent une origine résolvable et le
  problème ne se pose pas.
- **`/app` affiche « Not permitted » pour un rôle limité.** Frappe Desk tente
  d'ouvrir le Setup Wizard (ERPNext installé mais jamais configuré, aucune
  `Company`) et le rôle n'y a pas droit. À résoudre en lançant le setup wizard
  ERPNext, pas en élargissant les permissions.

---

## Modifications apportées à l'instance Frappe locale

⚠️ **Ces changements ont été faits sur le site `crm.localhost` de la stack
`crm`** (`chemin/vers/crm/docker`) pour
rendre la validation possible. Ils ne sont pas dans ce dépôt.

1. **ERPNext v15.118.1 installé** (`bench get-app erpnext --branch version-15`
   puis `install-app`). Une première tentative a été tuée par l'OOM (Docker
   n'a que 3,8 Gio) en laissant 21 Module Def et 350 DocType orphelins ;
   nettoyés avec `bench --site crm.localhost uninstall-app erpnext --force`
   avant réinstallation.
2. **Données de test créées** : 9 `CRM Lead`, 4 `CRM Deal`, 2 `CRM Organization`,
   12 `Customer`. Le site était vide auparavant (0 lead, 0 deal).
3. **Utilisateur de test** `test.launcher@nodeos.local`, rôle `Sales User`
   uniquement. Mot de passe généré aléatoirement, stocké hors dépôt dans
   `/tmp/nodeos-testpw`. **Aucune permission Frappe n'a été élargie** — le rôle
   a été choisi restreint exprès, pour éprouver la dégradation.
4. Une piste (`CRM-LEAD-2026-00008`) a été attribuée à ce compte pour prouver
   que le cadrage par hiérarchie fonctionne (compteur 0 → 1).

**Fragilité à connaître** : le bench vit dans la couche d'écriture du conteneur
`crm-frappe-1`, pas dans un volume. Seul `mariadb-data` est persisté. Un
`docker compose up` qui recrée le conteneur **perd le bench et donc ERPNext**
(la base, elle, survit). Utiliser `docker compose start/stop`.

---

## Couche multi-tenant PostgreSQL

Ajoutée en phase 1 du durcissement pré-production (cf.
`~/Desktop/audit_pre_production_vps_node_os.md`).

### Les quatre rôles PostgreSQL, et pourquoi ils sont quatre

C'est le point le plus facile à casser sans s'en apercevoir : **un
superutilisateur contourne la RLS quoi qu'il arrive**, y compris avec
`FORCE ROW LEVEL SECURITY`, qui ne s'applique qu'au propriétaire des tables.

| Rôle | Usage | Superuser |
| :--- | :--- | :---: |
| `nodeos_bootstrap` | Créé par l'image postgres. Joue `postgres/init/00-create-owner.sh`, puis plus rien. | oui |
| `nodeos_owner` | Propriétaire des tables. Migrations uniquement. | **non** |
| `nodeos_app` | Requêtes issues d'une requête HTTP. | non |
| `nodeos_worker` | Tâches de fond. Dérogation inter-tenant sur `frappe_sync_queue` **seulement**. | non |

Le conteneur applicatif ne reçoit QUE `nodeos_app` et `nodeos_worker` : une
exécution de code arbitraire dans le launcher ne doit pas suffire à désarmer
l'isolation multi-tenant.

### Contexte de tenant

Toute requête sur une table tenant passe par `withTenant()`
(`src/lib/db/tenant.ts`), qui réserve une connexion, ouvre une transaction et
pose `app.current_tenant_id`. **Ne jamais requêter une table tenant via
`pool.query()`** : le réglage ne vaut que pour la transaction en cours sur la
connexion où il a été posé, donc la requête partirait sans contexte et la RLS ne
renverrait aucune ligne — un « rien trouvé » silencieux, pas une erreur.

### Commandes

```bash
docker compose --profile tools run --rm migrate status      # état des migrations
docker compose --profile tools run --rm migrate up          # appliquer
docker compose --profile tools run --rm migrate down 005    # annuler une version
docker compose --profile tools run --rm rls-check           # isolation multi-tenant
docker compose --profile tools run --rm phase1-check        # concurrence, sièges, cascades
docker compose --profile tools run --rm privacy-check       # masquage PII, parité TS/Python
```

`rls-check` et `phase1-check` sont à relancer après toute migration touchant une
policy, une contrainte ou un index. Ils créent des tenants jetables et nettoient
derrière eux.

### Worker de synchronisation Frappe

Aucun démon interne, à dessein : un `setInterval` dans Next.js se duplique par
instance et disparaît sans trace au redéploiement. Le worker est un endpoint,
à appeler toutes les minutes :

```bash
curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" http://localhost:8899/api/internal/frappe-sync
```

### Compte de service Frappe

Le provisionnement écrit dans l'ERP via `/api/resource/User` avec la clé d'API de
`nodeos-service@nodeos.local` (rôle `System Manager`), révocable indépendamment
d'`Administrator`. **`frappe.client.insert` et `frappe.client.set_value` ne sont
pas whitelisés dans Frappe v15** — ne pas y revenir, ces appels renvoient
`403 not whitelisted` quels que soient les droits.

Régénérer la clé : `bench --site <site> console`, puis positionner `api_key` /
`api_secret` sur le User (recharger le document entre `set_value` et `save`,
sinon `TimestampMismatchError`).

---

## Confidentialité : bouclier PII et stockage des secrets

### Un seul point de sortie vers les LLM

Tout appel à un fournisseur LLM passe par `src/lib/llm/egress.ts`. Il masque
l'intégralité des messages, puis **vérifie** le contenu final avant l'envoi : si
une PII subsiste, la requête est refusée, pas envoyée avec un avertissement.

**Ne jamais appeler un fournisseur par un `fetch` direct** — cela contourne le
bouclier. Le masquage vit dans `src/lib/privacy/pii.ts`, implémentation unique
(deux versions divergentes coexistaient auparavant).

Le bouclier est à **état** : le prompt, l'historique ET le contexte produit par
les outils enrichissent la même table de correspondance. C'est ce qui manquait —
`web-search.ts` moissonne les e-mails et téléphones des pages visitées, et ce
contexte partait en clair parce qu'il était concaténé après l'étape de masquage.

La plateforme d'agents a son pendant Python strict :
`NODE-ai-agent-platform/core/pii_shield.py`. Mêmes motifs, mêmes jetons —
**toute modification de l'un doit être reportée sur l'autre**, et
`privacy-check` vérifie la parité.

⚠️  Les Sessions IA ne passent PAS entièrement par ce bouclier, et c'est
inévitable : l'audio est envoyé tel quel à Voxtral pour être transcrit — on ne
masque pas un nom prononcé sans d'abord le transcrire. Le masquage reprend ses
droits sur la transcription, avant l'analyse.

### Stockage des secrets dans Frappe

Frappe chiffre les champs de type `Password` (Fernet, clé de site, table
`__Auth`) — vérifié sur l'instance. Les champs de type `Data`, non.

| Champ | Type | Chiffré |
| :--- | :--- | :---: |
| `Google Calendar.refresh_token` | Password | ✅ |
| `Google Contacts.refresh_token` | Password | ✅ |
| `Email Account.password` | Password | ✅ |
| `Google Settings.client_secret` | Password | ✅ |
| `Dropbox Settings.app_secret_key` | Password | ✅ |
| `Google Drive.refresh_token` | **Data** | ❌ |
| `Slack Webhook URL.webhook_url` | **Data** | ❌ |

⚠️  **Le launcher n'écrit plus aucun de ces champs, sauf le mot de passe d'une
boîte mail.** Les intégrations d'origine de Frappe (Google Agenda, Contacts,
Drive, Dropbox, Slack) ont quitté le produit le 6 octobre 2026 : aucune n'avait
jamais été reliée, et aucune ne pouvait l'être. Le tableau reste comme constat
de ce que Frappe chiffre ou non — utile le jour où l'on y écrirait de nouveau.

Les connecteurs actuels (`src/lib/connecteurs/`, `src/lib/agenda/`,
`src/lib/comptes-relies/`) ne déposent rien chez Frappe. L'adresse d'un canal —
qui EST le secret : qui la connaît peut écrire dans le salon — est chiffrée par
le launcher (AES-256-GCM, `src/lib/crypto/secret-box.ts`) dans PostgreSQL, et le
lien d'un agenda par abonnement n'est pas stocké du tout : il est signé, et se
recalcule.

Les jetons d'un compte relié (Microsoft 365, Google — pour tenir l'agenda de la
personne à jour) sont chiffrés de la même façon dans `comptes_relies`, et le
rôle d'exploitation ne peut pas les lire : la migration 061 lui retire la table
puis lui rend cinq colonnes. Procédure : [`ops/AGENDAS-RELIES.md`](ops/AGENDAS-RELIES.md).

Le même compte Microsoft relié peut porter une **boîte d'envoi** : Microsoft
n'acceptant plus de mot de passe, une boîte Microsoft 365 n'envoie pas par le
SMTP de Frappe mais par l'API de Microsoft, depuis le launcher
(`src/lib/mail/envoi-microsoft.ts`, aiguillé dans `expedier()`). Chez Frappe,
elle n'a qu'un point d'ancrage éteint, auquel ses messages envoyés se
rattachent. Fermé par défaut (`MICROSOFT365_COURRIER_ESPACES`). Procédure :
[`ops/COURRIER-MICROSOFT-365.md`](ops/COURRIER-MICROSOFT-365.md).

**La réception des messages d'une boîte Microsoft 365** (`lib/mail/releve*.ts`) :
le sixième usage d'une liaison (`reception`), et un second geste, que le
titulaire de la boîte fait ou ne fait pas. Le launcher relève sa boîte de
réception par l'API de Microsoft (`Mail.Read`, lecture seule), toutes les cinq
minutes (`/api/internal/releves-microsoft`), et enregistre chaque message chez
Frappe — là où vivent ceux des autres boîtes : la liste, le tri et les fiches
du CRM les voient sans rien savoir de leur origine. `mail_releves_microsoft` ne
porte que le curseur et la trace de la dernière passe, aucun message. Une fois
par heure, un rattrapage survole les trois derniers jours de la boîte pour
prendre ce qui y est entré sans être neuf (un message sorti du courrier
indésirable porte sa date d'origine, derrière le curseur). Rien n'est modifié
chez Microsoft. Fermée par défaut
(`MICROSOFT365_RECEPTION_ESPACES`, qui suppose l'envoi). Procédure :
[`ops/RECEPTION-MICROSOFT-365.md`](ops/RECEPTION-MICROSOFT-365.md).

Le même parcours sert à **importer ses contacts** (Google Contacts, Outlook)
dans les pistes du CRM — mais sans rien garder de l'accès : l'autorisation est
de lecture seule et demandée sans de quoi la renouveler, le carnet est lu une
fois et attend dans `contacts_imports` (lu par la seule personne, vingt-quatre
heures au plus) qu'elle coche ce qui entre dans le CRM. Aucun jeton n'est
stocké, `comptes_relies` n'est pas touché. Fermé par défaut
(`GOOGLE_CONTACTS_ESPACES`, `MICROSOFT365_CONTACTS_ESPACES`). Procédure :
[`ops/IMPORT-CONTACTS.md`](ops/IMPORT-CONTACTS.md).

**Le rangement des documents** (`lib/rangement`) : le quatrième usage d'une
liaison (`fichiers`). Un Dirigeant relie son Google Drive (`drive.file`), son
OneDrive (`Files.ReadWrite.AppFolder`) ou son Dropbox (application déclarée
« App folder », sans l'autorisation de lire un fichier) — trois façons de ne
voir qu'UN dossier, celui de NØDE OS — et le PDF de chaque devis et de chaque
facture de vente validés y est déposé, toutes les cinq minutes
(`/api/internal/rangements`). Un compte Dropbox ne sert qu'à cela
(`FournisseurDeCompte`, `lib/dropbox`) : il a sa propre application
(`DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`), sa propre adresse de retour
(`/api/auth/dropbox/callback`), et il est délié dès que le rangement le quitte. Un rangement par entreprise (`rangements`), et la
liste de ce qui a été déposé (`rangement_fichiers`) pour ne jamais déposer deux
fois ; rien n'est lu ni supprimé chez la personne. Fermé par défaut
(`GOOGLE_DRIVE_ESPACES`, `MICROSOFT365_FICHIERS_ESPACES`, `DROPBOX_ESPACES`).
Procédure :
[`ops/RANGEMENT-DOCUMENTS.md`](ops/RANGEMENT-DOCUMENTS.md).

**WhatsApp, pour prévenir l'équipe** (`lib/connecteurs/whatsapp`) : un genre de
canal de plus, mais qui ne se branche pas en collant une adresse. Le Dirigeant
crée une invitation ; la personne envoie, depuis SON téléphone, le code qu'elle
porte au numéro WhatsApp Business de NØDE OS (`/api/whatsapp/webhook`, signé
par Meta) — c'est son accord, et la preuve que le numéro est le sien. Les
notifications partent par un modèle de message déclaré chez Meta, sous un
plafond mensuel par entreprise (`WHATSAPP_PLAFOND_MENSUEL`) ; « STOP » coupe le
canal et efface le numéro. Aucun message ne part vers les CLIENTS d'une
entreprise. Fermé par défaut (`WHATSAPP_ESPACES`), et inexistant tant que les
cinq réglages de l'application Meta ne sont pas posés. Procédure :
[`ops/WHATSAPP.md`](ops/WHATSAPP.md).

**L'affichage des rendez-vous** (`lib/agenda/rendezvous*.ts`) : le cinquième
usage d'une liaison (`rendezvous`), et le seul qui LISE chez la personne de
façon répétée. Qui le demande voit, en haut de son accueil, ses rendez-vous
d'aujourd'hui et de demain, lus dans son agenda principal (Google :
`calendar.events.readonly` ; Microsoft : `Calendars.ReadBasic`, ou l'agenda déjà
relié) au moment où la page s'ouvre. Rien n'en est gardé : `rendezvous_lectures`
ne porte que la demande et la trace de la dernière lecture — une date, un
nombre, un mot. Aucune passe de fond, aucun assistant. Fermé par défaut
(`GOOGLE_RENDEZVOUS_ESPACES`, `MICROSOFT365_RENDEZVOUS_ESPACES`). Procédure :
[`ops/RENDEZ-VOUS.md`](ops/RENDEZ-VOUS.md).

**La lecture des dossiers par l'assistant** (`lib/dossiers/`) : le septième
usage d'une liaison (`dossiers`). Chacun relie son stockage EN LECTURE (Google :
`drive.readonly`, classée « restreinte » ; Microsoft : `Files.Read`), puis coche
les dossiers où son assistant peut chercher et lire. L'autorisation couvre tout
le stockage : c'est notre code qui s'en tient aux dossiers cochés
(`lib/dossiers/enclos.ts` — tout élément est resitué par ses parents avant
d'être montré ou lu, et l'identifiant fourni par le modèle n'est jamais cru).
Trois outils de lecture, déclarés aux seuls assistants de qui a ouvert des
dossiers (`lib/atelier/outils/dossiers.ts`). `dossiers_ouverts` ne porte que la
liste et une trace — une date, un compteur ; aucun fichier. Un PDF se lit par
tranches de six pages, les seules envoyées (et payées) au service de lecture.
Pas chez Dropbox. Fermé par défaut (`GOOGLE_DOSSIERS_ESPACES`,
`MICROSOFT365_DOSSIERS_ESPACES`). Procédure :
[`ops/LECTURE-DOSSIERS.md`](ops/LECTURE-DOSSIERS.md).

**La validation de l'application chez Google** : tant qu'elle n'est pas
acquise, relier un compte Google pour une fonction « sensible » (rendez-vous,
contacts) affiche « Google n'a pas validé cette application ». Elle repose sur
trois choses de ce dépôt, gardées par `tests/validation-google.test.mts` : la
balise de propriété de la page d'accueil (`verification.google`), la section
« Les données reçues de Google » de la politique de confidentialité, et la
liste des autorisations que le code demande — une de plus doit d'abord être
écrite dans la politique et déclarée dans la console. État et marche à suivre :
[`ops/VALIDATION-GOOGLE.md`](ops/VALIDATION-GOOGLE.md).

**Les visites guidées** : l'écran se floute, sauf ce qu'on montre. Le tour de
l'accueil, puis une visite par logiciel — proposées à CHAQUE
personne, chacune une fois, à la première ouverture de l'écran ; on peut la
passer, et la refaire par le bouton « Visite guidée ». Dans les quatre
logiciels de gestion c'est un vrai geste (première piste, premier client…) ;
dans les six autres on regarde, et aucune visite ne dépense un crédit ni
n'envoie un message. Une étape montre un élément par son attribut `data-visite`
(`config/visites.ts`) : un test refuse toute cible qu'aucun écran ne pose.
`visites_guidees` ne garde que ce que chacun a suivi ou passé — le nom d'une
visite ne change donc jamais. « C'est fait » n'est dit qu'une fois l'écran
changé, donc la fiche enregistrée. Réglage `VISITES_GUIDEES_ESPACES` (vide =
fermées). Une seconde visite, dans les quatre logiciels de gestion, montre
l'assistant et comment lui donner un fichier Excel : la bulle affiche trois
lignes d'un vrai classeur d'exemple (`config/exemples-visite.ts`,
`public/exemples/`) et propose de le télécharger — sans rien joindre ni
envoyer. Procédure et essais à faire sur de vrais écrans :
[`ops/VISITE-GUIDEE.md`](ops/VISITE-GUIDEE.md).

**Les listes se lisent en entier, par pages** : une liste de gestion (CRM,
Gestion, RH, Projets) est lue par tranches de 500 jusqu'à son bout, dans un
ordre total — le nom départage deux documents de même date —, puis affichée
par pages de cent (`lib/erp/pages.ts`). La recherche et le tri portent sur
toute la liste, pas sur la page. Au-delà de 5 000 documents la liste s'arrête
et l'écrit, avec le nombre total. Avant le 12/10/2026 elle s'arrêtait à cent
sans le dire, et la recherche ne cherchait que dans ces cent-là.

**La couleur des pistes, leur adresse et la carte du CRM** : quatre champs
ajoutés à `CRM Lead` (couleur, adresse, code postal, ville) — FACULTATIFS
partout, car un champ que le site n'a pas ferait échouer toute la liste : posés
à la création de l'espace et à la première ouverture du CRM
(`/api/crm/champs`), jamais demandés avant d'être sûrs. La carte (`/crm/carte`)
dessine le « Plan IGN » en tracés avec MapLibre GL (`carte-vectorielle.tsx`,
fond et chargeur de tuiles dans `lib/carte/fond.ts`, ronds dans
`lib/carte/ronds.ts`) et repasse à la première carte, en images
(`lib/carte/mercator.ts`), sur un poste qui ne sait pas la dessiner. Le fond
est chargé par le navigateur ; l'adresse d'une piste devient un point par le
géocodage de l'IGN, appelé par notre serveur, et seul le point est gardé —
sous une empreinte de l'adresse (`positions_adresses`, migration 074), jamais
sur la piste, dont la date de dernier échange ne doit pas bouger. Ce que la
carte ne montre pas se compte. Détail : [`ops/CARTE-CRM.md`](ops/CARTE-CRM.md).

**Les marchés publics du CRM** (`/crm/marches`, « Marchés publics » dans le
menu) : les appels d'offres ouverts au BOAMP — données ouvertes de la DILA,
lues sans clé par notre serveur (`lib/marches/boamp.ts`), gardées vingt minutes
en mémoire et jamais en base. Le tri vient du métier de l'entreprise : ses
descripteurs du BOAMP et sa région, déduits de son SIREN (registre public des
entreprises) et de son nom tant que le Dirigeant n'a rien réglé, puis ce qu'il
règle (`marches_profils`). Un marché se suit — une affaire est créée dans le
CRM —, s'écarte pour toute l'équipe (`marches_suivis` : l'identifiant de l'avis,
pas l'avis), ou se fait résumer par l'assistant (2 crédits ; l'agent public
nommé dans l'avis n'est pas envoyé au modèle). Fermé par défaut : réglage
`MARCHES_PUBLICS_ESPACES`. Détail : [`ops/MARCHES-PUBLICS.md`](ops/MARCHES-PUBLICS.md).

**La veille des marchés publics** (réglage à part, `MARCHES_VEILLE_ESPACES`) :
un marché sur huit est rectifié après sa parution, et la ligne de l'avis
d'origine n'est jamais corrigée. La liste et le dossier montrent donc la date
limite en vigueur (`lib/marches/suites.ts`), une pastille du menu compte les
marchés parus depuis la dernière visite de chacun (`marches_vus` : des numéros
d'avis, pas d'e-mail), et une tâche de fond, toutes les deux heures, recale
l'affaire d'un marché suivi quand l'acheteur change la date — son échéance, ses
relances pas encore faites, une note (`lib/marches/veille/`). Le texte d'un
rectificatif n'est ni gardé ni recopié. Détail : même notice, « La veille ».

**Le tableau de bord d'un marché** (réglage à part, `MARCHES_TABLEAU_ESPACES`) :
la page d'un marché dit sans rien déplier où en est la réponse (les étapes
cochées dans les relances de l'affaire), puis quatre chiffres — montant, durée,
concurrence, jugement — et un marché « voisin » déjà attribué par le même
acheteur, avec son prix. Le voisin est cherché parmi ses marchés du **même
métier** (les descripteurs du BOAMP), jamais par les mots seuls ; rien n'est
estimé, rien n'est gardé, rien ne part à un modèle (`lib/marches/tableau.ts`).
Détail : même notice, « Le tableau de bord d'un marché ».

**L'assistant des marchés** (même réglage que le tableau de bord) : chaque
marché de la liste est expliqué **d'avance** — un titre en mots de tous les
jours, une phrase, le métier concerné — et jugé « votre métier », « à
regarder » ou « pas votre métier », d'après la phrase par laquelle le Dirigeant
dit ce que fait son entreprise. Sans bouton ni crédit : une tâche de fond
toutes les quinze minutes, et la liste elle-même quand il lui manque quelque
chose (`lib/marches/assistant/`). Le modèle n'écrit que des mots ; montant,
durée, lots et critères sont lus par le code. C'est le premier endroit où ce
que l'assistant dit d'un avis est **gardé** (migration 079 : `marches_fiches`,
la même pour tous les espaces, `marches_pertinences` et `marches_metiers`, par
entreprise) — quatre mois après la date limite, sans aucun nom de personne : le
code refuse une réponse qui en porterait la trace, la base une seconde fois.
La dépense est la nôtre, bornée par jour pour tout le parc
(`MARCHES_FICHES_PAR_JOUR`, 300 par défaut ; 0 arrête l'assistant) ; rien n'est
redemandé sans fin. Détail : même notice, « L'assistant ».

**Les recharges de crédits vendues** : à chaque recharge payée, le montant lu
sur le paiement Stripe est écrit une fois dans `ventes_recharges`
(migration 073, `lib/billing/ventes-recharges.ts`) — jamais le prix du
catalogue. L'écran d'exploitation les additionne à part du revenu des
abonnements, qui reste théorique : une vente d'un jour n'est pas un abonnement.
Les achats d'avant sont repris par la migration, au prix du catalogue, et la
ligne le dit.

**Une recharge n'est livrée que payée, une fois, sur le client Stripe de
l'entreprise** : elle se règle par carte seulement ; le webhook lit
`payment_status` avant d'ajouter les crédits, et prend sa référence sur la
session de paiement — deux événements qui parlent du même paiement ne livrent
qu'une fois (`lib/billing/livraison-recharge.ts`) ; les achats livrés avant ce
correctif gardent la référence de leur événement. Le client Stripe créé au
premier paiement est gardé sur l'entreprise et réutilisé ensuite ; une recharge
ne remplace jamais celui qui porte l'abonnement. Une facture n'agit sur
l'abonnement que si elle en vient (`origineDeLaFacture`), et seul l'abonnement
que l'entreprise a aujourd'hui peut lui retirer son forfait ou ouvrir un délai
de grâce. Un événement appliqué est marqué traité : renvoyé depuis Stripe, il
ne refait rien. Ce qui reste « à reprendre », ce qu'un renvoi refait, et les
trois contrôles à faire chez Stripe avant de livrer :
[`ops/PAIEMENTS-STRIPE.md`](ops/PAIEMENTS-STRIPE.md).

**Une boîte d'envoi par famille de messages automatiques** : les
notifications (invitation, code de vérification, mot de passe oublié), la
facturation (abonnement, reçus, relances d'impayé) et la lettre d'information
peuvent partir chacune de sa boîte (`MAIL_FROM_NOTIFICATIONS`,
`MAIL_FROM_FACTURATION`, `MAIL_FROM_NOUVEAUTES`). Chaque boîte s'authentifie
pour elle-même — un serveur d'envoi n'expédie que depuis la boîte qui s'est
authentifiée — et la réponse d'un destinataire va à `MAIL_REPLY_TO`. Sans ces
réglages, tout part de `MAIL_FROM`, comme avant (`lib/mail/familles.ts`).
L'écran Communication de `/admin` dit d'où part chaque famille, éprouve chaque
boîte, et son essai part de chacune.

**Le paramétrage assisté lit un tableur par colonnes** : le modèle ne rend
qu'une association par feuille (ce qu'elle décrit, la ligne des titres, quelle
colonne porte quel champ), le code recopie les lignes
(`lib/onboarding/colonnes.ts`). Toutes les feuilles visibles sont lues, quelle
que soit leur taille ; une feuille masquée est nommée, jamais lue. Si le modèle
ne répond pas, les titres des colonnes suffisent. Le chemin d'origine — le
modèle lit ligne à ligne — reste celui des PDF, des fichiers SQL et d'un
tableur accompagné d'une demande écrite.

> ⚠️ **Dépendance de sauvegarde.** Le déchiffrement repose sur
> l'`encryption_key` du site Frappe (`site_config.json`). Restaurer une
> sauvegarde MariaDB **sans cette clé** rend tous les jetons et mots de passe
> définitivement illisibles. À couvrir explicitement dans la stratégie de
> sauvegarde.

---

## Exploitation et déploiement

Tout est dans **[ops/DEPLOIEMENT.md](ops/DEPLOIEMENT.md)** : préparation du VPS,
DNS et TLS, ordre de démarrage, mise à jour, retour arrière, exploitation
courante.

| Fichier | Rôle |
| :--- | :--- |
| `docker-compose.prod.yml` | Composition de production, **autonome** (pas un override : un `-f` oublié ne doit pas pouvoir faire démarrer la prod avec les valeurs de dev) |
| `ops/backup.sh` | Sauvegarde PostgreSQL, **chaque** site Frappe (base, `encryption_key`, pièces jointes), la plateforme d'agents et Sessions IA ; archive chiffrée pour le Mac de l'éditeur |
| `ops/verify-restore.sh` | Rejoue la sauvegarde dans des bases jetables, et la compare à la production |
| `ops/essai-sauvegarde.sh` | Sur le poste de développement : la commande de sauvegarde du serveur contre une base jetable migrée — à lancer avant de livrer une migration |
| `ops/firewall.sh` | ufw **et** règles `DOCKER-USER` — Docker contourne ufw |
| `ops/scheduler.sh` | Déclenche le worker de synchro, sonde la santé, alerte |

### Trois pièges vérifiés en conditions réelles

**`FORCE ROW LEVEL SECURITY` empêche `pg_dump`.** Le propriétaire des tables est
soumis aux policies, donc le `COPY` est refusé : *query would be affected by
row-level security policy*. Les sauvegardes passent par `nodeos_backup`
(BYPASSRLS, lecture seule). Ne pas revenir à `nodeos_owner`. Et `pg_dump`
n'écrit **rien** s'il ne peut pas tout lire : une séquence que ce rôle ne lisait
pas a vidé la sauvegarde du 07/10/2026 — l'outil de migration refuse désormais
ce cas (migration 064, `ops/essai-sauvegarde.sh`).

**`NODE_OS_DOMAIN` ne doit jamais valoir `localhost`.** Caddy le traite comme un
nom de site, active sa CA locale et redirige tout le HTTP en 308. En dev : `:80`.
En prod : le domaine réel.

**Docker contourne ufw.** Ses règles sont évaluées avant celles d'ufw : un port
publié dans un compose reste joignable depuis Internet malgré un « ufw deny ».
D'où les règles `DOCKER-USER` de `ops/firewall.sh` — à rendre persistantes avec
`iptables-persistent`, elles ne survivent pas au redémarrage.

---

## Ce qui reste à faire

- [ ] **Lien « gérer mon abonnement »** — pointe vers `/settings/billing`, qui
      n'existe pas encore.
- [ ] **Contenu du tableau de bord** — quatre compteurs seulement.
- [ ] **Mesure du temps gagné** — les cards « Pour vous » / « Pour votre
      équipe » de `/apps` sont un emplacement réservé volontairement inerte
      ([usage-placeholder.tsx](launcher/src/components/dashboard/usage-placeholder.tsx)).
      Il manque le service qui mesure le temps passé par app, une route
      d'agrégation individuelle et par équipe, le sélecteur de période et le
      graphique en aire.
- [ ] **Setup wizard ERPNext** — créer une `Company` pour que `/app` soit
      utilisable et que la tuile « Factures impayées » ait du sens.
- [ ] **Instance de production frappe_docker** — celle utilisée ici est un bench
      de développement. Basculer `FRAPPE_UPSTREAM` sur `frontend:8080` le moment
      venu.
- [ ] **Encapsulation native** — Tauri / Capacitor. Le launcher devra pointer
      vers une origine absolue, ce qui invalidera le partage de cookie par
      origine unique : la stratégie de session sera à revoir entièrement.
