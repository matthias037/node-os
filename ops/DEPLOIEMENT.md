# Runbook de déploiement NØDE OS — VPS

> Procédure opérationnelle. Chaque étape est vérifiable, et l'ordre compte :
> plusieurs inversions provoquent une panne difficile à diagnostiquer.

---

## 0. Avant de commencer — les points bloquants

Le rapport d'audit (`~/Desktop/audit_pre_production_vps_node_os.md`) reste la
référence sur l'état réel du produit. Trois points de la phase 0 ne sont **pas**
refermés à ce jour et doivent l'être avant toute mise en service :

- [ ] **Secrets compromis rotationnés** — le secret client Google OAuth et la clé
      API Mistral ont circulé en clair dans `docker-compose.yml`. Les considérer
      comme publics jusqu'à rotation.
- [ ] **`MYSQL_ROOT_PASSWORD` du compose CRM** — vaut `123`. Le port MariaDB n'est
      pas publié, l'exposition est donc interne, mais c'est à reprendre.
- [ ] **Clés Stripe réelles** — le webhook n'a été validé qu'avec un secret local
      calculé à la main. `STRIPE_PRICE_STARTER` et `STRIPE_PRICE_PRO_BUSINESS`
      doivent aussi être renseignés, sinon aucun forfait payant n'est attribuable.

---

## 1. Préparation du VPS

```bash
# Docker + compose
curl -fsSL https://get.docker.com | sh

# SSH sur un port non standard — modifier sshd_config PUIS redémarrer sshd,
# et vérifier la nouvelle connexion AVANT de fermer la session en cours.
sudo sed -i 's/^#\?Port .*/Port 2222/' /etc/ssh/sshd_config
sudo systemctl restart sshd
```

⚠️ **Ouvrir une seconde session SSH sur le nouveau port avant de fermer la
première.** Une erreur de configuration sans session de secours impose de passer
par la console de l'hébergeur.

```bash
# Pare-feu : simulation d'abord, application ensuite
./ops/firewall.sh
sudo SSH_PORT=2222 ./ops/firewall.sh --apply
```

Vérification **depuis une machine extérieure**, jamais depuis le VPS :

```bash
nmap -Pn -p 22,2222,80,443,3306,5432,6379,8000,8009,8080 <ip-du-vps>
```

Attendu : seuls `2222`, `80` et `443` en `open`.

---

---

## 1 bis. Dimensionnement — ce qu'un petit VPS peut réellement porter

Consommation **mesurée à vide**, deux sites de test provisionnés :

| Service | Mémoire |
|---|---|
| MariaDB (pile Frappe) | 1,23 Go |
| Frappe / gunicorn ×5 | 810 Mo |
| Redis | 57 Mo |
| Agent CRM (Python) | 97 Mo |
| NØDE OS (launcher + PostgreSQL + Caddy + ordonnanceur) | ~145 Mo |
| **Total** | **≈ 2,35 Go** |

⚠️  **Le compose de production ne couvre PAS la pile Frappe.** Les 1,4 Go de
limites qu'il déclare ne concernent que NØDE OS. Frappe, MariaDB et Redis sont
une stack séparée, et c'est elle qui pèse le plus.

### Sur un KVM1 (1 vCPU, 4 Go)

Tient **pour un essai fonctionnel**, pas pour de la charge. Trois précautions,
dans cet ordre d'importance :

**1. Le provisionnement d'un site va dépasser le délai par défaut.**
`bench new-site` puis `install-app erpnext hrms crm nodeos_sso` construisent le
schéma et compilent les ressources. Sur 1 vCPU, cela dépasse largement les
600 s par défaut — et un dépassement ne réessaie pas : il tue la commande au
milieu et laisse un site à moitié créé.

```bash
# Dans .env, AVANT le premier client
SITE_COMMAND_TIMEOUT_S=1800
```

**2. Ne pas construire les images sur le VPS.** Le build du launcher
(Next.js/Turbopack) demande plus de mémoire que ce qui restera une fois MariaDB
et Frappe démarrés. Construire ailleurs et pousser vers un registre, ou à
défaut arrêter la pile Frappe le temps du build :

```bash
docker compose -f docker/docker-compose.yml stop   # pile Frappe
docker compose build launcher
docker compose -f docker/docker-compose.yml start
```

**3. Réduire les workers Frappe.** Cinq workers gunicorn sur 1 vCPU se
disputent le processeur sans rien gagner :

```bash
FRAPPE_WEB_WORKERS=2
```

### Disque

Le bench Frappe pèse 2,2 Go, les images ~10 Go sans cache de build. Les 50 Go
d'un KVM1 suffisent — à condition de purger le cache de build après chaque
construction :

```bash
docker builder prune -af
```

---

## 2. DNS et TLS

Le certificat ne peut pas être émis avant que le DNS ne résolve.

1. Enregistrement `A` (et `AAAA` si IPv6) du domaine vers l'IP du VPS.
2. Attendre la propagation : `dig +short nodeos.mondomaine.fr`.
3. Renseigner `NODE_OS_DOMAIN=nodeos.mondomaine.fr` dans `.env`.

⚠️ **Ne jamais laisser `localhost` ni `:80` en production.** Caddy n'émettrait
aucun certificat, et les cookies marqués `Secure` seraient refusés par les
navigateurs — plus personne ne pourrait se connecter.

### Un sous-domaine par entreprise

Chaque client a son propre site Frappe, donc sa propre adresse, dérivée du nom
de son entreprise :

