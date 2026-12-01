#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — essai de l'ATELIER contre un VRAI ERPNext : celui du poste, et lui
# seul. Lancer un ordre de fabrication, pointer ses fiches de travail, déclarer
# la production, rouvrir une fiche, clore, annuler.
#
#   cd "chemin/vers/node-os" && ./ops/essai-atelier-frappe.sh
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# `npm test` fixe ce que nos écrans envoient ; il ne parle pas à ERPNext. Or
# c'est ERPNext qui décide : il refuse un ordre préparé sans société, crée ou
# non les fiches de travail, compte en perte les pièces d'une fiche terminée
# trop tôt, retranche cette perte de chaque déclaration. Rien de cela ne se
# devine, et tout a été trouvé en le mesurant (13/10/2026).
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   1. compte les lignes de chaque table du site ;
#   2. lance `launcher/scripts/essai-atelier-frappe.mts` : le VRAI code du
#      navigateur (`lib/erp/api.ts`, `lib/erp/fabrication.ts`) y tourne, et
#      chacune de ses requêtes est rejouée dans le bench par les fonctions que
#      Frappe appelle pour elle (`launcher/scripts/pont-frappe.py`) — avec les
#      droits d'un salarié au rôle « Atelier & stock » ;
#   3. recompte : chaque table doit avoir retrouvé sa taille.
#
# ── Ce qu'il laisse sur le site : RIEN ──────────────────────────────────────
#
# Tout l'essai tient dans UNE transaction, annulée en sortant. Ni document, ni
# écriture comptable, ni compteur avancé, ni corbeille. C'est ce que l'étape 3
# contrôle — un essai qui « range derrière lui » oublie toujours quelque chose.
#
# ⚠️  Il n'écrit QUE dans le Frappe du poste (conteneur `crm-frappe-1`), et rien
#     n'y est enregistré. Rien ne part vers le serveur.
#
# ⚠️  Ce qu'il ne prouve pas : le réseau, la session, le jeton CSRF, et ce que
#     l'écran AFFICHE. Il prouve ce qu'ERPNext accepte de nos charges, et ce
#     qu'il en fait.
#
#   SITE=diagnostic.localhost ./ops/essai-atelier-frappe.sh   # un autre site
#   ESSAI_DIRIGEANT=… ESSAI_SALARIE=… ./ops/essai-atelier-frappe.sh
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTENEUR="${CONTENEUR:-crm-frappe-1}"
SITE="${SITE:-node-tech.localhost}"

if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTENEUR"; then
  echo "✘ Le conteneur $CONTENEUR ne tourne pas."
  echo "  Lancez-le :  docker start crm-mariadb-1 crm-redis-1 $CONTENEUR"
  exit 1
fi

# Combien de lignes dans chaque table — lu par l'administrateur, sans rien écrire.
compter() {
  docker exec -i -e SITE="$SITE" "$CONTENEUR" sh -c 'cd /home/frappe/frappe-bench/sites && ../env/bin/python -W ignore -' <<'PY'
import os, frappe
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
for (table,) in frappe.db.sql("show tables"):
    print(table + "\t" + str(frappe.db.sql("select count(*) from `" + table + "`")[0][0]))
frappe.destroy()
PY
}

AVANT="$(compter)"

code=0
( cd "$RACINE/launcher" && CONTENEUR="$CONTENEUR" SITE="$SITE" \
    node --no-warnings --import ./tests/resolution.mjs scripts/essai-atelier-frappe.mts ) || code=$?

echo
echo "── Contrôle du site après l'essai : chaque table a-t-elle retrouvé sa taille ? ──"
APRES="$(compter)"
restes=0
# Les journaux techniques de Frappe grossissent à chaque connexion, essai ou pas.
JOURNAUX='^(tabAccess Log|tabActivity Log|tabError Log|tabRoute History|tabScheduled Job Log|tabRQ Job|tabSessions|__Auth|tabView Log)	'
ECARTS="$(diff <(printf '%s\n' "$AVANT" | grep -Ev "$JOURNAUX" || true) <(printf '%s\n' "$APRES" | grep -Ev "$JOURNAUX" || true) || true)"
if [ -n "$ECARTS" ]; then
  restes=1
  echo "   ✘ des tables n'ont plus la taille d'avant l'essai :"
  printf '%s\n' "$ECARTS" | sed 's/^/       /'
else
  echo "   ✔ rien ne reste de l'essai sur le site ($(printf '%s\n' "$AVANT" | wc -l | tr -d ' ') tables comparées)"
fi

if [ "$code" -ne 0 ]; then
  echo "✘ L'essai a échoué."
  exit "$code"
fi
if [ "$restes" -ne 0 ]; then
  echo "✘ L'essai a réussi, mais il laisse des traces : la transaction n'a pas tout annulé."
  exit 1
fi
echo "✔ Essai réussi."
