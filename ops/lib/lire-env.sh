# shellcheck shell=bash
# ═════════════════════════════════════════════════════════════════════════════
# Lire une variable du .env SANS l'exécuter
#
#   . ./ops/lib/lire-env.sh
#   MOT_DE_PASSE=$(lire_env BACKUP_DB_PASSWORD)            depuis ./.env
#   CLE=$(lire_env LAUNCHER_ENCRYPTION_KEY autre/.env)     depuis un autre fichier
#
# ── Pourquoi pas `set -a && . ./.env` ───────────────────────────────────────
#
# Le .env est lu par Docker Compose, pas par bash, et n'obéit pas à la même
# grammaire. `MAIL_FROM=NØDE OS <support@node-tech.eu>` y est parfaitement
# valide ; bash, lui, y voit une affectation, la commande `OS`, puis deux
# redirections — erreur de syntaxe.
#
# Le 15/09/2026, ops/backup.sh chargeait ainsi le .env de production : lecture
# abandonnée à la ligne 95, SANS arrêter le script (`&&` neutralise `set -e`).
# Toutes les variables suivantes manquaient, dont SAUVEGARDE_AGE_DESTINATAIRE :
# l'archive chiffrée destinée au Mac n'était jamais produite, et rien ne le
# disait. Pire : une valeur qui ressemble à une commande aurait été EXÉCUTÉE.
#
# ── Ce que fait lire_env, comme Compose ─────────────────────────────────────
#
#   • la DERNIÈRE occurrence l'emporte ;
#   • des guillemets simples ou doubles autour de la valeur sont retirés ;
#   • hors guillemets, « # » précédé d'une espace ouvre un commentaire, et les
#     espaces de fin sont ignorées ;
#   • un `export ` en tête et un retour chariot Windows sont tolérés.
#
# Ce qu'il NE fait PAS : développer `${AUTRE}` ni les échappements entre
# guillemets. Aucune valeur du .env de production n'en contient (vérifié le
# 15/09/2026) ; si cela change, c'est ici qu'il faudra le dire.
# ═════════════════════════════════════════════════════════════════════════════

lire_env() {
  local nom="$1" fichier="${2:-.env}" ligne valeur
  ligne=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${nom}[[:space:]]*=" "$fichier" 2>/dev/null | tail -n 1) || true
  [ -n "$ligne" ] || return 0
  valeur=${ligne#*=}
  valeur=${valeur%$'\r'}
  valeur=${valeur#"${valeur%%[![:space:]]*}"}
  case "$valeur" in
    \"*) valeur=${valeur#\"}; valeur=${valeur%%\"*} ;;
    \'*) valeur=${valeur#\'}; valeur=${valeur%%\'*} ;;
    *)   valeur=${valeur%% #*}
         valeur=${valeur%"${valeur##*[![:space:]]}"} ;;
  esac
  printf '%s' "$valeur"
}