| Entreprise                   | Adresse                                |
| ---------------------------- | -------------------------------------- |
| Fontaine Industries          | `fontaine-industries.mondomaine.fr`    |
| Établissements Léon & Fils   | `etablissements-leon-fils.mondomaine.fr` |

Il faut donc un **enregistrement DNS générique** :

```
*.mondomaine.fr.   A   <IP du VPS>
```

et, côté TLS, un **certificat générique** — Let's Encrypt ne délivre un
`*.mondomaine.fr` que par le challenge DNS-01, pas HTTP-01. Concrètement : le
module DNS de Caddy correspondant au registrar, avec un jeton d'API. Sans cela,
chaque nouveau client déclencherait une émission de certificat à la volée et
tomberait sur les quotas de Let's Encrypt.

`TENANT_DOMAIN=mondomaine.fr` doit valoir le domaine racine : c'est lui qui sert
à dériver les noms de site et à reconnaître un hôte de tenant.

---

## 2 bis. Multi-site Frappe — LE réglage qui décide de tout

Frappe résout le site visé par requête, dans cet ordre (`frappe/app.py`) :

```
_site   ||   en-tête X-Frappe-Site-Name   ||   nom d'hôte de l'en-tête Host
```

`_site` est renseigné par `bench serve` **dès que `default_site` figure dans
`sites/common_site_config.json`** (cf. `frappe/utils/bench_helper.py::get_sites`).
Et `_site` étant le premier terme, il court-circuite les deux autres.

**Conséquence, mesurée sur l'instance de développement :** tant que ce réglage
est là, toutes les requêtes atterrissent sur le site par défaut, quel que soit le
sous-domaine demandé. La clé d'API globale répondait `200 OK` pour n'importe quel
nom de site — autrement dit, aucun cloisonnement.

`dns_multitenant: true` n'y change rien : il agit sur la génération de la
configuration nginx, pas sur ce chemin.

### La manœuvre

```bash
# 1. Retirer l'épinglage.
bench config set-common-config -c default_site '""'

# 2. Redémarrer le processus web (il lit _site au démarrage, une seule fois).
docker compose restart frappe     # ou : supervisorctl restart frappe-web

# 3. Vérifier — chaque clé ne doit valoir que sur SON site.
curl -s -o /dev/null -w '%{http_code}\n' \
  -H "X-Frappe-Site-Name: <site-du-client-A>" \
  -H "Authorization: token <clé-du-client-A>" \
  http://<frappe>:8000/api/method/frappe.auth.get_logged_user     # attendu 200

curl -s -o /dev/null -w '%{http_code}\n' \
  -H "X-Frappe-Site-Name: <site-du-client-B>" \
  -H "Authorization: token <clé-du-client-A>" \
  http://<frappe>:8000/api/method/frappe.auth.get_logged_user     # attendu 401

curl -s -o /dev/null -w '%{http_code}\n' \
  -H "X-Frappe-Site-Name: site-inexistant.mondomaine.fr" \
  http://<frappe>:8000/api/method/ping                            # attendu 404
```

Un `200` sur le deuxième appel signifie que l'épinglage est toujours actif.

### Ce qu'il faut renseigner en même temps

`FRAPPE_DEFAULT_SITE` devient **obligatoire**. Une fois `default_site` retiré, un
appel qui ne désigne aucun tenant — la sonde `/api/health`, la connexion d'un
client d'avant le multi-site — viserait l'hôte du conteneur, qui n'est pas un
site, et recevrait un `404`. Cette variable dit où vont ces requêtes-là.

⚠️ Les clients créés **avant** le passage au multi-site n'ont pas de site dédié.
Ils restent servis par `FRAPPE_DEFAULT_SITE`, avec la clé globale du `.env`, et
ne bénéficient donc PAS du cloisonnement par base. Les migrer suppose un
`bench backup` de leurs données puis une restauration sur un site neuf.

---

## 3. Configuration

```bash
cp .env.example .env
```

Renseigner **toutes** les variables marquées `(obligatoire)`. Le compose de
production refuse de démarrer s'il en manque une — c'est délibéré : un démarrage
refusé vaut mieux qu'un service qui tourne sans clé.

Générer les secrets :

```bash
openssl rand -base64 32 | head -c 32   # SESSIONS_STORAGE_KEY (exactement 32 octets)
openssl rand -base64 24 | tr -d '/+='  # mots de passe de base, jeton de tâche
```

Cohérence à vérifier à la main : les mots de passe dans `DATABASE_URL`,
`DATABASE_URL_WORKER`, `APP_DB_PASSWORD` et `WORKER_DB_PASSWORD` doivent
correspondre. Une divergence ne se voit qu'au démarrage du launcher.

---

---

## 3 bis. Ce que le déploiement doit prévoir en plus (07/08/2026)

Trois briques récentes ne sont pas couvertes plus haut. Les oublier ne casse
rien au démarrage — elles échouent plus tard, au premier client.

### Le module Frappe `nodeos_sso`

Sans lui, **la connexion par compte Google ne fonctionne pas** : Frappe n'offre
aucun moyen d'ouvrir une session sans mot de passe, et c'est ce module qui
comble le manque.

```bash
docker cp ops/frappe-apps/nodeos_sso crm-frappe-1:/home/frappe/frappe-bench/apps/nodeos_sso
docker exec -u root crm-frappe-1 chown -R frappe:frappe /home/frappe/frappe-bench/apps/nodeos_sso
docker exec crm-frappe-1 bash -lc "cd /home/frappe/frappe-bench && env/bin/pip install -e apps/nodeos_sso"
docker exec crm-frappe-1 bash -lc "printf 'frappe\nhrms\ncrm\nerpnext\nnodeos_sso\n' > /home/frappe/frappe-bench/sites/apps.txt"
docker restart crm-frappe-1
```

