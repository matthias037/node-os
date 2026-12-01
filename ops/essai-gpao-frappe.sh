#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — essai de la GPAO contre un VRAI ERPNext : celui du poste, et lui
# seul. D'une commande client au lot tracé : calcul des besoins, lancements,
# commande fournisseur, pilotage et charge, contrôle qualité, lots, coûts réels,
# fiche CRM du client.
#
#   cd "chemin/vers/node-os" && ./ops/essai-gpao-frappe.sh
#
# Même mécanique que `ops/essai-atelier-frappe.sh` (voir son en-tête) : le VRAI
# code du navigateur, chaque requête rejouée dans le bench, UNE transaction
# annulée en sortant, puis chaque table recomptée — rien ne doit rester.
#
# ⚠️  Il n'écrit QUE dans le Frappe du poste (conteneur `crm-frappe-1`), et rien
#     n'y est enregistré. Rien ne part vers le serveur.
#
#   SITE=diagnostic.localhost ./ops/essai-gpao-frappe.sh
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

# Les champs maison de l'ERP (`launcher/src/config/erp-champs.ts`) : ce que
# `POST /api/erp/champs` pose à la première ouverture. Posés ICI, AVANT de
# compter : ajouter une colonne VALIDE la transaction (mesuré), l'essai ne
# pourrait plus rien annuler. Ils restent sur le site — c'est l'état qu'il
# aurait après la première ouverture de l'ERP.
# La liste vient de `config/erp-champs.ts` lui-même (17/10/2026) : une session
# qui y ajoute un champ n'a rien d'autre à toucher ici.
CHAMPS_JSON="$(cd "$RACINE/launcher" && node --no-warnings --import ./tests/resolution.mjs -e 'import("@/config/erp-champs").then((m) => console.log(JSON.stringify(m.CHAMPS_PERSONNALISES_ERP)))')"
docker exec -i -e SITE="$SITE" -e CHAMPS_JSON="$CHAMPS_JSON" "$CONTENEUR" sh -c 'cd /home/frappe/frappe-bench/sites && ../env/bin/python -W ignore -' <<'CHAMPS'
import os, json, frappe
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
frappe.set_user("Administrator")
for c in json.loads(os.environ["CHAMPS_JSON"]):
    if not frappe.db.exists("Custom Field", {"dt": c["dt"], "fieldname": c["fieldname"]}):
        frappe.get_doc({"doctype": "Custom Field", **c}).insert()
        print("   champ maison posé :", c["dt"], c["fieldname"])
frappe.db.commit(); frappe.destroy()
CHAMPS

AVANT="$(compter)"

code=0
( cd "$RACINE/launcher" && CONTENEUR="$CONTENEUR" SITE="$SITE" \
    node --no-warnings --import ./tests/resolution.mjs scripts/essai-gpao-frappe.mts ) || code=$?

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
