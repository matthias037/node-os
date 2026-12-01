#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — essai de la relève d'une boîte Microsoft 365 contre un VRAI Frappe :
# celui du poste de développement, et lui seul.
#
#   cd "chemin/vers/node-os" && ./ops/essai-reception-frappe.sh
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# Ni `npm test` ni `./ops/essai-connecteurs.sh` ne parlent à Frappe. Or tout ce
# que la relève écrit, elle l'écrit chez lui, avec le compte de service : un
# droit qui lui manque, une date ou une adresse que Frappe refuse, un fichier
# qui le fait tomber ne se voient que là.
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   1. lit, dans le Frappe du poste, la clé du compte de service du site — sans
#      l'afficher ni l'écrire nulle part ;
#   2. lance `launcher/scripts/essai-reception-frappe.mts` : le vrai code
#      (`lib/mail/releve`, `lib/mail/releve-frappe`) écrit des messages, des
#      pièces jointes et un fil de réponses par la vraie API. Microsoft, lui,
#      est tenu par un double ;
#   3. remet le site comme il était : l'essai retire ce qu'il a créé, et ce
#      script le CONTRÔLE avec les droits de l'administrateur.
#
# ⚠️  Il n'écrit QUE dans le Frappe du poste (conteneur `crm-frappe-1`, joint
#     sur 127.0.0.1). Rien ne part vers le serveur, ni vers Microsoft.
#
# Ce qui RESTE sur le site, et c'est voulu : le rôle « NodeOS Mail Service » du
# compte de service — celui que le produit pose de lui-même sur tout site qui a
# une messagerie.
#
#   SITE=diagnostic.localhost ./ops/essai-reception-frappe.sh   # un autre site
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTENEUR="${CONTENEUR:-crm-frappe-1}"
SITE="${SITE:-node-tech.localhost}"
URL="${ESSAI_FRAPPE_URL:-http://127.0.0.1:8009}"

echo "═══ Essai de la relève Microsoft 365 contre le Frappe du poste ═══"

if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTENEUR"; then
  echo "✘ Le conteneur $CONTENEUR ne tourne pas."
  echo "  Lancez-le :  docker start crm-mariadb-1 crm-redis-1 $CONTENEUR"
  exit 1
fi

# Un morceau de Python dans le bench, avec les droits de l'administrateur.
# L'entrée standard porte le programme : rien d'autre ne peut y passer.
bench_python() {
  docker exec -i -e SITE="$SITE" "$@" "$CONTENEUR" sh -c 'cd /home/frappe/frappe-bench/sites && ../env/bin/python -W ignore -'
}

# ── 1. La clé du compte de service, lue sans être affichée ──────────────────
CLES="$(bench_python <<'PY'
import os, frappe
from frappe.utils.password import get_decrypted_password
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
u = "nodeos-service@nodeos.local"
cle = frappe.db.get_value("User", u, "api_key") or ""
secret = get_decrypted_password("User", u, "api_secret", raise_exception=False) or ""
print(f"{cle}\t{secret}")
PY
)" || true
ESSAI_FRAPPE_CLE="${CLES%%$'\t'*}"
ESSAI_FRAPPE_SECRET="${CLES#*$'\t'}"
unset CLES
if [ -z "$ESSAI_FRAPPE_CLE" ] || [ -z "$ESSAI_FRAPPE_SECRET" ]; then
  echo "✘ Le compte de service n'a pas de clé sur le site $SITE (ou le site n'existe pas)."
  exit 1
fi

# ── 2. Un devis du site, pour éprouver le rattachement d'une réponse ────────
#
# Frappe remet « ouvert » un devis auquel un client répond : c'est son
# comportement pour toute boîte, et l'essai le provoque. L'état du devis est
# donc relevé avant, et remis après.
DEVIS="$(bench_python <<'PY'
import os, frappe
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
q = frappe.db.get_value("Quotation", {}, ["name", "status", "modified", "modified_by"], as_dict=True, order_by="creation asc") if frappe.db.exists("DocType", "Quotation") else None
print("\t".join([q.name, q.status or "", str(q.modified), q.modified_by or ""]) if q else "")
PY
)" || true
IFS=$'\t' read -r DEVIS_NOM DEVIS_ETAT DEVIS_MODIFIE DEVIS_PAR <<<"$DEVIS" || true

# ── 3. L'essai ──────────────────────────────────────────────────────────────
cd "$RACINE/launcher"
code=0
ESSAI_FRAPPE_URL="$URL" ESSAI_FRAPPE_SITE="$SITE" ESSAI_FRAPPE_CLE="$ESSAI_FRAPPE_CLE" ESSAI_FRAPPE_SECRET="$ESSAI_FRAPPE_SECRET" ESSAI_DEVIS="${DEVIS_NOM:-}" \
  node --no-warnings --import ./tests/resolution.mjs scripts/essai-reception-frappe.mts || code=$?
unset ESSAI_FRAPPE_CLE ESSAI_FRAPPE_SECRET

# ── 4. Le site est remis comme il était — et c'est CONTRÔLÉ ─────────────────
echo
echo "── Contrôle du site après l'essai (droits de l'administrateur) ──"
restes=0
bench_python -e DEVIS_NOM="${DEVIS_NOM:-}" -e DEVIS_ETAT="${DEVIS_ETAT:-}" -e DEVIS_MODIFIE="${DEVIS_MODIFIE:-}" -e DEVIS_PAR="${DEVIS_PAR:-}" <<'PY' || restes=$?
import os, sys, frappe
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
frappe.set_user("Administrator")
restes = 0

nom = os.environ.get("DEVIS_NOM") or ""
if nom:
    apres = frappe.db.get_value("Quotation", nom, "status")
    avant = os.environ.get("DEVIS_ETAT") or ""
    if apres != avant:
        print(f"   devis {nom} : Frappe l'a passé de « {avant} » à « {apres} » à la réception de la réponse — remis à « {avant} »")
    frappe.db.set_value("Quotation", nom, {"status": avant, "modified": os.environ["DEVIS_MODIFIE"], "modified_by": os.environ["DEVIS_PAR"]}, update_modified=False)
    frappe.db.commit()

# Tout ce qui porte la marque d'un essai, de celui-ci ou d'un précédent interrompu.
MARQUE = "%essai-reception-%"
for doctype, filtres in [
    ("Communication", [["email_account", "like", MARQUE]]),
    ("Communication", [["sender", "like", MARQUE]]),
    ("Communication", [["recipients", "like", MARQUE]]),
    ("Contact", [["email_id", "like", MARQUE]]),
    ("Email Account", [["email_id", "like", MARQUE]]),
]:
    for name in frappe.get_all(doctype, filters=filtres, pluck="name"):
        restes += 1
        print(f"   ✘ resté sur le site : {doctype} {name} — retiré")
        frappe.delete_doc(doctype, name, force=True, ignore_permissions=True, delete_permanently=True)
frappe.db.commit()
print("   ✔ rien ne reste de l'essai sur le site" if restes == 0 else f"   ✘ {restes} document(s) étaient restés : le ménage de l'essai est incomplet")
sys.exit(3 if restes else 0)
PY

if [ "$code" -ne 0 ]; then
  echo "✘ L'essai a échoué."
  exit "$code"
fi
if [ "$restes" -ne 0 ]; then
  echo "✘ L'essai a réussi, mais il laissait des traces : à corriger."
  exit 1
fi
echo "✔ Essai réussi."
