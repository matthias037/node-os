#!/usr/bin/env bash
#
# La recherche de contacts, rejouée sur le VRAI web — sans modèle, sans compte.
#
#   ./ops/recherche-web.sh "Bayeux" "journal local Bayeux" "presse hebdomadaire Bessin"
#   DETAIL=1 ./ops/recherche-web.sh "Caen" "menuisier Caen"
#
# Ce qui s'affiche est ce que l'outil « trouver_des_contacts » rendrait à l'agent
# pour cette demande : les sites lus, les adresses où écrire, la page où chacune
# est écrite. Aucun modèle n'est appelé, rien n'est écrit ni envoyé.
#
# ⚠️  Chaque passage envoie jusqu'à trois requêtes au moteur de recherche, qui se
#     ferme pour une heure après une dizaine. Deux ou trois passages, pas dix.
#
# Ce qu'il mesure, et pourquoi il existe, est dit en tête de
# `launcher/scripts/recherche-web.mts`.

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE/launcher"
exec node --no-warnings --import ./tests/resolution.mjs scripts/recherche-web.mts "$@"
