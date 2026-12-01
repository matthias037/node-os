#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Prouve qu'une copie gardée sur ce Mac se restaure vraiment
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/verifier-copie-mac.sh                     la copie la plus récente
#   ARCHIVE=/chemin/nodeos-….tar.age ./ops/verifier-copie-mac.sh
#
# « Une sauvegarde jamais restaurée ne compte pas. » Une copie qui dort ici peut
# être tronquée, chiffrée pour une autre clé, ou issue d'une sauvegarde déjà
# défectueuse — rien ne le dit tant qu'on ne la rejoue pas.
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   1. renvoie l'archive CHIFFRÉE au serveur, dans un dossier temporaire ;
#   2. lui passe la clé privée par l'entrée standard de ssh, jamais en argument
#      ni dans un fichier : elle ne vit sur le serveur que le temps du
#      déchiffrement, en mémoire ;
#   3. déchiffre, et rejoue la sauvegarde dans une base JETABLE avec
#      `ops/verify-restore.sh` — la production n'est pas touchée ;
#   4. efface le dossier temporaire, réussite ou échec.
#
# La clé vient du trousseau (ops/installer-copie-mac.sh). `IDENTITE_FICHIER`
# ne sert qu'aux essais du script lui-même, avec une clé jetable.

set -euo pipefail

VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS=(-i "$CLE_VPS" -o BatchMode=yes -o IPQoS=none -o ConnectTimeout=20 -o ServerAliveInterval=15)
SERVICE="NODE OS sauvegardes age"
DOSSIER="${DOSSIER:-$HOME/Sauvegardes NODE OS}"

if [ -z "${ARCHIVE:-}" ]; then
  ARCHIVE=$(ls -1 "$DOSSIER"/nodeos-*.tar.age 2>/dev/null | sort | tail -1 || true)
fi
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "  ✘ Aucune archive à vérifier dans « $DOSSIER »."
  exit 1
fi

lire_identite() {
  if [ -n "${IDENTITE_FICHIER:-}" ]; then
    grep '^AGE-SECRET-KEY-' "$IDENTITE_FICHIER"
  else
    security find-generic-password -s "$SERVICE" -w
  fi
}

NOM=$(basename "$ARCHIVE")
TEMP="/opt/nodeos/backups/.verification-$(date +%s)-$$"

echo
echo "  ── Restauration d'une copie de ce Mac ──"
echo "     $NOM ($(du -h "$ARCHIVE" | cut -f1))"
echo

ssh -n "${SSH_OPTS[@]}" "$VPS" "mkdir -m 700 '$TEMP'"
if ! scp -q "${SSH_OPTS[@]}" "$ARCHIVE" "$VPS:$TEMP/$NOM"; then
  ssh -n "${SSH_OPTS[@]}" "$VPS" "rm -rf '$TEMP'"
  echo "  ✘ L'archive n'a pas pu être renvoyée au serveur."
  exit 1
fi

# Programme distant ENCODÉ en argument : l'entrée standard porte la clé, elle
# ne peut donc pas porter aussi le programme.
PROG='
set -euo pipefail
TEMP="$1"
NOM="$2"
trap "rm -rf \"$TEMP\"" EXIT
IDENTITE=$(cat)
cd "$TEMP"
if ! age -d -i <(printf "%s\n" "$IDENTITE") "$NOM" | tar -xf -; then
  unset IDENTITE
  echo "  ✘ déchiffrement impossible : archive abîmée, ou chiffrée pour une autre clé." >&2
  exit 1
fi
unset IDENTITE
rm -f "$NOM"
STAMP=$(ls -1d 20*Z 2>/dev/null | head -1)
if [ -z "$STAMP" ]; then
  echo "  ✘ l archive déchiffrée ne contient aucune sauvegarde." >&2
  exit 1
fi
echo "  ✓ déchiffrée : sauvegarde $STAMP"
echo
cd /opt/nodeos
# ARCHIVE_CHIFFREE=1 : la configuration et sa LAUNCHER_ENCRYPTION_KEY ne
# voyagent que dans l archive, et doivent donc y être.
ARCHIVE_CHIFFREE=1 ./ops/verify-restore.sh "$TEMP/$STAMP" </dev/null
'
B64=$(printf '%s' "$PROG" | base64 | tr -d '\n')

# `caffeinate -i` : la vérification dure une à deux minutes, et un Mac qui se
# met en veille pendant ce temps coupe la connexion — le 15/09/2026, un rejeu
# a ainsi « bloqué » 1 h 45 sur une base qui se restaure en 6 s. Le serveur
# efface tout derrière lui, mais la preuve, elle, n'est pas faite.
lire_identite | caffeinate -i ssh "${SSH_OPTS[@]}" "$VPS" \
  "f=\$(mktemp); printf %s '$B64' | base64 -d > \$f; bash \$f '$TEMP' '$NOM'; r=\$?; rm -f \$f; exit \$r"
