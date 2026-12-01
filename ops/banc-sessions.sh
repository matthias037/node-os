#!/usr/bin/env bash
#
# Le banc d'essai des comptes-rendus de réunion — la vraie consigne, le vrai
# modèle, une séance écrite à la main.
#
#   ./ops/banc-sessions.sh --estimer                     dit ce que l'essai coûterait, SANS rien appeler
#   ./ops/banc-sessions.sh                               le modèle qui sert l'analyse aujourd'hui
#   ./ops/banc-sessions.sh --modele=mistral-medium-2604  un modèle précis, sur la même séance
#
# Ce qu'il mesure, et ce qu'il ne touche pas, est dit en tête de
# `launcher/scripts/banc-sessions.mts`. En deux mots : la consigne, l'appel et les
# contrôles sont ceux du produit ; la séance n'a jamais eu lieu. Rien n'est lu
# chez un client, rien n'est écrit, aucun crédit n'est débité.
#
# ⚠️  UN APPEL = DE L'ARGENT chez le fournisseur : de l'ordre d'un tiers de
#     centime sur Mistral Large 3, d'un centime et demi sur Medium 3.5. Le script
#     affiche l'estimation avant d'appeler, et `--estimer` s'arrête là.
#
# ── La clé du fournisseur ────────────────────────────────────────────────────
#
# Elle est lue dans ~/.config/nodeos/mistral.key et ne vit que dans
# l'environnement du processus d'essai : rien n'est écrit sur le disque, rien ne
# s'affiche. Sans ce fichier, elle est demandée sans écho. `--estimer` n'en a
# pas besoin.

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLE="${NODEOS_CLE_MISTRAL:-$HOME/.config/nodeos/mistral.key}"

ESTIMER=0
for a in "$@"; do
  [ "$a" = "--estimer" ] && ESTIMER=1
done

if [ "$ESTIMER" -eq 0 ]; then
  if [ -z "${MISTRAL_API_KEY:-}" ]; then
    if [ -r "$CLE" ]; then
      MISTRAL_API_KEY="$(tr -d '[:space:]' < "$CLE")"
    else
      printf '  Clé du fournisseur (ne s'"'"'affiche pas) : '
      read -rs MISTRAL_API_KEY || true
      echo
      MISTRAL_API_KEY="$(printf '%s' "$MISTRAL_API_KEY" | tr -d '[:space:]')"
    fi
  fi
  if [ -z "$MISTRAL_API_KEY" ]; then
    echo "  Aucune clé — banc abandonné."
    exit 1
  fi
  export MISTRAL_API_KEY
fi

cd "$RACINE/launcher"
exec node --import ./tests/resolution.mjs scripts/banc-sessions.mts "$@"
