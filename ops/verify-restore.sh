#!/usr/bin/env bash
# ═════════════════════════════════════════════════════════════════════════════
# NØDE OS — vérification de restauration.
#
#   ./ops/verify-restore.sh                    dernière sauvegarde
#   ./ops/verify-restore.sh backups/2026…Z     sauvegarde précise
#
# ── Pourquoi ce script existe ───────────────────────────────────────────────
#
# « Une sauvegarde jamais restaurée en test ne compte pas comme fiable. » Un dump
# peut être tronqué, produit avec le mauvais compte, ou dépourvu de la clé de
# chiffrement, sans qu'aucune alerte ne se déclenche à l'écriture.
#
# Ce script restaure la sauvegarde dans des bases JETABLES, à côté de celles de
# production, et vérifie que le contenu est réellement exploitable :
#
#   • PostgreSQL : tables, migrations, policies RLS et contraintes (une
#     restauration qui perd la RLS rend l'isolation multi-tenant inopérante SANS
#     erreur visible), déclencheurs d'amorçage ;
#   • CHAQUE site Frappe : sa clé de chiffrement, sa base REJOUÉE dans MariaDB et
#     comparée au manifeste, ses pièces jointes ;
#   • la plateforme d'agents, les enregistrements Sessions IA ;
#   • dans une archive chiffrée, la configuration et sa LAUNCHER_ENCRYPTION_KEY.
#
# ── Ce qui manque compte autant que ce qui est là ───────────────────────────
#
# Jusqu'au 15/09/2026, ce script vérifiait LE fichier de clé Frappe présent — et
# passait 14/14 sur des sauvegardes qui ne contenaient qu'un site sur cinq. Il
# compare désormais les sites de la sauvegarde à ceux de la production.
#
# ⚠️  NE TOUCHE JAMAIS aux bases de production. Les bases de vérification sont
#     créées puis supprimées, sous des noms qu'aucune base de production ne
#     porte. Rejouer les bases MariaDB occupe le processeur quelques minutes :
#     à lancer hors des heures d'usage.
# ═════════════════════════════════════════════════════════════════════════════
set -euo pipefail

cd "$(dirname "$0")/.."

PG_CONTAINER="${PG_CONTAINER:-node-os-postgres}"
MARIADB_CONTAINER="${MARIADB_CONTAINER:-crm-mariadb-1}"
FRAPPE_CONTAINER="${FRAPPE_CONTAINER:-crm-frappe-1}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"

if [ ! -f .env ]; then
  echo "✘ .env introuvable." >&2
  exit 1
fi
# Le .env se LIT, il ne s'exécute pas : voir ops/lib/lire-env.sh.
# shellcheck source=lib/lire-env.sh
. ./ops/lib/lire-env.sh
POSTGRES_USER="${POSTGRES_USER:-$(lire_env POSTGRES_USER)}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(lire_env POSTGRES_PASSWORD)}"
POSTGRES_DB="${POSTGRES_DB:-$(lire_env POSTGRES_DB)}"
APP_DB_PASSWORD="${APP_DB_PASSWORD:-$(lire_env APP_DB_PASSWORD)}"
MARIADB_ROOT_PASSWORD="${MARIADB_ROOT_PASSWORD:-$(lire_env MARIADB_ROOT_PASSWORD)}"

PROD_DB="${POSTGRES_DB:-nodeos}"
VERIFY_DB="nodeos_restore_check"

if [ "$VERIFY_DB" = "$PROD_DB" ]; then
  echo "✘ La base de vérification porte le même nom que la production. Abandon." >&2
  exit 1
fi

SRC="${1:-}"
if [ -z "$SRC" ]; then
  SRC=$(find "$BACKUP_DIR" -maxdepth 1 -mindepth 1 -type d | sort | tail -1)
fi
[ -n "$SRC" ] && [ -d "$SRC" ] || { echo "✘ Sauvegarde introuvable : $SRC" >&2; exit 1; }

DUMP="$SRC/postgres-$PROD_DB.dump"
[ -f "$DUMP" ] || { echo "✘ Dump PostgreSQL absent : $DUMP" >&2; exit 1; }

echo "Vérification de restauration : $SRC"
echo