⚠️  Réécrire `apps.txt` EN ENTIER : le fichier n'a pas de retour à la ligne
final, et un `>>` collerait le nom au précédent (« erpnextnodeos_sso »).

⚠️  **Le redémarrage du conteneur est obligatoire.** Un `pkill -HUP` sur
gunicorn ne suffit pas : les workers gardent leur chemin d'import et répondent
`ModuleNotFoundError` sur **toutes** les requêtes — Frappe devient indisponible,
pas seulement le SSO.

Les sites créés ensuite l'installent seuls (`SITE_APPS` l'inclut).

### Le volume audio des Sessions IA

Les enregistrements vivent sur disque, hors PostgreSQL. Le point de montage est
créé par le Dockerfile avec les bons droits — mais si le volume nommé existe
déjà et appartient à `root`, le launcher (uid 1001) ne peut pas y écrire et tout
envoi échoue en `EACCES` :

```bash
docker exec node-os-launcher ls -ld /data/sessions   # attendu : nextjs nodejs
```

### Variables à renseigner

| Variable | Rôle | Défaut |
|---|---|---|
| `SITE_COMMAND_TIMEOUT_S` | Délai des commandes `bench`. **1800 sur 1 vCPU.** | 600 |
| `ONBOARDING_DEMO_MAX_JOUR` | Plafond quotidien de la démonstration publique | 500 |
| `SESSIONS_AUDIO_DIR` | Point de montage audio | `/data/sessions` |
| `DOCUMENTS_DIR` | Point de montage des originaux des Documents d'entreprise (volume `documents_entreprise`, sauvegardé) | `/data/documents` |
| `DOCUMENTS_ENTREPRISE_ESPACES` | À qui les Documents d'entreprise sont ouverts (il faut aussi le forfait Pro Business). Vide = personne, `*` = tous. Les assistants y sont branchés (lots 1 à 4) : ouvrir d'abord à un espace d'essai, puis `*` (`docs/documents-entreprise.md`) | vide |

⚠️  `ONBOARDING_DEMO_MAX_JOUR` borne une route **appelable sans compte**, dont
chaque appel est facturé par Mistral à NØDE OS. C'est le seul plafond qu'un
attaquant ne contourne ni en changeant d'IP ni en jetant son cookie.

### Console Google — une seule adresse de retour

```
https://<NODE_OS_DOMAIN>/api/auth/google/callback
```

Une seule, définitivement : le retour se fait toujours sur le domaine principal,
qui redirige ensuite vers le sous-domaine du client. Google refuse les jokers.

> **Procédure détaillée : [`ops/CONNEXION-GOOGLE.md`](CONNEXION-GOOGLE.md)** —
> création de l'application dans la console, rotation d'un secret, pose des clés,
> installation de `nodeos_sso` sur les sites existants, et les six pannes
> courantes avec leur cause.

### Console Microsoft Entra — une seule adresse de retour

```
https://<NODE_OS_DOMAIN>/api/auth/microsoft/callback
```

Une seule également : le retour se fait toujours sur le domaine principal. Pas
de connecteurs Microsoft, donc pas de seconde adresse.

⚠️ **Le secret client Entra EXPIRE — 24 mois au plus.** Le jour venu, la
connexion Microsoft s'arrête d'un coup, sans autre signal qu'un échec à
l'échange. La date se note dans l'agenda le jour où le secret est créé ; c'est
la seule prévention.

> **Procédure détaillée : [`ops/CONNEXION-MICROSOFT.md`](CONNEXION-MICROSOFT.md)** —
> inscription de l'application, pourquoi `organizations` et jamais `common`,
> pose et rotation des clés, et le contrôle en une commande qui dit si elles
> sont lues.

### Migrations

```bash
docker compose --profile tools run --rm migrate status | tail -5
# Attendu : 019, 020, 021 « appliquée »
```

⚠️  Les migrations sont **figées dans l'image du launcher** au build. Une
migration ajoutée après le dernier `docker compose build launcher` n'existe pas
pour le conteneur `migrate`.

---

## 3 ter. Treize défauts trouvés au premier déploiement réel (07/08/2026)

Recette sur un KVM1 Hostinger. Aucun de ces six ne se voyait en développement,
et quatre échouaient **sans message désignant leur cause**.

### 1. `TENANT_DOMAIN` absent du compose de production — le plus grave

`docker-compose.prod.yml` se déclare « complet et indépendant ». Il ne passait
pas `TENANT_DOMAIN` au launcher.

Conséquence : `tenantDomain()` retombe sur `localhost`, tout site créé s'appelle
`<entreprise>.localhost`, et `siteFromHost()` renvoie `null` pour une requête
arrivant sur `<entreprise>.mondomaine.fr`. **Plus aucun tenant n'est résolu**, et
le service démarre sans rien signaler.

Sept autres variables manquaient au même endroit, dont `SITE_PROVISIONER_URL` et
`SITE_PROVISIONER_TOKEN` : sans elles l'inscription aboutit mais **aucun espace
client n'est jamais créé**. Le service `site-provisioner` lui-même était absent
du fichier. Corrigé ; `TENANT_DOMAIN` et les deux jetons sont désormais en `:?`.

### 2. Secrets en dur dans `docker/init.sh`

`--mariadb-root-password 123` et `--admin-password admin` y étaient écrits. Toute
rotation du mot de passe root cassait donc la création du bench, et « admin »
restait le mot de passe de l'Administrator sur un serveur exposé. Les deux
viennent maintenant de `docker/.env` (modèle : `docker/.env.example`).

