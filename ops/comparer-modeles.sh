#!/usr/bin/env bash
#
# Le banc d'essai de l'agent, rejoué sur PLUSIEURS modèles — côte à côte.
#
#   ./ops/comparer-modeles.sh                      tous les scénarios, deux passages par modèle
#   ./ops/comparer-modeles.sh --passes=1 marketing seulement les scénarios « marketing », un passage
#   NODEOS_MODELES="mistral-large-2512 mistral-small-2603" ./ops/comparer-modeles.sh
#
# ── Pourquoi ce script existe ────────────────────────────────────────────────
#
# Quel modèle sert quel niveau ne se décide ni sur un nom, ni sur un prix seul :
# le 04/10/2026, l'ordre du niveau « Expert » avait été fixé de tête, sur un tarif
# périmé. Le prix se calcule (`./ops/marge-ia.sh`) ; la QUALITÉ, elle, se mesure —
# les mêmes demandes, la même boucle, les mêmes outils, un modèle à la fois.
#
# Chaque modèle a son banc, lancé en parallèle : les limites du fournisseur sont
# par modèle, ils ne se gênent pas. Chaque banc ATTEND la cadence de son modèle
# au lieu de basculer sur un autre, et dit à la fin qui a réellement répondu.
#
# ⚠️  Cela COÛTE des jetons chez le fournisseur : de l'ordre d'un à deux euros par
#     modèle pour deux passages de tous les scénarios, davantage pour le plus cher.
#     Et environ vingt-cinq minutes. La clé est lue comme pour `banc-agent.sh`.

set -uo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODELES="${NODEOS_MODELES:-mistral-large-2512 mistral-medium-2604 mistral-small-2603 ministral-14b-2512}"
DOSSIER="${TMPDIR:-/tmp}/nodeos-banc-agent/comparaison-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DOSSIER"

# Deux passages par défaut : un scénario tenu une fois sur deux n'est pas tenu.
ARGUMENTS=("$@")
case " ${ARGUMENTS[*]:-} " in
  *" --passes="*) ;;
  *) ARGUMENTS+=("--passes=2") ;;
esac

echo "Comparaison de : $MODELES"
echo "Journaux : $DOSSIER"
echo

PIDS=()
for m in $MODELES; do
  "$RACINE/ops/banc-agent.sh" "${ARGUMENTS[@]}" "--modele=$m" > "$DOSSIER/$m.log" 2>&1 &
  PIDS+=("$!")
done
for pid in "${PIDS[@]}"; do wait "$pid" || true; done

# ── Le tableau : une ligne par modèle, puis ce que chacun a raté ─────────────
for m in $MODELES; do
  echo "══ $m"
  # Les deux dernières lignes utiles : le total, et qui a réellement répondu.
  grep -E "scénarios tenus|Ont répondu|NON MESURÉ|le banc s'arrête" "$DOSSIER/$m.log" | tail -3 | sed 's/^/   /'
  echo
done

echo "── Ce que chaque modèle n'a pas tenu"
for m in $MODELES; do
  rates="$(grep -c '^✖' "$DOSSIER/$m.log" || true)"
  echo "══ $m — $rates passage(s) raté(s)"
  grep -A3 '^✖' "$DOSSIER/$m.log" | grep -v '^--$' | sed 's/^/   /' | head -60
  echo
done
echo "Le détail de chaque passage (outils, réponses) : $DOSSIER et les journaux journal-<modèle>.txt du même dossier parent."
