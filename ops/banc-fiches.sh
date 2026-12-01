#!/usr/bin/env bash
#
# Le banc d'essai de l'assistant des marchés publics — le vrai code, de vrais
# avis du BOAMP, et, sauf `--estimer` et `--depense`, le vrai modèle.
#
#   ./ops/banc-fiches.sh --estimer 26-93116 26-98464        ce qui partirait, et son prix (gratuit)
#   ./ops/banc-fiches.sh --estimer --texte 26-93116         … avec la demande, telle qu'elle part
#   ./ops/banc-fiches.sh 26-93116 26-98464                  une fiche par avis : un appel chacun (payant)
#   ./ops/banc-fiches.sh --metier="Agence web…" 26-93116 …  les fiches, puis l'avis « votre métier ? » (payant)
#   ./ops/banc-fiches.sh --depense                          ce que le banc a dépensé depuis le début (gratuit)
#
# Ce qu'il mesure, et ce qu'il ne touche pas, est dit en tête de
# `launcher/scripts/banc-fiches.mts`. En deux mots : la lecture de l'avis, la
# demande, la consigne, l'appel et les garde-fous sont ceux du produit ; rien
# n'est lu chez un client, rien n'est écrit en base.
#
# ⚠️  UN AVIS = UN APPEL = DE L'ARGENT chez le fournisseur : de l'ordre de
#     deux centièmes de centime. Le banc tient son compte d'une fois sur l'autre
#     (~/.config/nodeos/banc-fiches.micros) et s'arrête à 1 € en tout — l'accord
#     du propriétaire, le 13/10/2026.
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
exec node --no-warnings --import ./tests/resolution.mjs scripts/banc-fiches.mts "$@"
