#!/usr/bin/env bash
#
# Le banc d'essai des actions proposées de NØDE Mail — le vrai code, des
# e-mails inventés, et, sauf `--estimer` et `--depense`, le vrai modèle.
#
#   ./ops/banc-propositions-mail.sh --estimer     ce qui partirait, et son prix (gratuit)
#   ./ops/banc-propositions-mail.sh               un appel par e-mail lu (payant)
#   ./ops/banc-propositions-mail.sh 3 8           seulement ces e-mails-là (payant)
#   ./ops/banc-propositions-mail.sh --depense     ce que le banc a dépensé depuis le début (gratuit)
#
# Ce qu'il mesure, et ce qu'il ne touche pas, est dit en tête de
# `launcher/scripts/banc-propositions-mail.mts`. En deux mots : la décision de
# lire, la demande, la consigne, l'appel et la relecture sont ceux du produit ;
# aucune boîte n'est lue, rien n'est écrit en base.
#
# ⚠️  UN E-MAIL LU = UN APPEL = DE L'ARGENT chez le fournisseur : de l'ordre de
#     deux à quatre centièmes de centime. Le banc tient son compte d'une fois
#     sur l'autre (~/.config/nodeos/banc-propositions-mail.micros) et s'arrête à
#     5 centimes en tout.
#
# ── La clé du fournisseur ────────────────────────────────────────────────────
#
# Elle est lue dans ~/.config/nodeos/mistral.key et ne vit que dans
# l'environnement du processus d'essai : rien n'est écrit sur le disque, rien ne
# s'affiche. Sans ce fichier, elle est demandée sans écho.

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLE="${NODEOS_CLE_MISTRAL:-$HOME/.config/nodeos/mistral.key}"

GRATUIT=0
for a in "$@"; do
  { [ "$a" = "--estimer" ] || [ "$a" = "--depense" ]; } && GRATUIT=1
done

if [ "$GRATUIT" -eq 0 ]; then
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
exec node --no-warnings --import ./tests/resolution.mjs scripts/banc-propositions-mail.mts "$@"
