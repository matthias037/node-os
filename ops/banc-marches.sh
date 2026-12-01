#!/usr/bin/env bash
#
# Le banc d'essai du résumé d'un avis de marché public — le vrai code, de vrais
# avis du BOAMP, et, sauf `--estimer`, le vrai modèle.
#
#   ./ops/banc-marches.sh --choisir                     des avis ouverts à essayer (gratuit)
#   ./ops/banc-marches.sh --estimer 26-93116 26-98464   ce qui partirait, et son prix (gratuit)
#   ./ops/banc-marches.sh --estimer --texte 26-93116    … avec le texte préparé, tel qu'il part
#   ./ops/banc-marches.sh 26-93116 26-98464             un appel au modèle par avis (payant)
#
#   ./ops/banc-marches.sh --courrier --estimer 26-93116        les six brouillons d'e-mail : ce qui partirait (gratuit)
#   ./ops/banc-marches.sh --courrier 26-93116                  un appel par genre de message (payant)
#   ./ops/banc-marches.sh --courrier --genre=question 26-93116 un seul genre ; --precision="…" pour le texte de la personne
#
# Ce qu'il mesure, et ce qu'il ne touche pas, est dit en tête de
# `launcher/scripts/banc-marches.mts`. En deux mots : la lecture de l'avis, la
# consigne, l'appel et les contrôles sont ceux du produit ; rien n'est lu chez
# un client, rien n'est écrit, aucun crédit n'est débité.
#
# ⚠️  UN AVIS = UN APPEL = DE L'ARGENT chez le fournisseur : de l'ordre d'un
#     dixième de centime. Le script dit l'estimation avant chaque appel et
#     s'arrête à 3 centimes ; `--estimer` et `--choisir` n'appellent rien.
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
  { [ "$a" = "--estimer" ] || [ "$a" = "--choisir" ]; } && GRATUIT=1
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
exec node --no-warnings --import ./tests/resolution.mjs scripts/banc-marches.mts "$@"