PASSED=0
FAILED=0
check() {
  if [ "$2" = "ok" ]; then
    PASSED=$((PASSED + 1)); echo "  ✔ $1"
  else
    FAILED=$((FAILED + 1)); echo "  ✘ $1 — $2"
  fi
}

# ── Trois rôles, trois usages, à dessein ─────────────────────────────────────
#
#   psql_admin  compte d'amorçage (superutilisateur). Seul à pouvoir CREATE
#               DATABASE — `nodeos_owner` est volontairement NOCREATEDB. Sert
#               aussi à lire les catalogues système.
#   psql_app    rôle applicatif. C'est le SEUL avec lequel un test de RLS a du
#               sens : un superutilisateur contourne les policies, donc le tester
#               avec `psql_admin` ne prouverait absolument rien.
psql_admin() {
  docker exec -i -e PGPASSWORD="$POSTGRES_PASSWORD" "$PG_CONTAINER" \
    psql -U "$POSTGRES_USER" -d "$1" -tAc "$2" 2>&1
}

psql_app() {
  docker exec -i -e PGPASSWORD="$APP_DB_PASSWORD" "$PG_CONTAINER" \
    psql -U nodeos_app -d "$1" -tAc "$2" 2>&1
}

# MariaDB en root, pour créer les bases jetables : les identifiants passent par
# un fichier d'options 0600 DANS le conteneur — l'entrée standard, elle, porte
# le dump à rejouer. Voir option_mariadb dans ops/backup.sh pour les guillemets.
MARIADB_OPTIONS=""
option_mariadb() {
  local v=$1
  v=${v//\\/\\\\}
  v=${v//\"/\\\"}
  printf '"%s"' "$v"
}
mariadb_root() {
  docker exec -i "$MARIADB_CONTAINER" mariadb --defaults-extra-file="$MARIADB_OPTIONS" "$@"
}
bases_jetables_mariadb() {
  mariadb_root -N -e "SHOW DATABASES LIKE 'nodeos\\_verif\\_%'" </dev/null 2>/dev/null || true
}

cleanup() {
  docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$PG_CONTAINER" \
    psql -U "$POSTGRES_USER" -d postgres -qc "DROP DATABASE IF EXISTS $VERIFY_DB;" \
    >/dev/null 2>&1 || true
  if [ -n "$MARIADB_OPTIONS" ]; then
    for base in $(bases_jetables_mariadb); do
      mariadb_root -e "DROP DATABASE IF EXISTS \`$base\`" </dev/null >/dev/null 2>&1 || true
    done
    docker exec "$MARIADB_CONTAINER" rm -f "$MARIADB_OPTIONS" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# Une sauvegarde qui s'est sue incomplète à sa création le dit ici d'abord.
if [ -f "$SRC/INCOMPLETE" ]; then
  check "sauvegarde marquée INCOMPLÈTE à sa création" "$(tr '\n' ' ' < "$SRC/INCOMPLETE")"
fi

# ── Restauration dans une base jetable ───────────────────────────────────────
echo "1. Restauration dans « $VERIFY_DB »"
cleanup
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$PG_CONTAINER" \
  psql -U "$POSTGRES_USER" -d postgres -qc "CREATE DATABASE $VERIFY_DB OWNER nodeos_owner;" >/dev/null \
  || { echo "  ✘ création de la base de vérification impossible" >&2; exit 1; }

# `pg_restore` signale des avertissements bénins (rôles déjà présents, extensions).
# On ne juge donc pas sur son code retour mais sur le CONTENU restauré.
# Restauration par le compte d'amorçage : le dump contient des GRANT vers
# nodeos_app / nodeos_worker / nodeos_backup, que seul un rôle suffisamment
# privilégié peut rejouer. C'est aussi ce qui permet de vérifier ensuite que les
# ACL ont bien survécu (le test de RLS s'exécute en nodeos_app).
docker cp "$DUMP" "$PG_CONTAINER:/tmp/restore.dump" >/dev/null
RESTORE_LOG=$(docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$PG_CONTAINER" \
  pg_restore -U "$POSTGRES_USER" -d "$VERIFY_DB" --no-owner /tmp/restore.dump 2>&1 || true)
docker exec "$PG_CONTAINER" rm -f /tmp/restore.dump >/dev/null 2>&1 || true
check "pg_restore exécuté" "ok"
if [ -n "$RESTORE_LOG" ]; then
  echo "     (avertissements : $(echo "$RESTORE_LOG" | wc -l | tr -d ' ') ligne(s))"
fi

# ── Tables attendues ─────────────────────────────────────────────────────────
echo
echo "2. Intégrité du schéma"
EXPECTED_TABLES="tenants users user_app_roles app_role_catalog invitations frappe_sync_queue credit_transactions stripe_events rate_limits user_directory invitation_lookup stripe_customer_lookup schema_migrations"
MISSING=""
for t in $EXPECTED_TABLES; do
  n=$(psql_admin "$VERIFY_DB" "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='$t';")
  [ "$n" = "1" ] || MISSING="$MISSING $t"
done
[ -z "$MISSING" ] && check "les 13 tables attendues sont présentes" "ok" \
  || check "tables manquantes" "$MISSING"

MIG=$(psql_admin "$VERIFY_DB" "SELECT count(*) FROM schema_migrations;")
[ "$MIG" -ge 5 ] 2>/dev/null && check "migrations restaurées ($MIG)" "ok" \
  || check "migrations restaurées" "attendu ≥ 5, obtenu $MIG"

# ── RLS : le point le plus facile à perdre sans s'en apercevoir ───────────────
#
# ⚠️  On compare la base restaurée à la PRODUCTION, table par table, au lieu de
#     redériver la règle ici. La première version tenait une liste des tables
#     volontairement sans RLS (les index d'amorçage) ; elle datait de la
#     migration 016 et ignorait huit tables plus récentes — le 12/09/2026, le
#     contrôle annonçait une « RLS perdue » sur une restauration parfaitement
#     fidèle. Ce que ce script doit prouver, c'est que RIEN N'A CHANGÉ à la
#     restauration. Savoir si la production protège assez de tables est le rôle
#     de `rls-check` (profil `tools`), pas le sien.
echo
echo "3. Row-Level Security après restauration"
ETAT_RLS="
  SELECT c.relname || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
   WHERE n.nspname = 'public' AND c.relkind = 'r'
   ORDER BY c.relname;"
RLS_PROD=$(psql_admin "$PROD_DB" "$ETAT_RLS")
RLS_RESTAURE=$(psql_admin "$VERIFY_DB" "$ETAT_RLS")
# Seules les tables présentes DES DEUX CÔTÉS se comparent : la sauvegarde de la
# nuit précède parfois une migration du jour — mesuré le 12/09/2026, sept tables
# `discussion_*` créées après la sauvegarde. Ce n'est pas une RLS perdue, c'est
# une sauvegarde plus ancienne que le schéma, et on le dit tel quel.
# ⚠️  `|| true` derrière chaque pipeline : sous `pipefail`, un `grep` sans
#     résultat faisait sortir le script en silence, à mi-chemin.
noms() { cut -d: -f1 | sort; }
COMMUNES=$(comm -12 <(echo "$RLS_PROD" | noms) <(echo "$RLS_RESTAURE" | noms) || true)
communes_seulement() {
  awk -F: -v liste="$COMMUNES" 'BEGIN { n = split(liste, a, "\n"); for (i = 1; i <= n; i++) ok[a[i]] = 1 } ok[$1]'
}
PROD_COMMUN=$(echo "$RLS_PROD" | communes_seulement || true)
RESTAURE_COMMUN=$(echo "$RLS_RESTAURE" | communes_seulement || true)
if [ "$PROD_COMMUN" = "$RESTAURE_COMMUN" ]; then
  check "RLS et FORCE identiques à la production sur $(echo "$PROD_COMMUN" | grep -c . || true) tables" "ok"
else
  check "RLS différente de la production après restauration" \
    "$(diff <(echo "$PROD_COMMUN") <(echo "$RESTAURE_COMMUN") | grep -E '^[<>]' | tr '\n' ' ' || true)"
fi
ABSENTES=$(comm -23 <(echo "$RLS_PROD" | noms) <(echo "$RLS_RESTAURE" | noms) | tr '\n' ' ' || true)
[ -n "$ABSENTES" ] && echo "     (tables de la production absentes de cette sauvegarde, plus ancienne que leur migration : $ABSENTES)"
# Pour information : les tables tenant que la production laisse sans RLS. Pas un
# verdict — les index d'amorçage le sont à dessein — mais une liste qui
# s'allonge sans qu'on s'en souvienne mérite d'être relue.
SANS_RLS=$(echo "$RLS_PROD" | grep -E ':false:' | cut -d: -f1 | tr '\n' ' ' || true)
[ -n "$SANS_RLS" ] && echo "     (sans RLS en production, à dessein ou non : $SANS_RLS)"

POLICIES=$(psql_admin "$VERIFY_DB" "SELECT count(*) FROM pg_policies WHERE schemaname='public';")
[ "$POLICIES" -ge 7 ] 2>/dev/null && check "policies restaurées ($POLICIES)" "ok" \
  || check "policies restaurées" "attendu ≥ 7, obtenu $POLICIES"

# Test fonctionnel, en nodeos_app : sans contexte de tenant, aucune ligne ne doit
# sortir. Le lancer en superutilisateur ne prouverait rien — il contourne la RLS.
LEAK=$(psql_app "$VERIFY_DB" "SELECT count(*) FROM users;")
[ "$LEAK" = "0" ] && check "en nodeos_app sans contexte, users ne renvoie rien" "ok" \
  || check "FUITE : users renvoie des lignes sans contexte" "$LEAK ligne(s)"

# ── Contraintes ──────────────────────────────────────────────────────────────
echo
echo "4. Contraintes et déclencheurs"
CHK=$(psql_admin "$VERIFY_DB" "
  SELECT count(*) FROM pg_constraint
   WHERE contype='c' AND conrelid='tenants'::regclass
     AND pg_get_constraintdef(oid) LIKE '%credits_pool_balance >= 0%';")
[ "$CHK" = "1" ] && check "CHECK (credits_pool_balance >= 0) conservé" "ok" \
  || check "CHECK sur le solde de crédits" "introuvable"

TRG=$(psql_admin "$VERIFY_DB" "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal;")
[ "$TRG" -ge 3 ] 2>/dev/null && check "déclencheurs d'amorçage restaurés ($TRG)" "ok" \
  || check "déclencheurs d'amorçage" "attendu ≥ 3, obtenu $TRG"

IDX=$(psql_admin "$VERIFY_DB" "SELECT count(*) FROM pg_indexes WHERE schemaname='public';")
[ "$IDX" -ge 20 ] 2>/dev/null && check "index restaurés ($IDX)" "ok" \
  || check "index restaurés" "attendu ≥ 20, obtenu $IDX"

# ── Test fonctionnel de bout en bout sur la base restaurée ───────────────────
echo
echo "5. Écriture réelle dans la base restaurée (en nodeos_app, sous RLS)"
TID=$(docker exec "$PG_CONTAINER" sh -c "cat /proc/sys/kernel/random/uuid")
FUNC=$(psql_app "$VERIFY_DB" "
  SELECT set_config('app.current_tenant_id','$TID',false);
  INSERT INTO tenants (id,name,plan,credits_pool_balance,credits_included,max_seats)
    VALUES ('$TID','RESTORE-CHECK','starter',3000,3000,7);
  INSERT INTO users (tenant_id,email,full_name,role)
    VALUES ('$TID','restore-check@example.test','Check','manager');
  SELECT (SELECT count(*) FROM user_directory WHERE tenant_id='$TID');")
echo "$FUNC" | tail -1 | grep -q "^1$" \
  && check "insertion + déclencheur d'amorçage fonctionnels" "ok" \
  || check "insertion dans la base restaurée" "$(echo "$FUNC" | tail -1)"

# Le garde-fou de solde doit être opérant sur la base restaurée.
NEG=$(psql_app "$VERIFY_DB" "
  SELECT set_config('app.current_tenant_id','$TID',false);
  UPDATE tenants SET credits_pool_balance=-1 WHERE id='$TID';" || true)
echo "$NEG" | grep -qi "violates check constraint" \
  && check "le solde ne peut pas devenir négatif" "ok" \
  || check "garde-fou de solde négatif" "la contrainte n'a pas déclenché"

# ── Sites Frappe ─────────────────────────────────────────────────────────────
#
# ⚠️  Permissions : GNU d'abord. Sur Linux, `stat -f` ne renvoie pas les
#     permissions mais l'état du SYSTÈME DE FICHIERS — et réussit : la
#     vérification comparait alors un rapport de disque à « 600 » et échouait
#     sur un fichier correct (« 600 au lieu de 600 »). Le repli BSD reste pour
#     un essai depuis un Mac.
permissions() { stat -c "%a" "$1" 2>/dev/null || stat -f "%Lp" "$1" 2>/dev/null; }
champ() { printf '%s\n' "$1" | tr ' ' '\n' | sed -n "s/^$2=//p"; }
json_champ() {
  python3 -c 'import json, sys
v = json.load(open(sys.argv[1])).get(sys.argv[2], "")
print(v if isinstance(v, str) else "")' "$1" "$2" 2>/dev/null || true
}
lister_sites_production() {
  docker exec "$FRAPPE_CONTAINER" sh -c \
    'cd ~/frappe-bench/sites && for f in */site_config.json; do [ -f "$f" ] && echo "${f%/site_config.json}"; done' \
    2>/dev/null | sort || true
}

echo
echo "6. Sites Frappe : clé, base rejouée, pièces jointes"
if [ ! -d "$SRC/frappe" ]; then
  if [ -f "$SRC/frappe-site_config.json" ]; then
    check "sites Frappe" "ancien format, antérieur au 15/09/2026 : UN SEUL site sauvegardé"
  else
    check "sites Frappe" "aucun dans la sauvegarde"
  fi
else
  SITES_SAUVES=$(sed -n 's/^frappe_site=\([^ ]*\).*/\1/p' "$SRC/MANIFEST" 2>/dev/null | sort || true)
  SITES_PROD=$(lister_sites_production)
  if [ -z "$SITES_PROD" ]; then
    echo "     ($FRAPPE_CONTAINER injoignable : sites de la production non comparés)"
  else
    MANQUANTS=$(comm -23 <(echo "$SITES_PROD") <(echo "$SITES_SAUVES") | tr '\n' ' ' || true)
    [ -z "${MANQUANTS// /}" ] \
      && check "les $(echo "$SITES_PROD" | grep -c . || true) sites de la production sont dans la sauvegarde" "ok" \
      || check "sites de la production ABSENTS de la sauvegarde (ou créés après elle)" "$MANQUANTS"
  fi

  REJOUER=1
  if [ -z "$MARIADB_ROOT_PASSWORD" ]; then
    REJOUER=0
    check "bases MariaDB rejouées" "MARIADB_ROOT_PASSWORD absent du .env"
  else
    docker exec "$MARIADB_CONTAINER" sh -c 'rm -f /tmp/nodeos-verif-*' >/dev/null 2>&1 || true
    MARIADB_OPTIONS=$(printf '[client]\nuser=root\npassword=%s\n' "$(option_mariadb "$MARIADB_ROOT_PASSWORD")" \
      | docker exec -i "$MARIADB_CONTAINER" sh -c 'f=$(mktemp /tmp/nodeos-verif-XXXXXX) || exit 1; cat > "$f"; echo "$f"' \
      2>/dev/null) || MARIADB_OPTIONS=""
    if [ -z "$MARIADB_OPTIONS" ] || ! mariadb_root -N -e "SELECT 1" </dev/null >/dev/null 2>&1; then
      REJOUER=0
      check "bases MariaDB rejouées" "connexion root refusée — MARIADB_ROOT_PASSWORD du .env différent de celui du serveur ?"
    else
      # Restes d'une vérification interrompue.
      for base in $(bases_jetables_mariadb); do
        mariadb_root -e "DROP DATABASE IF EXISTS \`$base\`" </dev/null >/dev/null 2>&1 || true
      done
    fi
  fi

  # Descripteur 3 : `docker exec -i` lit l'entrée standard, et avalerait la
  # liste des sites au premier chargement de dump.
  N=0
  while IFS= read -r LIGNE <&3; do
    [ -n "$LIGNE" ] || continue
    N=$((N + 1))
    SITE=$(champ "$LIGNE" frappe_site)
    TABLES=$(champ "$LIGNE" tables)
    UTILISATEURS=$(champ "$LIGNE" utilisateurs)
    FICHIERS=$(champ "$LIGNE" fichiers)
    DOSSIER="$SRC/frappe/$SITE"
    echo "   $SITE"
    if [ ! -d "$DOSSIER" ]; then
      check "$SITE : dossier du site" "absent de la sauvegarde"
      continue
    fi

    # a. La clé.
    if [ -n "$(json_champ "$DOSSIER/site_config.json" encryption_key)" ]; then
      PERM=$(permissions "$DOSSIER/site_config.json")
      [ "$PERM" = "600" ] && check "$SITE : encryption_key présente, fichier en 0600" "ok" \
        || check "$SITE : permissions du fichier de clé" "$PERM au lieu de 600"
    else
      check "$SITE : encryption_key" "ABSENTE — les secrets de sa base seraient irrécupérables"
    fi

    # b. Le dump, complet — puis rejoué.
    DUMP="$DOSSIER/mariadb.sql.gz"
    LECTURE=$(gzip -dc "$DUMP" 2>/dev/null \
      | awk '/^CREATE TABLE /{n++} NF{fin=$0} END{print n+0, (fin ~ /^-- Dump completed/ ? "complet" : "tronqué")}') \
      || LECTURE="0 illisible"
    read -r CREEES ETAT <<< "$LECTURE"
    if [ "$ETAT" != "complet" ]; then
      check "$SITE : dump de la base" "$ETAT"
      continue
    fi
    [ "$CREEES" = "$TABLES" ] && check "$SITE : dump complet ($CREEES tables)" "ok" \
      || check "$SITE : tables du dump" "$CREEES au lieu de $TABLES"

    if [ "$REJOUER" = "1" ]; then
      JETABLE="nodeos_verif_$N"
      DEBUT=$SECONDS
      # Sortie standard écartée : le dump rejoue des `SELECT SETVAL(…)` dont le
      # client affiche le résultat. Les erreurs, sur la sortie d'erreur, restent.
      if mariadb_root -e "CREATE DATABASE \`$JETABLE\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" </dev/null \
         && gzip -dc "$DUMP" | mariadb_root "$JETABLE" >/dev/null; then
        RESTAUREES=$(mariadb_root -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$JETABLE' AND table_type = 'BASE TABLE'" </dev/null 2>/dev/null || echo "?")
        COMPTE=$(mariadb_root -N -e "SELECT COUNT(*) FROM \`$JETABLE\`.\`tabUser\`" </dev/null 2>/dev/null || echo "?")
        [ "$RESTAUREES" = "$TABLES" ] && [ "$COMPTE" = "$UTILISATEURS" ] \
          && check "$SITE : base rejouée en $((SECONDS - DEBUT)) s — $RESTAUREES tables, $COMPTE utilisateurs" "ok" \
          || check "$SITE : base rejouée" "$RESTAUREES tables (attendu $TABLES), $COMPTE utilisateurs (attendu $UTILISATEURS)"
      else
        check "$SITE : base rejouée" "le chargement du dump a échoué"
      fi
      mariadb_root -e "DROP DATABASE IF EXISTS \`$JETABLE\`" </dev/null >/dev/null 2>&1 || true
    fi

    # c. Les pièces jointes.
    DANS_ARCHIVE=$(tar -tvzf "$DOSSIER/fichiers.tar.gz" 2>/dev/null | grep -c '^-') || true
    [ -f "$DOSSIER/fichiers.tar.gz" ] && [ "$DANS_ARCHIVE" = "$FICHIERS" ] \
      && check "$SITE : $FICHIERS pièce(s) jointe(s)" "ok" \
      || check "$SITE : pièces jointes" "${DANS_ARCHIVE:-0} au lieu de $FICHIERS"
  done 3< <(grep '^frappe_site=' "$SRC/MANIFEST" 2>/dev/null || true)
  [ "$N" -gt 0 ] || check "sites Frappe" "aucun dans le manifeste"
fi

# ── Plateforme d'agents ──────────────────────────────────────────────────────
echo
echo "7. Plateforme d'agents"
if [ -f "$SRC/agent_platform.db" ]; then
  VERDICT=$(python3 -c '
import sqlite3, sys
base = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)
integrite = base.execute("pragma integrity_check").fetchone()[0]
tables = base.execute("select count(*) from sqlite_master where type = ?", ("table",)).fetchone()[0]
print(integrite, tables)' "$(cd "$SRC" && pwd)/agent_platform.db" 2>&1) || VERDICT="illisible 0"
  read -r INTEGRITE TABLES_AGENTS <<< "$VERDICT"
  ATTENDU=$(sed -n 's/^agent_tables=//p' "$SRC/MANIFEST")
  [ "$INTEGRITE" = "ok" ] && [ "$TABLES_AGENTS" = "$ATTENDU" ] \
    && check "base SQLite intègre ($TABLES_AGENTS tables)" "ok" \
    || check "base SQLite" "$VERDICT (attendu : ok ${ATTENDU:-?})"
else
  check "base de la plateforme d'agents" "absente de la sauvegarde"
fi

# ── Sessions IA ──────────────────────────────────────────────────────────────
echo
echo "8. Enregistrements Sessions IA"
if [ -f "$SRC/sessions-audio.tar.gz" ]; then
  DANS_ARCHIVE=$(tar -tvzf "$SRC/sessions-audio.tar.gz" 2>/dev/null | grep -c '^-') || true
  ATTENDU=$(sed -n 's/^sessions_fichiers=//p' "$SRC/MANIFEST")
  [ "$DANS_ARCHIVE" = "$ATTENDU" ] \
    && check "$DANS_ARCHIVE enregistrement(s) lisible(s)" "ok" \
    || check "enregistrements" "${DANS_ARCHIVE:-0} au lieu de ${ATTENDU:-?}"
else
  check "enregistrements Sessions IA" "absents de la sauvegarde"
fi

# ── Documents d'entreprise ───────────────────────────────────────────────────
echo
echo "8 bis. Originaux des Documents d'entreprise"
ATTENDU=$(sed -n 's/^documents_fichiers=//p' "$SRC/MANIFEST")
if [ -f "$SRC/documents-entreprise.tar.gz" ]; then
  DANS_ARCHIVE=$(tar -tvzf "$SRC/documents-entreprise.tar.gz" 2>/dev/null | grep -c '^-') || true
  [ "$DANS_ARCHIVE" = "$ATTENDU" ] \
    && check "$DANS_ARCHIVE original(aux) lisible(s)" "ok" \
    || check "originaux" "${DANS_ARCHIVE:-0} au lieu de ${ATTENDU:-?}"
elif [ -z "$ATTENDU" ]; then
  # Une sauvegarde d'avant le 20/10/2026 : la fonction n'existait pas.
  echo "  — aucun : sauvegarde antérieure aux Documents d'entreprise"
else
  check "originaux des Documents d'entreprise" "absents de la sauvegarde"
fi

# ── Configuration ────────────────────────────────────────────────────────────
#
# Elle ne voyage que dans l'archive chiffrée (voir ops/backup.sh § 8) :
# verifier-copie-mac.sh passe ARCHIVE_CHIFFREE=1 pour l'exiger.
echo
echo "9. Configuration (.env)"
if [ -f "$SRC/configuration.env" ]; then
  CLE_LAUNCHER=$(lire_env LAUNCHER_ENCRYPTION_KEY "$SRC/configuration.env")
  # 32 octets exactement : sinon le launcher refuse de démarrer
  # (lib/crypto/secret-box.ts).
  [ "$(printf '%s' "$CLE_LAUNCHER" | wc -c | tr -d ' ')" = "32" ] \
    && check "LAUNCHER_ENCRYPTION_KEY présente (32 octets)" "ok" \
    || check "LAUNCHER_ENCRYPTION_KEY" "absente ou de mauvaise longueur — les accès aux sites Frappe seraient illisibles"
  unset CLE_LAUNCHER
  PERM=$(permissions "$SRC/configuration.env")
  [ "$PERM" = "600" ] && check "configuration en 0600" "ok" \
    || check "permissions de la configuration" "$PERM au lieu de 600"
elif [ "${ARCHIVE_CHIFFREE:-0}" = "1" ]; then
  check "configuration dans l'archive" "absente — sans LAUNCHER_ENCRYPTION_KEY, les accès aux sites Frappe restaurés sont illisibles"
else
  echo "     (sauvegarde du serveur : la configuration n'est copiée que dans l'archive chiffrée)"
fi

echo
echo "$PASSED vérifications réussies, $FAILED en échec."
[ "$FAILED" -eq 0 ] || exit 1
