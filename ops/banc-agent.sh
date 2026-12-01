#!/usr/bin/env bash
#
# Le banc d'essai de l'agent — de vraies demandes, le vrai modèle, une entreprise
# simulée.
#
#   ./ops/banc-agent.sh                 rejoue tous les scénarios
#   ./ops/banc-agent.sh relance         seulement ceux dont le nom contient ce mot
#
# Ce qu'il mesure, et ce qu'il ne touche pas, est dit en tête de
# `launcher/scripts/banc-agent.mts`. En deux mots : la boucle, la consigne, les
# outils et le modèle sont les vrais ; le site est simulé. Rien n'est écrit chez
# personne, aucun e-mail ne part, aucun crédit n'est débité.
#
# ── La clé du fournisseur ────────────────────────────────────────────────────
#
# Elle est lue dans ~/.config/nodeos/mistral.key et ne vit que dans
# l'environnement du processus d'essai : rien n'est écrit sur le disque, rien ne
# s'affiche. Sans ce fichier, elle est demandée sans écho.

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLE="${NODEOS_CLE_MISTRAL:-$HOME/.config/nodeos/mistral.key}"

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

cd "$RACINE/launcher"
exec node --import ./tests/resolution.mjs scripts/banc-agent.mts "$@"