Au passage, `developer_mode` et `server_script_enabled` étaient posés
inconditionnellement. Le second autorise l'exécution de code arbitraire par tout
System Manager — et le Dirigeant de chaque client a ce rôle. Ils sont désormais
conditionnés à `FRAPPE_DEV_MODE=1`.

### 3. `bench init` refuse le point de montage du volume

Symptôme : `FileNotFoundError: './sites/common_site_config.json'`, trois
commandes APRÈS la vraie cause.

Le volume nommé `frappe-bench-data` fait exister `/home/frappe/frappe-bench`
avant le démarrage. `bench init` s'arrête alors sur « Bench instance already
exists » — d'où `--ignore-exist`.

Et sous Docker **Engine** (Linux, donc le serveur) ce point de montage appartient
à `root:root`, alors que le conteneur tourne en `frappe`. Docker **Desktop**
(macOS) le chowne tout seul : c'est pourquoi le script marchait en développement
et échouait au premier déploiement. `init.sh` s'approprie le dossier par `sudo`
avant d'initialiser.

### 4. `frappe/bench:latest` a dérivé sous nos pieds

La même étiquette, tirée à cinq semaines d'écart :

| | juillet | août |
|---|---|---|
| `python3` par défaut | 3.11 | **3.14** — Frappe v15 ne le supporte pas |
| point de montage | chowné (Desktop) | root (Engine) |

`init.sh` choisit maintenant explicitement `/usr/bin/python3.11` quand il existe.
Le jour où la reproductibilité comptera, épingler un digest.

### 5. MariaDB dimensionnée pour une machine de 8 Go

`--innodb-buffer-pool-size=2G` est **alloué au démarrage** : sur un VPS de 4 Go
partagé avec Frappe, PostgreSQL, Caddy et le launcher, MariaDB refuse de démarrer
et toute la pile tombe avec lui. `--table-open-cache=64000` réserve en plus de la
mémoire pour 40 clients qu'une machine de recette n'a pas.

Les quatre réglages sont paramétrables. Sur 4 Go :

```
MARIADB_BUFFER_POOL=512M
MARIADB_TABLE_CACHE=4000
MARIADB_DEF_CACHE=3000
MARIADB_OPEN_FILES=8000
```

### 6. Pas de swap sur le VPS livré

Zéro octet de swap sur 4 Go, avec un `bench get-app hrms` qui a déjà été tué par
l'ordonnanceur mémoire (code 137). 4 Go de fichier d'échange créés, persistés
dans `/etc/fstab`, `vm.swappiness=10`.

### 7. `bench get-app` sur un chemin local casse sans `.git`

`init.sh` faisait `bench get-app crm /workspace --skip-assets`, puis **jetait le
résultat** pour le remplacer par un lien symbolique. Les seuls effets utiles
étaient donc l'installation dans le venv et la ligne d'`apps.txt`.

Or, si `/workspace` n'est pas un dépôt git — ce qui est le cas d'un déploiement
par rsync — bench prend sa branche « --no-git », qui ne renseigne jamais
`App.org`, puis `get_app()` lit `app.url` sans condition :
`AttributeError: 'App' object has no attribute 'org'`. Le poste de développement
passe, parce qu'il est un dépôt git.

Les deux effets sont désormais faits directement. Rien à jeter, rien à deviner.

### 8. `init.sh` n'était pas reprenable

Le garde-fou était tout-ou-rien : « `apps/frappe` existe → `bench start` ». Mais
`bench init` dure plusieurs minutes et les étapes suivantes peuvent échouer après
lui. Le conteneur redémarrait alors, trouvait `apps/frappe`, sautait **tout** et
lançait `bench start` sur un bench sans site — en boucle, sans jamais réafficher
l'erreur d'origine.

Le test porte maintenant sur le SITE, et chaque étape vérifie son propre travail.

### 9. Le passage à gunicorn n'existait que dans le volume de développement

`bench serve` est le serveur de développement de Werkzeug ; il l'annonce à chaque
démarrage. La bascule vers gunicorn avait été faite **à la main dans le volume**
du poste de développement : elle ne se redéployait nulle part. Le premier serveur
monté depuis le dépôt repartait donc en serveur de développement, débogueur
compris, sans que rien ne le signale. Elle est désormais dans `init.sh`, et
appliquée aussi au redémarrage d'un bench existant.

### 10. Deux mots de passe absents du compose de production → volume mort-né

`BACKUP_DB_PASSWORD` et `ADMIN_DB_PASSWORD` n'étaient pas passés au service
`postgres`. `postgres/init/00-create-owner.sh` sort alors en erreur **avant de
créer le moindre rôle**.

Le piège est dans la suite : PostgreSQL a déjà écrit `PG_VERSION`, le conteneur
meurt, `restart: unless-stopped` le relance, il voit un volume « initialisé » et
démarre normalement. Mesuré : `RestartCount=1`, conteneur en parfaite santé,
`pg_isready` d'accord — et le seul rôle `nodeos_bootstrap`. Rien ne le signale
avant que les migrations n'échouent sur un rôle absent, et le rattrapage impose
de **détruire le volume**.

Les quatre mots de passe sont maintenant en `${VAR:?}` sur le service postgres :
le seul moment sûr pour refuser, c'est avant que le conteneur ne démarre.

### 11. `phase1-check` échouait sur quatre tables

