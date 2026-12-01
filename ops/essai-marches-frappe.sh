#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — essai de « Suivre un marché public », d'« Ajouter à mes
# interlocuteurs » et de « Compléter » une fiche depuis le registre, contre un
# VRAI Frappe : celui du poste, et lui seul.
#
#   cd "chemin/vers/node-os" && ./ops/essai-marches-frappe.sh
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# `npm test` éprouve « Suivre » contre un CRM de papier, et
# `ESSAIS=marches ./ops/essai-connecteurs.sh` contre PostgreSQL. Aucun des deux
# ne parle à Frappe. Or « Suivre » écrit chez lui : une entreprise, une
# affaire, une note, et une relance par étape de la réponse. Un champ qu'il
# ignore, une date ou une priorité qu'il refuse ne se voient que là — comme un
# contact refusé en entier pour un téléphone ou un libellé hors de ses bornes,
# ou un effectif qui n'est pas dans la liste que Frappe tient.
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   1. lit, dans le Frappe du poste, la clé du compte de service du site — sans
#      l'afficher ni l'écrire nulle part ;
#   2. compte les lignes de chaque table du site ;
#   3. lance `launcher/scripts/essai-marches-frappe.mts` : le vrai code
#      (`lib/marches/suivre`, `lib/marches/etapes`, `lib/marches/carnet`,
#      `lib/registre/gestes`) écrit par la vraie API, puis relit ce qu'il a
#      écrit comme la fiche de l'affaire ou de la piste le relira ;
#   4. remet le site comme il était : l'essai retire ce qu'il a créé, et ce
#      script le CONTRÔLE avec les droits de l'administrateur — par la marque de
#      l'essai, puis table par table.
#
# ⚠️  Il n'écrit QUE dans le Frappe du poste (conteneur `crm-frappe-1`, joint
#     sur 127.0.0.1). Rien ne part vers le serveur, ni vers le BOAMP, ni vers
#     le registre des entreprises : l'avis et l'entreprise de l'essai sont
#     inventés.
#
# ⚠️  Il écrit avec le compte de SERVICE. À l'écran, c'est la session de la
#     personne qui écrit : ses droits à elle ne sont pas éprouvés ici.
#
# Ce qui RESTE sur le site, et qu'on ne peut pas reprendre : les compteurs de
# numérotation ont avancé (deux affaires, huit relances, deux contacts, deux
# pistes).
#
# Il éprouve aussi la VEILLE (`lib/marches/veille`) : la tâche de fond qui
# recale une affaire quand l'acheteur rectifie son avis. Ses gestes sur le CRM
# sont les vrais ; seuls le BOAMP et la base y sont de papier. L'affaire y est
# close « perdue », jamais « gagnée » : gagnée, Frappe en tire de lui-même un
# client dans la gestion commerciale — un document de plus, que l'essai n'a pas
# à semer.
#
#   SITE=diagnostic.localhost ./ops/essai-marches-frappe.sh   # un autre site
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTENEUR="${CONTENEUR:-crm-frappe-1}"
SITE="${SITE:-node-tech.localhost}"
URL="${ESSAI_FRAPPE_URL:-http://127.0.0.1:8009}"

echo "═══ Essai de « Suivre un marché public » contre le Frappe du poste ═══"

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

# ── 2. Le site avant l'essai : combien de lignes dans chaque table ──────────
AVANT="$(bench_python <<'PY'
import os, frappe
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
print("DEBUT\t" + frappe.utils.now())
for (table,) in frappe.db.sql("show tables"):
    print(table + "\t" + str(frappe.db.sql("select count(*) from `" + table + "`")[0][0]))
PY
)"

# ── 3. L'essai ──────────────────────────────────────────────────────────────
cd "$RACINE/launcher"
code=0
ESSAI_FRAPPE_URL="$URL" ESSAI_FRAPPE_SITE="$SITE" ESSAI_FRAPPE_CLE="$ESSAI_FRAPPE_CLE" ESSAI_FRAPPE_SECRET="$ESSAI_FRAPPE_SECRET" \
  node --no-warnings --import ./tests/resolution.mjs scripts/essai-marches-frappe.mts || code=$?
unset ESSAI_FRAPPE_CLE ESSAI_FRAPPE_SECRET

# ── 4. Le site est remis comme il était — et c'est CONTRÔLÉ ─────────────────
echo
echo "── Contrôle du site après l'essai (droits de l'administrateur) ──"
restes=0
bench_python -e AVANT="$AVANT" <<'PY' || restes=$?
import os, sys, frappe
frappe.init(site=os.environ["SITE"], sites_path="."); frappe.connect()
frappe.set_user("Administrator")
restes = 0

