# shellcheck shell=bash
# ══════════════════════════════════════════════════════════════════
# Une VRAIE base PostgreSQL, jetable, montée comme celle du serveur.
#
#   . "$RACINE/ops/lib/base-jetable.sh"
#   monter_base_jetable connecteurs
#
# ── Ce que fait `monter_base_jetable` ───────────────────────────────────────
#
#   1. monte une base PostgreSQL vide dans un dossier temporaire, sur cette
#      machine, joignable d'elle seule ;
#   2. y crée les rôles comme sur le serveur (`postgres/init/00-create-owner.sh`)
#      et applique TOUTES les migrations avec le vrai outil (`migrate.mjs up`) ;
#   3. arme l'arrêt de la base et l'effacement du dossier pour la sortie du
#      script appelant, qu'il réussisse ou non.
#
# Elle laisse à l'appelant : `PG_BIN` (et le `PATH` qui va avec), `TRAVAIL`,
# `PORT`, `MDP`, et `PGHOST` / `PGPORT` / `PGUSER` réglés sur le compte
# d'amorçage — celui qui voit tout, comme `nodeos_bootstrap` sur le serveur.
#
# ⚠️  RIEN ne touche au serveur ni à une base existante : la base est créée
#     ici, pour l'occasion, et détruite à la fin. Aucun secret n'est requis.
#
# Il faut les programmes de PostgreSQL sur la machine (`brew install
# postgresql@16`). Sans eux, la fonction le dit et arrête le script.
#
# Appelant : `RACINE` doit désigner la racine du dépôt, et le script tourner
# sous `set -euo pipefail`.
# ══════════════════════════════════════════════════════════════════

# Arrête la base et efface son dossier. Armée par `monter_base_jetable`.
_nettoyer_base_jetable() {
  code=$?
  # Un échec de PostgreSQL lui-même ne se comprend qu'à son journal : on le
  # montre avant d'effacer le dossier qui le contient.
  if [ "$code" -ne 0 ] && [ -s "${TRAVAIL:-}/journal" ]; then
    echo "── journal de PostgreSQL ──" >&2
    tail -15 "$TRAVAIL/journal" >&2
  fi
  if [ -f "${TRAVAIL:-}/donnees/postmaster.pid" ]; then
    pg_ctl -D "$TRAVAIL/donnees" -m immediate stop >/dev/null 2>&1 || true
  fi
  # Deux gardes avant d'effacer : le chemin n'est pas vide, et c'est bien le nôtre.
  case "${TRAVAIL:-}" in
    */nodeos-essai-*.*) rm -rf "${TRAVAIL:?}" ;;
  esac
  exit "$code"
}

# $1 : une étiquette pour le dossier temporaire (« connecteurs », « sauvegarde »).
monter_base_jetable() {
  local etiquette=$1 dossier

  # ── Où sont les programmes de PostgreSQL ──────────────────────────────────
  PG_BIN="${PG_BIN:-}"
  if [ -z "$PG_BIN" ]; then
    for dossier in \
      /opt/homebrew/opt/postgresql@17/bin /opt/homebrew/opt/postgresql@16/bin /opt/homebrew/opt/postgresql@15/bin \
      /usr/local/opt/postgresql@17/bin /usr/local/opt/postgresql@16/bin /usr/local/opt/postgresql@15/bin \
      /usr/lib/postgresql/17/bin /usr/lib/postgresql/16/bin /usr/lib/postgresql/15/bin; do
      if [ -x "$dossier/initdb" ]; then PG_BIN="$dossier"; break; fi
    done
  fi
  if [ -z "$PG_BIN" ] && command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")"; fi
  if [ -z "$PG_BIN" ] || [ ! -x "$PG_BIN/initdb" ]; then
    echo "✘ PostgreSQL n'est pas installé sur cette machine (initdb introuvable)." >&2
    echo "  Installez-le — par exemple :  brew install postgresql@16" >&2
    echo "  ou indiquez son dossier :     PG_BIN=/chemin/vers/bin $0" >&2
    exit 1
  fi
  export PATH="$PG_BIN:$PATH"

  # ── Un dossier et un port pour cette fois ─────────────────────────────────
  TRAVAIL="$(mktemp -d "${TMPDIR:-/tmp}/nodeos-essai-$etiquette.XXXXXX")"
  PORT="${ESSAI_PG_PORT:-$(( 54000 + RANDOM % 900 ))}"
  # L'outil de migration refuse un mot de passe de moins de seize caractères :
  # celui-ci ne protège rien, la base n'écoute que cette machine et sera effacée.
  MDP="essai-local-0123456789"
  trap _nettoyer_base_jetable EXIT

  echo "PostgreSQL : $("$PG_BIN/postgres" --version | sed 's/postgres (PostgreSQL) //')  —  port $PORT  —  $TRAVAIL"
  echo

  # Un compte d'amorçage SUPERUTILISATEUR, comme celui que crée l'image
  # `postgres` sur le serveur. Les connexions locales sont admises sans mot de
  # passe : la base n'écoute que cette machine, le temps de l'essai.
  #
  # ⚠️  `LC_ALL=C` sur les deux commandes : lancé hors d'un terminal (ou avec une
  #     langue que la machine ne connaît pas), PostgreSQL s'arrête au démarrage sur
  #     « postmaster became multithreaded during startup ».
  LC_ALL=C initdb -D "$TRAVAIL/donnees" -U nodeos_bootstrap --auth=trust -E UTF8 --locale=C >/dev/null
  # Joignable de cette machine seulement, et par le réseau local seulement.
  #
  # ⚠️  Pas de socket Unix : son chemin ne peut pas dépasser une centaine de
  #     caractères, et un dossier temporaire profond le dépasse — PostgreSQL
  #     refuse alors de démarrer, sans autre explication que son journal.
  LC_ALL=C pg_ctl -D "$TRAVAIL/donnees" -l "$TRAVAIL/journal" -w \
    -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" start >/dev/null

  export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=nodeos_bootstrap
  createdb nodeos

  echo "1. Rôles, comme sur le serveur"
  PGDATABASE=nodeos POSTGRES_DB=nodeos POSTGRES_USER=nodeos_bootstrap OWNER_DB_PASSWORD="$MDP" BACKUP_DB_PASSWORD="$MDP" ADMIN_DB_PASSWORD="$MDP" \
    bash "$RACINE/postgres/init/00-create-owner.sh" | grep '^\[init\]' | sed 's/^/   /'
  echo

  echo "2. Toutes les migrations, avec le vrai outil"
  migrer_base_jetable up | tail -4 | sed 's/^/   /'
  echo
}

# L'outil de migration du dépôt, contre la base jetable, sous le compte
# propriétaire des tables — exactement comme le service `migrate` du serveur.
#
#   migrer_base_jetable up
#   migrer_base_jetable status
#
# `MIGRATEUR` désigne un autre exemplaire de l'outil : c'est ainsi qu'un essai
# lui fait jouer une migration fabriquée sans rien poser dans le dépôt.
migrer_base_jetable() {
  ( cd "$RACINE/launcher" && \
    DATABASE_URL_MIGRATE="postgres://nodeos_owner:$MDP@127.0.0.1:$PORT/nodeos" \
    APP_DB_PASSWORD="$MDP" WORKER_DB_PASSWORD="$MDP" \
    node "${MIGRATEUR:-scripts/migrate.mjs}" "$@" )
}