`sso_tickets` n'avait pas d'index sur `tenant_id`, alors que sa clé étrangère est
en `ON DELETE CASCADE` : chaque suppression de tenant imposait un parcours
séquentiel, verrou tenu. Corrigé par la migration 022.

Et l'allowlist fermée des tables sans RLS n'avait pas été tenue à jour :
`site_lookup`, `past_due_lookup`, `sso_tickets` et `onboarding_brouillons` la
traversaient. Les quatre sont de véritables index d'amorçage — lus quand le
tenant est ce qu'on CHERCHE, donc quand il ne peut pas être le contexte. Elles y
figurent désormais, chacune avec sa justification.

### 12. Les règles de pare-feu ne survivaient pas au redémarrage

`ufw` se recharge seul, pas les règles `DOCKER-USER`. Après un reboot,
`ufw status` affiche « active » alors que **tout port publié par un conteneur est
de nouveau joignable** — Docker court-circuitant la chaîne INPUT. C'était un
avertissement à suivre à la main ; `ops/firewall.sh` s'en charge maintenant
(`iptables-persistent` installé sans dialogue, puis `netfilter-persistent save`).

### 13. La pile Frappe ne redémarrait pas après un reboot

`docker/docker-compose.yml` n'avait **aucune** politique de redémarrage.
Vérifié en redémarrant la machine de recette : seul `node-os-postgres`, qui en
avait une, est revenu. MariaDB, Redis et Frappe — donc le CRM et l'ERP de tous
les clients — sont restés à terre, en attente d'un `docker compose up` manuel.

`restart: unless-stopped` sur les trois services, plus un `depends_on` pour que
Frappe ne parte pas avant sa base. Sans danger depuis que `init.sh` est
reprenable : au redémarrage il constate que le site existe et se contente de
lancer bench (vérifié : « Site crm.localhost already exists, starting bench »,
gunicorn appliqué, `/api/method/ping` → 200).

⚠️  **Ne pas persister les règles `DOCKER-USER` avec `iptables-persistent`.**
Sous Ubuntu 24.04 ce paquet est en CONFLIT avec ufw : `apt install
iptables-persistent` **désinstalle ufw** sans rien demander. Mesuré : la commande
réussit, les règles sont bien sauvegardées — et le pare-feu de l'hôte a disparu,
chaînes `ufw-*` vidées, politique INPUT repassée à `ACCEPT`. Le serveur paraît
protégé et ne l'est plus. `ops/firewall.sh` installe désormais une unité systemd
ordonnancée après Docker (vérifiée par un reboot : 8 règles toujours en place).

### Domaine de production

`node-os.fr`, avec un joker `*.node-os.fr` pour les espaces clients. Vérifié le
02/09/2026 : `essai.node-os.fr` comme `node-tech.node-os.fr` résolvent vers
l'IP du serveur.

⚠️  Les trois premiers espaces avaient été créés quand `TENANT_DOMAIN` valait
    encore `2-24-15-240.sslip.io`, et n'avaient jamais été migrés. Leur adresse
    « propre » ne répondait donc PAS DU TOUT — pas une erreur applicative, une
    absence de certificat : `/api/internal/tls-ask` n'autorise que les hôtes
    présents dans `site_lookup`, alimenté par `tenants.frappe_site`.

    Le renommage se fait en trois gestes, dans cet ordre : sauvegarder le site,
    renommer SON DOSSIER sous `sites/` (Frappe identifie un site par son
    dossier ; la base est désignée par `db_name` et ne bouge pas), corriger
    `host_name` dans son `site_config.json`, puis mettre `tenants.frappe_site`
    à jour — le déclencheur met `site_lookup` à niveau, et Caddy obtient le
    certificat à la première visite.

    L'ancien domaine est redirigé en 308 par `launcher/src/proxy.ts`. Cette
    redirection s'éteindra d'elle-même : `tls-ask` ne reconnaît plus ces hôtes,
    donc le certificat ne sera pas renouvelé.

### Recette sans nom de domaine

Pour une simple vérification, `sslip.io` fournit de vrais sous-domaines sans DNS
à tenir. **Forme à tirets obligatoire** :

```
TENANT_DOMAIN=2-24-15-240.sslip.io      # ✅
TENANT_DOMAIN=IP_DU_SERVEUR.sslip.io      # ❌
```

