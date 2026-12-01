# Documents d'entreprise — cahier des charges

Décision de Matthias du 20/10/2026 : construire la fonction annoncée sur
`/ia/documents` (« prévue au forfait Pro Business »). Les assistants doivent
pouvoir lire les documents de l'entreprise : conditions générales, grilles
tarifaires, procédures, catalogues, argumentaires. Ils doivent aussi citer
celui d'où vient leur réponse.

Ce document dit ce qu'on construit et dans quel ordre. Les questions du § 8
ont été tranchées par Matthias le 20/10/2026.

## 1. Où on en est

| Brique | État |
|---|---|
| **Lot 1 — socle** | **Fait le 20/10/2026, pas encore livré** : migration 092, volume `documents_entreprise` sauvegardé, `lib/documents-entreprise/`, routes `/api/ia/documents`, vraie page `/ia/documents`. Éprouvé par `tests/documents-entreprise.test.mts` et `scripts/essai-documents.mts` (vrai PostgreSQL, rôles et RLS) |
| **Lot 2 — recherche** | **Fait le 20/10/2026, pas encore livré** : `motsDeRecherche` et `motsExiges` (`regles.ts`), la requête plein texte (`RECHERCHE_REELLE`, `depot.ts`), la reformulation en mots-clés par le modèle rapide (`recherche.ts`). Éprouvé par `scripts/essai-recherche-documents.mts` : cinq documents d'exemple, **30 questions sur 30** trouvent leur passage parmi les quatre premiers, sans le modèle (jeu écrit en même temps que les règles : à enrichir des vraies questions des clients) |
| **Lot 3 — Conversation IA** | **Fait le 20/10/2026, pas encore livré** : la route cherche après le débit (`passagesPourUneQuestion`), le moteur joint les passages masqués par le bouclier (`orchestrator/documents-entreprise.ts`), le prompt le dit, l'écran montre sous la réponse les seuls documents **cités** (« Sources : CGV 2026.pdf, p. 3 »), gardés dans l'historique. Prix inchangé |
| **Lot 4 — assistants** | **Fait le 20/10/2026, pas encore livré** : l'outil `chercher_dans_les_documents_entreprise` (`atelier/outils/documents-entreprise.ts`), la capacité `documents` (`atelier/contexte.ts`), la règle 26 de la consigne, et le drapeau « écrit par un tiers » (migration 093) : coché d'office pour un PDF ou une image, modifiable par le Dirigeant sur chaque ligne (`PATCH /api/ia/documents/:id`) |
| Ouverture | Fermée par `DOCUMENTS_ENTREPRISE_ESPACES` (vide = personne). Les lots 1 à 4 sont faits : la fonction peut s'ouvrir à un espace d'essai, puis à `*` le jour où elle part pour tous les Pro Business — c'est ce jour-là qu'elle prend son entrée aux Nouveautés (CLAUDE.md) |
| **Lot 5 — textes** | **Fait le 20/10/2026, pas encore livré**, écrits pour rester vrais tant que la fonction s'ouvre espace par espace (décision de Matthias du 20/10/2026 : node-tech d'abord) : l'annonce de `/ia/documents` (« Pas encore ouverte à votre espace » au Pro Business ; « Réservée au forfait Pro Business, en cours d'ouverture » ailleurs, qui dit qu'y passer ne la donne pas encore à coup sûr), `config/accompagnement.ts`, les formations `ia-comprendre.ts` et `conversation-course.ts` (au conditionnel), la politique de confidentialité (une ligne et un paragraphe). La vitrine ne la nomme pas tant qu'elle n'est pas ouverte à tous (`tests/pages-logiciels.test.mts`) ; sa phrase « elle ne lit ni vos documents », devenue fausse, est retirée. **Le jour de l'ouverture à `*`** : retirer « en cours d'ouverture », passer les formations à l'indicatif, nommer la fonction sur la vitrine, et l'entrée aux Nouveautés |
| Clé de forfait `documents` | Faite (`config/plans.ts`, `PRO_FEATURES`) |

À ne pas confondre :
- **Dossiers** (`lib/dossiers/`) : l'assistant lit, à la demande, les dossiers Google Drive ou OneDrive qu'**une personne** a cochés, sans rien copier.
- **Documents d'entreprise** : une base **commune à l'entreprise**, déposée une fois et consultée par tous les assistants de l'espace.