# Tout ce qui porte la marque d'un essai, de celui-ci ou d'un précédent interrompu.
MARQUE = "%essai-marches-%"
for doctype, filtres in [
    ("CRM Task", [["title", "like", MARQUE]]),
    ("FCRM Note", [["content", "like", MARQUE]]),
    ("CRM Deal", [["organization", "like", MARQUE]]),
    # Une affaire GAGNÉE fait créer un client par Frappe : l'essai n'en gagne aucune, et ceci le tient.
    ("Customer", [["customer_name", "like", MARQUE]]),
    ("CRM Lead", [["organization", "like", MARQUE]]),
    ("Contact", [["email_id", "like", MARQUE]]),
    ("Contact", [["company_name", "like", MARQUE]]),
    ("CRM Organization", [["organization_name", "like", MARQUE]]),
]:
    for name in frappe.get_all(doctype, filters=filtres, pluck="name"):
        restes += 1
        print(f"   ✘ resté sur le site : {doctype} {name} — retiré")
        frappe.delete_doc(doctype, name, force=True, ignore_permissions=True, delete_permanently=True)
frappe.db.commit()

# Ce que Frappe garde de lui-même d'un document supprimé : sa corbeille, et son journal.
# Rien de tout cela n'est un reste de NOTRE code — mais un essai ne laisse rien derrière lui.
for table, colonne in [("tabDeleted Document", "data"), ("tabVersion", "data"), ("tabComment", "content"), ("tabCRM Notification", "notification_text"), ("tabNotification Log", "subject"), ("__global_search", "content")]:
    if not frappe.db.sql("show tables like %s", (table,)):
        continue
    n = frappe.db.sql("select count(*) from `" + table + "` where `" + colonne + "` like %s", (MARQUE,))[0][0]
    if n:
        frappe.db.sql("delete from `" + table + "` where `" + colonne + "` like %s", (MARQUE,))
        print(f"   · {table} : {n} ligne(s) que Frappe gardait des documents supprimés — retirées")
frappe.db.commit()

avant = dict(l.split("\t") for l in os.environ["AVANT"].splitlines() if "\t" in l)
debut = avant.pop("DEBUT")

# Et la ligne « supprimé » que Frappe ajoute à son journal pour chaque document retiré : elle ne porte
# ni nom ni contenu, donc pas notre marque — on la reconnaît à son auteur, à son heure et à son doctype.
n = frappe.db.sql("""select count(*) from `tabComment` where comment_type = 'Deleted' and owner = 'nodeos-service@nodeos.local'
    and creation >= %s and reference_doctype in ('CRM Task', 'FCRM Note', 'CRM Deal', 'CRM Lead', 'CRM Organization', 'Contact', 'Customer')""", (debut,))[0][0]
if n:
    frappe.db.sql("""delete from `tabComment` where comment_type = 'Deleted' and owner = 'nodeos-service@nodeos.local'
        and creation >= %s and reference_doctype in ('CRM Task', 'FCRM Note', 'CRM Deal', 'CRM Lead', 'CRM Organization', 'Contact', 'Customer')""", (debut,))
    print(f"   · tabComment : {n} ligne(s) « supprimé » du journal de Frappe — retirées")
frappe.db.commit()

# De même dans la corbeille : les notes que la VEILLE pose sur l'affaire ne portent pas notre marque (elles ne disent
# qu'un numéro d'avis et des dates). Supprimées par l'essai, elles s'y reconnaissent à leur auteur, à leur heure et à
# leur doctype — vu le 12/10/2026 : quatre lignes restaient.
n = frappe.db.sql("""select count(*) from `tabDeleted Document` where owner = 'nodeos-service@nodeos.local'
    and creation >= %s and deleted_doctype in ('CRM Task', 'FCRM Note', 'CRM Deal', 'CRM Lead', 'CRM Organization', 'Contact', 'Customer')""", (debut,))[0][0]
if n:
    frappe.db.sql("""delete from `tabDeleted Document` where owner = 'nodeos-service@nodeos.local'
        and creation >= %s and deleted_doctype in ('CRM Task', 'FCRM Note', 'CRM Deal', 'CRM Lead', 'CRM Organization', 'Contact', 'Customer')""", (debut,))
    print(f"   · tabDeleted Document : {n} ligne(s) de la corbeille sans notre marque (les notes de la veille) — retirées")
frappe.db.commit()

# Table par table : ce qui a changé de taille entre l'avant et l'après.
ecarts = []
for (table,) in frappe.db.sql("show tables"):
    apres = frappe.db.sql("select count(*) from `" + table + "`")[0][0]
    if str(apres) != avant.get(table, "0"):
        ecarts.append(f"{table} ({avant.get(table, '0')} → {apres})")
# Les journaux techniques de Frappe grossissent à chaque requête, essai ou pas.
JOURNAUX = ("tabAccess Log", "tabActivity Log", "tabError Log", "tabRoute History", "tabScheduled Job Log", "tabRQ Job", "tabSeries", "tabSessions", "__Auth", "tabDefaultValue", "tabView Log")
vrais = [e for e in ecarts if not e.startswith(JOURNAUX)]
if vrais:
    restes += len(vrais)
    print("   ✘ des tables n'ont plus la taille d'avant l'essai :")
    for e in vrais:
        print(f"       {e}")
print("   ✔ rien ne reste de l'essai sur le site" if restes == 0 else f"   ✘ {restes} reste(s) : le ménage de l'essai est incomplet")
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
