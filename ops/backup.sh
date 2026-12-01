#!/usr/bin/env bash
# ═════════════════════════════════════════════════════════════════════════════
# NØDE OS — sauvegarde de tout ce qu'une restauration exige.
#
#   ./ops/backup.sh                    sauvegarde dans ./backups/
#   BACKUP_DIR=/mnt/vol ./ops/backup.sh
#
# ── Ce qui est sauvegardé ───────────────────────────────────────────────────
#
#   1. PostgreSQL (`nodeos`)    — espaces, utilisateurs, crédits, conversations…
#   2. CHAQUE site Frappe       — sa base MariaDB, son site_config.json (donc SA
#                                 clé de chiffrement), ses pièces jointes.
#   3. Plateforme d'agents      — sa base SQLite.
#   4. Sessions IA              — les enregistrements audio.
#   5. Certificats Caddy        — sans eux, un serveur reconstruit redemande tous
#                                 ses certificats d'un coup.
#   6. La configuration (.env)  — dans l'archive CHIFFRÉE seulement (§ 8).
#
# ── 15/09/2026 : une sauvegarde qui sauvait un site sur cinq ────────────────
#
# Jusqu'à ce jour, ce script ne vidait QU'UN site Frappe : `crm.localhost`, le
# site technique. node-tech, client-b, recette-vps et test1 — les espaces clients —
# n'étaient dans aucune sauvegarde. (Ce récit garde les noms de SEPTEMBRE :
# `recette-vps` et `test1`, deux espaces de développement, ont été supprimés le
# 13/10/2026. Rien à changer ici — la liste des sites est lue sur le disque à
# chaque passage, c'est précisément la correction apportée ce jour-là.)
# Et la vérification de restauration passait
# 14/14 : elle contrôlait ce qui était présent, jamais ce qui manquait. La liste
# des sites est désormais lue sur le disque à chaque passage, et
# verify-restore.sh la compare à la production.
#
# ── LES CLÉS SANS LESQUELLES UNE RESTAURATION NE SERT À RIEN ────────────────
#
# • Chaque site Frappe chiffre mots de passe et jetons OAuth avec l'
#   `encryption_key` de SON site_config.json — cinq sites, cinq clés
#   différentes (mesuré le 15/09/2026). Elle n'est PAS dans le dump MariaDB.
#   Restaurer sans elle donne des données métier intactes et TOUS les secrets
#   illisibles : mots de passe IMAP, jetons Gmail, secret OAuth Google. Aucune
#   erreur au moment de la restauration ; la panne se découvre à la première
#   synchronisation de boîte mail.
#
# • `LAUNCHER_ENCRYPTION_KEY`, dans le .env, chiffre dans PostgreSQL les accès
#   de chaque espace à son site Frappe et les identités Autopilot, et signe les
#   codes de la borne de pointage et les liens de désinscription des séquences.
#   Un PostgreSQL restauré sans elle donne un launcher qui ne joint plus AUCUN
#   site, des bornes à réappairer, et des liens de désinscription morts dans des
#   e-mails déjà envoyés.
#
# D'où le .env dans l'archive chiffrée (§ 8) — et seulement là : sur ce disque,
# une copie en clair n'apporterait rien (l'original est à côté), sinon un
# exemplaire de plus des secrets de production.
#
# ── Une sauvegarde incomplète se VOIT ───────────────────────────────────────
#
# Un site qui échoue n'arrête pas les autres : mieux vaut quatre sites
# sauvegardés que zéro. Mais le script sort en échec, écrit le fichier
# INCOMPLETE dans la sauvegarde et nomme l'archive `…-incomplete.tar.age` — que
# le Mac ne compte pas comme une copie fraîche : au bout de trois jours sans
# copie complète, il le notifie.
# ═════════════════════════════════════════════════════════════════════════════
set -euo pipefail

cd "$(dirname "$0")/.."
RACINE="$PWD"
# Tout ce que ce script crée — dumps, clés, archives — n'est lisible que par root.
umask 077

BACKUP_DIR="${BACKUP_DIR:-./backups}"
CHIFFREES_DIR="${CHIFFREES_DIR:-./backups-chiffrees}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/$STAMP"

