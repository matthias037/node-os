# Machine de test sous Windows 10

Faire tourner toute la pile NØDE OS sur un poste Windows du réseau local, pour
tester sans VPS et sans nom de domaine.

> **Ce document n'a pas été exécuté de bout en bout sur un poste Windows.** Il
> est construit sur ce qui a été vérifié dans le dépôt et sur les défauts déjà
> mesurés ailleurs. Les pièges cités sont réels ; l'enchaînement reste à
> confirmer sur votre machine.

---

## 1. Ce que cette machine fera MIEUX que le VPS

Ce n'est pas un repli au rabais. Sur un point précis, un poste local est
**supérieur** à la machine de recette actuelle.

Les API à contexte sécurisé — `navigator.mediaDevices`, `crypto.randomUUID`,
le presse-papiers — n'existent qu'en HTTPS **ou sur `localhost`**. Sur une
origine HTTP quelconque, elles ne sont pas dégradées : elles sont `undefined`.
C'est déjà mesuré dans `launcher/src/lib/navigateur.ts` :

```
http://192.168.1.15:8899
  isSecureContext            false
  navigator.mediaDevices     undefined
```

Conséquence directe : **sur le VPS actuel (sslip.io en HTTP), le module Sessions
IA ne peut pas enregistrer.** Sur `http://localhost`, il le peut.

⚠️  Cet avantage disparaît dès que vous accédez depuis un autre appareil par
l'IP du poste. Voir § 7.

---

## 2. Prérequis

| | |
|---|---|
| Windows 10 | version 2004 ou plus récente (WSL 2 requis) |
| Docker Desktop | avec le **backend WSL 2**, pas Hyper-V |
| RAM | **8 Go minimum**, 16 Go confortable — la pile occupe ~2,4 Go au repos, plus WSL 2 et Docker Desktop |
| Disque | **40 Go libres** — la machine de recette en occupe 21, plus les images |
| Clé API Mistral | la seule valeur que vous ne pouvez pas engendrer |

Aucune clé Stripe n'est nécessaire : le compose de développement ne les exige
pas. Les forfaits payants seront simplement refusés, ce qui est le comportement
voulu.

---

## 3. Où poser les dépôts — la décision qui compte

**Dans le système de fichiers de WSL, JAMAIS sur `C:`.**

Docker Desktop traduit les chemins Windows à travers une couche de compatibilité.
Deux conséquences pour ce projet :

- **Lenteur.** La pile monte le dépôt CRM entier sur `/workspace` ; sur un
  chemin `C:\…`, chaque lecture traverse la traduction. L'amorçage du bench,
  déjà long, devient pénible.
- **Droits.** Le point de montage n'a pas la même propriété selon la couche —
  c'est exactement le défaut qui avait bloqué le premier déploiement VPS
  (`docker/init.sh` s'en défend désormais, mais autant ne pas y revenir).

Ouvrez un terminal WSL (Ubuntu) et travaillez dans `~` :

```bash
cd ~ && mkdir -p nodeos && cd nodeos
```

⚠️  **`git clone` ne suffira PAS en l'état.** Au 30/08/2026, le dépôt `Node-OS`
compte **158 fichiers non commités** et `node-crm` en compte 17 : un clone
récupérerait une version antérieure à tout le travail récent — correctifs de
facturation, migrations 022 et 023, service `agent-crm`, ce document même.

Deux chemins, au choix :

**a) Committer d'abord, cloner ensuite** — la voie propre, et elle profite aussi
au VPS. Une fois poussé :

```bash
git clone https://github.com/matthias037/Node-OS.git node-os
git clone https://github.com/matthias037/node-crm.git crm
```

**b) Copier les dossiers directement** depuis le Mac, sans passer par git.
Depuis le Mac, WSL étant accessible en SSH ou via un partage :

```bash
rsync -az --exclude='.git/' --exclude='node_modules/' --exclude='.venv/' \
      --exclude='relaticle/' --exclude='frappe-ui/' --exclude='.env' \
      ~/"CRM brouillon -version NODE"/ <windows>:~/nodeos/crm/
```

Les exclusions comptent : sans elles, ce sont 909 Mo au lieu de 188. La copie
directe préserve les fins de ligne LF du Mac — le `.gitattributes` ne sert qu'au
checkout git, donc cette voie contourne le problème plutôt qu'elle ne s'y expose.

Il faut aussi le troisième dépôt, `NODE-ai-agent-platform`, dans
`~/nodeos/agents`.