Mesuré : `acme-2.IP_DU_SERVEUR.sslip.io` résout vers `2.2.24.15` — sslip.io reprend
une IP à l'intérieur du nom dès qu'un label finit par un chiffre. Or NØDE OS
suffixe `-1`, `-2`… en cas de collision de raison sociale : le deuxième client
homonyme serait envoyé sur une machine étrangère. La forme à tirets n'a pas ce
piège (`acme-2.2-24-15-240.sslip.io` → l'IP attendue).

⚠️  En `sslip.io` + `NODE_OS_DOMAIN=:80`, il n'y a **pas de TLS** : cookies non
`Secure`, et les API à contexte sécurisé (`crypto.randomUUID`,
`navigator.mediaDevices`, presse-papiers) restent indisponibles — les replis de
`lib/navigateur.ts` prennent le relais. C'est une recette, pas une production.

## 4. Premier démarrage — l'ordre est contraignant

```bash
# 1. La base SEULE. Son script d'amorçage crée nodeos_owner et nodeos_backup ;
#    il ne s'exécute QU'À la création du volume.
docker compose -f docker-compose.prod.yml up -d postgres
docker compose -f docker-compose.prod.yml logs postgres | grep '\[init\]'
# Attendu : « nodeos_owner créé » et « nodeos_backup créé ».

# 2. Le schéma. AVANT le launcher : il échouerait au démarrage sur des tables
#    absentes.
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate up

# 3. Vérifier l'isolation AVANT d'accepter le moindre client.
docker compose -f docker-compose.prod.yml --profile tools run --rm rls-check
docker compose -f docker-compose.prod.yml --profile tools run --rm phase1-check
docker compose -f docker-compose.prod.yml --profile tools run --rm privacy-check

# 4. Le reste de la stack.
docker compose -f docker-compose.prod.yml up -d --build
```

> Si `[init]` n'apparaît pas dans les logs, le volume existait déjà et
> `nodeos_backup` est absent — les sauvegardes échoueront. Le créer à la main :
> la commande exacte figure dans le message d'erreur de `ops/backup.sh`.

### Contrôles de mise en service

```bash
curl -fsS https://nodeos.mondomaine.fr/api/health | jq
```

`status` doit valoir `ok`. `degraded` est acceptable au démarrage mais indique une
dépendance en défaut : lire le détail par sonde.

```bash
# Le certificat est-il public (et non celui de la CA locale de Caddy) ?
echo | openssl s_client -connect nodeos.mondomaine.fr:443 2>/dev/null \
  | openssl x509 -noout -issuer -dates

# L'endpoint interne doit être injoignable de l'extérieur.
curl -s -o /dev/null -w '%{http_code}\n' https://nodeos.mondomaine.fr/api/internal/frappe-sync
# Attendu : 404

# L'ordonnanceur tourne-t-il ?
docker logs node-os-scheduler --tail 20
```

---

## 4 bis. fail2ban — bannissement au niveau paquet

À installer **après** `ops/firewall.sh`, et après avoir démarré la pile au moins
une fois (le journal de Caddy doit exister).

```bash
sudo CADDY_LOG=/opt/node-os/logs/caddy/access.log ./ops/fail2ban/install.sh
```

```bash
sudo ./ops/fail2ban/verify.sh
```

### Ce que ça ajoute à ce qui existe déjà

Le launcher limite déjà les tentatives (`lib/rate-limit.ts` : 10 connexions par
5 minutes et par IP, 5 inscriptions par heure…). Mais **chaque tentative coûte un
aller-retour PostgreSQL**. Sous martèlement soutenu, c'est la base — la ressource
la plus précieuse de la pile — qui encaisse l'attaque.

fail2ban jette le paquet avant qu'il n'atteigne Caddy : la tentative suivante ne
coûte plus rien. Les deux se complètent, ils ne font pas double emploi — la
limitation applicative protège **un compte**, le bannissement protège
**l'infrastructure**.

### Le piège : Docker contourne la chaîne INPUT

C'est le même piège que pour ufw, décrit en tête de `ops/firewall.sh`, et il est
ici plus dangereux parce que **rien ne le signale**.

L'action par défaut de fail2ban écrit dans `INPUT`. Docker publie ses ports par
la chaîne `DOCKER`, évaluée avant. Un jail HTTP configuré par défaut :

- détecte les tentatives correctement ;
- journalise `Ban 203.0.113.9` ;
- affiche l'adresse dans `fail2ban-client status` ;
- **et ne bloque rien du tout.**

D'où `ops/fail2ban/action.d/nodeos-docker-user.conf`, qui insère le saut en tête
de `DOCKER-USER` — la seule chaîne évaluée avant les règles de Docker.

| Jail | Chaîne | Seuil | Bannissement |
| --- | --- | --- | --- |
| `sshd` | `INPUT` (démon de l'hôte) | 5 / 10 min | 1 h |
| `nodeos-auth` | `DOCKER-USER` | 12 / 10 min | 1 h |
| `nodeos-abuse` (429 répétés) | `DOCKER-USER` | 20 / 5 min | 2 h |
| `nodeos-scan` (sondes) | `DOCKER-USER` | 5 / 10 min | 1 j |

Peines doublées à chaque récidive, plafonnées à une semaine.

### Trois pièges refermés, à ne pas rouvrir

1. **`ops/firewall.sh` commence par `iptables -F DOCKER-USER`.** Le relancer
   efface le saut et tous les bannissements. Le script relance donc fail2ban
   lui-même et vérifie que les chaînes sont revenues — mais si vous purgez la
   chaîne à la main, pensez à `systemctl restart fail2ban`.

2. **`nodeos-scan` ne bannit pas sur « tout 404 ».** Une image manquante ou un
   vieux marque-page suffirait à couper l'ERP d'un vrai client. Seuls des chemins
   qui n'ont jamais existé ici sont retenus (`/.env`, `/wp-login.php`…). Noter
   que `/admin` **est** un écran réel : les motifs visent `wp-admin` et
   `admin.php`, jamais `/admin` seul.

3. **Les filtres dépendent de l'ordre des clés du JSON de Caddy.** Après toute
   montée de version de Caddy, rejouer la validation — un changement d'ordre
   ferait cesser les bannissements sans le moindre message :

   ```bash
   fail2ban-regex /opt/node-os/logs/caddy/access.log /etc/fail2ban/filter.d/nodeos-auth.conf
   ```

### Si un CDN est placé devant

Les filtres bannissent sur `client_ip`, champ auquel Caddy applique sa liste
`trusted_proxies` — vide par défaut, donc un `X-Forwarded-For` envoyé par le
client est ignoré (vérifié : douze en-têtes usurpés différents ont tous atterri
dans le même seau de limitation). Bannir sur une valeur usurpable permettrait à
un attaquant de faire bannir l'adresse de son choix.

Le jour où Cloudflare ou équivalent est placé devant, il faut déclarer ses plages
dans `trusted_proxies`. Sans cela, tous les clients apparaîtront sous l'adresse
du CDN, et un seul visiteur agressif ferait bannir l'ensemble du trafic.

---

## 5. Sauvegardes

```bash
# Une sauvegarde à la main
./ops/backup.sh

# LE test qui compte : rejoue la sauvegarde dans des bases jetables
./ops/verify-restore.sh
```

Et, sur le poste de développement, **avant de livrer une migration** :

```bash
# La commande de sauvegarde du serveur, contre une base jetable migrée
cd "chemin/vers/node-os" && ./ops/essai-sauvegarde.sh
```

Planification (`crontab -e`), telle qu'elle tourne sur le serveur de production :

```
17 3 * * * cd /opt/nodeos && ./ops/backup.sh >> /var/log/nodeos-backup.log 2>&1
47 4 * * 0 cd /opt/nodeos && ./ops/verify-restore.sh >> /var/log/nodeos-restore-check.log 2>&1
```

La vérification hebdomadaire n'est pas un luxe : c'est ce qui distingue une
sauvegarde d'un fichier qu'on espère lisible. Elle rejoue chaque base MariaDB,
soit une minute de processeur sur le serveur actuel : d'où le dimanche à l'aube.

### Ce que contient une sauvegarde

| Fichier | Contenu |
| :--- | :--- |
| `postgres-nodeos.dump` | PostgreSQL, format `custom` — toutes les tables ; `contacts_imports` **sans son contenu** |
| `frappe/<site>/mariadb.sql.gz` | la base du site |
| `frappe/<site>/site_config.json` | ses identifiants de base et **son** `encryption_key` |
| `frappe/<site>/fichiers.tar.gz` | ses pièces jointes (`public/files`, `private/files`) |
| `agent_platform.db` | la base SQLite de la plateforme d'agents |
| `sessions-audio.tar.gz` | les enregistrements Sessions IA |
| `caddy-data.tar.gz` | les certificats |
| `MANIFEST` | les compteurs relevés au moment du dump, que la vérification compare |
| `INCOMPLETE` | présent seulement si une partie a échoué — le script sort alors en erreur |
| `configuration.env` | le `.env` — **dans l'archive chiffrée seulement** |

Tous les sites de `~/frappe-bench/sites` sont sauvegardés, lus sur le disque à
chaque passage. **Jusqu'au 15/09/2026, seul `crm.localhost` l'était** — le site
technique : les quatre espaces clients n'étaient dans aucune sauvegarde, et la
vérification passait, faute de comparer la sauvegarde à la production. Elle le
fait désormais.

**La nuit du 07/10/2026, la sauvegarde de PostgreSQL a été vide.** `pg_dump`
n'écrit rien s'il ne peut pas tout lire, et la migration 059, livrée la veille,
avait créé la première séquence du schéma — que le rôle `nodeos_backup` ne
recevait pas d'office (seulement les tables). Fichier de 0 octet, sauvegarde
marquée `INCOMPLETE` ; trouvé le lendemain par hasard. Trois parades :

- la migration 064 donne au rôle les séquences, présentes et à venir ;
- **l'outil de migration refuse** désormais toute migration qui laisse une table
  ou une séquence illisible par la sauvegarde — dans sa transaction, donc sans
  rien en laisser — et `migrate status` le signale pour un objet créé à la main ;
- `./ops/essai-sauvegarde.sh` rejoue la commande du serveur sur une base
  jetable : même rôle, mêmes options (`ops/lib/sauvegarde-postgres.sh`).

**Une table est sauvegardée sans son contenu : `contacts_imports`**, les carnets
d'adresses en attente de relecture. Ce sont des données de tiers, promises
« vingt-quatre heures au plus » ; une restauration rend la table, vide. La liste
est dans `ops/lib/sauvegarde-postgres.sh`, et le `MANIFEST` la rappelle
(`pg_tables_sans_contenu`). N'y ajouter qu'une table dont la perte ne coûte rien.

### ⚠️ Les clés sans lesquelles une restauration ne sert à rien

- **Chaque site Frappe a son `encryption_key`** (cinq sites, cinq clés), dans son
  `site_config.json` et PAS dans le dump. Sans elle, une base restaurée donne des
  données métier intactes et TOUS les secrets définitivement illisibles — mots de
  passe IMAP, jetons Gmail, secret OAuth. Aucune erreur ne le signale au moment de
  la restauration ; la panne se découvre à la première synchronisation de boîte
  mail.
- **`LAUNCHER_ENCRYPTION_KEY`**, dans le `.env`, chiffre dans PostgreSQL les accès
  de chaque espace à son site Frappe et les identités Autopilot, et signe les
  codes de la borne de pointage et les liens de désinscription. Un PostgreSQL
  restauré sans elle donne un launcher qui ne joint plus aucun site.

Sur le serveur, ces clés dorment à côté des dumps — comme à côté des bases en
production. La copie qui quitte le disque est l'archive chiffrée, `.env` compris.

### La copie hors du serveur

`backup.sh` chiffre chaque sauvegarde avec `age`, pour la clé PUBLIQUE
`SAUVEGARDE_AGE_DESTINATAIRE` : `backups-chiffrees/nodeos-<horodatage>.tar.age`,
ou `…-incomplete.tar.age`. Le serveur sait chiffrer, pas déchiffrer. Le Mac de
l'éditeur vient chercher les archives :

| Script (lancé sur le Mac) | Rôle |
| :--- | :--- |
| `ops/installer-copie-mac.sh` | une fois : clé privée dans le trousseau, clé publique sur le serveur, tâche launchd |
| `ops/recuperer-sauvegardes.sh` | toutes les six heures ; notifie si la copie **complète** la plus récente a trois jours |
| `ops/verifier-copie-mac.sh` | une fois par mois : renvoie une archive au serveur, la déchiffre, la rejoue |

⚠️ La clé privée ne vit que dans le trousseau et le gestionnaire de mots de passe
de l'éditeur. Relancer l'installateur la réutilise ; en créer une nouvelle rendrait
illisibles toutes les archives existantes.

⚠️ Le `.env` ne se charge JAMAIS avec `. ./.env` : c'est un fichier Compose, et
`MAIL_FROM=NØDE OS <…>` y est une erreur de syntaxe pour bash — lecture abandonnée
en silence, variables suivantes perdues. Utiliser `ops/lib/lire-env.sh`.

**Pas encore éprouvé** : la restauration complète d'un site Frappe sur un serveur
vierge. La vérification rejoue les bases dans MariaDB, elle ne remonte pas un site.

---

## 6. Mise à jour

```bash
git pull
docker compose -f docker-compose.prod.yml build launcher

# Migrations AVANT le redémarrage : le nouveau code peut attendre des colonnes
# que l'ancien schéma n'a pas.
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate status
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate up

docker compose -f docker-compose.prod.yml up -d launcher

curl -fsS https://nodeos.mondomaine.fr/api/health | jq -r .status
docker compose -f docker-compose.prod.yml --profile tools run --rm rls-check
```

> **Migration destructive** (suppression de colonne ou de table) : le déploiement
> se fait en deux temps. D'abord le code qui n'utilise plus la colonne, puis la
> migration qui la supprime. Dans l'autre ordre, l'ancien code tourne quelques
> secondes contre un schéma amputé.

---

## 7. Retour arrière

**Toujours sauvegarder avant.** Une annulation de migration est destructive.

```bash
./ops/backup.sh

# 1. Revenir au code précédent
git checkout <tag-precedent>
docker compose -f docker-compose.prod.yml build launcher
docker compose -f docker-compose.prod.yml up -d launcher

# 2. Annuler la migration SEULEMENT si le nouveau schéma est incompatible
docker compose -f docker-compose.prod.yml --profile tools run --rm migrate down <version>

# 3. Vérifier
docker compose -f docker-compose.prod.yml --profile tools run --rm rls-check
curl -fsS https://nodeos.mondomaine.fr/api/health | jq -r .status
```

Restauration complète depuis une sauvegarde :

```bash
docker compose -f docker-compose.prod.yml stop launcher scheduler

docker cp backups/<horodatage>/postgres-nodeos.dump node-os-postgres:/tmp/r.dump
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" node-os-postgres \
  psql -U "$POSTGRES_USER" -d postgres -c \
  "DROP DATABASE nodeos; CREATE DATABASE nodeos OWNER nodeos_owner;"
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" node-os-postgres \
  pg_restore -U "$POSTGRES_USER" -d nodeos --no-owner /tmp/r.dump

docker compose -f docker-compose.prod.yml start launcher scheduler
docker compose -f docker-compose.prod.yml --profile tools run --rm rls-check
```

⚠️ Vérifier la RLS après **toute** restauration. Une base restaurée sans ses
policies fonctionne normalement — mais les tenants voient les données les uns des
autres, sans aucune erreur visible.

---

## 8. Exploitation courante

| Besoin | Commande |
| :--- | :--- |
| État de santé | `curl -fsS https://<domaine>/api/health \| jq` |
| File de synchro bloquée | `docker logs node-os-scheduler --tail 50` |
| Forcer un passage du worker | `docker exec node-os-scheduler sh -c 'curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" http://launcher:3000/api/internal/frappe-sync'` |
| Forcer une relève des connecteurs | `docker exec node-os-scheduler sh -c 'curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" http://launcher:3000/api/internal/connecteurs'` — la réponse porte le bilan de la passe PRÉCÉDENTE ; le détail est dans `docker logs node-os-launcher \| grep '\[connecteurs\]'` |
| Forcer une veille des marchés publics | `docker exec node-os-scheduler sh -c 'curl -fsS -X POST -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" http://launcher:3000/api/internal/marches'` — même principe : le bilan rendu est celui de la passe PRÉCÉDENTE ; détail dans le journal du launcher, préfixe `[marches-veille]` (`ops/MARCHES-PUBLICS.md`, « La veille ») |
| Consommation ressources | `docker stats --no-stream` |
| Logs applicatifs | `docker compose -f docker-compose.prod.yml logs -f launcher` |
| Certificats Caddy | `docker exec node-os-caddy ls /data/caddy/certificates` |

### Alertes

L'ordonnanceur émet sur stderr avec le préfixe `[ALERTE]`, et vers
`ALERT_WEBHOOK_URL` si la variable est définie. Sujets possibles :

| Sujet | Signification |
| :--- | :--- |
| `sync-abandons` | Des comptes ne seront **jamais** créés dans l'ERP sans intervention. Le plus grave. |
| `sync-cle-refusee` | Clé d'API Frappe refusée. La file est préservée : corriger la clé suffit. |
| `service-hors-service` | Dépendance vitale en défaut (base ou Frappe). |
| `service-degrade` | Le service rend, mais une dépendance non vitale est en défaut. |
| `worker-injoignable` | Le launcher ne répond plus au déclencheur. |

Les alertes sont dédoublonnées et se résolvent d'elles-mêmes (message 🟢) au
retour à la normale.
