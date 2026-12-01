#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Essai de la facturation électronique contre le BAC À SABLE de SUPER PDP
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/essai-superpdp.sh               valide trois factures, envoie la première
#   ./ops/essai-superpdp.sh --sans-envoi  s'arrête après la validation
#
# ── Ce que fait ce script, et ce qu'il ne fait pas ──────────────────────────
#
# Il demande les identifiants des deux applications de bac à sable (Burger
# Queen, qui vend, et Tricatel, qui achète), puis lance l'essai décrit dans
# `launcher/scripts/essai-superpdp.mts`.
#
# Les secrets se tapent SANS ÉCHO (`read -rs`) et ne vivent que dans
# l'environnement du processus d'essai : rien n'est écrit sur le disque, rien
# ne va dans l'historique du shell, rien ne s'affiche. L'essai refuse de
# continuer si une entreprise n'est pas en bac à sable.
#
# Pour ne pas les retaper à chaque essai, on peut les exporter soi-même dans le
# terminal avant de lancer le script : il ne redemande que ce qui manque.

set -euo pipefail

RACINE="$(cd "$(dirname "$0")/.." && pwd)"

demander() {
  # $1 = nom de la variable, $2 = libellé, $3 = « secret » pour masquer la saisie
  local nom="$1" libelle="$2" mode="${3:-}"
  if [ -n "${!nom:-}" ]; then
    return 0
  fi
  printf "  %s\n    → " "$libelle"
  local valeur=""
  if [ "$mode" = "secret" ]; then
    read -rs valeur || true
    echo
  else
    read -r valeur || true
  fi
  # Les espaces et retours de ligne d'un collage incomplet donnent un 401 que
  # rien n'explique : on les retire ici.
  valeur="$(printf '%s' "$valeur" | tr -d '[:space:]')"
  if [ -z "$valeur" ]; then
    echo "  Rien de saisi — essai abandonné."
    exit 1
  fi
  export "$nom=$valeur"
}

echo
echo "  ── Essai SUPER PDP, bac à sable ──"
echo
echo "  Les identifiants sont ceux des deux applications créées avec"
echo "  l'interrupteur « Bac à sable » allumé. Les secrets ne s'affichent pas."
echo
demander SUPERPDP_VENDEUR_ID      "client_id de l'application Burger Queen"
demander SUPERPDP_VENDEUR_SECRET  "client_secret de l'application Burger Queen" secret
demander SUPERPDP_ACHETEUR_ID     "client_id de l'application Tricatel"
demander SUPERPDP_ACHETEUR_SECRET "client_secret de l'application Tricatel" secret

cd "$RACINE/launcher"
exec node --import ./tests/resolution.mjs scripts/essai-superpdp.mts "$@"