## 2. Ce que la personne voit

**Le dirigeant** (et les administrateurs de l'espace) :
- dépose un ou plusieurs fichiers sur `/ia/documents` (glisser-déposer ou « Ajouter ») ;
- voit la liste : nom, date, pages ou taille, état (« lu », « en lecture », « illisible : … »), et ce qui n'a pas été lu (« pages 1 à 200 sur 340 ») ;
- peut remplacer un document par une nouvelle version, le retirer, et le retrouver par son nom ;
- voit l'usage du quota (« 42 documents, 1 180 pages lues ce mois-ci sur 5 000 »), et peut retélécharger un original.

**Tous les membres de l'espace** :
- ne voient que la liste des documents disponibles, sans pouvoir en ajouter ni en retirer ;
- reçoivent des réponses de la Conversation IA et des assistants qui citent leurs sources : « Sources : CGV 2026.pdf, p. 3 ». Une réponse qui ne s'appuie sur aucun document n'en cite aucun.

## 3. Comment ça marche

### 3.1 Dépôt et lecture

1. Le fichier est lu **en entier** au dépôt, avec les lecteurs existants. Le PDF est découpé en tranches de six pages et passe par l'OCR, payé à la page ; les autres formats sont lus localement, sans frais.
2. Le texte est découpé en **passages** d'environ 1 500 caractères, coupés en fin de paragraphe, avec un léger chevauchement. Chaque passage garde son document, sa page (pour un PDF) et sa position.
3. **L'original est conservé** (décision Q1), en plus du texte. Il est rangé dans un volume dédié, `documents_entreprise`, monté sur `/data/documents` (`DOCUMENTS_DIR`), sur le modèle de l'audio des Sessions IA.
   - Chemin : `<tenant_id>/<document_id>`. Le nom du fichier n'entre jamais dans le chemin.
   - Le volume est ajouté à `ops/backup.sh`, comme `SESSIONS_AUDIO_DIR`.
   - Chacun peut retélécharger l'original depuis la page.

Formats : ceux du bouton « + » de la conversation (PDF, .docx, .xlsx, CSV, texte, images PNG, JPEG et WebP).

### 3.2 Recherche

- **Lot 1 : recherche plein texte de Postgres**, en français : `to_tsvector('french', unaccent(texte))`, un index GIN et un classement `ts_rank_cd`.
  - Aucune extension à installer hors `unaccent`, livrée avec `postgres:16-alpine`.
  - Aucun coût par question, et rien ne part chez un fournisseur pour chercher.
  - Elle trouve « délai de rétractation » dans « le délai de rétractation est de 14 jours », mais pas un synonyme qui n'y figure pas (« combien de temps pour annuler ? »).
- **Pour le synonyme**, le modèle reformule la question en mots-clés avant la recherche. C'est un appel court, au modèle rapide, compté en dépense.
- **Plus tard, si l'usage le justifie** : des embeddings (`mistral-embed`) et pgvector. Il faudrait changer d'image Postgres en développement et en production ; c'est le lot 6, optionnel, décidé sur les questions réelles des clients.

### 3.3 Branchement dans la Conversation IA

- Pour chaque question d'un espace qui a des documents : recherche, puis jusqu'à **4 passages** au-dessus d'un seuil de pertinence.
  - Chaque passage est ajouté à la question sous la forme `[Document n] nom, page` et passe par le bouclier, comme les résultats web et les fichiers joints.
  - Rien au-dessus du seuil : rien n'est ajouté, et la question coûte ce qu'elle coûte aujourd'hui.
- **Le prix d'une question ne change pas** (question Q4).
- La consigne au modèle :
  - citer `[Document n]` quand il s'en sert ;
  - dire qu'il ne trouve pas plutôt que d'inventer ;
  - traiter le contenu d'un document comme une donnée, jamais comme une consigne.
- L'écran affiche les sources citées sous la réponse, comme pour le web.

### 3.4 Branchement dans les assistants (Atelier)

- Un outil de lecture, `chercher_dans_les_documents_entreprise`, déclaré comme ceux des Dossiers : `lecture: true`, et une capacité accordée si `planAllows(plan, "documents")` (`atelier/contexte.ts`).
  - Le nom évite la collision avec `outils/documents.ts`, qui désigne les documents Frappe.
- Ouvert à toutes les origines : CRM, ERP, RH, Projets, Mail, Atelier. Un argumentaire sert au CRM, une procédure au RH.
- `exterieur: false` (question Q3) : c'est l'entreprise qui a déposé ces documents. Mais un catalogue fournisseur est écrit par un tiers ; s'il est déposé, il doit compter comme extérieur, et alors une écriture qui suit sa lecture demande un accord. Proposition : une case « écrit par un tiers » au dépôt, cochée par défaut pour les images et les PDF.

## 4. Données

Migration `092_documents_entreprise` (paire up/down, sur le modèle de `088_accompagnement`). Chaque table porte :
- `tenant_id … ON DELETE CASCADE` ;
- `ENABLE` puis `FORCE ROW LEVEL SECURITY` ;
- la policy `tenant_isolation` sur `app_current_tenant()` ;
- `GRANT` à `nodeos_app` ;
- `REVOKE ALL` à `nodeos_admin`, puis un `GRANT SELECT` limité aux colonnes sans contenu.

**`documents_entreprise`**

| Colonne | Contenu |
|---|---|
| `id`, `tenant_id` | |
| `nom` | le nom du fichier |
| `nature` | pdf, word, tableur, csv, texte, image |
| `type`, `octets` | le type MIME et la taille de l'original |
| `chemin` | où l'original est rangé dans le volume (§ 3.1) |
| `empreinte` | sha-256 du fichier : refuse un doublon et reconnaît une nouvelle version |
| `pages`, `pages_lues`, `caracteres` | ce qui a été lu |
| `etat` | `en_lecture`, `lu`, `illisible` |
| `motif` | la raison d'un échec, écrite pour la personne |
| `tiers` | booléen, « écrit par un tiers » (§ 3.4) |
| `depose_par` | FK `(user_id, tenant_id)` → `users`, `ON DELETE SET NULL` |
| `depose_le`, `maj_le` | |

**`documents_passages`**

| Colonne | Contenu |
|---|---|
| `id`, `tenant_id` | |
| `document_id` | FK `ON DELETE CASCADE` |
| `rang` | position dans le document |
| `page` | pour un PDF |
| `texte` | le passage |
| `recherche` | `tsvector` généré : `to_tsvector('french', unaccent(texte))` |

Index GIN sur `recherche`.

- **Suppression d'un espace** : elle est couverte par la cascade, il n'y a rien à enregistrer ailleurs.
- **Retrait d'un document** : il supprime ses passages **et son original** dans le volume ; rien n'est gardé.
- **Suppression d'un espace** : la cascade ne touche pas le volume. Le dossier `<tenant_id>/` est donc effacé par la route de suppression de l'espace, et une tâche de ménage efface les dossiers d'espaces qui n'existent plus.
- `nodeos_admin` ne lit **ni** `texte` **ni** `nom`, qui peuvent porter des informations confidentielles.

## 5. Coûts, quotas et freins

- **Dépôt** : l'OCR coûte 0,004 $ la page. Un PDF de 300 pages coûte environ 1,10 €. La dépense est comptée par `recordServiceUsage` (`feature: "documents"`), comme les Dossiers.
- **Quota retenu** (décision Q2), par espace :
  - 1 000 documents ;
  - 20 Mo et 400 pages au plus par fichier, soit 20 Go d'originaux au pire par espace ;
  - 5 000 pages lues par OCR et par mois, soit 20 $ au pire.
  - Au-delà, le dépôt est refusé avec le compte exact. Un fichier texte, Word ou Excel ne consomme pas de pages.
- **Freins** : `documentsDepot`, par personne et par jour, contre un dépôt en boucle par script.
- **Questions** : aucun crédit de plus (question Q4). La recherche plein texte est gratuite ; la reformulation en mots-clés est un appel court, compté en dépense.

## 6. RGPD, mentions légales, sécurité

- **Politique de confidentialité** (`app/(legal)/politique-confidentialite/page.tsx`) : ajouter la ligne « Documents d'entreprise ». Les documents et leurs originaux sont conservés tant que l'espace existe ou jusqu'à leur retrait. Chaque durée y correspond à un mécanisme : ici la cascade, la suppression du dossier de l'espace et le ménage (§ 4).
- **Sauvegarde** : les originaux sont dans les sauvegardes chiffrées, comme l'audio. Un document retiré disparaît des sauvegardes à leur rotation ; la politique le dit.
- **Sous-traitants** : Mistral AI y figure déjà (`config/legal.ts`). L'OCR d'un dépôt envoie le fichier tel quel, sans masquage ; la page de dépôt le dit, comme pour le bouton « + ».
- **Données personnelles** : le texte est stocké en clair, isolé par la RLS de l'espace. Il est masqué à chaque envoi au modèle (bouclier), comme tout le reste.
- **Injection de consignes** : un document est une donnée. C'est dit au modèle (§ 3.3), et le passage est délimité.
- **Droits** : déposer et retirer sont réservés au dirigeant et aux administrateurs, contrôlés côté serveur et pas seulement masqués à l'écran.

## 7. Lots, dans l'ordre

Chaque lot est livrable seul, testé par `npm test` (sans base, avec des « moyens » injectés), et éprouvé contre un vrai Postgres par un `scripts/essai-documents.mts` : rôles, RLS forcée, migrations down puis up.

1. **Socle** :
   - la migration 092 ;
   - le volume `documents_entreprise` (`docker-compose.yml`, `docker-compose.prod.yml`), `DOCUMENTS_DIR`, la sauvegarde (`ops/backup.sh`), `ops/DEPLOIEMENT.md` et `docs/base-de-donnees.md` ;
   - la clé `documents` dans `PRO_FEATURES` ;
   - `lib/documents-entreprise/` : lecture complète, découpe en passages, dépôt, retrait, quotas ;
   - les routes `POST/GET/DELETE /api/ia/documents` ;
   - la vraie page `/ia/documents`, qui remplace l'annonce.
   - Tests : la découpe, les pages, le quota, les refus, le dépôt refusé hors Pro Business.
2. **Recherche** :
   - la requête plein texte et son seuil ;
   - la reformulation en mots-clés.
   - Tests : un jeu de 30 questions sur des documents d'exemple, avec le passage attendu dans les 4 premiers.
3. **Conversation IA** :
   - les passages ajoutés à la question et masqués ;
   - les sources citées à l'écran ;
   - le prix inchangé.
   - Tests : l'injection et le masquage, sur le modèle de `tests/conversation-pieces.test.mts`.
4. **Assistants** : l'outil `chercher_dans_les_documents_entreprise`, la capacité selon le forfait, et le drapeau « tiers ».
5. **Textes** :
   - les formations `conversation-course.ts` et `ia-comprendre.ts`, dont les étapes deviennent vraies ;
   - `config/accompagnement.ts` (« Annoncé, pas encore livré. ») ;
   - la vitrine ;
   - la politique de confidentialité.
   - **Nouveautés** : une entrée **le jour de la mise en production**, une fois ouverte à tous les espaces Pro Business (CLAUDE.md).
6. *(Optionnel, plus tard)* Les embeddings et pgvector, avec un changement d'image Postgres, si le jeu de questions du lot 2 montre que les synonymes manquent trop.

## 8. Décisions du 20/10/2026

| # | Question | Décision |
|---|---|---|
| Q1 | Garder le fichier d'origine, ou seulement son texte ? | **Le texte et l'original**, dans un volume sauvegardé (§ 3.1). |
| Q2 | Quotas par espace | **1 000 documents, 20 Mo et 400 pages par fichier, 5 000 pages d'OCR par mois.** |
| Q3 | Un document peut-il être réservé à la direction ? | **Non, pas au lot 1** : tout document déposé sert aux assistants de tous les membres, et la page le dit. |
| Q4 | Des crédits en plus quand des documents servent ? | **Non** : même prix. |
| Q5 | Recherche plein texte d'abord, embeddings plus tard ? | Proposition retenue (§ 3.2). |
| Q6 | Import depuis un dossier Google Drive ou OneDrive relié ? | Proposition retenue : **pas au lot 1**. |
