#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Rapatrie sur ce Mac les archives chiffrées des sauvegardes du serveur
# ═══════════════════════════════════════════════════════════════════════════
#
#   Lancé toutes les six heures par launchd, et à l'ouverture de session
#   (installé par ops/installer-copie-mac.sh). À la main :
#
#   ./ops/recuperer-sauvegardes.sh
#   DOSSIER=/autre/dossier ./ops/recuperer-sauvegardes.sh
#
# ── Pourquoi le Mac vient chercher ──────────────────────────────────────────
#
# Jusqu'au 15/09/2026, les sauvegardes dormaient sur le MÊME disque que la
# production : une panne du serveur, un incident chez l'hébergeur ou un accès
# root compromis emportait les données ET leurs sauvegardes d'un coup. Le
# serveur ne peut pas joindre un portable — et ne doit pas pouvoir : c'est donc
# ce Mac qui vient chercher.
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   • récupère TOUTES les archives du serveur absentes d'ici : un Mac resté
#     éteint une semaine rattrape la semaine entière au réveil, tant que le
#     serveur les garde (quatorze jours) ;
#   • chaque archive arrive sous un nom CACHÉ, son empreinte est comparée à
#     celle que le serveur a calculée, puis elle est renommée : jamais une
#     archive tronquée sous son vrai nom — la leçon de l'envoi coupé des
#     installateurs, le 11/09/2026 ;
#   • garde soixante jours ici, plus longtemps que le serveur ;
#   • notifie si la copie la plus récente a plus de trois jours. Une coupure
#     passagère ne dit rien : seul le retard compte.
#
# Les archives sont chiffrées pour une clé qui n'est PAS sur ce disque en clair
# (elle est dans le trousseau) : ce dossier, à lui seul, ne livre rien.

set -uo pipefail

VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
DISTANT="${DISTANT:-/opt/nodeos/backups-chiffrees}"
DOSSIER="${DOSSIER:-$HOME/Sauvegardes NODE OS}"
RETENTION_JOURS="${RETENTION_JOURS:-60}"
ALERTE_JOURS="${ALERTE_JOURS:-3}"
SSH_OPTS=(-i "$CLE_VPS" -o BatchMode=yes -o IPQoS=none -o ConnectTimeout=20 -o ServerAliveInterval=15)

journal() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
notifier() {
  osascript -e "display notification \"$1\" with title \"NØDE OS — sauvegardes\"" >/dev/null 2>&1 || true
}

mkdir -p "$DOSSIER"
chmod 700 "$DOSSIER"

# Nom et empreinte de chaque archive, calculés PAR LE SERVEUR, en un seul
# aller-retour. `-n` : ssh ne consomme pas l'entrée standard.
LISTE=$(ssh -n "${SSH_OPTS[@]}" "$VPS" "cd '$DISTANT' 2>/dev/null && sha256sum nodeos-*.tar.age 2>/dev/null")
CODE=$?

RECUES=0
ECHECS=0
if [ -n "$LISTE" ]; then
  while read -r empreinte nom; do
    case "$nom" in
      nodeos-*.tar.age) ;;
      *) continue ;;
    esac
    [ -f "$DOSSIER/$nom" ] && continue
    partiel="$DOSSIER/.$nom.partiel"
    if scp -q "${SSH_OPTS[@]}" "$VPS:$DISTANT/$nom" "$partiel" 2>/dev/null \
       && [ "$(shasum -a 256 "$partiel" | cut -d' ' -f1)" = "$empreinte" ]; then
      chmod 600 "$partiel"
      mv "$partiel" "$DOSSIER/$nom"
      RECUES=$((RECUES + 1))
      journal "reçue : $nom"
    else
      rm -f "$partiel"
      ECHECS=$((ECHECS + 1))
      journal "ÉCHEC : $nom (transfert interrompu ou empreinte différente)"
    fi
  done <<< "$LISTE"
else
  journal "aucune archive lue sur le serveur (code $CODE) — injoignable, ou rien encore produit"
fi

find "$DOSSIER" -maxdepth 1 -name 'nodeos-*.tar.age' -mtime "+$RETENTION_JOURS" -delete 2>/dev/null

# ── Le seul signal qui compte : la fraîcheur de la copie la plus récente ──
PLUS_RECENTE=$(ls -1 "$DOSSIER" 2>/dev/null | grep -E '^nodeos-[0-9]{8}T[0-9]{6}Z\.tar\.age$' | sort | tail -1)
if [ -z "$PLUS_RECENTE" ]; then
  notifier "Aucune copie des sauvegardes sur ce Mac."
  journal "ALERTE : aucune copie sur ce Mac"
else
  STAMP="${PLUS_RECENTE#nodeos-}"
  STAMP="${STAMP%.tar.age}"
  EPOQUE=$(date -j -u -f "%Y%m%dT%H%M%SZ" "$STAMP" +%s 2>/dev/null || echo 0)
  AGE_JOURS=$(( ( $(date +%s) - EPOQUE ) / 86400 ))
  if [ "$AGE_JOURS" -ge "$ALERTE_JOURS" ]; then
    notifier "La copie la plus récente date de $AGE_JOURS jours."
    journal "ALERTE : la copie la plus récente date de $AGE_JOURS jours ($PLUS_RECENTE)"
  fi
fi
[ "$ECHECS" -gt 0 ] && notifier "$ECHECS archive(s) n'ont pas pu être récupérées."

date '+%Y-%m-%d %H:%M:%S' > "$DOSSIER/.derniere-recuperation"
journal "terminé : $RECUES reçue(s), $ECHECS échec(s), plus récente : ${PLUS_RECENTE:-aucune}"
[ "$ECHECS" -eq 0 ]