Les chemins seront alors `/home/<vous>/nodeos/node-os` — c'est ce qu'il faudra
mettre dans `FRAPPE_WORKSPACE_DIR`.

---

## 4. Le piège des fins de ligne

Quatre fichiers de ce projet sont montés **tels quels** dans des conteneurs
Linux, puis exécutés :

| Fichier | Exécuté par |
|---|---|
| `crm/docker/init.sh` | `bash /workspace/docker/init.sh` |
| `ops/scheduler.sh` | le conteneur alpine |
| `ops/site-provisioner/server.py` | `python3` du bench |
| `postgres/init/00-create-owner.sh` | l'entrypoint de l'image postgres |

Si git les sort en CRLF — le défaut sous Windows — ils échouent avec un message
qui **ne désigne pas sa cause** :

```
bash: /workspace/docker/init.sh: /bin/bash^M: bad interpreter
```

Le `^M` est invisible dans la plupart des éditeurs. C'est plusieurs heures de
recherche pour un problème qui n'est pas dans le code.

**C'est réglé** : un `.gitattributes` force `eol=lf` sur ces fichiers dans les
deux dépôts. Mais il n'agit qu'au *checkout*. Si vous avez déjà cloné avant :

```bash
git rm --cached -r . && git reset --hard
```

Contrôle — la commande doit ne rien afficher :

```bash
file docker/init.sh ../node-os/ops/scheduler.sh | grep CRLF
```

---

## 5. Configuration

Depuis WSL, dans `~/nodeos/node-os` :

```bash
cp .env.example .env
```

Puis engendrez les secrets. **Ne les tapez pas au clavier** — ils resteraient
dans l'historique du shell :

```bash
gen() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-32; }
PG=$(gen); OWNER=$(gen); APP=$(gen); WORKER=$(gen)
ADMIN=$(gen); BACKUP=$(gen); MDB=$(gen 28)
TASK=$(gen); PROV=$(gen); ENC=$(gen)

cat >> .env <<EOF

# ── Machine de test Windows ─────────────────────────────────────────────────
POSTGRES_USER=nodeos_bootstrap
POSTGRES_PASSWORD=$PG
POSTGRES_DB=nodeos
OWNER_DB_PASSWORD=$OWNER
APP_DB_PASSWORD=$APP
WORKER_DB_PASSWORD=$WORKER
ADMIN_DB_PASSWORD=$ADMIN
BACKUP_DB_PASSWORD=$BACKUP
DATABASE_URL=postgresql://nodeos_app:$APP@node-os-postgres:5432/nodeos
DATABASE_URL_WORKER=postgresql://nodeos_worker:$WORKER@node-os-postgres:5432/nodeos
DATABASE_URL_ADMIN=postgresql://nodeos_admin:$ADMIN@node-os-postgres:5432/nodeos

MARIADB_ROOT_PASSWORD=$MDB
INTERNAL_TASK_TOKEN=$TASK
SITE_PROVISIONER_TOKEN=$PROV
LAUNCHER_ENCRYPTION_KEY=$ENC

FRAPPE_INTERNAL_URL=http://crm-frappe-1:8000
FRAPPE_NETWORK=crm_default
FRAPPE_UPSTREAM=frappe:8000
FRAPPE_SOCKETIO_UPSTREAM=frappe:9000
FRAPPE_BENCH_VOLUME=crm_frappe-bench-data
FRAPPE_WORKSPACE_DIR=/home/$USER/nodeos/crm
FRAPPE_DEFAULT_SITE=crm.localhost

# ⚠️  localhost, PAS l'IP du poste — c'est ce qui donne le contexte sécurisé.
TENANT_DOMAIN=localhost
NODE_OS_DOMAIN=:80
NODE_OS_PUBLIC_URL=http://localhost

AGENT_PLATFORM_DIR=/home/$USER/nodeos/agents
SITE_COMMAND_TIMEOUT_S=1800
EOF
```

Il reste **une** valeur à renseigner à la main : `MISTRAL_API_KEY`.

Et côté dépôt CRM, `~/nodeos/crm/docker/.env` :

```bash
cat > ~/nodeos/crm/docker/.env <<EOF
MYSQL_ROOT_PASSWORD=$MDB
FRAPPE_ADMIN_PASSWORD=$(gen 24)
FRAPPE_DEV_MODE=0
FRAPPE_WEB_WORKERS=2
MARIADB_BUFFER_POOL=512M
MARIADB_TABLE_CACHE=4000
MARIADB_DEF_CACHE=3000
MARIADB_OPEN_FILES=8000
EOF
```