PG_CONTAINER="${PG_CONTAINER:-node-os-postgres}"
MARIADB_CONTAINER="${MARIADB_CONTAINER:-crm-mariadb-1}"
FRAPPE_CONTAINER="${FRAPPE_CONTAINER:-crm-frappe-1}"
AGENT_CONTAINER="${AGENT_CONTAINER:-node-os-agent-crm}"
AGENT_DB="${AGENT_DB:-/app/data/agent_platform.db}"
LAUNCHER_CONTAINER="${LAUNCHER_CONTAINER:-node-os-launcher}"
CADDY_CONTAINER="${CADDY_CONTAINER:-node-os-caddy}"

if [ ! -f .env ]; then
  echo "✘ .env introuvable : impossible de lire les identifiants de base." >&2
  exit 1
fi
# Le .env se LIT, il ne s'exécute pas : voir ops/lib/lire-env.sh, et la panne
# qui a privé ce script de la moitié de ses variables jusqu'au 15/09/2026.
# shellcheck source=lib/lire-env.sh
. ./ops/lib/lire-env.sh
# Les options de pg_dump, partagées avec l'essai sur base jetable.
# shellcheck source=lib/sauvegarde-postgres.sh
. ./ops/lib/sauvegarde-postgres.sh
# L'environnement l'emporte sur le .env, comme pour Compose.
BACKUP_DB_PASSWORD="${BACKUP_DB_PASSWORD:-$(lire_env BACKUP_DB_PASSWORD)}"
POSTGRES_DB="${POSTGRES_DB:-$(lire_env POSTGRES_DB)}"
POSTGRES_DB="${POSTGRES_DB:-nodeos}"
SESSIONS_DIR="${SESSIONS_AUDIO_DIR:-$(lire_env SESSIONS_AUDIO_DIR)}"
SESSIONS_DIR="${SESSIONS_DIR:-/data/sessions}"
DOCUMENTS_DIR="${DOCUMENTS_DIR:-$(lire_env DOCUMENTS_DIR)}"
DOCUMENTS_DIR="${DOCUMENTS_DIR:-/data/documents}"
SAUVEGARDE_AGE_DESTINATAIRE="${SAUVEGARDE_AGE_DESTINATAIRE:-$(lire_env SAUVEGARDE_AGE_DESTINATAIRE)}"

command -v python3 >/dev/null 2>&1 || { echo "✘ python3 absent du serveur." >&2; exit 1; }

mkdir -p "$DEST"
chmod 700 "$DEST"
DEST_ABS="$(cd "$DEST" && pwd)"

PROBLEMES=""
probleme() { echo "  ✘ $*" >&2; PROBLEMES="${PROBLEMES}$*"$'\n'; }
ok() { echo "  ✔ $*"; }
taille() { du -h "$1" | cut -f1; }
MANIFESTE=""
noter() { MANIFESTE="${MANIFESTE}$*"$'\n'; }
# Sans `grep -q` : sous `pipefail`, grep qui sort au premier résultat peut
# faire échouer `docker ps` sur un tube fermé — et le conteneur passer pour
# arrêté.
conteneur_actif() { docker ps --format '{{.Names}}' | grep -x "$1" >/dev/null; }

echo "Sauvegarde NØDE OS → $DEST"

