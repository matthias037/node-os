#!/usr/bin/env bash
#
# Ce que coûte et rapporte un tour d'agent, par niveau et par modèle.
#
#   ./ops/marge-ia.sh
#
# Aucun appel, aucune clé : un calcul, depuis les tarifs du fournisseur et le prix
# d'un tour en crédits. À relancer après chaque relevé de tarifs, et avant de
# changer l'ordre des modèles d'un niveau. Le détail est dit en tête de
# `launcher/scripts/marge-ia.mts`.

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE/launcher"
exec node --no-warnings --import ./tests/resolution.mjs scripts/marge-ia.mts "$@"