⚠️  `MYSQL_ROOT_PASSWORD` ici et `MARIADB_ROOT_PASSWORD` là-bas doivent être
**identiques** : c'est avec ce mot de passe que le provisionneur crée la base de
chaque site client.

⚠️  Le buffer pool InnoDB est **alloué au démarrage**. Sur une machine de 8 Go
partagée avec Windows, 512 Mo est un maximum raisonnable — 2 Go feraient refuser
MariaDB de démarrer, et toute la pile tomberait avec lui.

---

## 6. Démarrage — l'ordre est contraignant

```bash
# 1 · la pile Frappe D'ABORD (elle crée le réseau et le volume partagés)
cd ~/nodeos/crm
docker compose -f docker/docker-compose.yml up -d
```

Le premier démarrage est **long** : `bench init` clone Frappe, crée un
environnement Python et compile des ressources. Comptez 15 à 40 minutes selon la
machine. Suivez-le :

```bash
docker logs -f crm-frappe-1
```

Attendez la ligne `Site crm.localhost` puis le démarrage de gunicorn.

```bash
# 2 · PostgreSQL SEUL, et vérifier que les rôles sont créés
cd ~/nodeos/node-os
docker compose up -d postgres
docker compose logs postgres | grep '\[init\]'
```

Vous devez voir trois lignes `créé`. **Si l'une manque, arrêtez-vous** : le
script d'initialisation ne tourne qu'une fois, et un volume à moitié monté ne se
rattrape qu'en le détruisant.

```bash
# 3 · les migrations, AVANT le launcher
docker compose --profile tools run --rm migrate up

# 4 · les contrôles — avant d'accepter le moindre client
docker compose --profile tools run --rm rls-check
docker compose --profile tools run --rm phase1-check
docker compose --profile tools run --rm privacy-check

# 5 · le reste, avec le proxy
docker compose --profile with-proxy up -d --build
```

---

## 7. Accès

**Depuis le poste lui-même** — c'est le mode recommandé :

| Adresse | Ce que c'est |
|---|---|
| `http://localhost` | L'accueil, l'inscription |
| `http://<entreprise>.localhost` | L'espace d'un client après provisionnement |

Chrome, Edge et Firefox résolvent seuls tout `*.localhost` vers la boucle locale
**et** le traitent comme contexte sécurisé. Rien à configurer.

⚠️  **Safari ne le fait pas** : il faut alors une entrée dans le fichier hosts
pour chaque entreprise créée.

**Depuis un autre appareil du réseau** — possible, mais vous perdez l'avantage :

`http://192.168.x.x` n'est pas un contexte sécurisé. Sessions IA ne pourra pas
enregistrer, et le presse-papiers sera indisponible. Il faudrait en plus autoriser
le port 80 dans le pare-feu Windows et passer `TENANT_DOMAIN` à
`<ip-à-tirets>.sslip.io`.

**Recommandation : restez en `localhost`.** Vous testerez davantage de
fonctionnalités qu'avec le VPS actuel.

---

## 8. Pièges propres à Windows

**Docker Desktop doit tourner avant toute commande.** Un `docker compose` lancé
alors qu'il démarre encore échoue sur un message de socket peu clair.

**La mémoire de WSL 2 se règle**, et le défaut prend jusqu'à la moitié de la RAM
sans jamais la rendre. Sur une machine de 8 Go, créez `C:\Users\<vous>\.wslconfig` :

```
[wsl2]
memory=6GB
swap=4GB
```

Puis `wsl --shutdown` et relancez Docker Desktop.

**La veille de Windows arrête les conteneurs.** Une machine de test qui doit
rester joignable ne doit pas se mettre en veille — c'est un réglage
d'alimentation, pas un problème Docker.

**Le pare-feu Windows demandera l'autorisation** au premier démarrage de Caddy.
En mode `localhost` seul, vous pouvez refuser l'accès au réseau public.

**Ne montez jamais le socket Docker dans un conteneur.** Cette règle vaut ici
comme sur le VPS : c'est confier la machine entière.

---

## 9. Ce que cette machine ne testera pas

- **Le paiement.** Sans clés Stripe, tout forfait payant est refusé — c'est le
  comportement voulu, pas une panne.
- **La connexion Google.** L'URI de retour doit être déclarée dans la console
  Google ; `http://localhost/api/auth/google/callback` est acceptée par Google
  pour le développement, mais il faut l'y ajouter.
- **Le TLS et le renouvellement de certificat.** Ils ne se testent qu'avec un
  vrai nom de domaine.
- **Le comportement sous charge.** Un poste de travail n'est pas un serveur.