# ── 1. PostgreSQL ────────────────────────────────────────────────────────────
# Le format, et les tables sauvegardées sans leur contenu : voir
# ops/lib/sauvegarde-postgres.sh.
#
# ⚠️  On se connecte en `nodeos_backup`, PAS en `nodeos_owner`.
#
#     `FORCE ROW LEVEL SECURITY` s'applique aussi au propriétaire des tables :
#     un pg_dump lancé par nodeos_owner ÉCHOUE, et l'erreur est explicite —
#     « query would be affected by row-level security policy ». Une base durcie
#     n'est donc pas sauvegardable par son propriétaire.
#
#     `nodeos_backup` a BYPASSRLS (une sauvegarde doit tout lire) mais aucun
#     droit d'écriture ni sur le schéma. Cf. postgres/init/00-create-owner.sh.
sauver_postgres() {
  local dump="$DEST/postgres-$POSTGRES_DB.dump" entrees
  if [ -z "${BACKUP_DB_PASSWORD:-}" ]; then
    probleme "PostgreSQL : BACKUP_DB_PASSWORD manquant dans .env — voir postgres/init/00-create-owner.sh"
    return
  fi
  if ! docker exec -e PGPASSWORD="$BACKUP_DB_PASSWORD" "$PG_CONTAINER" \
       psql -U nodeos_backup -d "$POSTGRES_DB" -tAc "SELECT 1" >/dev/null 2>&1; then
    probleme "PostgreSQL : le rôle nodeos_backup est absent ou son mot de passe est faux.
     Sur une installation existante (volume déjà créé, l'init ne rejoue pas), le créer avec :
       docker exec -i -e PGPASSWORD=\"\$POSTGRES_PASSWORD\" $PG_CONTAINER \\
         psql -U \$POSTGRES_USER -d \$POSTGRES_DB <<'SQL'
       CREATE ROLE nodeos_backup LOGIN NOSUPERUSER BYPASSRLS PASSWORD '<mot de passe>';
       GRANT USAGE ON SCHEMA public TO nodeos_backup;
       GRANT SELECT ON ALL TABLES IN SCHEMA public TO nodeos_backup;
       GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO nodeos_backup;
       ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public GRANT SELECT ON TABLES TO nodeos_backup;
       ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO nodeos_backup;
       SQL"
    return
  fi

  # ⚠️  pg_dump n'écrit RIEN s'il ne peut pas tout lire : une seule table, une
  #     seule séquence refusée à nodeos_backup, et la sauvegarde de PostgreSQL
  #     est vide — c'est arrivé la nuit du 07/10/2026, après la première
  #     séquence du schéma (migrations 059 et 064). L'outil de migration refuse
  #     désormais ce cas ; ici, l'erreur de pg_dump part dans le journal.
  if ! docker exec -e PGPASSWORD="$BACKUP_DB_PASSWORD" "$PG_CONTAINER" \
       pg_dump -U nodeos_backup -d "$POSTGRES_DB" "${OPTIONS_PG_DUMP[@]}" > "$dump"; then
    probleme "PostgreSQL : pg_dump a échoué"
    return
  fi

  # Contrôle immédiat : un dump illisible se détecte MAINTENANT, pas le jour de
  # la restauration.
  #
  # Le fichier est copié DANS le conteneur avant vérification : le format
  # `custom` doit pouvoir se positionner dans le fichier, et un flux `stdin`
  # issu d'un tube n'est pas « seekable » — `pg_restore --list` échoue alors sur
  # « did not find magic string in file header », en laissant croire à un dump
  # corrompu alors qu'il est intact.
  if ! docker cp "$dump" "$PG_CONTAINER:/tmp/verify.dump" >/dev/null; then
    probleme "PostgreSQL : copie du dump dans le conteneur impossible"
    return
  fi
  entrees=$(docker exec "$PG_CONTAINER" pg_restore --list /tmp/verify.dump 2>/dev/null | wc -l | tr -d ' ') || true
  docker exec "$PG_CONTAINER" rm -f /tmp/verify.dump >/dev/null 2>&1 || true
  if [ "${entrees:-0}" -gt 20 ] 2>/dev/null; then
    ok "PostgreSQL : $(taille "$dump"), lisible ($entrees entrées dans la table des matières)"
  else
    probleme "PostgreSQL : dump illisible ou vide (table des matières : ${entrees:-0} ligne(s))"
  fi
}

# ── 2. Chaque site Frappe ────────────────────────────────────────────────────
#
# Identifiants MariaDB : un fichier d'options 0600 créé DANS le conteneur, lu
# sur l'entrée standard. En argument (`-p…`), le mot de passe se lirait dans
# `ps` pendant toute la durée du dump.
#
# Valeurs entre guillemets : dans un fichier d'options, un « # » ouvre un
# commentaire, même au milieu d'une ligne — un mot de passe qui en contient un
# serait tronqué.
option_mariadb() {
  local v=$1
  v=${v//\\/\\\\}
  v=${v//\"/\\\"}
  printf '"%s"' "$v"
}
mariadb_exec() {
  local utilisateur="$1" mdp="$2"
  shift 2
  printf '[client]\nuser=%s\npassword=%s\n' "$(option_mariadb "$utilisateur")" "$(option_mariadb "$mdp")" \
    | docker exec -i "$MARIADB_CONTAINER" sh -c \
        'f=$(mktemp) || exit 1; cat > "$f"; c="$1"; shift; "$c" --defaults-extra-file="$f" "$@"; r=$?; rm -f "$f"; exit $r' \
        _ "$@"
}
json_champ() {
  python3 -c 'import json, sys
v = json.load(open(sys.argv[1])).get(sys.argv[2], "")
print(v if isinstance(v, str) else "")' "$1" "$2" 2>/dev/null || true
}

sauver_site() {
  local site="$1"
  local dossier="$DEST/frappe/$site"
  local base mdp tables utilisateurs lecture creees etat sur_disque dans_archive
  mkdir -p "$dossier"

  # a. site_config.json : SA clé de chiffrement, et les identifiants de sa base.
  if ! docker exec "$FRAPPE_CONTAINER" sh -c 'cat ~/frappe-bench/sites/"$1"/site_config.json' _ "$site" \
       > "$dossier/site_config.json" 2>/dev/null; then
    probleme "$site : site_config.json illisible — site non sauvegardé"
    return
  fi
  if [ -z "$(json_champ "$dossier/site_config.json" encryption_key)" ]; then
    probleme "$site : encryption_key ABSENTE de site_config.json — les secrets de sa base seraient irrécupérables"
  fi
  base=$(json_champ "$dossier/site_config.json" db_name)
  mdp=$(json_champ "$dossier/site_config.json" db_password)
  if [ -z "$base" ] || [ -z "$mdp" ]; then
    probleme "$site : db_name ou db_password absent de site_config.json — base non sauvegardée"
    return
  fi

  # b. La base. Les compteurs sont relevés juste avant le dump : verify-restore.sh
  #    les compare à la base rejouée.
  tables=$(mariadb_exec "$base" "$mdp" mariadb -N -e \
    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'" \
    "$base" 2>/dev/null) || tables=""
  if [ -z "$tables" ]; then
    probleme "$site : connexion refusée à la base $base — base non sauvegardée"
    return
  fi
  utilisateurs=$(mariadb_exec "$base" "$mdp" mariadb -N -e 'SELECT COUNT(*) FROM `tabUser`' "$base" 2>/dev/null) || utilisateurs=""
  if ! mariadb_exec "$base" "$mdp" mariadb-dump --single-transaction --quick --routines --triggers "$base" \
       | gzip > "$dossier/mariadb.sql.gz"; then
    probleme "$site : le dump de la base $base a échoué"
    return
  fi
  # Un dump coupé en route peut rester un gzip valide : seule sa dernière ligne,
  # « -- Dump completed », prouve qu'il est allé au bout.
  lecture=$(gzip -dc "$dossier/mariadb.sql.gz" \
    | awk '/^CREATE TABLE /{n++} NF{fin=$0} END{print n+0, (fin ~ /^-- Dump completed/ ? "complet" : "tronqué")}') \
    || lecture="0 illisible"
  read -r creees etat <<< "$lecture"
  if [ "$etat" != "complet" ]; then
    probleme "$site : dump de la base $etat"
  elif [ "$creees" != "$tables" ]; then
    probleme "$site : $creees tables dans le dump, $tables dans la base"
  else
    ok "$site — base : $tables tables, ${utilisateurs:-?} utilisateurs, $(taille "$dossier/mariadb.sql.gz")"
  fi

  # c. Les pièces jointes. Sans elles, chaque fiche restaurée pointe vers un
  #    fichier qui n'existe plus.
  sur_disque=$(docker exec "$FRAPPE_CONTAINER" sh -c \
    'cd ~/frappe-bench/sites/"$1" && find public/files private/files -type f 2>/dev/null | wc -l' _ "$site" \
    | tr -d ' ') || sur_disque=""
  if ! docker exec "$FRAPPE_CONTAINER" sh -c '
         cd ~/frappe-bench/sites/"$1" || exit 1
         set --
         for d in public/files private/files; do [ -d "$d" ] && set -- "$@" "$d"; done
         [ $# -gt 0 ] || set -- -T /dev/null
         exec tar -czf - "$@"' _ "$site" > "$dossier/fichiers.tar.gz"; then
    probleme "$site : archivage des pièces jointes impossible"
    return
  fi
  dans_archive=$(tar -tvzf "$dossier/fichiers.tar.gz" 2>/dev/null | grep -c '^-') || true
  if [ "$dans_archive" = "$sur_disque" ]; then
    ok "$site — pièces jointes : $sur_disque fichier(s), $(taille "$dossier/fichiers.tar.gz")"
  else
    probleme "$site : ${dans_archive:-0} pièce(s) jointe(s) archivée(s) sur ${sur_disque:-?}"
  fi

  noter "frappe_site=$site base=$base tables=$tables utilisateurs=${utilisateurs:-0} fichiers=${sur_disque:-0}"
}

sauver_sites_frappe() {
  local sites site
  if ! conteneur_actif "$FRAPPE_CONTAINER" || ! conteneur_actif "$MARIADB_CONTAINER"; then
    probleme "Frappe : $FRAPPE_CONTAINER ou $MARIADB_CONTAINER arrêté — aucun site sauvegardé"
    return
  fi
  # Tout dossier de sites/ qui a un site_config.json est un site. `bench
  # drop-site` déplace un site supprimé dans archived_sites/, hors de cette
  # liste.
  sites=$(docker exec "$FRAPPE_CONTAINER" sh -c \
    'cd ~/frappe-bench/sites && for f in */site_config.json; do [ -f "$f" ] && echo "${f%/site_config.json}"; done' \
    2>/dev/null) || true
  if [ -z "$sites" ]; then
    probleme "Frappe : aucun site trouvé dans ~/frappe-bench/sites"
    return
  fi
  echo "  $(echo "$sites" | wc -l | tr -d ' ') site(s) : $(echo "$sites" | tr '\n' ' ')"
  for site in $sites; do
    sauver_site "$site"
  done
}

# ── 3. Plateforme d'agents ───────────────────────────────────────────────────
sauver_agents() {
  local copie="$DEST_ABS/agent_platform.db" verdict integrite tables
  if ! conteneur_actif "$AGENT_CONTAINER"; then
    probleme "plateforme d'agents : $AGENT_CONTAINER arrêté — sa base n'est pas sauvegardée"
    return
  fi
  # L'API de sauvegarde de SQLite, pas une copie du fichier : le service écrit
  # en continu, et une copie à chaud peut saisir une page à moitié écrite.
  if ! docker exec "$AGENT_CONTAINER" python3 -c '
import os, sqlite3, sys, tempfile
source = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)
descripteur, chemin = tempfile.mkstemp(suffix=".db")
os.close(descripteur)
try:
    copie = sqlite3.connect(chemin)
    source.backup(copie)
    copie.close()
    with open(chemin, "rb") as fichier:
        sys.stdout.buffer.write(fichier.read())
finally:
    os.unlink(chemin)
' "$AGENT_DB" > "$copie"; then
    probleme "plateforme d'agents : copie de $AGENT_DB impossible"
    return
  fi
  verdict=$(python3 -c '
import sqlite3, sys
base = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)
integrite = base.execute("pragma integrity_check").fetchone()[0]
tables = base.execute("select count(*) from sqlite_master where type = ?", ("table",)).fetchone()[0]
print(integrite, tables)' "$copie" 2>&1) || verdict="illisible 0"
  read -r integrite tables <<< "$verdict"
  if [ "$integrite" = "ok" ] && [ "${tables:-0}" -gt 0 ] 2>/dev/null; then
    ok "plateforme d'agents : $tables tables, $(taille "$copie")"
    noter "agent_tables=$tables"
  else
    probleme "plateforme d'agents : copie inutilisable ($verdict)"
  fi
}

# ── 4. Enregistrements Sessions IA ───────────────────────────────────────────
sauver_sessions() {
  local archive="$DEST/sessions-audio.tar.gz" sur_disque dans_archive
  if ! conteneur_actif "$LAUNCHER_CONTAINER"; then
    probleme "Sessions IA : $LAUNCHER_CONTAINER arrêté — enregistrements non sauvegardés"
    return
  fi
  sur_disque=$(docker exec "$LAUNCHER_CONTAINER" sh -c 'find "$1" -type f | wc -l' _ "$SESSIONS_DIR" \
    | tr -d ' ') || sur_disque=""
  if ! docker exec "$LAUNCHER_CONTAINER" tar -czf - -C "$SESSIONS_DIR" . > "$archive"; then
    probleme "Sessions IA : archivage de $SESSIONS_DIR impossible"
    return
  fi
  dans_archive=$(tar -tvzf "$archive" 2>/dev/null | grep -c '^-') || true
  if [ "$dans_archive" = "$sur_disque" ]; then
    ok "Sessions IA : $sur_disque fichier(s), $(taille "$archive")"
    noter "sessions_fichiers=$sur_disque"
  else
    probleme "Sessions IA : ${dans_archive:-0} fichier(s) archivé(s) sur ${sur_disque:-?}"
  fi
}

# ── 4 bis. Originaux des Documents d'entreprise ──────────────────────────────
# Leur texte est dans PostgreSQL ; les fichiers d'origine, que l'entreprise
# retélécharge, sont sur le volume `documents_entreprise` (docs/documents-entreprise.md).
sauver_documents() {
  local archive="$DEST/documents-entreprise.tar.gz" sur_disque dans_archive
  if ! conteneur_actif "$LAUNCHER_CONTAINER"; then
    probleme "Documents d'entreprise : $LAUNCHER_CONTAINER arrêté — originaux non sauvegardés"
    return
  fi
  # Un volume encore jamais écrit n'a pas de dossier : zéro fichier, pas une panne.
  docker exec "$LAUNCHER_CONTAINER" mkdir -p "$DOCUMENTS_DIR" 2>/dev/null || true
  sur_disque=$(docker exec "$LAUNCHER_CONTAINER" sh -c 'find "$1" -type f | wc -l' _ "$DOCUMENTS_DIR" \
    | tr -d ' ') || sur_disque=""
  if ! docker exec "$LAUNCHER_CONTAINER" tar -czf - -C "$DOCUMENTS_DIR" . > "$archive"; then
    probleme "Documents d'entreprise : archivage de $DOCUMENTS_DIR impossible"
    return
  fi
  dans_archive=$(tar -tvzf "$archive" 2>/dev/null | grep -c '^-') || true
  if [ "$dans_archive" = "$sur_disque" ]; then
    ok "Documents d'entreprise : $sur_disque original(aux), $(taille "$archive")"
    noter "documents_fichiers=$sur_disque"
  else
    probleme "Documents d'entreprise : ${dans_archive:-0} fichier(s) archivé(s) sur ${sur_disque:-?}"
  fi
}

# ── 5. Certificats Caddy ─────────────────────────────────────────────────────
# Un avertissement, pas un échec : un certificat se redemande.
sauver_caddy() {
  local archive="$DEST/caddy-data.tar.gz"
  if ! conteneur_actif "$CADDY_CONTAINER"; then
    echo "  ⚠ $CADDY_CONTAINER arrêté — certificats non archivés" >&2
    return
  fi
  if docker exec "$CADDY_CONTAINER" tar -czf - -C /data . > "$archive"; then
    ok "certificats Caddy : $(taille "$archive")"
  else
    rm -f "$archive"
    echo "  ⚠ archivage des certificats Caddy échoué" >&2
  fi
}

echo "PostgreSQL…"
sauver_postgres
echo "Sites Frappe…"
sauver_sites_frappe
echo "Plateforme d'agents…"
sauver_agents
echo "Sessions IA…"
sauver_sessions
echo "Documents d'entreprise…"
sauver_documents
echo "Certificats Caddy…"
sauver_caddy

# ── 6. Manifeste ─────────────────────────────────────────────────────────────
# Sert à la vérification de restauration : on compare les compteurs d'après
# restauration à ceux relevés ici.
echo "Manifeste…"
{
  echo "date_utc=$STAMP"
  echo "postgres_db=$POSTGRES_DB"
  if [ -n "${BACKUP_DB_PASSWORD:-}" ]; then
    docker exec -e PGPASSWORD="$BACKUP_DB_PASSWORD" "$PG_CONTAINER" \
      psql -U nodeos_backup -d "$POSTGRES_DB" -tAc \
      "SELECT 'pg_tenants='||(SELECT count(*) FROM user_directory)||E'\n'||
              'pg_migrations='||(SELECT count(*) FROM schema_migrations)" 2>/dev/null || true
  fi
  # Pour qui restaure : ces tables reviennent VIDES, et c'est voulu.
  echo "pg_tables_sans_contenu=${TABLES_SANS_CONTENU[*]}"
  printf '%s' "$MANIFESTE"
} > "$DEST/MANIFEST"
sed 's/^/  /' "$DEST/MANIFEST"

# ── 7. Rotation ──────────────────────────────────────────────────────────────
echo "Rotation (> $RETENTION_DAYS jours)…"
PURGED=0
if [ -d "$BACKUP_DIR" ]; then
  while IFS= read -r old; do
    rm -rf "$old"
    PURGED=$((PURGED + 1))
  done < <(find "$BACKUP_DIR" -maxdepth 1 -mindepth 1 -type d \
             -mtime "+$RETENTION_DAYS" 2>/dev/null || true)
fi
ok "$PURGED sauvegarde(s) purgée(s), $(find "$BACKUP_DIR" -maxdepth 1 -mindepth 1 -type d | wc -l | tr -d ' ') conservée(s)"

# ── 8. Archive chiffrée, que le Mac de l'éditeur vient chercher ──────────────
#
# Jusqu'au 15/09/2026, les sauvegardes dormaient sur le MÊME disque que la
# production, les clés de chiffrement à côté : une panne du serveur, un incident
# chez l'hébergeur ou un accès root compromis emportait les données ET leurs
# sauvegardes d'un seul coup.
#
# L'archive est chiffrée ICI avec `age`, pour une clé PUBLIQUE : le serveur sait
# chiffrer, il ne sait pas déchiffrer. La clé privée ne vit que dans le trousseau
# du Mac de l'éditeur (`ops/installer-copie-mac.sh`) et dans son gestionnaire de
# mots de passe. Une copie volée, interceptée ou oubliée ne livre donc rien.
#
# Le Mac vient CHERCHER (`ops/recuperer-sauvegardes.sh`) : un serveur ne peut
# pas joindre un portable, et ne doit pas pouvoir.
#
# ⚠️  Écrite sous un nom `.envoi`, renommée une fois complète : le Mac ne
#     rapatrie jamais une archive à moitié écrite.
SUFFIXE=""
if [ -n "$PROBLEMES" ]; then
  printf '%s' "$PROBLEMES" > "$DEST/INCOMPLETE"
  SUFFIXE="-incomplete"
fi

if [ -n "${SAUVEGARDE_AGE_DESTINATAIRE:-}" ]; then
  echo "Archive chiffrée…"
  if ! command -v age >/dev/null 2>&1; then
    probleme "age absent du serveur — apt-get install age"
  else
    mkdir -p "$CHIFFREES_DIR"
    chmod 700 "$CHIFFREES_DIR"
    ARCHIVE="$CHIFFREES_DIR/nodeos-$STAMP$SUFFIXE.tar.age"
    # `--transform` : le .env entre dans l'archive sous
    # `<horodatage>/configuration.env`, à côté de la sauvegarde qu'il permet de
    # relire — sans jamais être recopié en clair dans backups/.
    if tar -cf - -C "$DEST_ABS/.." "$STAMP" -C "$RACINE" \
           --transform "s|^\\.env\$|$STAMP/configuration.env|" .env \
         | age -r "$SAUVEGARDE_AGE_DESTINATAIRE" -o "$ARCHIVE.envoi" \
       && head -c 22 "$ARCHIVE.envoi" | grep "age-encryption.org/v1" >/dev/null; then
      chmod 600 "$ARCHIVE.envoi"
      mv "$ARCHIVE.envoi" "$ARCHIVE"
      ok "$(taille "$ARCHIVE") — $ARCHIVE"
    else
      rm -f "$ARCHIVE.envoi"
      probleme "chiffrement de l'archive impossible"
    fi
    find "$CHIFFREES_DIR" -maxdepth 1 -name 'nodeos-*.tar.age' -mtime "+$RETENTION_DAYS" -delete 2>/dev/null || true
  fi
else
  echo "  ⚠ aucune archive chiffrée : SAUVEGARDE_AGE_DESTINATAIRE absent du .env." >&2
  echo "    Les sauvegardes restent sur ce seul disque — voir ops/installer-copie-mac.sh" >&2
fi

echo
if [ -n "$PROBLEMES" ]; then
  printf '%s' "$PROBLEMES" > "$DEST/INCOMPLETE"
  echo "✘ Sauvegarde INCOMPLÈTE : $DEST" >&2
  printf '%s' "$PROBLEMES" | sed 's/^/    /' >&2
  exit 1
fi
echo "✔ Sauvegarde terminée : $DEST"
